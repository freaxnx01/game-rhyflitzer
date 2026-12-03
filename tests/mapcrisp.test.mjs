import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backingScale, needsRebuild, blitSrc, bboxOverlap } from '../mapcrisp.js';

test('backingScale_Minimap_IsOneToOne', () => {
  assert.deepEqual(backingScale(400, 200, 2, 800, 400, 2.4e6), { k: 1, w: 800, h: 400 });
  assert.equal(backingScale(140, 70, 1, 800, 400, 2.4e6).k, 1);
});
test('backingScale_BigMapAtDpr2_IsCappedByPixels', () => {
  const b = backingScale(1760, 880, 2, 800, 400, 2.4e6);
  assert.ok(b.k > 2.5 && b.k < 2.9 && b.w * b.h <= 2.4e6 * 1.01);
});
test('backingScale_BigMapAtDpr1_FollowsCssWidth', () => {
  assert.equal(backingScale(1177, 589, 1, 800, 400, 2.4e6).w, 1177);
  assert.equal(backingScale(1177, 589, 3, 800, 400, 2.4e6).w, backingScale(1177, 589, 2, 800, 400, 2.4e6).w);
});
const base = { z: 2, cx: 400, cy: 200, over: 1.5, k: 1, flags: '00', ver: 0 };
test('needsRebuild_SameViewInsideCache_IsFalse', () => {
  assert.equal(needsRebuild(base, { z: 2, ox: 430, oy: 200 }, 1, '00', 0, 800, 400), false);
});
test('needsRebuild_ViewLeavesTheCache_IsTrue', () => {
  assert.equal(needsRebuild(base, { z: 2, ox: 520, oy: 200 }, 1, '00', 0, 800, 400), true);
});
test('needsRebuild_ZoomKFlagsOrVersionChanged_IsTrue', () => {
  const v = { z: 2, ox: 400, oy: 200 };
  assert.equal(needsRebuild(base, { ...v, z: 4 }, 1, '00', 0, 800, 400), true);
  assert.equal(needsRebuild(base, v, 1.5, '00', 0, 800, 400), true);
  assert.equal(needsRebuild(base, v, 1, '10', 0, 800, 400), true);
  assert.equal(needsRebuild(base, v, 1, '00', 1, 800, 400), true);
  assert.equal(needsRebuild(null, v, 1, '00', 0, 800, 400), true);
});
test('blitSrc_CentredView_TakesTheMiddleOfTheCache', () => {
  assert.deepEqual(blitSrc({ z: 2, ox: 400, oy: 200 }, base, 800, 400, 1), { sx: 200, sy: 100, sw: 800, sh: 400 });
});
test('blitSrc_ShiftedView_MovesBackingPixels', () => {
  assert.equal(blitSrc({ z: 2, ox: 410, oy: 200 }, base, 800, 400, 1.5).sx, Math.round(1.5 * (200 + 20)));
});
test('bboxOverlap_TouchingAndApart', () => {
  assert.equal(bboxOverlap([0, 0, 10, 10], [10, 5, 20, 20]), true);
  assert.equal(bboxOverlap([0, 0, 10, 10], [11, 0, 20, 20]), false);
});
