// The Rhy Wedge's table entry. Pure module, node --test only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WEDGE } from '../wedge.js';
import { buildableId, paintOnSelect } from '../gltfvehicle.js';
import { paintable, statBars } from '../carselect.js';
import { checkSound, gearAt } from '../sound.js';
import { checkCrash } from '../impact.js';

test('WEDGE_Entry_HasTheShapeCheckVehicleExpects', () => {
  assert.equal(WEDGE.model, 'gltf');
  assert.deepEqual(WEDGE.gltf, { id: 'wedge', url: './assets/wedge.glb', fallback: 'compact' });
  assert.deepEqual(WEDGE.collision, { shape: 'circle', r: 1.2 });
  assert.ok([WEDGE.drive.top, WEDGE.drive.accel, WEDGE.drive.grip, WEDGE.mass, WEDGE.wheelR].every(Number.isFinite));
  assert.doesNotThrow(() => checkSound(WEDGE.sound));
  assert.doesNotThrow(() => checkCrash(WEDGE.sound.crash));
  assert.equal(WEDGE.blinkers.length, 2);
});

test('WEDGE_Wheels_MatchTheModelsWheelNodes', () => {
  // tools/prepare-wedge.mjs: wheel centres x ±1.25, |z| 0.792/0.794 front / 0.795 rear, r 0.286
  assert.deepEqual(WEDGE.wheels, [[1.25, 0.793], [-1.25, 0.795]]);
  assert.equal(WEDGE.wheelR, 0.286);
});

test('WEDGE_Drive_IsA290KmhOldSchoolSupercar', () => {
  assert.equal(Math.round(WEDGE.drive.top * 3.6), 290);
  assert.equal(WEDGE.sound.engine.topKmh, 290);
  assert.equal(WEDGE.sound.engine.cylinders, 12);
  assert.ok(WEDGE.engineAt[0] < 0, 'the engine sits behind the seats');
  assert.ok(statBars(WEDGE).top >= 9);
});

test('WEDGE_Gearbox_HasFiveForwardGears', () => {
  assert.equal(gearAt(10, WEDGE.sound.gears), 0);
  assert.equal(gearAt(250, WEDGE.sound.gears), 4);
});

test('WEDGE_IsPaintable_SwissRedFromTheFactory', () => {
  assert.equal(paintable(WEDGE), true);
  assert.equal(WEDGE.defaultPaint, 'swiss');
  assert.equal(paintOnSelect(WEDGE, 'meadow', true), 'meadow', 'a chosen paint stays');
  assert.equal(buildableId('wedge', WEDGE, 'loading'), 'compact');
  assert.equal(buildableId('wedge', WEDGE, 'ready'), 'wedge');
});
