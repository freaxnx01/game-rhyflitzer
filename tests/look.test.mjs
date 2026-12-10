import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOOK, lookZero, lookDrag, lookStep } from '../look.js';

test('lookDrag: right drag looks right, up drag looks up', () => {
  const s = lookDrag(lookZero(), 100, -40);
  assert.ok(s.yaw > 0); assert.ok(s.pitch > 0);
  assert.ok(Math.abs(s.yaw - 100 * LOOK.radPerPx) < 1e-9);
});
test('lookDrag: clamps yaw and pitch', () => {
  const s = lookDrag(lookZero(), 1e6, -1e6);
  assert.equal(s.yaw, LOOK.maxYaw); assert.equal(s.pitch, LOOK.maxPitch);
  const t = lookDrag(lookZero(), -1e6, 1e6);
  assert.equal(t.yaw, -LOOK.maxYaw); assert.equal(t.pitch, -LOOK.maxPitch);
});
test('lookDrag: scale multiplies the turn (touch uses TOUCH_LOOK)', () => {
  assert.ok(Math.abs(lookDrag(lookZero(), 10, 0, 2).yaw - 20 * LOOK.radPerPx) < 1e-9);
});
test('lookDrag: does not mutate its input', () => {
  const a = lookZero(); lookDrag(a, 50, 50); assert.deepEqual(a, lookZero());
});
test('lookStep: held keeps the offset', () => {
  const a = { yaw: 1, pitch: 0.5 };
  assert.deepEqual(lookStep(a, true, 1), a);
});
test('lookStep: released glides monotonically to exactly zero in about a second', () => {
  let s = { yaw: 2, pitch: -1 }, prev = Math.abs(s.yaw);
  for (let i = 0; i < 60; i++) { s = lookStep(s, false, 1 / 60); assert.ok(Math.abs(s.yaw) <= prev); prev = Math.abs(s.yaw); }
  assert.deepEqual(s, { yaw: 0, pitch: 0 });
});
test('lookStep: a huge dt does not overshoot', () => {
  assert.deepEqual(lookStep({ yaw: 1, pitch: 1 }, false, 100), { yaw: 0, pitch: 0 });
});
