// #2691: the Hunter -- a second Swiss Air Force jet beside the Venom, flown on the Venom's model with its own numbers.
// Pure (no three.js, no DOM), tested with `node --test tests/hunter.test.mjs`. huntermesh.js loads assets/hunter.glb and
// wraps it, game.js reaches both only through one dynamic import on the first pick, so nothing of it is in the start.
// Spec: docs/superpowers/specs/2026-12-26-hunter-jet-design.md
import { JET, JET_STAND, jetCams, jetSide } from './jet.js';
import { JET_GAUGE, cockpitAt } from './jetcockpit.js';

// The model's frame (assets/hunter.glb, measured 2026-12-26): metres, +x to the nose, y up with the wheels on 0, z to
// starboard, origin mid-length on the centre line, no node transforms.
export const HUNTER = {
  length: 14, span: 10.38, top: 4.47,                 // top = the fin's tip
  canopy: { x0: 3.35, x1: 5.28 },                     // the glass, along x
  head: [3.99, 2.54, 0.07],                           // the pilot figure's head centre, the eye's place
  exhaust: { x: -6.46, y: 1.89, z: -0.09, r: 0.29 },  // the pipe's centre
  flame: { x: -7.3, y: 1.89 },                        // where the afterburner's cones start, just behind the pipe's end
  // the wing's top surface where a look sideways from the seat finds it: the leading and trailing edge at the root, the
  // height of the upper surface there, and how far the outboard end of the drawn slab goes back (the model's leading edge
  // runs from x 2.7 at the root to about 0.7 at 3 m out)
  colours: { body: '#4c5257', red: '#c8302a' },        // what the drawn cabin takes from the airframe: its grey and the airspeed dial's redline
  wing: { lead: 2.7, trail: -1.6, top: 1.95, sweep: 1.9 },
};

// the Venom's flight model on the Hunter's numbers: faster in level flight (203 m/s, 304 with N), quicker in the roll,
// and it needs more speed to lift off, to stay up and to loop. The strip is 529 m long and it lifts off after 84 m.
export const HUNTER_JET = { ...JET, accel: 13, drag: 0.0625, vRotate: 42, vLiftAuto: 52, vStall: 35, vFull: 50,
  rollRateMax: 1.8, rollSpin: 3, vLoop: 90, loopRate: 0.75, vRoll: 50, topH: 4.5 };

// the pilot's eye: the head's centre on the centre line
export const HUNTER_EYE = { x: HUNTER.head[0], y: HUNTER.head[1], z: 0 };
const { wing } = HUNTER;
export const HUNTER_COCKPIT = cockpitAt(HUNTER_EYE, { dx0: wing.trail - HUNTER_EYE.x, dx1: wing.lead - HUNTER_EYE.x,
  dy0: wing.top - 0.03 - HUNTER_EYE.y, dy1: wing.top + 0.03 - HUNTER_EYE.y, sweep: wing.sweep });

// the flyer row game.js puts under FLYERS.hunter once the module is loaded: no `board`, it has no display mount; the
// airspeed dial runs to 1200 km/h because 304 m/s with N would peg the Venom's 1000
export const HUNTER_FLYER = { cfg: HUNTER_JET, stand: JET_STAND, cams: jetCams(1.9, 0.024), side: jetSide(1.9), eye: HUNTER_EYE,
  gauge: { ...JET_GAUGE, vMax: 1200 }, probe: HUNTER_COCKPIT.probe, jet: true };
