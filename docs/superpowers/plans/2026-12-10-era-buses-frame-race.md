# Era Buses Frame Race Fix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `tests/test_era_toggle.py::test_era_road_logic_follows_layer` passes the same way on a GPU browser and under SwiftShader.

**Architecture:** Test-only change. `toggleEra()` (`game.js:9284`) flips `ERA.on` at once, but the Postauto fleet is only emptied in the next game frame (`stepPostauto`, `game.js:5109`). The test reads `era()` straight after `era().on` turns true, which can land before that frame. The fix: wait for two counted animation frames with the existing `wait_frames` helper (`tests/test_carselect.py:44-47`) before reading `e`.

**Tech Stack:** pytest + Playwright (sync API), Python 3.

**Spec:** `docs/superpowers/specs/2026-12-10-era-buses-frame-race-design.md`

## Global Constraints

- Do not edit `game.js` or any test file other than `tests/test_era_toggle.py`.
- Keep every existing assert in `test_era_road_logic_follows_layer` unchanged.
- No CHANGELOG entry: nothing changes in the game for the player.
- Run Playwright tests in the foreground and never in the background. Commit and push before you start the slow runs.

## Review Focus

- The read of `e` must happen after at least one full game frame with `ERA.on`. `wait_frames(page)` (n=2) resets its own rAF counter after the toggle, so the second counted tick comes after a whole game-loop frame.
- `e["buses"] == 0` must stay a real check — do not fold it into a `wait_for_function` condition.

---

### Task 1: Wait a game frame before reading the 1952 state

**Files:**
- Modify: `tests/test_era_toggle.py` (imports near line 8, and `test_era_road_logic_follows_layer` at lines 308-310)

**Interfaces:**
- Consumes: `wait_frames(page, n=2)` from `tests/test_carselect.py:44` (exists; imported the same way in `tests/test_beetle_model.py:4`); `window.__mm.era()` → dict with `on`, `buses`, `jumpsOnGone`, `jumpableRoads`
- Produces: nothing

- [ ] **Step 1: Confirm the failing test (red)**

Run under SwiftShader (make sure `PW_CDP_ENDPOINT` is unset), in the foreground:

```bash
env -u PW_CDP_ENDPOINT python -m pytest tests/test_era_toggle.py::test_era_road_logic_follows_layer -x
```

Expected on a slow SwiftShader renderer: FAIL with `assert (0 == 0 and 2 == 0)` (buses still counted). If it happens to pass on a fast machine, note that and go on — the race depends on renderer speed (see the issue's evidence).

- [ ] **Step 2: Import the helper**

In `tests/test_era_toggle.py`, after `from playwright.sync_api import sync_playwright`, add:

```python
from test_carselect import wait_frames
```

- [ ] **Step 3: Wait for a game frame after the toggle**

Change lines 308-310 from:

```python
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        auto = page.evaluate("() => window.__mm.auto().on"); e = page.evaluate(ERA)
```

to:

```python
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        wait_frames(page)   # #1662: ERA.on flips in the key handler; the Postauto step empties the fleet only in the next frame
        auto = page.evaluate("() => window.__mm.auto().on"); e = page.evaluate(ERA)
```

- [ ] **Step 4: Commit and push**

```bash
git add tests/test_era_toggle.py
git commit -m "test(era): read the 1952 buses after the frame that clears them (#1662)"
git push
```

- [ ] **Step 5: Verify green under SwiftShader**

```bash
env -u PW_CDP_ENDPOINT python -m pytest tests/test_era_toggle.py::test_era_road_logic_follows_layer
```

Expected: PASS. Then the whole file:

```bash
env -u PW_CDP_ENDPOINT python -m pytest tests/test_era_toggle.py
```

Expected: all PASS (or skip where the Hochrhein world is missing).
