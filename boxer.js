// boxer.js — the Rhy Boxer vehicle table entry: a 2006 Subaru Impreza WRX STI look-alike, the rally saloon with the tall rear
// wing and the bonnet scoop, in the classic blue body / gold wheels livery (fixed, like the Rhy Rally's), no badge, no
// lettering. Pure module: no DOM, no three.js, so node --test can import it. The model is a glTF file (assets/boxer.glb,
// tools/prepare-boxer.mjs).
//
// STI road-car numbers: the 2.5 l turbo flat-four in the nose, 280 hp, all-wheel drive, 1.5 t, geared long — 250 km/h
// (69.4 m/s; the Rhy Rally's i20 WRC stops at 200), six gears. All-wheel drive reads as strong grip (11) and a handbrake
// that does not throw the tail out (1.8, against the i20's 1.2): this one corners on rails, where the little WRC car
// flicks. The engine note is the boxer rumble: strong half orders, a dark idle filter, a lower horn than the i20's.
export const BOXER = {
  type: 'sport',   // #493: the gallery's type chip
  since: '2026-12-13',   // #2051: the NEW label shows until 30 days after this date
  model: 'gltf', gltf: { id: 'boxer', url: './assets/boxer.glb', fallback: 'compact' }, scale: 1.0, paint: false,
  wheels: [[1.262, 0.721], [-1.263, 0.721]], wheelR: 0.338,   // the model's own wheel nodes: x 1.262 / -1.263, |z| 0.721, r 0.338
  drive: { top: 69.4, topNitro: 95, accel: 17, accelNitro: 36, brake: 25, reverse: 8, reverseMax: 14, grip: 11, gripHandbrake: 1.8, steerRate: 2.7, airSteer: 0.4 },
  mass: 1.5, engineAt: [1.5, 0.7, 0], collision: { shape: 'circle', r: 1.25 },
  camera: { chase: { dist: 7.0, h: 2.5 }, near: { dist: 4.7, h: 1.8 }, cockpit: { eye: [-0.2, 1.2, -0.38] }, bumper: { eye: [2.25, 0.5, 0] }, drone: { dist: 18, h: 12 } },
  sound: { gears: [0, 50, 85, 125, 170, 215, 999],
    engine: { cylinders: 4, idleRpm: 750, shiftRpm: 6500, limitRpm: 7000, topKmh: 250, harmonics: [{ mul: 0.5, gain: 0.6, detune: -7 }, { mul: 1, gain: 1, detune: 0 }, { mul: 1.5, gain: 0.35, detune: 5 }, { mul: 2, gain: 0.4, detune: -4 }, { mul: 3, gain: 0.15, detune: 6 }],
      filter: { idle: 350, open: 2800, offLoad: 0.5, q: 1.4 }, gain: { idle: 0.07, rev: 0.07, load: 0.12 }, shiftTime: 0.2, shiftDip: 0.55, nitroHiss: 0.1 },
    horn: { notes: [349, 440], dur: 0.7, gain: 0.22, band: 1300, wave: 'square' },
    crash: { weight: 1.5, thump: 60, noise: 1600, gain: 1 } },   // the boxer rumble: strong half orders and a dark idle filter, six gears, a lower horn than the i20's
  blinkers: [[2.02, 0.63, 0.76], [-1.95, 0.88, 0.78]],   // beside the head lamps and at the ends of the tail band
};
