// #2822: where a slip road joins the A1H the ramp's lane runs into the motorway's lane over its last 15 m (the two lanes end 0.4 m apart).
// Cars of the two lanes laid their boxes over each other there: the simulation looked at cars on one lane and on merging movements only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseLanes } from '../poc/webgpu-zuerich/js/zuerich-lanes.js';
import { simulate } from '../poc/webgpu-zuerich/tools/lane-sim.mjs';
import { stopHolds } from '../poc/webgpu-zuerich/js/zuerich-stop-points.js';
import { parseTraffic } from '../poc/webgpu-zuerich/js/zuerich-traffic.js';
import { mergeZones, ZONE_DISTANCE } from '../poc/webgpu-zuerich/js/zuerich-merge-zones.js';
import { createTrafficSim, boxGap, STEP } from '../poc/webgpu-zuerich/js/zuerich-traffic-sim.js';
import { nearestOnPolyline } from '../poc/webgpu-zuerich/js/zuerich-lane-geom.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../poc/webgpu-zuerich/data/${name}`, import.meta.url), 'utf8'));
const city = parseLanes(read('lanes.json'), read('lane-closures.json').closures);
const holds = stopHolds(city, parseTraffic(read('traffic.json')).stopLines, read('crossings.json').crossings);
const zones = mergeZones(city);

// The lane whose end lies nearest to (x, z), found by it: lane ids change with every bake.
const laneEndingAt = (x, z) => {
  let best = { id: -1, d: Infinity };
  for (let id = 0; id < city.laneCount; id++) {
    const end = city.posAt(id, city.lane(id).length);
    const d = Math.hypot(end.x - x, end.z - z);
    if (d < best.d) best = { id, d };
  }
  assert.ok(best.d < 0.2, `a lane ends at (${x}, ${z}), the nearest is ${best.d.toFixed(2)} m off`);
  return best.id;
};
// The two merges of #2822: the motorway's right lane and the ramp's only lane end at the same place.
const MERGES = [
  { name: 'east merge', main: laneEndingAt(-4298.4, -2489.3), ramp: laneEndingAt(-4298.2, -2489.6) },
  { name: 'west merge', main: laneEndingAt(-5089.1, -2904.8), ramp: laneEndingAt(-5090.4, -2903.5) }
];

test('mergeZones_slipRoadJoiningTheA1H_findsTheStretchWhereTheTwoLanesLieOnEachOther', () => {
  for (const { name, main, ramp } of MERGES) {
    const [fromMain] = zones.linksOf(main).filter((link) => link.lane === ramp);
    const [fromRamp] = zones.linksOf(ramp).filter((link) => link.lane === main);
    assert.ok(fromMain && fromRamp, `${name}: each lane knows the other`);
    assert.ok(fromMain.zone >= 10 && fromMain.zone <= 25, `${name}: zone on the motorway lane ${fromMain.zone} m`);
    assert.ok(fromRamp.zone >= 10 && fromRamp.zone <= 25, `${name}: zone on the ramp ${fromRamp.zone} m`);
    assert.ok(fromMain.overlap <= fromMain.zone && fromMain.overlap > 0, `${name}: boxes touch only in the inner part (${fromMain.overlap} of ${fromMain.zone} m)`);
    assert.equal(fromMain.yields, false, `${name}: the motorway has the right of way`);
    assert.equal(fromRamp.yields, true, `${name}: the ramp gives way`);
  }
});

test('mergeZones_zone_endsWhereTheLanesLieFartherApartThanACarIsWide', () => {
  const { main, ramp } = MERGES[0];
  const link = zones.linksOf(ramp).find((l) => l.lane === main);
  const length = city.lane(ramp).length;
  const apart = (back) => {
    const p = city.posAt(ramp, length - back);
    return nearestOnPolyline(city.rail(main).pts, p.x, p.z).d;
  };
  assert.ok(apart(link.zone) < ZONE_DISTANCE, 'inside the zone the lanes are closer than a car is wide');
  assert.ok(apart(link.zone + 2) >= ZONE_DISTANCE - 0.3, 'two metres before it they are not');
});

test('mergeZones_lanesOfOneCarriageway_runIntoNothing', () => {
  const { main } = MERGES[0];
  const sameEdge = city.lanesOfEdge(city.lane(main).edge);
  assert.ok(sameEdge.length >= 2, 'the motorway has a second lane on this edge');
  for (const other of sameEdge) assert.ok(!zones.linksOf(main).some((link) => link.lane === other), `lane ${main} and its neighbour ${other} lie 3.5 m apart`);
  assert.deepEqual(zones.linksOf(0).filter((l) => l.lane === main), [], 'a lane far from it');
});

// Both cars come at the merge side by side, the motorway car at 72 km/h, the ramp car at 58 km/h. Before, the ramp car stopped dead at the
// last metres of the ramp (gap -2 m: the boxes lay over each other); now it falls in behind, slower but at speed.
test('sim_carsAtTheMergeSideBySide_neverOverlapAndTheRampCarDoesNotStop', () => {
  for (const { name, main: mainLane, ramp: rampLane } of MERGES.slice(0, 1)) {   // the west merge's motorway lane is only 42 m long
    const sim = createTrafficSim(city, { seed: 1, capacity: 6 });
    const main = sim.spawn(mainLane, city.lane(mainLane).length - 50, 20, 1);
    const ramp = sim.spawn(rampLane, city.lane(rampLane).length - 50, 16, 1);
    assert.ok(main && ramp, `${name}: both cars fit`);
    for (const [car, lane] of [[main, mainLane], [ramp, rampLane]]) {
      car.plan = city.nextMovements(lane).find((id) => city.movement(id).to === city.movement(city.nextMovements(mainLane)[0]).to);
      car.goal = lane;
      car.goalMove = car.plan;
    }
    let worst = Infinity;
    let slowest = Infinity;
    for (let i = 0; i < 300; i++) {
      sim.step();
      worst = Math.min(worst, boxGap(main, ramp));
      if (i * STEP > 2) slowest = Math.min(slowest, ramp.v);
    }
    assert.ok(worst > -0.05, `${name}: smallest gap between the two boxes ${worst.toFixed(2)} m`);
    assert.ok(slowest > 3, `${name}: the ramp car's lowest speed ${slowest.toFixed(1)} m/s`);
  }
});

test('simulate_a1hSlipRoadMerges_carsOfRampAndMotorwayNeverOverlap', () => {
  for (const seed of [1, 2, 3]) {
    const report = simulate(city, { holds, cars: 60, minutes: 5, seed, around: [-5101, -2906, 250] });
    assert.equal(report.overlappingPairs, 0, `seed ${seed}: overlap steps over 5 cm (places: ${JSON.stringify(report.faultPlaces)})`);
    assert.equal(report.stuckCars, 0, `seed ${seed}: no car stands for good`);
  }
});
