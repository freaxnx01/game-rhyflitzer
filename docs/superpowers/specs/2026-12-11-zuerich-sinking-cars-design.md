# The Zürich car's body rolls to the ground and the patrol checks it as drawn (#1864)

## Problem

The Zürich patrol (v0.2.0, world 2026-12-09, run 2026-12-11 21:31, centre x 16.0 z -125.5, r 600 m) flagged **15 cars
sinking**, 14 of them by exactly 0.3 m and one by 0.5 m. The findings clump along a few streets (x 146–214 / z 158–292,
x -57…-61 / z -501…-531, x 407–410 / z -110…-124). The uniform depth looked like either a systematic offset between the
car's ride height and the road surface it stands on, or a threshold sitting at the noise floor.

## Root cause (measured)

Measured in the GPU browser (WebGL2 path) over the 15 listed cells: `window.__poc.heightAt` is the drawn ground (the
car's `P.y` comes from the same field, `groundAt` = `heightAt` off the bridges), the heading is the road's direction from
`patrol.showAt(...).th`, `checkCarBody` unchanged, sweeping ±12 m along the heading in 0.5 m steps.

1. **"Exactly 0.3" is an artefact of reporting.** `createFindings.add` keeps the first sample over 0.25 m per cell
   (`zuerich-patrol-checks.js`) and `m1()` rounds to 0.1 m, so any depth in [0.25, 0.35) prints "0.3". The deepest point
   of the sweep is 0.30 to 0.92 m at 12 of the 15 cells (2.4 m at one cell where the straight sweep leaves the road,
   0.27 at one, 0 at one, the sweep being a straight line and not the real curve). The check fires on real
   corner-in-terrain geometry, not on jitter.
2. **Ride height is a small, real offset, but not the cause.** The car is drawn at `P.y + 0.06`
   (`DRIVE.rideHeight`, `zuerich-car.js:14,96`) while the check used `P.y`. Counting the 0.06 m clears 3 of 15 cells.
3. **The body does not follow the ground it stands on.** `bodyAngles` (`zuerich-body.js`) pitches 80 % of the
   along-slope (game parity, `PITCH_GAIN`) and rolls only with sideways slip, never with the cross slope. The drawn
   ground beside these roads falls or rises 0.1 to 0.6 m over the car's 2 m width (sampled cross slopes 0.04 to 0.62 m
   per 2 m: hillside streets, banks at the road edge). A box with a level cross-section on a side slope puts its uphill
   corners under the ground. Replaying the sweep with the body rolled to the cross slope (and counting the 0.06 m):
   deepest depth 0 at 8 of the 15 cells, 0.25 to 0.82 m at 6, 2.3 m at 1 (off the road in the straight sweep). With full
   pitch (gain 1.0) one more cell clears and one gets worse.

**Verdict.** The check is right -- it measures the drawn corner against the drawn ground, and the car does clip the
bank. The cause is the body model that feeds it: ride height ignored by the check, roll ignored by the body.
`THRESHOLDS.sinking` stays 0.25 m.

## Intent

The body the patrol checks is the body that is drawn: it stands at `P.y + RIDE_HEIGHT` and rolls with the cross slope of
the ground under it.

## Decision

- `zuerich-body.js`: `CROSS_REACH` (1 m, the capsule radius) and `RIDE_HEIGHT` (0.06 m, moved here from
  `zuerich-car.js`). `bodyAngles` takes `left` / `right` ground samples and adds `atan(bodySlope(centre, left, right,
  CROSS_REACH))` to the roll: the cross slope is read like the pitch's, so a kerb or deck-edge sample more than
  `BODY_PITCH.step` off is left out (`bodypitch.js`) and the slope runs one-sided. In the air the ground roll is 0. A
  caller without side samples gets the old roll (`left`/`right` default to `centre`). The ground roll is eased in with
  `speed`, full from `ROLL_EASE_SPEED` (1 m/s) on, so a car standing still is upright (A5).
- `zuerich-car.js`: `settleBody` samples the ground `CROSS_REACH` to each side of the heading, passes the car's ground
  speed and draws the body at `P.y + RIDE_HEIGHT` from the one shared constant.
- `zuerich-patrol.js`: `observe` passes `y + RIDE_HEIGHT` to `checkCarBody`. `checkCarInGround` keeps `y` -- its 1 m is
  for the hill, not the body.

## Assumptions

- **A1** [high] The check stays at 0.25 m. Rejected: raising it. The measured depths are real corner-in-terrain, not
  jitter (above); `zuerich-patrol-checks.js:38`.
- **A2** [high] The check uses `P.y + RIDE_HEIGHT`, as drawn. Rejected: leaving it at `P.y`, a conservative check that
  flags what is not drawn; `zuerich-car.js:96`.
- **A3** [med] The drawn body rolls with the cross slope of the ground (a visible change on side slopes; the game's own
  cars roll only with slip, `game.js` stepCar). Rejected: leaving the car level and exempting side slopes in the check,
  which hides a clipping the player sees; `zuerich-body.js:20-27`.
- **A4** [med] `PITCH_GAIN` stays 0.8. Rejected: gain 1.0 (parity with the game, #1503): it clears one more cell and
  worsens another.
- **A5** [high] The ground roll belongs to a driving car: it is eased in with the speed and 0 at a standstill (maintainer
  decision, 2026-12-12, after `test_r_puts_the_car_back_on_the_road_upright_and_stopped` went red on roll -0.059 rad).
  Rejected: relaxing that test, and easing the roll in over time after a reset (state and `dt` in `settleBody` for the
  same result). The patrol is unaffected: `observe` only measures while the autopilot drives, at 4 to 9 m/s.

## Consequences

- The car leans into side slopes while it drives (up to about 0.2 rad on a 20 % cross slope); camera and collision stay
  level, only `chassisPivot` tilts.
- Cells with a bank at the road edge stay flagged, with the real maximum depth: the report shows fewer, deeper findings.
- `__poc.tilt()` returns a roll while the car drives along a side slope and 0 once it stands (the page tests read it).
- A car parked on a side slope -- after <kbd>R</kbd> or a *Hin* jump to a finding -- stands level and may put its uphill
  corners in the bank again; that is the visible price of A5.

## Goals

- `THRESHOLDS.sinking` is 0.25 m and `PITCH_GAIN` is 0.8, asserted by a test.
- A pure test shows a level body on a side slope is flagged and the rolled one is not, so the check stays live.
- The 15 listed cells are re-measured; what still exceeds 0.25 m stays a finding and gets a follow-up issue.

## Non-goals

- The game's own cars (`game.js` stepCar). This is the Zürich PoC's body only.
- The terrain itself: a bank that really does cut into the road edge is a ground problem, not a body one.
