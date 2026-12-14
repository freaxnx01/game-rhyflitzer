// tourer.js — the Rhy Tourer vehicle table entry: a 1964 grand tourer look-alike, paintable, silver birch from the factory,
// no badge, no lettering, no plate. Pure module: no DOM, no three.js, so node --test can import it. The model is a glTF file
// (assets/tourer.glb, tools/prepare-tourer.mjs).
//
// The 1964 numbers: the 4.0 l straight six in the nose, 282 bhp, rear-wheel drive, 233 km/h (64.7 m/s), five gears,
// 1.465 t; a long, calm GT that carries its speed rather than darting about; 2.54 m wheelbase; right-hand drive.
export const TOURER = {
  type: 'sport',   // #493: the gallery's type chip
  since: '2026-12-14',   // #2051: the NEW label shows until 30 days after this date (merge date of 3116a2c)
  model: 'gltf', gltf: { id: 'tourer', url: './assets/tourer.glb', fallback: 'compact' }, scale: 1.0, paint: true, defaultPaint: 'birch',
  wheels: [[1.27, 0.712], [-1.27, 0.712]], wheelR: 0.35,   // the model's own wheel nodes: x ±1.27, |z| 0.712, r 0.35
  drive: { top: 64.7, topNitro: 90, accel: 15, accelNitro: 32, brake: 25, reverse: 8, reverseMax: 13, grip: 9, gripHandbrake: 1.4, steerRate: 2.6, airSteer: 0.4 },
  mass: 1.2, engineAt: [1.5, 0.75, 0], collision: { shape: 'circle', r: 1.2 },
  camera: { chase: { dist: 6.9, h: 2.4 }, near: { dist: 4.6, h: 1.7 }, cockpit: { eye: [-0.25, 1.05, 0.35] }, bumper: { eye: [2.2, 0.5, 0] }, drone: { dist: 18, h: 12 } },
  sound: { gears: [0, 50, 85, 125, 170, 999],
    engine: { cylinders: 6, idleRpm: 750, shiftRpm: 5500, limitRpm: 5800, topKmh: 233, harmonics: [{ mul: 0.5, gain: 0.3, detune: -7 }, { mul: 1, gain: 1, detune: 0 }, { mul: 1.5, gain: 0.4, detune: 4 }, { mul: 3, gain: 0.25, detune: -5 }, { mul: 4.5, gain: 0.1, detune: 7 }],
      filter: { idle: 400, open: 2600, offLoad: 0.5, q: 1.4 }, gain: { idle: 0.07, rev: 0.05, load: 0.1 }, shiftTime: 0.2, shiftDip: 0.6, nitroHiss: 0.07 },
    horn: { notes: [330, 415], dur: 0.8, gain: 0.22, band: 1300, wave: 'square' },
    crash: { weight: 1.2, thump: 66, noise: 1800, gain: 1 } },   // a smooth sixties straight six: even half-orders, five well-spaced gears, a plain two-tone horn
  blinkers: [[1.83, 0.73, 0.75], [-2.42, 0.61, 0.66]],   // in the head lamps and in the tail lamps
};