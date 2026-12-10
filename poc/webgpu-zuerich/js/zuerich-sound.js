// #1493: a rudimentary engine for the PoC car, driven by the game's pure audio module (sound.js) with the bulldog's
// sound table, the way game.js drives it each frame: engineStep -> engineMix -> applyEngine. No DOM beyond the page's
// own events; the AudioContext is made on the first key or pointer press (the autoplay rule).
import { buildEngine, applyEngine, engineStep, engineMix } from '../../../sound.js';
import { BULLDOG } from '../../../bulldog.js';
import { createEngineInput } from './zuerich-sound-input.js';

const MASTER_GAIN = 0.5;

/**
 * `car` gives `speed` (m/s, forward positive); `gas` and `nitro` come from `readInput()` (0 or 1), `off` (#1779) silences the engine. Returns `update(dt)`
 * for the frame loop and `state` ('off' before the first press, 'running' after, 'paused' while the tab is hidden).
 */
export function createSound(car, readInput, target = window) {
  const nextInput = createEngineInput();
  let context = null;
  let engine = null;
  const idleEngineState = () => ({ rpm: BULLDOG.sound.engine.idleRpm, gear: 0, shift: 0, load: 0, drift: 0 });
  let engineState = idleEngineState();
  let paused = false;
  let muted = false;

  function start() {
    if (context) return;
    const AudioContextClass = target.AudioContext || target.webkitAudioContext;
    if (!AudioContextClass) return;
    context = new AudioContextClass();
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 4;
    limiter.ratio.value = 12;
    limiter.connect(context.destination);
    const master = context.createGain();
    master.gain.value = MASTER_GAIN;
    master.connect(limiter);
    engine = buildEngine(context, master, BULLDOG.sound.engine);
    if (!paused) context.resume();
  }

  function onVisibility() {
    paused = document.hidden;
    if (!context) return;
    if (paused) context.suspend();
    else context.resume();
  }

  target.addEventListener('keydown', start);
  target.addEventListener('pointerdown', start);
  document.addEventListener('visibilitychange', onVisibility);

  return {
    /** Closes the AudioContext: the page is 'off' again and the next key or pointer press starts a fresh one (`__poc.reset()`). */
    reset() {
      context?.close().catch(() => {});
      context = null;
      engine = null;
      engineState = idleEngineState();
    },
    get state() {
      if (!context) return 'off';
      return paused ? 'paused' : 'running';
    },
    /** #1779: true while the engine is switched off for the flight (`readInput().off`). */
    get muted() { return muted; },
    update(dt) {
      const input = nextInput({ speed: car.speed, ...readInput() }, dt);
      muted = input.off;
      if (!context) return;
      engineState = engineStep(engineState, input, BULLDOG.sound, dt);
      applyEngine(engine, engineMix(engineState, input, BULLDOG.sound.engine), context.currentTime);
    }
  };
}
