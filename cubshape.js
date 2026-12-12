// #1629: the Super Cub's shape -- the tables planemesh.js builds the model from, and the fuselage loft, pure (no three.js,
// no DOM), tested with `node --test tests/cubshape.test.mjs`. Node cannot import three.js (the importmap is browser-only),
// so the look lives here where it can be asserted; planemesh.js only turns these numbers into geometry.
// Model frame as in planemesh.js: x forward, y up, z to the right wing; the origin is the ground point under the main wheels.
// Spec: docs/superpowers/specs/2026-12-09-super-cub-look-design.md
import { CUB } from './plane.js';

export const PAINT = { yellow: 0xf5c518, black: 0x15161a, glass: 0x334452, metal: 0x9aa0a6, tyre: 0x141414, prop: 0x2a2a2a };

// the fuselage as cross-sections [x, y0 (belly), y1 (deck), hw (half-width)], nose first: cowling face, firewall,
// windshield foot, cabin rear sill, turtle deck, rear fuselage, fin root, tail post
export const SECTIONS = [[2, 0.98, 1.58, 0.30], [1.3, 0.90, 1.68, 0.36], [0.9, 0.88, 1.40, 0.38], [-0.3, 0.86, 1.40, 0.38],
  [-1, 0.86, 1.78, 0.38], [-2.5, 1.00, 1.66, 0.27], [-3.8, 1.18, 1.56, 0.16], [-4.8, 1.30, 1.50, 0.06]];

// the lightning stripe on both sides as knots [x, lo, hi]: level along the cowling, one slanted step down under the
// windshield (the lightning), then climbing and thinning to the tail post
export const STRIPE = [[2, 1.18, 1.34], [0.6, 1.18, 1.34], [0, 0.98, 1.14], [-4.8, 1.38, 1.46]];

// fin and rudder in side view (x, y), one extruded outline 0.07 thick: tall and rounded, top 2.74
export const FIN = [[-3.75, 1.56], [-4.3, 2.3], [-4.6, 2.68], [-4.85, 2.74], [-5.05, 2.6], [-5.12, 2.15], [-5.08, 1.62], [-4.85, 1.5]];

// the high wing: chord x0..x1, thickness t, the outer tip metres of each half tapering to tipChord
export const WING = { x0: -1.1, x1: 0.5, t: 0.18, tip: 0.8, tipChord: 1.0 };
// the tailplane planform: root chord at z 0, tip chord at z ±halfSpan, lying on the deck between y0 and y1
export const TAILPLANE = { root: [-5.05, -3.95], tip: [-4.9, -4.1], halfSpan: 1.6, y0: 1.46, y1: 1.52 };

// #1867: the nitro flame -- a cone at the exhaust on the right side under the cabin, its base at x + len / 2 and its
// tip trailing aft, just outboard of the hull so the fuselage does not swallow it. The car's flame size (game.js).
export const FLAME = { x: 0.95, y: 0.95, z: 0.42, r: 0.16, len: 1.1 };

// the two wing struts of one side as [from, to] in the model frame (s = -1 the left wing, +1 the right): out of the belly,
// up under the wing. planemesh.js draws them, the cockpit view (COCKPIT.struts) shows their upper ends beside the cabin.
export const wingStruts = (s) => [[[0.3, 0.9, s * 0.36], [0.25, CUB.wingY - 0.08, s * 2.9]],
  [[-0.6, 0.9, s * 0.36], [-0.75, CUB.wingY - 0.08, s * 2.9]]];

const lerp = (a, b, t) => a + (b - a) * t;

// #1676: the pilot's eye in the model frame -- on the left seat's centre line, a quarter metre over the deck, looking along +x
export const CUB_EYE = { x: -0.35, y: 1.68, z: 0 };
const STRUT_SHOWS_FROM = 1.75;   // the struts are drawn from the door frame's height out to the wing; below that they sit behind the hidden hull
// the segment of a strut over y, as [from, to]
const strutAbove = ([a, b], y) => { const t = (y - a[1]) / (b[1] - a[1]); return [a.map((v, i) => lerp(v, b[i], t)), b]; };
const rounded = ([a, b]) => [a.map(v => Math.round(v * 1000) / 1000), b];

// #1866: the cockpit's own roof. The exterior is hidden in this view, so the cabin may sit higher than the real wing's
// underside (1.86): lifted by ROOF_LIFT the windshield's top rail is 18° over the eye line instead of 12°, which leaves
// the sky open where the old wing box lay as a bar across the picture. The struts' upper ends take the same lift.
export const ROOF_LIFT = 0.1;
export const ROOF = CUB.wingY - WING.t / 2 + ROOF_LIFT;
// the lift applied to a strut's upper end so it still meets the lifted wing
const liftTop = ([a, b]) => [a, [b[0], b[1] + ROOF_LIFT, b[2]]];
// a z range on side s (-1 left, +1 right), ordered low to high whichever side it is on
const across = (s, near, far) => ({ z0: Math.min(s * near, s * far), z1: Math.max(s * near, s * far) });

// #1866: the cockpit view's own colours. The panel is cream so the black dials and the yellow frame read apart from it.
export const COCKPIT_PAINT = { panel: 0xe6d9b4, dark: 0x2b2a26, fabric: 0xcdb97a, rib: 0xb07f0a, spar: 0xb07f0a, dial: 0x15161a, tick: 0xf4f4f0, needle: 0xf4f4f0, north: 0xe0322d, glass: 0x9fc3d6 };   // #1927: rib and spar a deep gold -- opaque against the sun-lit fabric (skylit, planemesh.js), the spar fabric-covered like the ribs

// what the cockpit view draws around the eye (the exterior model is hidden while it is on): the low cream panel with its
// four gauges and the black glareshield ahead, the yellow nose deck out to the spinner, the cabin floor, its fabric walls
// and its frame bars, and overhead the skylight with the spars, the wing roots and their ribs. Boxes as x, y ranges with
// either a width w across the centre line or a z range; bars as [from, to] point pairs.
export const COCKPIT = {
  panel: { x0: 0.75, x1: 0.95, y0: 0.9, y1: 1.38, w: 0.76 },   // the face at x0 looks at the pilot; its top is 15° under the eye line
  coaming: { x0: 0.55, x1: 1.0, y0: 1.38, y1: 1.42, w: 0.8 },   // the glareshield, the highest point of the panel
  // the nose deck in place of the hidden hull: down and in towards the nose, stopping under the spinner
  cowl: { x0: 1.0, x1: 2.0, y0: 0.98, topBack: 1.42, topFront: 1.36, wBack: 0.76, wFront: 0.6 },
  floor: { x0: -1.0, x1: 0.75, y0: 0.88, y1: 0.9, w: 0.76 },
  walls: [-1, 1].map(s => ({ x0: -1.0, x1: 0.75, y0: 0.9, y1: 1.42, ...across(s, 0.37, 0.39) })),   // the fabric sides, seen when looking around
  // one root per side, mirrored by planemesh.js: the centre over the cabin stays open, that is the skylight
  wing: { x0: WING.x0, x1: WING.x1, y0: ROOF, y1: ROOF + WING.t, z0: 0.4, z1: 2.9 },
  ribs: [-1, 1].flatMap(s => [0.4, 0.7, 1.0, 1.3, 1.6, 1.9].map(z => ({ x0: -1.05, x1: 0.45, y0: ROOF - 0.014, y1: ROOF, z: s * z, w: 0.02 }))),
  spars: [0.35, -0.6].map(x => [[x, ROOF + 0.02, -0.42], [x, ROOF + 0.02, 0.42]]),   // front and rear, on top of the roof, seen through the pane
  sparR: 0.012,   // #1927: at r 0.03 the front spar, 0.76 m from the eye, was a bar as thick as the windshield's top rail twice over
  skylight: { x0: -0.7, x1: 0.5, y: ROOF, w: 0.76 },
  // four live dials on the panel's face, left to right as the pilot reads them; the needles are their own meshes
  gauges: [['airspeed', -0.27], ['altitude', -0.09], ['rpm', 0.09], ['compass', 0.27]].map(([k, z]) => ({ k, x: 0.75, y: 1.22, z, r: 0.07 })),
  barR: 0.025,   // the frame tubes
  bars: [
    ...[-1, 1].flatMap(s => [
      [[1.0, 1.42, s * 0.38], [0.5, ROOF, s * 0.38]],       // the raked windshield post
      [[0.95, 1.42, s * 0.39], [0.25, 1.42, s * 0.39]],     // the window sill beside the seat
      [[0.5, ROOF, s * 0.38], [-0.7, ROOF, s * 0.38]],      // the skylight's side rail
    ]),
    [[0.5, ROOF, -0.38], [0.5, ROOF, 0.38]],                // the windshield's top rail, across the cabin
    [[-0.7, ROOF, -0.38], [-0.7, ROOF, 0.38]],              // the skylight's rear rail
  ],
  struts: [-1, 1].flatMap(s => wingStruts(s).map(line => liftTop(rounded(strutAbove(line, STRUT_SHOWS_FROM))))),
};

// #1866: the gauge scales -- airspeed in km/h, the altimeter one needle turn per altPerTurn metres, rpm from the throttle
export const GAUGE = { sweep: 270, vMax: 200, altPerTurn: 1000, rpmIdle: 600, rpmRange: 2000, rpmMax: 3000 };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
// a dial's needle angle for a fraction of its scale: degrees clockwise from 12 o'clock, the sweep centred on 12 o'clock
const sweep = (frac) => -GAUGE.sweep / 2 + GAUGE.sweep * clamp(frac, 0, 1);
// the compass bearing of a heading, as game.js's bearing(): 0 north, 90 east
const bearing = (th) => ((Math.atan2(Math.cos(th), -Math.sin(th)) * 180 / Math.PI) + 360) % 360;

// the four needle angles in degrees clockwise from 12 o'clock, from the live plane state (v in m/s, altitude in m,
// throttle 0..1, th in rad with 0 = east). The compass needle points north on a fixed card, so it reads -bearing.
export function gaugeAngles({ v, altitude, throttle, th }) {
  const m = Number.isFinite(altitude) ? altitude : 0;
  return {
    airspeed: sweep(v * 3.6 / GAUGE.vMax),
    altitude: 360 * (((m % GAUGE.altPerTurn) + GAUGE.altPerTurn) % GAUGE.altPerTurn) / GAUGE.altPerTurn,
    rpm: sweep((GAUGE.rpmIdle + GAUGE.rpmRange * clamp(throttle, 0, 1)) / GAUGE.rpmMax),
    compass: -bearing(th) || 0,
  };
}

// linear between the rows of a nose-first table (x descending); past either end the end row holds
function interpolate(table, x) {
  if (x >= table[0][0]) return table[0].slice(1);
  for (let i = 0; i < table.length - 1; i++) {
    const [x0, ...a] = table[i], [x1, ...b] = table[i + 1];
    if (x >= x1) return a.map((v, k) => lerp(v, b[k], (x0 - x) / (x0 - x1)));
  }
  return table[table.length - 1].slice(1);
}

export function sectionAt(x) {
  const [y0, y1, hw] = interpolate(SECTIONS, x);
  return { y0, y1, hw };
}

export function stripeAt(x) {
  const [lo, hi] = interpolate(STRIPE, x);
  return { lo, hi };
}

// a row of the loft at every section x and every stripe knot x, so both tables bend the hull where they say they do
const ROW_X = [...new Set([...SECTIONS, ...STRIPE].map(r => r[0]))].sort((a, b) => b - a);

// a hex colour as its three sRGB channels in 0..1, exactly what a hex literal means; planemesh.js converts them into the
// renderer's working space, the same way THREE.Color(hex) does for every other part
const channels = (hex) => [(hex >> 16 & 255) / 255, (hex >> 8 & 255) / 255, (hex & 255) / 255];

function triangle(out, a, b, c, paint) {
  out.position.push(...a, ...b, ...c);
  for (let i = 0; i < 3; i++) out.color.push(...channels(paint));
}
// a quad as two triangles, wound so its normal points out of the hull
const quad = (out, [a, b, c, d], paint) => { triangle(out, a, b, c, paint); triangle(out, a, c, d, paint); };
// the same four corners the other way round: the mirrored or opposite face
const flip = ([a, b, c, d]) => [a, d, c, b];
// the end face of a row, wound to point forward (the nose cap; the tail cap is its flip)
const cap = (row) => [[row.x, row.y0, row.hw], [row.x, row.y0, -row.hw], [row.x, row.y1, -row.hw], [row.x, row.y1, row.hw]];

// the fuselage as a flat triangle soup { position, color }: straight quads between neighbouring rows on all four sides,
// the side band between the stripe's lo and hi black and everything else yellow, flat caps at both ends
export function loftFuselage() {
  const rows = ROW_X.map((x) => ({ x, ...sectionAt(x), ...stripeAt(x) }));
  const bands = [['y0', 'lo', PAINT.yellow], ['lo', 'hi', PAINT.black], ['hi', 'y1', PAINT.yellow]];
  const out = { position: [], color: [] };
  for (let i = 0; i < rows.length - 1; i++) {
    const fore = rows[i], aft = rows[i + 1];
    for (const [low, high, paint] of bands) {
      const right = [[aft.x, aft[low], aft.hw], [fore.x, fore[low], fore.hw], [fore.x, fore[high], fore.hw], [aft.x, aft[high], aft.hw]];
      quad(out, right, paint);
      quad(out, flip(right.map(([x, y, z]) => [x, y, -z])), paint);
    }
    const along = (level) => [[fore.x, fore[level], -fore.hw], [aft.x, aft[level], -aft.hw], [aft.x, aft[level], aft.hw], [fore.x, fore[level], fore.hw]];
    quad(out, along('y1'), PAINT.yellow);          // the deck
    quad(out, flip(along('y0')), PAINT.yellow);    // the belly
  }
  quad(out, cap(rows[0]), PAINT.yellow);
  quad(out, flip(cap(rows[rows.length - 1])), PAINT.yellow);
  return out;
}
