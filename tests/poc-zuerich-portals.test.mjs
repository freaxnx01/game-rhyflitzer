// PoC Zürich (#1940): a tunnel portal as a group of tunnel ends -- the merged openings, the class (let into the hill, buried in
// it, or standing in the open), the face the head wall stands on, the cutting in front of it and the baked wall heights.
// Synthetic hills, so every expected number can be read off by hand: a 1:1 slope rising from x = 0, tubes running east into it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CEILING, KEEP, createTunnelIndex } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { PORTAL, buildPortals, toWorld, toLocal } from '../poc/webgpu-zuerich/js/zuerich-portals.js';
import { BATTER, batterOf } from '../poc/webgpu-zuerich/js/zuerich-portal-batter.js';

// The hill: flat at 10 m west of x = 0, rising 1:1 east of it. A tube's floor is 10 m, so its crown is 15.5 m and the ground
// reaches crown + faceCover (17 m) at x = 7.
const SLOPE = (x) => 10 + Math.max(0, x);
const FLAT = () => 10;
const DEEP = () => 17;                      // crown + buried (16.5 m) and more: the mouth is inside the hill

// A road tube running east into the hill, its mouth at x = 0; the far end is an "edge" the frame box cut, so only one end is a mouth.
const tube = (id, z, over = {}) => ({ id, kind: 'road', name: 'A', cls: '4m Strasse', gallery: false, w: 7,
  pts: [[0, z, 10], [100, z, 10]], portals: [true, 'edge'], ...over });

const CROWN = 10 + CEILING.road;

test('PORTAL_matchesTheSpec', () => {
  // #2043: faceReach raised 16 -> 45 so the footpath tube whose cover only starts further in (portal 32 at d = 39.5, portal 33
  // at d = 41, beside the Ulmberg portals) gets hill portals at both ends, instead of standing in the open as a free lining box
  // #2073: `close` moved here from TUBE.portal.side -- the bake needs the closing wall's width to find the ground under it
  // #2762: faceKept, flareStep and buries are new; no older value changed
  assert.deepEqual(PORTAL, { pier: 1.2, close: 2, join: 1, faceCover: 1.5, faceHold: 4, faceKept: 16, faceReach: 45, buried: 1,
    toeReach: 12, toeStep: 0.3, flare: 0.5, flareStep: 0.1, buries: 1, coping: 0.35, copingDepth: 0.4, step: 0.5, sample: 2, bake: 1 });
});

test('toWorld_andToLocal_areInverse', () => {
  const [portal] = buildPortals([tube(1, 0)], SLOPE);
  const [x, z] = toWorld(portal, 4, -2);
  const back = toLocal(portal, x, z);
  assert.ok(Math.abs(back.d - 4) < 1e-9 && Math.abs(back.lat + 2) < 1e-9, JSON.stringify(back));
});

test('buildPortals_singleTubeIntoASlope_isAHillPortalWithItsFaceWhereTheCoverHolds', () => {
  const [portal] = buildPortals([tube(1, 0)], SLOPE);
  assert.equal(portal.cls, 'hill');
  assert.equal(portal.kind, 'road');
  // the ground is crown + 1.5 m from x = 7 on and only rises from there, so the cover holds the required 4 m
  assert.equal(portal.face, 7);
  assert.deepEqual(portal.openings, [[-3.5, 3.5]]);
  assert.deepEqual(portal.ends, [{ tunnel: 1, end: 0, lat: 0, floor: 10, s: 7 }]);
  assert.equal(portal.floor, 10);
  assert.equal(portal.crown, CROWN);
});

// #2837: a street's surface wins over a footpath tube's cutting. The cutting before the face at 7 m reaches from x = 7 to x = -1.
const footpath = tube(1, 0, { cls: '2m Weg', w: 3 });
const across = (x, over = {}) => ({ pts: [[x, -30], [x, 30]], w: 6, ...over });

test('buildPortals_footpathTubeWhoseCuttingTakesAStreet_isClosedUpToTheHill', () => {
  for (const street of [across(3), across(-3), { pts: [[-30, 5], [30, 5]], w: 6 }]) {
    const [portal] = buildPortals([footpath], SLOPE, null, [street]);
    assert.equal(portal.cls, 'buried');
    assert.deepEqual([portal.ring, portal.wings, portal.top, portal.face], [null, null, null, null]);
    assert.equal(portal.ends[0].s, 7, 'the tube starts where the hill covers it');
  }
});

test('buildPortals_footpathTubeWithNoStreetInItsCutting_staysAHillPortal', () => {
  for (const streets of [[], [across(-5)], [across(30)]]) assert.equal(buildPortals([footpath], SLOPE, null, streets)[0].cls, 'hill');
});

test('buildPortals_footpathTubeWithAStreetBesideItsMouth_opensItsWingsLess', () => {
  // the carriageway's edge at z = 6.2, the opening's pier at 2.7: only the flare, 0.5 m per metre over 8 m, reaches it
  const [plain] = buildPortals([footpath], SLOPE);
  const [portal] = buildPortals([footpath], SLOPE, null, [{ pts: [[-30, 9.2], [30, 9.2]], w: 6 }]);
  const reach = ({ ring }) => Math.max(...ring.map(([, z]) => z));
  assert.equal(portal.cls, 'hill');
  assert.ok(reach(plain) > 6.2 && reach(portal) <= 6.2, `${reach(plain)} m, ${reach(portal)} m`);
});

test('buildPortals_streetTubeWithAStreetInItsCutting_staysAHillPortal', () => {
  assert.equal(buildPortals([tube(1, 0)], SLOPE, null, [across(-3)])[0].cls, 'hill', 'the street runs into it');
});

test('createTunnelIndex_mouthClosedByAStreet_theTubeStartsUnderTheHill', () => {
  for (const [end, pts] of [[0, footpath.pts], [1, [...footpath.pts].reverse()]]) {
    const tunnel = { ...footpath, pts, portals: end === 0 ? [true, 'edge'] : ['edge', true] };
    const portals = buildPortals([tunnel], SLOPE, null, [across(3)]);
    const index = createTunnelIndex([tunnel], portals);
    assert.equal(index.at(5, 0), null, 'no floor under the street');
    assert.equal(index.at(9, 0)?.floor, 10);
    assert.deepEqual(index.shapesAt(3, 0).filter(({ ring }) => ring.some(([x]) => x < 7 - 1e-9)), [], 'nothing is cut before the hill');
    assert.deepEqual(index.wallsNear(3, 0, 3, 11).filter((ring) => ring.some(([x]) => x < 7 - 1e-9)), [], 'no wall across the street');
    assert.equal(index.tubes[0].daylight[end], false, 'walled up');
    assert.deepEqual(tunnel.pts, pts, 'the input stays as it is');
  }
});

test('buildPortals_hillPortal_frontIsAMetreInFrontOfTheFirstLevelSample', () => {
  const [portal] = buildPortals([tube(1, 0)], SLOPE);
  assert.equal(portal.front, -1);   // the ground is level with the floor at d = 0 already
});

// #2043: the cutting flares out by PORTAL.flare m per metre towards the front, so its ring is wider there than the openings --
// frontAt has to look at the flared width, not just across the openings, or a bank just outside the openings is missed (the
// Ulmberg West bank: 1.57 m of ground over the apron at the left front corner).
test('buildPortals_bankOutsideTheOpeningsAtTheFront_pushesTheFrontPastIt', () => {
  // flat at 10 m within the openings everywhere; outside them (lat 3.5 .. 10, reached only by the flare) a 1 m bank stands from
  // the mouth to 3 m in front of it, so the old lats-across-the-openings-only test would see a flat front right at the mouth
  const heightAt = (x, z) => SLOPE(x) + (Math.abs(z) > 3.5 && Math.abs(z) <= 10 && x > -3 && x <= 0 ? 1 : 0);
  const [portal] = buildPortals([tube(1, 0)], heightAt);
  assert.equal(portal.cls, 'hill');
  assert.equal(portal.front, -4, `front ${portal.front} does not clear the bank outside the openings`);
});

// #2043: a slope whose cover only reaches crown + faceCover well past the old faceReach (16 m) still gives a hill portal, not
// an open one -- a footpath tube standing over such ground otherwise keeps its full lining as a free-floating box (Ulmberg
// East, portal 33, where the cover only starts around d = 40).
test('buildPortals_slopeThatOnlyCoversAtThirtyMetres_isAHillPortalWithItsFaceThere', () => {
  const heightAt = (x) => 10 + Math.max(0, x - 23);
  const [portal] = buildPortals([tube(1, 0)], heightAt);
  assert.equal(portal.cls, 'hill');
  assert.equal(portal.face, 30);
});

test('buildPortals_hillPortalWithNoLevelGroundInFront_frontIsTheWholeToeReach', () => {
  // a hill that rises west of the mouth too, a metre over the floor already: no sample out to -toeReach is level with it
  const [portal] = buildPortals([tube(1, 0)], (x) => 11 + Math.abs(x));
  assert.equal(portal.cls, 'hill');
  assert.equal(portal.front, -PORTAL.toeReach);
});

test('buildPortals_hillPortal_ringIsTheCuttingFlaringOutToTheFront', () => {
  const [portal] = buildPortals([tube(1, 0)], SLOPE);
  const spread = PORTAL.flare * (portal.face - portal.front);
  assert.deepEqual(portal.ring, [
    toWorld(portal, portal.face, -3.5 - PORTAL.pier).map(round2),
    toWorld(portal, portal.face, 3.5 + PORTAL.pier).map(round2),
    toWorld(portal, portal.front, 3.5 + PORTAL.pier + spread).map(round2),
    toWorld(portal, portal.front, -3.5 - PORTAL.pier - spread).map(round2)
  ]);
});

test('buildPortals_hillPortal_bakesTheWallTopsTheWingsAndTheSill', () => {
  const [portal] = buildPortals([tube(1, 0)], SLOPE);
  const width = 2 * (3.5 + PORTAL.pier);
  assert.ok(portal.top.length >= width + 1, `${portal.top.length} top samples over ${width} m`);
  for (const [lat, y] of portal.top) {
    assert.ok(lat >= -3.5 - PORTAL.pier - 1e-9 && lat <= 3.5 + PORTAL.pier + 1e-9, `top sample at lat ${lat}`);
    assert.ok(y >= CROWN + PORTAL.coping - 1e-9, `top ${y} does not cover the crown`);
  }
  assert.equal(portal.wings.length, 2);
  for (const wing of portal.wings) {
    assert.ok(wing.length >= 2);
    for (const [, , floor, top] of wing) assert.ok(top > floor, `wing top ${top} under its floor ${floor}`);
  }
  assert.ok(portal.sill.length >= 2);
});

test('buildPortals_twinTubesFiveAndAHalfMetresApart_areOnePortalWithOneOpening', () => {
  const portals = buildPortals([tube(1, 0), tube(2, 5.6)], SLOPE);
  assert.equal(portals.length, 1);
  assert.equal(portals[0].ends.length, 2);
  const [[lo, hi]] = portals[0].openings;
  assert.ok(Math.abs(hi - lo - 12.6) < 1e-9, `opening ${lo} .. ${hi}`);
});

test('buildPortals_tubesTwelveMetresApart_areTwoPortals', () => {
  const portals = buildPortals([tube(1, 0), tube(2, 12)], SLOPE);
  assert.equal(portals.length, 2);
  for (const portal of portals) assert.equal(portal.ends.length, 1);
});

test('buildPortals_tubesNineMetresApart_areOnePortalWithTwoOpenings', () => {
  // inside groupReach (9.4 m), but the 2 m of hill between the carriageways is wider than `join`
  const portals = buildPortals([tube(1, 0), tube(2, 9)], SLOPE);
  assert.equal(portals.length, 1);
  assert.equal(portals[0].openings.length, 2);
});

test('buildPortals_mouthUnderSevenMetresOfGround_isBuried', () => {
  const [portal] = buildPortals([tube(1, 0)], DEEP);
  assert.equal(portal.cls, 'buried');
  for (const key of ['face', 'front', 'ring', 'wings', 'sill', 'top']) assert.equal(portal[key], null, key);
  assert.deepEqual(portal.ends.map((end) => end.s), [0]);
});

// #1984: a road tube keeps the street over it from KEEP.road m over its floor up, so a mouth with that much ground on it is not
// a mouth at all -- it ends under the street, and the car would otherwise drive out of it into solid ground (Sihlquai, 56/1).
test('buildPortals_roadMouthUnderTheStreet_isBuried', () => {
  assert.equal(buildPortals([tube(1, 0)], () => 10 + KEEP.road)[0].cls, 'buried');
  assert.equal(buildPortals([tube(1, 0)], () => 10 + KEEP.road - 0.1)[0].cls, 'open');
});

test('buildPortals_railMouthUnderTheSameGround_staysOpen', () => {
  const rail = tube(1, 0, { kind: 'rail', name: 'R', cls: 'Normalspur', w: 5 });
  assert.equal(buildPortals([rail], () => 10 + CEILING.rail + PORTAL.buried - 0.1)[0].cls, 'open');
});

// #2777: a rail tunnel end the ground has closed over (a metre over its crown across the whole opening) ends under the street: no
// closing wall, no batter, no cut -- the wall used to stand 0.5 m out of the Bahnhofplatz over the 7 m of ground on it.
test('buildPortals_railMouthTheGroundHasClosedOver_isBuriedWithNoWallAndNoBatter', () => {
  const rail = tube(1, 0, { kind: 'rail', name: 'R', cls: 'Normalspur', w: 5 });
  const [portal] = buildPortals([rail], () => 10 + CEILING.rail + PORTAL.buried, { x0: -20, z0: -20, step: 4 });
  assert.equal(portal.cls, 'buried');
  assert.equal(portal.top, null);
  assert.equal(portal.foot, null);
  assert.equal(portal.batter, null);
});

test('buildPortals_railMouthCoveredOnlyAcrossPartOfItsOpening_staysOpen', () => {
  const rail = tube(1, 0, { kind: 'rail', name: 'R', cls: 'Normalspur', w: 5 });
  const half = (x, z) => 10 + CEILING.rail + (z < 0 ? PORTAL.buried : -3);
  assert.equal(buildPortals([rail], half)[0].cls, 'open');
});

test('buildPortals_tubeOnFlatGround_isOpenAndBakesOneWallTop', () => {
  const [portal] = buildPortals([tube(1, 0)], FLAT);
  assert.equal(portal.cls, 'open');
  assert.equal(portal.top, Math.max(10, CROWN) + 0.5);
  for (const key of ['face', 'front', 'ring', 'wings', 'sill']) assert.equal(portal[key], null, key);
});

test('buildPortals_railTubeInTheHill_isOpen', () => {
  const rail = tube(1, 0, { kind: 'rail', name: 'R', cls: 'Normalspur', w: 5 });
  const [portal] = buildPortals([rail], SLOPE);
  assert.equal(portal.cls, 'open');
  assert.equal(portal.crown, 10 + CEILING.rail);
  assert.equal(portal.top, Math.max(10, 10 + CEILING.rail) + 0.5);
});

test('buildPortals_roadAndRailMouthSideBySide_areTwoPortals', () => {
  const rail = tube(2, 4, { kind: 'rail', name: 'R', cls: 'Normalspur', w: 5 });
  assert.equal(buildPortals([tube(1, 0), rail], SLOPE).length, 2);
});

test('buildPortals_mouthsFacingAwayFromEachOther_areTwoPortals', () => {
  // the two mouths of a 3 m long stub: close enough, but their directions point opposite ways
  const stub = { ...tube(1, 0), pts: [[0, 0, 10], [3, 0, 10]], portals: [true, true] };
  assert.equal(buildPortals([stub], SLOPE).length, 2);
});

test('buildPortals_endsThatAreNotPortals_getNoPortal', () => {
  assert.deepEqual(buildPortals([tube(1, 0, { portals: [false, 'edge'] })], SLOPE), []);
});

// #2123: an open portal bakes a batter around its mouth too -- the ground beside its closing wall, into the hill and in front,
// is graded like a hill portal's wings, so the hill beside a mouth that stands in the open does not break into steps and
// shards. On level ground there is nothing to grade.
test('buildPortals_openPortal_bakesABatterAroundItsMouth', () => {
  const lattice = { x0: 0, z0: 0, step: 4 };
  const [level] = buildPortals([tube(1, 0)], FLAT, lattice);
  assert.equal(level.cls, 'open');
  assert.deepEqual(level.batter, []);
  const rise = (x, z) => 10 + Math.max(0, (z - 6) * 1.5);   // a steep rise beside the mouth line (z = 6)
  const [beside] = buildPortals([tube(1, 0)], rise, lattice);
  assert.equal(beside.cls, 'open');
  assert.ok(beside.batter.length > 0, 'the batter around the open mouth is empty');
});

// #2502: but a rail mouth's batter never reaches the corridor in front of it. Every batter point lies behind the mouth line, yet
// gradedHeightAt interpolates the 4 m cells that straddle it, so the points within a step of the line lift the ground the tracks
// run on (portal 23's track ended about 5 m early on the real frame). Those points are dropped; the road mouth above keeps them.
test('buildPortals_openRailMouth_dropsTheBatterThatStraddlesTheMouthLine', () => {
  const lattice = { x0: 0, z0: 0, step: 4 };
  const rise = (x, z) => 10 + Math.max(0, (z - 6) * 1.5);   // a steep rise beside the mouth line (z = 6)
  const rail = tube(1, 0, { kind: 'rail', name: 'R', cls: 'Normalspur', w: 5 });
  const [portal] = buildPortals([rail], rise, lattice);
  assert.equal(portal.cls, 'open');
  assert.ok(portal.batter.length > 0, 'the batter around the open rail mouth is empty');
  const from = portal.openings[0][0] - 1 - lattice.step;
  const to = portal.openings[portal.openings.length - 1][1] + 1 + lattice.step;
  const straddling = portal.batter.filter(([x, z]) => {
    const { d, lat } = toLocal(portal, x, z);
    return d < lattice.step && lat >= from && lat <= to;
  });
  assert.deepEqual(straddling, [], 'batter points that straddle the mouth line of a rail corridor');
});

// #2123: the batter holds in front of a hill portal's front edge too (BATTER.apron), over the wings' width, so the crest a
// cutting leaves where the ground falls towards the street grades to a slope instead of a cliff of shards.
test('batterOf_frontApron_gradesTheFallInFrontOfTheFrontEdge', () => {
  const [portal] = buildPortals([tube(1, 0)], SLOPE);
  const frontX = portal.ring[2][0];   // the front edge line (frontRight to frontLeft) runs at world x = -1 here
  // a 5 m fall past the front edge, its crest BATTER.apron - 2 m out: the point BATTER.apron - 1 m in front of the edge sits
  // below it, and the one BATTER.apron + BATTER.fade + 1 m in front is still within BATTER.reach of the higher ground
  const heightAt = (x, z) => (x >= frontX - (BATTER.apron - 2) ? 10 : 5);
  const lattice = { x0: 0, z0: 0, step: 1 };
  const batter = new Map(batterOf(portal.ring, heightAt, lattice).map(([x, z, y]) => [`${x} ${z}`, y]));
  const graded = batter.get(`${frontX - (BATTER.apron - 1)} 0`);
  assert.ok(graded !== undefined && graded > 5, `the point ${BATTER.apron - 1} m in front of the edge is not graded (got ${graded})`);
  assert.equal(batter.get(`${frontX - (BATTER.apron + BATTER.fade + 1)} 0`), undefined,
    `the point ${BATTER.apron + BATTER.fade + 1} m in front of the edge is graded`);
});

function round2(value) {
  return Math.round(value * 100) / 100;
}
