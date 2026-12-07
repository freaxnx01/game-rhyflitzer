# Make the flaky yard bench test robust (#1140) — design

## Intent

`tests/test_knock.py::test_yard_has_a_concrete_ground_and_a_lying_prop_is_shoved_not_driven_through`
failed once on CI with `assert 0 == 1` (PR #1133) and passed on rerun. The failing line is
`tests/test_knock.py:159` — the only bare `assert ... == 1` without a message: right after
`knockSim(12)`, `knock().resting` was 0. A flaky test in the shared Playwright shard costs a rerun on
unrelated PRs; the goal is a test that fails only when the shove behaviour (#428) is really broken.

## What the measurement says

The issue guesses that "12 simulated seconds is sometimes not enough". It is not the cause:
a probe of `launch('bench', …, 30 km/h)` + `stepBody` on flat ground (`knock.js:105`, `knock.js:118`,
20 000 random launches) settles in p50 1.47 s, p99 1.97 s, **max 2.10 s, never above 12 s**.

The real cause is the **live game loop running between the test's `page.evaluate` calls**:

- `hit()` (`tests/test_knock.py:31-39`) calls `window.__mm.sim(x - 6, z, 0, v, 1.0, [])`
  (`game.js:9137`), which sets the car's velocity and leaves it **still moving** — no throttle held,
  but nothing stops it either.
- The rAF loop (`game.js:9145`) keeps calling `stepCar(dt)` and `KNOCK.animate(dt)`; `stepCar` calls
  `KNOCK.step()` (`game.js:6138`), whose #428 branch (`knock.js:412-415`) **shoves** any lying body the
  coasting car touches — `shove()` sets `b.rest = false` (`knock.js:72`).
- The bench is launched along the car's direction (`push: 0.75`), so it lands in the coasting car's
  path. Whether the car reaches it before the `resting` read depends on the random launch
  (`Math.random`, `knock.js:299`) and on how many live frames the runner fits between two evaluates —
  exactly a CI-only, occasional failure.

The second half of the test already parks the car for this reason (`tests/test_knock.py:164`,
"park the car so the live loop does not keep driving"); the first half does not.

## Approaches

1. **Park the car after the knock, then wait for the end state (chosen).** Right after `hit()`, call
   `window.__mm.place(x, z)` at the car's current position (`game.js:5692` zeroes `vx/vz/vy`), so the
   live loop cannot reach the bench. Then step the knock sim in small chunks until the bench is at
   rest, with a generous bound (e.g. 1 s chunks, up to 20 s), instead of one fixed `knockSim(12)`.
   Same bounded wait for the post-shove settle (`knockSim(4)` at line 165). Removes the cause and also
   gives the issue's requested "wait for the end state".
2. **Only poll for rest, keep the car coasting.** Matches the issue's literal suggestion but leaves the
   race: a live frame between the poll and the read (or between the read and the shove setup) can
   still wake the bench. Rejected.
3. **Seed the knock RNG** via `createKnock`'s existing `deps.rng` (`knock.js:299`). Would make the
   launch deterministic but needs a new game-side test seam, and the coasting car still races the live
   loop. Rejected as more change for less fix.

## Design

- Test-only change in `tests/test_knock.py`; no game code changes.
- A small helper `settle(page, kind, max_secs=20)` that loops `knockSim(1)` until the yard prop of
  `kind` that was hit is at rest (`knock().resting` ≥ the expected count), returning the debug dict;
  it fails with a clear message (sim seconds tried, last debug state) when the bound is hit.
- In the test: after `hit(page, "bench", 30)`, park the car where it is; replace `knockSim(12)` with
  `settle(...)`; replace `knockSim(4)` after the shove with `settle(...)`. All existing assertions stay
  exactly as they are (same thresholds, same messages) — only how long/under what conditions the sim
  runs changes.
- Other tests in the file are out of scope (not reported flaky).

## Goals / non-goals

- Goal: the test no longer depends on runner speed or on where the random launch lands.
- Non-goal: changing knock physics, the `knockSim` hook, or weakening any assertion.
- Anti-goal: "fixing" it by loosening `resting == 1` or retrying the test.

## Left to the builder

Exact helper name/placement and the chunk size, as long as the bound is ≥ 12 sim seconds and the
failure message is informative.
