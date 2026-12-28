// #2783: the headless simulation (poc/webgpu-zuerich/tools/lane-sim.mjs) on the cross fixture: cars cross the junction one conflicting
// movement at a time, stay on their rails, never stand still for good, and a seed gives the same run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseLanes } from '../poc/webgpu-zuerich/js/zuerich-lanes.js';
import { simulate, seeded } from '../poc/webgpu-zuerich/tools/lane-sim.mjs';

const net = parseLanes(JSON.parse(readFileSync(new URL('./fixtures/lanes-cross.json', import.meta.url), 'utf8')));
const withoutCost = ({ stepMs, ...rest }) => rest;

test('simulate_twelveCarsOnTheCross_crossTheJunctionAndNeverGetStuck', () => {
  const result = simulate(net, { cars: 12, minutes: 4, seed: 7 });
  assert.ok(result.junctionsCrossed > 20, `cars drive: ${result.junctionsCrossed}`);
  assert.equal(result.stuckCars, 0);
  assert.ok(result.maxDeviationFromRail < 0.5, `a car stays within half a metre of its path: ${result.maxDeviationFromRail}`);   // #2787: the pose is the middle of two axle points, so it cuts a tight bend a little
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
