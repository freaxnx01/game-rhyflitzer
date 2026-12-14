// The Rhy Cat's table entry. Pure module, node --test only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ETYPE } from '../etype.js';
import { buildableId, paintOnSelect } from '../gltfvehicle.js';
import { paintable, statBars } from '../carselect.js';
import { checkSound, gearAt } from '../sound.js';
import { checkCrash } from '../impact.js';

test('ETYPE_Entry_HasTheShapeCheckVehicleExpects', () => {
  assert.equal(ETYPE.model, 'gltf');
  assert.equal(ETYPE.type, 'sport');
  assert.deepEqual(ETYPE.gltf, { id: 'etype', url: './assets/etype.glb', fallback: 'compact' });
  assert.deepEqual(ETYPE.collision, { shape: 'circle', r: 1.2 });
  assert.ok([ETYPE.drive.top, ETYPE.drive.accel, ETYPE.drive.grip, ETYPE.mass, ETYPE.wheelR].every(Number.isFinite));
  assert.doesNotThrow(() => checkSound(ETYPE.sound));
  assert.doesNotThrow(() => checkCrash(ETYPE.sound.crash));
  assert.equal(ETYPE.blinkers.length, 2);
});

test('ETYPE_Wheels_MatchTheModelsWheelNodes', () => {
  // tools/prepare-etype.mjs: wheel centres x ±1.219, |z| 0.64, r 0.323
  assert.deepEqual(ETYPE.wheels, [[1.219, 0.64], [-1.219, 0.64]]);
  assert.equal(ETYPE.wheelR, 0.323);
});

test('ETYPE_Drive_Is240KmhLikeTheFourPointTwo', () => {
  assert.equal(Math.round(ETYPE.drive.top * 3.6), 240);
  assert.equal(ETYPE.sound.engine.topKmh, 240);
  assert.equal(ETYPE.sound.engine.cylinders, 6);
});

test('ETYPE_Gearbox_HasFourForwardGears', () => {
  assert.equal(gearAt(10, ETYPE.sound.gears), 0);
  assert.equal(gearAt(300, ETYPE.sound.gears), 3);
});

test('ETYPE_IsPaintable_RacingGreenFromTheFactory', () => {
  assert.equal(paintable(ETYPE), true);
  assert.equal(ETYPE.defaultPaint, 'brg');
  assert.equal(paintOnSelect(ETYPE, 'navy'), 'brg', 'the factory navy switches to the cat\'s racing green');
  assert.equal(paintOnSelect(ETYPE, 'meadow', true), 'meadow', 'a chosen paint stays');
  assert.equal(buildableId('etype', ETYPE, 'loading'), 'compact');
  assert.equal(buildableId('etype', ETYPE, 'ready'), 'etype');
  assert.ok(statBars(ETYPE).top >= 7);
});
