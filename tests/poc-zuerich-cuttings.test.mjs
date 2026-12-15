// PoC Zürich (#1989): the street cuttings -- where a street lies well below the ground beside it, the pure rules that
// find it (buildCuttings, one run per road side with hysteresis over the bank) and the wall line of each sample
// (wallPoint). Straight roads in a 7 m trench, so every expected number can be read off by hand; the bank probe is
// #1940's own: h read at hw + 8 and hw + 16 past the carriageway edge, the slope beyond taken out of the rise.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CUTTING, DRIVABLE, buildCuttings, wallPoint } from '../poc/webgpu-zuerich/js/zuerich-cuttings.js';
import { pointInRing } from '../poc/webgpu-zuerich/js/zuerich-geom.js';

// A drivable road along +x from (0, 0) to (100, 0), 8 m wide: hw = 4, the wall line at hw + kerb = 5.5.
const road = (over = {}) => ({ id: 1, cls: 'residential', w: 8, pts: [[0, 0], [100, 0]], ...over });

// A trench `depth` m deep under a flat top: the floor is |z| <= 6, the top beyond it.
const trench = (depth) => (x, z) => (Math.abs(z) <= 6 ? 0 : depth);

// The distance from a point to a ring's outline (inside counts as 0).
function ringDistance([x, z], ring) {
  let best = Infinity;
  for (let k = 0; k < ring.length; k++) {
    const a = ring[k];
    const b = ring[(k + 1) % ring.length];
    const ex = b[0] - a[0];
    const ez = b[1] - a[1];
    const span = ex * ex + ez * ez || 1;
    const u = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / span));
    best = Math.min(best, Math.hypot(x - a[0] - ex * u, z - a[1] - ez * u));
  }
  return pointInRing(x, z, ring) ? 0 : best;
}

test('CUTTING_matchesTheSpecTable', () => {
  assert.deepEqual(CUTTING, {
    sample: 2, probe: 8, far: 16, rise: 3, keep: 1.5, minLength: 12, kerb: 1.5, smooth: 2,
    houseGap: 0.5, minWall: 0.3, coping: 0.35, copingDepth: 0.4, ring: 0.4, cell: 32
  });
});

test('DRIVABLE_isTheDrivableClassesWithTheirLinks', () => {
  assert.deepEqual([...DRIVABLE].sort(), [...new Set([
    'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'service', 'living_street',
    'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link'
  ])].sort());
  for (const cls of ['footway', 'steps', 'path', 'cycleway', 'pedestrian', 'track']) assert.equal(DRIVABLE.has(cls), false, cls);
});

test('buildCuttings_roadInSevenMetreTrench_cuttingOnBothSides', () => {
  const cuttings = buildCuttings({ roads: [road()], buildings: [], heightAt: trench(7) });
  assert.equal(cuttings.length, 2, JSON.stringify(cuttings.map((c) => c.id)));
  assert.deepEqual(cuttings.map((c) => c.side), [-1, 1]);   // sorted by road, then side
  for (const cutting of cuttings) {
    assert.equal(cutting.road, 1);
    assert.equal(cutting.hw, 4);
    assert.equal(cutting.id, `1:${cutting.side}:0`);
    assert.equal(cutting.pts[0][0], 0, 'the piece starts at the road start');
    assert.equal(cutting.pts[cutting.pts.length - 1][0], 100, 'the piece ends at the road end');
    for (let k = 1; k < cutting.pts.length - 1; k++) {
      const [, , floor, top] = cutting.pts[k];
      assert.ok(Math.abs(floor) <= 0.05, `sample ${k} floor ${floor}`);
      assert.ok(Math.abs(top - 7) <= 0.05, `sample ${k} top ${top}`);
    }
    // the wall point stands on the wall line, on the sample's own side
    assert.deepEqual(wallPoint(cutting, 0), [0, cutting.side * 5.5]);
    assert.deepEqual(wallPoint(cutting, 25), [50, cutting.side * 5.5]);
  }
});

test('buildCuttings_plainHillside_none', () => {
  const hillside = (x, z) => z / 4;
  assert.deepEqual(buildCuttings({ roads: [road()], buildings: [], heightAt: hillside }), []);
});

test('buildCuttings_bankBelowRise_none', () => {
  assert.deepEqual(buildCuttings({ roads: [road()], buildings: [], heightAt: trench(2.5) }), []);
});

test('buildCuttings_bankDipsToTwo_continues', () => {
  const ground = (x, z) => (x >= 40 && x <= 50 ? trench(2)(x, z) : trench(7)(x, z));
  const cuttings = buildCuttings({ roads: [road()], buildings: [], heightAt: ground });
  assert.equal(cuttings.length, 2, JSON.stringify(cuttings.map((c) => c.id)));
  for (const cutting of cuttings) {
    assert.equal(cutting.pts[0][0], 0);
    assert.equal(cutting.pts[cutting.pts.length - 1][0], 100);
  }
});

test('buildCuttings_shortRun_dropped', () => {
  const ground = (x, z) => (x >= 40 && x <= 50 ? trench(7)(x, z) : 0);
  assert.deepEqual(buildCuttings({ roads: [road()], buildings: [], heightAt: ground }), []);
});

test('buildCuttings_sideStreet_splitsTheWall', () => {
  const roads = [road(), road({ id: 2, pts: [[50, 0], [50, -60]] })];
  const cuttings = buildCuttings({ roads, buildings: [], heightAt: trench(7) });
  const facing = cuttings.filter((c) => c.road === 1 && c.side === -1);
  assert.equal(facing.length, 2, JSON.stringify(facing.map((c) => c.id)));
  for (const cutting of facing) {
    for (let k = 0; k < cutting.pts.length; k++) {
      const [x] = wallPoint(cutting, k);
      assert.ok(Math.abs(x - 50) >= 4 + CUTTING.kerb - 1e-9, `wall point at ${x} within ${4 + CUTTING.kerb} of the side street`);
    }
  }
});

test('buildCuttings_twinCarriageways_noInnerWall', () => {
  const roads = [road(), road({ id: 2, pts: [[0, 6], [100, 6]] })];
  const ground = (x, z) => (z >= -6 && z <= 12 ? 0 : 7);
  const cuttings = buildCuttings({ roads, buildings: [], heightAt: ground });
  const perRoad = new Map([[1, []], [2, []]]);
  for (const cutting of cuttings) perRoad.get(cutting.road).push(cutting);
  for (const [id, side] of [[1, -1], [2, 1]]) {
    const own = perRoad.get(id);
    assert.equal(own.length, 1, `road ${id}: ${JSON.stringify(own.map((c) => c.id))}`);
    assert.equal(own[0].side, side, `road ${id} keeps its outer side`);
  }
  // no wall stands in the other carriageway: road 1's wall stays at z <= 0, road 2's at z >= 6
  for (const cutting of perRoad.get(1)) for (let k = 0; k < cutting.pts.length; k++) assert.ok(wallPoint(cutting, k)[1] <= 0);
  for (const cutting of perRoad.get(2)) for (let k = 0; k < cutting.pts.length; k++) assert.ok(wallPoint(cutting, k)[1] >= 6);
});

test('buildCuttings_buildingAtKerb_dropsItsSamples', () => {
  const buildings = [{ ring: [[30, 5.5], [60, 5.5], [60, 9], [30, 9]] }];
  const cuttings = buildCuttings({ roads: [road()], buildings, heightAt: trench(7) });
  const facing = cuttings.filter((c) => c.side === 1);
  assert.equal(facing.length, 2, JSON.stringify(facing.map((c) => c.id)));
  for (const cutting of facing) {
    for (let k = 0; k < cutting.pts.length; k++) {
      const wp = wallPoint(cutting, k);
      assert.ok(ringDistance(wp, buildings[0].ring) > CUTTING.houseGap,
        `wall point (${wp[0]}, ${wp[1]}) is ${ringDistance(wp, buildings[0].ring)} m from the house`);
    }
  }
});

test('buildCuttings_ends_fallToTheGround', () => {
  const heightAt = trench(7);
  const cuttings = buildCuttings({ roads: [road()], buildings: [], heightAt });
  for (const cutting of cuttings) {
    const last = cutting.pts.length - 1;
    for (const k of [0, last]) {
      const [, , floor, top] = cutting.pts[k];
      const ground = Math.max(floor, heightAt(...wallPoint(cutting, k)));
      assert.ok(Math.abs(top - ground) <= 0.011, `sample ${k}: top ${top}, ground ${ground}`);
    }
  }
});

test('buildCuttings_tunnelSamples_skipped', () => {
  const tunnels = { at: (x) => (x >= 40 && x <= 60 ? { tunnel: {} } : null), portals: [] };
  const cuttings = buildCuttings({ roads: [road()], buildings: [], heightAt: trench(7), tunnels });
  assert.ok(cuttings.length >= 2, JSON.stringify(cuttings.map((c) => c.id)));
  for (const cutting of cuttings) {
    for (const [x] of cutting.pts) assert.ok(x < 40 || x > 60, `sample at ${x} lies in the tunnel`);
  }
});

test('buildCuttings_hillPortalRing_skipped', () => {
  const portals = [{ cls: 'hill', ring: [[20, -6], [40, -6], [40, 6], [20, 6]] }];
  const tunnels = { at: () => null, portals };
  const cuttings = buildCuttings({ roads: [road()], buildings: [], heightAt: trench(7), tunnels });
  for (const cutting of cuttings) {
    for (const [x, z] of cutting.pts) assert.ok(!pointInRing(x, z, portals[0].ring), `sample (${x}, ${z}) lies in the portal ring`);
  }
});

test('buildCuttings_bridgeAndAreaRoads_skipped', () => {
  assert.deepEqual(buildCuttings({ roads: [road({ bridge: true })], buildings: [], heightAt: trench(7) }), []);
  assert.deepEqual(buildCuttings({ roads: [road({ area: true })], buildings: [], heightAt: trench(7) }), []);
});

test('buildCuttings_notDrivableClass_skipped', () => {
  assert.deepEqual(buildCuttings({ roads: [road({ cls: 'footway' })], buildings: [], heightAt: trench(7) }), []);
});
// #1989 Task 2: the cutting index over the baked cuttings -- the corridor shapes the terrain is cut along, the floor
// inside it, the lift of the grid points behind the wall, the car's ground, the collision rings and the steps per tile.
import { createCuttingIndex } from '../poc/webgpu-zuerich/js/zuerich-cuttings.js';

const trenchIndex = createCuttingIndex(buildCuttings({ roads: [road()], buildings: [], heightAt: trench(7) }));

test('floorAt_insideTheCorridor_isTheFloor_outsideNull', () => {
  assert.ok(Math.abs(trenchIndex.floorAt(50, 3)) <= 0.05, trenchIndex.floorAt(50, 3));
  assert.ok(Math.abs(trenchIndex.floorAt(50, -2)) <= 0.05, trenchIndex.floorAt(50, -2));
  assert.equal(trenchIndex.floorAt(50, 9), null);
  assert.equal(trenchIndex.floorAt(50, -9), null);
  assert.equal(trenchIndex.floorAt(-10, 3), null, 'past the road end');
});

test('liftAt_oneGridCellInsideTheWall_outToTheProbe_isMaxOfGroundAndTop', () => {
  assert.equal(trenchIndex.liftAt(50, 2, 0), 7);    // hw + kerb - 4 = 1.5: the first lifted lat
  assert.equal(trenchIndex.liftAt(50, 1, 0), 0);    // inside the corridor the lift does not reach
  assert.equal(trenchIndex.liftAt(50, 10, 3), 7);
  assert.equal(trenchIndex.liftAt(50, 13, 3), 3);   // past hw + probe = 12
  assert.equal(trenchIndex.liftAt(50, 10, 9), 9);   // never down
  assert.equal(trenchIndex.liftAt(50, -2, 0), 7, 'the other side of the road is lifted by its own cutting');
  assert.equal(trenchIndex.liftAt(50, 5.5, 0), 7, 'the wall line itself lies in the band');
});

test('groundAt_corridorFloor_benchTop_nullBeyond', () => {
  const h = trench(7);
  assert.ok(Math.abs(trenchIndex.groundAt(50, 3, h)) <= 0.05);
  assert.equal(trenchIndex.groundAt(50, 8, h), 7);      // the bench: max of ground and top
  assert.equal(trenchIndex.groundAt(50, 30, h), null);
  assert.equal(trenchIndex.groundAt(150, 0, h), null);
});

test('groundAt_onTheSideStreet_isNull', () => {
  const roads = [road(), road({ id: 2, pts: [[50, 0], [50, -60]] })];
  const index = createCuttingIndex(buildCuttings({ roads, buildings: [], heightAt: trench(7) }));
  // the side street climbs out of the cutting on its own original ground: past the junction, under no corridor
  for (const [x, z] of [[50, -6], [50, -10], [49, -8], [51, -12]]) {
    assert.equal(index.groundAt(x, z, trench(7)), null, `groundAt(${x}, ${z})`);
  }
});

test('wallsNear_behindEachWallStep_isARingInTheLiftBand', () => {
  const rings = trenchIndex.wallsNear(50, 5, 2);
  assert.ok(rings.length >= 2, `${rings.length} rings`);
  for (const ring of rings) {
    for (const [, z] of ring) assert.ok(z >= 5.5 - 1e-6 && z <= 5.9 + 1e-6, `ring point at z ${z}`);
  }
  assert.deepEqual(trenchIndex.wallsNear(50, -5, 2).flatMap((ring) => ring.map(([, z]) => z))
    .filter((z) => z > 0), [], 'no ring on the -z side of the +z query');
});

test('wallsNear_underMinWall_none', () => {
  const low = createCuttingIndex([{ id: '1:1:0', road: 1, hw: 4, side: 1, pts: [[0, 0, 0, 0.1], [20, 0, 0, 0.1]] }]);
  assert.deepEqual(low.wallsNear(10, 5, 2), []);
  const high = createCuttingIndex([{ id: '1:1:0', road: 1, hw: 4, side: 1, pts: [[0, 0, 0, 1], [20, 0, 0, 1]] }]);
  assert.ok(high.wallsNear(10, 5, 2).length >= 1);
});

test('shapesAt_inACorridor_twoTrianglesPerSide_outsideEmpty', () => {
  const shapes = trenchIndex.shapesAt(50, 3);
  assert.ok(shapes.length >= 4, `${shapes.length} shapes`);
  for (const shape of shapes) {
    assert.equal(shape.drops(50, 3, 0), true);
    // a neighbour step: within the shape grid's cell and pad of the point, nowhere further
    for (const [x, z] of shape.ring) {
      assert.ok(Math.abs(x - 50) <= 16 && Math.abs(z - 3) <= 16, `ring point (${x}, ${z}) is no neighbour of the point`);
      assert.ok(Math.abs(z) <= 5.5 + 1e-6, `ring point at z ${z} lies outside the corridor band`);
    }
  }
  const holding = shapes.filter((shape) => pointInRing(51, 3, shape.ring));   // mid-step: not on a ring's edge
  assert.ok(holding.length >= 2, `${holding.length} triangles hold the point`);
  assert.deepEqual([...trenchIndex.shapesAt(50, 30)], []);
});

test('emptyIndex_answersNullAndReturnsY', () => {
  const empty = createCuttingIndex();
  assert.deepEqual([...empty.shapesAt(50, 3)], []);
  assert.equal(empty.floorAt(50, 3), null);
  assert.equal(empty.groundAt(50, 3, () => 0), null);
  assert.deepEqual(empty.wallsNear(50, 3, 10), []);
  assert.equal(empty.liftAt(50, 3, 4), 4);
  assert.deepEqual(empty.inBox({ x0: 0, x1: 100, z0: -100, z1: 100 }), []);
});

test('inBox_splitsTheStepsAtTheBoxEdgeByMidpoint', () => {
  const cutting = trenchIndex.cuttings.find((c) => c.side === 1);
  const A = { x0: 0, x1: 50, z0: -20, z1: 20 };
  const B = { x0: 50, x1: 100, z0: -20, z1: 20 };
  const inA = trenchIndex.inBox(A).filter((s) => s.cutting === cutting);
  const inB = trenchIndex.inBox(B).filter((s) => s.cutting === cutting);
  assert.equal(inA.length + inB.length, cutting.pts.length - 1);
  for (let k = 0; k + 1 < cutting.pts.length; k++) {
    const mid = (cutting.pts[k][0] + cutting.pts[k + 1][0]) / 2;
    const mine = (mid <= 50 ? inA : inB).some((s) => s.k === k);
    const other = (mid <= 50 ? inB : inA).some((s) => s.k === k);
    assert.equal(mine, true, `step ${k} (mid ${mid}) is not in its own box`);
    assert.equal(other, false, `step ${k} (mid ${mid}) is in both boxes`);
  }
});
