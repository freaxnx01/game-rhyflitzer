# T1 day-to-cave fade: even brightness steps (#1319)

## Problem
`tests/test_hideout.py::test_t1_fades_between_day_and_cave_without_a_cut_both_ways` (assert at line 936) is red or flaky on main: driving OUT of T1, the mean grey of the picture's middle (the lit opening) jumps by more than 15 between two 2 m steps (nightly: 15.32; main 22621b6c on 2026-12-14: 15.33; this repro: 15.9). The test's limit stays 15.

## Measured cause (GPU browser, 2 m steps, portalS = 13, one run each way)
Driving out, depth d = metres past the portal, k = `caveLookK(d)`, lum = grey of the crop:

| d | 60..38 | 36 | 28 | 24 | 22 | 20 | 18 | 16 | 14 | 12 | 0 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| k | 1 | 1.0 | 0.71 | 0.47 | 0.34 | 0.23 | 0.14 | 0.06 | 0.01 | 0 | 0 |
| lum | 20 | 9.7 | 20.8 | 36.1 | 47.6 | 60.7 | 76.5 | 89.7 | 101 | 107 | 118 |

Largest steps: 20 -> 18 = 15.9, 22 -> 20 = 13.1, 18 -> 16 = 13.1. Driving in the picture looks away from the portal into the dark and its largest step is 4.5 (the hard switch at 40 -> 42), so only the out direction is affected.

The opening's brightness is close to exponential in k: lum ~ 106.7 * exp(-2.4 * k) (fits k = 0.23 -> 61, 0.47 -> 34, 0.82 -> 15; measured 60.7, 36.1, 16.2). `caveLookK` (`hideout.js:186-187`) eases k with a smoothstep over depth 12..36 m, so k moves evenly but brightness moves 2.4 * lum per unit k: the step is largest where lum is still high (k 0.1..0.3, d 16..22) and reaches 16.4 in the model, over the limit. The k-based asserts of the test (k, veil, lining steps <= 0.2) are all met; only the picture is uneven. Call sites: `game.js:6626` (`followCave`) feeds k to `fadeCave` (`game.js:3903`) and `applyCaveLook` (`game.js:3885`: fog, sky, hemisphere light, sun, lamps, veil, lining).

## Design
Ease the brightness, not k. In `caveLookK` replace the smoothstep s(t) of t = (d - 12) / 24 by k = -ln(1 - (1 - e^-2.4) * s(t)) / 2.4, which makes the modelled opening brightness a smoothstep in depth (same endpoints: k = 0 at d <= 12, k = 1 at d >= 36, monotonic, zero slope at both ends). Model result: max brightness step 12.1 (was 16.4), max k step per 2 m 0.165 (limit 0.2), per 0.25 m 0.0208 (node test limit 0.03). `CAVE_LOOK_FADE`, `CAVE_SWITCH_*` and the lamps/veil/lining stay as they are.

## Assumptions
- **A1** [high] Cause is the brightness-vs-k curve, not a rendering or flaky-GPU problem. Rejected: raising the test limit (forbidden), a longer fade. Evidence: three repro runs give 15.33 / 15.9 steps at d 20 -> 18, and the sweep above; `hideout.js:186-187`.
- **A2** [med] The exponential model (C = 2.4) fitted from one out-run holds on the GPU runner. Rejected: a table of measured k per depth (brittle). If the measured max step stays above 13 after the change, raise the blend towards linear (Task 3 fallback).
- **A3** [med] Changing k's curve is acceptable for the look: in-tunnel mid-fade looks a little brighter longer on entry (k lower at the same depth for d 14..24). Rejected: moving CAVE_LOOK_FADE (the node test pins `caveLookK(10) === 0`, `hideout.test.mjs:282`, and a 36 m end keeps the fade complete before the switch at 36 / 42).
- **A4** [high] Driving in is unaffected (largest step 4.5) and the hard switch step at d = 36 (20 -> 9.7 = 10.2) stays under 15 as before.

## Consequences
- At equal depth the cave look is weaker for d 14..30 and the same at both ends; hall lamps start a little later in intensity (k = 0.007 at d 14 instead of 0.03).
- Veil opacity and lining follow k, so they change steps accordingly (all <= 0.17 per 2 m).
