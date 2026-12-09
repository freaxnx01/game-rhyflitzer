# Autopilot tests: bus-free Postauto clock — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `tests/test_autopilot.py` gives the same result at any wall-clock time. No Postauto bus may stand as a frozen obstacle on the autopilot's route during `__mm.autoSim`.

**Architecture:** This changes tests only. `open_page` in `tests/test_autopilot.py` loads the game with `?patime=03:00`, a time when the timetable runs no bus (service is 04:59–24:37). A guard test asserts that no bus is out, so night service added later breaks loudly instead of flaking.

**Tech Stack:** pytest + Playwright (sync API), the existing `server` fixture from `tests/conftest.py`.

**Spec:** `docs/superpowers/specs/2026-12-09-autopilot-test-bus-clock-design.md`

## Global Constraints

- Test-only change: no edits to `game.js`, `route.js`, `index.html` or any other game file.
- The query string is exactly `?patime=03:00`, held in a module constant `QUIET_BUS_CLOCK` in `tests/test_autopilot.py`.
- Run Playwright in the foreground (stack rule), and push the branch before the slow verification run.
- No CHANGELOG entry: nothing changes for the player.

## Review Focus

- A future timetable with night buses around 03:00 must make the guard test fail with the bus list in the message. It must not silently bring the flake back.
- `?patime=` must reach `open_page`'s `page.goto` URL for **every** test in the file, including `block_world=True` callers.
- The fixed clock must not change the other assertions (arrival point, `maxKmh` 20–62, blinkers). The probe at 03:00 arrived at (1278.7, −149.7) in 54.85 s, the same as the 12:09 run.

---

### Task 1: Pin the Postauto clock in the autopilot tests

**Files:**
- Modify: `tests/test_autopilot.py` (module constants near `ARGS`; `open_page`, the `page.goto` line; a new test after `open_page`'s helpers)

**Interfaces:**
- Consumes: `window.__mm.postauto()` → `{ ready, clock, buses: [{ key, line, phase, x, z, ... }] }` (`game.js:5773`); `clock` is seconds since local midnight.
- Produces: `QUIET_BUS_CLOCK: str = "?patime=03:00"`. `open_page(p, server, block_world=False)` keeps its signature and now loads `f"{server}/index.html{QUIET_BUS_CLOCK}"`.

- [ ] **Step 1: Write the failing guard test** in `tests/test_autopilot.py`

```python
@needs_world
def test_no_postauto_runs_while_the_autopilot_tests_drive(server):
    """#991: autoSim steps only the car, so a bus from the last rendered frame would stand frozen on the route."""
    with sync_playwright() as p:
        b, page = open_page(p, server)
        pa = page.evaluate("() => window.__mm.postauto()")
        assert 3 * 3600 <= pa["clock"] < 3 * 3600 + 600, pa["clock"]
        assert pa["buses"] == [], [(x["line"], x["phase"]) for x in pa["buses"]]
        b.close()
```

- [ ] **Step 2: Run it and check that it fails**

Run: `python -m pytest "tests/test_autopilot.py::test_no_postauto_runs_while_the_autopilot_tests_drive" -v`
Expected: FAIL on the `clock` assertion, because the clock is the wall clock. Exception: a run between about 03:00 and 03:10 Zurich time could pass by chance.

- [ ] **Step 3: Add `QUIET_BUS_CLOCK = "?patime=03:00"` and use it in `open_page`'s `page.goto`**

Put a one-line comment over the constant: buses run on the Zurich clock and `autoSim` does not move them (#991). The timetable has no bus 00:40–04:55.

- [ ] **Step 4: Run the guard test and the autopilot file, and check they pass**

Run: `python -m pytest tests/test_autopilot.py -v`
Expected: all tests PASS, including `test_autopilot_drives_to_a_landmark_signals_and_stops` and `test_autopilot_drives_to_a_street`.

- [ ] **Step 5: Commit**

```bash
git add tests/test_autopilot.py
git commit -m "test(autopilot): run on a bus-free Postauto clock (#991)"
```
