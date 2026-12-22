// #2472: the Zürich metre grid's road-edge gap posts -- how far the road edge stands over the ground beside it
// (the main game's ground grid #2422 ported to the Zürich PoC). Pure: no three.js, no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GAP_OK, GAP_WARN, gapColor, gapStats, gapLine } from '../poc/webgpu-zuerich/js/zuerich-road-gap.js';

test('gapColor_byGap_blueWhenTheGroundStandsOverTheRoad', () => {
  assert.deepEqual(gapColor(-0.11), [0.2, 0.5, 1]);
});

test('gapColor_byGap_greenUpToTheOkThresholdOnBothSides', () => {
  assert.deepEqual(gapColor(-0.1), [0.2, 0.9, 0.2]);
  assert.deepEqual(gapColor(0.1), [0.2, 0.9, 0.2]);
});

test('gapColor_byGap_yellowOverTheOkThresholdUpToWarn', () => {
  assert.deepEqual(gapColor(0.1001), [1, 0.85, 0.1]);
  assert.deepEqual(gapColor(0.3), [1, 0.85, 0.1]);
});

test('gapColor_byGap_redBeyondWarn', () => {
  assert.deepEqual(gapColor(0.31), [1, 0.15, 0.1]);
});

test('gapThresholds_okAndWarn', () => {
  assert.equal(GAP_OK, 0.1);
  assert.equal(GAP_WARN, 0.3);
});

test('gapStats_empty_nNull', () => {
  assert.deepEqual(gapStats([], 0, 0), { n: 0, mean: null, max: null, near: null });
});

test('gapStats_three_meanMaxNear', () => {
  const s = gapStats([{ x: 0, z: 5, gap: 0.1 }, { x: 0, z: -5, gap: 0.5 }, { x: 9, z: 5, gap: 0.3 }], 0, -3);
  assert.equal(s.n, 3);
  assert.ok(Math.abs(s.mean - 0.3) < 1e-9);
  assert.equal(s.max, 0.5);
  assert.equal(s.near, 0.5);   // the sample nearest the car, at (0, -5)
});

test('gapLine_empty', () => {
  assert.equal(gapLine({ n: 0, mean: null, max: null, near: null }), 'gap — no road edge near');
});

test('gapLine_values', () => {
  assert.equal(gapLine({ n: 84, mean: 0.05, max: 0.31, near: 0.12 }), 'gap near 0.12 m · mean 0.05 · max 0.31 · n 84');
});
