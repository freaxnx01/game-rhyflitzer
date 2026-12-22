# Zürich bike lanes (#2378) Implementation Plan

**Goal:** a yellow dashed Velostreifen line along the marked road side, laid on the drawn road like the zebra bars. **Spec:** `docs/superpowers/specs/2026-12-21-zuerich-bike-lanes-design.md`.
**Rules:** TDD, node tests only (`node --test tests/<file>`), no full browser suite, no re-tile, do not touch `data/tiles/`. Pure modules take `lib` for three.js like `js/zuerich-crossing-mesh.js`. Foreground runs only.
**Collision note:** branch `fix/1902-zebra-yellow` tunes the crossing material (`js/zuerich-materials.js`, `js/zuerich-marking-colours.js`). Rebase on `origin/main` first. Do **not** edit those two files here; the bike lane takes the shared `crossing` material key, so the tuning applies to it automatically.

### Task 1: Pure dash geometry

**Files:** `poc/webgpu-zuerich/js/zuerich-bike-lane-marks.js`, `tests/poc-zuerich-bike-lane-marks.test.mjs`

- [ ] Tests first (road `{ pts, w, mark, bridge }`, z south):
  - east-heading road `pts [[0,0],[60,0]]`, `w 7`, `cycle-right`: every dash corner has z in `[2.0 - 0.075, 2.0 + 0.075]` (line centre `w/2 - 1.5 = 2.0` on the +z side = OSM right); `cycle-left` the same with negative z; `cycle` both sides.
  - dash 3 m long with a 3 m gap along x; none within 6 m of either end (first dash starts at x >= 6, last ends at x <= 54).
  - `w 5.4` gives `[]`; `bridge: true` gives `[]`; `mark: 'centre'` or `'none'` gives `[]`.
  - a bent polyline (L shape): dashes follow the offset line, no dash is longer than 3 m + 1e-6 along its own axis, each quad winds up (`upArea > 0` as in `crossingStripes`).
  - short road (< 12 m) gives `[]`.
- [ ] Implement `bikeLaneDashes(road)`: `BIKE_LANE = { offsetFromEdge: 1.5, lineWidth: 0.15, dash: 3, gap: 3, endClear: 6, minRoadWidth: 5.5 }` exported; walk the polyline by arc length, offset by the segment normal `(-dz, dx)` (average at corners), cut dash intervals, emit a quad per dash (a dash across a corner becomes one quad per segment piece).

### Task 2: Share the ribbon laying of the zebra mesh

**Files:** `poc/webgpu-zuerich/js/zuerich-crossing-mesh.js`, `tests/poc-zuerich-crossing-mesh.test.mjs`

- [ ] Run the existing crossing-mesh tests first (green baseline).
- [ ] Export `ribbonCellSteps`, `addBarOnRibbon`, `CELL`, `ROAD_LIFT`. Change `ribbonCellSteps(ribbon, wanted)` to take the wanted cell Set; `crossingTileSteps` passes `crossingCells(crossings)`. No behaviour change: add one test that the zebra mesh vertex count on the existing ribbon fixture is identical before and after (record the number from the baseline run).

### Task 3: The bike-lane mesh

**Files:** `poc/webgpu-zuerich/js/zuerich-bike-lane-mesh.js`, `tests/poc-zuerich-bike-lane-mesh.test.mjs`

- [ ] Tests first, with the fake `lib`, `stubCache` and a ribbon fixture as in `tests/poc-zuerich-crossing-mesh.test.mjs`:
  - flat ribbon under a `cycle-right` road: result is a Group `bike-lane` holding one `bike-lane-lines` mesh; every vertex y equals ribbon y + 0.04 (`MARK_LIFT`); every vertex lies inside a ribbon triangle (none past the road edge).
  - a sloped ribbon: vertex y follows the plane, not `groundAt`.
  - a zebra crossing centre 1 m from a dash: that dash is absent; one 10 m away: present.
  - roads without a bike mark, or all too narrow: returns `null`.
  - the mesh uses the material key `crossing` (stub cache records the key).
  - a road passing under a bridge ribbon: no vertex on the overhead deck (`bridgeAccepts` reach, as the zebra test does).
- [ ] Implement `bikeLaneTileSteps(roads, crossings, groundAt, materials, cell, lib, ribbon)`: generator like `crossingTileSteps` (`startStep`, `spend('vertex', ...)` yield per road, `ribbonCellSteps` with the cells the dashes reach, `surfaceGeometrySteps`), `street` reach = `groundAt` at the dash midpoint + `ROAD_LIFT`. Without a ribbon fall back to quads on `groundAt` (as `addStripe`). Material `materials.get('crossing', 'detail', () => city.createCrossingMaterial())`; `receiveShadow` true, `castShadow` false.

### Task 4: Wire into the tile and log it

**Files:** `poc/webgpu-zuerich/js/zuerich-tile-mesh.js`, `tests/poc-zuerich-tile-mesh.test.mjs`, `poc/webgpu-zuerich/CHANGELOG.md`

- [ ] Test first: `buildTile(..., ['roads', 'markings'], fakeLib)` on a tile whose roads include a `cycle-right` road adds a `bike-lane` group; a tile without cycle roads adds none; `DETAIL_STAGES` is unchanged (the existing assertion at line 231 stays).
- [ ] In `STAGES.markings` call `bikeLaneTileSteps(tile.data.roads, view.crossings.crossings, roadGroundOf(context), materials, tile.cell, lib, context.ribbon)` after the crossings and add the group if not null.
- [ ] CHANGELOG `[Unreleased]` (German with indented `- en:` line, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, one `**Velostreifen**` keyword): yellow dashed bike-lane lines along the road edge.

### Task 5: Look check on the GPU browser (one file)

**Files:** none (verification only)

- [ ] Run `node --test tests/poc-zuerich-bike-lane-marks.test.mjs tests/poc-zuerich-bike-lane-mesh.test.mjs tests/poc-zuerich-crossing-mesh.test.mjs tests/poc-zuerich-tile-mesh.test.mjs`; all green.
- [ ] One screenshot on the GPU browser (`PW_CDP_ENDPOINT`, never SwiftShader) of Drahtzugstrasse (way 15055696, `cycle-left`, tile `11_7`, near x 1420, z 1240): the yellow dashes lie on the OSM-left edge of the way (compare osm.org/way/15055696; this way is oneway, so check it is not one reversed), none beyond the kerb, none across the crossing. Attach it to the PR.
- [ ] Open the PR with `Closes #2378`; the PR notes the follow-ups: tram rails issue, bicycle pictograms.
