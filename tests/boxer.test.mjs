// The Rhy Boxer's table entry. Pure module, node --test only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOXER } from '../boxer.js';
import { RALLY } from '../rally.js';
import { buildableId, paintOnSelect } from '../gltfvehicle.js';
import { paintable, statBars } from '../carselect.js';
import { checkSound, gearAt } from '../sound.js';
import { checkCrash } from '../impact.js';

test('BOXER_Entry_HasTheShapeCheckVehicleExpects', () => {
  assert.equal(BOXER.model, 'gltf');
  assert.equal(BOXER.type, 'sport');
  assert.deepEqual(BOXER.gltf, { id: 'boxer', url: './assets/boxer.glb', fallback: 'compact' });
  assert.deepEqual(BOXER.collision, { shape: 'circle', r: 1.25 });
  assert.ok([BOXER.drive.top, BOXER.drive.accel, BOXER.drive.grip, BOXER.mass, BOXER.wheelR].every(Number.isFinite));
  assert.doesNotThrow(() => checkSound(BOXER.sound));
  assert.doesNotThrow(() => checkCrash(BOXER.sound.crash));
  assert.equal(BOXER.blinkers.length, 2);
});

test('BOXER_Wheels_MatchTheModelsWheelNodes', () => {
  // tools/prepare-boxer.mjs: wheel centres x 1.262 / -1.263, |z| 0.721, r 0.338
  assert.deepEqual(BOXER.wheels, [[1.262, 0.721], [-1.263, 0.721]]);
  assert.equal(BOXER.wheelR, 0.338);
});

test('BOXER_Drive_Is250KmhWithAllWheelGrip', () => {
  assert.equal(Math.round(BOXER.drive.top * 3.6), 250);
  assert.equal(BOXER.sound.engine.topKmh, 250);
  assert.equal(BOXER.drive.grip, 11);
  assert.equal(BOXER.drive.gripHandbrake, 1.8);
  assert.equal(BOXER.mass, 1.5);
});

test('BOXER_Gearbox_HasSixForwardGears', () => {
  assert.equal(gearAt(10, BOXER.sound.gears), 0);
  assert.equal(gearAt(240, BOXER.sound.gears), 5);
});

test('BOXER_Bars_DifferFromTheRhyRally', () => {
  assert.notDeepEqual(statBars(BOXER), statBars(RALLY));
  assert.ok(BOXER.drive.top > RALLY.drive.top);
});

test('BOXER_Livery_IsFixed_NotPaintable', () => {
  assert.equal(paintable(BOXER), false);
  assert.equal(paintOnSelect(BOXER, 'meadow', true), 'meadow', 'a chosen paint stays for the next car');
  assert.equal(buildableId('boxer', BOXER, 'loading'), 'compact');
  assert.equal(buildableId('boxer', BOXER, 'ready'), 'boxer');
});
