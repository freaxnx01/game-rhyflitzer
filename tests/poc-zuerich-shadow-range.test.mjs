/* #1784: how far the sun's shadows reach from the viewer, driving and flying. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { driveShadowRange, flightShadowRange } from '../poc/webgpu-zuerich/js/zuerich-shadow-range.js';

test('driveShadowRange_asBefore_160to420', () => {
  assert.equal(driveShadowRange(0), 160);
  assert.equal(driveShadowRange(20), 180);
  assert.equal(driveShadowRange(1000), 420);
  assert.equal(driveShadowRange(Number.NaN), 160);
});

test('flightShadowRange_reachesWellPastTheGroundInView', () => {
  // the tester's flight over the track field: about 70 m over the ground; the take-off height is 120 m
  for (const agl of [3, 70, 120, 400]) {
    const range = flightShadowRange(agl);
    assert.ok(range >= 600 + agl, `${agl} m: ${range} m`);
    assert.ok(range <= 1400, `${agl} m: ${range} m`);
  }
  assert.ok(flightShadowRange(120) > flightShadowRange(70));
  assert.equal(flightShadowRange(Number.NaN), flightShadowRange(0));
});
