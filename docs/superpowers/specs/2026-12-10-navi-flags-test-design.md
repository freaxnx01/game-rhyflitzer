# Navi test: race flags literal goes stale (#1491)

## Intent

`tests/test_navi.py::test_the_navi_does_not_touch_the_race_the_car_or_the_turn_signals`
is red on `main`. The game is fine. The test pins `window.__mm.raceFlags()` to a
hard-coded dict of seven flag names. Two later features added flags to that hook,
and neither updated the literal:

- `gifted`: #1422 Advent calendar boost (commit 0f2736f)
- `planed`: #1430 Super Cub plane (commit d5b92a2)

`game.js:5829` now returns nine flags. Reproduced locally on 2026-12-10. The first
two asserts pass (the navi leaves the state unchanged). Only the third one fails,
the one that checks the baseline is "clean".

The third assert means: before anything happens, no race flag is set, no blinker
is on, and no key is held. It does not mean "exactly these seven flags exist".

## Goals

- The test is green on `main` and still catches a navi that sets a flag, blinks,
  or presses a key.
- A future flag added to `raceFlags()` does not turn this test red again.

## Non-goals

- No change to `game.js` or to `raceFlags()`.
- No change to other tests. A grep shows this is the only place that compares
  `raceFlags()` against a full literal (`grep -rn '"jumped": False' tests`).

## Approaches

1. **Name-agnostic baseline (picked).** Assert that the flags dict is non-empty
   and that every value is `False`, plus `blinker is None` and `keys == []`. This
   keeps the intent and survives new flags.
2. **Add `gifted` and `planed` to the literal.** It is the smallest diff, but it
   breaks again with the next flag. This test is about the navi, not about the
   list of flags.
3. **Drop the baseline assert.** The first two asserts would still compare
   before and after. But then a baseline that starts dirty would hide a
   regression. Rejected.

## Design

Replace the literal assert in `tests/test_navi.py` (lines 228-229) with:

```python
        assert before["flags"] and not any(before["flags"].values()), before
        assert before["blinker"] is None and before["keys"] == [], before
```

## Left to the builder

Nothing.
