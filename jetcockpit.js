// #2132: the Venom J-1648's cockpit -- the numbers its drawn cabin is built from and the jet's own dial scales. Pure (no
// three.js, no DOM), tested with `node --test tests/jetcockpit.test.mjs`; venomcockpit.js turns these into geometry, the
// way planemesh.js turns cubshape.js's COCKPIT into the Cub's cabin.
//
// Every number is given relative to the pilot's eye (jet.js JET_EYE), so the cabin follows the eye if it ever moves:
// dx is metres ahead along the jet's +x (to the nose), dy metres up from the eye line, z the jet's own across-the-span
// axis. cockpitAt(eye) adds the eye back on and hands out the absolute boxes, bars and points the mesh file wants.
// Spec: docs/superpowers/specs/2026-12-19-venom-cockpit-design.md
import { GAUGE } from './cubshape.js';

// the jet's dials: airspeed to 1000 km/h (JET's 175 m/s top speed is 630, 262 with the afterburner 943, jet.js), the
// altimeter as the Cub's one turn per 1000 m, and the rpm dial read as a throttle percentage with no idle offset
export const JET_GAUGE = { ...GAUGE, vMax: 1000, rpmIdle: 0, rpmRange: 100, rpmMax: 100 };

// the main camera's vertical field of view (game.js); a point dy over the eye line at dx ahead lands at this NDC y
export const CAM_FOV = 62;
export const ndcY = (dx, dy) => (dy / dx) / Math.tan(CAM_FOV / 2 * Math.PI / 180);

// the four dials, left to right as the pilot reads them, with the Cub's keys so tickCockpit and the gauges read-back
// (planemesh.js, game.js) need no change
const DIALS = [['airspeed', -0.21], ['altitude', -0.07], ['rpm', 0.07], ['compass', 0.21]];
const DIAL_R = 0.06;

// #2594: the canopy's cross-section, a flattened half-ellipse standing on the sill: hoopY is the glass's height over the
// centre line at z across the cabin, hoopPoint walks one hoop from its left foot (t 0) over the crown (0.5) to its right
// foot (1). The exponent keeps the glass high over the pilot's shoulders and the windscreen's arch over the HUD's
// heading tape (hudtape.js) -- a plain half-ellipse (2) would sag into both.
const HOOP_N = 2.6;
export function hoopY({ sill, top, hw }, z) {
  return sill + (top - sill) * Math.pow(1 - Math.pow(Math.min(Math.abs(z) / hw, 1), HOOP_N), 1 / HOOP_N);
}
export function hoopPoint(hoop, t) {
  const z = -hoop.hw * Math.cos(Math.PI * t);
  return [hoop.x, hoopY(hoop, z), z];
}
// the windscreen posts meet the front hoop this far out from the centre line, and the arch between them is this many bars
const POST_Z = 0.30, ARCH_BARS = 12;

// the stylised single-seat Venom cockpit around `eye`: a dark panel with the four dials, the black glareshield with its
// anti-glare hood, the reflector gunsight on top of it, the raked windscreen in its slim frame, the one glass bubble
// behind it back past the seat, the low nose deck out to the pod's nose, the swept wing tops, the seat and the floor.
// Boxes are { x0, x1, y0, y1, w } (w across the centre line) or { x0, x1, y0, y1, z0, z1 }; bars are [from, to] point
// pairs; the canopy is a row of hoops { x, sill, top, hw } (hoopPoint), the windscreen the loft from its foot line up to
// the first of them. The deck is a box whose top and width differ at its two ends (planemesh.js deck()).
// #2691: `wing` places the wing tops for another airframe: dx0/dx1 the trailing and leading edge, dy0/dy1 the slab's floor and
// top, all from the eye, and the sweep that carries the outboard end back; the default is the Venom's
export const VENOM_WING = { dx0: -3.00, dx1: -0.50, dy0: -0.80, dy1: -0.74, sweep: 0.68 };
export function cockpitAt(eye, wing = VENOM_WING) {
  const X = (dx) => eye.x + dx, Y = (dy) => eye.y + dy;
  const box = (dx0, dx1, dy0, dy1, w) => ({ x0: X(dx0), x1: X(dx1), y0: Y(dy0), y1: Y(dy1), w });
  const side = (dx0, dx1, dy0, dy1, z0, z1) => ({ x0: X(dx0), x1: X(dx1), y0: Y(dy0), y1: Y(dy1), z0: eye.z + z0, z1: eye.z + z1 });
  const at = (dx, dy, z = 0) => [X(dx), Y(dy), eye.z + z];
  const flat = (dx, dy) => [X(dx), Y(dy)];   // a probe point on the centre line, which cockpitNdc projects at z 0
  const sides = (make) => [-1, 1].map(make);
  // #2594: the sill the glass stands on -- the hood's top edge and the wall tops, 3 cm under #2132's so more world shows
  // ahead; the hoops are given eye-relative here and shifted by the eye below, the way the boxes are
  const SILL = -0.24;
  const hoop = (dx, top, hw) => ({ x: X(dx), sill: Y(SILL), top: Y(top), hw });
  // the bubble, nose to tail: the windscreen's front hoop, the full height over the seat, the fairing down behind it
  const canopy = [hoop(0.80, 0.27, 0.36), hoop(0.45, 0.30, 0.37), hoop(0.05, 0.30, 0.37), hoop(-0.35, 0.29, 0.36),
    hoop(-0.65, 0.22, 0.32), hoop(-0.85, 0.08, 0.22), hoop(-0.95, -0.18, 0.08)];
  // the windscreen's foot on the hood, and where its posts meet the front hoop
  const foot = (s) => at(1.13, SILL, s * 0.33), postTop = (s) => [canopy[0].x, hoopY(canopy[0], s * POST_Z), eye.z + s * POST_Z];
  const arch = Array.from({ length: ARCH_BARS + 1 }, (_, k) => postTop(-1 + 2 * k / ARCH_BARS));
  return {
    // the panel face sits where the Cub's does, a good arm's length out: nearer the eye the four dials would slide off
    // the bottom edge of the picture, since the camera's 62 degrees drop a given height faster the closer it is
    panel: box(0.95, 1.12, -0.62, -0.28, 0.62),          // its face at x0 looks at the pilot; the top is 0.28 under the eye line
    glare: box(0.70, 1.12, -0.28, -0.265, 0.66),         // the glareshield over the panel
    hood: box(1.06, 1.13, -0.265, SILL, 0.66),           // its front edge raised into an anti-glare hood -- the windscreen's foot
    sight: {
      housing: box(0.71, 0.89, -0.265, -0.175, 0.16),    // the gunsight's body on the glareshield, kept under the horizon band
      glass: { at: at(0.77, 0.05), h: 0.24, w: 0.22, tilt: 22 },   // the reflector, leaning back towards the pilot
      reticle: { at: at(0.75, 0.05), r: 0.045 },         // the ring and dot it throws, right on the horizon in level flight
    },
    posts: sides(s => [foot(s), postTop(s)]),            // the raked windscreen posts, up to the front hoop
    arch,                                                // the slim arch over the windscreen, a polyline along the front hoop
    screen: { foot: sides(foot), hoop: canopy[0] },      // the raked windscreen: lofted from its straight foot up to the front hoop
    canopy,                                              // #2594: the one curved bubble, from the windscreen back past the seat
    walls: sides(s => side(-0.75, 1.12, -0.44, SILL, s * 0.30, s * 0.34)),   // the cockpit wall under each side of the glass
    consoles: sides(s => side(-0.30, 0.95, -0.62, -0.44, s * 0.22, s * 0.34)),
    seat: box(-0.52, -0.36, -0.72, 0.02, 0.44),
    headrest: box(-0.50, -0.34, 0.02, 0.09, 0.26),       // #2594: just over the eye line -- a look back found #2132's 0.22 as a black slab filling the glass
    floor: box(-0.60, 1.12, -0.95, -0.88, 0.66),
    // the pod's top deck in place of the hidden airframe, from the glareshield out to the nose: low and narrow, the same
    // licence the Cub's cowl takes (cubshape.js), so the nose ends just under the horizon instead of far below it
    noseDeck: { x0: X(1.12), x1: X(2.75), y0: Y(-0.70), top: [Y(-0.28), Y(-0.46)], w: [0.66, 0.22] },
    // one wing top per side, its outboard end carried back by the real wing's sweep (venom.js: the leading edge goes
    // back 1.5 m over the 5.85 m half span, so 0.68 m over these 2.65 m), so a look sideways sees a wing
    wingTops: sides(s => ({ ...side(wing.dx0, wing.dx1, wing.dy0, wing.dy1, s * 0.35, s * 3.00), sweep: wing.sweep })),
    gauges: DIALS.map(([k, z]) => ({ k, x: X(0.95), y: Y(-0.42), z: eye.z + z, r: DIAL_R })),
    barR: 0.0125,   // #2594: half of #2132's 0.025 -- and the arch sits 0.84 m from the eye where the bow sat at 0.64
    // what __mm.cockpitNdc() projects (game.js), as [x, y] on the centre line of the jet's frame: the panel's top edge,
    // the windscreen arch's crown, the gunsight's reflector and the far end of the nose deck
    probe: { panelTop: flat(0.95, -0.28), topRail: flat(0.80, 0.27), sight: flat(0.77, 0.05), noseEnd: flat(2.75, -0.46) },
  };
}

// the same table with the eye at the origin -- the eye-relative numbers themselves, which is what the tests read
export const JET_COCKPIT = cockpitAt({ x: 0, y: 0, z: 0 });
