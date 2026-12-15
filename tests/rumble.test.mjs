// The Rhy Rumble's table entry. Pure module, node --test only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RUMBLE } from '../rumble.js';
import { MODEL_T } from '../modelt.js';
import { buildableId, paintOnSelect } from '../gltfvehicle.js';
import { paintable } from '../carselect.js';
import { checkSound, gearAt } from '../sound.js';
import { checkCrash } from '../impact.js';

test('RUMBLE_Entry_HasTheShapeCheckVehicleExpects', () => {
  assert.equal(RUMBLE.model, 'gltf');
  assert.deepEqual(RUMBLE.gltf, { id: 'rumble', url: './assets/rumble.glb', fallback: 'compact' });
  assert.deepEqual(RUMBLE.collision, { shape: 'circle', r: 1.1 });
  assert.ok([RUMBLE.drive.top, RUMBLE.drive.accel, RUMBLE.drive.grip, RUMBLE.mass, RUMBLE.wheelR].every(Number.isFinite));
  assert.doesNotThrow(() => checkSound(RUMBLE.sound));
  assert.doesNotThrow(() => checkCrash(RUMBLE.sound.crash));
  assert.equal(RUMBLE.blinkers.length, 2);
});

test('RUMBLE_Drive_Is105KmhThreeSpeedQuickerThanTheTinLizzie', () => {
  assert.equal(Math.round(RUMBLE.drive.top * 3.6), 105);
  assert.equal(RUMBLE.sound.engine.topKmh, 105);
  assert.equal(RUMBLE.sound.engine.cylinders, 4);
  assert.equal(gearAt(200, RUMBLE.sound.gears), 2, 'three forward gears: 200 km/h sits in the third');
  assert.ok(RUMBLE.drive.top > MODEL_T.drive.top, 'quicker than the Tin Lizzie');
  assert.ok(RUMBLE.drive.accel > MODEL_T.drive.accel, 'faster off the line than the Tin Lizzie');
});

test('RUMBLE_IsPaintable_RhineBlueFromTheFactory', () => {
  assert.equal(paintable(RUMBLE), true);
  assert.equal(RUMBLE.defaultPaint, 'rhine');
  assert.equal(paintOnSelect(RUMBLE, 'navy'), 'rhine', 'the factory navy switches to Rhine blue');
  assert.equal(paintOnSelect(RUMBLE, 'meadow', true), 'meadow', 'a chosen paint stays');
  assert.equal(buildableId('rumble', RUMBLE, 'loading'), 'compact');
  assert.equal(buildableId('rumble', RUMBLE, 'ready'), 'rumble');
});

test('RUMBLE_Wheels_MatchTheModelsWheelNodes', () => {
  // tools/prepare-rumble.mjs: wheel centres x ±1.315, |z| 0.763, r 0.382
  assert.deepEqual(RUMBLE.wheels, [[1.315, 0.763], [-1.315, 0.763]]);
  assert.equal(RUMBLE.wheelR, 0.382);
});
