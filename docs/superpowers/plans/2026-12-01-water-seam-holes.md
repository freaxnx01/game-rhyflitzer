# Water-edge seam holes (#1243) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the slits in the ground mesh at the water's edge, through which the evening sky shows as "orange triangles".

**Architecture:** The 1 m (CUT, `CUT_N = 16`) and 4 m (FIT, `FIT_N = 4`) terrain patches sample `groundVertex` at every vertex. A coarser neighbour draws one straight edge between its own nodes. Near water, `groundVertex` lowers the riverbed non-linearly (`wl - bedDepth(rd)`), so the fine edge leaves the coarse edge and a slit opens. The fix: the vertices on a patch side that borders a coarser cell are set to the coarser cell's straight-line edge (height and colour). A second, rarer cause is `waterSurface`'s `level ?? 0` fallback. In the real world it sinks vertices to y ≈ 0 where the river distance field says "water" but no water polygon gives a level; the worst measured case is 73 m deep.

**Tech Stack:** Vanilla JS ES modules (`world.js`, `index.html`), node tests (`tests/*.test.mjs`), pytest + Playwright (`tests/test_*.py`).

**Spec:** Issue #1243 and its diagnosis.
- 489 seams on the whole map are open by more than 0.3 m, and all of them are at water.
- **Spot 1:** x 1254.2 / z -14.0. FIT cell `369,148` meets a coarse cell at x = 1231.34, with a slit up to 1.29 m between z 18.2 and 34.2.
- **Spot 2:** near Wallbach, around x -2300.7. Slits up to 3.0 m along z = 434.2 and z = 418.2.

## Global Constraints

- Use Test-Driven Development for every task: write a failing test first, watch it fail, implement minimally to pass, verify green.
- Buildless game: no new dependencies, no `package.json`.
- Run memory-heavy jobs under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`, and run Playwright in the foreground.
- Browser tests: run only the affected Playwright file, not the full suite.
- Watch for name collisions: a new import into `index.html` must not reuse an existing top-level name, or the module dies.
- Add a CHANGELOG entry under `[Unreleased]` → `Fixed`, written for players, timestamped `TZ=Europe/Zurich date '+%F %H:%M'`, with 1–3 bold keywords.
- Every commit references #1243.

## Review Focus

- A patch side next to a **finer** cell, or next to a cell of the same resolution, must stay unchanged. Only the finer side snaps; otherwise a new slit opens on the other side.
- Corner vertices are shared grid nodes and must never move.
- The hand-traced world (no `L`, or `REAL` false) still has its water at level 0. Its callers pass `0` explicitly.
- Cells on the grid border have no neighbour cell: leave those sides alone.
- Colours snap together with heights, so there is no sand-coloured streak on the snapped grass edge.

---

### Task 1: Pure seam helper and the water-level fallback (world.js)

**Files:**
- Modify: `world.js`. Add `snapSeamEdge` next to `fitMargin` (~line 639), and change `waterSurface` at line 881.
- Test: `tests/world.test.mjs`. The existing `waterSurface` block is around lines 100–115.

**Interfaces:**
- Produces `export function snapSeamEdge(values, step)`.
  - `values` is the array of the n+1 samples along one patch side.
  - `step` is the number of fine segments per coarse segment and divides n.
  - It returns a new array. Samples at indices that are multiples of `step` are unchanged; every other sample is linearly interpolated between them.
  - `step <= 1` returns an unchanged copy.
  - Works on plain numbers. Task 2 calls it once per colour channel.
- Changes `waterSurface(riverDist, level)`: it now returns `null` when `level` is `null` or `undefined` (no polygon level means dry), and `level` when `riverDist < 0`, else `null`.

- [ ] **Step 1: Write the failing tests**
  - `snapSeamEdge([0, 5, 1, 7, 4], 4)` deep-equals `[0, 1, 2, 3, 4]`.
  - `snapSeamEdge([0, 9, 2, 9, 4], 2)` deep-equals `[0, 1, 2, 3, 4]`.
  - `snapSeamEdge([3, 8, 1], 1)` deep-equals `[3, 8, 1]`.
  - The input array is not mutated.
  - Replace the two assertions `waterSurface(-5, null) === 0` and `waterSurface(-5, undefined) === 0` with `=== null`. This is a deliberate contract change for #1243; the comment should say "no polygon level -> dry (#1243); the hand path passes 0 explicitly".
- [ ] **Step 2: Run the tests and confirm they fail.** Run `node --test tests/world.test.mjs`. Expected: `snapSeamEdge` is not exported, and the `waterSurface` null cases fail.
- [ ] **Step 3: Implement both changes** in `world.js`.
- [ ] **Step 4: Run the tests and confirm they pass.** Run `node --test tests/world.test.mjs`, then the whole `node --test tests/*.test.mjs` suite. Both must be green.
- [ ] **Step 5: Commit:** `fix(world): no water level without a water polygon; seam snap helper (#1243)`

### Task 2: Snap patch sides to coarser neighbours (index.html) and pin it in the browser

**Files:**
- Modify: `index.html`.
  - `patchGeo`, around lines 3007–3016 (`const patchGeo = (i, j, n, flips = null) => {`).
  - The `import { … } from './world.js'` line: add `snapSeamEdge`.
  - The `__mm` debug hooks next to `window.__mm.rayHits` (~line 6416).
- Test: a new file, `tests/test_water_seams.py`. Use the fixtures and page-loading pattern of an existing real-world test such as `tests/test_fridolinsinsel.py`.
- Modify: `CHANGELOG.md`.

**Interfaces:**
- Consumes `snapSeamEdge(values, step)` from Task 1.
- Produces `window.__mm.rayFirst(ox, oy, oz, dx, dy, dz, maxDist)`. It raycasts against the grass meshes only (the role `grass` that `parts.grass` builds) and returns `{ dist, x, y, z }` of the first hit, or `null`.

- [ ] **Step 1: Write the failing Playwright test** `test_no_sky_through_the_ground_at_the_water_edge`. Load the real world as the existing tests do, then make two assertions:
  - `__mm.rayFirst(1240, 11.5, 22.2, -1, 0, 0, 40)` is not `null`, and its `x >= 1231.0`. This is spot 1: today the ray passes through the slit.
  - For each `z` in `[418.2, 434.2]`, take the offending x near -2300.7. Cast the ray horizontally across the seam from 0.5 m above the lower side of the coarse edge, aimed at the seam. Confirm it hits grass within 10 m.
  - Before writing the assertion, measure the right origin with the hook (print the coarse and patch heights there), and pick an origin that misses today.
- [ ] **Step 2: Run it and confirm it fails.** Run `pytest tests/test_water_seams.py -x` under the memory cap. Expected: the hook is missing, then, once the hook exists, the ray passes through (`null`, or a hit beyond the seam).
- [ ] **Step 3: Implement the snap in `patchGeo`.**
  - **Neighbour resolution:** after heights and colours are written, look at each side. The side vertices are at x = cell min/max, or at z = cell min/max; find them by position, not by index order. Get the neighbour's resolution with `res(i2, j2) = CUT_CELLS.has(k) ? CUT_N : FIT_CELLS.has(k) ? FIT_N : 1`, where `k = i2 + ',' + j2`.
  - **When to snap:** only if the neighbour is inside the grid and `res < n`. Then apply `snapSeamEdge` to that side's y values, and to r, g and b separately, with `step = n / res`, ordered along the side.
  - **What stays:** interior vertices and corner vertices stay as they are. Recompute vertex normals after the snap.
  - **Cave cells:** a neighbour that is a cave cell is drawn by `cellTris`, not by `patchGeo`. Treat it as `CUT_N` (no snap), and add a one-line comment saying so.
  - **Water level:** `waterLevelAt` (~2068), the ground at ~2100 and `boundaryY` (~3748) already pass `0` for the hand path. They pick up Task 1's dry fallback with no change.
- [ ] **Step 4: Run the tests and confirm they pass.**
  - `pytest tests/test_water_seams.py` passes.
  - `node --test tests/*.test.mjs` stays green.
  - Re-run the browser tests that read the terrain heights near water: `tests/test_fridolinsinsel.py` and `tests/test_bridge_ends.py`. Both stay green. If one is red, re-run it on `main` first to tell a pre-existing failure from a new one.
- [ ] **Step 5: Add the CHANGELOG entry** under `[Unreleased]`, `### Fixed`. For example: "No more **orange triangles** at the water's edge: the ground along rivers and lakes has no more gaps the evening sky shows through."
- [ ] **Step 6: Commit:** `fix(world): close the ground seams at the water's edge (#1243)`
