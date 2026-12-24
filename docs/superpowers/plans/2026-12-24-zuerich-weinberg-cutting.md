# Weinbergstrasse wall, dead-end wedge and cutting artefacts (#2621) Implementation Plan

**Goal:** The Weinbergstrasse wall stands from Central to z -709 with no slope, wedge or notch, and five new patrol kinds find such artefacts.

**Architecture:** Fix `buildCuttings` (deep tubes, way joins, short-run plateau), the terrain lift beside a corridor, re-bake `data/cuttings.json`; add five pure checks to `zuerich-patrol-checks.js` and wire them into the tile scan.

**Spec:** `docs/superpowers/specs/2026-12-24-zuerich-weinberg-cutting-design.md` (the rules, numbers and the reasons; read it first)

## Global Constraints

- Only `poc/webgpu-zuerich/`, `tests/` change. No new dependency; do not edit `version.js`. Find code by the quoted text, not line numbers.
- Tests first, per task. Never edit a test to make it green, except the one the spec names in Task 7.
- No Playwright in the pipeline run (no GPU browser): push, open the draft PR, say so. The re-bake is `node poc/webgpu-zuerich/tools/cuttings.mjs` (seconds, any machine; no heavy job).
- `data/cuttings.json` is committed in the same PR as the generator change. Check `grep -rn cuttings tests/world_fingerprint tests/test_world_fingerprint*.py` finds nothing; if it does, re-record those keys in this PR.
- Real-case tests read ids only from the fixture of Task 1; against the new bake find a cutting by position, ids change when ways join.

## Review Focus

- The deep-tube rule keeps Milchbuck and portal ground untouched (Task 4).
- `joinCuttings` direction handling for a way drawn the other way (Task 5).
- The lift change leaves the wall-line triangles lifted (Task 7).

### Task 1: Fixture and pin tests

**Files:** `tests/fixtures/poc-zuerich/weinberg-cuttings-before.json`, `tests/poc-zuerich-weinberg-cutting.test.mjs`

- [ ] Before any change, write the fixture: from the committed `data/cuttings.json` the cuttings `4687956:1:0`, `560707572:1:0`, `576802235:1:0` as `{ format, cuttings }`.
- [ ] Pin tests on `data/cuttings.json` (`createCuttingIndex`, `steps`): for z -575 ... -593 on the +x side of Weinbergstrasse every step whose middle falls there has wall height (top - floor) of 3 m or more; one cutting runs from z -575 to -709; no cutting end within 1.5 m of (123.1, -607); no dead end near (122.95, -594.84). They are red on `main`. Commit.

### Task 2: Geometry patrol checks

**Files:** `poc/webgpu-zuerich/js/zuerich-patrol-checks.js`, `tests/poc-zuerich-patrol-checks.test.mjs`

- [ ] Extract `endRise(cutting, end, ground)` from `checkCuttingEnd` (its loop); `checkCuttingEnd` keeps its tests green.
- [ ] Add `checkWallFree`, `checkWallGap`, `checkWallEndJump` as the spec table says; ids `wallFree:x,z` etc. as `cuttingEnd`'s; value = peak / gap / rise per m; German text like `cuttingEnd`.
- [ ] Tests on the fixture (real: Seilergraben spike, `4687956:1:0` end with `560707572:1:0` start, `4687956:1:0` dead start with 2 m/m threshold) and clean cases: a long cutting (`checkWallFree` null), a single continuous cutting, a free end. Run `node --test tests/poc-zuerich-patrol-checks.test.mjs`. Commit.

### Task 3: Ground patrol checks

**Files:** `poc/webgpu-zuerich/js/zuerich-patrol-checks.js`, `poc/webgpu-zuerich/js/zuerich-terrain.js`, `tests/poc-zuerich-patrol-checks.test.mjs`, `tests/poc-zuerich-weinberg-cutting.test.mjs`

- [ ] `surfaceHeightAt(surface, x, z)` in `zuerich-terrain.js`: the triangle of the grid cell, then the appended cut triangles, barycentric height; null when none. Test on a flat patch and a cut hole.
- [ ] `checkWallMissing` and `checkTerrainOverRoad` as the spec table says (export `tubeOwnsGround` from Task 4's file for the first; until Task 4 lands, a local stub that is replaced there).
- [ ] Tests: `wallMissing` on a hand-made bank with and without a wall and under a 12 m run limit; `terrainOverRoad` on the real tile 15_6 (as `poc-zuerich-milchbuck-cutting.test.mjs` builds surfaces: `gradeTile`, `cutOf`, `terrainSurface`) with the fixture cuttings: fires near (124, -594.5); clean at (123, -640). Commit.

### Task 4: Deep tubes keep their wall (cause A)

**Files:** `poc/webgpu-zuerich/js/zuerich-cuttings.js`, `tests/poc-zuerich-cuttings.test.mjs`

- [ ] Tests: a rail tube 12 m under a 5 m bank keeps the samples; a tube with its ceiling within `CUTTING.rise` of the floor, a stub without `tunnel.kind` and a hill portal ring still drop them (the existing `tunnelSamples_skipped` stays green).
- [ ] Replace `inTunnel` by exported `tubeOwnsGround(tunnels, x, z, floor)`: `at()` hit with `floor + CEILING[kind] >= floor_road - CUTTING.rise`, else hill portal ring; pass `floors[k]` at its use in `cuttingsOnSide`. Run `node --test tests/poc-zuerich-cuttings.test.mjs`. Commit.

### Task 5: Join cuttings across way changes (cause B2)

**Files:** `poc/webgpu-zuerich/js/zuerich-cuttings.js`, `tests/poc-zuerich-cuttings.test.mjs`

- [ ] Tests: two roads end to end, 0.4 m apart, same side: one cutting, no sample at the joint with top at the ground, `free` = outer ends. A second road drawn the other way joins too (`side` flips). 3 m apart or `hw` 1 m apart: stay two. A chain of three is one.
- [ ] `joinCuttings(out)` after the sort in `buildCuttings`, as the spec describes (merge, reverse, joint sample). Keep `grounds` through the merge. Commit.

### Task 6: Short two-free-ended cuttings keep a plateau (cause C)

**Files:** `poc/webgpu-zuerich/js/zuerich-cuttings.js`, `tests/poc-zuerich-cuttings.test.mjs`, `tests/poc-zuerich-patrol-checks.test.mjs`

- [ ] Rewrite `buildCuttings_shortTwoFreeEndedCutting_fadesOverHalfItsLength` for `D = length / 4` and add: a 22 m run with a 9 m bank has at least half its samples at full top. One free end is unchanged.
- [ ] `fadeIn`: `D = Math.min(CUTTING.runIn, length / (both ? 4 : 1))`. Run both cutting test files. Commit.

### Task 7: No terrain lifted into the carriageway (cause B)

**Files:** `poc/webgpu-zuerich/js/zuerich-cuttings.js`, `tests/poc-zuerich-cuttings.test.mjs`, `tests/poc-zuerich-cutting-mesh.test.mjs`

- [ ] Tests: `liftAt` returns `y` at lat 1 m inside a carriageway of hw 3.5 and still lifts at lat hw + 0.5; `seatAt` on a dead end's end edge at lat 0 returns the unlifted heights.
- [ ] Step 1 of the spec: `insideWall = (hw) => hw`. Run `node --test tests/poc-zuerich-cutting-mesh.test.mjs tests/poc-zuerich-milchbuck-cutting.test.mjs`. If one is red, undo step 1 and do step 2 (the end-edge rule in `sidesAt`) alone. Commit.

### Task 8: Re-bake and check the real case

**Files:** `poc/webgpu-zuerich/data/cuttings.json`, `tests/poc-zuerich-weinberg-cutting.test.mjs`

- [ ] Run `node poc/webgpu-zuerich/tools/cuttings.mjs`; commit the file. The Task 1 pin tests are green; `checkWallFree`, `checkWallGap`, `checkWallEndJump`, `checkWallMissing`, `checkTerrainOverRoad` are quiet on Weinbergstrasse in the new data and fire on the fixture (all five).
- [ ] Run `node --test tests/poc-zuerich-*.test.mjs`. Put the frame-wide counts (dead-end jumps, notches, spikes, missing-wall samples) before and after in the PR text. Commit.

### Task 9: Wire the kinds into the scan and docs

**Files:** `poc/webgpu-zuerich/js/zuerich-patrol-checks.js`, `poc/webgpu-zuerich/js/zuerich-patrol-tiles.js`, `poc/webgpu-zuerich/js/zuerich-tile-mesh.js`, `poc/webgpu-zuerich/README.md`, `tests/poc-zuerich-patrol-checks.test.mjs`

- [ ] `KIND_LABELS` (after `cuttingEnd`: `Stützmauer fehlt`, `Gelände über Fahrbahn`, `Mauer steht frei`, `Mauer hat Lücke`, `Mauerende springt`) and `THRESHOLDS` (3, 0.5, 6, 1.5, 2). Test their order like `kindLabels_cuttingEnd_isTheLastKind`.
- [ ] `scanEntriesSteps`: in the `cuttings` stage add `wallFree` per cutting, `wallEndJump` per dead end, `wallGap` per end pair (bucket the ends in 4 m cells), and in the `roads` stage `wallMissing` and `terrainOverRoad` (the tile build keeps a reference to its cut surface; `drawnAt` = `surfaceHeightAt`). Update the stage test (`scanEntriesSteps_cuttingsStage_yieldsTwoEntriesPerCutting`) only by the new entries, not the old ones.
- [ ] README: add the five rows to the main kinds table with their measure and threshold; if the "Planned kinds" table (PR#2622) is on `main`, delete it. Run the patrol test files. Commit.

### Task 10: Changelog and full run

**Files:** `poc/webgpu-zuerich/CHANGELOG.md`

- [ ] Under `[Unreleased]` / `### Fixed`, newest first, German with an indented `- en:` line, stamp from `TZ=Europe/Zurich date '+%F %H:%M'`: the **Stützmauer** on the Weinbergstrasse stands from Central northwards, **no dark wedge** on the road, no hole in the wall, and short walls keep their full height in the middle.
- [ ] Run `node --test tests/poc-zuerich-*.test.mjs` and the Python patrol tests (`python -m pytest tests/test_patrol.py`). Commit, push, open the draft PR.
