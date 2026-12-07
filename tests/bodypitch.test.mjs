import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BODY_PITCH, bodySlope } from '../bodypitch.js';

const close = (a, b, eps, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} vs ${b}`);

test('BODY_PITCH: samples 2 m out; a step over 1 m is a kerb or a deck edge (game.js lift > 1)', () => {
  assert.deepEqual(BODY_PITCH, { reach: 2, step: 1 });
});

test('bodySlope: flat is zero; a ramp is its rise over the 4 m between the samples', () => {
  assert.equal(bodySlope(0.3, 0.3, 0.3, 2), 0);
  close(bodySlope(1.0, 1.27, 0.73, 2), 0.54 / 4, 1e-12, 'bridge ramp, nose up');
  close(bodySlope(1.0, 0.73, 1.27, 2), -0.54 / 4, 1e-12, 'bridge ramp, nose down');
});

test('bodySlope: #347 -- the deck edge ahead (the riverbed 6.3 m below) is left out; the car stays level on a flat deck', () => {
  assert.equal(bodySlope(0.3, -6, 0.3, 2), 0);
  assert.equal(bodySlope(0.3, 0.3, -6, 2), 0, 'the edge behind, reversed against the wall');
});

test('bodySlope: one sample out -> the one-sided slope from the centre to the other', () => {
  close(bodySlope(1.0, -5, 0.8, 2), (1.0 - 0.8) / 2, 1e-12, 'drop ahead: centre minus aft');
  close(bodySlope(1.0, 1.2, -5, 2), (1.2 - 1.0) / 2, 1e-12, 'drop behind: fore minus centre');
  close(bodySlope(1.0, 2.5, 0.9, 2), (1.0 - 0.9) / 2, 1e-12, 'a wall rising ahead is left out too');
});

test('bodySlope: both samples out -> level', () => {
  assert.equal(bodySlope(5, 0, 0, 2), 0);
  assert.equal(bodySlope(5, 10, 0, 2), 0);
});

test('bodySlope: exactly 1 m is still a slope; just over is an edge', () => {
  close(bodySlope(5, 6, 4, 2), 2 / 4, 1e-12, 'exactly the step both ways');
  close(bodySlope(5, 6.01, 4.2, 2), (5 - 4.2) / 2, 1e-12, 'just over ahead');
});

test('bodySlope: a real slope steeper than the shadow step (0.5 m) still pitches the body', () => {
  close(bodySlope(5, 5.9, 4.1, 2), 1.8 / 4, 1e-12, 'about 24 deg of terrain');
});
