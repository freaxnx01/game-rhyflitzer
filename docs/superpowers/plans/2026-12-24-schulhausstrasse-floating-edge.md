# Schulhausstrasse floating edge (#2620) Implementation Plan

**Goal:** the Schulhausstrasse service road (w220028626) beside Kirchgasse at the Gemeindehaus Sisseln no longer floats up to
4.2 m over the ground; Kirchgasse stays unburied.

**Architecture:** `roadFitAt` stays as is. Cells where the 4 m fit leaves a road's own edge > 0.3 m under its profile become
1 m patches in the cut registry (`CUT_CELLS`/`CUT_BASE`), filled by a new pure `splitFitAt` (1 m margin, nearer carriageway
wins between two bands). Spec: `docs/superpowers/specs/2026-12-24-schulhausstrasse-floating-edge-design.md`.

**Global constraints:** buildless, no new packages. Small change: run only the affected tests (the listed node tests, the new
Playwright file, `tests/test_light_road_ground.py`, the fingerprint test), not the full suite. Browser tests run in the
foreground; push before starting them.

### Task 1: `splitFitAt` in world.js (TDD)

**Files:** `world.js`, `tests/world.test.mjs`

- [ ] Write the failing tests in `tests/world.test.mjs` next to the `#1152 roadFitAt` tests (reuse `cands`, `fitRoad`,
  `fitMargin`):

```js
import { splitFitAt } from '../world.js';
// a low road (8 m) along z = 0 and a high road (13 m) along z = 11, both w 5: edges 6 m apart (Kirchgasse / Schulhausstrasse)
const SPLIT_LOW = { pts: [[0, 0], [100, 0]], w: 5, zp: Array.from({ length: 26 }, () => 8), zpFrom: 0, zpLen: 100 };
const SPLIT_HIGH = { ...SPLIT_LOW, pts: [[0, 11], [100, 11]], zp: SPLIT_LOW.zp.map(() => 13) };
test('splitFitAt_BesideTheHigherRoadsEdge_KeepsItsProfile', () => {
  const m = 10, mg = fitMargin(16), lo = fitRoad(SPLIT_LOW, () => m, mg), hi = fitRoad(SPLIT_HIGH, () => m, mg), all = [...cands(lo), ...cands(hi)];
  assert.equal(splitFitAt(all, 50, 11 - 2.5 - 1, m, mg), 13 - m);   // 1 m past the high road's edge
  assert.equal(splitFitAt(all, 50, 2.5 + 1, m, mg), 8 - m);         // 1 m past the low road's edge
});
test('splitFitAt_OnACarriageway_LowestWinsAsInRoadFitAt', () => {
  const m = 10, mg = fitMargin(16), lo = fitRoad(SPLIT_LOW, () => m, mg), hi = fitRoad({ ...SPLIT_HIGH, pts: [[0, 4], [100, 4]] }, () => m, mg);
  assert.equal(splitFitAt([...cands(lo), ...cands(hi)], 50, 2, m, mg), 8 - m);   // overlapping carriageways: the low one
});
test('splitFitAt_SingleRoad_EqualsRoadFitAt', () => {
  const m = 10, mg = fitMargin(16), lo = fitRoad(SPLIT_LOW, () => m, mg);
  for (const z of [0, 3, 4.5, 6, 9]) assert.equal(splitFitAt(cands(lo), 50, z, m, mg), roadFitAt(cands(lo), 50, z, m, mg));
});
```

- [ ] Run `node --test tests/world.test.mjs`: the three fail (no export).
- [ ] Implement `export function splitFitAt(cands, x, z, m, margin)` right after `roadFitAt` (reuse `segFoot`,
  `nearerNeighbour`, `fitDelta`): collect per candidate `{ d, t, delta, f }` (same skips as `roadFitAt`). If some candidate
  has `d < f.hw` return the lowest delta of those. Else, among candidates with `d <= f.hw + margin`, return the delta of the
  one with the smallest `d - f.hw` (tie: lower delta). Else return `roadFitAt(cands, x, z, m, margin)`. Comment cites #2620.
- [ ] Run `node --test tests/world.test.mjs tests/dual.test.mjs`: all pass. Commit `fix(world): splitFitAt, nearer carriageway wins between two fit bands (#2620)`.

### Task 2: 1 m conflict cells in terrainpatch.js

**Files:** `terrainpatch.js`, `hochrhein-patchprep.js`

- [ ] In `terrainpatch.js` add `conflictCells()`, called in `buildFit` right before `yieldCells()` (full) and before
  `buildCoarseFit()` (light: call it at the top of `buildFit` so both profiles get the same cells). For every
  `f` of `FIT_ROADS` (skip `f.embankEnds` roads and `CUT_FIT_ROADS`), walk `t` every 2 m along `f.pts`; at both sides
  `d = f.hw + 0.5` take `x, z`, `m = meshH(x, z)`, `cands = gridQuery(FIT_GRID, x, z, 0.5)`; if
  `m + roadFitAt(cands, x, z, m, FIT_MARGIN) < f.h(t) - GAP_WARN` (import `GAP_WARN` from `groundgap.js`) mark cell
  `i,j` of `(x, z)` unless it already is in `CUT_CELLS`.
- [ ] For each marked cell fill a `(CUT_N+1)^2` patch: vertex `(x, z)` on 1 m steps,
  `y = Math.min(m + splitFitAt(cands, x, z, m, fitMargin(CUT_N)), underLiftedDeck(x, z))` with `m = meshH(x, z)` and the
  cell's candidates (`gridQuery` at the cell centre, `cellR` as in `buildFit`). Snap the four sides to the neighbour's
  coarse edge with `snapSeamEdge(side, CUT_N / FIT_N)` where the neighbour is not itself a conflict/cut cell (#1243), so
  no crack. Store with the existing `keep`-style registration: `CUT_CELLS.set(key, p)`, `CUT_BASE.set(key, meshPatch)`
  (the unfitted mesh at the same vertices, so `unfittedH` stays the pre-fit ground).
- [ ] Add `conflict: <count>` to `FIT_STATS` (also in `applyBaked`) and export what `hochrhein-patchprep.js` must pass in
  (`GAP_WARN` import, `fitMargin` if not already in scope).
- [ ] `node --test tests/world.test.mjs tests/lightfit.test.mjs tests/roadbuild.test.mjs`: pass. Commit.

### Task 3: regression test at the Gemeindehaus Sisseln

**Files:** `tests/test_schulhaus_ground.py`

- [ ] New Playwright test in the style of `tests/test_light_road_ground.py` (`server`, `start_ready`, `needs_world`,
  `pytest.mark.parametrize("profile", ["full", "light"])`, `?season=green&advent=0&gfx=<profile>`, `state='attached'` for
  `#startbtn`). In the page `import('./groundgap.js')` and run `edgeGaps(1700, -440, 30, 0.5, { surf: mm.roadSurf, top: mm.roadTop, ground: mm.terrainAt })`.
  Assert `n > 50`, `max <= 0.3` (GAP_WARN), and print near/mean/max. Second check, Kirchgasse not buried: for x from
  1655 to 1715 step 1 at the Kirchgasse axis points (nearest point on w220028623 via the world JSON or hard-coded
  `[[1651.9,-454.8],[1696.1,-445.7],[1709.5,-440.9]]`), `terrainAt - roadTop <= 0.2`.
- [ ] Docstring: issue, the measured before values (full max 4.19, light 3.90, n 1003), slow, foreground.
- [ ] Commit and push, then run it in the foreground (GPU browser via `PW_CDP_ENDPOINT` if set): must pass.

### Task 4: regenerate bakes and hashes

**Files:** `terrainbake.js`, `data/bake_hochrhein_full_terrain.bin`, `data/bake_hochrhein_light_terrain.bin`, `data/bake_hochrhein_light_fine.bin`, `data/bake_hochrhein_light_fields.bin`, `data/bake_hochrhein_light_ground.bin`, `data/bake_hochrhein_full_roads.bin`, `data/bake_hochrhein_light_roads.bin`, `datahash.js`

- [ ] Bump `BAKE_VERSION` in `terrainbake.js` (terrainpatch output changed).
- [ ] Run in order: `node pipeline/bake_terrain.mjs`, `node pipeline/bake_fields.mjs`, `node pipeline/bake_ground.mjs`,
  `node pipeline/bake_roads.mjs`, then `node pipeline/data_hashes.mjs` last (data/README.md). Commit only files that changed.
- [ ] `node --test tests/terrainbake-drift.test.mjs tests/fieldbake-drift.test.mjs tests/datahash-drift.test.mjs`: pass.

### Task 5: re-record world fingerprints

**Files:** `tests/world_fingerprint/hochrhein.json`, `tests/world_fingerprint/hochrhein-light.json`, `tests/world_fingerprint/hochrhein-era.json`, `tests/world_fingerprint/hochrhein-future.json`

- [ ] `RECORD_WORLD_FINGERPRINT=1 python -m pytest tests/test_world_fingerprint.py -q`, then
  `RECORD_WORLD_FINGERPRINT=2 python -m pytest tests/test_world_fingerprint.py -q`, then once without the variable: pass.
- [ ] Commit the changed baselines.

### Task 6: neighbouring checks and changelog

**Files:** `CHANGELOG.md`

- [ ] Run `python -m pytest tests/test_light_road_ground.py -q` in the foreground: pass (light vs full parity unchanged).
- [ ] Under `[Unreleased]` add (time from `TZ=Europe/Zurich date '+%F %H:%M'`):
  `` - `<time>` At the **Gemeindehaus Sisseln** the school's access road no longer **floats** over the slope down to the Kirchgasse. ``
- [ ] In the PR body: before/after `edgeGaps` numbers for both profiles and the `FIT_STATS.conflict` count.
