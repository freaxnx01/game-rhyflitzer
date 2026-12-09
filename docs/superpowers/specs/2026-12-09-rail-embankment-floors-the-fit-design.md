# The TLM rail embankment floors the road fit (#1649)

## Problem

Since c6caf6bb (#1275), the Ankengasse TLM rail deck's west end at (-3412.1, 737) floats over the drawn ground. `__mm.crossings()` gives `railGap` 0.38 at (-3379, 736), against a 0.3 m limit. Two tests are red: `tests/test_tlm_heights.py::test_rail_deck_ends_meet_the_ground` and the railGap part of `tests/test_underpass.py::test_every_underpass_has_headroom`.

Measured in patch cell `79,192` on 2026-12-09:

- The deck end `h1` = 25.99 m, the measured TLM sample kept by `fillTlmDecks` (`game.js:654-661`).
- `patchGround` = 25.99 m. Here `embankFill` (`game.js:678`, used in `patchGround` at `game.js:804`) raises the ground to the deck.
- The ground before the fit (`unfittedH`) is 25.916 m, which gives the old 0.074 m gap.
- Road **136754542** (unnamed, 14 m wide) has been `ramped` since #1275 and lies 22.08 m away, inside its fit's outer edge of 22.47 m. `fitCutRoads` (`game.js:747`) applies the outer fade of that fit (`fitDelta`, `world.js:673`), which is −0.310 m at this point. `fillCell` (`game.js:1029-1037`) writes `min(g + d, …)`, so the drawn ground drops to 25.61 m.
- 3 m south, at (-3412.1, 734), the same fit cuts **2.65 m** into the embankment shoulder (25.82 → 23.14 m). Players see this as a dent.

## Decision

The TLM rail embankment is a floor under the road fit. In `fillCell`'s fit branch, the fitted ground never drops below the embankment that `patchGround` raised. Carriageways, cut floors and pads keep their priority, because `embankFill` already returns `-Infinity` on roads, their troughs and inside walled arms.

## Approaches

1. **Floor the fit at the rail embankment in `fillCell`.** *Chosen.* A prototype gave railGap 0.0745, and both red tests passed.
2. Skip `fitCutRoads` wherever a rail-end fine centre weighs more than 0. Rejected: the ramp road's bank stays unfitted there, which risks seams.
3. Re-seat the deck end on the fitted ground. Rejected: it contradicts #1202 (a rail end keeps its measured sample) and leaves the 2.65 m dent.

## Scope

- `game.js`: a new helper `railEmbankH(x, z)`. It returns the embankment-raised ground (`f + w·(embankFill − f)`, as computed inside `patchGround`), or `-Infinity` where there is no fine centre, no embankment, or `embankFill ≤ f`.
- `fillCell`'s `if (d)` branch: `p[v] = Math.max(Math.min(Math.max(g + d, railEmbankH(x, z)), floor, pad), carriage)`.
- Tests: the two red tests go green. A new assertion checks that the ground at (-3412.1, 734) is no longer dented.
- CHANGELOG entry.

## Non-goals

No change to road profiles, to `fitDelta`, to deck seating or to #1296's fixture.
