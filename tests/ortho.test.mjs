// #1338: the pure orthophoto tile logic (ortho.js) -- LV95 tile matrix, the yard around the houses, the stream plan, the drape grid.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ORTHO, orthoKey, tileUrl, orthoOrigin, tileOf, tileBounds, yardTiles, wantedTiles, streamPlan, yardWeight, nearestBuildingDist, tileGrid } from '../ortho.js';
import { depthOffsetFor } from '../world.js';

const O = { E: 2638500, N: 1266500 };
// tileBounds(O, 3414, 1304) is x -4..60, z -44..20 -- the camera's own tile at game (0, 0); its centre is (28, -12).
const HOME = { col: 3414, row: 1304 };
const house = (x0, z0, w = 10) => ({ ring: [[x0, z0], [x0 + w, z0], [x0 + w, z0 + w], [x0, z0 + w]] });

function fakeYard(col0, row0, cols, rows) {
  const yard = new Map();
  for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) yard.set(orthoKey(col0 + c, row0 + r), { col: col0 + c, row: row0 + r, rings: [] });
  return yard;
}

const centreDist = (key, yard) => { const t = yard.get(key), b = tileBounds(O, t.col, t.row); return Math.hypot((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2); };

test('tileUrl_colRow_lv95Zoom27', () => {
  assert.equal(tileUrl(3414, 1304), 'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/2056/27/3414/1304.jpeg');
});

test('tileOf_origin_matchesProbedTile', () => {
  assert.deepEqual(tileOf(O, 0, 0), HOME);
});

test('tileBounds_roundTrip_containsPoint', () => {
  const t = tileOf(O, 37, -90), b = tileBounds(O, t.col, t.row);
  assert.ok(b.x0 <= 37 && 37 < b.x1 && b.z0 <= -90 && -90 < b.z1);
  assert.equal(b.x1 - b.x0, 64);
  assert.equal(b.z1 - b.z0, 64);
});

test('orthoOrigin_missingOrNonFinite_null', () => {
  assert.equal(orthoOrigin({}), null);
  assert.equal(orthoOrigin({ origin: { E: 'x', N: 1 } }), null);
  assert.equal(orthoOrigin({ origin: { E: 1 } }), null);
  assert.equal(orthoOrigin({ origin: { E: NaN, N: 2 } }), null);
  assert.deepEqual(orthoOrigin({ origin: { E: 1, N: 2, lat: 0 } }), { E: 1, N: 2 });
});

test('yardWeight_nearFar_smoothstep', () => {
  assert.equal(yardWeight(0), 1);
  assert.equal(yardWeight(ORTHO.near), 1);
  assert.equal(yardWeight(ORTHO.far), 0);
  assert.equal(yardWeight(40), 0);
  assert.equal(yardWeight(Infinity), 0);
  assert.ok(Math.abs(yardWeight(18.5) - 0.5) < 1e-9);
});

test('nearestBuildingDist_insideZero_outsideEdge', () => {
  const sq = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.equal(nearestBuildingDist(5, 5, [sq]), 0);
  assert.equal(nearestBuildingDist(13, 5, [sq]), 3);
  assert.equal(nearestBuildingDist(0, 0, []), Infinity);
});

test('yardTiles_oneHouse_paddedByFar', () => {
  const home = yardTiles(O, [house(23, -17)]);                     // centred in the tile: the padded box stays inside it
  assert.deepEqual([...home.keys()], [orthoKey(HOME.col, HOME.row)]);
  assert.deepEqual(home.get(orthoKey(HOME.col, HOME.row)).rings, [house(23, -17).ring]);
  const edge = yardTiles(O, [house(45, -17)]);                     // 5 m from the tile's east edge: the neighbour comes along
  assert.deepEqual([...edge.keys()].sort(), [orthoKey(HOME.col, HOME.row), orthoKey(HOME.col + 1, HOME.row)].sort());
});

test('yardTiles_buildingWithoutRing_skipped', () => {
  assert.equal(yardTiles(O, [{ rect: [0, 0, 1, 1] }]).size, 0);
});

test('wantedTiles_radius_nearestFirst', () => {
  const yard = fakeYard(HOME.col - 6, HOME.row - 6, 13, 13);
  const wanted = wantedTiles(yard, O, 0, 0);
  assert.equal(wanted[0], orthoKey(HOME.col, HOME.row));
  for (let i = 1; i < wanted.length; i++) assert.ok(centreDist(wanted[i], yard) >= centreDist(wanted[i - 1], yard));
  assert.ok(!wanted.includes(orthoKey(HOME.col + 6, HOME.row)));   // its centre is 412 m out, past the 300 m load radius
  assert.ok(wanted.every((k) => centreDist(k, yard) <= ORTHO.loadR));
});

test('streamPlan_inflightCap_sixAtOnce', () => {
  const yard = fakeYard(HOME.col - 6, HOME.row - 6, 13, 13);
  const wanted = wantedTiles(yard, O, 0, 0);
  assert.ok(wanted.length > ORTHO.maxInflight);
  assert.equal(streamPlan(new Map(), yard, O, 0, 0).load.length, ORTHO.maxInflight);
  const states = new Map(wanted.slice(0, 4).map((k) => [k, 'loading']));
  assert.equal(streamPlan(states, yard, O, 0, 0).load.length, ORTHO.maxInflight - 4);
});

test('streamPlan_failedNotRetried', () => {
  const yard = fakeYard(HOME.col, HOME.row, 1, 1);
  const key = orthoKey(HOME.col, HOME.row);
  assert.deepEqual(streamPlan(new Map(), yard, O, 0, 0).load, [key]);
  assert.deepEqual(streamPlan(new Map([[key, 'failed']]), yard, O, 0, 0).load, []);
});

test('streamPlan_farReadyTile_dropped', () => {
  const yard = fakeYard(HOME.col, HOME.row, 1, 1);
  const away = orthoKey(HOME.col + 8, HOME.row);                   // centre 540 m out, past the 450 m drop radius
  assert.deepEqual(streamPlan(new Map([[away, 'ready']]), yard, O, 0, 0).drop, [away]);
  assert.deepEqual(streamPlan(new Map([[away, 'loading']]), yard, O, 0, 0).drop, []);
  assert.deepEqual(streamPlan(new Map([[orthoKey(HOME.col, HOME.row), 'ready']]), yard, O, 0, 0).drop, []);
});

test('streamPlan_liveCap_respected', () => {
  const yard = fakeYard(HOME.col - 12, HOME.row - 12, 25, 25);
  const wanted = new Set(wantedTiles(yard, O, 0, 0));
  const far = [...yard.keys()].filter((k) => !wanted.has(k)).slice(0, ORTHO.maxLive - 1);
  assert.equal(far.length, ORTHO.maxLive - 1);
  assert.equal(streamPlan(new Map(far.map((k) => [k, 'ready'])), yard, O, 0, 0).load.length, 1);
});

test('tileGrid_counts_uv_winding', () => {
  const g = tileGrid(O, HOME.col, HOME.row, [], 16);
  assert.equal(g.pts.length, 289);
  assert.equal(g.tris.length, 512);
  assert.equal(g.uv.length, 578);
  assert.deepEqual(g.uv.slice(0, 2), [0, 1]);
  assert.deepEqual(g.pts[0], [-4, -44]);                           // the north-west corner of tile (3414, 1304)
  assert.deepEqual(g.pts[288], [60, 20]);
  assert.ok(g.w.every((v) => v === 0));                            // no building near: nothing to draw
  for (const [a, b, c] of g.tris) {                                // every triangle faces up (+y), as the fields do
    const A = g.pts[a], B = g.pts[b], C = g.pts[c];
    assert.ok((B[1] - A[1]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[1] - A[1]) > 0);
  }
});

test('tileGrid_houseInside_weightsFadeOut', () => {
  const g = tileGrid(O, HOME.col, HOME.row, [house(23, -17).ring], 16);
  assert.equal(Math.max(...g.w), 1);
  assert.equal(Math.min(...g.w), 0);
});

test('depthOffsetFor_ortho_betweenTerrainAndFields', () => {
  assert.equal(depthOffsetFor('ortho'), -0.5);
  assert.ok(depthOffsetFor('ortho') > depthOffsetFor('field'));
  assert.ok(depthOffsetFor('ortho') > depthOffsetFor('road'));
});
