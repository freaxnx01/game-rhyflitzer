# T1 fade: even brightness steps Implementation Plan (#1319)

Spec: `docs/superpowers/specs/2026-12-19-t1-fade-brightness-design.md`. TDD: node test first (`node --test tests/hideout.test.mjs`), then one Playwright test on the GPU browser. Do not change the limit in `tests/test_hideout.py`.

### Task 1: Failing node test for even brightness steps
**Files:** `tests/hideout.test.mjs`
- Add a test `caveLookK_ModelledOpeningBrightness_StepsEvenlyEvery2m` after the existing `caveLookK` tests (~line 284): model `lum(k) = 106.7 * Math.exp(-2.4 * k)`; for depth 8..40 step 0.25 assert `Math.abs(lum(caveLookK(d + 2)) - lum(caveLookK(d))) <= 13` and `Math.abs(caveLookK(d + 2) - caveLookK(d)) <= 0.18`.
- Run `node --test tests/hideout.test.mjs`: the new test fails (current max step 16.4), the others pass.

### Task 2: Brightness-eased caveLookK
**Files:** `hideout.js`
- In `caveLookK` (`hideout.js:187`) keep t and the smoothstep s = t*t*(3-2t); return `-Math.log(1 - (1 - Math.exp(-2.4)) * s) / 2.4`. Name the constant (`CAVE_LOOK_LUM_EXP = 2.4`) next to `CAVE_LOOK_FADE` and extend the comment above it: k is eased so the opening's brightness (about exp(-2.4 k)) moves evenly, #1319. Returns exactly 0 at s = 0 and exactly 1 at s = 1 (check `-Math.log(1 - (1 - e))/C` equals 1 within 1e-12 and clamp with `Math.min(1, ...)`; return 1 for t >= 1 and 0 for t <= 0 explicitly so the `assert.equal` tests keep passing).
- Run `node --test tests/hideout.test.mjs`: all pass, including the existing monotonic and `< 0.03` per 0.25 m checks.

### Task 3: Verify on the GPU browser
**Files:** none (verification only)
- Run in the foreground: `direnv exec <worktree> pipeline/.venv/bin/python -m pytest "tests/test_hideout.py::test_t1_fades_between_day_and_cave_without_a_cut_both_ways" -q` (about 2.5 min), twice.
- If it still fails with a step over 13, move the blend towards linear: use `s = 0.5 * t + 0.5 * smoothstep(t)` in Task 2's formula (modelled max step 10.1, max k step 0.173), update the node test bounds, rerun both.
- Run only this test plus `node --test tests/hideout.test.mjs`; no full suite.

### Task 4: Changelog and PR
**Files:** `CHANGELOG.md`
- Add under `[Unreleased]`, newest first, with a Zurich timestamp (`TZ=Europe/Zurich date '+%F %H:%M'`): "Driving out of the **Hideout tunnel** the daylight now comes back evenly, no sudden flash in the opening." Open a PR `fix(hideout): even brightness steps in the T1 day/cave fade (closes #1319)`.
