// wedge.js — the Rhy Wedge vehicle table entry: a 1988-90 Countach-era wedge supercar look-alike, paintable, Swiss red from the
// factory, no badge, no lettering. Pure module: no DOM, no three.js, so node --test can import it. The model is a glTF file
// (assets/wedge.glb, tools/prepare-wedge.mjs).
//
// The wedge's figures: a 5.2 l V12 behind the seats, rear-wheel drive, 455 PS, 1490 kg, 290 km/h, five gears with a slow gated
// shifter; 2.5 m wheelbase, pop-up head lamps, 1.07 m roof — the lowest in the game. Left-hand drive. The old-school fast car:
// nearly as quick as the Rhy Hyper, with the least grip of the three sport cars, tail-happy.
export const WEDGE = {
  type: 'sport',   // #493: the gallery's type chip
  since: '2026-12-13',   // #2051: the NEW label shows until 30 days after this date
  model: 'gltf', gltf: { id: 'wedge', url: './assets/wedge.glb', fallback: 'compact' }, scale: 1.0, paint: true, defaultPaint: 'swiss',
  wheels: [[1.25, 0.793], [-1.25, 0.795]], wheelR: 0.286,   // the model's own wheel nodes: x ±1.25, |z| 0.792/0.794 front, 0.795 rear, r 0.286
  drive: { top: 80.6, topNitro: 102, accel: 18.5, accelNitro: 36, brake: 28, reverse: 8, reverseMax: 14, grip: 8.75, gripHandbrake: 1.1, steerRate: 2.5, airSteer: 0.4 },
  mass: 1.25, engineAt: [-0.9, 0.6, 0], collision: { shape: 'circle', r: 1.2 },
  camera: { chase: { dist: 7, h: 2.2 }, near: { dist: 4.6, h: 1.5 }, cockpit: { eye: [0.15, 0.95, -0.36] }, bumper: { eye: [2.15, 0.4, 0] }, drone: { dist: 18, h: 12 } },
  sound: { gears: [0, 55, 95, 140, 200, 999],
    engine: { cylinders: 12, idleRpm: 1000, shiftRpm: 7000, limitRpm: 7500, topKmh: 290, harmonics: [{ mul: 1, gain: 1, detune: 0 }, { mul: 2, gain: 0.5, detune: 4 }, { mul: 3, gain: 0.3, detune: -5 }, { mul: 6, gain: 0.15, detune: 6 }],
      filter: { idle: 400, open: 3200, offLoad: 0.5, q: 1.4 }, gain: { idle: 0.06, rev: 0.08, load: 0.12 }, shiftTime: 0.18, shiftDip: 0.7, nitroHiss: 0.09 },
    horn: { notes: [392, 494], dur: 0.7, gain: 0.22, band: 1500, wave: 'square' },
    crash: { weight: 1.25, thump: 70, noise: 1900, gain: 1 } },   // a big lazy V12: clean integer harmonics, slow gated shifts, a two-tone horn
  blinkers: [[1.80, 0.51, 0.72], [-1.98, 0.68, 0.70]],   // in the head lamps and in the tail lamp band
};
