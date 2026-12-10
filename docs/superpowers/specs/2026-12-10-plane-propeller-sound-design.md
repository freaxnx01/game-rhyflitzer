# Super Cub propeller engine sound (#1678)

## Problem

The plane reuses the heli's rotor voice. `game.js:4765` builds the sound input with `fly: FLY.on || PLANE.on` and
`load: PLANE.on ? planeLoad(PLANE.st.throttle) : FLY.load`; `sound.js:83` `rotorMix` turns that into a slow
5.5 Hz blade thump of lowpassed noise (`buildRotor`, `sound.js:142`). In the plane that reads as a helicopter.
It should sound like a small piston plane: a droning engine plus a propeller beat that rises with the throttle.

## Design

- New pure `propMix(input)` in `sound.js`, next to `rotorMix`: returns `{ f0, beat, gain, cutoff }`.
  Silent (`gain: 0`) unless `input.plane`, and when `input.dead`. `f0` (drone, Hz), `beat` (propeller amplitude
  modulation, Hz) and `gain` rise with `input.throttle` (0..1, clamped). Constants live in an exported `PROP`.
- `rotorMix` returns `gain: 0` when `input.plane` is set, so the plane no longer plays the thump. The heli path
  (`input.fly` without `input.plane`) is untouched.
- New `buildProp(ac, dest)` / `applyProp(n, mix, t)` in `sound.js`: a sawtooth drone plus a detuned triangle octave
  through a lowpass, level modulated by a sine LFO at `beat` Hz, plus a little lowpassed noise for prop wash.
  Same smoothing (`setTargetAtTime`) as `applyRotor`.
- `game.js`: `engineInput` adds `plane: PLANE.on` and `throttle: PLANE.on ? PLANE.st.throttle : 0`. The SFX voice
  that builds the rotor (`game.js:4692`) also builds the prop voice, and `update` (`game.js:4698`) applies it.
- Everything is synthesized with the Web Audio API like the car engine. No audio file, no licence question.

## Assumptions

- **A1** [confirmed] Source of the sound: "Selbst erzeugt": synthesized with the Web Audio API like the car engine
  in sound.js: a droning piston engine plus a propeller beat that rises with the throttle. No audio file, no
  licence question.
- **A2** [high] A new pure mix function plus a build/apply pair beside the rotor ones, not a new vehicle preset.
  Rejected: reusing `buildEngine` with a plane preset: the car engine is gated off by `off: PLANE.on`
  (`game.js:4765`) and tied to gears and rpm the plane has no use for.
- **A3** [high] The throttle drives pitch, beat and level through a new `input.throttle`. Rejected: inverting
  `planeLoad` from `load` (`plane.js:41`, `0.3 + 0.6 * throttle`): needless coupling.
- **A4** [high] The heli keeps its rotor sound unchanged; `rotorMix` is only silenced when `input.plane`.
  `game.js:4765` sets `fly` for both vehicles, so the new flag is the discriminator.
- **A5** [med] Other players' planes seen over the net are out of scope; only the local plane gets the new voice.
  Evidence: the sound input at `game.js:4765` describes the local vehicle only.
- **A6** [med] The numbers in `PROP` (drone 70-110 Hz, beat 18-34 Hz, gain) are a first guess by ear for a small
  flat-four; final tuning is for the playtest. The tests fix only the ordering (idle < full throttle) and the
  silence rules.
- **A7** [high] A dead (wrecked) plane is silent, like the car engine (`input.dead`, `sound.js:68`).

## Consequences

- The plane's mix gets a second continuously running oscillator voice while the game runs; negligible CPU.
- Existing `rotorMix` heli tests stay valid; a plane produces no rotor gain any more.

## Acceptance Criteria

- In the plane, no 5.5 Hz blade thump is audible; a droning engine with a propeller beat plays instead.
- Throttle up raises the drone pitch, the beat rate and the level; idle is clearly quieter and lower.
- The helicopter still plays its rotor sound, unchanged.
- On foot, in a car or in the heli, no propeller voice plays.
- `node --test tests/sound.test.mjs` passes, including the new `propMix` and `rotorMix` tests.
