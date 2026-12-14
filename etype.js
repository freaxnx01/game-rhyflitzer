// etype.js — the Rhy Cat (de: Rhy Katz) vehicle table entry: a 1960s British sports coupé look-alike, the fastback with the long
// bonnet and the round headlamps, paintable, British racing green from the factory, no badge, no lettering. Pure module: no DOM,
// no three.js, so node --test can import it. The model is a glTF file (assets/etype.glb, tools/prepare-etype.mjs).
//
// Series 1 4.2 numbers: the 4.2 l XK straight six under the long bonnet, 265 hp, rear-wheel drive, 240 km/h (66.7 m/s),
// four gears, 0-100 in about 7 s, 1250 kg; 2.438 m wheelbase; left-hand drive as the model.
export const ETYPE = {
  type: 'sport',   // #493: the gallery's type chip
  since: '2026-12-14',   // #2051: the NEW label shows until 30 days after this date
  model: 'gltf', gltf: { id: 'etype', url: './assets/etype.glb', fallback: 'compact' }, scale: 1.0, paint: true, defaultPaint: 'brg',
  wheels: [[1.219, 0.64], [-1.219, 0.64]], wheelR: 0.323,   // the model's own wheel nodes: x ±1.219, |z| 0.64, r 0.323
  drive: { top: 66.7, topNitro: 92, accel: 16, accelNitro: 33, brake: 24, reverse: 8, reverseMax: 13, grip: 9, gripHandbrake: 1.3, steerRate: 2.7, airSteer: 0.4 },
  mass: 1.1, engineAt: [1.4, 0.7, 0], collision: { shape: 'circle', r: 1.2 },
  camera: { chase: { dist: 6.9, h: 2.4 }, near: { dist: 4.6, h: 1.7 }, cockpit: { eye: [-0.45, 1.05, -0.35] }, bumper: { eye: [2.3, 0.5, 0] }, drone: { dist: 18, h: 12 } },
  sound: { gears: [0, 55, 100, 160, 999],
    engine: { cylinders: 6, idleRpm: 700, shiftRpm: 5200, limitRpm: 5800, topKmh: 240, harmonics: [{ mul: 0.5, gain: 0.25, detune: -6 }, { mul: 1, gain: 1, detune: 0 }, { mul: 1.5, gain: 0.45, detune: 4 }, { mul: 3, gain: 0.3, detune: -5 }, { mul: 4.5, gain: 0.12, detune: 7 }],
      filter: { idle: 400, open: 2800, offLoad: 0.5, q: 1.4 }, gain: { idle: 0.07, rev: 0.05, load: 0.1 }, shiftTime: 0.2, shiftDip: 0.6, nitroHiss: 0.07 },
    horn: { notes: [330, 415], dur: 0.8, gain: 0.22, band: 1300, wave: 'square' },
    crash: { weight: 1.1, thump: 66, noise: 1800, gain: 1 } },   // a revvy sixties straight six: half-order harmonics, four well-spaced gears, a two-tone horn
  blinkers: [[1.9, 0.56, 0.65], [-2.15, 0.5, 0.55]],   // in the head lamps and in the tail lamps
};
