// #2853: the free-standing roofs of the Zürich frame (OSM building=roof) -- which of the raw roofs are drawn, how high, on
// which posts, and in which tile. Pure: no three.js, no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  KIND, LOOK, MAX_AREA, DEFAULT_HEIGHT, MIN_AREA, ROAD_CLEAR, CAR_CLEAR, TRAM_CLEAR, RAIL_CLEAR, ringArea, ringCentroid, samplesIn, boundingRect, insetRing,
  roofHeight, postSpots, placeRoofs, roofsByTile, compactRoof, lampsClearOfRoofs, underRoofs
} from '../poc/webgpu-zuerich/js/zuerich-open-roofs.js';

const rect = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
const emptyWorld = (over = {}) => ({
  buildingsNear: () => [], roadsNear: () => [], bridgesNear: () => [], cuttingsNear: () => [], tramNear: () => [], railNear: () => [], looks: {}, ...over
});
const raw = (id, ring, more = {}) => ({ id, k: KIND.plain, ring, ...more });

test('ringArea_ringCentroid_ofARectangle', () => {
  assert.equal(ringArea(rect(0, 0, 10, 4)), 40);
  assert.equal(ringArea(rect(0, 0, 10, 4).reverse()), 40);
  assert.deepEqual(ringCentroid(rect(0, 0, 10, 4)), [5, 2]);
});

test('samplesIn_liesInsideTheRingAndOutsideItsHoles', () => {
  const samples = samplesIn(rect(0, 0, 10, 10), [rect(4, 4, 6, 6)]);
  assert.ok(samples.length >= 60 && samples.length <= 200, `${samples.length} samples`);
  for (const [x, z] of samples) {
    assert.ok(x > 0 && x < 10 && z > 0 && z < 10);
    assert.ok(!(x > 4 && x < 6 && z > 4 && z < 6));
  }
});

test('samplesIn_aSliverStillGetsItsCentre', () => {
  assert.deepEqual(samplesIn([[0, 0], [0.2, 0], [0.1, 0.1]], []).length, 1);
});

test('boundingRect_findsTheLongAxisOfATurnedRectangle', () => {
  const turned = [[0, 0], [8, 6], [6.8, 7.6], [-1.2, 1.6]];   // 10 x 2, along (0.8, 0.6)
  const box = boundingRect(turned);
  assert.ok(Math.abs(box.length - 10) < 1e-6 && Math.abs(box.width - 2) < 1e-6);
  assert.ok(Math.abs(Math.abs(box.ux) - 0.8) < 1e-6 && Math.abs(Math.abs(box.uz) - 0.6) < 1e-6);
  assert.ok(Math.abs(box.cx - 3.4) < 1e-6 && Math.abs(box.cz - 3.8) < 1e-6);
});

test('insetRing_movesEveryEdgeOfAConvexRingInwards', () => {
  const inner = insetRing(rect(0, 0, 10, 10), 2);
  assert.deepEqual(inner.map(([x, z]) => [Math.round(x), Math.round(z)]), rect(2, 2, 8, 8));
  assert.deepEqual(insetRing(rect(0, 0, 10, 10).reverse(), 2).map(([x, z]) => [Math.round(x), Math.round(z)]), rect(2, 2, 8, 8).reverse());
});

test('roofHeight_takesTheMeasuredHeight_elseTheKindsDefault', () => {
  assert.equal(roofHeight({ k: KIND.stop, h: 4.4 }, {}), 4.4);
  assert.equal(roofHeight({ k: KIND.stop }, {}), DEFAULT_HEIGHT[KIND.stop]);
  assert.equal(roofHeight({ k: KIND.fuel }, {}), 5);
  assert.ok(DEFAULT_HEIGHT[KIND.stop] >= 3 && DEFAULT_HEIGHT[KIND.stop] <= 4);
});

test('roofHeight_anImplausibleMeasurement_fallsBackToTheDefault', () => {
  assert.equal(roofHeight({ k: KIND.bike, h: 14 }, {}), DEFAULT_HEIGHT[KIND.bike]);
  assert.equal(roofHeight({ k: KIND.plain, h: 1.2 }, {}), DEFAULT_HEIGHT[KIND.plain]);
});

test('roofHeight_aDefaultHeightOverARoad_clearsIt_aMeasuredOneStands', () => {
  assert.equal(roofHeight({ k: KIND.stop }, { overRoad: true }), ROAD_CLEAR);
  assert.equal(roofHeight({ k: KIND.bike }, { overDrive: true }), CAR_CLEAR);
  assert.equal(roofHeight({ k: KIND.stop, h: 3 }, { overRoad: true }), 3);
  assert.equal(roofHeight({ k: KIND.fuel }, { overRoad: true }), 5);
});

test('roofHeight_overATramWay_alwaysClearsThePantograph', () => {
  assert.equal(roofHeight({ k: KIND.stop, h: 3 }, { overTram: true }), TRAM_CLEAR);
  assert.equal(roofHeight({ k: KIND.platform, h: 8 }, { overTram: true }), 8);
});

test('postSpots_aNarrowShelter_standsOnOneRowAlongItsMiddle', () => {
  const posts = postSpots({ k: KIND.stop, ring: rect(0, 0, 8, 2) }, emptyWorld());
  assert.ok(posts.length >= 2 && posts.length <= 4);
  for (const [, z] of posts) assert.equal(z, 1);
  assert.ok(posts[0][0] < 1.5 && posts.at(-1)[0] > 6.5);
});

test('postSpots_aWideCanopy_standsOnTwoRows', () => {
  const posts = postSpots({ k: KIND.fuel, ring: rect(0, 0, 20, 10) }, emptyWorld());
  const rows = new Set(posts.map(([, z]) => z));
  assert.equal(rows.size, 2);
  assert.ok(posts.length >= 4 && posts.length <= 8);
  for (const [x, z] of posts) assert.ok(x > 0 && x < 20 && z > 0 && z < 10);
});

test('postSpots_aHallsRoof_alsoStandsOnRowsInside', () => {
  const posts = postSpots({ k: KIND.platform, ring: rect(0, 0, 60, 40) }, emptyWorld());
  const rows = [...new Set(posts.map(([, z]) => z))].sort((a, b) => a - b);
  assert.ok(rows.length >= 4, `${rows.length} rows`);
  for (let k = 1; k < rows.length; k++) assert.ok(rows[k] - rows[k - 1] <= 14);
});

test('postSpots_noPostInAHoleInABuildingOnARoadOrOnATramWay', () => {
  const ring = rect(0, 0, 20, 10);
  const all = postSpots({ k: KIND.fuel, ring }, emptyWorld());
  const inHole = postSpots({ k: KIND.fuel, ring, holes: [rect(-1, -1, 10.5, 11)] }, emptyWorld());
  assert.ok(inHole.length > 0 && inHole.length < all.length);
  for (const [x] of inHole) assert.ok(x > 10);
  const building = { ring: rect(-1, -1, 10.5, 11), h: 9 };
  assert.deepEqual(postSpots({ k: KIND.fuel, ring }, emptyWorld({ buildingsNear: () => [building] })), inHole);
  const road = { cls: 'residential', w: 6, layer: 0, pts: [[5, -20], [5, 30]] };
  for (const [x] of postSpots({ k: KIND.fuel, ring }, emptyWorld({ roadsNear: () => [road] }))) assert.ok(Math.abs(x - 5) > 3);
  const footway = { ...road, cls: 'footway' };
  assert.deepEqual(postSpots({ k: KIND.fuel, ring }, emptyWorld({ roadsNear: () => [footway] })), all);
  for (const [x] of postSpots({ k: KIND.fuel, ring }, emptyWorld({ tramNear: () => [[[15, -20], [15, 30]]] }))) assert.ok(Math.abs(x - 15) > 1.5);
});

test('postSpots_theHerterLook_ringsTheRoofWithFewColumnsWellInsideItsEdge', () => {
  const round = Array.from({ length: 24 }, (_, k) => [20 * Math.cos((k * Math.PI) / 12), 20 * Math.sin((k * Math.PI) / 12)]);
  const posts = postSpots({ k: KIND.stop, ring: round, look: LOOK.herter }, emptyWorld());
  assert.ok(posts.length >= 6 && posts.length <= 12, `${posts.length} columns`);
  for (const [x, z] of posts) assert.ok(Math.hypot(x, z) < 18 && Math.hypot(x, z) > 12);
});

test('placeRoofs_keepsAFreeStandingRoofWithHeightAndPosts', () => {
  const { roofs, dropped } = placeRoofs([raw('w1', rect(0, 0, 8, 2), { k: KIND.stop, h: 3.2, hsrc: 'dsm' })], emptyWorld());
  assert.equal(roofs.length, 1);
  assert.equal(roofs[0].h, 3.2);
  assert.equal(roofs[0].id, 'w1');
  assert.ok(roofs[0].posts.length >= 2);
  assert.deepEqual(dropped, {});
});

test('placeRoofs_dropsAStationHallsRoof_tooBigToBeOneSlab', () => {
  const side = Math.sqrt(MAX_AREA) + 1;
  assert.deepEqual(placeRoofs([raw('w1', rect(0, 0, side, side), { h: 6 })], emptyWorld()).dropped, { hall: 1 });
});

test('placeRoofs_dropsATinyRoof', () => {
  const side = Math.sqrt(MIN_AREA) - 0.2;
  assert.deepEqual(placeRoofs([raw('w1', rect(0, 0, side, side))], emptyWorld()).dropped, { small: 1 });
});

test('placeRoofs_dropsARoofABuildingCovers_keepsOneThatOnlyTouchesIt', () => {
  const hall = { ring: rect(-5, -5, 30, 30), h: 12 };
  const covered = placeRoofs([raw('w1', rect(0, 0, 10, 10))], emptyWorld({ buildingsNear: () => [hall] }));
  assert.deepEqual(covered.dropped, { onBuilding: 1 });
  const house = { ring: rect(-5, -5, 1, 30), h: 12 };
  const touching = placeRoofs([raw('w2', rect(0, 0, 10, 10))], emptyWorld({ buildingsNear: () => [house] }));
  assert.equal(touching.roofs.length, 1);
});

test('placeRoofs_theKioskInItsHoleDoesNotCountAsCover', () => {
  const kiosk = { ring: rect(8, 8, 22, 22), h: 4.5 };
  const { roofs } = placeRoofs([raw('r1', rect(0, 0, 30, 30), { holes: [rect(8, 8, 22, 22)], k: KIND.stop })], emptyWorld({ buildingsNear: () => [kiosk] }));
  assert.equal(roofs.length, 1);
  assert.deepEqual(roofs[0].holes, [rect(8, 8, 22, 22)]);
});

test('placeRoofs_dropsARoofOnOrUnderABridge_inACutting_orOnAnUpperLevel', () => {
  const ring = rect(0, 0, 10, 4);
  const deck = { pts: [[-20, 2], [30, 2]], hw: 6 };
  assert.deepEqual(placeRoofs([raw('w1', ring)], emptyWorld({ bridgesNear: () => [deck] })).dropped, { atBridge: 1 });
  assert.deepEqual(placeRoofs([raw('w1', ring)], emptyWorld({ cuttingsNear: () => [deck] })).dropped, { inCutting: 1 });
  assert.deepEqual(placeRoofs([raw('w1', ring, { layer: 2 })], emptyWorld()).dropped, { upperLevel: 1 });
  assert.equal(placeRoofs([raw('w1', ring, { layer: 1 })], emptyWorld()).roofs.length, 1);
});

test('placeRoofs_dropsARoofInsideABiggerKeptOne', () => {
  const { roofs, dropped } = placeRoofs([raw('w2', rect(2, 2, 8, 6)), raw('w1', rect(0, 0, 20, 10))], emptyWorld());
  assert.deepEqual(roofs.map((roof) => roof.id), ['w1']);
  assert.deepEqual(dropped, { inRoof: 1 });
});

test('placeRoofs_dropsARoofNothingHoldsUp', () => {
  const road = { cls: 'residential', w: 30, layer: 0, pts: [[4, -40], [4, 40]] };
  const world = emptyWorld({ roadsNear: () => [road] });
  assert.deepEqual(placeRoofs([raw('w1', rect(0, 0, 8, 3))], world).dropped, { noSupport: 1 });
  const wall = { ring: rect(-6, 0, 0.3, 3), h: 9 };
  assert.equal(placeRoofs([raw('w1', rect(0, 0, 8, 3))], emptyWorld({ roadsNear: () => [road], buildingsNear: () => [wall] })).roofs.length, 1);
});

test('placeRoofs_aRoofOverACarriageway_isRaisedToClearIt', () => {
  const road = { cls: 'residential', w: 6, layer: 0, pts: [[10, -40], [10, 40]] };
  const { roofs } = placeRoofs([raw('w1', rect(0, 0, 20, 10), { k: KIND.stop })], emptyWorld({ roadsNear: () => [road] }));
  assert.equal(roofs[0].h, ROAD_CLEAR);
  const tunnel = { ...road, layer: -1 };
  assert.equal(placeRoofs([raw('w1', rect(0, 0, 20, 10), { k: KIND.stop })], emptyWorld({ roadsNear: () => [tunnel] })).roofs[0].h, DEFAULT_HEIGHT[KIND.stop]);
});

test('placeRoofs_aRoofOverATramWay_isRaisedToClearThePantograph', () => {
  const { roofs } = placeRoofs([raw('w1', rect(0, 0, 20, 10), { k: KIND.stop, h: 3 })], emptyWorld({ tramNear: () => [[[10, -40], [10, 40]]] }));
  assert.equal(roofs[0].h, TRAM_CLEAR);
});

test('placeRoofs_aPlatformRoofOverTheTracks_clearsTheCatenary_andKeepsItsPostsOffThem', () => {
  const track = [[-40, 5], [60, 5]];
  const { roofs } = placeRoofs([raw('w1', rect(0, 0, 20, 10), { k: KIND.platform })], emptyWorld({ railNear: () => [track] }));
  assert.equal(roofs[0].h, RAIL_CLEAR);
  for (const [, z] of roofs[0].posts) assert.ok(Math.abs(z - 5) >= 2);
  const measured = placeRoofs([raw('w1', rect(0, 0, 20, 10), { k: KIND.platform, h: 5.1 })], emptyWorld({ railNear: () => [track] }));
  assert.equal(measured.roofs[0].h, 5.1);
});

test('placeRoofs_aNamedLook_isSetOnTheRoof', () => {
  const { roofs } = placeRoofs([raw('r3082962', rect(0, 0, 30, 30), { k: KIND.stop })], emptyWorld({ looks: { r3082962: LOOK.herter } }));
  assert.equal(roofs[0].look, LOOK.herter);
});

test('placeRoofs_ordersByIdWhateverTheInputOrder', () => {
  const list = [raw('w9', rect(0, 0, 8, 3)), raw('w1', rect(100, 0, 108, 3))];
  assert.deepEqual(placeRoofs(list, emptyWorld()).roofs, placeRoofs([...list].reverse(), emptyWorld()).roofs);
});

test('roofsByTile_putsARoofInTheTileOfItsCentre_evenWhenItReachesOverTheEdge', () => {
  const grid = { x0: 0, z0: 0, size: 500, cols: 2, rows: 2 };
  const roofs = [
    { id: 'w1', k: KIND.stop, h: 3, ring: rect(480, 10, 510, 20), posts: [[490, 15]] },
    { id: 'w2', k: KIND.fuel, h: 5, ring: rect(600, 600, 620, 610), posts: [] },
    { id: 'w3', k: KIND.plain, h: 3, ring: rect(-50, 0, -40, 10), posts: [] }
  ];
  const { tiles, outside } = roofsByTile(roofs, grid);
  assert.deepEqual(Object.keys(tiles).sort(), ['0_0', '1_1']);
  assert.equal(tiles['0_0'].length, 1);
  assert.equal(outside, 1);
});

test('compactRoof_flattensRingsAndPosts_andLeavesEmptyKeysOut', () => {
  assert.deepEqual(compactRoof({ id: 'w1', k: KIND.stop, h: 3.4, ring: rect(0, 0, 8, 2), posts: [[1, 1], [7, 1]] }),
    { id: 'w1', k: KIND.stop, h: 3.4, r: [0, 0, 8, 0, 8, 2, 0, 2], p: [1, 1, 7, 1] });
  assert.deepEqual(compactRoof({ id: 'r1', k: KIND.stop, h: 4.4, look: LOOK.herter, ring: rect(0, 0, 9, 9), holes: [rect(3, 3, 6, 6)], posts: [] }),
    { id: 'r1', k: KIND.stop, h: 4.4, s: LOOK.herter, r: [0, 0, 9, 0, 9, 9, 0, 9], o: [[3, 3, 6, 3, 6, 6, 3, 6]] });
});

test('lampsClearOfRoofs_dropsTheLampUnderARoof_keepsTheOneInItsHoleAndBesideIt', () => {
  const roofs = [{ id: 'r1', k: KIND.stop, h: 4.4, r: [0, 0, 30, 0, 30, 30, 0, 30], o: [[10, 10, 20, 10, 20, 20, 10, 20]] }];
  const under = [5, 5, 0, 0, 0];
  const inHole = [15, 15, 0, 0, 0];
  const beside = [40, 5, 0, 0, 0];
  const hanging = [25, 25, 1, 0, 5, 0, -6, 1, 6, 1];
  assert.deepEqual(lampsClearOfRoofs([under, inHole, beside, hanging], roofs), [inHole, beside]);
});

// #2847: the same test for a tree's trunk -- a tree under a roof is left out, one in a roof's hole or beside it stays
test('underRoofs_trueUnderARoof_falseInItsHoleBesideItAndWithoutRoofs', () => {
  const under = underRoofs([{ id: 'r1', k: KIND.stop, h: 4.4, r: [0, 0, 30, 0, 30, 30, 0, 30], o: [[10, 10, 20, 10, 20, 20, 10, 20]] }]);
  assert.equal(under(5, 5), true);
  assert.equal(under(15, 15), false, 'in the hole');
  assert.equal(under(40, 5), false, 'beside it');
  assert.equal(underRoofs([])(5, 5), false);
});

test('lampsClearOfRoofs_withoutRoofs_givesTheVeryRowsBack', () => {
  const rows = [[5, 5, 0, 0, 0]];
  assert.equal(lampsClearOfRoofs(rows, []), rows);
  assert.equal(lampsClearOfRoofs(null, []), null);
});
