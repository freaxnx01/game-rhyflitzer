// The car body's pitch and roll for the Zürich PoC (#1503) -- pure, no three.js, no DOM. Ported from stepCar, game.js:6110
// (the car.rotation.z / car.rotation.x line near its end, commit 8d443749) with bodypitch.js: the nose follows the ground
// slope (80 %), the body of a driving car rolls with the ground's cross slope (#1864) and a little with the sideways slip
// speed, and in the air the vertical speed tips the nose.
// The game has no brake dive or acceleration squat; there is no spring or smoothing either, the angles are set each step.
import { BODY_PITCH, bodySlope } from '../../../bodypitch.js';

export const PITCH_GAIN = 0.8;          // game.js: atan(slope) * 0.8
export const ROLL_PER_SLIP = 0.01;      // rad per m/s of sideways speed: car.rotation.x = -vs * 0.01
export const AIR_PITCH_PER_VY = 0.03;   // rad per m/s of vertical speed: car.rotation.z += -P.vy * 0.03 while airborne

/** Ground samples reach metres ahead of and behind the centre, as bodypitch.js wants them. */
export const PITCH_REACH = BODY_PITCH.reach;

export const CROSS_REACH = 1;      // m: the car's half width (the capsule radius, zuerich-patrol-checks.js CAR_HALF_WIDTH)
export const RIDE_HEIGHT = 0.06;   // m the body is drawn over the ground (was zuerich-car.js DRIVE.rideHeight)
export const ROLL_EASE_SPEED = 1;  // m/s at which the ground roll is full: a standing car is upright, as R leaves it (#1864)

/**
 * pitch: radians, positive = nose up; roll: radians about the forward axis, positive = right side down.
 * `centre`, `fore`, `aft` are the ground heights under the car and PITCH_REACH ahead of and behind it, `left` and `right`
 * those CROSS_REACH to each side (missing: level across, the roll a caller without side samples got before); `vs` is the
 * speed to the right of the heading, `vy` the vertical speed, `speed` the speed along the ground (either way). The cross
 * slope is read like the pitch's, so a kerb or deck edge sample is left out (bodypitch.js), and it is eased in with the
 * speed: a car put down with R stands upright, a driving one leans into the slope.
 */
export function bodyAngles({ air, centre, fore, aft, left = centre, right = centre, vs, vy, speed = 0 }) {
  const slope = air ? 0 : bodySlope(centre, fore, aft, PITCH_REACH);
  const eased = Math.min(Math.abs(speed) / ROLL_EASE_SPEED, 1);
  const side = air ? 0 : Math.atan(bodySlope(centre, left, right, CROSS_REACH)) * eased;   // + = right side down
  return {
    pitch: Math.atan(slope) * PITCH_GAIN + (air ? -vy * AIR_PITCH_PER_VY : 0),
    roll: side + (0 - vs * ROLL_PER_SLIP)   // not -vs * k: that is -0 at rest
  };
}
