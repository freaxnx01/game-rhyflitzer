# Rütistrasse ramp leak Implementation Plan (#1774)

Spec: `docs/superpowers/specs/2026-12-19-ruti-ramp-leak-design.md`. Root cause: `onRamp` (`hochrhein-patchprep.js:189`) ignores distance, so the new twin-deck ramp of w51688044 (#1328) makes `fitCutRoads` apply the Rütistrasse's own fit in full 28 m away. TDD; the limit of the browser test stays 17.0. Node tests with `node --test`, one Playwright test on the GPU browser (`direnv exec <worktree> pipeline/.venv/bin/python -m pytest <node id> -q`, foreground, never the full suite). Memory-heavy node runs: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 <cmd>`; if one exits 137, stop and report it.

### Task 1: Failing Node test for the ramp reach
**Files:** `tests/ramp_reach.test.mjs`
- Write `tests/ramp_reach.test.mjs` with `node:test` and `loadHochrheinNode({ fitN: 4 })` from `../pipeline/hochrhein-node.mjs` (about 13 s; copy the import style of `tests/terrainbake-drift.test.mjs`).
- Test `onRamp_pointFarFromRampedRoad_fitDoesNotLeak`: at (x -876.5, z 1118) assert `PREP.fitCutRoads(-876.5, 1118, HW.terrain.meshH(-876.5, 1118)) === 0` and `HW.terrain.terrainH(-876.5, 1118)` is between 15.5 and 16.5. Add the Rütistrasse run: for z in 1108, 1112, 1114, 1116, 1120, 1121 at x = -875.3 - (z - 1108) * 0.1, assert `terrainH` is within 0.35 of 15.62, 15.62, 15.70, 15.86, 16.18, 16.18 (the pre-#1328 floors measured on 2ad0e6f3).
- Run it first: `node --test tests/ramp_reach.test.mjs` must FAIL (`fitCutRoads` is -3.36, terrain 13.87 on main).

### Task 2: Bound onRamp by the road's fit reach
**Files:** `hochrhein-patchprep.js`
- In `onRamp` (`hochrhein-patchprep.js:189`) replace `const t = nearestOnPolyline(f.pts, x, z).t;` by `const n = nearestOnPolyline(f.pts, x, z); if (n.d > f.outer) return false; const t = n.t;`. Keep the rest of the line. Extend the comment above it by one sentence: a point beyond the road's own fit reach is not on its ramp, however near the road's end it is (#1774).
- Do not touch `matchTwinDecks`, `rampProfileEnd`, `fitCutRoads` or `besideLowerRoads`; `besideLowerRoads` already tests `n.d < f.outer` (`:199`).
- Run `node --test tests/ramp_reach.test.mjs`: it must pass now.

### Task 3: Re-bake the committed bakes
**Files:** `data/bake_hochrhein_full_terrain.bin`, `data/bake_hochrhein_light_terrain.bin`, `data/bake_hochrhein_full_roads.bin`, `data/bake_hochrhein_light_roads.bin`, `data/bake_hochrhein_light_fields.bin`
- The terrain change makes the bakes stale (`tests/terrainbake-drift.test.mjs`, `roadbake-drift.test.mjs`, `fieldbake-drift.test.mjs`). Run `node --test tests/terrainbake-drift.test.mjs tests/roadbake-drift.test.mjs tests/fieldbake-drift.test.mjs` to see which fail, then re-bake exactly those, terrain first, under the memory cap: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 node pipeline/bake_terrain.mjs`, then `pipeline/bake_roads.mjs`, then `pipeline/bake_fields.mjs`. Each also takes `--check`.
- Re-run the three drift tests: all pass. Commit the `.bin` files with the code change (the pipeline PR diff will show binary changes in every listed file; that is expected).

### Task 4: Verify the browser test and the neighbours
**Files:** none (verification only)
- GPU browser, one node id per call: `tests/test_road_underpass.py::test_rutistrasse_stays_level_under_the_a3` (must pass: max profile at most 17.0, steps at most 0.3, the car reaches z 1135 without a bridge), then `::test_deck_seats_stay`, `::test_rutistrasse_portal`, and `tests/test_kaistenberg_decks.py`.
- If any of those goes red on a number that moved (not the limit of this issue), do not edit its expectation: stop, record the old and new numbers in a PR comment and label the PR `needs-human`.
- Run `node --test tests/ramp_reach.test.mjs tests/terrainbake.test.mjs tests/roadbake.test.mjs`.

### Task 5: Changelog
**Files:** `CHANGELOG.md`
- Add one entry under `[Unreleased]`, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, written for the player and with 1-3 bold keywords: the **Rütistrasse** under the A3 at Stein no longer dips and humps (a dip and a 1.3 m bump behind the motorway deck).
- Add `Closes #1774` to the PR body.
