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
// up under the wing. planemesh.js draws them; the cockpit view shows them whole and tops them up (COCKPIT.struts).
export const wingStruts = (s) => [[[0.3, 0.9, s * 0.36], [0.25, CUB.wingY - 0.08, s * 2.9]],
  [[-0.6, 0.9, s * 0.36], [-0.75, CUB.wingY - 0.08, s * 2.9]]];

const lerp = (a, b, t) => a + (b - a) * t;

// #1676: the pilot's eye in the model frame -- on the left seat's centre line, a quarter metre over the deck, looking along +x
export const CUB_EYE = { x: -0.35, y: 1.68, z: 0 };

// #1952: where the hull is cut for the cockpit view -- the rear fuselage row, the first whose deck (1.66) is under the eye
// line. In front of it the hull and the wing wrap the eye and are hidden from the seat; behind it the rear fuselage and
// the tail are the exterior's own parts, drawn as they are, and the cockpit's rear deck (COCKPIT.rearDeck) runs out to meet them.
export const HULL_SPLIT = -2.5;
const SPLIT_SECTION = sectionAt(HULL_SPLIT);
const CABIN_BACK = -1.0;   // where the cabin floor and walls end and the rear deck begins

// #1866: the cockpit's own roof. The hull is hidden in this view, so the cabin may sit higher than the real wing's
// underside (1.86): lifted by ROOF_LIFT the windshield's top rail is 18° over the eye line instead of 12°, which leaves
// the sky open where the old wing box lay as a bar across the picture. The struts get a stub of the same lift (COCKPIT.struts).
export const ROOF_LIFT = 0.1;
export const ROOF = CUB.wingY - WING.t / 2 + ROOF_LIFT;
// #1952: the last stretch of a strut, carried on along its own line from the exterior's upper end up to the lifted roof,
// so the strut the exterior draws still meets the wing it props
const liftStub = ([a, b]) => { const t = ROOF_LIFT / (b[1] - a[1]); return [b, b.map((v, i) => v + (v - a[i]) * t)]; };
const rounded = (line) => line.map(p => p.map(v => Math.round(v * 1000) / 1000));
// a z range on side s (-1 left, +1 right), ordered low to high whichever side it is on
const across = (s, near, far) => ({ z0: Math.min(s * near, s * far), z1: Math.max(s * near, s * far) });

// #1866: the cockpit view's own colours. The panel is cream so the black dials and the yellow frame read apart from it.
export const COCKPIT_PAINT = { panel: 0xe6d9b4, dark: 0x2b2a26, fabric: 0xcdb97a, rib: 0xb07f0a, spar: 0xb07f0a, dial: 0x15161a, tick: 0xf4f4f0, needle: 0xf4f4f0, north: 0xe0322d, glass: 0x9fc3d6 };   // #1927: rib and spar a deep gold -- opaque against the sun-lit fabric (skylit, planemesh.js), the spar fabric-covered like the ribs

// what the cockpit view draws around the eye (the hull, its wing and the greenhouse are hidden while it is on; the rear
// fuselage, the tail, the struts and the gear stay, #1952): the low cream panel with its four gauges and the black
// glareshield ahead, the yellow nose deck out to the spinner, the cabin floor, its fabric walls, the yellow rear deck out
// to the rear fuselage and the frame bars, and overhead the skylight with the spars, the wing with its ribs. Boxes as x, y
// ranges with either a width w across the centre line or a z range; bars as [from, to] point pairs.
export const COCKPIT = {
  panel: { x0: 0.75, x1: 0.95, y0: 0.9, y1: 1.38, w: 0.76 },   // the face at x0 looks at the pilot; its top is 15° under the eye line
  coaming: { x0: 0.55, x1: 1.0, y0: 1.38, y1: 1.42, w: 0.8 },   // the glareshield, the highest point of the panel
  // the nose deck in place of the hidden hull: down and in towards the nose, stopping under the spinner. A deck is a box
  // whose top and width are given at its x0 end and at its x1 end
  cowl: { x0: 1.0, x1: 2.0, y0: 0.98, top: [1.42, 1.36], w: [0.76, 0.6] },
  floor: { x0: CABIN_BACK, x1: 0.75, y0: 0.88, y1: 0.9, w: 0.76 },
  walls: [-1, 1].map(s => ({ x0: CABIN_BACK, x1: 0.75, y0: 0.9, y1: 1.42, ...across(s, 0.37, 0.39) })),   // the fabric sides, seen when looking around
  // #1952: the rear deck behind the cabin, in place of the hidden turtle deck: its front face is the cabin's rear wall up to
  // the sill line, from there it rises to meet the rear fuselage at the cut. The real turtle deck (1.78 at x -1) stands over
  // the eye line and would wall the tail off; this one stays under it, so the eye looks along the deck to the fin and the
  // tailplane -- the same licence as the low nose deck and ROOF_LIFT
  rearDeck: { x0: HULL_SPLIT, x1: CABIN_BACK, y0: 0.86, top: [SPLIT_SECTION.y1, 1.42], w: [2 * SPLIT_SECTION.hw, 0.78] },
  // one wing per side, mirrored by planemesh.js, with the exterior's tapered tip beyond z1: the centre over the cabin
  // stays open, that is the skylight; #1952: out to the real span, so a look sideways sees the whole wing, not a stub
  wing: { x0: WING.x0, x1: WING.x1, y0: ROOF, y1: ROOF + WING.t, z0: 0.4, z1: CUB.span / 2 - WING.tip },
  roofAft: { x0: WING.x0, x1: -0.7, y0: ROOF, y1: ROOF + WING.t, w: 0.8 },   // #1952: closes the roof between the skylight's rear rail and the wing's trailing edge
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
  struts: [-1, 1].flatMap(s => wingStruts(s).map(line => rounded(liftStub(line)))),   // #1952: only the stubs over the exterior's struts
};

// #1866: the gauge scales -- airspeed in km/h, the altimeter one needle turn per altPerTurn metres, rpm from the throttle
export const GAUGE = { sweep: 270, vMax: 200, altPerTurn: 1000, rpmIdle: 600, rpmRange: 2000, rpmMax: 3000 };
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
// the rim ticks a dial carries, as eighths of a turn clockwise from 12 o'clock: the swept dials (airspeed, rpm) leave out
// 6 o'clock -- their needles run 7:30 to 4:30 and never point there; the altimeter and the compass go full circle
export const dialTicks = (k) => [0, 1, 2, 3, 4, 5, 6, 7].filter(i => i !== 4 || (k !== 'airspeed' && k !== 'rpm'));
// a dial's needle angle for a fraction of its scale: degrees clockwise from 12 o'clock, the sweep centred on 12 o'clock
const sweep = (frac, scale) => -scale.sweep / 2 + scale.sweep * clamp(frac, 0, 1);
// the compass bearing of a heading, as game.js's bearing(): 0 north, 90 east
const bearing = (th) => ((Math.atan2(Math.cos(th), -Math.sin(th)) * 180 / Math.PI) + 360) % 360;

// the four needle angles in degrees clockwise from 12 o'clock, from the live plane state (v in m/s, altitude in m,
// throttle 0..1, th in rad with 0 = east). The compass needle points north on a fixed card, so it reads -bearing.
// #2132: `scale` is the dial table the aircraft reads them off -- the Cub's own GAUGE unless a caller brings another
// (the jet's JET_GAUGE, jetcockpit.js, whose airspeed runs to 1000 km/h and whose rpm dial is a throttle percentage).
export function gaugeAngles({ v, altitude, throttle, th }, scale = GAUGE) {
  const m = Number.isFinite(altitude) ? altitude : 0;
  return {
    airspeed: sweep(v * 3.6 / scale.vMax, scale),
    altitude: 360 * (((m % scale.altPerTurn) + scale.altPerTurn) % scale.altPerTurn) / scale.altPerTurn,
    rpm: sweep((scale.rpmIdle + scale.rpmRange * clamp(throttle, 0, 1)) / scale.rpmMax, scale),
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
// #1952: the loft in two parts at x -- what lies in front of the cut and what lies behind it. Every triangle of the loft
// lies between two neighbouring rows, so a cut at a row's x runs between triangles, never through one
export function splitLoft(soup, x = HULL_SPLIT) {
  const fore = { position: [], color: [] }, aft = { position: [], color: [] };
  for (let i = 0; i < soup.position.length; i += 9) {
    const behind = [0, 3, 6].every(k => soup.position[i + k] <= x + 1e-9);
    const part = behind ? aft : fore;
    part.position.push(...soup.position.slice(i, i + 9));
    part.color.push(...soup.color.slice(i, i + 9));
  }
  return { fore, aft };
}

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
