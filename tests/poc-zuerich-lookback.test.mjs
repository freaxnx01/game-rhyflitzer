/* #1493: hold B to look back -- only the chase and near cameras do. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lookBackActive, lookBackSign } from '../poc/webgpu-zuerich/js/zuerich-lookback.js';

test('lookBackActive_bHeldInChaseOrNear_isTrue', () => {
  assert.equal(lookBackActive(new Set(['KeyB']), 'chase'), true);
  assert.equal(lookBackActive(new Set(['KeyW', 'KeyB']), 'near'), true);
});

test('lookBackActive_topView_ignoresB', () => {
  assert.equal(lookBackActive(new Set(['KeyB']), 'top'), false);
});

test('lookBackActive_bNotHeld_isFalse', () => {
  assert.equal(lookBackActive(new Set(['KeyW']), 'chase'), false);
});

test('lookBackSign_isMinusOneWhileLookingBack', () => {
  assert.equal(lookBackSign(true), -1);
  assert.equal(lookBackSign(false), 1);
});
