# Left/right roll the plane during a loop (#2339) Design

Tester: "während dem looping reagiert flieger nicht auf steuerung z.b. links/rechts". Decision (maintainer, 2026-12-20): left/right act as a **roll** during a loop, so the player can roll out of or twist the loop. **The loop itself keeps running** (still committed, same path, same loopRate).

## Today

- `plane.js` `nextRollState` (~117-118): `if (looping(s)) return { roll: settle(wrap(s.roll), 0, rollRate, dt), rollRate: 0, aileron: 0 }`, so wings are levelled and the key is dropped.
- `nextHold` (~109) returns 0 in a loop, `yaw`/`rudder` (~154-155) are 0 in a loop or a roll.
- The loop path follows the nose only (`stepAir` ~159-162): `moved(..., v*cos(pitch))`, `vy = v*sin(pitch)`; roll is not read. So a roll cannot change the path, only the drawn attitude.

## Design

In a loop `nextRollState` runs the normal roll-rate model (aileron slew, `rollAccel`-limited rate, bank as the integral) but with a **free roll**: `rollRateTarget(..., free = true)` gives `aileron * rollSpin` (2.2 rad/s, a Cub's roll rate) with no soft band at `rollMax` and no `rollHoldS` hold. The key alone decides.

- Key held: the plane rolls at up to `rollSpin`, wrapping through ±π (`wrap`), so a full barrel-roll in the loop is possible.
- Key released: the existing no-aileron rule: a roll past `rollMax`, or one on its way back, levels by the shortest way at `recoverRate`; a tilt inside the free zone stays. Same feel as outside a loop.
- `bankTo` (the world-edge turn, game.js:9146) is ignored in a loop: it would steer a loop to a flat bank target. Pass bank 0, aileron settles to 0.
- Path, pitch, yaw, heading: unchanged. A rolled loop stays in its vertical plane (arcade, no turning loop). `yaw`/`rudder` stay 0 in a loop.
- Loop exit with a roll left over: `rolling()` (|roll| > rollMax) is true, so the existing "no turn, nose settles to trim, wings level at recoverRate" runs. No new rule.
- Venom: `JET = { ...PLANE, ...}` inherits everything; its own `rollSpin` is inherited (2.2) and `rollRate: 2.5` is the old levelling rate, unused by the new path. Test with the `JET` config too.

## Composition of heading and attitude (drawn)

`planemesh.js:223` sets `rotation.order = 'YZX'` and `game.js:9081` `drawPlane` sets `(roll, -th, pitch)`: heading outermost, then pitch about the side axis, then roll about the nose axis. Pitch above 90° (over the top) with a roll therefore draws as a roll about the nose of an inverted plane, no extra code and no gimbal issue (Euler angles are set directly, never decomposed). `stepAir` keeps the roll in `s.roll` separate from `s.pitch`; they never mix in the model.

## Cases checked

- Stall mid-loop: `fallOut` (~88) folds the attitude back and sets `roll: 0` (wings level), unchanged: a stalled plane has no airflow for ailerons.
- Touchdown inside a loop: crash already (`pitch > pitchMax`), roll irrelevant.
- Camera: the chase, near, drone and side views keep the horizon level (`camera.up` reset, game.js ~6706) and ignore roll; the cockpit view rolls with the plane (`planeEyeCamera`), correct for a rolled loop.
- Obstacle boxes read x, z, y only: no change.

## Assumptions

- [high] Only `nextRollState`/`rollRateTarget` change; stepAir already passes `s` and input in. Evidence: plane.js:117-118, 150.
- [high] The path stays in the vertical plane, no turn in a loop (maintainer: "the loop keeps running"). Evidence: plane.js:154.
- [high] Draw order handles roll at any pitch. Evidence: planemesh.js:223, game.js:9081.
- [med] Free roll at `rollSpin` with no hold, ungated by `vRoll`. A loop starts from `vLoop` (38 m/s), above `vRoll` (24), but a slow loop top can fall below it; no gate keeps the key always live. Alternative if felt too twitchy: reuse `rollRateMax` (1.4).
- [med] A small bank held into the loop entry is no longer levelled by `settle` (the old loop did); it stays like it does outside a loop.
- [med] `bankTo` ignored in a loop.
- [high] Existing test "in a loop the wings level themselves, whatever the bank key" (tests/plane.test.mjs ~144) states the old behaviour and must be replaced, not bent to pass.
- TODO.md ~130 (inverted stall in `fallOut`): the heading-flip branch is already tested (tests/plane.test.mjs ~78, pitch 2.0), the `s.pitch >= 1.5π` branch and a stall with a roll in the loop are not. This issue adds both tests and updates the TODO line.
