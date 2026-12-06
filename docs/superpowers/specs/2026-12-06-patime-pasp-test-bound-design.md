# Design: the patime+pasp start-clock bound must not assume a fast load (#1425)

## Problem

`tests/test_postauto_debug.py::test_f3_url_init_combines_patime_and_pasp` (line 126) asserts the fleet clock is
less than 600 s past `?patime=` when the first bus appears. The nightly (run 47639497630, head fea35a4c) read
19050.78 against a base of 18120: 930.78 s over.

## Cause (measured)

The clock is created at module evaluation: `game.js:4838-4839` (`setTime(..., simNow())`, then `setFactor(..., 10, ...)`)
and read through `postautoClock()` (`game.js:4840`). From that instant it runs at 10x real time while the world,
terrain, landmarks and the timetable still load (the timetable fetch is only issued after the world, `game.js:4844-4850`).
The test then waits for `ready` (up to 240 s) and for `buses.length > 0` before it reads the clock. At 10x the
bound of 600 s therefore holds only if module-eval to first bus is under 60 s real. Under SwiftShader it is ~100 s.

Reproduced headless on this box, one test at a time:

| Tree | Excess over patime | Real seconds at 10x |
|---|---|---|
| main 000c46e5 (three.js r187) | 1144.1 s | 114 s |
| 8d62c0b5 (r170, the commit before the bump 30366d3b) | 1004.2 s | 100 s |
| CI nightly | 930.8 s | 93 s |

So the three.js r170 to r187 bump is **not** the cause: r170 fails the same way, r187 is only ~14 s slower here.
No other commit since the previous nightly is needed to explain it. The previous nightlies (Dec 5 and before) failed
in every browser shard (shard timeouts), so this test was never seen green there; `gh issue list` finds no earlier
issue for it. It is a time bound that only holds on a fast runner, not a game bug: the clock behaves as the #726
spec says ("starts at that time and runs on in real time").

Siblings #1423, #1424, #1426, #1427 are other test files with other asserts; the shared factor is only the slow
SwiftShader load, which hits this test because its bound is scaled by 10x. No plan dependency.

## Fix

Test-only. The bound encodes an assumption (load under 60 s), not the contract, so it is proven wrong. Replace it with
one measured against the page's own clock: read `performance.now()` in the same `evaluate` as the fleet clock.
The fleet clock was created at `t0 <= performance.now()` and runs at 10x, so

    0 <= (clock1 - set_at) mod 86400 <= 10 * performance.now() / 1000 + 5

A wrong base (wall time) lands at a uniformly random point of the day, so it passes only about 1.3 % of the time at
100 s load; a backward jump fails the lower bound. The following assertions (10x delta, panel text, select value)
are untouched and still catch a dropped factor.

## Assumptions

- **A1** [high] Test-only change, one assertion block in the test. Rejected: changing the game. `game.js:4838-4839`
  matches the #726 spec (clock runs from page load).
- **A2** [med] Keep the clock running during load; do not rebase when the timetable becomes ready. Rejected: rebasing at
  `POSTAUTO.ready` (a ?patime start would be exact, but it changes shipped tester behaviour and is a product decision
  beyond a red test). `game.js:4844-4850`.
- **A3** [med] The new bound is `10 * performance.now() / 1000 + 5` s, with `>= 0` as the lower bound. Rejected: a larger
  fixed bound (still runner-speed dependent) and removing the assert (loses the no-jump/no-wall-time check).
- **A4** [high] `performance.now()` is a valid upper bound for elapsed time since module eval: it counts from the page's time
  origin, earlier than eval, and the sim clock is plain `performance.now()` outside `__mm.stepped` (`game.js:159`).

## Consequences

- The test stays slow (about 4 min here) but no longer flakes with load time.
- Weaker at 1x-load-time precision: a clock wrongly ahead by less than the load time is not detected by this assert alone.
