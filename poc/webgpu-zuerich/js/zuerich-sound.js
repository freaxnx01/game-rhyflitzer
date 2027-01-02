// #1493: a rudimentary engine for the PoC car, driven by the game's pure audio module (sound.js) with the bulldog's
// sound table, the way game.js drives it each frame: engineStep -> engineMix -> applyEngine. No DOM beyond the page's
// own events; the AudioContext is made on the first key or pointer press (the autoplay rule).
import { buildEngine, applyEngine, engineStep, engineMix } from '../../../sound.js';
import { BULLDOG } from '../../../bulldog.js';
import { createEngineInput } from './zuerich-sound-input.js';
import { playCarHorn, placeListener } from './zuerich-car-horn.js';

const MASTER_GAIN = 0.5;
const HORN_MIN_GAP = 2.5;   // s of audio time between two traffic horns, whoever asks (#2791)

/**
 * `car` gives `speed` (m/s, forward positive); `gas` and `nitro` come from `readInput()` (0 or 1), `off` (#1779) silences the engine. Returns `update(dt)`
 * for the frame loop and `state` ('off' before the first press, 'running' after, 'paused' while the tab is hidden).
 */
export function createSound(car, readInput, target = window) {
  const nextInput = createEngineInput();
  let context = null;
  let engine = null;
  let master = null;
  let lastHorn = -Infinity;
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
    master = context.createGain();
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
      master = null;
      lastHorn = -Infinity;
      engineState = idleEngineState();
    },
    get state() {
      if (!context) return 'off';
      return paused ? 'paused' : 'running';
    },
    /** #1779: true while the engine is switched off for the flight (`readInput().off`). */
    get muted() { return muted; },
    /**
     * #2791: one horn of a traffic car, placed in space at `event` { x, y, z, variant }. Silent (false) while the sound is off: before the
     * first press, while the tab is hidden, while the engine is muted for the flight -- and when another horn sounded a moment ago.
     */
    horn(event) {
      if (!context || paused || muted || context.state === 'suspended' || context.currentTime - lastHorn < HORN_MIN_GAP) return false;
      lastHorn = context.currentTime;
      playCarHorn(context, master, event);
      return true;
    },
    /** #2791: the listener of the traffic horns: the camera's place and the way it looks. */
    listen(eye, forward) {
      if (context) placeListener(context, eye, forward);
    },
    update(dt) {
      const input = nextInput({ speed: car.speed, ...readInput() }, dt);
      muted = input.off;
      if (!context) return;
      engineState = engineStep(engineState, input, BULLDOG.sound, dt);
      applyEngine(engine, engineMix(engineState, input, BULLDOG.sound.engine), context.currentTime);
    }
  };
}
