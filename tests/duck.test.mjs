// #1968: the Ente's table entry. Pure module, node --test only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DUCK } from '../duck.js';
import { buildableId } from '../gltfvehicle.js';
import { paintable, statBars } from '../carselect.js';
import { checkSound, gearAt } from '../sound.js';
import { checkCrash } from '../impact.js';

const glbJson = (path) => { const b = readFileSync(path); return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()); };

test('DUCK_Entry_HasTheShapeCheckVehicleExpects', () => {
  assert.equal(DUCK.model, 'gltf');
  assert.deepEqual(DUCK.gltf, { id: 'duck', url: './assets/duck.glb', fallback: 'compact', doubleSided: true });
  assert.equal(DUCK.type, 'everyday');
  assert.equal(DUCK.collision.shape, 'circle');
  assert.ok([DUCK.drive.top, DUCK.drive.accel, DUCK.drive.grip, DUCK.mass, DUCK.wheelR].every(Number.isFinite));
  assert.doesNotThrow(() => checkSound(DUCK.sound));
  assert.doesNotThrow(() => checkCrash(DUCK.sound.crash));
  assert.equal(DUCK.blinkers.length, 2);
});

test('DUCK_Paint_IsPaintableAndGreyFromTheFactory', () => {
  assert.equal(paintable(DUCK), true);
  assert.equal(DUCK.defaultPaint, 'charcoal');
});

test('DUCK_Drive_Is65KmhAndSlowerThanTheTinLizzie', () => {
  assert.equal(DUCK.drive.top, 18);
  assert.equal(Math.round(DUCK.drive.top * 3.6), 65);
  assert.equal(DUCK.sound.engine.topKmh, 65);
  assert.ok(DUCK.drive.topNitro > DUCK.drive.top && DUCK.drive.accelNitro > DUCK.drive.accel);
  assert.ok(statBars(DUCK).top <= 3, JSON.stringify(statBars(DUCK)));
});

test('DUCK_Gearbox_HasFourForwardGears', () => {
  assert.equal(gearAt(10, DUCK.sound.gears), 0);
  assert.equal(gearAt(60, DUCK.sound.gears), 3);
  assert.equal(gearAt(200, DUCK.sound.gears), 3);
});

test('DUCK_Wheels_MatchTheModelsWheelNodes', () => {
  // tools/prepare-duck.mjs: wheel centres x ±1.200, |z| 0.635 / 0.634, r 0.316
  assert.ok(Math.abs(DUCK.wheels[0][0] - DUCK.wheels[1][0] - 2.40) <= 0.01);
  for (const [, z] of DUCK.wheels) assert.ok(Math.abs(z - 0.635) <= 0.01, z);
  assert.equal(DUCK.wheelR, 0.316);
});

test('DUCK_StandsInWithTheCompactUntilLoaded', () => {
  assert.equal(buildableId('duck', DUCK, 'loading'), 'compact');
  assert.equal(buildableId('duck', DUCK, 'ready'), 'duck');
});

// #2130: the file's own materials must stay honest with the table entry's doubleSided flag -- a single-sided panel with no flag
// set is a back-face-culled door or side panel waiting to vanish, as in the 2026-12-15 attract still.
test('DUCK_Materials_AreDoubleSidedByFileOrByFlag', () => {
  const open = glbJson('assets/duck.glb').materials.filter((m) => !m.doubleSided).map((m) => m.name);
  assert.ok(open.length === 0 || DUCK.gltf.doubleSided === true, open.join());
});
test('DUCK_Glass_StaysBlendedAndOutOfTheFlag', () => {
  const m = glbJson('assets/duck.glb').materials.find((x) => x.name === 'Glass');
  assert.equal(m.alphaMode, 'BLEND');
});

// #2362: the simplifier deleted corners of the single-face paint panels (holes behind the rear fenders, a spike at the tail). A count
// cannot see a hole, but every build that had them kept under 7,000 paint triangles; the clean one keeps 11,192.
test('DUCK_Paint_KeepsItsPanelsThroughSimplification', () => {
  const j = glbJson('assets/duck.glb'), prims = j.meshes.flatMap((m) => m.primitives);
  const count = (list) => list.reduce((n, p) => n + j.accessors[p.indices].count / 3, 0);
  const paint = count(prims.filter((p) => j.materials[p.material].extras?.paint === true));
  assert.ok(paint >= 10000, `paint triangles ${paint}`);
  assert.ok(count(prims) <= 38000, `triangles ${count(prims)}`);
});
