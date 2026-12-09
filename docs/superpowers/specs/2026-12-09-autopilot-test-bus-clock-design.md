# Autopilot tests: pin the Postauto clock to a bus-free hour (#991)

## Problem

`test_autopilot.py::test_autopilot_drives_to_a_landmark_signals_and_stops` (#991) and
`test_autopilot_drives_to_a_street` (#992) fail now and then on `main` with `last: 'stuck'`. Same cause in both.

**Root cause (reproduced 2026-12-09):**

- Postauto buses run on the **Zurich wall clock** (`postautoClock()`, `game.js:4955`). Their colliders are
  rebuilt only in the rendered frame (`POSTAUTO.colliders`, `game.js:5076`/`5102`), and `collide()` includes them
  (`game.js:6157`).
- `window.__mm.autoSim(secs)` (`game.js:5792`) steps only `stepCar` / `stepRace`, synchronously. Buses
  don't move during it, so a bus that was on the route in the last rendered frame becomes a **fixed wall**.
- Whether a bus is on the route depends on the time of day the test runs. Probe: `?patime=10:41` → car
  `stuck` at (1722, −299), with a line 143 bus in phase `drive` (v = 11.7 m/s) **7.4 m** away. `?patime=12:09` and
  `?patime=03:00` → `arrived` at (1278.7, −149.7) both times, in 54.85 s.
- The timetable (`data/timetable_hochrhein.json`) runs from 04:59 to 24:37, so **no bus is out between about 00:40 and 04:55**.
  `?patime=03:00` → `__mm.postauto().buses` is empty.

## Goal

The autopilot tests in `tests/test_autopilot.py` give the same result at any wall-clock time.

## Non-goals

- Changing gameplay. In real play the bus moves on. Whether the autopilot should avoid or follow buses is a separate question (see Discoveries).
- Changing `__mm.autoSim`.
- Other test files (`tests/test_navi.py`, #1026, has the same cause but its own `open_page`).

## Approaches

1. **Pin the clock in the test (chosen).** `open_page` in `tests/test_autopilot.py` loads `index.html?patime=03:00`,
   so no bus runs. This is a test-only, one-line change, and the repo already uses the same pattern (`test_era_toggle.py:302`,
   `test_bus_stops.py:38`).
2. **autoSim also steps the Postauto.** Buses would then move during the headless drive. Rejected:
   it is still wall-clock-dependent, since the car can rear-end a slower bus, and it changes a debug hook other tests rely on.
3. **autoSim ignores bus colliders.** Rejected: the hook would no longer simulate what the game does.

## Design

- `tests/test_autopilot.py` gets a module constant `QUIET_BUS_CLOCK = "?patime=03:00"`, with a comment saying why.
- `open_page` goes to `f"{server}/index.html{QUIET_BUS_CLOCK}"`.
- There's a guard test: after `open_page`, `window.__mm.postauto().buses` is empty. If the timetable ever adds night
  buses, this test fails loudly instead of the autopilot tests flaking.

## Discoveries (not in scope)

- The autopilot never yields to a Postauto. In live play it can rear-end a bus that's slower or standing at a stop.
- `tests/test_navi.py::test_with_the_autopilot_driving_its_arrival_is_the_only_one` (#1026) has the same frozen-bus
  flake. The same one-line fix fits its `open_page` (`tests/test_navi.py:38`).
