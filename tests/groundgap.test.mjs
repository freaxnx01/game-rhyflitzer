// Debug ground grid: where the drawn ground sits under the road edges (groundgap.js, pure).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gapColor, edgeGaps, gapStats, gridSegments, stiltSegments, gapLine } from '../groundgap.js';

// a 10 m wide road along x (|z| <= 5) at height 2, flat ground at 1.6: every edge floats 0.4 m
const ROAD = { surf: (x, z) => (Math.abs(z) <= 5 ? 2 : NaN), top: () => 2, ground: () => 1.6 };

test('gapColor_byGap_greenYellowRedAndBlueWhenTheGroundIsOverTheRoad', () => {
  assert.deepEqual(gapColor(0.05), [0.2, 0.9, 0.2]);
  assert.deepEqual(gapColor(-0.05), [0.2, 0.9, 0.2]);
  assert.deepEqual(gapColor(0.2), [1, 0.85, 0.1]);
  assert.deepEqual(gapColor(0.5), [1, 0.15, 0.1]);
  assert.deepEqual(gapColor(-0.2), [0.2, 0.5, 1]);
});

test('edgeGaps_straightRoad_findsBothEdgesWithTheirGap', () => {
  const e = edgeGaps(0, 0, 10, 1, ROAD);
  assert.ok(e.length > 0);
  assert.ok(e.every(p => Math.abs(Math.abs(p.z) - 5) < 1e-9), 'only the two edge rows');
  assert.ok(e.every(p => Math.abs(p.gap - 0.4) < 1e-9));
  assert.equal(e.filter(p => p.z > 0).length, e.filter(p => p.z < 0).length);
});

test('edgeGaps_ribbonMeetsABridgeDeck_MeasuresAgainstTheDeckNotTheGroundUnderIt', () => {
  // the ribbon ends at x = 5 where a deck at 1.98 carries on; the ground under the deck is 1.0
  const h = { surf: (x, z) => (x <= 5 && Math.abs(z) <= 2 ? 2 : NaN), top: () => 2, ground: () => 1,
    beside: (x, z, top) => (x > 5 && Math.abs(z) <= 2 ? 1.98 : 1) };
  const end = edgeGaps(0, 0, 8, 1, h).filter(p => p.x === 5 && Math.abs(p.z) < 2);
  assert.ok(end.length > 0);
  assert.ok(end.every(p => Math.abs(p.gap - 0.02) < 1e-9));
});

test('edgeGaps_noRoad_isEmpty', () => {
  assert.deepEqual(edgeGaps(0, 0, 10, 1, { ...ROAD, surf: () => NaN }), []);
});

test('gapStats_meanMaxAndTheEdgeNearestTheCar', () => {
  const s = gapStats([{ x: 0, z: 5, gap: 0.1 }, { x: 0, z: -5, gap: 0.5 }, { x: 9, z: 5, gap: 0.3 }], 0, -3);
  assert.equal(s.n, 3);
  assert.ok(Math.abs(s.mean - 0.3) < 1e-9);
  assert.equal(s.max, 0.5);
  assert.equal(s.near, 0.5);
  assert.deepEqual(gapStats([], 0, 0), { n: 0, mean: null, max: null, near: null });
});

test('gridSegments_layOnTheGroundLiftedAndSnappedToTheLattice', () => {
  const seg = gridSegments(3.3, 0.7, 4, 2, (x, z) => x + z, 0.05);
  assert.equal(seg.length % 6, 0);
  for (let i = 0; i < seg.length; i += 3) {
    assert.ok(Math.abs(seg[i + 1] - (seg[i] + seg[i + 2] + 0.05)) < 1e-5, 'y = ground + lift');
    assert.ok(Math.abs(seg[i] / 2 - Math.round(seg[i] / 2)) < 1e-6 || Math.abs(seg[i + 2] / 2 - Math.round(seg[i + 2] / 2)) < 1e-6, 'on a lattice line');
  }
  // 5 lines each way (x = 0..8 or -0..), 4 segments per line
  assert.equal(seg.length / 6, 2 * 5 * 4);
});

test('stiltSegments_fromGroundToAboveTheRoadEdgeColouredByGap', () => {
  const { pos, col } = stiltSegments([{ x: 1, z: 5, top: 2, ground: 1.6, gap: 0.4 }], 0.3);
  assert.deepEqual([...pos], [1, 1.6, 5, 1, 2.3, 5].map(Math.fround));
  assert.deepEqual([...col], [1, 0.15, 0.1, 1, 0.15, 0.1].map(Math.fround));
});

test('gapLine_readsTheStatsAndNamesNoneWithoutEdges', () => {
  assert.equal(gapLine({ n: 120, mean: 0.214, max: 0.47, near: 0.12 }), 'gap near 0.12 m · mean 0.21 · max 0.47 · n 120');
  assert.equal(gapLine({ n: 0, mean: null, max: null, near: null }), 'gap — no road edge near');
});
