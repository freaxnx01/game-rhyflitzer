# Zürich patrol: regression kinds (#1941) Implementation Plan

Spec: `docs/superpowers/specs/2026-12-12-zuerich-patrol-regression-kinds-design.md`. Read it first (thresholds, water exception, assumptions A1-A6).

**Do not dispatch together with #1870** (it also edits `zuerich-patrol-checks.js` and `tests/poc-zuerich-patrol-checks.test.mjs`). Keep every new kind in its own functions and its own `KIND_LABELS` / `THRESHOLDS` lines so a later merge is mechanical.

Rules: TDD (failing test first, never edit a test to go green), no dry runs, no Playwright except the one file in Task 6, foreground only. Run node tests with `node --test tests/poc-zuerich-patrol-checks.test.mjs tests/poc-zuerich-bridges.test.mjs`.

### Task 1: pierTilt check and emitted pier vertices

**Files:** `poc/webgpu-zuerich/js/zuerich-bridge-mesh.js`, `poc/webgpu-zuerich/js/zuerich-patrol-checks.js`, `tests/poc-zuerich-patrol-checks.test.mjs`

- In `addColumn` (`zuerich-bridge-mesh.js:129`) push `{ pieceId, top: corners.map(p => at(p, top)), bottom: corners.map(p => at(p, bottom)) }` to a `piers` array on the buffers object (add `piers: []` where `bridgeBufferSteps` creates its buffers; pass it through `addPiers`). The vertices pushed are the ones written to the quads. No change to drawn geometry.
- In the checks file add `checkPier(pier)` returning a `pierTilt` finding or null: centre of top ring vs bottom ring horizontal distance > `THRESHOLDS.pierTilt`, any plan side > `THRESHOLDS.pierSide`, or a plan side > the height (top - bottom). id = `pier:<x>,<z>` rounded to 1 m, x/z = bottom centre, value = the offending number, text German (`Pfeiler ${m1(v)} m schief`).
- Tests (write first): upright 1.4 m column on 6 m -> null; top shifted 0.6 m -> finding; a 1.2 x 9 m slab like the pre-#1791 wall (build the box by hand) -> finding; and one test that builds `bridgeBuffers` for the real Hardbrücke piece from the fixture world (`tests/poc-zuerich-bridges.test.mjs` shows how pieces are made) and expects `checkPier` to return null for every emitted pier and `piers.length > 0`.
- Add `pierTilt: 0.3`, `pierSide: 2.5` to `THRESHOLDS` with a comment naming #1791 / PR#1916 and #1941; label `pierTilt: 'Pfeiler schief'`.

### Task 2: waterOverRail check

**Files:** `poc/webgpu-zuerich/js/zuerich-patrol-checks.js`, `tests/poc-zuerich-patrol-checks.test.mjs`

- `checkWaterOverRail(track, water)`: for each sample i of a `kind === 'ground'` track skip `raised[i]` and `hidden[i]`; level = `waterLevelAt(water, x, z)` (import from `zuerich-water.js`); finding when `level !== null && level > ys[i] + THRESHOLDS.waterOverRail`. One finding per track (worst sample), id = `rail:<track.index>:<cell of sample>` using the existing `cellId`. Text `Wasser ${m1(v)} m über dem Gleis`.
- Tests: track at y 5 under a ring with level 6 -> finding; same with `raised` true -> null; level below seat -> null; track outside every ring -> null. A fixture test: the Zürich HB track field, built with `cutWorld`/`createTiledWorld` as the existing tunnel-rail test does (`poc-zuerich-patrol-checks.test.mjs`, `checkTunnelRoad` tests), yields no `waterOverRail` after #1886; tighten with a hand-made ring over a track to show it does fire.
- `THRESHOLDS.waterOverRail: 0.05` (comment #1589 / PR#1886), label `'Wasser über Gleis'`.

### Task 3: waterSliver check

**Files:** `poc/webgpu-zuerich/js/zuerich-patrol-checks.js`, `tests/poc-zuerich-patrol-checks.test.mjs`

- `checkWaterTriangles(body)`: for each ring run `capSurface(ring, () => body.level)` (import from `zuerich-surface.js`; it is pure in node, three fakes via default `lib` as `zuerich-bridge-mesh.js` does), take each triangle's centroid, and report the first whose centroid is not `pointInRing(ring)` as `waterSliver`; id `sliver:<cellId>`; text `Wasserfläche ausserhalb des Ufers`. Cost: guard with a per-tile cache (water bodies are page-level, check each body once).
- Tests: a convex ring -> null; a ring that earcut triangulates with an outside triangle (build a self-touching bow-tie ring; if three's earcut yields none, assert the pure centroid test on a hand-made triangle list by splitting the function into `triangleCentroidsOutside(ring, positions, indices)` and testing that); all `slice.water` bodies of the fixture -> report the count in the PR (expected 0; if > 0 that IS the #1940 finding, keep the test as `assert.deepEqual(found, [])` only when 0, else file the ids in the PR and relax to the known ids).
- Label `'Wasser auf trockenem Boden'`.

### Task 4: landmark checks

**Files:** `poc/webgpu-zuerich/js/zuerich-patrol-checks.js`, `tests/poc-zuerich-patrol-checks.test.mjs`

- `checkLandmark({ id, bounds, ground, inWater })` (all plain numbers: `bounds` as in `landmarks.state()`, `ground` = `{ min, max }` from `groundUnder`, `inWater` boolean): `landmarkFloat` when `bounds.min[1] > ground.min + THRESHOLDS.landmarkFloat`; `landmarkBuried` when `bounds.max[1] < ground.max + THRESHOLDS.landmarkBuried` or (`!inWater` and `bounds.min[1] < ground.min - 20`). Returns an array. ids `landmark:<id>`, x/z = bounds centre.
- Tests: fixtures from the existing Python test numbers: normal church (foot 3 m under ground.min, top 25 m over max) -> []; foot 2 m over -> float; top 10 m over max -> buried; Rathaus case (`inWater` true, foot 2.8 m under the surface, ground.min between foot and surface) -> [] ; same case with `inWater` false and foot 25 m under -> buried.
- `THRESHOLDS.landmarkFloat: 0.5`, `landmarkBuried: 15`; labels `'Landmark schwebt'`, `'Landmark im Gelände'` (comment PR#1938).

### Task 5: wire into the scanner and the page

**Files:** `poc/webgpu-zuerich/js/zuerich-patrol-checks.js`, `poc/webgpu-zuerich/js/zuerich-patrol.js`, `poc/webgpu-zuerich/js/main.js`, `tests/poc-zuerich-patrol-checks.test.mjs`

- `scanEntriesSteps` (`zuerich-patrol-checks.js:534`): in the bridge stage add one entry per pier from `bridgeBuffers(pieces, [], ground).piers`; in the `rail` loop add `checkWaterOverRail(track, view.water)` next to `checkTunnelRoad`; water bodies whose centre is in the tile box get `checkWaterTriangles` in the `water` stage. Keep the `whereDetailed` wrapper.
- Landmarks: `main.js` passes the patrol a `landmarks()` getter returning `{ id, bounds, ground, inWater }` per loaded model (`landmarks.state()`, `__poc.landmarks.groundUnder` logic at `main.js:809`, `inWater` = any of a 5x5 footprint grid with `waterLevelAt` non-null, as `tests/test_poc_webgpu_zuerich.py:495`); `zuerich-patrol.js` runs `checkLandmark` once per model when it first reports `loaded` (entry at the model centre).
- Test: `scanEntriesForTile` on a fixture tile still returns the old kinds unchanged (existing tests stay green) and contains `pier` entries for a tile with a long bridge.
- Run the full node suite (`node --test tests/`), fix nothing outside this scope.

### Task 6: one browser check (GPU browser)

**Files:** `tests/test_poc_webgpu_zuerich.py`

- One test `test_patrol_reports_no_regression_kinds_on_main`: open the page via the GPU browser (`PW_CDP_ENDPOINT`, never SwiftShader), start `__poc.patrol` over the slice as the existing patrol tests do, wait for completion, assert `counts['pierTilt'] == 0` and `counts['waterOverRail'] == 0` and that the panel has the counter elements for all five new kinds (`.patrol-count[data-kind=...]`). Run only this test, foreground, generous timeout. Commit and push the branch before running it.

### Task 7: changelog

**Files:** `poc/webgpu-zuerich/CHANGELOG.md`

Add under `[Unreleased]` / `### Added`, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```
- `<ts>` Die **Patrouille** meldet jetzt auch **schiefe Brückenpfeiler**, **Wasser über Gleisen**, **Wasserflächen auf trockenem Boden** und **Landmarks**, die schweben oder im Gelände stecken.
  - en: The **patrol** now also reports **tilted bridge piers**, **water over rails**, **water surfaces on dry ground** and **landmarks** that float or sit in the terrain.
```

Finish: PR title `feat(poc): Zürich patrol checks the defects fixed on 2026-12-12 (#1941)`, body `Closes #1941`, list the counts measured per check over the fixtures.
