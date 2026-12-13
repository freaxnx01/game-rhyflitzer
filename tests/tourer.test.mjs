// The Rhy Tourer's table entry. Pure module, node --test only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOURER } from '../tourer.js';
import { buildableId, paintOnSelect } from '../gltfvehicle.js';
import { paintable, statBars, PAINTS } from '../carselect.js';
import { checkSound, gearAt } from '../sound.js';
import { checkCrash } from '../impact.js';

test('TOURER_Entry_HasTheShapeCheckVehicleExpects', () => {
  assert.equal(TOURER.model, 'gltf');
  assert.equal(TOURER.type, 'sport');
  assert.deepEqual(TOURER.gltf, { id: 'tourer', url: './assets/tourer.glb', fallback: 'compact' });
  assert.deepEqual(TOURER.collision, { shape: 'circle', r: 1.2 });
  assert.ok([TOURER.drive.top, TOURER.drive.accel, TOURER.drive.grip, TOURER.mass, TOURER.wheelR].every(Number.isFinite));
  assert.doesNotThrow(() => checkSound(TOURER.sound));
  assert.doesNotThrow(() => checkCrash(TOURER.sound.crash));
  assert.equal(TOURER.blinkers.length, 2);
});

test('TOURER_Wheels_MatchTheModelsWheelNodes', () => {
  // tools/prepare-tourer.mjs: wheel centres x ±1.27, |z| 0.712, r 0.35
  assert.deepEqual(TOURER.wheels, [[1.27, 0.712], [-1.27, 0.712]]);
  assert.equal(TOURER.wheelR, 0.35);
});

test('TOURER_Drive_Is233KmhStraightSix', () => {
  assert.equal(Math.round(TOURER.drive.top * 3.6), 233);
  assert.equal(TOURER.sound.engine.topKmh, 233);
  assert.equal(TOURER.sound.engine.cylinders, 6);
});

test('TOURER_Gearbox_HasFiveForwardGears', () => {
  assert.equal(gearAt(10, TOURER.sound.gears), 0);
  assert.equal(gearAt(200, TOURER.sound.gears), 4);
});

test('TOURER_IsPaintable_SilverBirchFromTheFactory', () => {
  assert.equal(paintable(TOURER), true);
  assert.equal(TOURER.defaultPaint, 'birch');
  const birch = PAINTS.find(p => p.id === 'birch');
  assert.equal(birch.hex, '#c9cbc3');
  assert.equal(birch.nameKey, 'paintBirch');
  assert.equal(birch.finish.metalness, 0.5);
  assert.equal(birch.finish.roughness, 0.3);
  assert.equal(paintOnSelect(TOURER, 'navy'), 'birch', 'the factory navy switches to the tourer\'s silver birch');
  assert.equal(paintOnSelect(TOURER, 'meadow', true), 'meadow', 'a chosen paint stays');
  assert.equal(buildableId('tourer', TOURER, 'loading'), 'compact');
  assert.equal(buildableId('tourer', TOURER, 'ready'), 'tourer');
  assert.ok(statBars(TOURER).top >= 7);
});