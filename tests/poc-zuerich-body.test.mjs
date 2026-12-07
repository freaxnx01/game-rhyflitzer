import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BODY_PITCH } from '../bodypitch.js';
import { bodyAngles, PITCH_GAIN, ROLL_PER_SLIP, AIR_PITCH_PER_VY } from '../poc/webgpu-zuerich/js/zuerich-body.js';

const LEVEL = { air: false, centre: 10, fore: 10, aft: 10, vs: 0, vy: 0 };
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
