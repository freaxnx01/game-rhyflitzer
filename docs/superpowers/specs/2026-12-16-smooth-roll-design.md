# Smooth roll-rate model (#2174)

## Problem
Banking and rolling are two modes in `plane.js`: the roll angle follows `bankSet · rollMax` (exponential settle), then after `rollHoldS` `nextRoll` jumps to a constant `rollSpin`, and back to the settle on release. The rate steps at each switch, which reads as a jerk (user video, 2026-12-16, 2–3 taps at ~174 km/h).

## Decided (user, 2026-12-16)
One continuous model, flight-sim style: input → slew-limited aileron → roll rate with inertia → bank angle as the integral. Keep: a tap tilts and stays, the opposite key tilts back (#2164); a deliberate hold at the bank limit from `vRoll` rolls (#1939); air only; the edge turn still levels the wings. Supersedes `bankSet`, `nextBankSet`, `rollSpin`'s hard switch.

## Design
- State (air only, absent on the ground): `aileron` ∈ [-1, 1], `rollRate` (rad/s), `hold` (s, as today).
- `aileron' = approach(aileron, bankInput, aileronSlew·dt)`, `aileronSlew: 4` /s. `bankInput` is `input.bank`, or for the edge turn `clamp(bankKp·(bankTo·rollMax − roll)/rollMax, -1, 1)` with `bankKp: 3` (`bankTo` replaces `bank`).
- Target rate: `aileron · rollRateMax` (`rollRateMax: 1.4` rad/s) inside the free zone |roll| ≤ `rollMax` (0.6); the soft limit scales an outward target by `1 − smoothstep(rollMax − 0.15, rollMax, |roll|)` so the rate runs out at the limit instead of stopping.
- Break-through: `hold` counts the seconds the same bank key is held with |roll| ≥ 0.9·`rollMax` (as `nextHold` does today: from `vRoll`, not stalled, not looping, key held). From `hold ≥ rollHoldS` the target rate is `aileron · rollSpin` (4 rad/s) and the soft limit is off; the rate reaches it through the inertia, no jump.
- Recovery: outside ±`rollMax` with no bank key (`aileron` ≈ 0 and |roll| > rollMax) the target rate is `recoverRate` (2 rad/s) towards the nearest level (shortest way), so a roll released mid-way finishes to level; inside the free zone the bank is latched (rate target 0).
- Inertia: `rollRate' = settle(rollRate, target, rollInertia, dt)`, `rollInertia: 6` /s; `roll' = wrap(roll + rollRate'·dt)`.
- Loop: unchanged (roll settles to 0, `rollRate` reset to 0); stall: unchanged.
- `rolling()`, yaw `g·tan(roll)/v`, the "no turn while rolling" guard and the landing check read `roll` as today.
- Ground states never carry `aileron`/`rollRate`; `planeStart`/`stepGround` unchanged. Touch stick `x` is the analog `bank`.

Numbers: a 0.1 s tap ≈ 7° and stays; ~0.5 s hold reaches the 34° limit; a break-through hold needs `rollHoldS` more.

## Consequences
- Tests of the old mechanism (`bankSet`, `bankRate`, the `FULL_BANK_S` timing, "buildup release latches") are rewritten for the new model; the **behaviour** tests of #1939/#2164 (tap latches, opposite key back, hold rolls from vRoll, never below vRoll, release mid-roll levels, no turn while rolling, no pitch pull in a roll, loop levels the wings, edge turn levels) keep their meaning.
- `bankRate` and `bankSet` leave `PLANE`; the PLANE config pin test is updated.
