// PoC Zürich (#1989): a street that lies well below the ground beside it runs in a cutting between retaining walls, not in a
// trench of earth mounds. A road side is a cutting where the bank at hw + 8 m, less the slope that carries on to hw + 16 m,
// reaches CUTTING.rise over at least CUTTING.minLength -- found on the 4 m terrain alone, so a plain hillside gets none.
// Synthetic height functions here; the committed data is checked in poc-zuerich-cuttings-data.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CUTTING, DRIVABLE, buildCuttings, wallPoint, createCuttingIndex } from '../poc/webgpu-zuerich/js/zuerich-cuttings.js';

const ROAD = (id, pts, extra = {}) => ({ id, cls: 'residential', w: 8, pts, ...extra });
const STRAIGHT = [[0, 0], [100, 0]];
const HW = 4;                       // half of w 8: the wall line lies at hw + kerb = 5.5 m
const ROADS = [ROAD(1, STRAIGHT)];

// A flat-floored trench `depth` m deep: the floor reaches 6 m either side of the centre line, so the wall line (5.5 m) stands
// on it and the probe (12 m) and the slope check (20 m) read the ground on top.
const trench = (depth) => (x, z) => (Math.abs(z) <= 6 ? 0 : depth);
const SEVEN = trench(7);

const cuttingsOf = (options) => buildCuttings({ roads: ROADS, buildings: [], heightAt: SEVEN, ...options });
const sideOf = (cuttings, side) => cuttings.filter((cutting) => cutting.side === side);
const spanOf = (cutting) => [cutting.pts[0][0], cutting.pts[cutting.pts.length - 1][0]];
const wallPointsOf = (cutting) => cutting.pts.map((_, k) => wallPoint(cutting, k));

// The distance from (x, z) to the ring's outline.
function ringGap(ring, x, z) {
  let best = Infinity;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[j];
    const ex = ring[i][0] - ax;
    const ez = ring[i][1] - az;
    const span = ex * ex + ez * ez;
    const u = span === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / span));
    best = Math.min(best, Math.hypot(x - (ax + ex * u), z - (az + ez * u)));
  }
  return best;
}

test('buildCuttings_roadInSevenMetreTrench_cuttingOnBothSides', () => {
  const cuttings = cuttingsOf();
  assert.equal(cuttings.length, 2, JSON.stringify(cuttings.map((c) => [c.id, spanOf(c)])));
  assert.deepEqual(cuttings.map((c) => c.side).sort(), [-1, 1]);
  for (const cutting of cuttings) {
    assert.equal(cutting.road, 1);
    assert.equal(cutting.hw, HW);
    assert.equal(cutting.id, `1:${cutting.side}:0`);
    assert.deepEqual(spanOf(cutting), [0, 100]);
    // a cutting that is not on the run-in list keeps the plain top: the ground at the wall on its end samples, full elsewhere
    for (const [k, [x, , floor, top]] of cutting.pts.entries()) {
      assert.ok(Math.abs(floor - 0) < 0.05, `floor ${floor} at x ${x}`);
      const want = k === 0 || k === cutting.pts.length - 1 ? 0 : 7;
      assert.ok(Math.abs(top - want) < 0.05, `top ${top} at x ${x}, want ${want}`);
    }
  }
});

// #2123: the run-in is limited to the cuttings on CUTTING.runInCuttings (the Wasserwerkstrasse one); every other cutting bakes as before.
test('buildCuttings_runInList_onlyListedCuttingsFadeIn', () => {
  assert.deepEqual([...CUTTING.runInCuttings], ['25956729:-1:0']);
  const listed = buildCuttings({ roads: ROADS, buildings: [], heightAt: SEVEN, runInCuttings: ['1:-1:0'] });
  for (const cutting of listed) {
    const faded = cutting.id === '1:-1:0';
    for (const [x, , , top] of cutting.pts) {
      const want = faded ? 7 * Math.min(1, Math.min(x, 100 - x) / CUTTING.runIn) : (x === 0 || x === 100 ? 0 : 7);
      assert.ok(Math.abs(top - want) < 0.05, `${cutting.id}: top ${top} at x ${x}, want ${want.toFixed(2)}`);
    }
  }
});

test('buildCuttings_plainHillside_none', () => {
  // 1:4 up towards +z: the bank at the probe is 3 m, but the ground keeps rising to the slope check, so nothing of it is a wall
  assert.deepEqual(cuttingsOf({ heightAt: (x, z) => z / 4 }), []);
});

test('buildCuttings_bankBelowRise_none', () => {
  assert.deepEqual(cuttingsOf({ heightAt: trench(CUTTING.rise - 0.5) }), []);
});

test('buildCuttings_bankDipsToTwo_continues', () => {
  // 2 m is under `rise` but over `keep`: a run that has started carries on through the dip instead of breaking in two
  const shallow = (x, z) => (Math.abs(z) <= 6 ? 0 : (x >= 40 && x <= 50 ? 2 : 7));
  const cuttings = cuttingsOf({ heightAt: shallow });
  assert.equal(cuttings.length, 2, JSON.stringify(cuttings.map((c) => [c.id, spanOf(c)])));
  for (const cutting of cuttings) assert.deepEqual(spanOf(cutting), [0, 100]);
});

test('buildCuttings_shortRun_dropped', () => {
  // a 10 m deep stretch, under minLength: a wall that short is a modelling accident, not a cutting
  const brief = (x, z) => (Math.abs(z) > 6 && x >= 40 && x <= 50 ? 7 : 0);
  assert.deepEqual(cuttingsOf({ heightAt: brief }), []);
});

test('buildCuttings_sideStreet_splitsTheWall', () => {
  // the side street climbs out of the cutting towards -z: no wall may stand across it, and its ramp keeps the original ground
  const roads = [ROAD(1, STRAIGHT), ROAD(2, [[50, 0], [50, -60]])];
  const cuttings = buildCuttings({ roads, buildings: [], heightAt: SEVEN });
  const facing = sideOf(cuttings, -1);
  assert.equal(facing.length, 2, JSON.stringify(facing.map((c) => [c.id, spanOf(c)])));
  for (const cutting of facing) {
    for (const [x] of wallPointsOf(cutting)) {
      assert.ok(Math.abs(x - 50) > HW + CUTTING.kerb, `wall point at x ${x} stands across the side street`);
    }
  }
  // the far side of the main road is nowhere near the side street, so its wall runs on whole
  assert.equal(sideOf(cuttings, 1).length, 1);
  assert.deepEqual(spanOf(sideOf(cuttings, 1)[0]), [0, 100]);
});

test('buildCuttings_twinCarriageways_noInnerWall', () => {
  // the trench floor reaches past both carriageways: each road is walled on its outer side only
  const roads = [ROAD(1, STRAIGHT), ROAD(2, [[0, 6], [100, 6]])];
  const heightAt = (x, z) => (z >= -6 && z <= 12 ? 0 : 7);
  const cuttings = buildCuttings({ roads, buildings: [], heightAt });
  assert.equal(cuttings.length, 2, JSON.stringify(cuttings.map((c) => [c.id, c.side, spanOf(c)])));
  assert.equal(cuttings.find((c) => c.road === 1).side, -1);
  assert.equal(cuttings.find((c) => c.road === 2).side, 1);
});

test('buildCuttings_twinCarriagewaysInANarrowTrench_dropsTheInnerWall', () => {
  // the ground rises right behind the second carriageway, so the first road's probe reads the bank over it: the wall line would
  // stand in the other carriageway, and the drop rule is all that keeps it out
  const roads = [ROAD(1, STRAIGHT), ROAD(2, [[0, 6], [100, 6]])];
  const heightAt = (x, z) => (z >= -6 && z <= 11 ? 0 : 7);
  const cuttings = buildCuttings({ roads, buildings: [], heightAt });
  assert.deepEqual(cuttings.map((c) => [c.road, c.side]), [[1, -1], [2, 1]],
    JSON.stringify(cuttings.map((c) => [c.id, spanOf(c)])));
});

test('buildCuttings_buildingAtKerb_dropsItsSamples', () => {
  const ring = [[30, 5.5], [60, 5.5], [60, 20], [30, 20]];
  const cuttings = buildCuttings({ roads: ROADS, buildings: [{ ring }], heightAt: SEVEN });
  for (const cutting of sideOf(cuttings, 1)) {
    for (const [x, z] of wallPointsOf(cutting)) {
      assert.ok(ringGap(ring, x, z) >= CUTTING.houseGap, `wall point (${x}, ${z}) is ${ringGap(ring, x, z)} m off the house`);
    }
  }
  assert.ok(sideOf(cuttings, 1).length >= 1);
  assert.equal(sideOf(cuttings, -1).length, 1);
});

test('buildCuttings_ends_fallToTheGround', () => {
  for (const cutting of cuttingsOf()) {
    for (const k of [0, cutting.pts.length - 1]) {
      const [, , floor, top] = cutting.pts[k];
      const [wx, wz] = wallPoint(cutting, k);
      assert.ok(Math.abs(top - Math.max(floor, SEVEN(wx, wz))) < 0.005, `end sample ${k}: top ${top}, floor ${floor}`);
    }
  }
});

// #2123: the ground at a run's end can read below the road's floor there (a dip, a culvert), and the run-in fades towards that
// ground -- the faded top has to hold the floor like every top here does, or the wall renders an inverted quad where it does not.
test('buildCuttings_groundBelowTheFloorAtARunsEnd_topHoldsTheFloor', () => {
  const culvert = (x, z) => (Math.abs(z) <= 6 ? (x <= 8 && Math.abs(z) >= 5 ? -2 : 0) : 7);
  for (const cutting of cuttingsOf({ heightAt: culvert })) {
    for (const [x, , floor, top] of cutting.pts) {
      assert.ok(top >= floor, `top ${top} under the floor ${floor} at x ${x}`);
    }
  }
});

test('buildCuttings_tunnelSamples_skipped', () => {
  // #1940 owns the ground in a tube and in a hill portal's cutting
  const tunnels = { at: (x) => (x >= 40 && x <= 60 ? { floor: 0 } : null), portals: [] };
  for (const cutting of cuttingsOf({ tunnels })) {
    for (const [x] of cutting.pts) assert.ok(x < 40 || x > 60, `sample at x ${x} lies in the tube`);
  }
  // the ring reaches a metre past the stretch asked about: a point exactly on a ring edge may fall either way (pointInRing)
  const portal = { cls: 'hill', ring: [[39, -20], [61, -20], [61, 20], [39, 20]] };
  for (const cutting of cuttingsOf({ tunnels: { at: () => null, portals: [portal] } })) {
    for (const [x] of cutting.pts) assert.ok(x < 40 || x > 60, `sample at x ${x} lies in the portal's cutting`);
  }
});

test('buildCuttings_bridgeRoad_skipped', () => {
  assert.deepEqual(buildCuttings({ roads: [ROAD(1, STRAIGHT, { bridge: true })], buildings: [], heightAt: SEVEN }), []);
  assert.deepEqual(buildCuttings({ roads: [ROAD(1, STRAIGHT, { area: true })], buildings: [], heightAt: SEVEN }), []);
});

test('buildCuttings_undrivableClasses_skipped', () => {
  for (const cls of ['footway', 'path', 'steps', 'cycleway', 'pedestrian']) {
    assert.equal(DRIVABLE.has(cls), false, cls);
    assert.deepEqual(buildCuttings({ roads: [ROAD(1, STRAIGHT, { cls })], buildings: [], heightAt: SEVEN }), [], cls);
  }
  for (const cls of ['motorway', 'motorway_link', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified',
    'residential', 'service', 'living_street']) {
    assert.ok(DRIVABLE.has(cls), cls);
  }
});

// ---- the cutting index (Task 2) ----

const TRENCH_INDEX = createCuttingIndex(cuttingsOf());
const near = (value, want, slack = 0.05) => Math.abs(value - want) < slack;

test('createCuttingIndex_floorAt_insideTheCorridorIsTheFloor', () => {
  assert.ok(near(TRENCH_INDEX.floorAt(50, 3), 0), TRENCH_INDEX.floorAt(50, 3));
  assert.ok(near(TRENCH_INDEX.floorAt(50, -3), 0), TRENCH_INDEX.floorAt(50, -3));
  assert.equal(TRENCH_INDEX.floorAt(50, 9), null);          // past the wall line (hw 4 + kerb 1.5)
  assert.equal(TRENCH_INDEX.floorAt(200, 0), null);
});

test('createCuttingIndex_liftAt_raisesTheGroundFromBehindTheWallOutToTheProbe', () => {
  assert.ok(near(TRENCH_INDEX.liftAt(50, 2, 0), 7), TRENCH_INDEX.liftAt(50, 2, 0));    // inside hw + kerb - 4 = 1.5
  assert.equal(TRENCH_INDEX.liftAt(50, 1, 0), 0);
  assert.ok(near(TRENCH_INDEX.liftAt(50, 10, 3), 7), TRENCH_INDEX.liftAt(50, 10, 3));
  assert.equal(TRENCH_INDEX.liftAt(50, 13, 3), 3);                                     // past hw + probe = 12
  assert.equal(TRENCH_INDEX.liftAt(50, 10, 9), 9);                                     // the ground there already stands higher
});

// #2123: the run-in -- the lift behind a cutting's wall fades in from the ground at a run's first and last sample to full at
// CUTTING.runIn m, never steeper than 0.7 m per m: at the mouth of a cutting the bench used to jump out of the ground within one
// sample, and the clip left shards of it standing (the Milchbuck ramp, between portals 37 and 44).
test('createCuttingIndex_liftAt_fadesInOverTheRunInAtARunsEnds', () => {
  const index = createCuttingIndex(cuttingsOf({ runInCuttings: ['1:-1:0', '1:1:0'] }));
  for (const [x, bound] of [[1, 0.7], [3, 0.7 * 3], [CUTTING.runIn - 1, 0.7 * (CUTTING.runIn - 1)]]) {
    const lift = index.liftAt(x, 2, 0);
    assert.ok(lift <= bound + 0.01, `the lift ${lift.toFixed(2)} m at ${x} m from the run's end is steeper than 0.7 m per m`);
  }
  assert.ok(near(index.liftAt(CUTTING.runIn + 2, 2, 0), 7), `a point past runIn lifts fully (${index.liftAt(CUTTING.runIn + 2, 2, 0)})`);
  assert.ok(near(index.liftAt(100 - CUTTING.runIn - 2, 2, 0), 7), 'the last sample fades out the same way');
});

test('createCuttingIndex_groundAt_isTheFloorInTheCorridorAndTheTopOnTheBench', () => {
  assert.ok(near(TRENCH_INDEX.groundAt(50, 3, SEVEN), 0), TRENCH_INDEX.groundAt(50, 3, SEVEN));
  assert.ok(near(TRENCH_INDEX.groundAt(50, 8, SEVEN), 7), TRENCH_INDEX.groundAt(50, 8, SEVEN));
  assert.equal(TRENCH_INDEX.groundAt(50, 30, SEVEN), null);
});

test('createCuttingIndex_groundAt_onASideStreetIsNull', () => {
  const roads = [ROAD(1, STRAIGHT), ROAD(2, [[50, 0], [50, -60]])];
  const index = createCuttingIndex(buildCuttings({ roads, buildings: [], heightAt: SEVEN }));
  // clear of the junction itself, where the side street still runs inside the main road's own carriageway
  for (const z of [-10, -20, -40]) {
    assert.equal(index.groundAt(50, z, SEVEN), null, `the side street keeps its own ground at z ${z}`);
  }
});

test('createCuttingIndex_wallsNear_isARingJustBehindTheWallLine', () => {
  const rings = TRENCH_INDEX.wallsNear(50, 5, 2);
  assert.ok(rings.length > 0, 'no collision ring beside the wall');
  for (const ring of rings) {
    for (const [, z] of ring) {
      assert.ok(z >= HW + CUTTING.kerb - 1e-6 && z <= HW + CUTTING.kerb + CUTTING.ring + 1e-6, `ring point at z ${z}`);
    }
  }
  assert.deepEqual(TRENCH_INDEX.wallsNear(50, 200, 2), []);
});

test('createCuttingIndex_shapesAt_coversTheCorridorAndNothingElse', () => {
  const shapes = TRENCH_INDEX.shapesAt(50, 3);
  assert.ok(shapes.length > 0);
  for (const shape of shapes) {
    assert.equal(shape.ring.length, 3);
    assert.equal(shape.drops(50, 3, 0), true);
    for (const [, z] of shape.ring) assert.ok(Math.abs(z) <= HW + CUTTING.kerb + 1e-6, `shape point at z ${z}`);
  }
  assert.deepEqual(TRENCH_INDEX.shapesAt(50, 300), []);
});

test('createCuttingIndex_empty_answersNothing', () => {
  const index = createCuttingIndex();
  assert.deepEqual(index.cuttings, []);
  assert.equal(index.floorAt(0, 0), null);
  assert.equal(index.groundAt(0, 0, SEVEN), null);
  assert.equal(index.liftAt(0, 0, 5), 5);
  assert.deepEqual(index.shapesAt(0, 0), []);
  assert.deepEqual(index.wallsNear(0, 0, 10), []);
  assert.deepEqual(index.inBox({ x0: -10, x1: 10, z0: -10, z1: 10 }), []);
});

test('createCuttingIndex_inBox_putsEveryStepInExactlyOneOfTwoAdjacentBoxes', () => {
  const west = { x0: -20, x1: 50, z0: -20, z1: 20 };
  const east = { x0: 50, x1: 120, z0: -20, z1: 20 };
  const key = ({ cutting, k }) => `${cutting.id}/${k}`;
  const inWest = TRENCH_INDEX.inBox(west).map(key);
  const inEast = TRENCH_INDEX.inBox(east).map(key);
  const steps = TRENCH_INDEX.cuttings.reduce((sum, cutting) => sum + cutting.pts.length - 1, 0);
  assert.equal(inWest.length + inEast.length, steps);
  assert.deepEqual([...inWest].filter((id) => inEast.includes(id)), []);
  assert.ok(inWest.length > 0 && inEast.length > 0);
});
