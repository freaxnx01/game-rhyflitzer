# Zürich: walls reach the baked roof (#2659) Implementation Plan

> **For agentic workers:** implement task by task, TDD. Steps use checkbox (`- [ ]`) syntax.

**Goal:** `roofMeshWallTop` makes every wall rise to the roof surface over it, so the patrol's `roof` finding (roof above the walls) disappears for all 36 affected shipped houses, with no per-house case and no data change.

**Architecture:** one pure helper `roofHeightAt` and a changed `roofMeshWallTop` in `poc/webgpu-zuerich/js/zuerich-roof-mesh.js`; `zuerich-buildings.js` already calls `roofMeshWallTop(building, eaves)` and needs no change.

**Tech Stack:** vanilla JS ES modules, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-25-zuerich-roof-wall-top-design.md`

## Global Constraints

- Do not edit `poc/webgpu-zuerich/data/`, `tools/roof-mesh.mjs`, `zuerich-patrol-checks.js`, `.github/workflows/`.
- Keep the module pure (no three.js, no DOM). Keep `roofMeshWallTop(building, eaves)` signature and its return shape: `(from, to) => [{x,z,y}] | null`, both directions.
- Existing tests in `tests/poc-zuerich-roof-mesh.test.mjs` stay green unchanged. Never edit a test to make it pass.
- No browser needed (pure tests only); do not start Chromium.

---

### Task 1: `roofHeightAt`

**Files:** `poc/webgpu-zuerich/js/zuerich-roof-mesh.js`, `tests/poc-zuerich-roof-mesh.test.mjs`

- [ ] **Step 1: failing tests** (append to the test file; it already has `RING`, `HIP`, `GABLE`, `house`):

```js
import { roofHeightAt } from '../poc/webgpu-zuerich/js/zuerich-roof-mesh.js';

test('roofHeightAt_RidgePoint_IsTheRidgeHeight', () => {
  assert.ok(Math.abs(roofHeightAt(house(HIP), 14, 24, 0) - 3) < 1e-6);
});
test('roofHeightAt_EavesCorner_IsZero', () => {
  assert.equal(roofHeightAt(house(HIP), 10, 20, 0), 0);
});
test('roofHeightAt_PointOnASlopeBetweenNodes_Interpolates', () => {
  assert.ok(Math.abs(roofHeightAt(house(HIP), 12, 24, 0) - 1.5) < 0.05);
});
test('roofHeightAt_JustOutsideTheMesh_TakesTheNearestTriangle_FarOutsideIsNull', () => {
  assert.ok(roofHeightAt(house(HIP), 14, 24, 0) !== null);
  assert.equal(roofHeightAt(house(HIP), 50, 50, 0), null);
});
```

- [ ] **Step 2:** run `node --test tests/poc-zuerich-roof-mesh.test.mjs`, expect the new tests to fail (no export).
- [ ] **Step 3: implement.** Export `roofHeightAt(building, x, z, eaves)`: decode with `roofMeshPositions(building, eaves)`; for each triangle compute the xz distance of (x, z) to it (0 inside, else to the nearest edge) and the height there (barycentric inside, linear along the nearest edge). Keep triangles with distance <= `SEARCH = 0.5`; take the smallest distance, and among triangles within 1e-3 of it the highest height; return `null` if none. Add `const SEARCH = 0.5; // m: decimetre rounding and collapsed slivers`.
- [ ] **Step 4:** tests pass. Commit `feat(zuerich): roofHeightAt reads the baked roof's height at a point (#2659)`.

### Task 2: wall tops follow the roof surface

**Files:** `poc/webgpu-zuerich/js/zuerich-roof-mesh.js`, `tests/poc-zuerich-roof-mesh.test.mjs`

- [ ] **Step 1: failing tests** (fixtures reproduce the two shipped patterns; coordinates relative to a ring, nodes in decimetres from `ring[0]`):

```js
// Edge without a `w` entry under a raised roof boundary: today it is level at the eaves (the 284661601 pattern).
const RAISED = { n: [0, 0, 39, 80, 0, 39, 80, 120, 39, 0, 120, 39], t: [4, 5, 6, 4, 6, 7] };   // flat roof 3.9 m over the whole ring
test('roofMeshWallTop_EdgeWithoutWUnderRaisedRoof_RisesToTheRoof', () => {
  const top = roofMeshWallTop(house(RAISED), 100);
  const edge = top([18, 20], [18, 32]);
  assert.deepEqual(edge.map((q) => q.y), [103.9, 103.9]);
});
test('roofMeshWallTop_ListedRingVertexAtZeroUnderRaisedRoof_IsLifted', () => {
  const top = roofMeshWallTop(house({ ...RAISED, w: [[0, 0, 4, 5, 1]] }), 100);
  assert.deepEqual(top([10, 20], [18, 20]).map((q) => q.y), [103.9, 103.9, 103.9, 103.9].slice(0, 4));
});
test('roofMeshWallTop_HipEaves_StaysAtTheEaves', () => {
  assert.equal(roofMeshWallTop(house(HIP), 100)([10, 20], [18, 20]), null);   // the hip's eaves edges stay level (null)
});
test('roofMeshWallTop_GableExisting_Unchanged', () => {
  const top = roofMeshWallTop(house(GABLE), 100);
  assert.deepEqual(top([10, 20], [18, 20]), [{ x: 10, z: 20, y: 100 }, { x: 14, z: 20, y: 103 }, { x: 18, z: 20, y: 100 }]);
  assert.equal(top([18, 20], [18, 32]), null);
});
```

(Adjust the second test's expected length to the real point count of the list you build; the point of it is that no listed ring vertex stays below the roof height over it.)

- [ ] **Step 2:** run, expect the first two to fail.
- [ ] **Step 3: implement.** In `roofMeshWallTop`: after building `tops`, wrap the returned lookup: take the stored list (forward, or reversed backward); for every point set `y = max(y, eaves + roofHeightAt(...))` where `roofHeightAt` is not null; when there is no stored list, compute `h0`, `h1` at `from`/`to`; return `null` if both are <= `eaves + 0.05`, else `[{x:from[0],z:from[1],y:eaves+h0},{x:to[0],z:to[1],y:eaves+h1}]`. Cache the decoded positions per building (compute once per `roofMeshWallTop` call, not per edge). Keep `roofHeightAt` taking the decoded positions through an internal helper so edges do not decode again.
- [ ] **Step 4:** all tests in the file pass, including the untouched older ones. Commit `fix(zuerich): walls rise to the baked roof over them (#2659)`.

### Task 3: shipped-data guard

**Files:** `tests/poc-zuerich-roof-data.test.mjs`

- [ ] **Step 1: add a test** `shippedTiles_EveryMeshedRoof_StandsWithin0_3mOfItsLowestWallTop`: over all tiles in `data/tiles/*.json`, for each building with `hasRoofMesh`, compute `roofBase` = min y of `roofMeshPositions(b, 0)`, `wallTop` = min y over `roofMeshWallTop(b, 0)(ring[i], ring[(i+1)%n]) ?? level 0` for every edge; assert `roofBase - wallTop <= 0.3` (the patrol's `THRESHOLDS.roof`), collecting offenders' ids into the message. Expected today before Task 2: 36 offenders (ids include 284661601, 64260375); after: none.
- [ ] **Step 2:** run it with `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 node --test tests/poc-zuerich-roof-data.test.mjs`; passes after Task 2. If a few houses stay open, widen `SEARCH` in 0.1 steps (max 0.8) rather than adding a case; stop and report if still open.
- [ ] **Step 3:** add `roofMeshWallTop` budget test: 26,052 houses are decoded in the existing data test, so assert the whole guard above runs in under 60 s. Commit `test(zuerich): no baked roof floats over its walls (#2659)`.

### Task 4: changelog and regression runs

**Files:** `poc/webgpu-zuerich/CHANGELOG.md`

- [ ] **Step 1:** under `## [Unreleased]` add `### Fixed` (create it if missing) with a timestamped entry (`TZ=Europe/Zurich date '+%F %H:%M'`), German text plus the indented `- en:` line: **Dächer** in Zürich sitzen wieder auf den Mauern: bei rund 700 Häusern klaffte unter dem Dach ein Spalt (bis 3,9 m), die Wände steigen jetzt bis zum Dach.
- [ ] **Step 2:** run `node --test tests/poc-zuerich-*.test.mjs` (foreground, under the 2 GB cap above) and `python3 tests/select_tests.py` hints if the repo uses it; expect no new failures. If a Zürich test records wall vertex counts or budgets and fails because of this change, re-record it in this PR; leave `tests/test_world_fingerprint.py` (Hochrhein) alone.
- [ ] **Step 3:** commit `docs(zuerich): changelog for the roof wall tops (#2659)`.

### Task 5: before/after check on the GPU browser

**Files:** none (verification only)

- [ ] **Step 1:** only if a camera hook exists on the page: with `PW_CDP_ENDPOINT` (GPU browser, never SwiftShader), look at the two houses (`?at=147.6,17.2,-3.05` and `?at=179.2,-121.1,1.5`) from the side and attach one shot each to the PR; otherwise state in the PR that the check is the node guard of Task 3. Run the patrol once on the tiles around both spots and confirm the `roof` finding is gone (`poc/webgpu-zuerich/tools/patrol_shots.py`, foreground).
