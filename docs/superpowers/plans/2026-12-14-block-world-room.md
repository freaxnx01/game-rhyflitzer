# Block world room Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Ring 2 room 6 is a block world: a 1 m cube landscape with the Holzbrücke built block by block from its real dimensions, walkable and driveable (#2066).

**Architecture:** A pure `blockworld.js` (registry, noise, voxel grid, bridge, chunk mesher, ground and colliders), a three.js `blockworldmesh.js` (canvas atlas, chunk meshes), a `look: 'blocks'` room in `rooms.js`, and a `roomBlocks` build step in `game.js`.

**Tech Stack:** Vanilla JS ES modules, three.js, `node --test`, Playwright (pytest) in `tests/test_hideout.py`.

**Spec:** `docs/superpowers/specs/2026-12-14-block-world-room-design.md`

**Global constraints:** no new dependency, no `package.json` change, no third-party textures or names (everything is drawn on a canvas; the room is called "Blockwelt" / "Block world"). Phase 1 has no block editing.

### Task 1: Pure block registry, noise and bridge dimensions

**Files:** `blockworld.js`, `tests/blockworld.test.mjs`

- [ ] **Step 1: Write the failing test** `tests/blockworld.test.mjs`

```js
// #2066: the block world -- pure. node --test tests/blockworld.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BLOCKS, BLOCK_IDS, noise2, fbm, BRIDGE, WORLD } from '../blockworld.js';
import { HOLZ } from '../holzbruecke.js';

test('BLOCKS_TenSandboxTypesPlusWaterAndRoofTile_EveryFaceHasATile', () => {
  for (const n of ['grass', 'dirt', 'stone', 'sand', 'log', 'leaves', 'planks', 'brick', 'glass', 'cobble']) assert.ok(BLOCK_IDS[n] > 0, n);
  assert.ok(BLOCK_IDS.water > 0 && BLOCK_IDS.roofTile > 0);
  for (const b of Object.values(BLOCKS)) { assert.equal(b.faces.length, 3); for (const t of b.faces) assert.ok(Number.isInteger(t) && t >= 0 && t < 16); }
});

test('NOISE_SameSeed_SameValuesInZeroToOne', () => {
  for (let i = 0; i < 50; i++) { const a = fbm(i * 3.7, i * 1.3, 1337); assert.equal(a, fbm(i * 3.7, i * 1.3, 1337)); assert.ok(a >= 0 && a <= 1); }
  assert.notEqual(noise2(5.5, 6.5, 1), noise2(5.5, 6.5, 2));
});

test('BRIDGE_RealDimensions_SevenOpeningsSixPiersTwoHundredThreeMetres', () => {
  assert.equal(BRIDGE.openings.length, 7); assert.equal(BRIDGE.piers.length, 6);
  const total = BRIDGE.openings.reduce((s, o) => s + o, 0) + BRIDGE.piers.length * HOLZ.pierWidth;
  assert.ok(Math.abs(total - 203.7) < 0.1, `real length ${total}`);
  assert.ok(Math.abs(BRIDGE.length - Math.round(total)) <= 1, `block length ${BRIDGE.length}`);
  assert.equal(BRIDGE.deckWidth % 2, 1, 'odd, so there is a centre line');
  assert.equal(BRIDGE.eave, Math.round(HOLZ.eave)); assert.equal(BRIDGE.ridge, Math.round(HOLZ.ridge));
  assert.ok(BRIDGE.length < WORLD.size - 40, 'the bridge fits the patch with banks on both ends');
});
```

- [ ] **Step 2: Run, expect FAIL** (`node --test tests/blockworld.test.mjs`, module not found).

- [ ] **Step 3: Implement the registry, noise and `BRIDGE` in `blockworld.js`**

```js
// #2066: the block world -- pure (no three.js, no DOM). Ported from the maintainer's game-voxel-sandbox (MIT): block registry,
// seeded value noise, chunk mesher. Textures are drawn in blockworldmesh.js; here only tile indices into its 4x4 atlas.
import { HOLZ } from './holzbruecke.js';

export const WORLD = { size: 320, height: 40, chunk: 16, base: 12, seed: 1337 };   // a 320 x 320 m patch, 1 block = 1 m
const T = { grassTop: 0, grassSide: 1, dirt: 2, stone: 3, sand: 4, logSide: 5, logTop: 6, leaves: 7, planks: 8, brick: 9, glass: 10, cobble: 11, water: 12, roof: 13 };
export const BLOCKS = {
  1: { name: 'grass', faces: [T.grassTop, T.dirt, T.grassSide] }, 2: { name: 'dirt', faces: [T.dirt, T.dirt, T.dirt] },
  3: { name: 'stone', faces: [T.stone, T.stone, T.stone] }, 4: { name: 'sand', faces: [T.sand, T.sand, T.sand] },
  5: { name: 'log', faces: [T.logTop, T.logTop, T.logSide] }, 6: { name: 'leaves', faces: [T.leaves, T.leaves, T.leaves], transparent: true },
  7: { name: 'planks', faces: [T.planks, T.planks, T.planks] }, 8: { name: 'brick', faces: [T.brick, T.brick, T.brick] },
  9: { name: 'glass', faces: [T.glass, T.glass, T.glass], transparent: true }, 10: { name: 'cobble', faces: [T.cobble, T.cobble, T.cobble] },
  11: { name: 'water', faces: [T.water, T.water, T.water], transparent: true, liquid: true }, 12: { name: 'roofTile', faces: [T.roof, T.roof, T.roof] },
};
export const BLOCK_IDS = Object.fromEntries(Object.entries(BLOCKS).map(([id, b]) => [b.name, +id]));

export function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const hash2 = (x, y, seed) => { let h = seed + x * 374761393 + y * 668265263; h = (h ^ (h >>> 13)) * 1274126177; h ^= h >>> 16; return (h >>> 0) / 4294967296; };
const smooth = (t) => t * t * (3 - 2 * t);
export function noise2(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), u = smooth(x - xi), v = smooth(y - yi);
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed), c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export const fbm = (x, y, seed) => noise2(x * 0.03, y * 0.03, seed) * 0.6 + noise2(x * 0.09, y * 0.09, seed + 7) * 0.28 + noise2(x * 0.22, y * 0.22, seed + 13) * 0.12;

// The Holzbrücke Stein-Bad Säckingen, in whole blocks (holzbruecke.js has the measured numbers): the seven openings
// (wikipedia) between six piers, 203.7 m. Stein is the +b end (holzbruecke.js: fractions count from Stein).
export const BRIDGE = {
  openings: [29.10, 31.10, 26.21, 26.61, 21.19, 23.14, 28.06],
  piers: HOLZ.pierFractions, pierWidth: Math.round(HOLZ.pierWidth), deckWidth: 5,
  eave: Math.round(HOLZ.eave), ridge: Math.round(HOLZ.ridge), parapet: Math.round(HOLZ.parapet), chapels: HOLZ.chapels,
  length: Math.round(29.10 + 31.10 + 26.21 + 26.61 + 21.19 + 23.14 + 28.06 + 6 * HOLZ.pierWidth),
};
```

- [ ] **Step 4: Run, expect PASS.** If `Math.round(HOLZ.pierWidth)` makes the block length differ by more than 1 from 203.7, keep the real figure in the test and fix `BRIDGE.length` to the sum of the rounded openings plus the block-wide piers, then adjust the pierFractions positions to whole blocks in Task 2.
- [ ] **Step 5: Commit** `feat(hideout): block registry, noise and bridge dimensions for the block world (#2066)`

### Task 2: Voxel grid: terrain, river, bridge

**Files:** `blockworld.js`, `tests/blockworld.test.mjs`

- [ ] **Step 1: Write the failing tests** (append to `tests/blockworld.test.mjs`)

```js
import { buildGrid, getBlock, columnTop } from '../blockworld.js';

test('GRID_Built_IsDeterministicAndHasARiverAndABridge', () => {
  const g = buildGrid(), g2 = buildGrid();
  assert.deepEqual(g.stats, g2.stats);
  assert.ok(g.stats.water > 5000, 'a river');
  assert.ok(g.stats.planks > 500 && g.stats.roofTile > 500 && g.stats.stone > 100, 'bridge deck, roof and piers');
});

test('BRIDGE_DeckHeightAndClearance_EveryDeckColumnIsWalkableEndToEnd', () => {
  const g = buildGrid(), c = WORLD.size / 2, { deckY } = g.bridge;
  for (let b = -Math.floor(BRIDGE.length / 2); b <= Math.floor(BRIDGE.length / 2); b++) {
    assert.equal(getBlock(g, c, deckY, c + b), BLOCK_IDS.planks, `deck at ${b}`);
    for (let y = deckY + 1; y <= deckY + BRIDGE.eave - 1; y++) assert.equal(getBlock(g, c, y, c + b), 0, `headroom ${y} at ${b}`);
  }
});

test('BRIDGE_Roof_GabledToTheRealRidgeHeight', () => {
  const g = buildGrid(), c = WORLD.size / 2, { deckY } = g.bridge;
  assert.notEqual(getBlock(g, c, deckY + BRIDGE.ridge - 1, c + 10), 0, 'ridge course');
  assert.equal(getBlock(g, c, deckY + BRIDGE.ridge + 1, c + 10), 0, 'nothing above the ridge');
});

test('BRIDGE_PiersAndChapels_SixPiersToTheRiverBedAndThreeChapels', () => {
  const g = buildGrid();
  assert.equal(g.bridge.piers.length, 6); assert.equal(g.bridge.chapels.length, 3);
  for (const p of g.bridge.piers) assert.equal(getBlock(g, p.i, g.bridge.deckY - 1, p.k), BLOCK_IDS.stone, 'pier under the deck');
});

test('GRID_Terrain_RollsWithinSixBlocksAndTheBanksMeetTheDeck', () => {
  const g = buildGrid(), tops = [];
  for (let i = 0; i < WORLD.size; i += 7) for (let k = 0; k < WORLD.size; k += 7) tops.push(columnTop(g, i, k));
  assert.ok(Math.max(...tops) - Math.min(...tops) <= 6 + g.bridge.deckY - WORLD.base + 8);
  assert.ok(columnTop(g, WORLD.size / 2, 2) >= WORLD.base - 1, 'bank at the Säckingen end');
});
```

- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement `buildGrid()`**: a `Uint8Array(size * height * size)` indexed `i + k * size + y * size * size` (`i` along the room's `f`, `k` along `v`); `getBlock(g, i, y, k)`, `columnTop(g, i, k)` (highest non-air, non-leaves-free solid; counts planks, stone, roofTile and water surface as the walking height: water returns its top). Steps in order: (1) terrain height `WORLD.base + round(fbm(i, k, seed) * 6)`, grass on top, 3 dirt under it, stone below; (2) river: a channel along `i`, centre `k = size/2`, half width `BRIDGE.length / 2 - 6`, banks smoothed with `smooth`, bed at `WORLD.base - 3` of sand, water up to `WORLD.base - 1`, so the deck sits at `deckY = WORLD.base + 2`; (3) bridge along `k`: for each block of `BRIDGE.length`, a 5 wide `planks` deck at `deckY`, two 1 block parapets, wall blocks of `planks` up to `deckY + eave` with `glass` windows every bay, a gable roof of `roofTile` rising one block per two blocks of half width to `deckY + ridge`, six stone piers `pierWidth` blocks along the bridge and as wide as the deck, from the river bed to `deckY - 1`, positions from `BRIDGE.piers` times the length rounded to whole blocks, the three chapels from `BRIDGE.chapels` as `planks` bays with a roof, stuck to the wall at the pier and side; bridge ends bank up to `deckY` with `cobble` ramps; (4) a few block trees (`log` trunk 4 to 6, `leaves` ball) placed with `mulberry32(seed)` away from the river and bridge; (5) `stats` = a count per block name, `bridge = { deckY, piers: [{ i, k }], chapels: [...], length }`.
- [ ] **Step 4: Run, expect PASS.** Do not change the tests to make them pass; if a number is wrong, fix `buildGrid`.
- [ ] **Step 5: Commit** `feat(hideout): voxel grid with river and the Holzbrücke in blocks (#2066)`

### Task 3: Chunk mesher, ground and colliders

**Files:** `blockworld.js`, `tests/blockworld.test.mjs`

- [ ] **Step 1: Write the failing tests** (append)

```js
import { meshChunk, blockColliders, groundAtLocal } from '../blockworld.js';

test('MESH_SingleBlockInAir_EmitsSixFacesAndNothingHidden', () => {
  const g = { size: 4, height: 4, data: new Uint8Array(4 * 4 * 4) }; g.data[1 + 1 * 4 + 1 * 16] = BLOCK_IDS.stone;
  const m = meshChunk(g, 0, 0, { chunk: 4 });
  assert.equal(m.positions.length, 6 * 4 * 3); assert.equal(m.indices.length, 6 * 6); assert.equal(m.uvs.length, 6 * 4 * 2);
});

test('MESH_TwoNeighbours_HideTheSharedFaces', () => {
  const g = { size: 4, height: 4, data: new Uint8Array(4 * 4 * 4) }; g.data[1 + 1 * 4 + 1 * 16] = BLOCK_IDS.stone; g.data[2 + 1 * 4 + 1 * 16] = BLOCK_IDS.stone;
  assert.equal(meshChunk(g, 0, 0, { chunk: 4 }).indices.length, 10 * 6);
});

test('MESH_WholeWorld_StaysUnderTheTriangleBudget', () => {
  const g = buildGrid(); let tris = 0;
  for (let cj = 0; cj < WORLD.size / WORLD.chunk; cj++) for (let ci = 0; ci < WORLD.size / WORLD.chunk; ci++) tris += meshChunk(g, ci, cj).indices.length / 3;
  assert.ok(tris < 600000, `triangles ${tris}`);
});

test('GROUND_OnTheDeck_IsTheDeckTopAndWaterIsNotAWall', () => {
  const g = buildGrid(), c = WORLD.size / 2;
  assert.equal(groundAtLocal(g, c, c), g.bridge.deckY + 1);
  assert.ok(groundAtLocal(g, c, c - 200) < g.bridge.deckY + 1, 'off the patch is not above the deck');
  assert.ok(blockColliders().length === 4, 'the patch edge is closed by four walls');
});
```

- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** `meshChunk(g, ci, cj, { chunk = WORLD.chunk } = {})` (for every block in the chunk, for each of the six directions, emit a quad when the neighbour is air, out of the grid at the side or top, or a transparent block of a different kind; UV from the atlas tile `[col/4, row/4]`, inset by 0.001; top face `faces[0]`, bottom `faces[1]`, sides `faces[2]`; return `{ positions: Float32Array, uvs: Float32Array, indices: Uint32Array }`), `groundAtLocal(g, i, k)` (`columnTop + 1`, clamped to the patch: outside it returns `WORLD.base`, bilinear is not used), and `blockColliders()` (four box colliders at the patch edge in local `a`, `b`, thick 3 m, `h` = 40 m, shaped like the ring colliders in `rooms.js`, so `roomLayout` can shift them with `loc`).
- [ ] **Step 4: Run, expect PASS** and run the full pure suite (`node --test tests/*.test.mjs`).
- [ ] **Step 5: Commit** `feat(hideout): chunk mesher and ground for the block world (#2066)`

### Task 4: Room slot and layout

**Files:** `rooms.js`, `tests/rooms.test.mjs`

- [ ] **Step 1: Write the failing tests** in `tests/rooms.test.mjs`

```js
import { ROOMS2, RINGS, roomLayout } from '../rooms.js';
import { BLOCKWORLD } from '../blockworld.js';

test('ROOMS2_Room6_IsTheBlockWorldWithTheBlocksLook', () => {
  assert.equal(ROOMS2[6].object, BLOCKWORLD); assert.equal(ROOMS2[6].name, 'Block world'); assert.equal(ROOMS2[6].look, 'blocks'); assert.equal(ROOMS2[6].signed, false);
  const L = roomLayout(6, ROOMS2[6], RINGS[1]);
  assert.equal(L.look, 'blocks'); assert.equal(L.trees.length, 0); assert.equal(L.paths.length, 0); assert.equal(L.basin, null);
});

test('BLOCKROOM_GroundAt_FollowsTheBlocksAndTheBridgeDeckIsReachable', () => {
  const L = roomLayout(6, ROOMS2[6], RINGS[1]), [cx, cz] = L.centre;
  assert.ok(L.groundAt(cx, cz) > L.y, 'the deck stands over the room floor');
  assert.equal(L.groundAt(cx, cz), L.y + L.blocks.deckTop);
});

test('BLOCKROOM_Spawn_IsNotBlockedAndReachesTheBridge', () => {
  const L = roomLayout(6, ROOMS2[6], RINGS[1]);
  assert.ok(!L.colliders.some(o => inside(o, L.spawn.x, L.spawn.z, CAR_R)), 'free at the spawn');
});
```

(`inside` and `CAR_R` are the helpers already at the top of `tests/rooms.test.mjs`.)

- [ ] **Step 2: Run** `node --test tests/rooms.test.mjs`, expect FAIL.
- [ ] **Step 3: Implement.** In `blockworld.js` export `BLOCKWORLD = { key: 'blockworld', size: WORLD.size, ... }` (the object's own numbers: `deckTop`, patch half width). In `rooms.js`: import it, add `6: { name: 'Block world', object: BLOCKWORLD, signed: false, look: 'blocks' }` to `TAKEN2` with a `#2066` comment, update the comment above `TAKEN2`, and in `roomLayout`: `const blocks = room.look === 'blocks'`; skip trees (`if (!space && !blocks)`) and paths (`space || blocks ? []`), set `look: ... blocks ? 'blocks' : ...` (the existing `room.look || 'meadow'` already carries it), `groundAt: blocks ? (x, z) => Y + groundAtLocal(grid, ...localOf(x, z)) : () => Y` where the local grid coordinates come from the room frame (`i = (x - cx) . f + size/2`, `k = (x - cx) . v + size/2`; build the grid once per module, lazily), add `blockColliders()` shifted by `loc(...)`, and expose `blocks: { deckTop }`. Do not change the layout of any other room.
- [ ] **Step 4: Run** the full `node --test tests/*.test.mjs` and expect all PASS (the other rooms' tests untouched).
- [ ] **Step 5: Commit** `feat(hideout): block world slot in ring 2 room 6 (#2066)`

### Task 5: Atlas and chunk meshes

**Files:** `blockworldmesh.js`, `tests/blockworld.test.mjs`

- [ ] **Step 1: Write the failing test** (append; a pure check on the drawing recipe so the atlas needs no canvas)

```js
import { ATLAS, tileRecipe } from '../blockworld.js';

test('ATLAS_EveryTileHasASelfDrawnRecipe_NoImageFiles', () => {
  assert.equal(ATLAS.cols, 4); assert.equal(ATLAS.tile, 16);
  for (let t = 0; t < 14; t++) { const r = tileRecipe(t); assert.ok(r.base && Array.isArray(r.speckle), `tile ${t}`); }
});
```

- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** `ATLAS` and `tileRecipe(t)` in `blockworld.js` (base colour and speckle colours per tile, original palettes, e.g. grass `#5d9b3a`, dirt `#7a5232`), and `blockworldmesh.js` exporting `buildBlockWorld(grid)` which draws the 4x4 atlas on a canvas from the recipes (`mulberry32` speckle, 16 px tiles), makes a `THREE.CanvasTexture` with `magFilter = minFilter = NearestFilter`, `generateMipmaps = false`, `colorSpace = SRGBColorSpace`, and returns a `THREE.Group` with one `Mesh` per non-empty chunk (`MeshLambertMaterial({ map, alphaTest: 0.35 })`, water in a second transparent material with `opacity: 0.7`) and `userData.role = 'blockworld'`; plus `blockworldTriangles(group)`.
- [ ] **Step 4: Run** the pure tests, expect PASS.
- [ ] **Step 5: Commit** `feat(hideout): block atlas and chunk meshes (#2066)`

### Task 6: Build step in game.js, look and debug hook

**Files:** `game.js`, `strings.js`, `CHANGELOG.md`, `CREDITS.md`

- [ ] **Step 1:** In `game.js`: import `buildBlockWorld`, `blockworldTriangles` and `buildGrid`. Add `ROOM.blocks = null` to the `ROOM` object and clear it with the other fields where the room group is disposed (`ROOM.shuttle = null; ...`). Add `function roomBlocks(group, R)` that builds the world group, positions it at `R.centre` (offset so the grid centre is the room centre) with `rotation.y = -R.portal.th`, sets `ROOM.blocks = { built: R.k, chunks, blocks, tris, bridge: {...}, top }`, and call it next to `roomShuttle` in the room build line (`if (R.look === 'blocks') roomBlocks(group, R);`). Skip the meadow for the `blocks` look like for `space` (the `R.look !== 'space'` branch becomes `R.look === 'meadow' || ...` as needed so `blocks` gets neither lawn nor trees). Add a `BLOCKS_LOOK` (bright day sky, sun disc visible: the `sunSprite.visible` line must not hide it) and the `look === 'blocks'` branch next to `SPACE_LOOK` / `DUSK_LOOK` in `setBelowLook` and `fadeBelowLook`. Add `window.__mm.blocks = () => ROOM.blocks && ROOM.built === ROOM.blocks.built ? { ...ROOM.blocks } : null;`.
- [ ] **Step 2:** `strings.js`: the room name in DE `Blockwelt` and EN `Block world` wherever other room names are translated (grep how `Rally hall` / `Space Shuttle Enterprise` are shown; follow that).
- [ ] **Step 3:** `CHANGELOG.md` `[Unreleased]` / Added, newest first, German with an indented `- en:` line, bold keywords, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`: the **Blockwelt** in Ring 2 with the **Holzbrücke** aus Blöcken. `CREDITS.md`: one line crediting `game-voxel-sandbox` (MIT, own project) for the mesher and noise.
- [ ] **Step 4:** Open the page and enter the room by hand once (see Task 7) to check the console is empty.
- [ ] **Step 5: Commit** `feat(hideout): build the block world when its room is entered (#2066)`

### Task 7: Browser test and visual check

**Files:** `tests/test_hideout.py`

- [ ] **Step 1: Write the test** after `test_rallyhall_room_builds_the_hall_and_parks_three_gltf_cars_on_entering` (`tests/test_hideout.py:1280`), copying its way of getting into a room (same fixture `server`, same teleport helper, room index 8 + 6 = 14 for ring 2 room 6). Assert: before entering `window.__mm.blocks()` is `None`; after entering `built === 14`, `chunks >= 300`, `bridge.piers === 6`, `bridge.chapels === 3`, `tris < 600000`, and no console errors; take `page.screenshot(path=str(tmp_path / "blockworld-room.png"))`.
- [ ] **Step 2: Run** `pytest tests/test_hideout.py -k blockworld -x` in the foreground (never in the background), expect PASS. Fix the build, not the test, if it fails.
- [ ] **Step 3: Look at the screenshot**: blocky terrain, pixel textures with hard edges (no blur), a covered wooden bridge with a gable roof across a river. If it is not recognisably the bridge, fix `buildGrid`.
- [ ] **Step 4:** Run the complete suites (`node --test tests/*.test.mjs`, then the rest of `tests/test_hideout.py`) and expect no new failures.
- [ ] **Step 5: Commit** `test(hideout): block world room builds with the bridge (#2066)`
