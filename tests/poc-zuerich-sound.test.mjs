/* #1493: the Zürich PoC's engine input for sound.js, built from the car's speed and the throttle. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEngineInput } from '../poc/webgpu-zuerich/js/zuerich-sound-input.js';

test('engineInput_standing_isIdleNeutral', () => {
  const next = createEngineInput();
  const input = next({ speed: 0, gas: 0, nitro: 0 }, 1 / 60);
  assert.deepEqual(input, { kmh: 0, gas: 0, nitro: 0, air: false, fly: false, dead: false, off: false, accel: 0, climb: 0 });
});

test('engineInput_speedIsKmhAndSignless', () => {
  const next = createEngineInput();
  assert.equal(next({ speed: -10, gas: 0, nitro: 0 }, 0.1).kmh, 36);
});

test('engineInput_gettingFaster_accelIsPositiveAndSmoothed', () => {
  const next = createEngineInput();
  next({ speed: 0, gas: 1, nitro: 0 }, 0.1);
  const input = next({ speed: 1, gas: 1, nitro: 0 }, 0.1);   // 10 m/s^2 raw
  assert.ok(input.accel > 0 && input.accel < 10, String(input.accel));
});

test('engineInput_braking_accelIsNegative', () => {
  const next = createEngineInput();
  for (let i = 0; i < 30; i++) next({ speed: 10, gas: 0, nitro: 0 }, 0.1);   // settle at a steady 10 m/s
  assert.ok(next({ speed: 5, gas: 0, nitro: 0 }, 0.1).accel < 0);
});

test('engineInput_passesGasAndNitro', () => {
  const input = createEngineInput()({ speed: 5, gas: 1, nitro: 1 }, 0.05);
  assert.equal(input.gas, 1);
  assert.equal(input.nitro, 1);
});

test('engineInput_off_isPassedOnAndDefaultsToFalse', () => {   // #1779
  assert.equal(createEngineInput()({ speed: 5, gas: 1, nitro: 0, off: true }, 0.05).off, true);
  assert.equal(createEngineInput()({ speed: 5, gas: 1, nitro: 0 }, 0.05).off, false);
});

test('engineMix_offInput_isSilent', async () => {   // #1779: what sound.js does with the flag
  const { engineMix } = await import('../sound.js');
  const { BULLDOG } = await import('../bulldog.js');
  const input = createEngineInput()({ speed: 20, gas: 1, nitro: 1, off: true }, 0.05);
  const mix = engineMix({ rpm: 4000, gear: 2, shift: 0, load: 1, drift: 0 }, input, BULLDOG.sound.engine);
  assert.equal(mix.gain, 0);
  assert.equal(mix.road, 0);
  assert.equal(mix.hiss, 0);
});

test('sound_trafficHornBeforeAnySoundIsOn_isSilent', async () => {   // #2791: no AudioContext before the first key or pointer press
  globalThis.document = { hidden: false, addEventListener() {} };
  const { createSound } = await import('../poc/webgpu-zuerich/js/zuerich-sound.js');
  const sound = createSound({ speed: 0 }, () => ({ gas: 0, nitro: 0, off: false }), { addEventListener() {} });
  assert.equal(sound.state, 'off');
  assert.equal(sound.horn({ id: 1, x: 5, y: 0, z: 5, variant: 0 }), false);
  assert.doesNotThrow(() => sound.listen({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: -1 }));
});
