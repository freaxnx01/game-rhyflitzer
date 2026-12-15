// PoC Zürich (#1590/#1940): the surfaces of a tunnel -- a road tube's floor ribbon, its lining (ceiling, side walls, light strips),
// the wall of every portal, the apron of a hill portal's cutting, the wall that closes an end the frame box cut off, and the black
// void behind a rail portal. Pure geometry, no three.js: the plain positions/indices the tile stage turns into meshes.
// The portals come from buildPortals over a synthetic hill, the same way the tool bakes data/portals.json.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CEILING, MOUTH, SLAB, createTunnelIndex } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { PORTAL, buildPortals, toWorld, toLocal } from '../poc/webgpu-zuerich/js/zuerich-portals.js';
import { tunnelGeometry, TUBE, PARTS } from '../poc/webgpu-zuerich/js/zuerich-tunnel-mesh.js';
import { pointInRing } from '../poc/webgpu-zuerich/js/zuerich-geom.js';

// A straight tube along x, rising 2 m over its 100 m, with a portal at each end; the box holds all of it.
const ROAD = Object.freeze({ id: 1, kind: 'road', name: 'A', cls: '4m Strasse', w: 7, pts: [[0, 0, 10], [100, 0, 12]], portals: [true, true] });
const RAIL = Object.freeze({ ...ROAD, kind: 'rail', name: 'B', cls: 'Normalspur', w: 5 });
const BOX = Object.freeze({ x0: -50, z0: -50, x1: 150, z1: 50 });
// Terrain over the tube's floor but less than KEEP.road m over it: the ground is cut away along the whole tube, so it stands in
// the open with its full ceiling and both mouths are open portals (#1984).
const HILL = () => 14;
const floorAt = (x) => 10 + 0.02 * Math.min(Math.max(x, 0), 100);
const halfWidth = ROAD.w / 2;

// The hill the Ulmbergtunnel's west portal stands in, in miniature: flat at 10 m west of x = 0, rising 1:1 east of it, with two
// carriageways 5.6 m apart running east into it. buildPortals makes one hill portal of their two mouths.
const TWIN = [
  { ...ROAD, id: 1, name: 'U', pts: [[0, 0, 10], [100, 0, 10]], portals: [true, 'edge'] },
  { ...ROAD, id: 2, name: 'U', pts: [[0, 5.6, 10], [100, 5.6, 10]], portals: [true, 'edge'] }
];
const SLOPE = (x) => 10 + Math.max(0, x);

const indexOf = (tunnels, heightAt = null) =>
  createTunnelIndex(tunnels, heightAt === null ? [] : buildPortals(tunnels, heightAt));
const partsOf = (tunnels, heightAt) => tunnelGeometry(indexOf(tunnels, heightAt), BOX, heightAt);

const vertices = ({ positions }) => Array.from({ length: positions.length / 3 }, (_, k) => positions.slice(k * 3, k * 3 + 3));

function centroids({ positions, indices }) {
  const out = [];
  for (let t = 0; t < indices.length; t += 3) {
    const corners = [0, 1, 2].map((k) => indices[t + k] * 3);
    const mean = (offset) => corners.reduce((sum, at) => sum + positions[at + offset], 0) / 3;
    out.push([mean(0), mean(1), mean(2)]);
  }
  return out;
}

const triangles = (parts) => Object.values(parts).reduce((sum, part) => sum + part.indices.length / 3, 0);

// #1983: the floor inside a tube is sheltered from the rain -- its own cache key, so it never shares the apron's material
// (which still follows the HUD's wetness, in front of the portal where the weather actually reaches it).
test('tunnelParts_floor_usesTheShelteredFloorMaterial', () => {
  const keys = [];
  const materials = { get: (key) => { keys.push(key); return {}; } };
  PARTS.find((part) => part.name === 'tunnel-floor').material(materials, {});
  assert.deepEqual(keys, ['tunnel/floor']);
});

test('tunnelGeometry_roadTube_floorLiesOnTheTunnelFloorAndReachesOutOfBothPortals', () => {
  const { floor } = partsOf([ROAD], HILL);
  const xs = vertices(floor).map(([x]) => x);
  assert.ok(Math.abs(Math.min(...xs) + MOUTH) < 1e-6, `starts at ${Math.min(...xs)}`);
  assert.ok(Math.abs(Math.max(...xs) - (100 + MOUTH)) < 1e-6, `ends at ${Math.max(...xs)}`);
  for (const [x, y] of vertices(floor)) assert.ok(Math.abs(y - (floorAt(x) + TUBE.lift)) < 1e-6, `y ${y} at x ${x}`);
});

test('tunnelGeometry_roadTube_hasACeilingSideWallsAndALightStripEveryTwelveMetres', () => {
  const { walls, lights } = partsOf([ROAD], HILL);
  const ys = vertices(walls).map(([, y]) => y);
  assert.ok(Math.abs(Math.min(...ys) - 10) < 1e-6, `lowest ${Math.min(...ys)}`);
  assert.ok(Math.abs(Math.max(...ys) - (12 + CEILING.road)) < 1e-6, `highest ${Math.max(...ys)}`);
  // both sides stand at the edge of the carriageway
  const zs = vertices(walls).map(([, , z]) => z);
  assert.ok(Math.abs(Math.min(...zs) + halfWidth) < 1e-6 && Math.abs(Math.max(...zs) - halfWidth) < 1e-6, `${Math.min(...zs)} .. ${Math.max(...zs)}`);
  assert.equal(lights.indices.length / 6, Math.floor(100 / TUBE.light.spacing) + 1);
  for (const [, y, z] of centroids(lights)) {
    assert.ok(Math.abs(z) < halfWidth, `strip ${z} m off the axis`);
    assert.ok(y > 10 + CEILING.road - TUBE.light.drop - 1e-6, `strip at ${y}, not under the ceiling`);
  }
});

test('tunnelGeometry_openPortal_wallStandsOverTheMouthAndLeavesTheTubeOpen', () => {
  const index = indexOf([ROAD], HILL);
  const { portals } = tunnelGeometry(index, BOX);
  for (const portal of index.portals) {
    assert.equal(portal.cls, 'open');
    const mouth = portal.origin[0];
    const wall = centroids(portals).filter(([x]) => Math.abs(x - mouth) < 1e-6);
    assert.ok(wall.length > 0, `no wall at the mouth x = ${mouth}`);
    const top = Math.max(...vertices(portals).filter(([x]) => Math.abs(x - mouth) < 1e-6).map(([, y]) => y));
    // the ground over the mouth is cut away down to the tube here, so the ceiling is what the wall has to reach over
    assert.ok(Math.abs(top - portal.top) < 1e-6 && portal.top > HILL(), `top ${top}, baked ${portal.top}`);
    // the opening is the tube's width: under the arch's springing line nothing stands between the carriageway's edges
    const low = wall.filter(([, y]) => y < portal.crown - TUBE.portal.arch);
    assert.ok(Math.min(...low.map(([, , z]) => Math.abs(z))) >= halfWidth, 'the wall reaches into the opening');
    assert.ok(Math.min(...low.map(([, , z]) => Math.abs(z))) <= halfWidth + TUBE.portal.side, 'the wall misses the opening');
  }
});

test('tunnelGeometry_railTube_isAPortalWithABlackVoid_withoutATube', () => {
  const parts = partsOf([RAIL], HILL);
  for (const key of ['floor', 'apron', 'walls', 'lights']) assert.equal(parts[key].indices.length, 0, `rail got ${key}`);
  assert.ok(parts.portals.indices.length > 0);
  assert.equal(parts.voids.indices.length / 6, 2);
  // one void plane per opening, TUBE.voidDepth m behind each mouth, as high as the rail ceiling over its own mouth
  const xs = vertices(parts.voids).map(([x]) => x);
  assert.ok(Math.abs(Math.min(...xs) - TUBE.voidDepth) < 1e-6, `nearest void plane at ${Math.min(...xs)}`);
  assert.ok(Math.abs(Math.max(...xs) - (100 - TUBE.voidDepth)) < 1e-6, `farthest void plane at ${Math.max(...xs)}`);
  const ys = vertices(parts.voids).map(([, y]) => y);
  assert.ok(Math.abs(Math.max(...ys) - (floorAt(100) + CEILING.rail)) < 1e-6, `top ${Math.max(...ys)}`);
});

test('tunnelGeometry_edgeEnd_isClosedByAWallAcrossTheTube', () => {
  const { walls } = partsOf([{ ...ROAD, portals: [true, 'edge'] }], HILL);
  const across = (mouth) => centroids(walls).filter(([x, , z]) => Math.abs(x - mouth) < 1e-6 && Math.abs(z) < halfWidth);
  assert.ok(across(100).length > 0, 'the clipped end stands open');
  assert.deepEqual(across(0), [], 'the portal end is walled up');
});

test('tunnelGeometry_pieceBeyondTheBoxReach_isLeftToTheNeighbourTile', () => {
  // the tube's body reaches w/2 past its axis, so that much and TUBE.reach past the box edge still belongs to this tile; its
  // portal's wall reaches a pier and TUBE.portal.side further, and past that nothing of the tunnel is this tile's work
  const beside = { ...ROAD, pts: ROAD.pts.map(([x, , y]) => [x, BOX.z1 + TUBE.reach + halfWidth - 1, y]) };
  const away = { ...ROAD, pts: ROAD.pts.map(([x, , y]) => [x, BOX.z1 + TUBE.reach + halfWidth + PORTAL.pier + TUBE.portal.side + 1, y]) };
  assert.ok(triangles(partsOf([beside], HILL)) > 0);
  assert.equal(triangles(partsOf([away], HILL)), 0);
});

// ---- #1940: the hill portal of a twin tube ----

const twinIndex = indexOf(TWIN, SLOPE);
const twinPortal = twinIndex.portals[0];
const twinParts = tunnelGeometry(twinIndex, BOX);

test('tunnelGeometry_twinHillPortal_hasOneHeadWallPlaneAtTheFace', () => {
  assert.equal(twinIndex.portals.length, 1);
  assert.equal(twinPortal.cls, 'hill');
  // every head wall column stands on the face; the coping is the only thing reaching behind it
  const face = vertices(twinParts.portals).filter(([x]) => Math.abs(x - twinPortal.face) < 1e-6);
  assert.ok(face.length > 0, 'no wall on the face');
  const behind = vertices(twinParts.portals).filter(([x]) => x > twinPortal.face + PORTAL.copingDepth + 1e-6);
  assert.deepEqual(behind, [], 'the wall reaches further into the hill than its coping');
});

test('tunnelGeometry_twinHillPortal_leavesOneOpeningUnderTheArchWithNoPierInIt', () => {
  const [lo, hi] = twinPortal.openings[0];
  const edges = [lo, hi].map((lat) => toWorld(twinPortal, twinPortal.face, lat)[1]).sort((a, b) => a - b);
  const arch = twinPortal.crown - TUBE.portal.arch;
  const inOpening = centroids(twinParts.portals)
    .filter(([x, y, z]) => Math.abs(x - twinPortal.face) < 1e-6 && y < arch && z > edges[0] + 1e-6 && z < edges[1] - 1e-6);
  assert.deepEqual(inOpening, [], `${inOpening.length} wall triangles stand in the opening`);
  assert.ok(hi - lo > 12, `the opening is only ${hi - lo} m wide`);
});

// The triangles of a part with their plan normal (x, z): which way a wall faces. A mesh is drawn one-sided, so a wall wound the
// wrong way round is simply not there from the road.
function facings({ positions, indices }) {
  const out = [];
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => Array.from(positions.slice(indices[t + k] * 3, indices[t + k] * 3 + 3)));
    const [e, f] = [[b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]];
    out.push({ corners: [a, b, c], normal: [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]] });
  }
  return out;
}

test('tunnelGeometry_twinHillPortal_headWallFacesOutOfTheHill', () => {
  const [ux, uz] = twinPortal.out;
  const onFace = facings(twinParts.portals).filter(({ corners }) => corners.every(([x]) => Math.abs(x - twinPortal.face) < 1e-6));
  assert.ok(onFace.length > 0, 'no wall on the face');
  for (const { normal, corners } of onFace) {
    assert.ok(normal[0] * ux + normal[2] * uz > 0, `a head wall triangle at ${corners[0]} faces into the hill`);
  }
});

test('tunnelGeometry_twinHillPortal_wingWallsFaceTheCutting', () => {
  const centre = twinPortal.ring.reduce(([sx, sz], [x, z]) => [sx + x / 4, sz + z / 4], [0, 0]);
  const onWing = (x, z) => twinPortal.wings.some((wing) => wing.some(([wx, wz]) => Math.abs(wx - x) < 1e-6 && Math.abs(wz - z) < 1e-6));
  const upright = facings(twinParts.portals)
    .filter(({ corners, normal }) => Math.abs(normal[1]) < 1e-9 && corners.every(([x, , z]) => onWing(x, z)));
  assert.ok(upright.length > 0, 'no wing wall');
  for (const { normal, corners } of upright) {
    const towards = (centre[0] - corners[0][0]) * normal[0] + (centre[1] - corners[0][2]) * normal[2];
    assert.ok(towards > 0, `a wing wall triangle at ${corners[0]} faces away from the cutting`);
  }
});

test('tunnelGeometry_openPortal_wallFacesOutOfTheTunnel', () => {
  const index = indexOf([ROAD], HILL);
  const walls = facings(tunnelGeometry(index, BOX).portals);
  for (const portal of index.portals) {
    const here = walls.filter(({ corners }) => corners.every(([x]) => Math.abs(x - portal.origin[0]) < 1e-6));
    assert.ok(here.length > 0, `no wall at portal ${portal.id}`);
    for (const { normal } of here) assert.ok(normal[0] * portal.out[0] + normal[2] * portal.out[1] > 0, `portal ${portal.id} faces into its tube`);
  }
});

test('tunnelGeometry_twinHillPortal_laneRiserFacesTheLowerLane', () => {
  // the Ulmbergtunnel's carriageways lie up to a metre apart in height: the step between their lanes is seen from the lower one
  for (const floors of [[10, 11], [11, 10]]) {
    const tubes = TWIN.map((tube, k) => ({ ...tube, pts: tube.pts.map(([x, z]) => [x, z, floors[k]]) }));
    const index = indexOf(tubes, SLOPE);
    const [portal] = index.portals;
    const [low, high] = [...portal.ends].sort((a, b) => a.floor - b.floor);
    const between = toWorld(portal, 0, (low.lat + high.lat) / 2)[1];
    const steps = facings(tunnelGeometry(index, BOX).portals).filter(({ corners }) => corners.every(([, , z]) => Math.abs(z - between) < 1e-6));
    assert.equal(steps.length, 2, `floors ${floors}: ${steps.length} riser triangles`);
    const [, towardsLow] = toWorld(portal, 0, low.lat - high.lat).map((v, k) => v - portal.origin[k]);
    for (const { normal } of steps) assert.ok(normal[2] * towardsLow > 0, `floors ${floors}: the riser faces the higher lane`);
  }
});

test('tunnelGeometry_hillPortal_sillFacesWhereItIsSeenFrom', () => {
  // ground over the apron at the front of the cutting: the step is seen from the cutting; an apron standing proud: from the road
  for (const [floor, ground, seenFrom] of [[10, 12, -1], [11, 10, 1]]) {
    const tubes = TWIN.map((tube) => ({ ...tube, pts: tube.pts.map(([x, z]) => [x, z, floor]) }));
    const index = indexOf(tubes, (x) => ground + Math.max(0, x));
    const [portal] = index.portals;
    assert.equal(portal.cls, 'hill');
    const sill = facings(tunnelGeometry(index, BOX).portals)
      .filter(({ corners }) => corners.every(([x]) => Math.abs(x - toWorld(portal, portal.front, 0)[0]) < 1e-6));
    assert.ok(sill.length > 0, `floor ${floor}, ground ${ground}: no sill`);
    for (const { normal } of sill) {
      assert.ok((normal[0] * portal.out[0] + normal[2] * portal.out[1]) * seenFrom > 0, `floor ${floor}, ground ${ground}: the sill faces the wrong way`);
    }
  }
});

// Two carriageways that run together behind their portal: neither runs square to it, as at the Ulmbergtunnel.
const CONVERGING = [TWIN[0], { ...TWIN[1], pts: [[0, 5.6, 10], [100, -5, 10]] }];

// The lining triangles standing in the plane just behind a hill portal's face, as the lateral spans they cover.
function jambSpans(parts, portal) {
  const local = (corner) => toLocal(portal, corner[0], corner[2]);
  return facings(parts.walls)
    .filter(({ corners }) => corners.every((corner) => Math.abs(local(corner).d - (portal.face + TUBE.jamb)) < 1e-4))
    .map(({ corners }) => [Math.min(...corners.map((corner) => local(corner).lat)), Math.max(...corners.map((corner) => local(corner).lat))]);
}

test('tunnelGeometry_twinHillPortal_parallelTubesFillTheOpeningAndNeedNoJamb', () => {
  assert.deepEqual(jambSpans(twinParts, twinPortal), []);
});

test('tunnelGeometry_hillPortal_closesTheOpeningWhereNoTubeStandsBehindIt', () => {
  // the opening is as wide as the mouths, but tubes that do not run square to the portal stand narrower at the face: beside them
  // the road looked past the lining into the inside of the hill (a bright sliver at either edge of the Ulmbergtunnel's openings)
  const index = indexOf(CONVERGING, SLOPE);
  const [portal] = index.portals;
  assert.equal(portal.cls, 'hill');
  assert.equal(portal.openings.length, 1);
  const spans = jambSpans(tunnelGeometry(index, BOX), portal);
  const [lo, hi] = portal.openings[0];
  let open = 0;
  for (let lat = lo + 0.1; lat < hi - 0.1; lat += 0.1) {
    if (index.at(...toWorld(portal, portal.face + TUBE.jamb, lat))) continue;
    open++;
    assert.ok(spans.some(([from, to]) => lat >= from && lat <= to), `the opening is open to the hill at lat ${lat}`);
  }
  assert.ok(open > 0, 'the tubes fill the opening: the test has nothing to show');
  // a jamb at the edge of the opening laps behind the head wall: flush with the edge, a look across the opening slips past it
  const [first, last] = [Math.min(...spans.map(([from]) => from)), Math.max(...spans.map(([, to]) => to))];
  assert.ok(first <= lo - TUBE.jambLap + 1e-4 && last >= hi + TUBE.jambLap - 1e-4, `the jambs reach from ${first} to ${last}, the opening from ${lo} to ${hi}`);
  assert.ok(TUBE.jambLap >= 0.2 && TUBE.jambLap < PORTAL.pier, `lap ${TUBE.jambLap}`);
});

test('tunnelGeometry_hillPortal_liningOfASkewTubeStartsInTheFacePlaneOnBothSides', () => {
  // a tube that does not run square to its portal: cut square to its own axis, one side of the lining stood out of the head wall
  // into the sun and the other started behind it, leaving a wedge one looked through into the inside of the hill
  const index = indexOf(CONVERGING, SLOPE);
  const [portal] = index.portals;
  assert.equal(portal.cls, 'hill');
  const { walls } = tunnelGeometry(index, BOX);
  const local = vertices(walls).map(([x, , z]) => toLocal(portal, x, z));
  const inFront = local.filter(({ d }) => d < portal.face - 1e-3);
  assert.deepEqual(inFront, [], 'lining stands out of the head wall');
  const onFace = local.filter(({ d }) => Math.abs(d - portal.face) < 1e-3).map(({ lat }) => lat).sort((p, q) => p - q);
  // both tubes' ceilings meet the face plane with both their corners: four points, the two tubes' full widths
  const [lo, hi] = portal.openings[0];
  assert.ok(onFace.length >= 4, `${onFace.length} lining points on the face`);
  assert.ok(onFace[0] < lo + 1 && onFace[onFace.length - 1] > hi - 1, `the lining meets the face from ${onFace[0]} to ${onFace[onFace.length - 1]} only`);
});

test('tunnelGeometry_hillPortal_lintelClosesTheGapOverALowerCarriageway', () => {
  // the arch is drawn at the crown of the highest carriageway; a lower one's ceiling ends short of it (Ulmberg east: 1.1 m), and
  // through that gap one looked up into the inside of the hill
  const stepped = TWIN.map((tube, k) => ({ ...tube, pts: tube.pts.map(([x, z]) => [x, z, 10 + k]) }));
  const index = indexOf(stepped, SLOPE);
  const [portal] = index.portals;
  const low = portal.ends.find((end) => end.floor === 10);
  const local = (corner) => toLocal(portal, corner[0], corner[2]);
  const over = facings(tunnelGeometry(index, BOX).walls)
    .filter(({ corners }) => corners.every((corner) => Math.abs(local(corner).d - (portal.face + TUBE.jamb)) < 1e-4))
    .filter(({ corners }) => Math.min(...corners.map((corner) => local(corner).lat)) <= low.lat
      && Math.max(...corners.map((corner) => local(corner).lat)) >= low.lat);
  assert.ok(over.length > 0, 'nothing closes the gap over the lower carriageway');
  const ys = over.flatMap(({ corners }) => corners.map(([, y]) => y));
  assert.ok(Math.min(...ys) <= 10 + CEILING.road && Math.max(...ys) >= portal.crown, `the lintel spans ${Math.min(...ys)} .. ${Math.max(...ys)}`);
});

test('tunnelGeometry_deadEndStubBesideATube_endWallReachesTheTubeBesideIt', () => {
  // the Ulmbergtunnel's ramp stubs end in the hill 0.4 m beside the main carriageway: between the stub's end wall and the main
  // tube's side wall one looked through the stub into the inside of the hill
  const gap = 0.4;
  const stub = { ...TWIN[0], id: 2, pts: [[0, ROAD.w + gap, 10], [12, ROAD.w + gap, 10]], portals: [true, true] };
  const index = indexOf([TWIN[0], stub], SLOPE);
  assert.deepEqual(index.portals.map((portal) => portal.cls), ['hill', 'buried']);
  const across = facings(tunnelGeometry(index, BOX).walls).filter(({ corners }) => corners.every(([x]) => Math.abs(x - 12) < 1e-6));
  assert.equal(across.length, 2, 'the stub has no end wall');
  const zs = across.flatMap(({ corners }) => corners.map(([, , z]) => z));
  assert.ok(Math.min(...zs) <= halfWidth + 0.1 + 1e-6, `the end wall stops at ${Math.min(...zs)}, the tube beside it at ${halfWidth}`);
  assert.ok(Math.min(...zs) > halfWidth - 0.2, `the end wall stands ${halfWidth - Math.min(...zs)} m into the carriageway beside it`);
  assert.ok(Math.abs(Math.max(...zs) - (ROAD.w + gap + halfWidth)) < 1e-6, `the far side moved to ${Math.max(...zs)}`);
});

test('tunnelGeometry_twinHillPortal_wallTopFollowsTheBakedLine', () => {
  for (const [lat, y] of twinPortal.top) {
    const [x, z] = toWorld(twinPortal, twinPortal.face, lat);
    const here = vertices(twinParts.portals).filter(([vx, , vz]) => Math.abs(vx - x) < 1e-6 && Math.abs(vz - z) < 1e-6);
    assert.ok(here.length > 0, `no wall vertex at lat ${lat}`);
    assert.ok(Math.abs(Math.max(...here.map(([, vy]) => vy)) - y) < 1e-6, `top at lat ${lat} is ${Math.max(...here.map(([, vy]) => vy))}, baked ${y}`);
  }
});

test('tunnelGeometry_twinHillPortal_wingWallsReachTheBakedHeights', () => {
  for (const wing of twinPortal.wings) {
    for (const [x, z, floor, top] of wing) {
      const here = vertices(twinParts.portals).filter(([vx, , vz]) => Math.abs(vx - x) < 1e-6 && Math.abs(vz - z) < 1e-6);
      assert.ok(here.length > 0, `no wing vertex at (${x}, ${z})`);
      const ys = here.map(([, vy]) => vy);
      assert.ok(Math.abs(Math.max(...ys) - top) < 1e-6, `wing top ${Math.max(...ys)}, baked ${top}`);
      assert.ok(Math.abs(Math.min(...ys) - (floor - TUBE.skirt)) < 1e-6, `wing foot ${Math.min(...ys)}, floor ${floor}`);
    }
  }
});

test('tunnelGeometry_twinHillPortal_apronCoversTheCuttingAtTheLaneFloors', () => {
  assert.ok(twinParts.apron.indices.length > 0, 'the cutting has no apron');
  const floors = new Set(twinPortal.ends.map((end) => end.floor));
  for (const [x, y] of vertices(twinParts.apron)) {
    assert.ok(floors.has(y), `apron vertex at y ${y}, lane floors ${[...floors]}`);
    assert.ok(x >= twinPortal.front - 1e-6 && x <= twinPortal.face + 1e-6, `apron vertex at x ${x}, cutting ${twinPortal.front} .. ${twinPortal.face}`);
  }
});

test('tunnelGeometry_twinHillPortal_drawsNoLiningBetweenTheMouthAndTheFace', () => {
  for (const [x] of vertices(twinParts.walls)) {
    assert.ok(x >= twinPortal.face - 1e-6, `lining at x ${x}, in front of the face at ${twinPortal.face}`);
  }
});

test('tunnelGeometry_twinTube_hasNoSideWallBetweenTheTwoCarriageways', () => {
  // the two axes lie at z = 0 and z = 5.6 and the tubes are 7 m wide, so the inner walls would stand at z = 3.5 and z = 2.1 --
  // a side wall is a triangle whose three corners share one z, which tells it from the ceiling spanning the whole width
  const standing = (z) => centroids(twinParts.walls).filter(([, , cz]) => Math.abs(cz - z) < 1e-6);
  for (const inner of [3.5, 2.1]) assert.deepEqual(standing(inner), [], `a wall stands at z = ${inner}, in the other carriageway`);
  for (const outer of [-3.5, 9.1]) assert.ok(standing(outer).length > 0, `no wall at z = ${outer}`);
});

test('tunnelGeometry_buriedEnd_getsNoPortalWall', () => {
  const index = indexOf([{ ...ROAD, portals: [true, 'edge'] }], () => 40);
  assert.equal(index.portals[0].cls, 'buried');
  const parts = tunnelGeometry(index, BOX);
  assert.equal(parts.portals.indices.length, 0, 'a mouth inside the hill got a portal wall');
  assert.ok(parts.walls.indices.length > 0, 'the tube itself is still lined');
});

test('tunnelGeometry_buriedEnd_isClosedByTheLining', () => {
  // the hill is drawn as a surface, not as a solid: a tube left open where the hill has swallowed its mouth shows the inside of
  // the hill and the city beyond it (the Ulmbergtunnel's ramp stubs, seen through the east portal)
  const level = { ...ROAD, pts: [[0, 0, 10], [100, 0, 10]], portals: [true, true] };
  const index = indexOf([level], () => 40);
  assert.deepEqual(index.portals.map((portal) => portal.cls), ['buried', 'buried']);
  const { walls } = tunnelGeometry(index, BOX);
  for (const mouth of [0, 100]) {
    const across = facings(walls).filter(({ corners }) => corners.every(([x]) => Math.abs(x - mouth) < 1e-6));
    assert.equal(across.length, 2, `the end at x = ${mouth} is open`);
    const zs = across.flatMap(({ corners }) => corners.map(([, , z]) => z));
    assert.ok(Math.abs(Math.min(...zs) + halfWidth) < 1e-6 && Math.abs(Math.max(...zs) - halfWidth) < 1e-6, `${Math.min(...zs)} .. ${Math.max(...zs)}`);
  }
});

test('tunnelGeometry_liningDepth_isZeroAtTheFaceAndGrowsInwards', () => {
  const { walls } = twinParts;
  assert.equal(walls.depth.length, walls.positions.length / 3);
  const atFace = vertices(walls).map(([x], k) => [x, walls.depth[k]]).filter(([x]) => Math.abs(x - twinPortal.face) < 1e-6);
  assert.ok(atFace.length > 0 && atFace.every(([, depth]) => Math.abs(depth) < 1e-6), `depth at the face: ${atFace.map(([, d]) => d)}`);
  const deep = vertices(walls).map(([x], k) => [x, walls.depth[k]]).filter(([x]) => x > twinPortal.face + 20);
  assert.ok(deep.every(([, depth]) => depth > 19), 'the lining does not darken with the distance from the face');
});

test('tunnelGeometry_tubeWithNoDaylight_hasTheDarkestLiningEverywhere', () => {
  const { walls } = partsOf([{ ...ROAD, portals: ['edge', 'edge'] }], HILL);
  assert.deepEqual([...new Set(walls.depth)], [99]);
});

// #1984: a road tube under a street keeps the street over it, so its shell has to stay under the ground -- the clear height drops
// to what fits under the roof slab, and the shell is sampled every TUBE.sample m so a dip between two axis vertices is not stepped
// over. A flat 40 m tube, which has exactly two axis vertices of its own.
const SHALLOW = Object.freeze({ ...ROAD, pts: [[0, 0, 10], [40, 0, 10]] });
const shellOf = (parts) => [...vertices(parts.walls), ...vertices(parts.lights), ...vertices(parts.floor)];

test('tunnelGeometry_groundFiveMetresOverTheFloor_drawsTheShellUnderIt', () => {
  const parts = partsOf([SHALLOW], () => 15);
  assert.ok(parts.lights.indices.length > 0 && parts.walls.indices.length > 0, 'nothing was drawn at all');
  const highest = Math.max(...shellOf(parts).map(([, y]) => y));
  assert.ok(Math.abs(highest - (15 - SLAB)) < 1e-6, `the shell reaches ${highest}, not ${15 - SLAB}`);
});

test('tunnelGeometry_groundDippingBetweenTwoAxisVertices_keepsTheShellUnderIt', () => {
  const dip = (x) => (Math.abs(x - 20) <= 2 ? 15 : 16);
  const parts = partsOf([SHALLOW], dip);
  for (const [x, y] of shellOf(parts)) assert.ok(y <= dip(x) - SLAB + 1e-6, `the shell stands at ${y} over ground ${dip(x)} at x = ${x}`);
  const inTheDip = vertices(parts.walls).filter(([x, y]) => Math.abs(x - 20) <= 2 && Math.abs(y - (15 - SLAB)) < 1e-6);
  assert.ok(inTheDip.length > 0, 'the shell is not sampled inside the dip at all');
});

test('tunnelGeometry_deepGround_keepsTheFullCeiling', () => {
  const tops = vertices(partsOf([ROAD], () => 60).walls).filter(([, y]) => y > 15);
  assert.ok(tops.length > 0, 'no ceiling was drawn');
  for (const [x, y] of tops) assert.ok(Math.abs(y - (floorAt(x) + CEILING.road)) < 1e-6, `the ceiling at x = ${x} is ${y}`);
});

// #2043: a twin tube's two carriageways start 5.66 m apart (one merged opening) and diverge deeper in. Each tube's own ceiling
// quad reaches only its own hw around its own axis, so once the axes pull apart by more than hwA + hwB a strip between the two
// ceilings is left uncovered -- the ground above it is single-sided terrain, culled when seen from below, so the sky shows
// through (the Ulmbergtunnel, where tunnels 64 and 66 pass 7 m apart around 22 m in).
const TWIN_DIVERGE = [
  { ...ROAD, id: 1, name: 'U', pts: [[0, 0, 10], [100, 0, 10]], portals: [true, 'edge'] },
  { ...ROAD, id: 2, name: 'U', pts: [[0, 5.66, 10], [100, 9, 10]], portals: [true, 'edge'] }
];
const divergeIndex = indexOf(TWIN_DIVERGE, SLOPE);
const divergeParts = tunnelGeometry(divergeIndex, BOX);

// A downward-facing triangle of `walls` whose plan footprint holds (x, z): the ceiling that would hide the sky there.
function ceilingCovers(parts, x, z) {
  return facings(parts.walls).some(({ corners, normal }) => normal[1] < -1e-9
    && pointInRing(x, z, corners.map(([cx, , cz]) => [cx, cz])));
}

test('tunnelGeometry_divergingTwinTubes_ceilingBridgesTheGapOnceTheAxesPullApart', () => {
  assert.equal(divergeIndex.portals.length, 1);
  const [tubeA, tubeB] = divergeIndex.tubes;
  let checked = 0;
  for (let x = tubeA.shell[0] + 5; x <= 90; x += 5) {
    const zB = 5.66 + (9 - 5.66) * (x / 100);
    const gap = zB - 3.5 - tubeA.hw;
    if (gap <= 0) continue;
    checked++;
    const mid = zB / 2;
    assert.ok(ceilingCovers(divergeParts, x, mid), `no ceiling over the gap at x = ${x}, z = ${mid}`);
  }
  assert.ok(checked > 0, 'the axes never pull apart within the sampled range: the test has nothing to show');
});

test('tunnelGeometry_divergingTwinTubes_eachTubesOwnCeilingStaysUntouched', () => {
  const [tubeA] = divergeIndex.tubes;
  assert.ok(ceilingCovers(divergeParts, 50, 0), 'tube A lost its own ceiling over its own axis');
});
