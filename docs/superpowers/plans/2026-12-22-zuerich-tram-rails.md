# Zürich tram rails (#2412) — plan

Spec: `docs/superpowers/specs/2026-12-22-zuerich-tram-rails-design.md`. TDD, node `--test` (no browser). Mirror the bike-lane tests (`tests/poc-zuerich-bike-lane-mesh.test.mjs`: fake three.js, stub material cache). All JS under `poc/webgpu-zuerich/js/`. Do not touch `main.js` beyond Task 5 (#2419 edits it too).

### Task 1: Bake script
**Files:** `pipeline/tram_osm.py`, `pipeline/tests/test_tram_osm.py`

Write the failing pytest first on a pure `tram_ways(ways, frame)`: keeps `railway=tram`; drops `bridge`/`tunnel` != no, any `service`, ways with no point in the frame; returns `[[x, z], ...]` rounded to 0.1. Then `read_tram(pbf, meta)` (pyosmium `FileProcessor(...).with_locations().with_filter(KeyFilter("railway"))`, `to_world` from `stations_osm`, as `crossings_osm.read_crossings`) and `main()` with `--pbf --meta --out`, writing `{"format": "TRM1", "ways": [...]}` sorted by first point, printing the count and km to stderr. Frame test: the world box of `meta["bbox"]["lv95"]` via `origin` (see `stations_osm.inside`). Run `python -m pytest pipeline/tests/test_tram_osm.py`.

### Task 2: Pure rail geometry and index
**Files:** `poc/webgpu-zuerich/js/zuerich-tram-marks.js`, `tests/poc-zuerich-tram-marks.test.mjs`

```js
export const TRAM = Object.freeze({ halfGauge: 0.535, railWidth: 0.12, lift: 0.06 });
export function tramRailStrips(pts)        // [[x,z],...] -> quads [[x,z] x4] facing up, 2 rails per segment
export function createTramIndex(ways = []) // { ways, inBox(box) -> polylines clipped to [x0,x1) x [z0,z1) }
```
Tests first: a straight way along +x gives rails at z = ±0.535 each `railWidth` wide, quads wound as `crossingStripes` (positive `upArea`); two consecutive quads share their corner at a bend (mitred via `ribbonNormals` from `zuerich-geom.js`); a way fewer than 2 points gives none; `inBox` returns the part inside a box, a way crossing two touching boxes yields pieces that join at the edge and sum to the full length, a way outside yields nothing, an empty index answers `[]`. Clip each segment to the box (Liang-Barsky), join consecutive kept segments into one polyline.

### Task 3: Share the ribbon laying
**Files:** `poc/webgpu-zuerich/js/zuerich-crossing-mesh.js`, `tests/poc-zuerich-crossing-mesh.test.mjs`

Test first: `addBarOnRibbon(..., lift)` with `lift = 0.06` puts the piece 0.06 m over the plane, the default stays `MARK_LIFT` (the existing tests must pass unchanged). Add the trailing parameter `lift = MARK_LIFT` to `addBarOnRibbon` and `addPiece` (`crossing-mesh.js:161,174`). Export `ribbonHasTriangleAt(ribbon, cells, x, z)`: true when any triangle in the cell contains (x, z) at any height (use `triangleHeight` !== null); test: inside / outside / on a deck.

### Task 4: Tram mesh and material
**Files:** `poc/webgpu-zuerich/js/zuerich-tram-mesh.js`, `tests/poc-zuerich-tram-mesh.test.mjs`, `poc/webgpu-zuerich/js/zuerich-materials.js`, `poc/webgpu-zuerich/js/zuerich-marking-colours.js`

`tramTileSteps(pieces, groundAt, materials, cell, lib = threeLib, ribbon = null)`: a generator like `bikeLaneTileSteps` (`startStep`, `spend`, `surfaceGeometrySteps`, `ribbonCellSteps` with the cells of every quad's box as `dashCells` does). Per quad: with a ribbon, `addBarOnRibbon(..., TRAM.lift)`; when it adds 0 vertices and `!ribbonHasTriangleAt` at the quad centre, lay it on `groundAt + ROAD_LIFT + TRAM.lift` (copy `addStripe`'s fan). Without a ribbon, always the ground lay. Returns a Group `tram` with one Mesh `tram-rails` on `materials.get('tram', 'detail', () => city.createTramRailMaterial())`, or null when nothing is left. Tests first: a rail over a ribbon lies 0.06 over its plane and ends at the road edge; a rail beside the road lies on the ground; a rail under an overhead deck piece is left out (not ground-laid); no pieces gives null; a piece over a gap in cells does not throw. Material: `MARKING_COLOURS.tramRail = 0x3b3e43` (dark steel, matte, `createPaintMaterial` pattern, export `createTramRailMaterial` next to `createCrossingMaterial`).

### Task 5: Wire into the tile, the world and the page
**Files:** `poc/webgpu-zuerich/js/zuerich-tile-mesh.js`, `poc/webgpu-zuerich/js/zuerich-tiled-world.js`, `poc/webgpu-zuerich/js/main.js`, `tests/poc-zuerich-tile-mesh.test.mjs`, `tests/poc-zuerich-tiled-world.test.mjs`, `poc/webgpu-zuerich/CHANGELOG.md`

Tests first: `view.tram.inBox` pieces become a `tram` group in the tile after the `bike-lane` group (`DETAIL_STAGES` unchanged); a view without `tram` (or empty) adds nothing; `createTiledWorld({ ..., tram })` exposes `view.tram` (default `createTramIndex([])`). In `STAGES.markings` (`tile-mesh.js:91`): `const tram = yield* tramTileSteps(view.tram.inBox(tile.box), roadGroundOf(context), materials, tile.cell, lib, context.ribbon); if (tram) group.add(tram);`. In `tiled-world.js` (`:105,:109,:217`) add the `tram` argument, index and `view.tram`. In `main.js` add exactly: `loadOptionalJson(\`${DATA_URL}tram.json\`)` to the `Promise.all` list and its destructure, `tram: tram.ways ?? []` in the return, `tram` into the destructure at the `loadFrame` call and into `createTiledWorld({...})` (`main.js:95-109,242,260`). Keep the diff to these lines. CHANGELOG: German entry with indented `- en:` line under `[Unreleased]`, **Strassenbahn**-Schienen in the Fahrbahn, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`. Run the full `node --test` set for the files touched plus `poc-zuerich-*` tests.

### Task 6: Bake and look check (hand-off, not for the pipeline run)
**Files:** none (verification only)

Needs the regional cut, which a CI runner does not have. After the PR merges, a human on agent-dev runs `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python pipeline/tram_osm.py --pbf <cut.osm.pbf> --meta poc/webgpu-zuerich/data/meta.json --out poc/webgpu-zuerich/data/tram.json`, expects about 94 km of way, commits `data/tram.json`, then one Playwright look file on the GPU browser (`PW_CDP_ENDPOINT`): a street tram stop (Bellevue, Central) at 1920x1080 x2. Check: rails in the asphalt not floating, none over a bridge deck, none z-fighting a zebra, off-street track visible on the grass.
