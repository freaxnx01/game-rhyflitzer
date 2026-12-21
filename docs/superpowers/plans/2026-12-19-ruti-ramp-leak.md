# Rütistrasse ramp leak Implementation Plan (#1774)

Spec: `docs/superpowers/specs/2026-12-19-ruti-ramp-leak-design.md`. Two causes, one PR: (1) `onRamp` (`hochrhein-patchprep.js:189`) ignored distance, so the ramp of w51688044 dug the Rütistrasse at z 1112-1128; (2) #1328's `matchTwinDecks` (`:288`) ramps the through A3 carriageway w137276560, and `fitCutRoads` (`:196`) then applies the Rütistrasse's own fit inside the cut's walled arm, a trench at z 1073-1086. TDD; the limit of the browser test stays 17.0 and no expectation is edited. Node tests with `node --test`; browser tests on the GPU browser (`direnv exec <worktree> pipeline/.venv/bin/python -m pytest <node id> -q`, one id per call, foreground, never the full suite). Memory-heavy node runs: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 <cmd>`; exit 137 means stop and report.

Base: PR#2292 (branch `fix/1774-ruti-ramp-leak`) already holds Tasks 1-3 and 5; continue on that branch, do not redo them. Tasks 6-10 are new.

### Task 1: Failing Node test for the ramp reach (DONE on PR#2292)
**Files:** `tests/ramp_reach.test.mjs`
- Done: pins `fitCutRoads` = 0 at (-876.5, 1118) and the pre-#1328 Rütistrasse floors at z 1108-1121.

### Task 2: Bound onRamp by the road's fit reach (DONE on PR#2292)
**Files:** `hochrhein-patchprep.js`
- Done: `onRamp` returns false beyond `f.outer` (`:189`).

### Task 3: Re-bake the committed bakes (DONE on PR#2292, redone in Task 8)
**Files:** `data/bake_hochrhein_full_terrain.bin`, `data/bake_hochrhein_light_terrain.bin`, `data/bake_hochrhein_full_roads.bin`, `data/bake_hochrhein_light_roads.bin`, `data/bake_hochrhein_light_fields.bin`
- Done for the first fix; Task 8 re-bakes after the second.

### Task 4: Verify the first fix (DONE on PR#2292, redone in Task 10)
**Files:** none
- Done: the first fix left the limit test red at 17.2458 (z 1071), the cause Tasks 6-7 fix.

### Task 5: Changelog (DONE on PR#2292, extended in Task 10)
**Files:** `CHANGELOG.md`
- Done: one entry for the first fix.

### Task 6: Failing Node test for the walled-arm trench
**Files:** `tests/ramp_reach.test.mjs`
- Append a test to the existing file (same `loadHochrheinNode({ fitN: 4 })` import). Rütistrasse x at z: `x = -871 - (z - 1071.3) / 49 * 5.8`. For every integer z 1072..1090 sample `HW.terrain.terrainH(x, z)`; assert each value lies in 15.5..16.6 and neighbouring samples differ by at most 0.2.
- Measured on PR#2292 head (red): 16.39 (1072), 15.00 (1073), 14.46, 14.17 (1075), 15.63 (1080), a 1.4 m step. With the fix (green): 16.39, 16.32, 16.24, 16.15 (1075), 15.67 (1081), steps at most 0.09.
- Run `node --test tests/ramp_reach.test.mjs`: the new test FAILS, the two from Task 1 pass.

### Task 7: A walled arm takes no phantom ramp fit
**Files:** `hochrhein-patchprep.js`
- In `fitCutRoads` (`hochrhein-patchprep.js:196`) replace `if (!own.length || inWalledArm(x, z)) return roadFitAt(c, x, z, m, FIT_MARGIN);` by:
  `const walled = inWalledArm(x, z), base = !own.length && walled ? all.filter(({ f }) => CUT_FIT_ROADS.has(f.r)) : c;` and `if (!own.length || walled) return base.length ? roadFitAt(base, x, z, m, FIT_MARGIN) : 0;`. Add a comment: inside a road cut's walled arm with no ramped carriageway there, the ground is the cut's, so a ramp's reach does not make every fitted road dig it (#1774: the Rütistrasse's own fit, 1.4-3.2 m under the cut floor at z 1073-1086).
- Cause (measured): at (-876.5, 1075) the mesh is 17.17, `fitCutRoads` -3.00, terrain 14.17; the point is in a walled arm (`inWalledArm` true all along z 1068-1090) and no ramped road carries it (`own` empty), so the old line applied the fit of every road in the cell (`c = all`, because w137276560's #1328 ramp reaches z 1073-1086, d 8.8-18.5 <= outer 19.5).
- Do not touch `onRamp`, `matchTwinDecks`, `rampProfileEnd`, `besideLowerRoads` or `RAMPED`. Removing `RAMPED.set` from `matchTwinDecks` instead was measured and is wrong: it cures the Rütistrasse but `tests/test_kaistenberg_decks.py` goes red (step 1.888 m at across0) and 26 terrain samples move (Zürcherstrasse x -276..-132 up to 4.9 m, Kaistenberg up to 4.7 m).
- Run `node --test tests/ramp_reach.test.mjs`: all three pass. Measured effect map-wide (fitN 4, 882,672 terrain samples, 3 per 32 m cell): 1 sample changes vs PR#2292 head, by 0.005 m (Kaistenberg, 4295.3/4490.2); the Rütistrasse z 1060-1140 peaks at 16.49 and the Blumenrainweg/Zürcherstrasse cells do not move.
- If a test goes red on a number that moved, do not edit its expectation: record old and new numbers in a PR comment and label the PR `needs-human`.

### Task 8: Re-bake the committed bakes
**Files:** `data/bake_hochrhein_full_terrain.bin`, `data/bake_hochrhein_light_terrain.bin`, `data/bake_hochrhein_full_roads.bin`, `data/bake_hochrhein_light_roads.bin`
- Under the memory cap, in order: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 node pipeline/bake_terrain.mjs`, then `bake_roads.mjs`, then `bake_fields.mjs`. Measured: the four `.bin` above change; the fields bakes do not. Commit only what changed.
- Run `node --test tests/terrainbake-drift.test.mjs tests/roadbake-drift.test.mjs tests/fieldbake-drift.test.mjs tests/terrainbake.test.mjs tests/roadbake.test.mjs`: all pass.

### Task 9: Re-record the world fingerprint
**Files:** `tests/world_fingerprint/hochrhein.json`, `tests/world_fingerprint/hochrhein-era.json`, `tests/world_fingerprint/hochrhein-future.json`, `tests/roadbuild.test.mjs`
- The terrain moved (a world-data change, allowed), so re-record on the GPU browser, foreground, in order: `RECORD_WORLD_FINGERPRINT=1 direnv exec <worktree> pipeline/.venv/bin/python -m pytest tests/test_world_fingerprint.py -q`, then the same with `RECORD_WORLD_FINGERPRINT=2`, then the plain run (must pass). Commit only the baselines that changed (`hand.json`, `ehrendingen.json` should not).
- Then `node --test tests/roadbuild.test.mjs` (on PR#2292 head it fails on the stale fingerprint). Only if it fails on the `onRoad` count (`assert.equal(onRoad, 99)`, `tests/roadbuild.test.mjs:30`) set the new number and extend the comment with `#1774`; any other failure: stop and record.

### Task 10: Verify, changelog, PR body
**Files:** `CHANGELOG.md`
- GPU browser, one node id per call: `tests/test_road_underpass.py::test_rutistrasse_stays_level_under_the_a3` (PR#2292 head 17.2458 at z 1071; measured with Tasks 6-7: max 16.55, passes), `::test_rutistrasse_portal` (passes), `tests/test_kaistenberg_decks.py` (must stay green; measured with Tasks 6-7: steps at most 0.059, drawn over ground 0.0). `::test_deck_seats_stay` stays red and is out of scope: measured (21.572, 21.422), (21.421, 21.566) against (21.5, 21.21), (21.1, 21.49), the same as PR#2292 head; its cause is `matchTwinDecks` raising the Rütistrasse pair's seats (21.507, 21.17 only when `RAMPED.set` is dropped), a separate issue. Record the numbers in the PR body, do not edit its expectation.
- Run `node --test tests/ramp_reach.test.mjs tests/roadbuild.test.mjs`.
- Extend the existing `[Unreleased]` entry of the first fix (no second entry): the **Rütistrasse** under the A3 at Stein also no longer drops into a trench before the deck. German with an indented `- en:` line, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`.
- The PR body keeps `Closes #1774`; replace its needs-human section with the final numbers.
