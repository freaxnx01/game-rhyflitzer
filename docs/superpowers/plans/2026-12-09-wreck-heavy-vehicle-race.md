# Wreck tests on a pinned compact (#997) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every test in `tests/test_wreck.py` runs on the compact, whatever the hatchback `.glb` load time, so `test_heavier_vehicle_takes_less` stops flaking.

**Architecture:** `open_hand` waits for `conftest.start_ready()` (the start car is ready or failed, so `vehicleLoaded` at `game.js:6844` can no longer swap the hatchback in later), then pins the compact with `window.__mm.setVehicle(window.__mm.vehicles().compact)`. The heavy-vehicle test asserts the active vehicle's mass after each crash.

**Tech Stack:** pytest + Playwright (sync API), the `server` fixture and `start_ready()` from `tests/conftest.py`.

**Spec:** `docs/superpowers/specs/2026-12-09-wreck-heavy-vehicle-race-design.md`

## Global Constraints

- Test-only change: only `tests/test_wreck.py` changes. No edits to `game.js`, `conftest.py` or any game file.
- Import the helper as `tests/test_cruise.py:4` does: `from conftest import start_ready`.
- Keep the existing 240 s timeout on the ready wait (`timeout=240000`).
- Existing assertions keep their values: `0.119 ± 0.01`, `heavy == approx(light / 8, rel=0.1)`, etc.
- Run Playwright in the foreground (stack rule). Push the branch before the slow full-file run.
- No CHANGELOG entry: nothing changes for the player.

## Review Focus

- **Start-screen tests** (`start=True`: `test_f_is_ignored_during_a_wreck`, the race-clock test): the compact is pinned *before* `#startbtn` is clicked, and the click still works (the start bar is enabled once `start_ready()` holds).
- **`test_changing_the_vehicle_during_a_wreck_ends_it_cleanly`** still switches to the DeLorean after the pin. Pinning must not leave a wreck or detached wheels behind.
- **`test_wreck_and_respawn_leave_gpu_memory_flat`**: the pin's `buildCar` happens before the `before` GPU reading, so it cannot show up as a leak.
- **The glb failing to load:** `start_ready()` accepts `failed`, and the pin makes the vehicle the compact either way.
- The mass guard reads `window.__mm.vehicle().mass` (`game.js:6103`, a clone of `VEH`), not `vehicles().compact.mass` (the definition, always 1).

---

### Task 1: Wait for the start car, pin the compact, guard the mass

**Files:**
- Modify: `tests/test_wreck.py:1-23` (docstring, import, `open_hand`)
- Modify: `tests/test_wreck.py:58-71` (`test_heavier_vehicle_takes_less`)

**Interfaces:**
- Consumes: `start_ready(hook="sim") -> str` from `tests/conftest.py:26` (a JS predicate string); `window.__mm.setVehicle(def)`, `window.__mm.vehicles()`, `window.__mm.vehicle()` from `game.js`.
- Produces: `open_hand(p, server, start=False)` keeps its signature and return value `(browser, page, errors)`.

- [ ] **Step 1: Write the failing guard in `test_heavier_vehicle_takes_less`**

After each crash, read the active vehicle's mass, and assert it before the damage ratio:

```python
def test_heavier_vehicle_takes_less(server):
    with sync_playwright() as p:
        b, page, _ = open_hand(p, server)
        page.evaluate("() => window.__mm.setDamage(0)")
        page.evaluate(CRASH)
        light, light_mass = dmg(page)["dmg"], page.evaluate("() => window.__mm.vehicle().mass")
        page.evaluate("() => { const c = window.__mm.vehicles().compact; c.mass = 8; window.__mm.setVehicle(c); window.__mm.setDamage(0); }")
        page.evaluate(CRASH)
        heavy, heavy_mass = dmg(page)["dmg"], page.evaluate("() => window.__mm.vehicle().mass")
        b.close()
    assert (light_mass, heavy_mass) == (1, 8), "the start car was swapped in mid-test (#997)"
    assert heavy == pytest.approx(light / 8, rel=0.1), (light, heavy)
```

- [ ] **Step 2: Force the race locally to see the guard fail**

The race is timing-dependent, so force it with a temporary edit (do **not** commit it). Hold the hatchback's file back and release it between the two crashes. A `time.sleep` in a route handler does not work: the sync API runs handlers on the same thread as `page.evaluate`.

- In `open_hand`, before `page.goto`: `held = []` and `page.route("**/assets/hatchback.glb", held.append)`; return `held` as a fourth value (temporarily) so the test can reach it.
- In the test, right after the heavy `setVehicle(...)` evaluate and before the heavy crash: `held[0].continue_()` then `page.wait_for_function("() => window.__mm.vehicle().mass === 1.1", timeout=T)`. This replays the nightly: the hatchback (mass 1.1, `hatchback.js:9`) lands between the two crashes.

Run: `python -m pytest "tests/test_wreck.py::test_heavier_vehicle_takes_less" -v`
Expected: FAIL with `the start car was swapped in mid-test (#997)` (masses `(1, 1.1)`). Then revert the temporary edit completely (`git diff` shows only Step 1).

- [ ] **Step 3: Make `open_hand` wait for `start_ready()` and pin the compact**

- Add `from conftest import start_ready` to the imports.
- Replace the `#worldstatus`-only `page.wait_for_function(...)` with `page.wait_for_function(start_ready(), timeout=240000)`.
- Directly after it (before the `if start:` click), run `page.evaluate("() => window.__mm.setVehicle(window.__mm.vehicles().compact)")`.
- Add one line to the module docstring: the tests run on the compact (mass 1, `collision.r` 1.3), pinned in `open_hand` after the start car is ready, because the hand-traced numbers are the compact's and the glTF start car would otherwise swap in mid-test (#997).

- [ ] **Step 4: Run the test on the fix**

Run: `python -m pytest "tests/test_wreck.py::test_heavier_vehicle_takes_less" -v`
Expected: PASS. (The Step 2 hold is reverted: with the fix, `start_ready()` waits for the glb, so a held route would only time out.)

- [ ] **Step 5: Commit and push**

```bash
git add tests/test_wreck.py
git commit -m "test(wreck): wait for the start car and pin the compact (#997)"
git push -u origin HEAD
```

- [ ] **Step 6: Run the whole file in the foreground**

Run: `python -m pytest tests/test_wreck.py -v` (generous timeout, never in the background)
Expected: all tests PASS, including `test_a_hit_costs_damage_by_strength_and_a_slow_bump_is_free` (0.119 ± 0.01) and the start-screen tests.
