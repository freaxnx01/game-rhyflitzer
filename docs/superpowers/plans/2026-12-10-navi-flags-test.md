# Navi Race-Flags Test Fix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `tests/test_navi.py::test_the_navi_does_not_touch_the_race_the_car_or_the_turn_signals` green again without weakening what it guards.

**Architecture:** This is a test-only change. The test's baseline assert pins `window.__mm.raceFlags()` to a literal with seven flag names. The hook (`game.js:5829`) now returns nine: `gifted` came with #1422 and `planed` with #1430. Replace the literal with a check that does not depend on the flag names: every flag is `False`, no blinker is on, and no key is held.

**Tech Stack:** pytest + Playwright (sync API), Python 3.

**Spec:** `docs/superpowers/specs/2026-12-10-navi-flags-test-design.md`

## Global Constraints

- Do not edit `game.js` or any other test file.
- Keep the two before/after equality asserts in the test unchanged.
- No CHANGELOG entry: nothing changes in the game for the player.

## Review Focus

- A future flag in `raceFlags()` must not turn this test red. The new assert must not list any flag names.
- An empty `flags` dict, for example a renamed or broken hook, must still fail. That is why the assert checks `before["flags"]` for truthiness.
- A baseline that starts dirty (a flag set to `True` before the navi runs) must still fail. That is why `not any(...)` is used.

---

### Task 1: Name-agnostic baseline assert

**Files:**
- Modify: `tests/test_navi.py:228-229`

**Interfaces:**
- Consumes: `window.__mm.raceFlags()` → `{name: bool}`, `window.__mm.hud().blinker`, `window.__mm.keysDown()` (all existing)
- Produces: nothing

- [ ] **Step 1: Confirm the test is red (it already is, on `main`)**

Run: `python -m pytest "tests/test_navi.py::test_the_navi_does_not_touch_the_race_the_car_or_the_turn_signals" -q`
Expected: FAIL. The diff shows the extra keys `'gifted': False` and `'planed': False`. The two before/after asserts above it pass.

- [ ] **Step 2: Replace the literal assert**

Replace these lines:

```python
        assert before == {"flags": {"jumped": False, "flown": False, "walked": False, "auto": False, "pontoon": False, "swapped": False, "era": False},
                          "blinker": None, "keys": []}
```

with these:

```python
        assert before["flags"] and not any(before["flags"].values()), before
        assert before["blinker"] is None and before["keys"] == [], before
```

- [ ] **Step 3: Run the test to verify it passes**

Run: `python -m pytest "tests/test_navi.py::test_the_navi_does_not_touch_the_race_the_car_or_the_turn_signals" -q`
Expected: `1 passed`

- [ ] **Step 4: Run the whole navi file**

Run: `python -m pytest tests/test_navi.py -q`
Expected: no new failures compared with `main`. Run any test that is red here against `main` first. If it is red there too, it is not caused by this change.

- [ ] **Step 5: Commit**

```bash
git add tests/test_navi.py
git commit -m "test(navi): check the race-flags baseline without pinning flag names

Closes #1491"
```
