// #1629: the Super Cub's shape -- the tables planemesh.js builds the model from, and the fuselage loft, pure (no three.js,
// no DOM), tested with `node --test tests/cubshape.test.mjs`. Node cannot import three.js (the importmap is browser-only),
// so the look lives here where it can be asserted; planemesh.js only turns these numbers into geometry.
// Model frame as in planemesh.js: x forward, y up, z to the right wing; the origin is the ground point under the main wheels.
// Spec: docs/superpowers/specs/2026-12-09-super-cub-look-design.md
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

const lerp = (a, b, t) => a + (b - a) * t;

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
