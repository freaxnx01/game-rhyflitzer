// #2695: the Mirage III S -- the fastest jet of the J list and the only one that lands with its nose high. Flown on the
// Venom's model with its own numbers. Pure (no three.js, no DOM), tested with `node --test tests/mirage.test.mjs`.
// miragemesh.js loads assets/mirage.glb and wraps it, game.js reaches both only through one dynamic import on the first
// pick, so nothing of it is in the start. Spec: docs/superpowers/specs/2026-12-26-mirage-jet-design.md
import { JET, JET_STAND, jetCams, jetSide } from './jet.js';
import { JET_GAUGE, cockpitAt } from './jetcockpit.js';
import { looping, rolling } from './plane.js';

// The model's frame (assets/mirage.glb, measured 2026-12-26): metres, +x to the nose, y up with the wheels on 0, z to
// starboard, no node transforms. The origin lies 0.3 m ahead of the main wheels, not mid-length as on the other jets: the
// nose angle below turns her about it, and pitched up by its full 0.2 rad the tail still clears the ground by 0.19 m.
// The model's frame (assets/mirage.glb, measured 2026-12-26): metres, +x to the nose, y up with the wheels on 0, z to
// starboard, no node transforms. The origin lies 0.3 m ahead of the main wheels, not mid-length as on the other jets: the
// nose angle below turns her about it, and pitched up by its full 0.2 rad the tail still clears the ground by 0.19 m.
// The model's frame (assets/mirage.glb, measured 2026-12-26): metres, +x to the nose, y up with the wheels on 0, z to
// starboard, no node transforms. The origin lies 0.3 m ahead of the main wheels, not mid-length as on the other jets: the
// nose angle below turns her about it, and pitched up by its full 0.2 rad the tail still clears the ground by 0.19 m.
export const MIRAGE = {
  length: 15.03, span: 8.2, top: 4.49,                // top = the fin's tip
  nose: 9.49, tail: -5.54,                            // the pitot's tip and the fin's rear end, along x
  canopy: { x0: 4.51, x1: 6.54 },                     // the glass, along x
  head: [4.94, 2.45, 0],                              // the pilot figure's head centre, the eye's place
  exhaust: { x: -4.5, y: 1.74, z: 0, r: 0.48 },       // the nozzle's centre
  flame: { x: -5, y: 1.74 },                          // where the afterburner's cones start, just behind the nozzle's rim
  colours: { body: '#565c62', red: '#c8302a' },       // what the drawn cabin takes from the airframe: its grey and the airspeed dial's redline
  // the wing's top surface where a look sideways from the seat finds it, 0.8 m out; the leading edge goes back 3.8 m to 3 m out
  wing: { lead: 3.1, trail: -3.39, top: 1.5, sweep: 3.8 },
};

// a delta: 234 m/s in level flight and over the speed of sound with N, but it needs more speed than any other jet to lift
// off, to stay up and to loop
export const MIRAGE_JET = { ...JET, accel: 14, drag: 0.058, vRotate: 52, vLiftAuto: 63, vStall: 44, vFull: 60,
  rollRateMax: 2.4, rollSpin: 4, vLoop: 100, loopRate: 0.8, vRoll: 58, topH: 4.5 };
// how far the nose stands over the flight path (rad), eased at `rate` rad/s: in the air `max` up to `slow` m/s and 0 from
// `fast`; on the ground 0 up to `down` and `max` from `up`
export const MIRAGE_NOSE = { max: 0.2, rate: 0.25, slow: 65, fast: 110, down: 32, up: 48 };

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// what the nose settles at: together with a climbing flight path never over `max`, so the tail stays off the grass
function noseTarget(s) {
  const N = MIRAGE_NOSE, room = Math.max(0, N.max - Math.max(0, s.pitch));
  if (s.ground) return Math.min(room, N.max * smooth(N.down, N.up, s.v));
  if (s.stalled || looping(s, MIRAGE_JET) || rolling(s, MIRAGE_JET)) return 0;
  return Math.min(room, N.max * (1 - smooth(N.slow, N.fast, s.v)));
}
export const stepNose = (was, s, dt) => was + clamp(noseTarget(s) - was, -MIRAGE_NOSE.rate * dt, MIRAGE_NOSE.rate * dt);

// the pilot's eye: the head's centre on the centre line
export const MIRAGE_EYE = { x: MIRAGE.head[0], y: MIRAGE.head[1], z: 0 };
const { wing } = MIRAGE;
export const MIRAGE_COCKPIT = cockpitAt(MIRAGE_EYE, { dx0: wing.trail - MIRAGE_EYE.x, dx1: wing.lead - MIRAGE_EYE.x,
  dy0: wing.top - 0.03 - MIRAGE_EYE.y, dy1: wing.top + 0.03 - MIRAGE_EYE.y, sweep: wing.sweep });

// the flyer row game.js puts under FLYERS.mirage once the module is loaded: its own HUD dial to 1500 km/h, and the nose rule
export const MIRAGE_FLYER = { cfg: MIRAGE_JET, stand: JET_STAND, cams: jetCams(1.9, 0.021), side: jetSide(1.9), eye: MIRAGE_EYE,
  gauge: { ...JET_GAUGE, vMax: 1500 }, probe: MIRAGE_COCKPIT.probe, jet: true, dial: 'fast', nose: stepNose };
