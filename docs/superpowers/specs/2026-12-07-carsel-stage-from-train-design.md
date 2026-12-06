# Change vehicle from the train: stage the parked car, not the loco (#951)

Status: self-approved (headless enrich, no human in the loop).

## Why

Pause menu, "Fahrzeug wechseln" while driving the steam loco (`TRAIN.on`): the preview car is staged at the loco, and the real car is teleported there for good.

## Reproduction (headless, measured 2026-12-07)

Playwright, hand world, Z out of the start car, board the loco at Sisseln, drive and stop (`trainSim`), Escape, `#pausevehicle`, wait for `carsel().open`:

- Parked car (`FOOT.car`, boarded from): x 1882.99, y 21.62, z -291.16.
- Loco / `P` at pause: x 2032.97, y 16.54, z 535.98.
- Preview car (`carPose().pos`): x 2032.97, y 16.54, z 535.98. That is the loco, 827 m from the parked car. Height vs `groundH` there: 0.03 m (the rail ribbon offset), so the car does not float; it stands in the wrong place.
- After "Drive on" the car mesh is still at the loco. After Z out of the loco, `foot().car` is 1882.99/21.62/-291.16 but `foot().carMesh` is 2032.97/535.98: the car stays teleported, the walker's car is at the loco, the logical parked pose is elsewhere.

The issue's guess (wrong height) is only half right: the position is wrong, the height is correct for the wrong place. In the train, terrain under the loco may differ from the parked car's by metres; here 5 m.

## Cause

- `game.js:6684` `const stageAt = () => stagePose(FOOT.on ? FOOT.car : null, P);` falls back to `P` whenever `FOOT.on` is false.
- In the train `FOOT.on` is false (`boardTrain`, `game.js:5237`) and `P` mirrors the loco (`syncTrainP`, `game.js:5256`).
- The parked car's pose lives in `TRAIN.car` (`game.js:5237`, comment `game.js:4774`), which `stageAt` never reads.
- `showcaseCar` (`game.js:6685`) writes `stageAt()` into `car.position` and nothing moves the mesh back while on foot or on the train, so the preview pose sticks.

## Design

- `carselect.js`: new pure `parkedCarOf(foot, train)` returns `foot.on ? foot.car : train.on ? train.car : null`. `stagePose` stays as is.
- `game.js:6684`: `stageAt = () => stagePose(parkedCarOf(FOOT, TRAIN), P)`; import it in the `carselect.js` import list (`game.js:57`).
- Effect: the stage, the turntable camera (`stepTurntable`, `game.js:6126`) and the spin start angle (`openCarSel`, `game.js:6686`) use the parked pose in the train. The car mesh ends where it already was, so Drive on and Back leave it untouched.

## Acceptance criteria

- In the train, "Fahrzeug wechseln" shows the preview car at the parked car's x/y/z, not at the loco, on the ground (|y - groundH| < 0.1).
- After Drive on and after Back, the car mesh is still at the parked pose; Z out of the loco and walking to the car finds it there.
- Driving the car and walking are unchanged (#903 test still green).
- Unit test for `parkedCarOf` covers foot, train, neither.

## Assumptions

- **A1** [high] Fix in `stageAt` via the parked pose, not by repositioning the car mesh after the swap. Rejected: restore the mesh in `leaveVehicleSwap`. `game.js:6684` is the single cause, and #903 used the same seam (`carselect.js:157`).
- **A2** [med] A small pure helper `parkedCarOf` in `carselect.js` instead of an inline ternary in `game.js`, so it is unit-testable in node without the 2 h browser suite. Rejected: inline ternary (untestable without Playwright).
- **A3** [med] Helicopter mode (`FLY.on`) has the same `P` fallback; not touched, the heli replaces the car and no parked car exists there (not verified in a browser).
- **A4** [med] The parked pose's `y` is already the ground height at the car (`stepCar` stored it), so no extra ground snap is added in the stage. Rejected: re-sampling `groundH` in `stageAt`; `FOOT.car.y` is what the #903 fix trusts too (`carselect.js:157`).

## Consequences

- The turntable camera frames the parked car, so in the train the background is the car's surroundings, not the station.
- Opening the vehicle swap in the train no longer moves the logical or visual car; `R.swapped` handling is unchanged.

## Discoveries (not in scope)

- `FLY.on` has the same `P` fallback (A3).
