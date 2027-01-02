// #2834, #2822: what the road bed, the street cuttings and the underpasses have to know of each other when they are baked. A road does not dig
// into the hill over the tunnel it runs into, nor into the bench behind its own wall; the street past the end of a cutting keeps the level of
// the cutting's floor; a wall's end rises out of the bedded ground; and a cutting on an underpass's ramp falls to the tube's floor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { roadBedPoints, bedLiftedSegments, ROAD_BED } from '../poc/webgpu-zuerich/js/zuerich-road-bed.js';
import { buildCuttings, CUTTING } from '../poc/webgpu-zuerich/js/zuerich-cuttings.js';
import { createTunnelIndex } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { underpassRamps } from '../poc/webgpu-zuerich/js/zuerich-underpasses.js';
import { gradedHeightAt } from '../poc/webgpu-zuerich/js/zuerich-portal-batter.js';
import { checkCuttingEnd, checkWallEndJump } from '../poc/webgpu-zuerich/js/zuerich-patrol-checks.js';
import { bakeHeightAt } from '../poc/webgpu-zuerich/tools/cuttings.mjs';

const LATTICE = { x0: -200, z0: -200, step: 4 };
const street = (id, pts, more = {}) => ({ id, cls: 'residential', w: 6, pts, ...more });
const moves = (points, ground) => points.map(([x, z, y]) => ({ x, z, by: y - ground(x, z) }));

// --- the rules ---

const TUBE = { id: 1, kind: 'road', name: '', w: 8, portals: [true, 'edge'], pts: [[0, 0, 10], [100, 0, 10]] };
const OPEN = { id: 0, kind: 'road', cls: 'open', origin: [0, 0], out: [-1, 0], floor: 10, openings: [[-4, 4]], batter: [],
  ends: [{ tunnel: 1, end: 0, lat: 0, floor: 10, s: 0 }] };
// a street across a slope runs into the tunnel, with the hill 12 m over its floor behind the mouth
const hill = (x, z) => (x >= 0 ? 22 : 10 + 0.2 * z);

test('roadBedPoints_hillOverTheTunnelTheRoadRunsInto_isNotDugAway', () => {
  const points = roadBedPoints([street(1, [[-60, 0], [0, 0]])], hill, LATTICE, { tunnels: createTunnelIndex([TUBE], [OPEN]) });
  const moved = moves(points, hill);
  assert.ok(moved.some(({ x, by }) => x < -8 && Math.abs(by) > 0.5), 'the street before the mouth is levelled as before');
  assert.deepEqual(moved.filter(({ x, by }) => x >= 0 && by < 0), []);
});

test('roadBedPoints_hillsEdgeBesideTheApproach_hasNoStepAtTheMouthsPlane', () => {
  // a street up on the bank, 14 m beside the road that runs into the tunnel
  const bank = (x, z) => (x >= 0 || z > 10 ? 14 : 10 + 0.2 * Math.min(z, 4));
  const points = roadBedPoints([street(1, [[-60, 0], [0, 0]])], bank, LATTICE, { tunnels: createTunnelIndex([TUBE], [OPEN]) });
  const bedded = gradedHeightAt(bank, LATTICE, points);
  const along = Array.from({ length: 16 }, (_, k) => bedded(-40 + k * 4, 16));
  assert.ok(along[0] < 13, 'far from the mouth the fade is as before');
  for (let k = 1; k < along.length; k++) assert.ok(Math.abs(along[k] - along[k - 1]) < 0.8, along.map((y) => y.toFixed(1)).join(' '));
});

test('hillsBehind_roadOverTheHillOrPastTheMouth_hasNone', () => {
  const index = createTunnelIndex([TUBE], [OPEN]);
  const [behind, ...more] = index.hillsBehind(street(1, [[-60, 0], [0, 0]]), hill, 45);
  assert.equal(more.length, 0);
  assert.deepEqual([behind(4, 20), behind(-12, 20), behind(-24, 20), behind(60, 0), behind(4, 60)], [1, 0.5, 0, 0, 0]);
  assert.deepEqual(index.hillsBehind(street(2, [[20, -60], [20, 60]]), hill, 45), []);
  assert.deepEqual(index.hillsBehind(street(3, [[-60, 30], [60, 30]]), hill, 45), []);
});

test('hillsUnder_streetOnTheHillOverTheMouth_namesIt', () => {
  const index = createTunnelIndex([TUBE], [OPEN]);
  const [under, ...more] = index.hillsUnder(street(2, [[4, -60], [4, 60]]), hill, 45);
  assert.equal(more.length, 0);
  assert.deepEqual([under(4, 20), under(-12, 20), under(4, 60)], [1, 0.5, 0]);
  assert.deepEqual(index.hillsUnder(street(1, [[-60, 0], [0, 0]]), hill, 45), [], 'the road into the tunnel');
});

test('hillsBehind_roadPastAHillPortalToAnotherMouth_hasNone', () => {
  const portal = { ...OPEN, cls: 'hill', face: 4, front: -12, ring: [[4, -6], [4, 6], [-12, 14], [-12, -14]], wings: [] };
  const index = createTunnelIndex([TUBE], [portal]);
  assert.equal(index.hillsBehind(street(1, [[-60, 0], [0, 0]]), hill, 45).length, 1);
  assert.equal(index.hillsBehind(street(2, [[-60, 0], [-10, 8], [0, 9]]), hill, 45).length, 0);
});

// a street along x with a wall on its +z side from x = 0 on; before it the ground banks across the street
const RUN = { id: '1:1:0', road: 1, hw: 3, side: 1, free: [true, false], pts: Array.from({ length: 31 }, (_, k) => [k * 2, 0, 10, 18]) };
const bench = (x, z) => (x < 0 ? 10 + 0.2 * z : z > 4 ? 18 : 10);

test('roadBedPoints_benchBehindTheRoadsOwnWall_isNotDugAway', () => {
  const points = roadBedPoints([street(1, [[-60, 0], [60, 0]])], bench, LATTICE, { cuttings: [RUN], cuttingRoads: new Set([1]) });
  const moved = moves(points, bench);
  assert.ok(moved.some(({ x, by }) => x < -8 && Math.abs(by) > 0.5), 'the open stretch is levelled as before');
  assert.deepEqual(moved.filter(({ x, z }) => x > 0 && z > 4), []);
});

// #2837: the strip before the street's own cutting reached past the run's end with the seat of the raw ground there
test('roadBedPoints_pointBesideTheStreetsOwnRun_takesItsFloor', () => {
  const banked = (x, z) => (x < 0 ? 10 : 9.4) + 0.3 * z;   // the cutting's floor lies 0.6 m under the street before it
  const run = { id: '1:1:0', road: 1, hw: 3, side: 1, pts: Array.from({ length: 21 }, (_, k) => [k * 2, 0, 9.4, 14]) };
  const points = roadBedPoints([street(1, [[-60, 0], [40, 0]])], banked, LATTICE, { cuttings: [run], cuttingRoads: new Set([1]) });
  const at = (x, z) => points.find(([px, pz]) => px === x && pz === z)?.[2] ?? banked(x, z);
  for (const x of [4, 8]) for (const z of [-4, 0]) assert.ok(Math.abs(at(x, z) - 9.4) < 0.11, `${at(x, z)} at (${x}, ${z})`);
});

// a street 5 m up, 9 m beside the lower one's cutting: its strip (3 m and 4 m more) reaches onto the lower carriageway
test('roadBedPoints_stripOfTheStreetOnTheBench_leavesTheLowerCarriagewayAlone', () => {
  const bank = (x, z) => (z > 3 ? 14 + 0.3 * (z - 9) : 9);
  const run = { id: '1:1:0', road: 1, hw: 3, side: 1, pts: Array.from({ length: 41 }, (_, k) => [k * 2 - 40, 0, 9, 14]) };
  for (const [upper, at, want] of [[8, 0, 9], [8, 4, 13.7]]) {
    const points = roadBedPoints([street(1, [[-40, 0], [40, 0]]), street(2, [[-40, upper], [40, upper]])], bank, LATTICE, { cuttings: [run], cuttingRoads: new Set([1]) });
    const y = points.find(([x, z]) => x === 0 && z === at)?.[2] ?? bank(0, at);
    assert.ok(Math.abs(y - want) < 0.35, `${y} at z ${at}`);
  }
});

test('bedLiftedSegments_neighbourLiftsTheStreetAtTheEndOfItsRun_keepsItsLevelThere', () => {
  const line = Array.from({ length: 31 }, (_, k) => [k * 2, 0]);
  const graded = (x) => (x >= 10 && x <= 26 ? 1 : 0);   // under ROAD_BED.lift
  assert.ok(!bedLiftedSegments(line, () => 0, graded).some(Boolean));
  const kept = bedLiftedSegments(line, () => 0, graded, undefined, false, (i) => (i * 2 >= 8 && i * 2 <= 12 ? ROAD_BED.liftKeep : ROAD_BED.lift));
  assert.ok(kept[6] && kept[13], 'the whole lifted stretch');
  assert.ok(!kept[20], 'not the street beyond it');
  assert.ok(!bedLiftedSegments(line, () => 0, (x) => graded(x) * ROAD_BED.liftKeep * 0.9, undefined, false, () => ROAD_BED.liftKeep).some(Boolean));
});

// a street in a 5 m deep trench on its +z side between x = 20 and x = 80, the bank running out along x
const trench = (x, z) => (z > 4 && x > 16 && x < 84 ? Math.min(5, (x - 16) / 2, (84 - x) / 2) : 0);

test('buildCuttings_groundLoweredAtTheWallsFoot_theEndRisesOutOfTheLoweredGround', () => {
  const roads = [street(1, [[0, 0], [100, 0]])];
  const plain = buildCuttings({ roads, heightAt: trench })[0];
  assert.deepEqual(plain.free, [true, true]);
  const lowered = (x, z) => trench(x, z) - (z > 4 ? Math.min(trench(x, z), 1) : 0);
  const [bedded] = buildCuttings({ roads, heightAt: trench, footAt: lowered });
  assert.deepEqual(bedded.pts.map(([x, z, floor]) => [x, z, floor]), plain.pts.map(([x, z, floor]) => [x, z, floor]), 'run and floor stay');
  const foot = 3 + CUTTING.kerb;
  assert.equal(bedded.pts[0][3], Math.max(bedded.pts[0][2], Math.round(lowered(bedded.pts[0][0], foot) * 100) / 100));
  assert.equal(bedded.pts[15][3], plain.pts[15][3], 'the wall itself stands as high as before');
  const [kept] = buildCuttings({ roads, heightAt: trench, footAt: lowered, onRaw: [plain.id] });
  assert.deepEqual(kept.pts, plain.pts, 'a cutting an underpass\'s ramp runs on');
});

test('buildCuttings_bedUpToTheWallsTop_everyTopIsStillAHeight', () => {
  // the street ends at x = 100 with the bank still beside it: a dead end
  const bank = (x, z) => (z > 4 && x > 16 ? 5 : 0);
  const cuttings = buildCuttings({ roads: [street(1, [[30, 0], [100, 0]])], heightAt: bank, footAt: () => 6 });
  assert.equal(cuttings.length, 1);
  for (const point of cuttings[0].pts) assert.ok(point.every(Number.isFinite), `${point}`);
});

test('buildCuttings_groundFallsAwayWithinTheFade_theEndStillRisesNoSteeperThanTheLimit', () => {
  const roads = [street(1, [[0, 0], [100, 0]])];
  const dropped = (x, z) => trench(x, z) - (z > 4 && x > 24 ? 2.5 : 0);
  const [cutting] = buildCuttings({ roads, heightAt: trench, footAt: dropped });
  const rises = cutting.pts.map(([x, , , top]) => top - dropped(x, 3 + CUTTING.kerb));
  for (let k = 1; k < 10; k++) assert.ok(rises[k] - rises[k - 1] <= CUTTING.endSlope * CUTTING.sample + 0.011 || cutting.pts[k][3] === cutting.pts[k][2], `${rises}`);
});

test('buildCuttings_alongAnUnderpassesRamp_fallsToTheTubesFloorAndEndsAtItsPortal', () => {
  const roads = [street(1, [[0, 0], [100, 0]])];
  const ground = (x, z) => (Math.abs(z) > 4 ? 5 : 1.4);   // the grid smears the square into the ramp by 1.4 m
  const ramp = { axis: 7, roads: [1], top: 6, pts: Array.from({ length: 8 }, (_, k) => [k * 2, 0, k * 0.2]) };
  const [plain] = buildCuttings({ roads, heightAt: ground });
  assert.equal(plain.pts[0][2], 1.4);
  const [cutting] = buildCuttings({ roads, heightAt: ground, ramps: [ramp] });
  assert.deepEqual(cutting.pts.slice(0, 9).map(([, , floor]) => floor), [0, 0.2, 0.4, 0.6, 0.8, 1, 1.2, 1.4, 1.4]);
  assert.equal(cutting.pts[0][3], 6, 'the wall meets the portal at the ground over the tube');
  assert.deepEqual(buildCuttings({ roads, heightAt: ground, ramps: [{ ...ramp, roads: [2] }] })[0].pts, plain.pts, 'another street\'s ramp');
});

test('underpassRamps_streetIntoBothMouths_fallsStraightFromTheGroundToTheFloor', () => {
  const axis = { id: 3, name: '', cls: 'residential', w: 6, portals: [true, true], pts: [[0, 0, 5], [40, 0, 5]] };
  const roads = [street(1, [[-80, 0], [0, 0]]), street(2, [[40, 0], [120, 0]])];
  const ground = (x) => (x > 0 && x < 40 ? 10 : 6.4);
  const ramps = underpassRamps({ axes: [axis], roads, heightAt: ground });
  assert.deepEqual(ramps.map((ramp) => ramp.roads), [[1], [2]]);
  for (const { pts, top } of ramps) {
    assert.equal(top, 10);
    assert.equal(pts[0][2], 5);
    assert.ok(Math.abs(pts[7][2] - 6.4) < 1e-9, `${pts[7][2]}`);
  }
  assert.deepEqual(underpassRamps({ axes: [axis], roads: roads.slice(0, 1), heightAt: ground }), [], 'no street at the other mouth');
});

// --- the committed frame ---

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const readJson = (name) => JSON.parse(readFileSync(new URL(name, DATA), 'utf8'));
const index = readJson('index.json');
const lattice = { x0: index.tile.x0, z0: index.tile.z0, step: index.step };
const under = readJson('underpasses.json');
const raw = gradedHeightAt(bakeHeightAt(), lattice, [...under.portals.flatMap((portal) => portal.batter), ...readJson('rail-bed.json').points]);
const bedded = gradedHeightAt(raw, lattice, readJson('road-bed.json').points);
const lowest = (x0, x1, z0, z1) => {
  let least = { by: 0 };
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) if (bedded(x, z) - raw(x, z) < least.by) least = { by: bedded(x, z) - raw(x, z), x, z };
  return least;
};

test('roadBed_hillOverTheUlmbergtunnelsMouth_standsAsBefore', () => {
  const { by, x, z } = lowest(-822, -806, 580, 598);
  assert.ok(by > -0.5, `${by.toFixed(2)} m at (${x}, ${z}), 8.3 m before #2834`);
});

test('roadBed_hillBetweenTheUetlibergtunnelsTubes_standsAsBefore', () => {
  const { by, x, z } = lowest(-2070, -2040, 3100, 3148);
  assert.ok(by > -0.5, `${by.toFixed(2)} m at (${x}, ${z}), 10.9 m before #2834`);
});

test('roadBed_ottikerstrassePastItsCutting_hasNoStep', () => {
  const line = Array.from({ length: 15 }, (_, k) => [288.1 + k * 1.36, -1551.7 + k * 1.47]);   // down the street, 2 m a step
  const steps = line.slice(1).map(([x, z], k) => Math.abs(bedded(x, z) - bedded(...line[k])));
  assert.ok(Math.max(...steps) < 0.4, `${Math.max(...steps).toFixed(2)} m in 2 m`);
});

test('cuttings_beckenhofstrassesWallEnds_riseOutOfTheGround', () => {
  const walls = readJson('cuttings.json').cuttings.filter(({ road }) => road === 575764232);
  assert.ok(walls.length >= 3);
  for (const wall of walls) {
    for (const end of [0, 1]) {
      for (const check of [checkCuttingEnd, checkWallEndJump]) {
        const found = check(wall, end, bedded);
        assert.equal(found, null, `${wall.id} end ${end}: ${found?.text}`);
      }
    }
  }
});

test('underpasses_tunnelstrasseUnderTheBleicherweg_isOpenBothWays', () => {
  const tubes = under.tunnels.filter(({ name }) => name === 'Tunnelstrasse');
  assert.equal(tubes.length, 2);
  const cuttings = [...readJson('cuttings.json').cuttings, ...under.cuttings];
  for (const { pts } of tubes) {
    for (const [x, z, floor] of [pts[0], pts[pts.length - 1]]) {
      const near = cuttings.flatMap((cutting) => cutting.pts).filter(([px, pz]) => Math.hypot(px - x, pz - z) <= 6);
      assert.ok(near.length > 0, `no ramp at (${x}, ${z})`);
      for (const [px, pz, y] of near) assert.ok(Math.abs(y - floor) <= 0.14 * Math.hypot(px - x, pz - z) + 0.1, `floor ${y} beside the tube's ${floor} at (${px}, ${pz})`);
    }
  }
});
