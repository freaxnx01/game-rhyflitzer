// #1657 Task 5: the horizon ring and the Alps curtains as pure buffer geometry, with the haze and the depth window
// they are drawn with. No three.js, no DOM: the mesh module (zuerich-horizon-mesh.js) turns these arrays into the
// scene's one backdrop group; node --test imports this file.
//
// The ring is drawn backdrop-style (#593) but with its own depth: every fragment's depth lies within HORIZON.depthSpan
// of the far plane, strictly increasing with its true distance from the camera. The span must sit *behind* every world
// fragment: the world's reversed depth at the 6000 m far plane is 0 and reaches 1e-7 only within ~12 m of it (fully
// fogged there), so the world always covers the ring while nearer ridges still cover farther ones, and the sky
// (reversed depth 0) stays behind the ring's smallest depth.

import { mottleAt } from '../../../backdrop.js';

/** The Global Constraints of #1657, frozen: the draw scale, the depth window, the ring's own haze. */
export const HORIZON = Object.freeze({
  scaleMax: 0.2,          // everything nearer than scaleFar / scaleMax (28.5 km) is drawn at a uniform fifth
  scaleFar: 5700,         // 0.95 * the camera's 6000 m far plane: the farthest a ring vertex is drawn
  depthSpan: 1e-7,        // the standard-depth window behind every world fragment (see the header comment)
  depthMax: 130000,       // m of true distance that spans the window
  hazeMin: 0.15,         // maintainer 2026-12-25, variant C: the hills read green (0.5 with a valley term hid them)
  hazeMax: 0.97,
  hazeLen: Object.freeze({ ring: 12000, curtain: 35000 }),
  rockAsl: 1800,          // m a.s.l.: rock blends in from here
  snowAsl: 2400,          // m a.s.l.: snow blends in from here
  rockBlend: 300          // m over which each blend runs
});

/** The land-use classes' ground colours (0 open, 1 forest, 2 water, 3 built-up), as the repo's ground palette. */
export const CLASS_TINTS = Object.freeze({
  0: '#6d8a46',   // meadow, the ground's GRASS
  1: '#3c4b2a',   // forest, the ground's FOREST_FLOOR
  2: '#3c5f7d',   // water, a muted Lake Zürich blue
  3: '#8a8578'    // built-up, the flat grey-brown the far towns read as
});

/** The Alps curtains' colours by height: the far hills, the rock band, the snow caps. */
export const CURTAIN_TINTS = Object.freeze({ hill: '#5e6b55', rock: '#8d867c', snow: '#eef2f5' });

/** The per-vertex scale towards the camera: min(scaleMax, scaleFar / d). */
export function horizonScale(d) {
  return Math.min(HORIZON.scaleMax, HORIZON.scaleFar / Math.max(d, 1e-6));
}

/** The fragment's standard depth: 1 - depthSpan * (1 - min(d, depthMax) / depthMax), strictly increasing in d. */
export function horizonDepth(d) {
  return 1 - HORIZON.depthSpan * (1 - Math.min(d, HORIZON.depthMax) / HORIZON.depthMax);
}

/** Where the preset's scene fog reaches half (js/lighting.js's aerial fog: 1 - exp(-(density * d)^2) = 0.5). */
export function hazeStart(fogDensity) {
  return Math.sqrt(Math.LN2) / fogDensity;
}

/** The ring's own haze as one expression over `m` -- plain numbers (horizonHaze) or TSL nodes (the mesh's colour
 * node) -- so the shader cannot drift from the tested formula: 0.5 at `start` (the scene fog's half distance),
 * tending to 0.97 far out; `curtain` (0 or 1) picks the curtains' haze length and drops the ring's valley term,
 * which sinks low ground into the haze like the game's backdrop valley (the curtains' ridges stand over it).
 * `m` = { num, add, sub, mul, div, exp, min, max }. */
export function hazeExpression(m, d, y, start, curtain) {
  const { num, add, sub, mul, div } = m;
  const one = num(1);
  const ring = num(HORIZON.hazeLen.ring);
  const len = add(ring, mul(sub(num(HORIZON.hazeLen.curtain), ring), curtain));
  const fallen = m.exp(div(m.max(sub(d, start), num(0)), mul(len, num(-1))));
  return add(num(HORIZON.hazeMin), mul(num(HORIZON.hazeMax - HORIZON.hazeMin), sub(one, fallen)));
}

/** The scene fog's own share at distance `d` (js/lighting.js's aerial fog at ground level), over `m` as hazeExpression. While
 * it rains the ring fades by it (the overcast preset's `horizonFog`): its own thin haze left the hills standing dark in
 * the air over a city that had already gone in the rain. */
export function sceneFogExpression(m, d, density) {
  const tau = m.mul(d, density);
  return m.sub(m.num(1), m.exp(m.mul(m.mul(tau, tau), m.num(-1))));
}

const NUMBERS = Object.freeze({
  num: (v) => v, add: (a, b) => a + b, sub: (a, b) => a - b, mul: (a, b) => a * b, div: (a, b) => a / b,
  exp: Math.exp, min: Math.min, max: Math.max
});

/** The scene fog's share in plain numbers, see sceneFogExpression. */
export function sceneFog(d, density) {
  return sceneFogExpression(NUMBERS, d, density);
}

/** The ring's own haze (the scene fog stays as it is), see hazeExpression. */
export function horizonHaze(d, y, { fogDensity, kind }) {
  return hazeExpression(NUMBERS, d, y, hazeStart(fogDensity), kind === 'curtain' ? 1 : 0);
}

/** The drawn colour: the lit tint hazed towards the preset's fog colour near and the sky's horizon colour far,
 * darkened by the preset's ambient factor (the night presets' envIntensity against golden's). */
export function horizonColour(tint, lit, haze, fogRgb, skyRgb, ambient) {
  const hazeColour = [0, 1, 2].map((k) => fogRgb[k] + (skyRgb[k] - fogRgb[k]) * haze);
  return [0, 1, 2].map((k) => (tint[k] * lit * (1 - haze) + hazeColour[k] * haze) * ambient);
}

// The segment blend of backdrop.js's tintAt: y between the stops below and above takes both proportionally.
function tintAt(stops, y) {
  let n = 1;
  while (n < stops.length - 1 && y > stops[n][0]) n++;
  const [h0, c0] = stops[n - 1];
  const [h1, c1] = stops[n];
  const t = Math.min(1, Math.max(0, (y - h0) / (h1 - h0)));
  return c0.map((v, k) => v + (c1[k] - v) * t);
}

/** One band of the ring as buffers: every sample a vertex (y = its height, 0 where there is no sample; no quad
 * reaches those), the quads counter-clockwise from above as backdrop.js builds them, no painter's sort -- the
 * depth does the occlusion. The tint is the sample's land-use colour, the forest mottled as the game's backdrop. */
export function ringGeometry(zhr, rgbOf) {
  return zhr.bands.map((band) => {
    const { w, h } = band;
    const position = new Float32Array(w * h * 3);
    const tint = new Float32Array(w * h * 3);
    const tints = [0, 1, 2, 3].map((c) => rgbOf(CLASS_TINTS[c]));
    for (let k = 0; k < w * h; k++) {
      const y = band.heights[k];
      position.set([band.x0 + (k % w) * band.step, Number.isFinite(y) ? y : 0, band.z0 + Math.floor(k / w) * band.step], k * 3);
      const shade = band.classes[k] === 1 ? tints[1].map((v) => v * mottleAt(k)) : tints[band.classes[k]];
      tint.set(shade, k * 3);
    }
    const index = [];
    for (let j = 0; j < h - 1; j++) {
      for (let i = 0; i < w - 1; i++) {
        const a = j * w + i;
        const b = a + 1;
        const c = a + w;
        const d = c + 1;
        if (![a, b, c, d].every((at) => Number.isFinite(band.heights[at]))) continue;
        index.push(a, c, b, b, c, d);
      }
    }
    return { position, tint, index: Uint32Array.from(index), tris: index.length / 3 };
  });
}

/** The Alps curtains as one buffer pair over every layer: per layer, consecutive valid azimuths (the circle wraps)
 * form a quad from the ridge point down to y = 0; an azimuth without a ridge contributes nothing. The top
 * vertices tint by their height a.s.l. -- hill, then rock from HORIZON.rockAsl, then snow from HORIZON.snowAsl,
 * each blended over HORIZON.rockBlend -- the bases take the hill tint. */
export function curtainGeometry(zhr, rgbOf) {
  const { layers, az, points } = zhr.ridges;
  const stops = [
    [0, CURTAIN_TINTS.hill],
    [HORIZON.rockAsl, CURTAIN_TINTS.hill],
    [HORIZON.rockAsl + HORIZON.rockBlend, CURTAIN_TINTS.rock],
    [HORIZON.snowAsl, CURTAIN_TINTS.rock],
    [HORIZON.snowAsl + HORIZON.rockBlend, CURTAIN_TINTS.snow]
  ].map(([height, colour]) => [height, rgbOf(colour)]);
  const hill = rgbOf(CURTAIN_TINTS.hill);
  const position = [];
  const tint = [];
  const index = [];
  for (let layer = 0; layer < layers; layer++) {
    const topOf = new Array(az).fill(null);
    for (let a = 0; a < az; a++) {
      const at = (layer * az + a) * 3;
      const [x, y, z] = [points[at], points[at + 1], points[at + 2]];
      if (![x, y, z].every(Number.isFinite)) continue;
      topOf[a] = position.length / 3;
      position.push(x, y, z);
      tint.push(...tintAt(stops, y + zhr.base));
      position.push(x, 0, z);
      tint.push(...hill);
    }
    for (let a = 0; a < az; a++) {
      const b = (a + 1) % az;
      if (topOf[a] === null || topOf[b] === null) continue;
      index.push(topOf[a], topOf[a] + 1, topOf[b] + 1, topOf[a], topOf[b] + 1, topOf[b]);
    }
  }
  return { position: Float32Array.from(position), tint: Float32Array.from(tint), index: Uint32Array.from(index), tris: index.length / 3 };
}
