# Autopilot street test: covered by the bus-free Postauto clock (#992)

## Problem

`test_autopilot.py::test_autopilot_drives_to_a_street` failed on `main` in nightly run
[43700261130](https://github.com/freaxnx01/game-rhyflitzer/actions/runs/43700261130) with
`last: 'stuck'` at (1835.4, −288.9). The next nightly passed. It is a flake, not a regression.

**Cause: the same frozen Postauto as #991.** See
[`2026-12-09-autopilot-test-bus-clock-design.md`](2026-12-09-autopilot-test-bus-clock-design.md):
`window.__mm.autoSim` steps only the car, so a bus that was on the route in the last rendered frame
becomes a fixed wall (`collide()` includes `POSTAUTO.colliders`).

**Evidence for #992 specifically (probed 2026-12-09):**

- The test ran at `2026-11-15T09:40:16Z`, i.e. **10:40 Zurich**, the same minute as #991's
  reproduction (`?patime=10:41`: stuck next to a line 143 bus).
- Probing the street drive with `?patime=10:38` … `10:42`: line **143** (phase `drive`) runs west
  along the car's road, at x = 3950 → 3301 → 2649 → 1951 → 1470, and passes the stuck point
  (1835, −289) at about 10:41:10.
- In headless Chromium, bus positions only update on rendered frames, so where the bus freezes
  depends on render cadence: probes at clock 38472–38484 s all froze it at (1892, −293),
  232 m from the arrival point. The car arrived in every probe. The flake needs the bus frozen
  on the last ~200 m of the route, which depends on how many frames get rendered.
- `?patime=03:00` (no bus out): the car arrives at (1665.1, −244.7), the same as with buses that
  are off the route.

## Goal

`test_autopilot_drives_to_a_street` gives the same result at any wall-clock time.

## Non-goals

- Gameplay changes, changes to `__mm.autoSim`, and `tests/test_navi.py` (#1026). Same as #991.

## Approaches

1. **Rely on #991's fix (chosen).** #991 pins `open_page` in `tests/test_autopilot.py` to
   `?patime=03:00`, and every test in the file, the street test included, goes through `open_page`.
   #992 needs no code of its own. It is closed by verifying that the street test passes on that clock.
2. **A separate fix for the street test only**, e.g. its own `goto` with a clock. Rejected: it would
   duplicate #991's change in the same file and two runs would conflict.
3. **Close #992 as a duplicate now, without verifying.** Rejected: the street test's own route was
   not part of #991's reproduction, so it gets its own check.

## Design

- If `QUIET_BUS_CLOCK` is already in `tests/test_autopilot.py` (#991 merged), #992's work is
  verification only: run the street test on that clock and record the result in the PR or the
  issue. There's no code change.
- If #991 isn't merged yet, the implementer applies #991's plan, Task 1, verbatim (constant, `open_page`,
  guard test) and the commit closes both issues. Whichever run lands second finds the change already present.
