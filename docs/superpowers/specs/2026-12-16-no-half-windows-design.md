# No half windows on any building (#2180) — design

## Problem

Buildings still show cut windows at wall ends, at the ground and under the eaves. #1962 / PR#2046 only fixed the farm
photo tile. Measured on the screenshot building (OSM 171822676, Winkelackerstrasse 11, flat roof, h 4.0, dsm, 1946–1960):

- It goes through the **flat branch** of `osmBuildingDraw` (`game.js:1578-1582`): not pitched, not industrial, h ≤ 8 →
  `flatWallRole` = `'wall'` (`facadetiles.js`), `facadeType` = `low` with no photo tile → `extrudeFootprint(…, 'wall', …,
  [4, 3])` (`game.js:1463`).
- **Wall ends:** `extrudeFootprint` runs `u` on around the whole ring (`along`), 4 m per tile, so every wall starts and ends
  at an arbitrary point of the tile. The ring's ten walls are 12.1, 5.1, 2.0, 7.1, 8.3, 2.1, 4.6, 11.1, 2.7, 3.3 m; their
  ends fall at u = 3.03, 4.30, 4.80, … tiles — inside a window (TEX.facade's two windows sit at 0.53–1.72 m and 2.27–3.44 m
  of the 4 m tile, `game.js:288`) on most corners.
- **Eaves:** `v` = 0 at `base`, 3 m per row; window glass from 0.625 m to 2.31 m of each row. The wall top is
  `flatRoofLevels(...).top − base` = **4.47 m** (measured terrain), so the second row (3.625–5.31 m) is cut at 4.47 m.
- **Ground:** the ground along the ring rises up to **1.09 m** above `base` (mmh, 8 m grid), over the first row's window
  bottom (0.625 m), so the terrain covers part of the first row on the east walls.

Who else shares the problem (Hochrhein world, 7439 buildings):

| Path | Buildings | Ends | Ground | Eaves |
|---|---|---|---|---|
| flat, role `wall` (TEX.facade, 4×3 tile, `extrudeFootprint`) | 2183 | cut | cut | cut |
| flat, role `hall` (TEX.hall ribbon, [8, wallH]) | 353 | ribbon cut | ok (one tile high) | ok |
| flat, role `hallBand` industrial ([8, wallH]) | 35 | small windows cut | ok | ok |
| gable path `gableHouseWalls` (#901) | 4868 | ok (`facadeColumns`) | cut on a slope away from the door | ok (`facadeRows`) |
| row houses (`rowHouseTile`), Bodenacker 6, landmarks | few | fitted per unit / own models | — | — |

The gable path's rows start at the door's ground (`facadeRows(base, h, dg)`, `game.js:1504`); a face whose ground lies
higher than the first row's window sill shows the row cut by the terrain.

## Design (PoC layout rules, no shader)

Port the Zürich PoC's layout maths (`poc/webgpu-zuerich/js/zuerich-facade-rules.js` `fitBays`,
`zuerich-building-plan.js` `rowStart`/`wallHigh`) as pure helpers in `world.js` next to `FACADE`, and use them in
`game.js`. The game keeps `WebGLRenderer` and its canvas textures; only geometry and UVs change.

1. **`edgeHigh(a, b, groundAt, step = 1)`** (world.js): the highest ground along a wall, sampled every `step` m, ends
   included (PoC `wallHigh`).
2. **`FACADE.sill = 0.2`**: where a window's frame starts, as a share of the storey (TEX.facade frame bottom at canvas
   y 154/192 → 0.198).
3. **`wallRowStart(rows, high)`** (world.js): the index of the first `facadeRows` row whose window bottom
   (`floor0 + k·sh + FACADE.sill·sh`) is at or above `high`; `rows.floors` when no row clears it (PoC `rowStart`: a row the
   ground covers is left out, never cut; a wall with no rows left is plain).
4. **`fitTiles(len, tileW)`** (world.js): whole tiles stretched to the wall, `{ n, tw }`, `n = 0` under `FACADE.minFace`
   (the generic `fitBays`; `facadeColumns` stays as is).
5. **Flat `wall` role** → new `flatFacadeWalls` in game.js, per ring edge: house grid `facadeRows(base, wallH, base)` (the
   same for every edge, so rows line up at corners), `facadeColumns(L)` half-tile columns with `u` restarting at 0 per
   edge, `wallRowStart` per edge; plaster (`'plaster'`) under the first kept row and above `bandTop`, plain plaster on a
   sliver edge or an edge without rows. The flat roof comes from a `flatRoof` helper split out of `extrudeFootprint`.
6. **Flat `hall` / `hallBand`** → per edge `u` restarts at 0 and the 8 m tile is stretched to `fitTiles(L, 8).tw`.
7. **Gable path** → per face `wallRowStart(rows, edgeHigh(face))`; rows under it become plaster. On the door face the door
   column keeps its door; its window rows start at `max(1, k0)`.
8. **Debug hook** `__mm.facadeLayout(id)`: per edge `{ len, n, cw, floor0, sh, floors, k0, high, top }` for the flat-wall
   and gable paths, for the browser check.

No `rr()` / `rnd()` call is added or moved: the seeded colour sequence of every later building stays the same.

## Out of scope

- The PoC's TSL/WebGPU facade shader (recessed openings, per era looks).
- `box()` houses (`house()`, `flatBuilding()`, `game.js:1422-1440`): the hand-traced fallback layout only, not drawn in
  the OSM worlds.
- Row houses, Bodenacker 6 and the swissBUILDINGS3D landmarks (already fitted per unit or own models).

## Testing

- Node: `node --test tests/world.test.mjs` (new helpers, TDD).
- Browser: one new test in `tests/test_house_facades.py`, run alone on the GPU browser
  (`PW_CDP_ENDPOINT=http://192.168.1.120:9223`), checking the `__mm.facadeLayout` invariants for every flat-wall and gable
  building: whole columns (`n·cw = len`), first kept window over the ground, last row under the wall top.
