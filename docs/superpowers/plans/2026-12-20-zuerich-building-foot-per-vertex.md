# Zürich building foot per wall vertex Implementation Plan (#2108)

**Goal:** A building over a tube edge has its wall foot at the tube top over the tube and at its plinth beside it, no gap.
**Spec:** `docs/superpowers/specs/2026-12-20-zuerich-building-foot-per-vertex-design.md`
**Constraints:** buildless, no new packages, keep `plan.foot` and the existing tests of #2072 unchanged (never edit a test to make
it pass). Tests: `node --test tests/poc-zuerich-over-tube.test.mjs tests/poc-zuerich-patrol-checks.test.mjs`. Run node under
`systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`. Only the affected tests, not the full suite.

### Task 1: point-wise tube top, per-point foot, refined columns

**Files:** `poc/webgpu-zuerich/js/zuerich-over-tube.js`, `tests/poc-zuerich-over-tube.test.mjs`

- [ ] Write failing tests first (append to the test file; reuse its `TUBE`, `tunnels`, `ring`):

```js
import { tubeTopAt, footAtOf, wallColumns } from '../poc/webgpu-zuerich/js/zuerich-over-tube.js';

test('tubeTopAt_insideCorridor_returnsTop_outside_null', () => {
  assert.equal(tubeTopAt(45, 0, () => 102, tunnels), 105.5);
  assert.equal(tubeTopAt(45, 20, () => 102, tunnels), null);
  assert.equal(tubeTopAt(45, 0, () => 102, null), null);
});

test('footAtOf_liftsOnlyOverTheTube', () => {
  const footAt = footAtOf(99, () => 102, tunnels);
  assert.equal(footAt(45, 0), 105.5);
  assert.equal(footAt(45, 20), 99);
});

test('wallColumns_overTube_refinesToStep_elseUnchanged', () => {
  const top = [{ x: 0, z: 0, y: 10 }, { x: 4, z: 0, y: 14 }];
  assert.equal(wallColumns(top, false, 1).length, 2);
  const cols = wallColumns(top, true, 1);
  assert.equal(cols.length, 5);
  assert.deepEqual(cols[2], { x: 2, z: 0, y: 12 });
});

test('tubeTopUnder_stillMaxOfTubeTopAt', () => {
  assert.equal(tubeTopUnder(ring(40, 50, -3, 3), () => 102, tunnels), 105.5);
});
```

- [ ] Implement in `zuerich-over-tube.js`: move the per-sample body of `tubeTopUnder` into `tubeTopAt(x, z, ground, tunnels, tubes =
  new Map())` (the `tubes` cache stays shared across the samples of one `tubeTopUnder`), rebuild `tubeTopUnder` as the max of it over
  `footprintSamples(ring)`; add `footAtOf(plinth, ground, tunnels)` = `(x, z) => clipFoot(plinth, tubeTopAt(x, z, ground, tunnels))`;
  add `wallColumns(top, overTube, step)`: for each neighbour pair split into `ceil(len / step)` parts with linear x, z, y; first
  point of the edge kept, last point of the last pair kept.
- [ ] Run the test file: all pass, including the old ones.

### Task 2: the plan carries the per-point foot

**Files:** `poc/webgpu-zuerich/js/zuerich-building-plan.js`, `tests/poc-zuerich-over-tube.test.mjs`

- [ ] Failing test on the real tile (the file's `milchbuckData`, `world`): for each of `MILCHBUCK_BUILDINGS`, build the plan with
  `{ ground: world.heightAt, tubeTop, tunnels: world.tunnels }`, then over `footprintSamples(building.ring, 1)`:
  - sample in a road-tube corridor (`world.tunnels.at` non-null, `kind === 'road'`): `plan.footAt(x, z) >= tubeTopAt(x, z, ...) - 1e-9`;
  - sample outside: `plan.footAt(x, z) - world.heightAt(x, z) <= 0.3` (the measured gap was 3.65 to 4.78 m for three of them);
  - `plan.foot` is unchanged (equals `clipFoot(plan.plinth, tubeTop)`), `plan.walls.some((w) => w.overTube)`.
- [ ] Implement: `buildingPlan` option `tunnels = null`; `plan.plinth`, `plan.footAt = footAtOf(plinth, ground, tunnels)` (on piles a
  constant `() => foot`), each wall `overTube` = any `wallHigh`-step sample on the edge has `tubeTopAt(...) !== null`. Import the
  helpers from `./zuerich-over-tube.js`.
- [ ] Run the test file.

### Task 3: wallGeometry uses the foot per column

**Files:** `poc/webgpu-zuerich/js/zuerich-buildings.js`

- [ ] In `layerSteps` pass `tunnels: view.tunnels` to `buildingPlan` (via an option next to `tubeTopOf`; `buildTileBuildings` already
  has `view`). Replace the `foot` argument of both `wallGeometry` calls by `plan.footAt`.
- [ ] `wallGeometry(ring, footAt, topOf, ground, eaves, facadeSpec, lib)`: `const top = wallColumns(topOf(from, to), facadeSpec.overTubes[i], WALL_STEP)`;
  bottom vertex `(point.x, footAt(point.x, point.z), point.z)`; `uvs.push(along, foot - ground, ...)` with `foot` that value.
  `spec.overTubes = plan.walls.map((w) => w.overTube)` next to `rowStarts`. Import `wallColumns` and `WALL_STEP`.
- [ ] `houses.push`: add `footAt: plan.footAt` to the entry (keep `foot`).
- [ ] Run `node --test tests/poc-zuerich-*.test.mjs` for the building tests that build walls (`grep -l wallGeometry\|buildTileBuildings tests/*.mjs`); fix only code, not tests.

### Task 4: patrol check uses the per-point foot

**Files:** `poc/webgpu-zuerich/js/zuerich-patrol-checks.js`, `tests/poc-zuerich-patrol-checks.test.mjs`

- [ ] Failing tests (next to the `checkHouseInTube_*` ones): a house with `footAt` that is 99 over the tube and 90 beside it (ring
  half over the `overTube` fixture) is a finding only when `footAt` is under `tubeTopAt` over the tube; a house whose `footAt` is
  105.5 over the tube and 90 beside it is `null` (the 90 beside must not be flagged); houses without `footAt` behave as before.
- [ ] Implement in `checkHouseInTube`: `if (house.footAt)` iterate `footprintSamples(house.ring)`, worst `tubeTopAt - footAt` over
  samples where `tubeTopAt` is not null; else the current code path.
- [ ] Run the patrol test file.

### Task 5: changelog, verify on the GPU browser

**Files:** `poc/webgpu-zuerich/CHANGELOG.md`

- [ ] Entry under `[Unreleased]` (German first, indented `- en:` line, Swiss time `TZ=Europe/Zurich date '+%F %H:%M'`): the glazed office
  building at Milchbuck no longer floats on its far side.
- [ ] Targeted check only (GPU browser via `PW_CDP_ENDPOINT`, never SwiftShader): one screenshot of the far side of building
  108323690 (x -332.7, z -1603.1) at 1920x1080 x2; no dark gap under the wall. Run `node --test tests/poc-zuerich-over-tube.test.mjs
  tests/poc-zuerich-patrol-checks.test.mjs`; on the committed frame the patrol reports no `houseInTube`.
