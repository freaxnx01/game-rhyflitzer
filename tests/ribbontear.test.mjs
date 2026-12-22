// #1958: the opening ribbon on the Südspange tears when a vehicle drives through. Pure module, no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RIBBON, ribbonLine, ribbonCrossed, hangAngle, halfAngle, tearLevel } from '../ribbontear.js';

const rib = ribbonLine(100, 200, 0, 5, 10);   // road runs along +x, ribbon across it (along z), 5 m each side
const at = (x, z, y = 10.5) => ({ x, y, z });

test('ribbonLine: along the road and across it, as futureOpening uses them', () => {
  assert.deepEqual([rib.ux, rib.uz], [1, 0]);
  assert.ok(Math.abs(rib.nx) < 1e-12 && rib.nz === 1);
  assert.equal(rib.span, 5); assert.equal(rib.y0, 10);
});

test('ribbonCrossed: driving through the middle tears it, in either direction', () => {
  assert.equal(ribbonCrossed(rib, at(98, 200), at(101, 200), 1), true);
  assert.equal(ribbonCrossed(rib, at(101, 201), at(99.5, 201), 1), true);
});

test('ribbonCrossed: staying on one side, or no previous position, does nothing', () => {
  assert.equal(ribbonCrossed(rib, at(97, 200), at(99, 200), 1), false);
  assert.equal(ribbonCrossed(rib, null, at(101, 200), 1), false);
});

test('ribbonCrossed: past the posts misses, within a car radius of them hits', () => {
  assert.equal(ribbonCrossed(rib, at(99, 207), at(101, 207), 1), false);
  assert.equal(ribbonCrossed(rib, at(99, 205.8), at(101, 205.8), 1), true);
});

test('ribbonCrossed: a placement across the line is not driving', () => {
  assert.equal(ribbonCrossed(rib, at(90, 200), at(110, 200), 1), false);
  assert.ok(RIBBON.maxStep >= 3 && RIBBON.maxStep < 20);
});

test('ribbonCrossed: flying over it does not tear it', () => {
  assert.equal(ribbonCrossed(rib, at(99, 200, 20), at(101, 200, 20), 1), false);
  assert.equal(ribbonCrossed(rib, at(99, 200, 10 + RIBBON.band + 0.1), at(101, 200, 10 + RIBBON.band + 0.1), 1), false);
});

test('halfAngle: starts flat, ends hanging, never sinks the free end into the road', () => {
  const span = 5.6, hang = hangAngle(span);
  assert.equal(halfAngle(0, span), 0);
  assert.ok(Math.abs(Math.sin(hang) * span - (RIBBON.height - RIBBON.clear)) < 1e-9);
  let max = 0;
  for (let t = 0; t <= 4; t += 0.01) max = Math.max(max, halfAngle(t, span));
  assert.ok(max <= hang + 1e-9, max);
  assert.ok(Math.abs(halfAngle(4, span) - hang) < 0.01 * hang, halfAngle(4, span));
  assert.ok(halfAngle(0.3, span) > 0.5 * hang);   // it drops quickly
});

test('halfAngle: it flaps on the way down (not a plain monotone fall)', () => {
  const span = 5.6; let down = false;
  for (let t = 0.3; t < 2; t += 0.01) if (halfAngle(t + 0.01, span) < halfAngle(t, span) - 1e-6) down = true;
  assert.ok(down);
});

test('hangAngle: a short half hangs straight down', () => {
  assert.equal(hangAngle(0.5), Math.PI / 2);
});

test('tearLevel: louder when faster, clamped', () => {
  assert.equal(tearLevel(0), 0.4);
  assert.equal(tearLevel(100), 1);
  assert.ok(tearLevel(10) > tearLevel(5));
});
