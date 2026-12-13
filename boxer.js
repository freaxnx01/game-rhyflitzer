// boxer.js — the Rhy Boxer vehicle table entry (#862): a blue, gold-wheeled rally saloon look-alike (2006 Subaru Impreza WRX STI),
// fixed livery, unbranded -- no star emblem, no "STI"/"WRX"/lettering, no plate text, no decals. Pure module: no DOM, no three.js,
// so node --test can import it. The model is meant to be a glTF file (assets/boxer.glb, tools/prepare-boxer.mjs), built from the
// Sketchfab "2006 Subaru Impreza WRX STI" by iammoney45 (CC BY 4.0) -- see the model-asset note below.
//
// STI road-car numbers: 2.5 l turbo flat-four, 280 hp, all-wheel drive, 1.5 t, 250 km/h (69.4 m/s) flat out, six gears. All-wheel
// drive gives it strong, even grip rather than the Rhy Rally's tail-happy front-wheel-drive handbrake (gripHandbrake 1.8 vs the
// Rhy Rally's 1.2): it turns in hard without the tail swinging round. The boxer engine's uneven firing order is the one thing every
// Subaru has, and it names the sound -- strong half-order harmonics (mul 0.5 and 1.5) under the fundamental.
//
// Model-asset note: wheels/wheelR/blinkers below are placeholder geometry (the 2.525 m wheelbase of the real car, a plausible
// track and 17"-tyre radius), not yet the model's own wheel-node centres -- tools/prepare-boxer.mjs has not been run (it needs a
// SKETCHFAB_API_TOKEN to fetch the source model, the @gltf-transform/meshoptimizer toolchain to process it, and a GPU-capable
// browser to render-verify the result, none of which this environment has). assets/boxer.glb does not exist yet, so this entry is
// not wired into VEHICLES (game.js) -- every existing glTF entry there ships with its asset already committed, and wiring one in
// without it would 404 in the vehicle depot, which renders every vehicle's model at once. Replace the placeholder geometry with the
// tool's printed wheel centres once the model lands, and wire this entry into game.js alongside the credits and strings.
export const BOXER = {
  type: 'sport',   // #493: the gallery's type chip
  model: 'gltf', gltf: { id: 'boxer', url: './assets/boxer.glb', fallback: 'compact' }, scale: 1.0, paint: false,
  wheels: [[1.26, 0.75], [-1.26, 0.75]], wheelR: 0.33,   // placeholder: half the 2.525 m wheelbase, a plausible track and 17" tyre radius
  drive: { top: 69.4, topNitro: 95, accel: 17, accelNitro: 36, brake: 25, reverse: 8, reverseMax: 14, grip: 11, gripHandbrake: 1.8, steerRate: 2.7, airSteer: 0.4 },
  mass: 1.5, engineAt: [1.5, 0.7, 0], collision: { shape: 'circle', r: 1.25 },   // r 1.25: about 4.4 m long, like the estate's 4.57 m with the same r
  camera: { chase: { dist: 7.0, h: 2.5 }, near: { dist: 4.7, h: 1.8 }, cockpit: { eye: [-0.2, 1.2, -0.38] }, bumper: { eye: [2.25, 0.5, 0] }, drone: { dist: 18, h: 12 } },   // as estate.js
  sound: { gears: [0, 50, 85, 125, 170, 215, 999],
    engine: { cylinders: 4, idleRpm: 750, shiftRpm: 6500, limitRpm: 7000, topKmh: 250, harmonics: [{ mul: 0.5, gain: 0.6, detune: -8 }, { mul: 1, gain: 1, detune: 0 }, { mul: 1.5, gain: 0.35, detune: 6 }, { mul: 2, gain: 0.2, detune: -5 }],
      filter: { idle: 350, open: 2800, offLoad: 0.5, q: 1.6 }, gain: { idle: 0.07, rev: 0.06, load: 0.1 }, shiftTime: 0.12, shiftDip: 0.6, nitroHiss: 0.08 },
    horn: { notes: [349, 440], dur: 0.6, gain: 0.22, band: 1300, wave: 'square' },
    crash: { weight: 1.5, thump: 60, noise: 1900, gain: 1 } },   // a rumbling turbo flat-four: strong half-order harmonics, dark idle filter, a lower horn than the Rhy Rally's
  blinkers: [[2.0, 0.7, 0.74], [-2.15, 0.9, 0.68]],   // placeholder: in the head lamps and in the tail lamps, like the estate's
};
