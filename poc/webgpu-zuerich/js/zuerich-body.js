// The car body's pitch and roll for the Zürich PoC (#1503) -- pure, no three.js, no DOM. Ported from stepCar, game.js:6110
// (the car.rotation.z / car.rotation.x line near its end, commit 8d443749) with bodypitch.js: the nose follows the ground
// slope (80 %), the body rolls a little with the sideways slip speed, and in the air the vertical speed tips the nose.
// The game has no brake dive or acceleration squat; there is no spring or smoothing either, the angles are set each step.
import { BODY_PITCH, bodySlope } from '../../../bodypitch.js';

export const PITCH_GAIN = 0.8;          // game.js: atan(slope) * 0.8
export const ROLL_PER_SLIP = 0.01;      // rad per m/s of sideways speed: car.rotation.x = -vs * 0.01
export const AIR_PITCH_PER_VY = 0.03;   // rad per m/s of vertical speed: car.rotation.z += -P.vy * 0.03 while airborne

/** Ground samples reach metres ahead of and behind the centre, as bodypitch.js wants them. */
export const PITCH_REACH = BODY_PITCH.reach;

/**
 * pitch: radians, positive = nose up; roll: radians about the forward axis, positive = right side down.
 * `centre`, `fore`, `aft` are the ground heights under the car and PITCH_REACH ahead of and behind it; `vs` is the
 * speed to the right of the heading, `vy` the vertical speed.
 */
export function bodyAngles({ air, centre, fore, aft, vs, vy }) {
  const slope = air ? 0 : bodySlope(centre, fore, aft, PITCH_REACH);
  return {
    pitch: Math.atan(slope) * PITCH_GAIN + (air ? -vy * AIR_PITCH_PER_VY : 0),
    roll: 0 - vs * ROLL_PER_SLIP   // not -vs * k: that is -0 at rest
  };
}
