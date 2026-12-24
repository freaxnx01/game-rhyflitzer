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

test('tile_valuesPinned', () => {
  assert.deepEqual({ ...TILE }, { x0: -7376, z0: -3628, size: 500, cols: 23, rows: 15 });
});

test('tileOf_frameCorners', () => {
  assert.deepEqual(tileOf(-7376, -3628), { i: 0, j: 0 });
  assert.deepEqual(tileOf(4123.9, 3871.9), { i: 22, j: 14 });
  assert.equal(tileOf(4200, 0), null);
  assert.equal(tileOf(-7377, 0), null);
  assert.equal(tileOf(0, -3629), null);
});

// #1775: the west edge of Altstetten (E 2676224.8 -> x ~ -7150) and the Werdhoelzli strip (N 1250196 -> z ~ -2821) are in
test('tileOf_altstettenWestAndWerdhoelzliAreInside', () => {
  assert.deepEqual(tileOf(-7150, 0), { i: 0, j: 7 });
  assert.notEqual(tileOf(-4608, -2821), null);
});

// #1775: Gruenauring 29 (x -4182, z -2637) lay just north of the old frame edge and is inside now
test('tileOf_gruenauring29IsInside', () => {
  assert.deepEqual(tileOf(-4182, -2637), { i: 6, j: 1 });
});

test('tilesAt_edgeAndCorner', () => {
  const ids = (x, z) => tilesAt(x, z).map(t => tileId(t.i, t.j)).sort();
  assert.deepEqual(ids(-376, 0), ['13_7', '14_7']);
  assert.deepEqual(ids(-376, -128), ['13_6', '13_7', '14_6', '14_7']);
  assert.deepEqual(ids(16, -126), ['14_7']);
});

test('tileCell_14_7_is175', () => assert.equal(tileCell(14, 7), 175));
test('tileCell_lastCell_is344', () => assert.equal(tileCell(22, 14), 344));

test('boxDistance_insideZero_outsideEuclid', () => {
  assert.equal(boxDistance(tileBox(14, 7, TILE), 16, -126), 0);
  assert.ok(Math.abs(boxDistance(tileBox(18, 6, TILE), 16, -126) - 1608) < 0.01);
});

test('fixtureGrid_valuesPinned', () => {
  assert.deepEqual({ ...FIXTURE_GRID }, { x0: -1160, z0: -1160, size: 580, cols: 4, rows: 4 });
});

test('fixtureGrid_tileOfAndTilesAt', () => {
  assert.deepEqual(tileOf(-1160, -1160, FIXTURE_GRID), { i: 0, j: 0 });
  assert.equal(tileOf(1160, 0, FIXTURE_GRID), null);
  assert.deepEqual(tileOf(1126, 1124, FIXTURE_GRID), { i: 3, j: 3 });
  const ids = (x, z) => tilesAt(x, z, FIXTURE_GRID).map(t => tileId(t.i, t.j)).sort();
  assert.deepEqual(ids(-580, -300), ['0_1', '1_1']);
  assert.deepEqual(ids(-580, 0), ['0_1', '0_2', '1_1', '1_2']);
  assert.equal(tileCell(1, 2, FIXTURE_GRID), 9);
});

test('planLoads_limmatquaiStartPose_globalCounts', () => {
  const focus = { x: 16, z: -125.5 };
  const n = (load) => planLoads({ focus, loaded: new Set(), pending: new Set(), load, unload: load + 300 }).add.length;
  const counts = [[500, 7], [750, 14], [1000, 19], [1300, 32], [1500, 41], [1800, 56]];
  for (const [load, count] of counts) assert.equal(n(load), count, `load ${load}`);
});

test('planLoads_limmatquai_counts', () => {
  const n = (load) => planLoads({ focus: FOCUS, loaded: new Set(), pending: new Set(), load, unload: load + 300, grid: TILE }).add;
  assert.equal(n(1500).length, 41);
  assert.equal(n(1000).length, 19);
  assert.equal(n(750).length, 14);
  assert.equal(n(1500)[0], '14_7');
});

test('planLoads_oscillatingFocus_noThrash', () => {
  const loaded = new Set(planLoads({ focus: FOCUS, loaded: new Set(), pending: new Set(), load: 1500, unload: 1800, grid: TILE }).add);
  loaded.add('18_6');
  for (let k = 0; k < 20; k++) {
    const focus = { x: 16 + (k % 2 ? 150 : -150), z: -126 };
    const { remove } = planLoads({ focus, loaded, pending: new Set(), load: 1500, unload: 1800, grid: TILE });
    assert.ok(!remove.includes('18_6'));
  }
  const far = planLoads({ focus: { x: -244, z: -126 }, loaded, pending: new Set(), load: 1500, unload: 1800, grid: TILE });
  assert.ok(far.remove.includes('18_6'));
});

test('planLoads_focusInsideTile_alwaysLoaded', () => {
  const { add } = planLoads({ focus: FOCUS, loaded: new Set(), pending: new Set(), load: 0, unload: 300, grid: TILE });
  assert.deepEqual(add, ['14_7']);
  const corner = planLoads({ focus: { x: -376, z: -128 }, loaded: new Set(), pending: new Set(), load: 0, unload: 300, grid: TILE });
  assert.deepEqual([...corner.add].sort(), ['13_6', '13_7', '14_6', '14_7']);
});

test('planLoads_pendingNotReadded', () => {
  const { add } = planLoads({ focus: FOCUS, loaded: new Set(), pending: new Set(['14_7']), load: 1500, unload: 1800, grid: TILE });
  assert.ok(!add.includes('14_7'));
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
