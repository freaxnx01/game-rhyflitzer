# Design: the hideout hall floor no longer z-fights in front of the lift (#454)

## Problem

Tester feedback 2026-10-23: in the cave in front of the lift the floor flickers. Suspected z-fighting (two coplanar floor surfaces).

## Cause (measured headless)

Probe: the real Hochrhein world loaded under SwiftShader (on `ssh agent-jobs`), a vertical ray at each point through every mesh of the scene
(`THREE.Raycaster` on a scene traversal, hook appended to `game.js` through `page.route`, nothing committed). Hall floor y = 72.3358, lift
centre = hall centre (-712.85, 1528.20), heading 1.658 rad, door A 11 m before the centre.

| point (m before door A / off axis) | meshes hit, top first (y - floor) |
|---|---|
| 12 / 0 (inside T1) | gravel +40 mm, grass (terrain cut) 0 |
| 6, 3, 1, 0 / 0 and 6 / 2.5 | **stone +40 mm, gravel +40 mm**, grass 0 |
| 6 / 6, far side, 20 m off axis | stone +40 mm, grass 0 |
| 1 m into the deck, hall centre | deck box +300 mm, stone +40 mm (and gravel +40 mm on the axis), grass 0 |

- The two coplanar surfaces are the **gravel strip** that runs down T1 to the hall centre and the **concrete disc** of the hall:
  - gravel: `game.js:1986`, `ribbon(a.pts, h.hw, 0.04, 'gravel', ...)`, `onTerrain = true`, hw 4.5 m, from the mouth to the hall centre
    (`hideoutAxis().pts`, `hideout.js:104-107`).
  - stone: `game.js:1987`, `disc(cx, cz, nodeR(hall) - u.wall, 0.04, 'stone', ...)`; `disc` sets `y = terrainH + 0.04` (`game.js:1308`), and `terrainH`
    is the flat hall floor.
  - Both are `terrainH + 0.04` = 72.3758: **0.0 mm apart** (probe resolution 0.1 mm), over a 9 m wide strip from about 23 m before the
    centre to the lift. That is exactly the floor in front of the lift door and under the car.
- Their only separation is the material's polygon offset: `gravel` has -2 / -2 (`world.js:1542`, `SURFACE_DEPTH_OFFSET`), `stone` has none
  (`window.__mm.depthOffsets()` gave gravel -2, stone null). A -2 offset on coplanar triangles that are tessellated differently (ribbon quads
  against disc ring triangles) is a margin of a couple of depth steps; it fails whenever the view is steep (the factor scales with the slope).
- Ruled out: the walkways (#442/#412). `walkways.js` only builds the interior of Bodenackerstrasse 6c (`game.js:1653`, `5064`); no walkway mesh exists in
  the hall. The lift deck (+300 mm), its yellow strips (+295..+345 mm) and the terrain (-40 mm) are not coplanar with anything on the floor.
- Not measured: the flicker itself as pixels. A screenshot of the hall under SwiftShader timed out at 240 s (the whole world is drawn), so the
  link "coplanar pair -> visible flicker" rests on the geometry and the offset arithmetic, not on a captured frame.

## Fix

Separate the two surfaces by a real height. `hideoutBuild` comment says "gravel down T1, a concrete disc in the hall" (`game.js:1984`): the disc is meant to
be the hall floor, so the disc goes up, not the strip:

- `disc(cx, cz, ..., 0.04, ...)` -> `0.06` (`game.js:1987`): the disc lies 20 mm above the strip (about 190 depth steps at 30 m, near 0.5, so the
  polygon offset can no longer flip it).
- The gravel strip visibly ends where the disc begins (it already does everywhere off the axis).
- `window.__mm.rayHits` (`game.js:5852`) learns the `gravel` role, so a test can read both heights.
- Collision and floor height are untouched (`terrainH` is the floor; the disc is 6 cm of drawing).

Alternative rejected: ending the strip at the disc edge. The disc is a 14-gon (`RingGeometry(0, r, 14, 3)`), so a straight strip end leaves gaps of up to
0.6 m that show the green terrain.

## Acceptance

- At 6 m before door A on T1's axis, `rayHits(x, z, floor + 3).stone - .gravel` is >= 0.015 (was 0.000).
- No two floor meshes within 1 mm of each other along the same probe line in the hall (the probe above, repeated, lists none).
- The CHANGELOG has a player-facing line under `[Unreleased]`.

## Assumptions

- **A1** [med] The coplanar gravel/stone pair is the tester's flicker. Rejected: walkways (#442), the lift deck. `game.js:1986-1987` and the probe table show
  0.0 mm between them; no other floor pair is closer than 40 mm. The flicker itself could not be rendered under SwiftShader.
- **A2** [med] Raise the stone disc rather than the strip or end the strip early. Rejected: ending the strip (14-gon gaps, `game.js:1308`); raising the strip
  (`tunnelDark` sits at floor + 0.07, `game.js:1969`, so a 0.06 strip would almost touch it).
- **A3** [high] 20 mm is enough. Rejected: 10 mm. `camera` near 0.5, far 4200 (`game.js:2840`): 24-bit depth step at 30 m is about 0.1 mm.
- **A4** [high] No physics change: floors come from `terrainH` / the cut (`game.js:5329`), the disc is drawing only.

## Consequences

- The hall floor reads 2 cm higher than the strip; the gravel no longer runs under the lift's front half (it was visible there before, by offset only).
- `rayHits` returns one more key (`gravel`); existing callers read named keys.
