# Plane propeller sound Implementation Plan (#1678)

**Goal:** the Super Cub plays a synthesized piston engine plus propeller beat instead of the heli rotor thump.
**Architecture:** a pure `propMix` plus `buildProp`/`applyProp` in `sound.js`, fed by two new input fields from `game.js`.
**Spec:** `docs/superpowers/specs/2026-12-10-plane-propeller-sound-design.md`.
Run only `node --test tests/sound.test.mjs`. No full browser suite, no Playwright: the voice is Web Audio, covered by the pure-mix tests.

## Global constraints

- The heli rotor sound must not change. Vanilla JS, no new dependency. Mark new comments with `#1678`.

## Task 1: pure mix (tests first)

**Files:** `sound.js`, `tests/sound.test.mjs`

- [ ] **Step 1: write the failing tests.** Add `propMix, PROP` to the import line of `tests/sound.test.mjs` and append:

```js
test('propMix: silent unless the plane flies, and silent when dead -- #1678', () => {
  assert.equal(propMix(IN({ fly: true, throttle: 1 })).gain, 0);   // the heli: no plane flag
  assert.equal(propMix(IN({ plane: true, fly: true, throttle: 1, dead: true })).gain, 0);
  assert.ok(propMix(IN({ plane: true, fly: true, throttle: 0 })).gain > 0);   // an idling prop still drones
});

test('propMix: throttle raises the drone pitch, the propeller beat and the level -- #1678', () => {
  const idle = propMix(IN({ plane: true, fly: true, throttle: 0 })), full = propMix(IN({ plane: true, fly: true, throttle: 1 }));
  assert.ok(full.f0 > idle.f0 && full.beat > idle.beat && full.gain > idle.gain);
  assert.equal(idle.f0, PROP.f0Idle);
  assert.equal(full.beat, PROP.beatIdle + PROP.beatPerThrottle);
});

test('propMix: throttle is clamped to 0..1 -- #1678', () => {
  assert.deepEqual(propMix(IN({ plane: true, fly: true, throttle: 5 })), propMix(IN({ plane: true, fly: true, throttle: 1 })));
  assert.deepEqual(propMix(IN({ plane: true, fly: true, throttle: -1 })), propMix(IN({ plane: true, fly: true, throttle: 0 })));
});

test('rotorMix: the plane plays no rotor thump, the heli still does -- #1678', () => {
  assert.equal(rotorMix(IN({ plane: true, fly: true, kmh: 100, load: 0.9 })).gain, 0);
  assert.ok(rotorMix(IN({ fly: true, kmh: 100 })).gain > 0);
});
```

- [ ] **Step 2:** run `node --test tests/sound.test.mjs`; the new tests fail (`propMix` missing).
- [ ] **Step 3: implement** in `sound.js` (`clamp` exists at line 9). After the `ROTOR` line add `PROP`, after `rotorMix` add `propMix`:

```js
// #1678 propeller: the Super Cub's flat-four drone (Hz) and the blade beat (Hz), both rising with the throttle
export const PROP = { f0Idle: 70, f0PerThrottle: 40, beatIdle: 18, beatPerThrottle: 16, gainIdle: 0.05, gainPerThrottle: 0.07, cutoff: 900, wash: 0.02 };

export function propMix(input) {
  if (!input.plane || input.dead) return { f0: PROP.f0Idle, beat: PROP.beatIdle, gain: 0, cutoff: PROP.cutoff };
  const th = clamp(input.throttle ?? 0, 0, 1);
  return { f0: PROP.f0Idle + PROP.f0PerThrottle * th, beat: PROP.beatIdle + PROP.beatPerThrottle * th,
    gain: PROP.gainIdle + PROP.gainPerThrottle * th, cutoff: PROP.cutoff };
}
```

and change the guard in `rotorMix` from `if (!input.fly)` to `if (!input.fly || input.plane)` (same returned silent object).

- [ ] **Step 4:** `node --test tests/sound.test.mjs` passes, including the existing rotor tests.
- [ ] **Step 5:** commit `feat(plane): propMix, a propeller engine mix for the Super Cub (#1678)`.

## Task 2: the Web Audio voice

**Files:** `sound.js`

- [ ] **Step 1:** add after `applyRotor`:

```js
// #1678 propeller voice: a sawtooth drone and a detuned octave through a lowpass, the level beaten by a sine at the blade rate, plus a little prop wash
export function buildProp(ac, dest) {
  const low = ac.createOscillator(), high = ac.createOscillator(); low.type = 'sawtooth'; high.type = 'triangle'; high.detune.value = 7;
  const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = PROP.cutoff;
  const pulse = ac.createGain(); pulse.gain.value = 0.6; const lfo = ac.createOscillator(), depth = ac.createGain(); lfo.frequency.value = PROP.beatIdle; depth.gain.value = 0.4; lfo.connect(depth); depth.connect(pulse.gain);
  const wash = ac.createBufferSource(); wash.buffer = noiseBuffer(ac, 2); wash.loop = true; const wf = ac.createBiquadFilter(); wf.type = 'lowpass'; wf.frequency.value = 500; const wg = ac.createGain(); wg.gain.value = PROP.wash; wash.connect(wf); wf.connect(wg);
  const out = ac.createGain(); out.gain.value = 0; low.connect(f); high.connect(f); f.connect(pulse); pulse.connect(out); wg.connect(out); out.connect(dest);
  low.start(); high.start(); lfo.start(); wash.start();
  return { low, high, lfo, f, out };
}

export function applyProp(n, mix, t) {
  n.low.frequency.setTargetAtTime(mix.f0, t, 0.25); n.high.frequency.setTargetAtTime(mix.f0 * 2, t, 0.25);
  n.lfo.frequency.setTargetAtTime(mix.beat, t, 0.25); n.f.frequency.setTargetAtTime(mix.cutoff, t, 0.2); n.out.gain.setTargetAtTime(mix.gain, t, 0.3);
}
```

Note: the prop wash noise is not gated by `mix.gain` through `pulse`, but it feeds `out`, whose gain is `mix.gain`, so it is silent with the voice.

- [ ] **Step 2:** `node --test tests/sound.test.mjs` stays green.
- [ ] **Step 3:** commit `feat(plane): buildProp/applyProp, the propeller voice (#1678)`.

## Task 3: wire it into the game

**Files:** `game.js`, `CHANGELOG.md`

- [ ] **Step 1:** line 124 import from `./sound.js`: add `propMix, buildProp, applyProp`.
- [ ] **Step 2:** `engineInput` (~4765): add `plane: PLANE.on, throttle: PLANE.on ? PLANE.st.throttle : 0` to the returned object; keep `fly` and `load` as they are.
- [ ] **Step 3:** SFX voice (~4692): declare `prp` where `rot` is declared (`grep -n "rot" game.js` within 4670-4700), and in `engine()` after `if (!rot) rot = buildRotor(a, a.master);` add `if (!prp) prp = buildProp(a, a.master);`.
- [ ] **Step 4:** in `update` (~4698) after `applyRotor(rot, rmix, t);` add `applyProp(prp, propMix(input), t);`. Mirror any place that mutes or stops `rot` (hold/mute/visibility) for `prp`.
- [ ] **Step 5:** if the SFX debug hook exposes `rmix`, expose the prop mix the same way (optional, no new browser test).
- [ ] **Step 6:** run `node --test tests/sound.test.mjs`.
- [ ] **Step 7:** CHANGELOG `[Unreleased]` entry, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`: "The **Super Cub** now sounds like a **propeller plane**: an engine drone and a propeller beat that rise with the throttle, no more helicopter thump." Commit `fix(plane): the Super Cub plays a propeller engine sound (#1678)`.

## Done when

Unit tests green, heli rotor tests unchanged and green, changelog entry present.
