// PoC Zürich (#2858): what a road tube's lining is drawn from -- the look of a tube (zuerich-tunnel-look.js), what the lining's
// vertices carry for its material, the haunches in a lined tube's upper corners, a motorway portal's frame and its lane signals.
// Pure geometry, no three.js: the plain arrays the tile stage turns into meshes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CEILING, MOUTH, NO_DAYLIGHT, createTunnelIndex, depthAlong } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { buildPortals, toLocal } from '../poc/webgpu-zuerich/js/zuerich-portals.js';
import { tunnelGeometry, TUBE, PARTS } from '../poc/webgpu-zuerich/js/zuerich-tunnel-mesh.js';
import { LINING, LOOK, SURFACE, lookOf, isMotorway, haunchRadius, haunchOutline, hoodOutline, hoodReach, signalLats }
  from '../poc/webgpu-zuerich/js/zuerich-tunnel-look.js';
import { lineSurface } from '../poc/webgpu-zuerich/js/zuerich-motorway-mesh.js';
import { MARKING, LINE } from '../poc/webgpu-zuerich/js/zuerich-motorway.js';
import { LEVEL } from '../poc/webgpu-zuerich/js/zuerich-lanes.js';

const STREET = Object.freeze({ id: 1, kind: 'road', name: 'A', cls: '4m Strasse', w: 7, pts: [[0, 0, 10], [100, 0, 10]], portals: [true, 'edge'] });
const MOTORWAY = Object.freeze({ ...STREET, id: 2, name: 'M', cls: 'Autobahn', w: 11 });
const BOX = Object.freeze({ x0: -50, z0: -50, x1: 150, z1: 50 });
// flat at 10 m west of x = 0, rising 1:1 east of it: a tube running east goes into the hill through a hill portal
const SLOPE = (x) => 10 + Math.max(0, x);
const DEEP = () => 60;

const indexOf = (tunnels, heightAt) => createTunnelIndex(tunnels, buildPortals(tunnels, heightAt));
const partsOf = (tunnels, heightAt) => tunnelGeometry(indexOf(tunnels, heightAt), BOX, heightAt);
const vertices = ({ positions }) => Array.from({ length: positions.length / 3 }, (_, k) => positions.slice(k * 3, k * 3 + 3));
const marks = (part) => vertices(part).map(([x, y, z], k) => ({ x, y, z, depth: part.depth[k], s: part.lining[k * 4], h: part.lining[k * 4 + 1],
  lat: part.lining[k * 4 + 2], hw: part.lining[k * 4 + 3], look: part.look[k * 2], surface: part.look[k * 2 + 1] }));
const quadCount = (part) => part.indices.length / 6;

// ---- the look of a tube ----

test('lookOf_roadTube_isLined_anUnderpassPlain_aFootpathBare', () => {
  assert.equal(lookOf(STREET), LOOK.lined);
  assert.equal(lookOf(MOTORWAY), LOOK.lined);
  assert.equal(lookOf({ ...STREET, underpass: true }), LOOK.plain);
  assert.equal(lookOf({ ...STREET, cls: '2m Weg' }), LOOK.bare);
});

test('isMotorway_holdsForTheMotorwayNetworksClassesOnly', () => {
  for (const cls of ['Autobahn', 'Autostrasse', 'Einfahrt', 'Ausfahrt']) assert.equal(isMotorway({ ...STREET, cls }), true, cls);
  for (const cls of ['4m Strasse', '10m Strasse', '2m Weg']) assert.equal(isMotorway({ ...STREET, cls }), false, cls);
  assert.equal(isMotorway({ ...MOTORWAY, underpass: true }), false, 'an underpass is no motorway tube');
});

test('haunchRadius_fullInAFullTube_smallerInALowerOne_noneInALowOrUnlinedOne', () => {
  assert.equal(haunchRadius(LOOK.lined, CEILING.road), LINING.haunch.radius);
  const lower = haunchRadius(LOOK.lined, 4.5);
  assert.ok(lower > 0 && lower < LINING.haunch.radius, `radius ${lower} under a 4.5 m ceiling`);
  assert.equal(haunchRadius(LOOK.lined, LINING.haunch.least), 0);
  assert.equal(haunchRadius(LOOK.plain, CEILING.road), 0);
  assert.equal(haunchRadius(LOOK.bare, CEILING.road), 0);
});

test('haunchOutline_isAQuarterCircleFromTheWallToTheCeiling', () => {
  const radius = 1.6;
  const outline = haunchOutline(radius);
  assert.equal(outline.length, LINING.haunch.steps + 1);
  assert.deepEqual([outline[0].inset, outline[0].drop, outline[0].turn], [0, radius, 0]);
  const last = outline[outline.length - 1];
  assert.ok(Math.abs(last.inset - radius) < 1e-9 && Math.abs(last.drop) < 1e-9 && last.turn === 1);
  // every point lies on the circle around (radius in from the wall, radius under the ceiling)
  for (const { inset, drop } of outline) assert.ok(Math.abs(Math.hypot(radius - inset, radius - drop) - radius) < 1e-9);
});

test('hoodOutline_standsOnBothFeet_reachesTheCrown_andStaysClearOfTheLanes', () => {
  const [half, height] = [5.95, 5.9];
  const outline = hoodOutline(half, height);
  const [first, last] = [outline[0], outline[outline.length - 1]];
  assert.ok(Math.abs(first[0] + half) < 1e-9 && Math.abs(first[1]) < 1e-9, `first foot ${first}`);
  assert.ok(Math.abs(last[0] - half) < 1e-9 && Math.abs(last[1]) < 1e-6, `second foot ${last}`);
  assert.ok(Math.abs(Math.max(...outline.map(([, up]) => up)) - height) < 1e-9);
  outline.forEach(([lat, up], k) => assert.ok(Math.abs(outline[outline.length - 1 - k][0] + lat) < 1e-9 && Math.abs(outline[outline.length - 1 - k][1] - up) < 1e-9));
  // a lorry 4 m high in the outer lane, its side 0.8 m from the wall of an 11 m tube, passes under every point of the outline
  for (const [lat, up] of outline) if (Math.abs(lat) <= 4.7) assert.ok(up > 4, `the frame is ${up} m high at ${lat}`);
});

test('hoodReach_isCappedAndNeedsRoomInTheCutting', () => {
  assert.equal(hoodReach({ face: 9, front: -12 }), LINING.hood.reach);
  assert.equal(hoodReach({ face: 5, front: -3 }), 4);
  assert.equal(hoodReach({ face: 2, front: 0 }), 0);
});

test('signalLats_oneOverTheMiddleOfEveryLane', () => {
  assert.deepEqual(signalLats(-5.5, 5.5).map((lat) => Math.round(lat * 100) / 100), [-3.67, 0, 3.67]);
  assert.deepEqual(signalLats(-3.5, 3.5), [-1.75, 1.75]);
  assert.deepEqual(signalLats(2, 4), [3]);
});

// ---- what the lining's vertices carry ----

test('tunnelGeometry_lining_carriesItsMarksAtEveryVertex', () => {
  const { walls } = partsOf([STREET], DEEP);
  const count = walls.positions.length / 3;
  assert.equal(walls.lining.length, count * 4);
  assert.equal(walls.look.length, count * 2);
  for (const mark of marks(walls)) {
    assert.equal(mark.look, LOOK.lined);
    assert.equal(mark.hw, 3.5);
    if (mark.surface === SURFACE.closing) continue;   // the wall across the end the frame cut
    // the tube runs along x from x = 0 on a level floor at 10 m: the arc length is x, the height y - 10, the offset z
    assert.ok(Math.abs(mark.s - mark.x) < 1e-6, `s ${mark.s} at x ${mark.x}`);
    assert.ok(Math.abs(mark.h - (mark.y - 10)) < 1e-6, `h ${mark.h} at y ${mark.y}`);
    assert.ok(Math.abs(mark.lat - mark.z) < 1e-6, `lat ${mark.lat} at z ${mark.z}`);
  }
});

test('tunnelGeometry_lining_ceilingAndWallsAreToldApart', () => {
  const { walls } = partsOf([STREET], DEEP);
  const top = 10 + CEILING.road;
  const ceiling = marks(walls).filter((mark) => mark.surface === SURFACE.ceiling);
  const sides = marks(walls).filter((mark) => mark.surface === SURFACE.wall);
  assert.ok(ceiling.length > 0 && sides.length > 0);
  for (const mark of ceiling) assert.ok(Math.abs(mark.y - top) < 1e-6, `a ceiling vertex at ${mark.y}`);
  assert.ok(sides.some((mark) => Math.abs(mark.y - 10) < 1e-6), 'no wall vertex stands on the floor');
  for (const mark of sides) assert.ok(Math.abs(Math.abs(mark.z) - 3.5) < 1e-6, `a wall vertex at z = ${mark.z}`);
});

test('tunnelGeometry_underpassAndFootpath_carryTheirOwnLook', () => {
  const plain = marks(partsOf([{ ...STREET, underpass: true, portals: [true, true] }], DEEP).walls);
  assert.ok(plain.length > 0 && plain.every((mark) => mark.look === LOOK.plain));
  const bare = marks(partsOf([{ ...STREET, cls: '2m Weg', w: 3 }], DEEP).walls);
  assert.ok(bare.length > 0 && bare.every((mark) => mark.look === LOOK.bare));
});

test('tunnelGeometry_floor_carriesTheDepthFromTheMouth', () => {
  const { floor } = partsOf([STREET], SLOPE);
  const index = indexOf([STREET], SLOPE);
  const [from] = index.tubes[0].shell;
  assert.equal(floor.depth.length, floor.positions.length / 3);
  vertices(floor).forEach(([x], k) => {
    assert.ok(Math.abs(floor.depth[k] - Math.max(0, x - from)) < 1e-6, `depth ${floor.depth[k]} at x ${x}, the shell starts at ${from}`);
  });
  assert.ok(vertices(floor).some(([x]) => Math.abs(x + MOUTH) < 1e-6), 'the lip before the mouth is gone');
});

// ---- how deep in a tube a point lies: what the floor, the lining and the lane lines are lit by ----

test('depthAlong_countsFromTheNearestDaylightEndOfTheShell', () => {
  const tube = { daylight: [true, true], shell: [8, 100] };
  assert.equal(depthAlong(tube, 0), 0, 'before the shell');
  assert.equal(depthAlong(tube, 30), 22);
  assert.equal(depthAlong(tube, 90), 10, 'the far end is nearer');
  assert.equal(depthAlong({ daylight: [true, false], shell: [8, 100] }, 90), 82, 'a joint with the next tunnel is no daylight');
  assert.equal(depthAlong({ daylight: [false, false], shell: [0, 100] }, 50), NO_DAYLIGHT);
});

test('tunnelIndex_depthAt_isTheDepthInTheRoadTubeOverThePoint_andZeroElsewhere', () => {
  const index = indexOf([STREET], SLOPE);
  const [from] = index.tubes[0].shell;
  assert.ok(from > 0, 'the shell starts behind the mouth of a hill portal');
  assert.ok(Math.abs(index.depthAt(50, 1) - (50 - from)) < 1e-6, `depth ${index.depthAt(50, 1)} at x = 50`);
  assert.equal(index.depthAt(from / 2, 0), 0, 'in the cutting before the face');
  assert.equal(index.depthAt(50, 20), 0, 'beside the tube');
  assert.equal(indexOf([{ ...STREET, kind: 'rail', cls: 'Normalspur' }], SLOPE).depthAt(50, 0), 0, 'a rail tube has no lamps');
});

test('lineSurface_tunnelLane_carriesTheTubesDepth_aLaneOnTheGroundNone', () => {
  const lane = (level) => ({ type: LINE.LANE, width: MARKING.lane.width, level, s0: 0, pts: [[0, 0], [10, 0], [20, 0]] });
  const depthAt = (x) => x + 1;
  const inTube = lineSurface([lane(LEVEL.TUNNEL)], () => 0, depthAt);
  assert.deepEqual(inTube.depth, [1, 1, 11, 11, 21, 21]);
  // a street on the hill over a tube lies over the same (x, z): its lines are not lit by the tube's lamps
  assert.deepEqual(lineSurface([lane(LEVEL.GROUND)], () => 0, depthAt).depth, [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(lineSurface([lane(LEVEL.BRIDGE)], () => 0, depthAt).depth, [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(lineSurface([lane(LEVEL.TUNNEL)], () => 0).depth, [0, 0, 0, 0, 0, 0], 'without a tunnel index');
});

// ---- the haunches ----

test('tunnelGeometry_linedTube_hasAHaunchInBothUpperCorners_insideTheBoxOfItsSection', () => {
  const { trim } = partsOf([STREET], DEEP);
  const radius = haunchRadius(LOOK.lined, CEILING.road);
  const top = 10 + CEILING.road;
  const haunch = marks(trim);
  assert.ok(haunch.length > 0, 'no haunch was drawn');
  for (const side of [-1, 1]) assert.ok(haunch.some((mark) => Math.sign(mark.z) === side), `no haunch on side ${side}`);
  for (const mark of haunch) {
    assert.ok(mark.surface >= SURFACE.haunch && mark.surface <= SURFACE.ceiling, `surface ${mark.surface}`);
    // in the corner between the wall and the ceiling, on the quarter circle: the box of the section is not narrowed below it
    assert.ok(Math.abs(mark.z) <= 3.5 + 1e-6 && Math.abs(mark.z) >= 3.5 - radius - 1e-6, `z ${mark.z}`);
    assert.ok(mark.y <= top + 1e-6 && mark.y >= top - radius - 1e-6, `y ${mark.y}`);
    assert.ok(Math.abs(Math.hypot(3.5 - radius - Math.abs(mark.z), top - radius - mark.y) - radius) < 1e-6, `off the circle at ${mark.z}, ${mark.y}`);
    assert.ok(Math.abs(mark.h - (mark.y - 10)) < 1e-6 && Math.abs(mark.lat - mark.z) < 1e-6);
  }
});

test('tunnelGeometry_haunch_startsAtTheWallAndEndsAtTheCeiling', () => {
  const haunch = marks(partsOf([STREET], DEEP).trim);
  const radius = haunchRadius(LOOK.lined, CEILING.road);
  const atWall = haunch.filter((mark) => mark.surface === SURFACE.haunch);
  const atCeiling = haunch.filter((mark) => mark.surface === SURFACE.ceiling);
  assert.ok(atWall.length > 0 && atWall.every((mark) => Math.abs(Math.abs(mark.z) - 3.5) < 1e-6 && Math.abs(mark.h - (CEILING.road - radius)) < 1e-6));
  assert.ok(atCeiling.length > 0 && atCeiling.every((mark) => Math.abs(mark.h - CEILING.road) < 1e-6 && Math.abs(Math.abs(mark.z) - (3.5 - radius)) < 1e-6));
});

test('tunnelGeometry_underpassAndFootpath_getNoHaunch', () => {
  assert.equal(partsOf([{ ...STREET, underpass: true, portals: [true, true] }], DEEP).trim.indices.length, 0);
  assert.equal(partsOf([{ ...STREET, cls: '2m Weg', w: 3 }], DEEP).trim.indices.length, 0);
});

test('tunnelGeometry_twinTube_hasNoHaunchWhereTheWallBetweenTheCarriagewaysIsLeftOut', () => {
  const twin = [{ ...STREET, id: 1, name: 'U' }, { ...STREET, id: 2, name: 'U', pts: [[0, 5.6, 10], [100, 5.6, 10]] }];
  const haunch = marks(partsOf(twin, DEEP).trim);
  // the inner walls would stand at z = 3.5 and z = 2.1: a haunch belongs to the outer walls only, at z = -3.5 and z = 9.1
  assert.ok(haunch.length > 0);
  for (const mark of haunch) assert.ok(mark.z < -3.5 + LINING.haunch.radius + 1e-6 || mark.z > 9.1 - LINING.haunch.radius - 1e-6, `a haunch at z = ${mark.z}`);
});

test('tunnelGeometry_skewTubeAtAHillPortal_haunchStaysBehindTheFace', () => {
  const skew = [{ ...STREET, pts: [[0, 0, 10], [100, 30, 10]] }];
  const index = indexOf(skew, SLOPE);
  const [portal] = index.portals;
  assert.equal(portal.cls, 'hill');
  const { trim } = tunnelGeometry(index, BOX, SLOPE);
  assert.ok(trim.indices.length > 0);
  for (const [x, , z] of vertices(trim)) assert.ok(toLocal(portal, x, z).d >= portal.face - 1e-3, 'a haunch stands out of the head wall');
});

// ---- a motorway portal: the frame and the lane signals ----

const motorwayIndex = indexOf([MOTORWAY], SLOPE);
const motorwayPortal = motorwayIndex.portals[0];
const motorwayParts = tunnelGeometry(motorwayIndex, BOX, SLOPE);
const frameOf = (parts) => marks(parts.trim).filter((mark) => mark.surface === SURFACE.hood);
const platesOf = (parts) => {
  const { lights } = parts;
  const corners = vertices(lights).map(([x, y, z], k) => ({ x, y, z, u: lights.uvs[k * 2], v: lights.uvs[k * 2 + 1] }));
  return Array.from({ length: corners.length / 4 }, (_, k) => corners.slice(k * 4, k * 4 + 4)).filter((quad) => quad.every((corner) => corner.u <= 1));
};

test('tunnelGeometry_motorwayHillPortal_hasAFrameStandingOutOfTheFace', () => {
  assert.equal(motorwayPortal.cls, 'hill');
  const reach = hoodReach(motorwayPortal);
  assert.ok(reach > 0, `no room for a frame: face ${motorwayPortal.face}, front ${motorwayPortal.front}`);
  const frame = frameOf(motorwayParts);
  assert.ok(frame.length > 0, 'no frame was drawn');
  const ds = frame.map((mark) => toLocal(motorwayPortal, mark.x, mark.z).d);
  assert.ok(Math.abs(Math.min(...ds) - (motorwayPortal.face + TUBE.jamb - reach)) < 1e-6, `the frame reaches out to ${Math.min(...ds)}`);
  assert.ok(Math.max(...ds) <= motorwayPortal.face + TUBE.jamb + 1e-6, 'the frame reaches into the hill');
  // cut back along the slope: its crown stands out less than its feet
  const crown = Math.max(...frame.map((mark) => mark.y));
  const crownOut = Math.min(...frame.filter((mark) => mark.y > crown - 0.01).map((mark) => toLocal(motorwayPortal, mark.x, mark.z).d));
  assert.ok(crownOut > Math.min(...ds) + 1, `the crown stands out to ${crownOut}`);
});

test('tunnelGeometry_motorwayHillPortal_frameTakesNothingOfTheOpening', () => {
  const [lo, hi] = motorwayPortal.openings[0];
  for (const mark of frameOf(motorwayParts)) {
    const { lat } = toLocal(motorwayPortal, mark.x, mark.z);
    const inTheLanes = lat > lo + 0.8 && lat < hi - 0.8 && mark.y < motorwayPortal.floor + 4;
    assert.ok(!inTheLanes, `the frame stands in the opening at lat ${lat}, y ${mark.y}`);
    assert.ok(lat <= lo + 1e-6 || lat >= hi - 1e-6 || mark.y > motorwayPortal.floor + 3, `the frame's leg stands in the carriageway at lat ${lat}, y ${mark.y}`);
  }
});

test('tunnelGeometry_streetHillPortal_getsNoFrameAndNoSignals', () => {
  const parts = partsOf([STREET], SLOPE);
  assert.deepEqual(frameOf(parts), []);
  assert.deepEqual(platesOf(parts), []);
});

test('tunnelGeometry_motorwayEntry_hasALaneSignalOverEveryLane_facingTheRoad', () => {
  const plates = platesOf(motorwayParts);
  assert.equal(plates.length, 3);
  const lats = plates.map((quad) => quad.reduce((sum, corner) => sum + toLocal(motorwayPortal, corner.x, corner.z).lat, 0) / 4).sort((a, b) => a - b);
  signalLats(-5.5, 5.5).forEach((lat, k) => assert.ok(Math.abs(lats[k] - lat) < 1e-6, `plate ${k} at ${lats[k]}`));
  for (const quad of plates) {
    for (const corner of quad) {
      const { d } = toLocal(motorwayPortal, corner.x, corner.z);
      assert.ok(Math.abs(d - (motorwayPortal.face - LINING.signal.out)) < 1e-6, `a plate at d = ${d}`);
      assert.ok(corner.y >= motorwayPortal.floor + 4.2 && corner.y <= motorwayPortal.crown, `a plate corner at ${corner.y}`);
    }
    // the arrow's head is at v = 0: the lower corners carry it
    const low = Math.min(...quad.map((corner) => corner.y));
    for (const corner of quad) assert.equal(corner.v, corner.y === low ? 0 : 1);
    // wound to face out of the hill, towards -x here
    const [a, b, c] = quad;
    const normalX = (b.y - a.y) * (c.z - a.z) - (b.z - a.z) * (c.y - a.y);
    assert.ok(normalX < 0, 'the plate faces into the hill');
  }
});

test('tunnelGeometry_motorwayExit_getsNoLaneSignal', () => {
  // the same tube drawn the other way round: its portal is now its last end, the one the traffic comes out of
  const exit = [{ ...MOTORWAY, pts: [[100, 0, 10], [0, 0, 10]], portals: ['edge', true] }];
  const parts = partsOf(exit, SLOPE);
  assert.deepEqual(platesOf(parts), []);
  assert.ok(frameOf(parts).length > 0, 'an exit keeps its frame');
});

test('tunnelGeometry_lightStrips_areMarkedAsLamps', () => {
  const { lights } = partsOf([STREET], DEEP);
  assert.equal(lights.uvs.length, (lights.positions.length / 3) * 2);
  assert.ok(lights.uvs.length > 0);
  for (let k = 0; k < lights.uvs.length; k += 2) assert.ok(lights.uvs[k] > 1, `a strip's u is ${lights.uvs[k]}`);
});

test('tunnelParts_trim_isDrawnWithTheLiningsMaterial_andIsTheOnlyNewMesh', () => {
  const keys = (name) => {
    const seen = [];
    PARTS.find((part) => part.name === name).material({ get: (key) => { seen.push(key); return {}; } }, {});
    return seen;
  };
  assert.deepEqual(keys('tunnel-trim'), keys('tunnel-shell'));
  assert.deepEqual(PARTS.map((part) => part.name), ['tunnel-apron', 'tunnel-floor', 'tunnel-shell', 'tunnel-portals', 'tunnel-trim', 'tunnel-lights', 'tunnel-voids']);
  assert.ok(quadCount(motorwayParts.trim) > 0);
});

test('tunnelGeometry_lining_sideWallsAndCeilingFaceIntoTheTube', () => {
  // the material draws the back of the lining as bare concrete: what is wound to face out would show that inside the tube
  const { walls } = partsOf([STREET], DEEP);
  const all = marks(walls);
  for (let t = 0; t < walls.indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => all[walls.indices[t + k]]);
    if (a.surface === SURFACE.closing) continue;
    const normal = [(b.y - a.y) * (c.z - a.z) - (b.z - a.z) * (c.y - a.y), (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z),
      (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)];
    if (a.surface === SURFACE.ceiling) assert.ok(normal[1] < 0, 'a ceiling quad faces up');
    else assert.ok(normal[2] * a.z < 0, `the wall at z = ${a.z} faces out of the tube`);
  }
});
