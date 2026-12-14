// rumble.js — the Rhy Rumble vehicle table entry (#864): a Ford Model A roadster look-alike, no badge, no plate, no lettering.
// Pure module: no DOM, no three.js, so node --test can import it. The model is a glTF file (assets/rumble.glb,
// tools/prepare-rumble.mjs): the author's Tudor sedan with the roof cut off above the beltline, a rear deck and a folded top added.
//
// Model A numbers: the 3.3 l L-head four, 40 hp, 105 km/h flat out (29.2 m/s), three forward gears, four-wheel mechanical brakes,
// 980 kg; 2.629 m wheelbase; 21-inch wire wheels; left-hand drive; Washington Blue, here Rhine blue.
export const RUMBLE = {
  type: 'everyday',   // #493: the gallery's type chip
  since: '2026-12-14',   // #2051: the NEW label shows until 30 days after this date
  model: 'gltf', gltf: { id: 'rumble', url: './assets/rumble.glb', fallback: 'compact' }, scale: 1.0, paint: true, defaultPaint: 'rhine',
  wheels: [[1.315, 0.763], [-1.315, 0.763]], wheelR: 0.382,   // the model's own wheel nodes: x ±1.315, |z| 0.763, r 0.382
  drive: { top: 29.2, topNitro: 42, accel: 7, accelNitro: 16, brake: 16, reverse: 5, reverseMax: 8, grip: 7, gripHandbrake: 1.4, steerRate: 2.2, airSteer: 0.3 },
  mass: 0.95, engineAt: [1.3, 0.85, 0], collision: { shape: 'circle', r: 1.1 },
  camera: { chase: { dist: 6.9, h: 2.6 }, near: { dist: 4.6, h: 1.9 }, cockpit: { eye: [-0.3, 1.45, -0.25] }, bumper: { eye: [1.75, 0.75, 0] }, drone: { dist: 18, h: 12 } },
  sound: { gears: [0, 25, 55, 999],
    engine: { cylinders: 4, idleRpm: 450, shiftRpm: 2000, limitRpm: 2300, topKmh: 105, harmonics: [{ mul: 0.5, gain: 0.6, detune: -6 }, { mul: 1, gain: 1, detune: 0 }, { mul: 2, gain: 0.3, detune: 5 }, { mul: 3, gain: 0.15, detune: -4 }],
      filter: { idle: 300, open: 1500, offLoad: 0.5, q: 1.3 }, gain: { idle: 0.07, rev: 0.05, load: 0.09 }, shiftTime: 0.3, shiftDip: 0.5, nitroHiss: 0.07 },
    horn: { notes: [175, 233], dur: 0.9, gain: 0.22, band: 800, wave: 'sawtooth' },
    crash: { weight: 1.0, thump: 62, noise: 1500, gain: 1 } },   // a livelier four than the T's: more revs, a brighter filter, a quicker shift; the ahooga klaxon
  blinkers: [[1.48, 1.05, 0.46], [-1.767, 0.77, 0.77]],   // in the head lamps and at the left tail lamp, like the real car's single one
};
