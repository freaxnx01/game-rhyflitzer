// duck.js — the Ente / Tin Snail vehicle table entry (#1968): a Citroën 2CV look-alike, no badge, no lettering.
// The car the 1952 mode puts the player in (see eraCarIn / eraCarOut in timelayer.js).
// Pure module: no DOM, no three.js, so node --test can import it. The model is a glTF file (assets/duck.glb, tools/prepare-duck.mjs).
//
// 2CV numbers (the 1952 car): 375 cm³ air-cooled flat twin, 9 hp, about 65 km/h flat out (18 m/s), very slow off the line,
// four forward gears, soft long-travel suspension that leans hard and lets go early (low grip), 495 kg (light: loses more
// speed in a crash); 2.40 m wheelbase; left-hand drive; grey, a canvas roof.
export const DUCK = {
  type: 'everyday',   // #493: the gallery's type chip
  since: '2026-12-14',   // #2051: the NEW label shows until 30 days after this date
  // doubleSided (#2130): the source SketchUp panels are single faces, many facing inward -- single-sided they back-face cull away
  // (doors, side panels), and the seats show through the empty body. See gltfvehicle.js: doubleSidedMaterials.
  model: 'gltf', gltf: { id: 'duck', url: './assets/duck.glb', fallback: 'compact', doubleSided: true }, scale: 1.0, paint: true, defaultPaint: 'charcoal',
  wheels: [[1.2, 0.635], [-1.2, 0.635]], wheelR: 0.316,   // the model's own wheel nodes: x ±1.200, |z| 0.635 front / 0.634 rear, r 0.316
  drive: { top: 18, topNitro: 28, accel: 4.5, accelNitro: 11, brake: 11, reverse: 4, reverseMax: 6, grip: 5.5, gripHandbrake: 1.4, steerRate: 2.2, airSteer: 0.3 },
  mass: 0.6, engineAt: [1.35, 0.55, 0], collision: { shape: 'circle', r: 1.0 },
  camera: { chase: { dist: 6.6, h: 2.5 }, near: { dist: 4.4, h: 1.9 }, cockpit: { eye: [-0.05, 1.15, -0.3] }, bumper: { eye: [1.8, 0.6, 0] }, drone: { dist: 18, h: 12 } },
  sound: { gears: [0, 16, 32, 48, 999],
    engine: { cylinders: 2, idleRpm: 800, shiftRpm: 4200, limitRpm: 5000, topKmh: 65, harmonics: [{ mul: 0.5, gain: 0.9, detune: -8 }, { mul: 1, gain: 1, detune: 0 }, { mul: 2, gain: 0.5, detune: 7 }, { mul: 3, gain: 0.2, detune: -5 }],
      filter: { idle: 450, open: 2400, offLoad: 0.6, q: 1.8 }, gain: { idle: 0.07, rev: 0.06, load: 0.1 }, shiftTime: 0.4, shiftDip: 0.55, nitroHiss: 0.07 },
    horn: { notes: [1108], dur: 0.5, gain: 0.16, band: 2600, wave: 'square' },
    crash: { weight: 0.6, thump: 70, noise: 1600, gain: 1 } },   // a buzzy little twin: a loud half-order, a bright filter, long shifts; a thin high beep
  blinkers: [[1.69, 0.51, 0.66], [-1.89, 0.62, 0.66]],   // the amber lenses on the front wings and by the tail lamps
};
