// PoC Zürich (#2773): the rule for the street underpasses, on a made-up square -- which ones are taken, where their floor and
// their ramps' walls lie, and that the square over them stays.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildUnderpasses } from '../poc/webgpu-zuerich/js/zuerich-underpasses.js';
import { createTunnelIndex, UNDERPASS } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { createCuttingIndex, wallPoint, CUTTING } from '../poc/webgpu-zuerich/js/zuerich-cuttings.js';
import { gradedHeightAt } from '../poc/webgpu-zuerich/js/zuerich-portal-batter.js';
import { slabOutside } from '../poc/webgpu-zuerich/js/zuerich-walk-mesh.js';

const LATTICE = { x0: -400, z0: -400, step: 4 };
const SQUARE = 10;
const FLOOR = 5;
const SLOPE = 0.08;

// A square at 10 m; a street along x dives to 5 m, runs under it from x = -20 to 20 and climbs back at 8 %.
const rampAt = (x) => Math.min(SQUARE, FLOOR + Math.max(0, Math.abs(x) - 20) * SLOPE);
const exact = (x, z) => (Math.abs(x) > 20 && Math.abs(z) < 5 ? rampAt(x) : SQUARE);
const heightAt = gradedHeightAt((x, z) => exact(x, z), LATTICE, [[1e6, 1e6, 0]]);

const street = (id, pts, more = {}) => ({ id, cls: 'tertiary', w: 7, layer: 0, pts, ...more });
const WEST = street(1, [[-20, 0], [-150, 0]]);
const EAST = street(2, [[20, 0], [150, 0]]);
const axis = (more = {}) => ({ id: 0, kind: 'road', name: 'Quai', cls: '4m Strasse', gallery: false, w: 7,
  pts: [[-20, 0, FLOOR], [20, 0, FLOOR]], portals: [true, true], ...more });
const build = (more = {}) => buildUnderpasses({ axes: [axis()], roads: [WEST, EAST], heightAt, lattice: LATTICE, firstTunnel: 7, firstPortal: 3, ...more });

test('buildUnderpasses_streetUnderASquare_getsATubeTwoPortalsAndFourWalls', () => {
  const built = build();
  assert.deepEqual(built.left, []);
  assert.equal(built.tunnels.length, 1);
  assert.equal(built.tunnels[0].id, 7);
  assert.equal(built.tunnels[0].underpass, true);
  assert.deepEqual(built.portals.map((portal) => [portal.id, portal.cls]), [[3, 'open'], [4, 'open']]);
  assert.deepEqual(built.cuttings.map((cutting) => [cutting.road, cutting.side]).sort(), [[1, -1], [1, 1], [2, -1], [2, 1]]);
});

test('buildUnderpasses_houseOverTheTube_isLeftOut', () => {
  const house = (z) => ({ id: 1, ring: [[-8, z - 6], [8, z - 6], [8, z + 6], [-8, z + 6]] });
  assert.match(build({ buildings: [house(0)] }).left[0].reason, /house stands over it/);
  assert.deepEqual(build({ buildings: [house(20)] }).left, []);
});

test('buildUnderpasses_ramp_fallsFromTheStreetToTheFloorWithoutAStep', () => {
  const index = createCuttingIndex(build().cuttings);
  assert.ok(Math.abs(index.floorAt(20.1, 0) - FLOOR) < 0.1, `floor at the mouth ${index.floorAt(20.1, 0)}`);
  let before = FLOOR;
  let end = 20;
  for (let x = 20.5; index.floorAt(x, 0) !== null; x += 0.5) {
    const floor = index.floorAt(x, 0);
    assert.ok(Math.abs(floor - before) < 0.15, `step of ${(floor - before).toFixed(2)} m at x ${x}`);
    before = floor;
    end = x;
  }
  assert.ok(SQUARE - before < 0.6, `the ramp ends ${(SQUARE - before).toFixed(2)} m under the square at x ${end}`);
});

test('buildUnderpasses_wallAtItsEnd_runsDownToTheStreet', () => {
  for (const cutting of build().cuttings) {
    const [, , floor, top] = cutting.pts[cutting.pts.length - 1];
    assert.ok(Math.abs(top + CUTTING.coping - floor) < 0.02, `${cutting.id}: coping ${(top + CUTTING.coping - floor).toFixed(2)} m over the street`);
  }
});

test('buildUnderpasses_squareOverTheTube_staysAndIsLevelBesideTheRamps', () => {
  const built = build();
  const ground = gradedHeightAt(heightAt, LATTICE, built.portals.flatMap((portal) => portal.batter));
  const tunnels = createTunnelIndex(built.tunnels, built.portals);
  for (let x = -20; x <= 20; x += 2) {
    assert.equal(ground(x, 0), SQUARE, `the square sags to ${ground(x, 0)} at x ${x}`);
    assert.ok(!tunnels.shapesAt(x, 0).some((shape) => shape.drops(x, 0, SQUARE)), `the square is cut open at x ${x}`);
    assert.equal(tunnels.floorAt(x, 0, SQUARE), null, 'a car on the square stands on the square');
    assert.equal(tunnels.floorAt(x * 0.99, 0, FLOOR), FLOOR, 'a car under it on the floor');
  }
  assert.equal(ground(30, 8), SQUARE);
});

test('buildUnderpasses_axisBesideItsStreets_isMovedOntoThem', () => {
  const built = build({ axes: [axis({ pts: [[-20, 3, FLOOR], [20, -2, FLOOR]] })] });
  for (const [, z] of built.tunnels[0].pts) assert.ok(Math.abs(z) < 0.2, `an end lies ${z} m beside its street`);
});

test('buildUnderpasses_houseBesideTheRamp_keepsItsGround', () => {
  const ring = [[24, 4], [34, 4], [34, 10], [24, 10]];
  const walls = build({ buildings: [{ id: 9, ring }] }).cuttings.filter((cutting) => cutting.road === 2);
  for (const wall of walls) {
    wall.pts.forEach(([x], k) => {
      if (x < 24 || x > 34 || wallPoint(wall, k)[1] < 0) return;
      assert.ok(wallPoint(wall, k)[1] < 4, `the wall stands in the house at x ${x}: ${wallPoint(wall, k)}`);
    });
  }
});

test('buildUnderpasses_noStreetAtAMouth_isLeftOutWithTheReason', () => {
  const built = build({ roads: [WEST, { ...EAST, cls: 'footway' }] });
  assert.equal(built.tunnels.length, 0);
  assert.match(built.left[0].reason, /no street/);
});

test('buildUnderpasses_tooLittleGroundOverIt_isLeftOutWithTheReason', () => {
  const floor = SQUARE - UNDERPASS.keep + 0.3;
  const built = build({ axes: [axis({ pts: [[-20, 0, floor], [20, 0, floor]] })] });
  assert.match(built.left[0].reason, /does not cover/);
});

test('buildUnderpasses_streetEndingInTheRamp_isLeftOutWithTheReason', () => {
  const built = build({ roads: [WEST, street(2, [[20, 0], [40, 0]])] });
  assert.match(built.left[0].reason, /does not come up/);
});

test('tunnelIndex_pastAnUnderpassMouth_leavesTheFloorToTheRamp', () => {
  const built = build();
  const tunnels = createTunnelIndex(built.tunnels, built.portals);
  assert.equal(tunnels.floorAt(20.5, 0, FLOOR), null);
  assert.equal(tunnels.floorAt(19.5, 0, FLOOR), FLOOR);
});

test('cuttingIndex_ribbonOfTheRampsOwnStreet_keepsToTheFloorAndAnotherOneToTheBench', () => {
  const index = createCuttingIndex(build().cuttings);
  assert.ok(Math.abs(index.roadAt(18, 0, () => SQUARE, 2) - FLOOR) < 0.05, 'its line runs a step into the mouth');
  assert.equal(index.roadAt(18, 0, () => SQUARE, 99), null, 'a street on the square is none of the ramp\'s business');
});

test('slabOutside_sidewalkOverARamp_isCutAlongTheWallAndKeepsTheBench', () => {
  const index = createCuttingIndex(build().cuttings);
  const ground = (x, z) => index.groundAt(x, z, heightAt) ?? heightAt(x, z);
  const slab = { positions: [24, 0, 2, 28, 0, 2, 28, 0, 9, 24, 0, 9], indices: [0, 2, 1, 0, 3, 2] };
  const out = slabOutside(slab, index.rampRingsIn([24, 2, 28, 9]), ground);
  assert.ok(out.indices.length > 0);
  for (let v = 0; v < out.positions.length; v += 3) {
    assert.ok(out.positions[v + 1] > SQUARE - 0.3, `the sidewalk hangs into the ramp: y ${out.positions[v + 1]}`);
    assert.ok(out.positions[v + 2] >= 3.5 + CUTTING.kerb - 0.01, `a piece lies in the ramp at z ${out.positions[v + 2]}`);
  }
});

test('cuttingIndex_behindAWallInsideTheCarriageway_theOtherSideCutsNothing', () => {
  const index = createCuttingIndex(build({ buildings: [{ id: 9, ring: [[24, 3], [60, 3], [60, 10], [24, 10]] }] }).cuttings);
  for (let x = 30; x <= 54; x += 2) {
    assert.equal(index.floorAt(x, 3.2), null, `the ramp reaches under the house at x ${x}`);
    assert.notEqual(index.floorAt(x, 0), null);
  }
});

// #2834: the Tunnelstrasse: two carriageways 9 m apart, a baked street cutting on the outer side of the first one from the mouth on.
test('buildUnderpasses_bakedCuttingBesideATwin_theStripBetweenTheRampsIsPavedPastTheMouth', () => {
  const trench = (x, z) => (Math.abs(x) > 20 && z > -5 && z < 14 ? rampAt(x) : SQUARE);
  const shifted = (road, id) => ({ ...road, id, pts: road.pts.map(([x]) => [x, 9]) });
  const cutting = { id: '2:-1:0', road: 2, hw: 3.5, side: -1, free: [false, false],
    pts: Array.from({ length: 30 }, (_, k) => [21 + k * 2, 0, rampAt(21 + k * 2), SQUARE]) };
  const built = buildUnderpasses({ axes: [axis(), axis({ id: 1, pts: [[-20, 9, FLOOR], [20, 9, FLOOR]] })], lattice: LATTICE,
    roads: [WEST, EAST, shifted(WEST, 3), shifted(EAST, 4)], heightAt: gradedHeightAt(trench, LATTICE, [[1e6, 1e6, 0]]), cuttings: [cutting] });
  assert.deepEqual(built.left, []);
  const strip = built.cuttings.find((wall) => wall.road === 2 && wall.side === 1);
  assert.ok(strip.pts[strip.pts.length - 1][0] >= 34, `the strip ends at x ${strip.pts[strip.pts.length - 1][0]}`);
  assert.ok(strip.pts.every(([, , floor, top]) => top < floor), 'no wall between the two');
});

// #2837: the joint of a ramp's wall and the baked wall that carries it on is the baked wall's own end. A joint at the next sample, a kerb's
// width out, left the ground between the two walls cut open (the Bändlistrasse).
test('buildUnderpasses_bakedWallThatBeginsBetweenTwoSamples_isMetAtItsOwnEnd', () => {
  const baked = (from, kerb) => ({ id: '2:-1:0', road: 2, hw: 3.5, side: -1, free: [false, true], kerbs: Array(12).fill(kerb),
    pts: Array.from({ length: 12 }, (_, k) => { const x = from + k * 2; return [x, 0, rampAt(x), SQUARE]; }) });
  for (const [from, kerb] of [[21.2, 1.5], [21.2, -0.1], [24.7, 0.3]]) {
    const cutting = baked(from, kerb);
    const ramp = build({ cuttings: [cutting] }).cuttings.find((one) => one.road === 2 && one.side === -1);
    const last = ramp.pts.length - 1;
    assert.deepEqual(ramp.pts[last], cutting.pts[0].map((value) => Math.round(value * 100) / 100));
    const [foot, other] = [wallPoint(ramp, last), wallPoint(cutting, 0)];
    assert.ok(Math.hypot(foot[0] - other[0], foot[1] - other[1]) < 0.02, `${foot} and ${other}`);
  }
});

// #2837: a house 0.4 m past the carriageway's edge pushes the ramp's wall inside it, and the portal opens between the walls only
test('buildUnderpasses_wallInsideTheCarriagewaysEdge_theOpeningEndsAtIt', () => {
  const plain = build().portals;
  assert.deepEqual(plain.map(({ openings, outer }) => [openings, outer]), [[[[-3.5, 3.5]], undefined], [[[-3.5, 3.5]], undefined]]);
  const house = { id: 5, ring: [[19, 3.3], [40, 3.3], [40, 12], [19, 12]] };
  const { portals, cuttings, left } = build({ buildings: [house] });
  assert.deepEqual(left, []);
  const wall = cuttings.find((cutting) => cutting.road === 2 && wallPoint(cutting, 1)[1] > 0);
  const portal = portals.find(({ origin }) => origin[0] > 0);
  const width = portal.openings[0][1] - portal.openings[0][0];
  assert.ok(wallPoint(wall, 0)[1] < 3.5, 'the wall stands inside the edge');
  assert.ok(Math.abs(width - 3.5 - wallPoint(wall, 0)[1]) < 0.05, `${width} m wide`);
  assert.deepEqual(portal.outer, [-3.5, 3.5]);
});
