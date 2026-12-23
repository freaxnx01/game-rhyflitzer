// #2437: the reversing lights' rule, the lamp places and the beeper's beat. Pure module, node --test only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { REVERSING, REVERSE_LAMPS, BEEPER, isReversing, reverseLampSpot, hasBeeper, beeperStep } from '../reversing.js';
import { BLAZE } from '../blaze.js';
import { BULLDOG } from '../bulldog.js';
import { FIZZ } from '../fizz.js';
import { HARVESTER } from '../harvester.js';
import { HATCHBACK } from '../hatchback.js';
import { MIXER } from '../mixer.js';
import { TANKER } from '../tanker.js';

test('isReversing_OnlyBackwardsFasterThanTheThreshold', () => {
  assert.equal(isReversing(-0.6), true);
  for (const vf of [-0.5, -0.2, 0, 0.6, 20]) assert.equal(isReversing(vf), false, `vf ${vf}`);
});

test('isReversing_GasHeld_IsABounceNotReversing', () => {
  assert.equal(isReversing(-5, 1), false);
});

test('REVERSE_LAMPS_CoverEveryModelFile', () => {
  const ids = readdirSync(new URL('../assets/', import.meta.url)).filter(f => f.endsWith('.glb')).map(f => f.slice(0, -4));
  assert.deepEqual(Object.keys(REVERSE_LAMPS).sort(), ids.sort());
  for (const [id, [x, y, z]] of Object.entries(REVERSE_LAMPS)) assert.ok(x < -1 && y > 0.3 && z > 0.1, id);
});

test('reverseLampSpot_NoModelEntry_SitsInboardOfTheRearBlinker', () => {
  assert.deepEqual(reverseLampSpot('etype', [-2.15, 0.5, 0.55]), REVERSE_LAMPS.etype);
  const [x, y, z] = reverseLampSpot(null, [-2.22, 0.62, 0.86]);
  assert.deepEqual([x, y], [-2.22, 0.62]);
  assert.ok(Math.abs(z - (0.86 - REVERSING.inboard)) < 1e-9);
});

test('hasBeeper_OnlyTheLargeVehicles', () => {
  for (const def of [BLAZE, FIZZ, HARVESTER, MIXER, TANKER]) assert.equal(hasBeeper(def), true, def.gltf.id);
  for (const def of [BULLDOG, HATCHBACK]) assert.equal(hasBeeper(def), false, def.gltf.id);
});

test('beeperStep_BeepsAtOnceThenOncePerPeriod', () => {
  let t = null, beeps = 0;
  const run = (secs, on) => { for (let i = 0; i < Math.round(secs * 60); i++) { const s = beeperStep(t, 1 / 60, on); t = s.t; if (s.beep) beeps++; } };
  run(1 / 60, true); assert.equal(beeps, 1);
  run(2 * BEEPER.period + 0.1, true); assert.equal(beeps, 3);
  run(1, false); assert.equal(beeps, 3); assert.equal(t, null);
  run(1 / 60, true); assert.equal(beeps, 4);
});