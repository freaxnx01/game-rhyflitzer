// #1338: the pure SWISSIMAGE yard helpers (ortho.js) -- LV95 tile maths, fade weights, stream plan, tile mesh grid.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ORTHO, orthoKey, tileUrl, orthoOrigin, tileOf, tileBounds, yardTiles, wantedTiles, streamPlan,
  yardWeight, nearestBuildingDist, tileGrid } from '../ortho.js';
import { depthOffsetFor } from '../world.js';

const O = { E: 2638500, N: 1266500 };   // a generated-world origin: tileOf(0, 0) is the probed (3414, 1304)

test('ORTHO_constants_areTheProbedOnes', () => {
  assert.equal(ORTHO.zoom, 27);
  assert.equal(ORTHO.tile, 64);
  assert.deepEqual([ORTHO.left, ORTHO.top], [2420000, 1350000]);
  assert.deepEqual([ORTHO.near, ORTHO.far], [12, 25]);
  assert.equal(ORTHO.loadR, 300);
  assert.equal(ORTHO.dropR, 450);
  assert.equal(ORTHO.maxLive, 160);
  assert.equal(ORTHO.maxInflight, 6);
  assert.equal(ORTHO.cells, 16);
  assert.ok(Object.isFrozen(ORTHO));
});

test('tileUrl_colRow_lv95Zoom27', () => {
  assert.equal(tileUrl(3414, 1304),
    'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/2056/27/3414/1304.jpeg');
});

test('orthoKey_colRow_string', () => {
  assert.equal(orthoKey(3414, 1304), '3414,1304');
});

test('tileOf_origin_matchesProbedTile', () => {
  assert.deepEqual(tileOf(O, 0, 0), { col: 3414, row: 1304 });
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
  assert.equal(orthoOrigin({ origin: { E: 1, N: Infinity } }), null);
  assert.deepEqual(orthoOrigin({ origin: { E: 1, N: 2, lat: 0 } }), { E: 1, N: 2 });
});

test('yardWeight_nearFar_smoothstep', () => {
  assert.equal(yardWeight(0), 1);
  assert.equal(yardWeight(12), 1);
  assert.equal(yardWeight(25), 0);
  assert.equal(yardWeight(40), 0);
  assert.ok(Math.abs(yardWeight(18.5) - 0.5) < 1e-9);
});

test('nearestBuildingDist_insideZero_outsideEdge', () => {
  const sq = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.equal(nearestBuildingDist(5, 5, [sq]), 0);
  assert.equal(nearestBuildingDist(13, 5, [sq]), 3);
  assert.equal(nearestBuildingDist(0, 0, []), Infinity);
});

test('yardTiles_oneHouse_paddedByFar', () => {
  const b = tileBounds(O, 3414, 1304), cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;   // the tile centre (28, -12)
  const house = (x) => [[x - 5, cz - 5], [x + 5, cz - 5], [x + 5, cz + 5], [x - 5, cz + 5]];   // a 10 m house
  const centre = yardTiles(O, [{ ring: house(cx) }]);
  assert.equal(centre.size, 1);
  assert.ok(centre.has('3414,1304'));
  const moved = yardTiles(O, [{ ring: house(b.x1 - 5) }]);   // 5 m from the tile's east edge: reaches into the next tile
  assert.equal(moved.size, 2);
  assert.ok(moved.has('3414,1304') && moved.has('3415,1304'));
  assert.deepEqual(moved.get('3414,1304').rings, [house(55)]);
});

test('yardTiles_buildingWithoutRing_skipped', () => {
  assert.equal(yardTiles(O, [{ rect: [0, 0, 1, 1] }]).size, 0);
});

test('wantedTiles_radius_nearestFirst', () => {
  const yard = new Map([['3414,1304', { col: 3414, row: 1304, rings: [] }],
    ['3415,1304', { col: 3415, row: 1304, rings: [] }],
    ['3420,1304', { col: 3420, row: 1304, rings: [] }]]);   // 384 m east of the camera's own tile
  const b = tileBounds(O, 3414, 1304), got = wantedTiles(yard, O, (b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2);
  assert.equal(got[0], '3414,1304');                        // the camera's own tile first
  assert.ok(got.includes('3415,1304'));
  assert.ok(!got.includes('3420,1304'));                   // 384 m away: absent at radius 300
});

const yard20 = new Map();   // 20 yard tiles around the camera, all within the 300 m load radius
for (let c = 3413; c <= 3417; c++) for (let r = 1302; r <= 1305; r++) yard20.set(`${c},${r}`, { col: c, row: r, rings: [] });
const CAM = ((b) => [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2])(tileBounds(O, 3414, 1304));

test('streamPlan_inflightCap_sixAtOnce', () => {
  let plan = streamPlan(new Map(), yard20, O, CAM[0], CAM[1]);
  assert.equal(plan.load.length, 6);
  const four = new Map([['3413,1302', 'loading'], ['3413,1303', 'loading'], ['3414,1302', 'loading'], ['3414,1303', 'loading']]);
  plan = streamPlan(four, yard20, O, CAM[0], CAM[1]);
  assert.equal(plan.load.length, 2);
});

test('streamPlan_failedNotRetried', () => {
  const plan = streamPlan(new Map([['3414,1304', 'failed']]), yard20, O, CAM[0], CAM[1]);
  assert.ok(!plan.load.includes('3414,1304'));
});

test('streamPlan_farReadyTile_dropped', () => {
  const plan = streamPlan(new Map([['3422,1304', 'ready'], ['3422,1305', 'loading']]), yard20, O, CAM[0], CAM[1]);
  assert.ok(plan.drop.includes('3422,1304'));    // ready and 512 m away: dropped
  assert.ok(!plan.drop.includes('3422,1305'));    // a loading one is left to finish
});

test('streamPlan_liveCap_respected', () => {
  const states = new Map();
  for (let c = 3600; c <= 3613 && states.size < 159; c++) for (let r = 1400; r <= 1412 && states.size < 159; r++)
    states.set(`${c},${r}`, 'ready');              // 159 live tiles (far away, so the same plan drops them too)
  const plan = streamPlan(states, yard20, O, CAM[0], CAM[1]);
  assert.equal(plan.load.length, 1);               // one slot of the 160 left
});

test('tileGrid_counts_uv_winding', () => {
  const g = tileGrid(O, 3414, 1304, [], 16);
  assert.equal(g.pts.length, 289);
  assert.equal(g.tris.length, 512);
  assert.deepEqual(g.uv.slice(0, 2), [0, 1]);      // the north-west corner: u 0, v 1 (row 0 is north)
  assert.ok(g.w.every((v) => v === 0));            // no rings: no yard weight anywhere
  const b = tileBounds(O, 3414, 1304);
  assert.deepEqual(g.pts[0], [b.x0, b.z0]);
  assert.deepEqual(g.pts[288], [b.x1, b.z1]);
});

test('tileGrid_weightsFollowTheRings', () => {
  const b = tileBounds(O, 3414, 1304), cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
  const g = tileGrid(O, 3414, 1304, [[[cx - 2, cz - 2], [cx + 2, cz - 2], [cx + 2, cz + 2], [cx - 2, cz + 2]]], 16);
  assert.equal(g.w[144], 1);                       // the centre vertex (row 8, col 8) is inside the ring
  assert.equal(g.w[0], 0);                         // the corner is 40 m off: past far
});

test('depthOffsetFor_ortho_betweenTerrainAndFields', () => {
  assert.equal(depthOffsetFor('ortho'), -0.5);
  assert.ok(depthOffsetFor('ortho') > depthOffsetFor('field'));
  assert.ok(depthOffsetFor('road') < depthOffsetFor('ortho'));
});
