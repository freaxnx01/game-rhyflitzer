// #2794: a pose without a heading must never make the car's state or the chase camera NaN. The patrol's start put the car down on
// { x, z } alone (the centre of an area): the heading became undefined, P.x / P.z / P.th NaN, and the chase camera's eye with them --
// for good, because Vector3.lerp keeps NaN. Every picture of the session was black (the page kept running, the findings were fine).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { viewFromSlice } from '../poc/webgpu-zuerich/js/zuerich-worldview.js';
import { createCarSim } from '../poc/webgpu-zuerich/js/zuerich-carsim.js';

const emptyView = () => viewFromSlice({ roads: [], buildings: [], water: [], props: [] });

test('setPose_withoutHeading_keepsTheCarsHeading', () => {
  const sim = createCarSim(emptyView());
  sim.setPose({ x: 10, z: 20, th: 1.25 });
  sim.setPose({ x: -297, z: -299 });
  assert.deepEqual([sim.P.x, sim.P.z, sim.P.th], [-297, -299, 1.25]);
});

test('setPose_withANonFiniteHeading_keepsTheCarsHeading', () => {
  const sim = createCarSim(emptyView());
  sim.setPose({ x: 0, z: 0, th: 0.5 });
  for (const th of [undefined, null, NaN, Infinity]) {
    sim.setPose({ x: 5, z: 5, th });
    assert.equal(sim.P.th, 0.5, `heading ${th}`);
  }
});

test('setPose_withoutHeading_leavesEveryStateFieldFinite', () => {
  const sim = createCarSim(emptyView());
  sim.setPose({ x: -297, z: -299 });
  sim.step({ gas: true, nitro: 0, steer: 0 });
  assert.ok(Object.values(sim.P).every(Number.isFinite), JSON.stringify(sim.P));
});

test('setPose_withAHeading_takesIt', () => {
  const sim = createCarSim(emptyView());
  sim.setPose({ x: 0, z: 0, th: -2.5 });
  assert.equal(sim.P.th, -2.5);
});
