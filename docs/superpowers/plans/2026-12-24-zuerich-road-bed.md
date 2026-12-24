# Zürich road bed (#1877) Implementation Plan

**Goal:** the drawn ground across a street's carriageway is level, so `checkCarBody` is quiet at the ten cells of the issue.
**Architecture:** a baked `data/road-bed.json` of grid points written into tile heights on load, as `data/rail-bed.json` is
(`zuerich-rail-bed.js`, `tools/rail-bed.mjs`, `gradeTile`). Spec: `docs/superpowers/specs/2026-12-24-zuerich-road-bed-design.md`.
Run tests with `node --test <file>`. Read `zuerich-rail-bed.js` and `tests/poc-zuerich-rail-bed*.test.mjs` first and copy their shape.
No browser run. Never edit the tile data; only the new bake file.

**Global constraints:** `THRESHOLDS.sinking` (0.25 m) stays. `heightAt` and the car code are not changed. `data/cuttings.json`
stays valid (its bake must not read the road bed). Names `Method_State_Expected` in tests.

### Task 1: Failing reproduction at the ten cells

**Files:** `tests/poc-zuerich-road-bed-data.test.mjs`

Load the committed frame as `tests/poc-zuerich-rail-bed-data.test.mjs` does (`frameWith(railBed)`), with a `roadBed` argument that
does not exist yet. Cells (id, x, z): 6,6 146.6 158.1; 17,-5 410.4 -109.9; 6,-17 161.8 -406.3; 6,7 149.0 168.1; 7,12 170.7 291.9;
6,10 150.6 256.6; 16,-6 407.7 -123.5; 5,-19 120.9 -451.3; 6,11 166.2 285.1; -3,-23 -61.3 -531.5. A helper `deepest(view, cell)`:
heading = direction of the nearest drivable ground road in the tile's `data.roads`; sweep +-12 m along it in 0.5 m steps; per step
`bodyAngles` as `zuerich-car.js` `settleBody` calls it (fore/aft `PITCH_REACH`, left/right `CROSS_REACH`, `speed: 5`, `vs: 0`,
`vy: 0`, ground = `view.heightAt`), then `checkCarBody({ x, z, y: ground + RIDE_HEIGHT, th, pitch, roll }, view.heightAt)`; the
deepest `value`. Test `ten cells_withoutRoadBed_areDeeperThanSinking` asserts at least 8 of 10 exceed `THRESHOLDS.sinking` (the
issue says 10; the sweep is the issue's, not the patrol's, so allow 2 off) and is green now. Test `ten cells_withCommittedRoadBed_
areWithinSinking` asserts every cell is at or under 0.25 and is red (no file yet). Add `roadBedJson_isTheRebuildFromTheCommittedTiles`
(red, as the rail-bed one). Commit.

### Task 2: The rule, node-tested on a synthetic slope

**Files:** `poc/webgpu-zuerich/js/zuerich-road-bed.js`, `tests/poc-zuerich-road-bed.test.mjs`

Export `ROAD_BED` (frozen: `hold` = half width + grid step, `slope` 1, `reach` 14, `smooth` 3 samples, `sample` 2, `maxMove` 3,
`least` 0.02) and `roadBedPoints(roads, heightAt, lattice, { cuttingRoads, tunnels, railBed })` returning `[x, z, y]` sorted by z,
then x, rounded to 2 decimals. Failing tests first, on a plane `heightAt = (x, z) => 0.5 * z` with a straight road along x
(w 5, class residential), lattice step 4:
- `roadBedPoints_roadOnASlope_levelsEveryPointInsideHold`: points within hold of z = 0 equal the seat (0) and the cross slope of
  `heightAt` graded through `gradedHeightAt(heightAt, lattice, points)` between z = -2.5 and 2.5 is 0.
- `roadBedPoints_beyondHold_followsTheBankAndMovesLessThanReach`.
- `roadBedPoints_centreLine_keepsItsHeight`: the graded height at the centre line differs from the old by under 0.05 m.
- `roadBedPoints_bridgeAreaFootwayCuttingRoad_leftAlone` (one case each, expect `[]`).
- `roadBedPoints_pointOwnedByRailBed_isSkipped`.
- `roadBedPoints_moveOverMaxMove_skipsTheRoadAndNamesIt`: expose the skipped road ids as a second export `roadBedSkipped`.
Then implement: sample each road's centre line every 2 m (`densified` logic of `zuerich-geom.js`, import `distanceToPolyline` /
`ribbon` helpers there instead of copying), smooth the seat, visit lattice points near it (copy `eachPointNear` from
`zuerich-rail-bed.js`; export it from there rather than duplicating), nearest road wins. Pure, no three.js. Commit.

### Task 3: Bake tool and data

**Files:** `poc/webgpu-zuerich/tools/road-bed.mjs`, `poc/webgpu-zuerich/data/road-bed.json`

Copy `tools/rail-bed.mjs`: `FORMAT = 'RDB1'`, `bakeRoadBed(data)` reads `index.json`, `tiles/*.json` (roads), `tunnels.json`,
`cuttings.json` (road ids of its cuttings) and `rail-bed.json`, builds `heightAt` with `bakeHeightAt` (`tools/cuttings.mjs`) so it does
not depend on itself, and prints the count of points and the skipped roads. Run `node poc/webgpu-zuerich/tools/road-bed.mjs`
(runs in seconds) and commit the file. Check its size (should stay well under 1 MB; if not, raise `least`).

### Task 4: Load the bed in the page

**Files:** `poc/webgpu-zuerich/js/zuerich-portal-batter.js`, `poc/webgpu-zuerich/js/zuerich-tiled-world.js`, `poc/webgpu-zuerich/js/main.js`, `tests/poc-zuerich-road-bed-data.test.mjs`

Failing test first: `gradeTile_roadBed_isWrittenAfterTheRailBed` in the road-bed test file (a point both lists name takes the rail
bed's value, because the bake skips it, so assert the road-bed one is absent). Then: `gradeTile(heights, portals, railBed = [],
roadBed = [])` calls `writePoints(heights, roadBed)` last; `buildTileSteps` and `createTiledWorld({ ..., roadBed = [] })` pass it
(`zuerich-tiled-world.js:64-69,109,138`); `loadFrame` in `main.js:100-115` loads `road-bed.json` with `loadOptionalJson` like
`rail-bed.json` and passes `roadBed: roadBed.points ?? []` into `createTiledWorld` (`main.js:266`). Tasks 1's tests now go green; if
a cell stays over 0.25, tune `ROAD_BED` (hold, slope) in Task 2's file, re-bake, never the threshold. Run
`node --test tests/poc-zuerich-*.test.mjs` fully; the cutting, milchbuck, weinberg and rail-bed tests must stay green. A mesh test
that fingerprints the ground and fails only because grid points moved is re-recorded in this PR.

### Task 5: Patrol kind `roadCrossfall`

**Files:** `poc/webgpu-zuerich/js/zuerich-patrol-checks.js`, `poc/webgpu-zuerich/js/zuerich-patrol.js`, `tests/poc-zuerich-patrol-checks.test.mjs`

Failing tests first: `checkRoadCrossfall_hillsideStreet_reports` (road 5 m wide on `heightAt = 0.5 * z`, expect kind
`roadCrossfall`, value 0.5) and `checkRoadCrossfall_levelStreet_isNull` plus `..._shortRun_isNull` (a run under 6 m). Add the kind to
`KIND_LABELS` ('Strasse hängt quer') and `THRESHOLDS.crossfall` (0.1 rise per m across the carriageway, over a run of 6 m). Function
`checkRoadCrossfall(road, ground)`: every 2 m along a ground road, `abs(ground(left edge) - ground(right edge)) / width` with the
edges at +-half width on the ribbon normal (`ribbonNormals`); the worst run of consecutive samples over the threshold, id by road,
position of the worst sample. Wire it where the other per-road checks are scanned in `zuerich-patrol.js` (copy `checkTerrainOverRoad`'s
call site). Test that the committed frame with the road bed has no finding at the ten cells (add to the data test file).

### Task 6: README and changelog

**Files:** `poc/webgpu-zuerich/README.md`, `CHANGELOG.md`

Add the row to the Checks table under `## Patrol` (the implemented kinds), format of its neighbours: `Strasse hängt quer | per ground
road, every 2 m: the drawn ground's height difference between the two carriageway edges over the width | 0.1 per m over 6 m (#1877)`.
Add the Planned-kinds row first in this docs commit (already there in the enrich commit) and delete it from "Planned kinds" when
implemented. Add a sentence on the road bed beside the rail bed paragraph (`data/road-bed.json`, `tools/road-bed.mjs`, bake after a
re-tile) and list the new tests. `CHANGELOG.md` `[Unreleased]`, one entry stamped with `TZ=Europe/Zurich date '+%F %H:%M'`: hillside
**streets** in Zürich no longer bank up into the car. Final check: `node --test` on the touched test files.
