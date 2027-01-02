// #2783: the headless simulation (poc/webgpu-zuerich/tools/lane-sim.mjs) on the cross fixture: cars cross the junction one conflicting
// movement at a time, stay on their rails, never stand still for good, and a seed gives the same run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseLanes } from '../poc/webgpu-zuerich/js/zuerich-lanes.js';
import { simulate, seeded } from '../poc/webgpu-zuerich/tools/lane-sim.mjs';
import { createTrafficSim, AXLE_FRONT, AXLE_REAR } from '../poc/webgpu-zuerich/js/zuerich-traffic-sim.js';
import { nearestOnPolyline } from '../poc/webgpu-zuerich/js/zuerich-lane-geom.js';

const net = parseLanes(JSON.parse(readFileSync(new URL('./fixtures/lanes-cross.json', import.meta.url), 'utf8')));
const withoutCost = ({ stepMs, ...rest }) => rest;

test('simulate_twelveCarsOnTheCross_crossTheJunctionAndNeverGetStuck', () => {
  const result = simulate(net, { cars: 12, minutes: 4, seed: 7 });
  assert.ok(result.junctionsCrossed > 20, `cars drive: ${result.junctionsCrossed}`);
  assert.equal(result.stuckCars, 0);
  assert.ok(result.stepMs.mean >= 0);
});

test('simulate_sameSeed_givesTheSameRun_otherSeed_doesNot', () => {
  const a = withoutCost(simulate(net, { cars: 10, minutes: 2, seed: 3 }));
  const b = withoutCost(simulate(net, { cars: 10, minutes: 2, seed: 3 }));
  const c = withoutCost(simulate(net, { cars: 10, minutes: 2, seed: 4 }));
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
});

test('simulate_crowdedCross_reportsAJamHonestlyInsteadOfRemovingCars', () => {
  const result = simulate(net, { cars: 28, minutes: 6, seed: 5 });
  assert.equal(result.cars, 28);
  assert.equal(typeof result.stuckCars, 'number');
  assert.ok(result.respawns >= 0);
});

test('seeded_generator_isDeterministicAndInUnitRange', () => {
  const a = seeded(1);
  const b = seeded(1);
  for (let i = 0; i < 50; i++) {
    const v = a();
    assert.equal(v, b());
    assert.ok(v >= 0 && v < 1);
  }
});

// #2787: the pose is the middle of two axle points. What must be exact: both axle points lie on the car's path (the rail or the
// movement curve it is on) within 1 cm; the body's offset from that path is bounded by the sagitta of the chord between them.
test('step_carsOnTheCross_bothAxlePointsLieOnTheRail_andTheBodyOffsetIsBoundedByTheChordsSagitta', () => {
  const sim = createTrafficSim(net, { seed: 7, capacity: 24 });
  for (let i = 0; i < 16; i++) for (let k = 0; k < 40 && !sim.spawn(i % net.laneCount, 8 + (i * 5) % 30, 5, -1, 1.5); k++);
  const lines = (car) => {
    const out = [];
    const addMove = (m) => { if (m >= 0) { out.push(net.curve(m).pts, net.rail(net.movement(m).from).pts, net.rail(net.movement(m).to).pts); } };
    out.push(net.rail(car.lane).pts);
    addMove(car.move);
    addMove(car.tail);
    addMove(car.plan);
    return out;
  };
  const nearest = (car, x, z) => Math.min(...lines(car).map((pts) => nearestOnPolyline(pts, x, z).d));
  const f = { x: 0, z: 0, th: 0 };
  const r = { x: 0, z: 0, th: 0 };
  const m = { x: 0, z: 0, th: 0 };
  let checked = 0;
  let bent = 0;
  for (let step = 0; step < 6000; step++) {
    sim.step();
    for (const car of sim.cars) {
      sim.pathAt(car, car.len * AXLE_FRONT, f);
      sim.pathAt(car, car.len * AXLE_REAR, r);
      sim.pathAt(car, car.len * (AXLE_FRONT + AXLE_REAR) / 2, m);
      assert.ok(nearest(car, f.x, f.z) < 0.01, `front axle of car ${car.id} off its path by ${nearest(car, f.x, f.z)}`);
      assert.ok(nearest(car, r.x, r.z) < 0.01, `rear axle of car ${car.id} off its path by ${nearest(car, r.x, r.z)}`);
      assert.ok(Math.hypot(car.x - (f.x + r.x) / 2, car.z - (f.z + r.z) / 2) < 1e-9, 'the pose is the middle of the axle points');
      const sagitta = Math.hypot(m.x - (f.x + r.x) / 2, m.z - (f.z + r.z) / 2);
      assert.ok(nearest(car, car.x, car.z) <= sagitta + 0.01, `body offset ${nearest(car, car.x, car.z)} over the sagitta ${sagitta}`);
      if (sagitta > 0.02) bent++;
      checked++;
    }
    if (sim.cars.length < 16) for (let i = 0; i < 4; i++) sim.spawn((step + i * 3) % net.laneCount, 8, 5, -1, 1.5);
  }
  assert.ok(checked > 10000);
  assert.ok(bent > 20, `cars were seen in bends: ${bent}`);
});
