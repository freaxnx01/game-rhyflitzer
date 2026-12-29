// #2787: the traffic cars are solid for the player: driving into one bounces off it and never goes through, a standing player is not pushed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { viewFromSlice } from '../poc/webgpu-zuerich/js/zuerich-worldview.js';
import { createCarSim } from '../poc/webgpu-zuerich/js/zuerich-carsim.js';

const ring = (x, z, a = 2.3, b = 0.9) => [[x + a, z + b], [x + a, z - b], [x - a, z - b], [x - a, z + b]];
const simWith = (rings) => {
  const view = viewFromSlice({ roads: [], buildings: [], water: [] });
  view.carRingsNear = () => rings;
  const sim = createCarSim(view);
  sim.setPose({ x: 0, z: 0, th: 0 });
  return sim;
};

test('step_drivingIntoATrafficCar_isStoppedAndBouncedBack', () => {
  const sim = simWith([ring(14, 0)]);
  let hit = false;
  for (let i = 0; i < 4 * 60; i++) {
    sim.step({ gas: true, nitro: 1, steer: 0 });
    assert.ok(sim.P.x < 14 - 2.3, `step ${i}: the front is still before the car (x ${sim.P.x.toFixed(2)})`);
    if (sim.P.vx < 0) hit = true;
  }
  assert.ok(hit, 'the car was thrown back');
});

test('step_standingPlayerInsideACarsBox_isNotPushed', () => {
  const sim = simWith([ring(0, 0.5, 2.3, 1.2)]);   // a car that overlaps the standing player
  for (let i = 0; i < 120; i++) sim.step({ gas: false, nitro: 0, steer: 0 });
  assert.equal(sim.P.x, 0);
  assert.equal(sim.P.z, 0);
});
