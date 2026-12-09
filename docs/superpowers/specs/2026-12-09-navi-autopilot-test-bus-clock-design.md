# Navi + autopilot test: pin the Postauto clock to a bus-free hour (#1026)

## Problem

`tests/test_navi.py::test_with_the_autopilot_driving_its_arrival_is_the_only_one` fails now and then on `main` in
the nightly full run with `auto.last == 'stuck'` instead of `'arrived'`. It was red in
[43844389026](https://github.com/freaxnx01/game-rhyflitzer/actions/runs/43844389026) and
[46253754915](https://github.com/freaxnx01/game-rhyflitzer/actions/runs/46253754915), and green in the runs between.
That makes it a flake, not a regression.

**Cause: the frozen Postauto from #991.** See
[`2026-12-09-autopilot-test-bus-clock-design.md`](2026-12-09-autopilot-test-bus-clock-design.md). Postauto buses run on
the Zurich wall clock (`postautoClock()`, `game.js:4955`). `collide()` includes their colliders (`game.js:6157`), and
those colliders are rebuilt only on rendered frames. `window.__mm.autoSim` (`game.js:5792`) steps only the car. So a bus
that sat on the route in the last rendered frame turns into a fixed wall during the test's synchronous 150 s loop.
The test loads `index.html?debug` (`tests/test_navi.py:47`) with no `patime`, so where the buses are depends on the time of day.

**Reproduced headless (2026-12-09).** The probe used the test's own `open_page` setup and `AUTO_AND_NAVI_JS` loop,
with "O", "Smile" and Enter:

| `?debug&patime=` | result | car at | nearest bus |
|---|---|---|---|
| `03:00` | arrived, 54.85 s | (1278.7, −149.7) | none out |
| `11:56` | arrived, 54.85 s | (1278.7, −149.7) | 2858 m away |
| `12:00` | arrived, 54.85 s | (1278.7, −149.7) | 2858 m away |
| `12:04` | arrived, 54.85 s | (1278.7, −149.7) | 1113 m away |
| `12:08` | **stuck** at 35.7 s | (1518.5, −218.6) | line **143**, phase `stand`, **7 m** away |

The two red nightlies ran this test at about 11:54–12:08 and 11:45–12:08 Zurich time (from the CI log timestamps:
10:54–11:08 and 10:45–11:08 UTC). In the issue's failure, the Navi still had ≈ 269 m left (`len` 686 − `s` 417). The
repro stuck point is ≈ 258 m before Smile-Kreisel (1270, −148). Those match.

## Goal

The test gives the same result at any wall-clock time.

## Non-goals

- Gameplay changes and changes to `__mm.autoSim` or `__mm.naviSim`. Same as #991.
- `tests/test_autopilot.py`: #991 and #992 fix that file on their own.
- Whether the autopilot should yield to buses. That is #991's "Discoveries" item, not this issue.

## Approaches

1. **Pin the clock in `test_navi.py`'s `open_page` (chosen).** `page.goto` loads `index.html?debug&patime=03:00`. The
   timetable runs from 04:59 to 24:37, so at 03:00 no bus is out (`__mm.postauto().buses == []`). This mirrors #991
   and the repo's existing pattern (`test_era_toggle.py:302`, `test_bus_stops.py:38`). `patime` affects only the
   Postauto fleet clock (`game.js:4951-4953`). No test in `test_navi.py` touches buses, so pinning it for all 19
   `open_page` callers changes nothing else.
2. **Pin the clock only for this one test**, via a new `open_page` parameter. Rejected: every navi test that drives
   the car has the same exposure, and a per-test flag invites the next flake.
3. **Step the Postauto inside the test loop, or ignore bus colliders.** Rejected for the reasons in #991: it is still
   clock-dependent, or it stops simulating what the game does.

## Design

- `tests/test_navi.py` gets a module constant `QUIET_BUS_CLOCK = "patime=03:00"`, with a one-line comment saying why
  (#991, #1026). It has no leading `?`, because this file's URL already starts with `?debug`.
- `open_page` goes to `f"{server}/index.html?debug&{QUIET_BUS_CLOCK}"`.
- A guard test, `test_no_postauto_runs_while_the_navi_tests_drive`: after `open_page`, `__mm.postauto().clock` is in
  [03:00, 03:10) and `buses == []`. If the timetable ever gains night buses, this fails loudly instead of flaking.
- The flaky test's assertions stay unchanged.
- No CHANGELOG entry: nothing changes for the player.
