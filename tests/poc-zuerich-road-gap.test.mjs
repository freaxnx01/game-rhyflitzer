// #2472: the Zürich metre grid's road-edge gap posts -- how far the road edge stands over the ground beside it
// (the main game's ground grid #2422 ported to the Zürich PoC). Pure: no three.js, no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GAP_OK, GAP_WARN, gapColor, gapStats, gapLine, roadEdgeSamples, stiltTransforms
} from '../poc/webgpu-zuerich/js/zuerich-road-gap.js';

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

// a 4 m wide road along x from (0,0) to (20,0): its ribbon (zuerich-geom.js roadRibbon) has edges at z = +2 and z = -2,
// cross-sections every 2 m (its own RIBBON_STEP)
const ROAD = { pts: [[0, 0], [10, 0], [20, 0]], w: 4 };
const SLOPED_GROUND = (x, z) => 0.02 * x;   // rises along the road, flat across it: the ground beside the edge is level with it

test('roadEdgeSamples_flatRoad_gapIsLift', () => {
  const samples = roadEdgeSamples([ROAD], 10, 0, 45, SLOPED_GROUND);
  assert.ok(samples.length > 0);
  for (const s of samples) assert.ok(Math.abs(s.gap - 0.06) < 1e-6, `gap ${s.gap}`);
  assert.ok(samples.every((s) => Math.abs(s.top - (SLOPED_GROUND(s.x, s.z) + 0.06)) < 1e-6));
  assert.ok(samples.every((s) => Math.abs(s.ground - SLOPED_GROUND(s.x, s.z)) < 1e-6));
});

test('roadEdgeSamples_stepBesideEdge_gapIsStep', () => {
  // the ground 0.5 m outside the edge lies 0.4 m lower: the edge floats gap = lift + 0.4, red
  const samples = roadEdgeSamples([ROAD], 10, 0, 45, (x, z) => (Math.abs(z) <= 2 ? 0 : -0.4));
  assert.ok(samples.length > 0);
  for (const s of samples) {
    assert.ok(Math.abs(s.gap - 0.46) < 1e-6, `gap ${s.gap}`);
    assert.deepEqual(gapColor(s.gap), [1, 0.15, 0.1]);
  }
});

test('roadEdgeSamples_bridge_skipped', () => {
  const bridge = { pts: [[0, 0], [10, 0], [20, 0]], w: 4, bridge: true };
  assert.deepEqual(roadEdgeSamples([bridge], 10, 0, 45, () => 0), []);
  // a bridge among ground roads: only the ground road's edges show up
  const samples = roadEdgeSamples([bridge, ROAD], 10, 0, 45, () => 0);
  assert.ok(samples.length > 0);
});

test('roadEdgeSamples_beyondRadius_skipped', () => {
  assert.deepEqual(roadEdgeSamples([ROAD], 100, 100, 40, () => 0), []);   // the road lies nowhere near
  const near = roadEdgeSamples([ROAD], 0, 0, 45, () => 0);   // every sample, out to x = 20
  const within = roadEdgeSamples([ROAD], 0, 0, 10, () => 0);  // only the ones within 10 m of the car
  assert.equal(near.length, 22);
  assert.ok(within.length > 0 && within.length < near.length);
  for (const s of within) assert.ok(Math.hypot(s.x - 0, s.z - 0) <= 10 + 1e-9);
});

test('roadEdgeSamples_bothEdges_present', () => {
  const samples = roadEdgeSamples([ROAD], 10, 0, 45, () => 0);
  const plus = samples.filter((s) => Math.abs(s.z - 2) < 1e-9);
  const minus = samples.filter((s) => Math.abs(s.z + 2) < 1e-9);
  assert.ok(plus.length > 0, 'samples on the +w/2 edge');
  assert.ok(minus.length > 0, 'samples on the -w/2 edge');
  assert.equal(plus.length, minus.length);
});

test('roadEdgeSamples_twoMetreSpacing_elevenPerEdge', () => {
  // the 20 m road: a sample every 2 m along each edge, the endpoints included -- 11 per edge, 22 in all
  assert.equal(roadEdgeSamples([ROAD], 10, 0, 45, () => 0).length, 22);
});

test('roadEdgeSamples_cap_keepsTheNearest', () => {
  // car off the centre line, so no two samples share a distance: the 3 nearest are (10,2), (8,2), (12,2)
  const samples = roadEdgeSamples([ROAD], 10, 3, 45, () => 0, 2, 3);
  assert.equal(samples.length, 3);
  assert.deepEqual(samples.map((s) => [s.x, s.z]), [[10, 2], [8, 2], [12, 2]]);
});

test('stiltTransforms_post_spansLowToHighPlusRise', () => {
  const { matrices } = stiltTransforms([{ x: 1, z: 5, top: 2, ground: 1.6, gap: 0.4 }], 0.3);
  assert.equal(matrices.length, 16);
  assert.deepEqual([...matrices], [0.12, 0, 0, 0, 0, 2.3 - 1.6, 0, 0, 0, 0, 0.12, 0, 1, 1.6, 5, 1].map(Math.fround));
  // the ground over the road: the post still spans from the lower to 0.3 m over the higher
  const over = stiltTransforms([{ x: 0, z: 0, top: 1.6, ground: 2, gap: -0.4 }], 0.3).matrices;
  assert.deepEqual([...over], [0.12, 0, 0, 0, 0, 2.3 - 1.6, 0, 0, 0, 0, 0.12, 0, 0, 1.6, 0, 1].map(Math.fround));
});

test('stiltTransforms_colorMatchesGap', () => {
  const { colors } = stiltTransforms([
    { x: 0, z: 0, top: 0, ground: 0, gap: 0.05 },
    { x: 0, z: 0, top: 0, ground: 0, gap: 0.2 },
    { x: 0, z: 0, top: 0, ground: 0, gap: 0.5 },
    { x: 0, z: 0, top: 0, ground: 0, gap: -0.2 }
  ]);
  assert.deepEqual([...colors], [
    ...gapColor(0.05), ...gapColor(0.2), ...gapColor(0.5), ...gapColor(-0.2)
  ].map(Math.fround));
});
