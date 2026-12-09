# Autopilot street test on a bus-free clock (#992) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `tests/test_autopilot.py::test_autopilot_drives_to_a_street` gives the same result at any wall-clock time.

**Architecture:** #991's fix is the fix for #992 too: `open_page` loads the game with `?patime=03:00`, when no Postauto runs, so no bus is frozen on the route during `__mm.autoSim`. This plan makes sure that change is on the branch, then verifies the street test against it. If #991 has already merged, there's nothing to change.

**Tech Stack:** pytest + Playwright (sync API), the `server` fixture from `tests/conftest.py`.

**Spec:** `docs/superpowers/specs/2026-12-09-autopilot-street-test-bus-clock-design.md` (root cause and the fix itself: `docs/superpowers/specs/2026-12-09-autopilot-test-bus-clock-design.md`)

## Global Constraints

- Test-only change: no edits to `game.js`, `route.js`, `index.html` or any other game file.
- The query string is exactly `?patime=03:00`, held in a module constant `QUIET_BUS_CLOCK` in `tests/test_autopilot.py`. Exactly one such constant, never a second copy for the street test.
- Run Playwright in the foreground (stack rule), and push the branch before the slow verification run.
- No CHANGELOG entry: nothing changes for the player.

## Review Focus

- The street test must not get its own `goto` or clock. It has to go through `open_page`, like every other test in the file.
- If #991's change is already on `main`, the PR must not duplicate or re-word it. A verification-only outcome is correct.
- The arrival assertion and the HUD road check (`hud().road === 'Bahnhofstrasse'`) stay unchanged. The probe at 03:00 arrived at (1665.1, −244.7).

---

### Task 1: Make sure the bus-free clock is in place, then verify the street test

**Files:**
- Modify (only if #991 has not landed): `tests/test_autopilot.py`

**Interfaces:**
- Consumes: `QUIET_BUS_CLOCK: str = "?patime=03:00"` and the guard test `test_no_postauto_runs_while_the_autopilot_tests_drive`, both defined by #991's plan (`docs/superpowers/plans/2026-12-09-autopilot-test-bus-clock.md`, Task 1).
- Produces: nothing new.

- [ ] **Step 1: Check whether #991's change is present**

Run: `grep -n 'QUIET_BUS_CLOCK' tests/test_autopilot.py`
Expected: either the constant plus its use in `open_page`'s `page.goto` (#991 landed, so skip to Step 3), or no output (go to Step 2).

- [ ] **Step 2: Only if Step 1 printed nothing, apply #991's plan Task 1, Steps 1–4, verbatim**

Use the same guard test, the same constant and comment, and the same `open_page` line, as written in `docs/superpowers/plans/2026-12-09-autopilot-test-bus-clock.md`. Do not adapt them for this issue. Commit with:

```bash
git add tests/test_autopilot.py
git commit -m "test(autopilot): run on a bus-free Postauto clock (#991, #992)" -m "Closes #991" -m "Closes #992"
```

- [ ] **Step 3: Verify the street test and the guard on the pinned clock**

Run: `python -m pytest "tests/test_autopilot.py::test_autopilot_drives_to_a_street" "tests/test_autopilot.py::test_no_postauto_runs_while_the_autopilot_tests_drive" -v`
Expected: both PASS.

- [ ] **Step 4: Run the whole autopilot file**

Run: `python -m pytest tests/test_autopilot.py -v`
Expected: all PASS.

- [ ] **Step 5: Record the outcome**

If Step 2 ran, the commit above is the deliverable. If it didn't, there is no diff. Comment the Step 3 output on #992 and close it as fixed by #991's PR.
