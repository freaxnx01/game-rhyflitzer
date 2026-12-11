/* #1493: hold B to look back -- only the chase and near cameras do. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lookBackActive, lookBackSign } from '../poc/webgpu-zuerich/js/zuerich-lookback.js';

test('lookBackActive_bHeldInChaseOrNear_isTrue', () => {
  assert.equal(lookBackActive(new Set(['KeyB']), 'chase'), true);
  assert.equal(lookBackActive(new Set(['KeyW', 'KeyB']), 'near'), true);
});

test('lookBackActive_topView_ignoresB', () => {
  assert.equal(lookBackActive(new Set(['KeyB']), 'top'), false);
});

test('lookBackActive_bNotHeld_isFalse', () => {
  assert.equal(lookBackActive(new Set(['KeyW']), 'chase'), false);
});

test('lookBackSign_isMinusOneWhileLookingBack', () => {
  assert.equal(lookBackSign(true), -1);
  assert.equal(lookBackSign(false), 1);
});

// #1780: B while flying
import { flightLookBackActive } from '../poc/webgpu-zuerich/js/zuerich-lookback.js';
import { createFlight } from '../poc/webgpu-zuerich/js/zuerich-flight.js';

test('flightLookBackActive_bHeld_isTrueInAnyView', () => {
  assert.equal(flightLookBackActive(new Set(['KeyB'])), true);
  assert.equal(flightLookBackActive(new Set(['KeyW'])), false);
});

function flyingRig() {
  const car = { root: { position: { x: 0, y: 0, z: 0 } }, heading: 0, snapCamera() {} };
  const view = { heightAt: () => 0, box: { x0: -5000, x1: 5000, z0: -5000, z1: 5000 } };
  const flight = createFlight({ car, view });
  const camera = { position: { x: 0, y: 5, z: -10, set(x, y, z) { this.x = x; this.y = y; this.z = z; } }, target: null, lookAt(x, y, z) { this.target = { x, y, z }; } };
  flight.toggle(camera);
  return { flight, camera };
}
const settle = (flight, camera, down) => { for (let i = 0; i < 300; i++) flight.applyCamera(camera, 1 / 60, down); };
const facing = (camera, eye) => (camera.target.x - camera.position.x) * (eye.x - camera.position.x) + (camera.target.z - camera.position.z) * (eye.z - camera.position.z);

test('flight_bHeld_cameraTurnsToLookBackAndReturnsOnRelease', () => {
  const { flight, camera } = flyingRig();
  settle(flight, camera, new Set());
  assert.equal(flight.lookBack, false);
  const eye = flight.eye;
  const forwardDot = facing(camera, eye);
  assert.ok(forwardDot > 0, 'chase camera looks at the machine');
  settle(flight, camera, new Set(['KeyB']));
  assert.equal(flight.lookBack, true);
  const side = Math.sign(camera.position.z - eye.z);
  settle(flight, camera, new Set());
  assert.equal(flight.lookBack, false);
  assert.notEqual(Math.sign(camera.position.z - eye.z), side, 'the camera swapped sides while B was held');
});

test('flight_landing_clearsLookBack', () => {
  const { flight, camera } = flyingRig();
  settle(flight, camera, new Set(['KeyB']));
  flight.toggle(camera);
  assert.equal(flight.lookBack, false);
});
