// The Rhy Pony's table entry. Pure module, node --test only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PONY } from '../pony.js';
import { buildableId, paintOnSelect } from '../gltfvehicle.js';
import { paintable } from '../carselect.js';
import { checkSound, gearAt } from '../sound.js';
import { checkCrash } from '../impact.js';

test('PONY_Entry_HasTheShapeCheckVehicleExpects', () => {
  assert.equal(PONY.model, 'gltf');
  assert.deepEqual(PONY.gltf, { id: 'pony', url: './assets/pony.glb', fallback: 'compact' });
  assert.deepEqual(PONY.collision, { shape: 'circle', r: 1.25 });
  assert.ok([PONY.drive.top, PONY.drive.accel, PONY.drive.grip, PONY.mass, PONY.wheelR].every(Number.isFinite));
  assert.doesNotThrow(() => checkSound(PONY.sound));
  assert.doesNotThrow(() => checkCrash(PONY.sound.crash));
  assert.equal(PONY.blinkers.length, 2);
});

test('PONY_Drive_Is185KmhV8FourSpeed', () => {
  assert.equal(Math.round(PONY.drive.top * 3.6), 185);
  assert.equal(PONY.sound.engine.topKmh, 185);
  assert.equal(PONY.sound.engine.cylinders, 8);
  assert.equal(gearAt(200, PONY.sound.gears), 3);
});

test('PONY_IsPaintable_YellowFromTheFactory', () => {
  assert.equal(paintable(PONY), true);
  assert.equal(PONY.defaultPaint, 'sunflower');
  assert.equal(paintOnSelect(PONY, 'navy'), 'sunflower', 'the factory navy switches to the pony\'s sunflower');
  assert.equal(paintOnSelect(PONY, 'meadow', true), 'meadow', 'a chosen paint stays');
  assert.equal(buildableId('pony', PONY, 'loading'), 'compact');
  assert.equal(buildableId('pony', PONY, 'ready'), 'pony');
});

test('PONY_Wheels_MatchTheModelsWheelNodes', () => {
  // tools/prepare-pony.mjs: wheel centres x ±1.351, |z| 0.602, r 0.306
  assert.deepEqual(PONY.wheels, [[1.351, 0.602], [-1.351, 0.602]]);
  assert.equal(PONY.wheelR, 0.306);
});
