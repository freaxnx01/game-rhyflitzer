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