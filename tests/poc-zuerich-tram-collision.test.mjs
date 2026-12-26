// PoC Zürich (#2685): trams are car obstacles -- the drawn modules' boxes fed to the car's wall response
// (pushOutOfRings) through the view's `tramRingsNear`, as the fountains are (#2681). The tram is kinematic: the car
// bounces off, a module's pose is never touched. A contact is counted as one hit per 2 s of contact-free time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tramRingsNear, tramHitText, TRAM_WIDTH } from '../poc/webgpu-zuerich/js/zuerich-tram-footprint.js';
import { viewFromSlice } from '../poc/webgpu-zuerich/js/zuerich-worldview.js';
import { createCarSim, STEP } from '../poc/webgpu-zuerich/js/zuerich-carsim.js';

const module = (x, z, th = 0, length = 7.5, y = 0) => ({ tram: 1, x, y, z, th, length });
const bounds = (ring) => ({
  x0: Math.min(...ring.map((p) => p[0])), x1: Math.max(...ring.map((p) => p[0])),
  z0: Math.min(...ring.map((p) => p[1])), z1: Math.max(...ring.map((p) => p[1]))
});

function carAt(modules, pose, { inTube = false } = {}) {
  const view = viewFromSlice({ roads: [], buildings: [], water: [] });
  view.tramRingsNear = (x, z, r, y) => tramRingsNear(modules, x, z, r, y);
  if (inTube) view.tunnels = { ...view.tunnels, inTube: () => true };
  const sim = createCarSim(view);
  sim.setPose(pose);
  return sim;
}
const drive = (sim, seconds, input) => { for (let i = 0; i < seconds / STEP; i++) sim.step(input); };
const GAS = { gas: true, steer: 0 };
const IDLE = { gas: false, steer: 0 };

test('tramRingsNear_moduleInReach_isItsBox', () => {
  const rings = tramRingsNear([module(10, 20, 0, 7.5)], 10, 20, 5, 0);
  assert.equal(rings.length, 1);
  assert.equal(rings[0].length, 4);
  const box = bounds(rings[0]);
  assert.ok(Math.abs(box.x1 - box.x0 - 7.5) < 1e-9);
  assert.ok(Math.abs(box.z1 - box.z0 - TRAM_WIDTH) < 1e-9);
  assert.equal(TRAM_WIDTH, 2.4);
});

test('tramRingsNear_turnedModule_isTurned', () => {
  const box = bounds(tramRingsNear([module(0, 0, Math.PI / 2, 7.5)], 0, 0, 5, 0)[0]);
  assert.ok(Math.abs(box.z1 - box.z0 - 7.5) < 1e-9);
  assert.ok(Math.abs(box.x1 - box.x0 - TRAM_WIDTH) < 1e-9);
});

test('tramRingsNear_moduleOutOfReach_isNone', () => {
  assert.deepEqual(tramRingsNear([module(100, 0)], 0, 0, 5, 0), []);
});

test('tramRingsNear_otherLevel_isNone', () => {
  assert.deepEqual(tramRingsNear([module(0, 0, 0, 7.5, 6)], 0, 0, 5, 0), [], 'a tram on a deck 6 m above the car');
  assert.deepEqual(tramRingsNear([module(0, 0, 0, 7.5, 0)], 0, 0, 5, 6), [], 'a tram 6 m below the car on a bridge');
  assert.equal(tramRingsNear([module(0, 0, 0, 7.5, 2.4)], 0, 0, 5, 0).length, 1, 'under 2.5 m apart is the same level');
});

test('tramRingsNear_noModules_isNone', () => {
  assert.deepEqual(tramRingsNear([], 0, 0, 5, 0), []);
});

test('step_carDrivesIntoAStandingTram_endsOutsideAndSlower', () => {
  const modules = [module(30, 0)];
  const before = { ...modules[0] };
  const sim = carAt(modules, { x: 0, z: 0, th: 0 });
  drive(sim, 6, GAS);
  const box = bounds(tramRingsNear(modules, 30, 0, 50, 0)[0]);
  assert.ok(sim.P.x < box.x0, `car centre ${sim.P.x} stays before the tram at ${box.x0}`);
  assert.ok(Math.hypot(sim.P.vx, sim.P.vz) < 5, 'the car does not keep its speed');
  assert.deepEqual(modules[0], before, 'the tram is kinematic');
  assert.ok(sim.tramHits >= 1);
});

test('step_carPassingBesideATram_isNotTouched', () => {
  const sim = carAt([module(30, 0)], { x: 0, z: 10, th: 0 });
  drive(sim, 6, GAS);
  assert.ok(sim.P.x > 50);
  assert.equal(sim.tramHits, 0);
});

test('step_staysInContactFor5Seconds_countsOneHit', () => {
  const tram = module(0, 0);
  const sim = carAt([tram], { x: -8, z: 0, th: 0 });
  for (let i = 0; i < 5 / STEP; i++) {
    tram.x = sim.P.x + 3; tram.z = sim.P.z;   // the tram keeps pressing into the standing car
    sim.step(IDLE);
    assert.ok(Number.isFinite(sim.P.x) && Number.isFinite(sim.P.z) && Number.isFinite(sim.P.th), 'finite pose');
  }
  assert.equal(sim.tramHits, 1);
});

test('step_secondContactAfter3Seconds_countsTwo', () => {
  const tram = module(0, 0);
  const sim = carAt([tram], { x: -8, z: 0, th: 0 });
  const press = (seconds) => { for (let i = 0; i < seconds / STEP; i++) { tram.x = sim.P.x + 3; tram.z = sim.P.z; sim.step(IDLE); } };
  press(0.5);
  tram.x = 500;   // away
  drive(sim, 3, IDLE);
  press(0.5);
  assert.equal(sim.tramHits, 2);
});

test('resetTramHits_clearsTheCounter', () => {
  const sim = carAt([module(30, 0)], { x: 0, z: 0, th: 0 });
  drive(sim, 6, GAS);
  assert.ok(sim.tramHits >= 1);
  sim.resetTramHits();
  assert.equal(sim.tramHits, 0);
});

test('step_insideATunnelTube_noHit', () => {
  const sim = carAt([module(30, 0)], { x: 0, z: 0, th: 0 }, { inTube: true });
  drive(sim, 6, GAS);
  assert.equal(sim.tramHits, 0);
  assert.ok(sim.P.x > 50, 'drove through');
});

test('step_viewWithoutTrams_drivesAsBefore', () => {
  const view = viewFromSlice({ roads: [], buildings: [], water: [] });
  assert.deepEqual(view.tramRingsNear(0, 0, 50, 0), []);
  const sim = createCarSim(view);
  sim.setPose({ x: 0, z: 0, th: 0 });
  drive(sim, 6, GAS);
  assert.ok(sim.P.x > 50);
  assert.equal(sim.tramHits, 0);
});

test('tramHitText_deAndEn', () => {
  assert.equal(tramHitText('de', 3), 'Kollision mit Tram (3)');
  assert.equal(tramHitText('en', 3), 'Collision with tram (3)');
});
