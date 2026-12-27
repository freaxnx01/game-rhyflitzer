// #2015: the HUD speedometer's scales -- pure, so `node --test tests/speedo.test.mjs` runs it without a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DIALS, dialLabels, needleAngle } from '../speedo.js';
import { JET } from '../jet.js';
import { PLANE_NITRO } from '../planenitro.js';

const close = (a, b, eps, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} vs ${b}`);

test('dialLabels: seven labels, every dial\'s step apart, starting at 0', () => {
  assert.deepEqual(dialLabels(DIALS.road), ['0', '40', '80', '120', '160', '200', '240']);
  assert.deepEqual(dialLabels(DIALS.jet), ['0', '200', '400', '600', '800', '1000', '1200']);
  assert.deepEqual(dialLabels(DIALS.fast), ['0', '250', '500', '750', '1000', '1250', '1500']);   // #2695: the Mirage's
});

test('needleAngle: -135 at 0, +135 at max, pinned beyond it, never past either end', () => {
  close(needleAngle(0, DIALS.road), -135, 1e-9);
  close(needleAngle(240, DIALS.road), 135, 1e-9);
  close(needleAngle(660, DIALS.road), 135, 1e-9, 'pinned');
  close(needleAngle(630, DIALS.jet), 6.75, 1e-9);
  close(needleAngle(945, DIALS.jet), 77.625, 1e-9);
  close(needleAngle(-5, DIALS.road), -135, 1e-9);
});

test('DIALS.jet: the afterburner\'s top speed fits the dial, and the seven labels land on the 45-degree marks', () => {
  const afterburnerTop = JET.accel / JET.drag * PLANE_NITRO.thrustMul * 3.6;
  assert.ok(DIALS.jet.max >= afterburnerTop, `${DIALS.jet.max} vs ${afterburnerTop}`);
  assert.equal(DIALS.jet.max, 6 * DIALS.jet.step);
  assert.equal(DIALS.road.max, 6 * DIALS.road.step);
});
