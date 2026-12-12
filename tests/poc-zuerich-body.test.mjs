import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BODY_PITCH } from '../bodypitch.js';
import { bodyAngles, PITCH_GAIN, ROLL_PER_SLIP, AIR_PITCH_PER_VY, CROSS_REACH, RIDE_HEIGHT, ROLL_EASE_SPEED } from '../poc/webgpu-zuerich/js/zuerich-body.js';

const LEVEL = { air: false, centre: 10, fore: 10, aft: 10, vs: 0, vy: 0 };
const DRIVING = { ...LEVEL, speed: ROLL_EASE_SPEED };   // the ground roll is eased in with the speed, full from here on
const reach = BODY_PITCH.reach;

test('bodyAngles_level_isFlat', () => {
  assert.deepEqual(bodyAngles(LEVEL), { pitch: 0, roll: 0 });
});

test('bodyAngles_uphill_noseUpByEightyPercentOfTheSlope', () => {
  const slope = 0.1;
  const { pitch } = bodyAngles({ ...LEVEL, fore: 10 + slope * reach, aft: 10 - slope * reach });
  assert.ok(Math.abs(pitch - Math.atan(slope) * PITCH_GAIN) < 1e-12, `${pitch}`);
  assert.ok(pitch > 0);
});

test('bodyAngles_downhill_noseDown', () => {
  assert.ok(bodyAngles({ ...LEVEL, fore: 9.8, aft: 10.2 }).pitch < 0);
});

test('bodyAngles_deckEdgeAhead_isLeftOut', () => {
  // the riverbed 6 m below the deck ahead is not the slope the car stands on (#347): one-sided from the other sample
  const { pitch } = bodyAngles({ ...LEVEL, fore: 4, aft: 10 });
  assert.equal(pitch, 0);
});

test('bodyAngles_slidingRight_rollsByTheSlipSpeed', () => {
  const { roll } = bodyAngles({ ...LEVEL, vs: 5 });
  assert.ok(Math.abs(roll + 5 * ROLL_PER_SLIP) < 1e-12, `${roll}`);
  assert.equal(bodyAngles({ ...LEVEL, vs: -5 }).roll, -roll);
});

test('bodyAngles_inTheAir_noSlopeButTheVerticalSpeedTilts', () => {
  const { pitch, roll } = bodyAngles({ ...LEVEL, air: true, fore: 12, aft: 8, vy: 4 });
  assert.ok(Math.abs(pitch + 4 * AIR_PITCH_PER_VY) < 1e-12, `${pitch}`);
  assert.equal(roll, 0);
});

// #1864: the body of a driving car also follows the cross slope of the ground it stands on, so a car on a hillside street
// does not put its uphill corners under the drawn ground (the patrol's 'sinking' findings).
test('bodyAngles_groundFallsToTheRight_rollsRightSideDownBySlope', () => {
  // left 0.2 m higher than right over 2 * CROSS_REACH: slope 0.1, right side down = positive roll
  const { roll } = bodyAngles({ ...DRIVING, left: LEVEL.centre + 0.1, right: LEVEL.centre - 0.1 });
  assert.ok(Math.abs(roll - Math.atan(0.1 / CROSS_REACH)) < 1e-12, `${roll}`);
});

test('bodyAngles_groundRisesToTheRight_rollsLeftSideDown', () => {
  assert.ok(bodyAngles({ ...DRIVING, left: LEVEL.centre - 0.1, right: LEVEL.centre + 0.1 }).roll < 0);
});

test('bodyAngles_sideSampleOverOneMetreOff_isLeftOut_likeAKerb', () => {
  // right sample 1.5 m lower: a kerb/deck edge, one-sided slope from the centre to the left sample only
  const { roll } = bodyAngles({ ...DRIVING, left: LEVEL.centre + 0.2, right: LEVEL.centre - 1.5 });
  assert.ok(Math.abs(roll - Math.atan(0.2 / CROSS_REACH)) < 1e-12, `${roll}`);
});

test('bodyAngles_inTheAir_ignoresTheGroundRoll', () => {
  assert.equal(bodyAngles({ ...DRIVING, air: true, left: 11, right: 9 }).roll, 0);
});

// #1864, maintainer decision 2026-12-12: after R the car stands upright and stopped (test_poc_webgpu_zuerich.py
// test_r_puts_the_car_back_on_the_road_upright_and_stopped), so the ground roll belongs to a car in motion: it eases in
// from a standstill to the full cross slope at ROLL_EASE_SPEED.
test('bodyAngles_standingOnACrossSlope_staysUpright', () => {
  assert.equal(bodyAngles({ ...LEVEL, left: LEVEL.centre + 0.1, right: LEVEL.centre - 0.1 }).roll, 0);
});

test('bodyAngles_rollingAtHalfTheEaseSpeed_isHalfWayIntoTheCrossSlope', () => {
  const { roll } = bodyAngles({ ...LEVEL, speed: ROLL_EASE_SPEED / 2, left: LEVEL.centre + 0.1, right: LEVEL.centre - 0.1 });
  assert.ok(Math.abs(roll - Math.atan(0.1 / CROSS_REACH) / 2) < 1e-12, `${roll}`);
});

test('bodyAngles_wellAboveTheEaseSpeed_isNotRolledFurther', () => {
  const full = bodyAngles({ ...DRIVING, left: LEVEL.centre + 0.1, right: LEVEL.centre - 0.1 }).roll;
  assert.equal(bodyAngles({ ...DRIVING, speed: 20, left: LEVEL.centre + 0.1, right: LEVEL.centre - 0.1 }).roll, full);
});

test('bodyAngles_drivingBackwards_rollsLikeDrivingForwards', () => {
  const sideways = { left: LEVEL.centre + 0.1, right: LEVEL.centre - 0.1 };
  assert.equal(bodyAngles({ ...LEVEL, speed: -ROLL_EASE_SPEED, ...sideways }).roll, bodyAngles({ ...DRIVING, ...sideways }).roll);
});

test('bodyAngles_withoutSideSamples_isTheOldRoll', () => {
  assert.equal(bodyAngles({ ...LEVEL, vs: 5 }).roll, -5 * ROLL_PER_SLIP);
});

test('rideHeight_isTheDrawnLift', () => assert.equal(RIDE_HEIGHT, 0.06));
