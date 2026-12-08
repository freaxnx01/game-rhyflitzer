// #1551: tile grid maths and the load plan.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TILE, FIXTURE_GRID, tileId, parseTileId, tileCell, tileOf, tilesAt, tileBox, boxDistance,
  viewDistances, focusAhead, planLoads,
} from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';

const FOCUS = { x: 16, z: -126 };

test('tileId_roundTrip', () => {
  assert.equal(tileId(8, 5), '8_5');
  assert.deepEqual(parseTileId('12_4'), { i: 12, j: 4 });
});

test('tileOf_frameCorners', () => {
  assert.deepEqual(tileOf(-4376, -2628), { i: 0, j: 0 });
  assert.deepEqual(tileOf(4123.9, 3871.9), { i: 16, j: 12 });
  assert.equal(tileOf(4200, 0), null);
});

test('tilesAt_edgeAndCorner', () => {
  const ids = (x, z) => tilesAt(x, z).map(t => tileId(t.i, t.j)).sort();
  assert.deepEqual(ids(-376, 0), ['7_5', '8_5']);
  assert.deepEqual(ids(-376, -128), ['7_4', '7_5', '8_4', '8_5']);
  assert.deepEqual(ids(16, -126), ['8_5']);
});

test('tileCell_8_5_is93', () => assert.equal(tileCell(8, 5), 93));

test('boxDistance_insideZero_outsideEuclid', () => {
  assert.equal(boxDistance(tileBox(8, 5, TILE), 16, -126), 0);
  assert.ok(Math.abs(boxDistance(tileBox(12, 4, TILE), 16, -126) - 1608) < 0.01);
});

test('fixtureGrid_coversSlice', () => {
  for (const [x, z] of [[-1125, -1125], [1125, 1125], [0, 0]]) assert.ok(tilesAt(x, z, FIXTURE_GRID).length >= 1);
  assert.equal(tileOf(-1125, -1125, FIXTURE_GRID) !== null, true);
});

test('planLoads_limmatquai_counts', () => {
  const n = (load) => planLoads({ focus: FOCUS, loaded: new Set(), pending: new Set(), load, unload: load + 300, grid: TILE }).add;
  assert.equal(n(1500).length, 41);
  assert.equal(n(1000).length, 19);
  assert.equal(n(750).length, 14);
  assert.equal(n(1500)[0], '8_5');
});

test('planLoads_oscillatingFocus_noThrash', () => {
  const loaded = new Set(planLoads({ focus: FOCUS, loaded: new Set(), pending: new Set(), load: 1500, unload: 1800, grid: TILE }).add);
  loaded.add('12_4');
  for (let k = 0; k < 20; k++) {
    const focus = { x: 16 + (k % 2 ? 150 : -150), z: -126 };
    const { remove } = planLoads({ focus, loaded, pending: new Set(), load: 1500, unload: 1800, grid: TILE });
    assert.ok(!remove.includes('12_4'));
  }
  const far = planLoads({ focus: { x: -244, z: -126 }, loaded, pending: new Set(), load: 1500, unload: 1800, grid: TILE });
  assert.ok(far.remove.includes('12_4'));
});

test('planLoads_focusInsideTile_alwaysLoaded', () => {
  const { add } = planLoads({ focus: FOCUS, loaded: new Set(), pending: new Set(), load: 0, unload: 300, grid: TILE });
  assert.deepEqual(add, ['8_5']);
  const corner = planLoads({ focus: { x: -376, z: -128 }, loaded: new Set(), pending: new Set(), load: 0, unload: 300, grid: TILE });
  assert.deepEqual([...corner.add].sort(), ['7_4', '7_5', '8_4', '8_5']);
});

test('planLoads_pendingNotReadded', () => {
  const { add } = planLoads({ focus: FOCUS, loaded: new Set(), pending: new Set(['8_5']), load: 1500, unload: 1800, grid: TILE });
  assert.ok(!add.includes('8_5'));
  assert.equal(add.length, 40);
});

test('focusAhead_2s', () => {
  assert.deepEqual(focusAhead({ x: 0, z: 0 }, { x: 10, z: -5 }), { x: 20, z: -10 });
});

test('viewDistances', () => {
  assert.deepEqual(viewDistances('', false), { load: 1500, unload: 1800, buildingsLoad: 1500, buildingsUnload: 1800 });
  assert.deepEqual(viewDistances('', true), { load: 1000, unload: 1300, buildingsLoad: 1000, buildingsUnload: 1300 });
  assert.deepEqual(viewDistances('', false, true), { load: 1500, unload: 1800, buildingsLoad: 1000, buildingsUnload: 1300 });
  assert.deepEqual(viewDistances('?rt=700', false), { load: 700, unload: 1000, buildingsLoad: 700, buildingsUnload: 1000 });
  assert.deepEqual(viewDistances('?rb=900', false), { load: 1500, unload: 1800, buildingsLoad: 900, buildingsUnload: 1200 });
  assert.deepEqual(viewDistances('?r=700', false), viewDistances('', false));
});
