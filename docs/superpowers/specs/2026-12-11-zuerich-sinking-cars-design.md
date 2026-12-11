# Zürich patrol: cars "sunk 0.3 m" (#1864) - design

## Question

The patrol (v0.2.0, centre x 16.0 z -125.5, r 600 m) reports 15 `sinking` findings, 14 of them "0.3 m". Is it (a) a systematic offset
between the car's ride height and the road surface, or (b) the threshold `THRESHOLDS.sinking = 0.25` sitting at the noise floor?

## Measurements (GPU browser, WebGL2 path, the 15 listed cells)

`window.__poc.heightAt` (the drawn ground; the car's `P.y` is the same field, `groundAt` = `heightAt` off the bridges) sampled around each cell, car heading =
`patrol.showAt(...).th` (the road's direction), `checkCarBody` unchanged, sweep +-12 m along the heading in 0.5 m steps.

1. **"Exactly 0.3" is an artefact of reporting.** `createFindings.add` keeps the first sample over 0.25 per cell (`zuerich-patrol-checks.js`),
   and `m1()` rounds to 0.1 m. A depth in [0.25, 0.35) prints "0.3". The deepest point of the sweep is 0.30 to 0.92 m at 12 of 15 cells (2.4 m at one cell where
   the straight sweep leaves the road; 0.27 at one; 0 at one, as the sweep is a straight line, not the real curve). So (b) is not the cause: the check fires on real corner-in-terrain geometry, not on jitter.
2. **Ride height is a small, real offset, but not the cause.** The car is drawn at `P.y + 0.06` (`DRIVE.rideHeight`, `zuerich-car.js:14,96`); the check
   uses `P.y`. Counting the 0.06 m clears 3 of 15 cells (the ones with maxima 0.27 / 0.30 and the 0 one); 12 stay. So (a) explains a minor part, not the rest.
3. **The body does not follow the ground it stands on.** `bodyAngles` (`zuerich-body.js`) pitches 80 % of the along-slope (game parity, `PITCH_GAIN`)
   and rolls only with sideways slip: never with the cross slope. The drawn ground beside the road falls or rises 0.1 to 0.6 m over the car's 2 m width
   (sampled cross slopes 0.04 to 0.62 m per 2 m; hillside streets, banks at the road edge). A box with level cross-section on a side slope puts its uphill corners under the ground.
   Replaying the sweep with the body rolled to the cross slope (and counting 0.06 m): deepest depth 0 at 8 of 15 cells; 0.25 to 0.82 m at 6 (146.6/158.1, 149.0/168.1, 273.6/106.8, -60.2/-516.2, 161.8/-406.3, 407.7/-123.5), 2.3 m at 1 (-61.3/-531.5, off the road in the straight sweep).
   With full pitch (gain 1.0) one more cell clears (273.6/106.8) and 407.7/-123.5 gets worse (0.31).

**Verdict.** The check is right (it measures the drawn corner against the drawn ground, and the car does clip the bank). The cause is the body model that
feeds it: ride height ignored by the check, roll ignored by the body. Do not touch `THRESHOLDS.sinking`.

## Design

- The check measures the drawn body: its height is `P.y + RIDE_HEIGHT` (one shared constant in `zuerich-body.js`, used by `zuerich-car.js` and the patrol).
- `bodyAngles` takes two optional ground samples `left`/`right`, `CROSS_REACH` = 1 m (the capsule radius, `CAR_HALF_WIDTH`) either side. The ground roll is `atan(bodySlope(centre, left, right, CROSS_REACH))`
  (same kerb/deck-edge guard as the pitch: a sample over 1 m off the centre is left out), added to the slip roll, 0 in the air. Missing samples = centre = old behaviour.
  `PITCH_GAIN` stays 0.8 (game parity, #1503).
- The cells that stay deep after this are a terrain bank beside the road: real, listed in the PR, a separate issue (not hidden by a looser threshold).

## Assumptions

- **A1** [high] The check stays at 0.25 m. Rejected: raising it. Measured depths are real corner-in-terrain, not jitter (1 above); `zuerich-patrol-checks.js:38`.
- **A2** [high] The check uses `P.y + rideHeight`, as drawn. Rejected: leaving it at `P.y` (a conservative check that flags what is not drawn). `zuerich-car.js:96`.
- **A3** [med] The drawn body rolls with the cross slope of the ground (a visible change on side slopes; the game's own cars roll only with slip, `game.js` stepCar). Rejected: leaving the car level and
  exempting side slopes in the check (hides a clipping the player sees). `zuerich-body.js:20-27`.
- **A4** [med] `PITCH_GAIN` stays 0.8. Rejected: gain 1.0 (parity with the game, #1503; it clears 1 more cell and worsens another).

## Consequences

- The car leans into side slopes (up to about 0.2 rad on a 20 % cross slope); camera and collision stay level (only `chassisPivot` tilts).
- Cells with a bank at the road edge stay flagged, with the real max depth; the report now shows fewer, deeper findings.
- `__poc.tilt()` returns a roll when standing on a side slope (the page tests read it).
