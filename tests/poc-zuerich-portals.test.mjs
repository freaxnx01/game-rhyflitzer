// PoC Zürich (#1940): a tunnel portal as a group of tunnel ends -- the merged openings, the class (let into the hill, buried in
// it, or standing in the open), the face the head wall stands on, the cutting in front of it and the baked wall heights.
// Synthetic hills, so every expected number can be read off by hand: a 1:1 slope rising from x = 0, tubes running east into it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CEILING, KEEP } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { PORTAL, buildPortals, toWorld, toLocal } from '../poc/webgpu-zuerich/js/zuerich-portals.js';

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
  assert.deepEqual(PORTAL, { pier: 1.2, join: 1, faceCover: 1.5, faceHold: 4, faceReach: 16, buried: 1,
    toeReach: 12, toeStep: 0.3, flare: 0.5, coping: 0.35, copingDepth: 0.4, step: 0.5, sample: 2, bake: 1 });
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

test('buildPortals_hillPortal_frontIsAMetreInFrontOfTheFirstLevelSample', () => {
  const [portal] = buildPortals([tube(1, 0)], SLOPE);
  assert.equal(portal.front, -1);   // the ground is level with the floor at d = 0 already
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

// #1984: a road mouth is swallowed as soon as the street over it stays (the terrain is cut nowhere, so nothing is to be seen
// through it) -- the tube 56 under the Sihlpost ends 5.45 m under Kasernenstrasse, where the old crown + 1 m rule left it open
// and the car drove out of the mouth into solid ground.
test('portals_roadMouthUnder4_5mOfGround_isBuried', () => {
  const [buried] = buildPortals([tube(1, 0)], () => 10 + KEEP.road);
  assert.equal(buried.cls, 'buried');
  const [open] = buildPortals([tube(1, 0)], () => 10 + KEEP.road - 0.1);
  assert.equal(open.cls, 'open');
});

test('portals_railMouth_ruleUnchanged', () => {
  // a rail mouth under 7.5 m of ground: more than a road mouth needs, less than the rail crown + buried, and open as before
  const rail = tube(1, 0, { kind: 'rail', name: 'R', cls: 'Normalspur', w: 5 });
  const [portal] = buildPortals([rail], () => 17.5);
  assert.equal(portal.cls, 'open');
  assert.equal(portal.top, 18);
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

function round2(value) {
  return Math.round(value * 100) / 100;
}
