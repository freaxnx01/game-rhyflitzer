// pony.js — the Rhy Pony vehicle table entry: a 1965 Ford Mustang convertible look-alike (roof down), yellow from the factory,
// paintable, no badge, no lettering. Pure module: no DOM, no three.js, so node --test can import it.
// The model is a glTF file (assets/pony.glb, tools/prepare-pony.mjs).
//
// Mustang numbers: the 289 V8 in the nose, 200 hp, rear-wheel drive, 185 km/h (51.4 m/s), four gears, 0-100 in about 9 s,
// 1.2 t; 2.69 m wheelbase; drum brakes and bias-ply tyres: less brake and grip than the Estate, a little tail-happy; left-hand drive.
export const PONY = {
  type: 'sport',   // #493: the gallery's type chip
  since: '2026-12-13',   // #2051: the NEW label shows until 30 days after this date
  model: 'gltf', gltf: { id: 'pony', url: './assets/pony.glb', fallback: 'compact' }, scale: 1.0, paint: true, defaultPaint: 'sunflower',
  wheels: [[1.351, 0.602], [-1.351, 0.602]], wheelR: 0.306,   // the model's own wheel nodes: x ±1.351, |z| 0.602, r 0.306
  drive: { top: 51.4, topNitro: 75, accel: 13, accelNitro: 28, brake: 18, reverse: 7, reverseMax: 11, grip: 8, gripHandbrake: 1.5, steerRate: 2.4, airSteer: 0.4 },
  mass: 1.2, engineAt: [1.7, 0.7, 0], collision: { shape: 'circle', r: 1.25 },
  camera: { chase: { dist: 7.0, h: 2.5 }, near: { dist: 4.7, h: 1.8 }, cockpit: { eye: [-0.25, 1.15, -0.38] }, bumper: { eye: [2.3, 0.5, 0] }, drone: { dist: 18, h: 12 } },
  sound: { gears: [0, 40, 75, 115, 999],
    engine: { cylinders: 8, idleRpm: 650, shiftRpm: 4500, limitRpm: 5000, topKmh: 185, harmonics: [{ mul: 0.5, gain: 0.6, detune: -8 }, { mul: 1, gain: 1, detune: 0 }, { mul: 1.5, gain: 0.3, detune: 6 }, { mul: 2, gain: 0.2, detune: -4 }],
      filter: { idle: 300, open: 1700, offLoad: 0.5, q: 1.3 }, gain: { idle: 0.07, rev: 0.05, load: 0.1 }, shiftTime: 0.3, shiftDip: 0.6, nitroHiss: 0.07 },
    horn: { notes: [349, 440], dur: 0.6, gain: 0.22, band: 1200, wave: 'square' },
    crash: { weight: 1.2, thump: 62, noise: 1700, gain: 1 } },   // a lazy 289 V8: heavy half orders, slow shifts, a plain two-tone horn
  blinkers: [[2.03, 0.32, 0.71], [-2.41, 0.6, 0.68]],   // in the front indicators and beside the tail lamps
};
