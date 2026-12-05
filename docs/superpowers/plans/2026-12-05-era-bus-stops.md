# Bus stops in the 1952 layer Implementation Plan

**Goal:** In the 1952 layer (Ctrl+Y) bus stops (pole, shelter, board, zigzag, colliders, E prompt) are gone (#1242).

**Architecture:** `busStop()` and `stopZigzag()` build into `ERA.group` (hidden by the existing toggle). The shelter collider joins `ERA.solids`. `stopNear()` is null while `ERA.on`.

**Tech Stack:** vanilla JS, three.js, pytest + Playwright (foreground, never background).

**Spec:** `docs/superpowers/specs/2026-12-05-era-bus-stops-design.md`

## Global Constraints

- Use Test-Driven Development for every task: write a failing test first, watch it fail, implement minimally to pass, verify green.
- Bus stops only; no #1240 objects. Both plans edit `index.html` near `ERA_COLLECT`.
- Buildless: edit `index.html` directly; no new files except none; keep tests in `tests/test_era_toggle.py`.
- Run only the affected tests: `python -m pytest tests/test_era_toggle.py -k bus_stops -x` in the foreground (needs `data/world_hochrhein.json`).
- Never `--no-verify`.

## Review Focus

- The collider is in `ERA.solids` with `modern = true` and NOT in `OBB`.
- No stop mesh stays in `signs` or `decals`.
- `stopNear()` guard does not break the pause-menu timetable.

### Task 1: Failing test

**Files:** Modify `tests/test_era_toggle.py` (append; reuse `open_game`, `ERA`, `needs_world`).

**Interfaces:** `window.__mm.era()` gains `busStopGroups: number`, `busStopSolids: number`, `busStopSolidsOff: number`.

- [ ] **Step 1:** Append:

```python
@needs_world
def test_1952_hides_bus_stops_and_their_prompt(server):
    with sync_playwright() as p:
        b, page = open_game(p, server)
        page.wait_for_function("() => window.__mm.busStops && window.__mm.postauto().ready", timeout=240000)
        stop = page.evaluate("() => window.__mm.busStops()[0]")
        today = page.evaluate(ERA)
        page.evaluate("([x, z]) => window.__mm.place(x, z)", [stop["pole"][0], stop["pole"][1]])
        near0 = page.evaluate("() => window.__mm.timetable().near")
        page.keyboard.press("Control+y")
        page.wait_for_function("() => window.__mm.era().on", timeout=60000)
        past = page.evaluate(ERA); near1 = page.evaluate("() => window.__mm.timetable().near")
        page.keyboard.press("Control+y")
        page.wait_for_function("() => !window.__mm.era().on", timeout=60000)
        back = page.evaluate(ERA)
        b.close()
    assert today["busStopGroups"] > 0 and today["visible"] and today["busStopSolidsOff"] == 0, today
    assert near0 == stop["uic"], near0
    assert not past["visible"] and past["busStopSolidsOff"] == past["busStopSolids"] > 0, past
    assert near1 is None, near1
    assert back["visible"] and back["busStopSolidsOff"] == 0
    assert page.errors == []
```

- [ ] **Step 2:** Run the command above. Expected: FAIL (`KeyError: 'busStopGroups'`).
- [ ] **Step 3:** Commit `test(era): bus stops hide in 1952 (#1242)`.

### Task 2: Build the stops into the time layer

**Files:** Modify `index.html` (`busStop` ~3020, `stopZigzag` ~3045, `__mm.era` ~6501, `stopNear` ~8952).

**Interfaces:** `busStop(layout, name, rows)`, `stopZigzag(route, s, roadW)` keep their signatures. `stopNear(): stop | null`.

- [ ] **Step 1:** In `busStop`: replace `signs.add(g)` with `g.userData.busStop = true; ERA.group.add(g);`. Build the shelter collider as `const sc = shelterCollider(layout, b); sc.modern = true; sc.busStop = true; ERA.solids.push(sc); addSolid(sc);`.
- [ ] **Step 2:** In `stopZigzag`: `decals.add(` becomes `ERA.group.add(` and set `mesh.userData.busStop = true` (assign the mesh to a const first).
- [ ] **Step 3:** In `stopNear()` add guard `if (ERA.on) return null;` as first line.
- [ ] **Step 4:** In `__mm.era()` add `busStopGroups: ERA.group.children.filter(c => c.userData.busStop).length, busStopSolids: ERA.solids.filter(o => o.busStop).length, busStopSolidsOff: ERA.solids.filter(o => o.busStop && o.off).length`.
- [ ] **Step 5:** Run `python -m pytest tests/test_era_toggle.py -k bus_stops -x`. Expected: 1 passed.
- [ ] **Step 6:** Run `python -m pytest tests/test_bus_stops.py tests/test_postauto_143.py -x`. Expected: all pass (stops still present today).
- [ ] **Step 7:** Commit `fix(era): build bus stops into the 1952 time layer (#1242)`.

### Task 3: Changelog

**Files:** Modify `CHANGELOG.md`.

- [ ] **Step 1:** Get the time: `TZ=Europe/Zurich date '+%F %H:%M'`. Under `## [Unreleased]` / `### Fixed` (create if missing, newest first) add, with that timestamp:

```
- `YYYY-MM-DD HH:MM` In **1952** (<kbd>Ctrl</kbd>+<kbd>Y</kbd>) verschwinden die **Bushaltestellen** samt Zickzacklinie, Wartehäuschen und Fahrplan.
```

- [ ] **Step 2:** Commit `docs(changelog): bus stops in 1952 (#1242)`.
