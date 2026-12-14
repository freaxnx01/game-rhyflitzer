# Block world room in ring 2 with the Holzbrücke built from blocks (#2066)

## Goal

Ring 2, room 6 becomes a **block world**: a landscape and one object made of 1 m cubes with self-drawn pixel
textures. The object is the **Holzbrücke Stein–Bad Säckingen**, modelled block by block from its real
dimensions. Players walk or drive around it. Placing and breaking blocks is phase 2 (own issue), out of scope.

## Design

- **Slot.** `TAKEN2[6]` in `rooms.js`, `name: 'Block world'`, `look: 'blocks'`, `signed: false`. `NEXT_ROOMS2` already
  lists 6 as the next free ring-2 room. The in-game name is neutral (DE `Blockwelt`), never a third-party game name.
- **Pure module `blockworld.js`** (no three.js, no DOM), unit-tested with node:
  - block registry: the 10 types of the maintainer's `game-voxel-sandbox` (grass, dirt, stone, sand, log, leaves,
    planks, brick, glass, cobblestone), plus `water` and `roofTile`, each with `faces: [top, bottom, side]` tile indices;
  - seeded value noise + fbm, ported from the sandbox (`hash2`, `noise2`, `fbm`, mulberry32);
  - `blockWorld()` returns a voxel grid: terrain with a river cut along the room's `f` axis, the bridge across it
    along `v`;
  - the bridge from the real numbers in `holzbruecke.js` (`HOLZ`) and its header comment: seven openings of
    29.10, 31.10, 26.21, 26.61, 21.19, 23.14 and 28.06 m and six piers of 3.05 m, 203.7 m in total; six piers at
    `HOLZ.pierFractions`; eave 4.2 m, ridge 6.4 m, parapet 1.1 m, three chapels (`HOLZ.chapels`). One block = 1 m,
    so every size is rounded to whole blocks: pier width 3, deck 5 wide, walls 4 high, gable roof to 6;
  - `meshChunk(grid, ci, cj)`: the sandbox's mesher, emitting only faces next to air or a transparent block,
    returned as plain typed arrays (positions, uvs, indices) so it is testable without three.js;
  - `columnTop(x, z)` and a collider list.
- **Mesh module `blockworldmesh.js`** (three.js): the canvas-drawn atlas (4x4 tiles, 16 px, `NearestFilter`, no
  mipmaps) and one `Mesh` per chunk (16 x 16 columns) with `MeshLambertMaterial`, all in the room's group so
  `disposeGroup` frees them.
- **Room layout.** In `roomLayout` a `blocks` look has no trees, no gravel paths, no lawn, no ship basin. The block
  landscape is a 320 x 320 m patch around the centre (400 chunks), the bridge across its middle. The layout's
  `groundAt` returns the block top at that column, and the patch edge is closed by four box colliders. The room's
  1000 m ring walls stay as they are.
- **Look.** A `BLOCKS_LOOK` next to `SPACE_LOOK` / `DUSK_LOOK` in `game.js`: bright daylight, light blue sky, sun disc
  visible, no clouds needed.
- **Debug hook** `window.__mm.blocks()`: `{ built, chunks, blocks, tris, bridge: { length, piers, chapels, deckY }, top }`.
- **Strings.** Room name in `strings.js` DE `Blockwelt`, EN `Block world`.

## Assumptions

- **A1** [high] Ring 2 room 6 is the slot. Rejected: room 2 or another. `rooms.js:49` `NEXT_ROOMS2 = [0, 7, 1, 6, ...]`
  and `rooms.js:43-47` show 0, 1 and 7 are taken, so 6 is next in order.
- **A2** [high] A new look `'blocks'` rides the existing `room.look` field. Rejected: a separate room kind.
  `rooms.js:194` already passes `room.look || 'meadow'` through; only the `space` flag removes trees and paths today.
- **A3** [high] The block code is ported into this repo (`blockworld.js`), not imported from
  `game-voxel-sandbox`, which is a standalone `index.html` with no module exports (`index.html:86-390`).
  Its MIT licence allows it; `CREDITS.md` gets one line.
- **A4** [med] The block landscape is a 320 x 320 m patch, not the whole 1000 x 1000 m room: 1000 x 1000 columns
  would be ~2 M top triangles. The patch edge is walled by colliders. Rejected: filling the room.
- **A5** [med] Deck 5 blocks wide, piers 3 blocks wide along the bridge, walls 4 high, roof ridge 6 high. The
  real deck width is not in the repo (`holzbruecke.js` has none); 5 m is the nearest odd whole number that keeps a
  centre line and fits the car. Measure it from swissBUILDINGS3D (`landmarks.lock.json`) only if the numbers differ
  by more than 1 block.
- **A6** [med] Cars follow `groundAt` = the block top per column (stepped, 1 m steps). The suspension smooths a 1 m
  step the same way it smooths the room's other height changes. Terrain amplitude is kept at 6 blocks or less
  so slopes stay driveable.
- **A7** [med] The river is water blocks 3 deep with a sand bed. A car can drive onto the river bed (the water has
  no collider), like the ship basin water in other rooms but without a kerb. Rejected: a kerb along the bank, to keep
  the bank open to walk down.
- **A8** [low] Terrain is plain rolling grass hills with a few block trees (log + leaves), no biomes. The issue only
  names "a block landscape"; this is the minimum that reads as one.
- **A9** [low] Drivers cannot drive under the bridge deck between piers: `groundAt` returns the highest solid block
  of a column, so the deck is the ground where it exists. A bridge that can be driven both over and under needs
  level-aware ground (`bridge: true` colliders); not worth it for phase 1.

## Consequences

- Entering the room builds ~400 chunk meshes at once; the first frame after the lift stops may take a moment. The
  browser test measures chunk count and triangle count so a regression shows.
- The `blocks` look gets its own sun and sky, so the shared room look code gains a third branch (next to `space`
  and `dusk`).
- Phase 2 (place/break blocks) will need the grid to be mutable and `meshChunk` re-run on one chunk; `meshChunk`
  is written per chunk for that reason, but no edit API is added now.
