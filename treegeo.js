// #734: unit crown geometries, pure (no three.js). Every crown is a non-indexed, flat-shaded triangle soup as plain typed
// arrays -- base at y = 0, top at y = 1, widest radius 1 -- that index.html wraps in a BufferGeometry (position, normal,
// color). The vertex colour is a brightness (shaded underside, sunlit top, a little per-face grain); the per-tree tint from
// treeColour multiplies it through instanceColor.
import { SPECIES, SPECIES_SHAPE, isBare } from './trees.js';

export const CROWN_BUDGET = { fine: 80, coarse: 20 };   // triangles per crown and LOD tier (a trunk adds 12 fine / 8 coarse)
// the spruce: [radius, baseY, height] per tier, open cones stacked with overlap; coarse is today's single open cone
export const SPRUCE_TIERS = { fine: { tiers: [[1, 0, 0.50], [0.78, 0.28, 0.46], [0.52, 0.56, 0.44]], segments: 7 }, coarse: { tiers: [[1, 0, 1]], segments: 6 } };

const PHI = (1 + Math.sqrt(5)) / 2;
const ICO_V = [[-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0], [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI], [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1]];
const ICO_F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];

const norm = ([x, y, z]) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; };
const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
const mid = (a, b) => norm([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]);

// a hash of a direction (quantised to 1e-4, so float noise never moves a lump) and a seed, in [0, 1)
export function dirHash([x, y, z], seed) {
  let h = Math.imul(Math.round(x * 1e4) | 0, 0x27d4eb2d) ^ Math.imul(Math.round(y * 1e4) | 0, 0x165667b1) ^ Math.imul(Math.round(z * 1e4) | 0, 0x9e3779b1) ^ Math.imul((seed | 0) + 1, 0x85ebca6b);
  h = Math.imul(h ^ h >>> 15, 0x85ebca6b); h = Math.imul(h ^ h >>> 13, 0xc2b2ae35);
  return ((h ^ h >>> 16) >>> 0) / 4294967296;
}

function icosphere(detail) {
  let faces = ICO_F.map(f => f.map(i => norm(ICO_V[i])));
  for (let d = 0; d < detail; d++) faces = faces.flatMap(([a, b, c]) => { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); return [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]]; });
  return faces;
}

const brightness = y => 0.74 + 0.26 * y;

// faces [[x, y, z] x 3] (already in the unit frame) -> the arrays; the normal is the face normal from the winding
function pack(faces) {
  const n = faces.length, position = new Float32Array(n * 9), normal = new Float32Array(n * 9), color = new Float32Array(n * 9);
  faces.forEach(([a, b, c], f) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const fn = norm([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]);
    const grain = (dirHash(fn, f) - 0.5) * 0.08;
    [a, b, c].forEach((p, k) => { const o = f * 9 + k * 3; position.set(p, o); normal.set(fn, o); const br = brightness(p[1]) + grain; color.set([br, br, br], o); });
  });
  return { position, normal, color, tris: n };
}

// fit faces into the unit frame: y 0..1, widest radius 1
function unit(faces) {
  let y0 = Infinity, y1 = -Infinity, r = 0;
  for (const f of faces) for (const [x, y, z] of f) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); r = Math.max(r, Math.hypot(x, z)); }
  return faces.map(f => f.map(([x, y, z]) => [x / r, (y - y0) / (y1 - y0), z / r]));
}

// an icosphere (detail 0: 20 faces, 1: 80) with every vertex pushed radially by 1 + bump * (hash - 0.5) * 2, squashed to the unit frame
export function lumpyBall(detail, bump, seed) {
  const faces = icosphere(detail).map(f => f.map(d => { const r = 1 + bump * (dirHash(d, seed) - 0.5) * 2; return [d[0] * r, d[1] * r, d[2] * r]; }));
  return pack(unit(faces));
}

// stacked open cones; winding [apex, next, this] gives outward normals (checked by the tests)
export function tieredCone(tiers, segments) {
  const faces = [];
  for (const [r, y0, h] of tiers) {
    const apex = [0, y0 + h, 0];
    for (let i = 0; i < segments; i++) {
      const a0 = i / segments * Math.PI * 2, a1 = (i + 1) / segments * Math.PI * 2;
      faces.push([apex, [r * Math.cos(a1), y0, r * Math.sin(a1)], [r * Math.cos(a0), y0, r * Math.sin(a0)]]);
    }
  }
  return pack(unit(faces));
}

// #1302: the bare winter crown of a deciduous tree -- a twig fan in the leafy ball's unit frame and triangle budget, so
// treeParts, speciesMeshes and the LOD swap are untouched and a bare crown fills the volume the leafy one did. A primary
// branch is two tapered blades crossed at 90 degrees around its axis (4 tris, a silhouette from every side) from a small
// disc at the crown's foot to a tip on the upper shell -- golden-angle azimuths, elevation 20..75 degrees, length
// 0.75..1.0, width 0.09..0.02; a secondary twig (fine only) is a single blade (2 tris) leaving its primary at 55% of the
// length, bent 25..40 degrees outward and upward, length 0.35, width 0.04..0.01. All jitter from dirHash, so it is
// deterministic and calls no seeded world RNG.
const GOLDEN = 2.39996, DEG = Math.PI / 180;

// one tapered blade: a quad (2 tris) from a (width wa) to b (width wb), extruded along perp
function blade(faces, a, b, wa, wb, perp) {
  const lo = (p, w) => [p[0] - perp[0] * w, p[1] - perp[1] * w, p[2] - perp[2] * w], hi = (p, w) => [p[0] + perp[0] * w, p[1] + perp[1] * w, p[2] + perp[2] * w];
  faces.push([lo(a, wa), hi(a, wa), hi(b, wb)], [lo(a, wa), hi(b, wb), lo(b, wb)]);
}

export function bareCrown(tier, seed) {
  const fine = tier === 'fine', nPrim = fine ? 12 : 5, nTwig = fine ? 16 : 0, faces = [], j = (d, i) => dirHash(d, seed + i);
  const prim = [];
  for (let i = 0; i < nPrim; i++) {
    const az = i * GOLDEN + j([1, 0, 0], i) * 0.6, el = (20 + 55 * j([0, 1, 0], i)) * DEG, L = 0.75 + 0.25 * j([0, 0, 1], i);
    const r = 0.08 * j([0, 1, 1], i), a = [r * Math.cos(az), 0.1 * j([1, 1, 0], i), r * Math.sin(az)];
    const u = [Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)];
    const b = [a[0] + u[0] * L, a[1] + u[1] * L, a[2] + u[2] * L];
    prim.push({ a, u, b });
    const p1 = norm(cross(u, [0, 1, 0])), p2 = norm(cross(u, p1));
    blade(faces, a, b, 0.045, 0.01, p1); blade(faces, a, b, 0.045, 0.01, p2);
  }
  for (let k = 0; k < nTwig; k++) {
    const { a, u, b } = prim[k % nPrim], t = 0.55;
    const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    const bend = (25 + 15 * j([1, 0, 1], k)) * DEG, w = norm([p[0], p[2] === 0 && p[0] === 0 ? 1 : 0.5, p[2]]), cb = Math.cos(bend), sb = Math.sin(bend);
    const d = norm([u[0] * cb + w[0] * sb, u[1] * cb + w[1] * sb, u[2] * cb + w[2] * sb]);
    blade(faces, p, [p[0] + d[0] * 0.35, p[1] + d[1] * 0.35, p[2] + d[2] * 0.35], 0.02, 0.005, norm(cross(d, u)));
  }
  return pack(unit(faces));
}

export function crownFor(species, tier, season = 'green') {
  const S = SPECIES_SHAPE[species]; if (!S) throw new Error(`Unknown tree species '${species}'`);
  if (!CROWN_BUDGET[tier]) throw new Error(`Unknown LOD tier '${tier}'`);
  if (isBare(species, season)) return bareCrown(tier, SPECIES.indexOf(species));
  if (S.crown === 'cone') { const t = SPRUCE_TIERS[tier]; return tieredCone(t.tiers, t.segments); }
  return lumpyBall(tier === 'fine' ? 1 : 0, S.bump, SPECIES.indexOf(species));
}
