# Navi tests on a bus-free Postauto clock (#1026) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `tests/test_navi.py::test_with_the_autopilot_driving_its_arrival_is_the_only_one` gives the same result at any wall-clock time.

**Architecture:** The change is to tests only. `open_page` in `tests/test_navi.py` loads `index.html?debug&patime=03:00`, a time when the timetable runs no bus (service runs 04:59–24:37). Then no Postauto stands frozen on the route while `__mm.autoSim` drives the car. A guard test asserts that no bus is out, so night service added later breaks loudly instead of flaking.

**Tech Stack:** pytest + Playwright (sync API), with the `server` fixture from `tests/conftest.py`.

**Spec:** `docs/superpowers/specs/2026-12-09-navi-autopilot-test-bus-clock-design.md` (root cause shared with #991: `docs/superpowers/specs/2026-12-09-autopilot-test-bus-clock-design.md`)

## Global Constraints

- Test-only change: no edits to `game.js`, `route.js`, `index.html` or any other game file.
- The constant is exactly `QUIET_BUS_CLOCK = "patime=03:00"` (no leading `?`), in `tests/test_navi.py`. `open_page`'s URL is exactly `f"{server}/index.html?debug&{QUIET_BUS_CLOCK}"`.
- Do not touch `tests/test_autopilot.py`. #991 and #992 own it.
- Run Playwright in the foreground (stack rule). Push the branch before the slow verification run.
- No CHANGELOG entry: nothing changes for the player.

## Review Focus

- **Vacuous guard:** `postauto().buses` is `[]` before the timetable has loaded, too. The guard must wait for `postauto().ready` before it asserts, or it passes even on a busy clock. Step 1's test does this.
- **`?debug` kept:** several navi tests rely on the debug hooks/panel. The URL must still contain `debug`, and `patime` is appended with `&`, not a second `?`.
- **Flaky test unchanged:** the assertions in `test_with_the_autopilot_driving_its_arrival_is_the_only_one` (`last == 'arrived'`, `early == 0`, `navi.on is False`, toast `"Arrived: Smile-Kreisel"`) stay as they are. A probe at 03:00 arrived at (1278.7, −149.7) in 54.85 s.
- **Single constant:** exactly one `QUIET_BUS_CLOCK` in `tests/test_navi.py`. There's no per-test `goto` and no `open_page` flag.

---

### Task 1: Pin `open_page` in `tests/test_navi.py` to a bus-free clock

**Files:**
- Modify: `tests/test_navi.py:12-17` (module constants), `tests/test_navi.py:47` (`page.goto` in `open_page`)
- Test: `tests/test_navi.py` (new guard test, placed right after `open_page`'s helper block, before the first `@needs_world` test at line 93)

**Interfaces:**
- Consumes: `window.__mm.postauto()`, which returns `{ ready: bool, clock: number (seconds since midnight, fleet clock), buses: [{line, phase, x, z, …}], … }` (`game.js:5773`).
- Produces: `QUIET_BUS_CLOCK: str = "patime=03:00"`, plus the test `test_no_postauto_runs_while_the_navi_tests_drive`.

- [ ] **Step 1: Write the failing guard test**

```python
@needs_world
def test_no_postauto_runs_while_the_navi_tests_drive(server):
    """#1026: autoSim steps only the car, so a bus from the last rendered frame would stand frozen on the route."""
    with sync_playwright() as p:
        b, page = open_page(p, server)
        page.wait_for_function("() => window.__mm.postauto && window.__mm.postauto().ready", timeout=240000)
        pa = page.evaluate("() => window.__mm.postauto()")
        b.close()
    assert 3 * 3600 <= pa["clock"] < 3 * 3600 + 600, pa["clock"]
    assert pa["buses"] == [], [(x["line"], x["phase"]) for x in pa["buses"]]
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `python -m pytest "tests/test_navi.py::test_no_postauto_runs_while_the_navi_tests_drive" -v`
Expected: FAIL on the `clock` assertion, because the fleet runs on the wall clock. A run between about 03:00 and 03:10 Zurich time could pass by chance.

- [ ] **Step 3: Add the constant and use it in `open_page`**

Add `QUIET_BUS_CLOCK = "patime=03:00"` next to the other module constants, with a one-line comment over it: buses run on the Zurich clock and `autoSim` does not move them, so a bus can stand frozen on the route (#991, #1026). The timetable has no bus 00:40–04:55. In `open_page`, change `page.goto(f"{server}/index.html?debug")` to `page.goto(f"{server}/index.html?debug&{QUIET_BUS_CLOCK}")`.

- [ ] **Step 4: Run the guard and the flaky test, and make sure both pass**

Run: `python -m pytest "tests/test_navi.py::test_no_postauto_runs_while_the_navi_tests_drive" "tests/test_navi.py::test_with_the_autopilot_driving_its_arrival_is_the_only_one" -v`
Expected: both PASS.

- [ ] **Step 5: Commit and push**

```bash
git add tests/test_navi.py
git commit -m "test(navi): run on a bus-free Postauto clock (#1026)" -m "Closes #1026"
git push
```

- [ ] **Step 6: Run the whole navi file**

Run: `python -m pytest tests/test_navi.py -v` (slow: give it a generous timeout and keep it in the foreground)
Expected: all PASS. A failure here that also fails on `main` with the same output is pre-existing. Note it in the PR and don't fix it in this change.
