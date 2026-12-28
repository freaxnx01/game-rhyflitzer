// #2210: the field-draping core of fieldMeshes, moved verbatim from game.js (C2); every input is an argument (C1)
// #2212: split into topology (triangulate + cut, shared by the live and baked paths), the lift (meshLift, live-only
// cost the bake skips) and the draped triangles (shared again) -- drapeField and drapeFieldBaked compose them.
import { subdivideTris, cutRect, refineDraped, replaySplits, meshLift } from './world.js';
import { vertexNormals } from './normals.js';

// #506: the real parcels, draped on the terrain. Kept 1 m off every road by the pipeline (world_fields), so a ray from a
// road can never hit one; meshLift keeps each triangle over the terrain folds between its vertices (no grass patches on a field).
// FIELD_EDGE: earcut fans a diagonal per ring vertex, so the triangle count grows with the ring vertex count, not the area --
// a flat 48 m triangle cannot follow the terrain under it (the 16 m mesh, the 4 m fit cells beside every profiled road, the
// 1 m cut cells), so meshLift raises all three of its corners and the parcel floats: measured on the real 4188 parcels,
// 36.6 % of the field area sat more than 0.3 m over the ground, worst lift 5.7 m, up to 1.74 m beside the Staffelweg at
// Flugplatz Schupfart (#1943). refineDraped now splits exactly those triangles before the lift: 7.1 % over 0.3 m,
// 0.30 % over 0.6 m, ~831 k triangles (the test budget is 1 M). FIELD_TOL/FIELD_MIN_EDGE/FIELD_STEP are measured in the
// spec -- 0.25/6 costs 1.03 M triangles for nothing at the Staffelweg, 0.2/4 runs the page out of memory.
export const FIELD_LIFT = 0.02, FIELD_EDGE = 48, FIELD_TOL = 0.3, FIELD_MIN_EDGE = 8, FIELD_STEP = 4;
// The light profile's looser pair. Without any refinement a 40 m triangle over the Rhine's bank at Sisseln hung in the air
// as a wedge: 150 000 m2 of the map's fields sat more than 2 m over the ground, worst 7.1 m. 1/4 leaves 220 m2 for 11 %
// more triangles (367 k -> 407 k); 1.5/4 saves 30 k of them and leaves 19 000 m2.
export const FIELD_TOL_LIGHT = 1, FIELD_MIN_EDGE_LIGHT = 4;

// #2285 (A1): the cheap deterministic part after earcut -- split long edges, cut the depot's slab out -- from the
// coarse earcut triangles (index triples into [ring, ...holes].flat()). The browser runs it on the baked coarse
// triangles, the live path on triangulate's output: same code, so bit-identical pts/tris and the baked y lines up.
export function topologyFrom(f, coarse, { depotRect }) {
  if (!coarse.length) return null;
  let { pts, tris } = subdivideTris([f.ring, ...(f.holes || [])].flat(), coarse, FIELD_EDGE);
  if (depotRect && !boxMisses(pts, depotRect)) ({ pts, tris } = cutRect(pts, tris, depotRect));   // #1409: keep off the depot's slab
  if (!tris.length) return null;
  return { pts, tris };
}

// #2200: true when the box of all the points misses the rect -- then cutRect's own per-triangle test keeps every triangle as
// it is (each one's box lies in the points' box) and only copies the arrays, so the caller can skip it
function boxMisses(pts, { x0, x1, z0, z1 }) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let k = 0; k < pts.length; k++) { const p = pts[k]; if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0]; if (p[1] < minZ) minZ = p[1]; if (p[1] > maxZ) maxZ = p[1]; }
  return maxX <= x0 || minX >= x1 || maxZ <= z0 || minZ >= z1;
}

// #2212: the 2D part -- triangulate (earcut, the expensive step), then topologyFrom. Same on the live and baked path.
export function fieldTopology(f, opts) {
  return topologyFrom(f, opts.triangulate(f.ring, f.holes || []), opts);
}

// the light profile's refinement ({ pts, tris, splits }); the bake stores `splits`, the browser replays them
export function refineLight(pts, tris, terrainH) {
  return refineDraped(pts, tris, ([x, z]) => terrainH(x, z), FIELD_TOL_LIGHT, FIELD_MIN_EDGE_LIGHT, FIELD_STEP);
}

// #2212: the live-only cost the bake skips -- each point's final world y (terrain height + FIELD_LIFT + meshLift's rise)
export function liftField(pts, tris, terrainH) {
  const h = pts.map(([x, z]) => terrainH(x, z) + FIELD_LIFT), up = meshLift(pts, tris, h, ([x, z]) => terrainH(x, z));
  return pts.map((_, i) => h[i] + up[i]);
}

// #2212: the drawable triangles from a topology and its points' final heights -- shared by the live and baked path
export function drapedFrom(f, pts, tris, y) {
  const { cx, cz } = ringCentroid(f);
  const draped = tris.map(([a, b, c]) => {
    let [ib, ic] = [b, c];
    const A = pts[a], B = pts[b], C = pts[c];
    if ((B[1] - A[1]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[1] - A[1]) < 0) [ib, ic] = [c, b];   // face up (+y), as in waterPolys
    return Object.assign([a, ib, ic].map((i) => [pts[i][0], y[i], pts[i][1]]), { ids: [a, ib, ic] });   // #2147: the ids let fieldGeo share the corners
  });
  return { draped, cx, cz };
}

// the parcel's ring centroid -- the origin of its uv (fieldUV)
export function ringCentroid(f) {
  let cx = 0, cz = 0; for (const [x, z] of f.ring) { cx += x; cz += z; } cx /= f.ring.length; cz /= f.ring.length;
  return { cx, cz };
}

// #2200: one parcel's topology and final heights ({ pts, tris, y }), or null -- drapeField without the draped triangles
export function surfaceLive(f, opts) {
  const { terrainH, refine } = opts;
  const topo = fieldTopology(f, opts); if (!topo) return null;
  const { pts, tris } = refine   // #1943: follow the ground; #2146: the light profile only where it would visibly float
    ? refineDraped(topo.pts, topo.tris, ([x, z]) => terrainH(x, z), FIELD_TOL, FIELD_MIN_EDGE, FIELD_STEP)
    : refineLight(topo.pts, topo.tris, terrainH);
  return { pts, tris, y: liftField(pts, tris, terrainH) };
}

// #2200: drapeFieldBaked without the draped triangles -- { s: { pts, tris, y } or null, live }
export function surfaceBaked(f, y, opts, coarse = null, splits = []) {
  const topo = coarse ? topologyFrom(f, coarse, opts) : fieldTopology(f, opts);
  if (!topo) return { s: null, live: false };
  const { pts, tris } = splits.length ? replaySplits(topo.pts, topo.tris, splits) : topo;
  if (!y || y.length !== pts.length) return { s: surfaceLive(f, opts), live: true };
  return { s: { pts, tris, y }, live: false };
}

// #2210: one parcel's draped triangles, or null. triangulate([x, z] ring, holes) -> index triples
export function drapeField(f, opts) {
  const s = surfaceLive(f, opts);
  return s && drapedFrom(f, s.pts, s.tris, s.y);
}

// #2212: like drapeField, but takes the baked lift `y` (one float per topology point, in topology order) instead of
// computing it live -- `live` tells the caller whether it actually used `y` (A4: a point-count mismatch drapes live)
// #2285 (A1): optional baked `coarse` earcut triangles ([[a, b, c]...], FPB3) replace the triangulate call; the rest of
// fieldTopology is recomputed from them. Stale coarse data that no longer matches y's point count falls back to live.
export function drapeFieldBaked(f, y, opts, coarse = null) {
  const { s, live } = surfaceBaked(f, y, opts, coarse);
  return { d: s && drapedFrom(f, s.pts, s.tris, s.y), live };
}

// #2200: true when no crossing band's box can touch the parcel (the box of all its points misses every band's box),
// so splitByBands would hand back every triangle as outside, unchanged -- the parcel can skip it
export function bandsMiss(pts, bands) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
  return bands.every(({ a, b, hw }) => x1 <= Math.min(a[0], b[0]) - hw || x0 >= Math.max(a[0], b[0]) + hw
    || z1 <= Math.min(a[1], b[1]) - hw || z0 >= Math.max(a[1], b[1]) + hw);
}

/**
 * #2200: a parcel's drawable arrays straight from its topology -- bit-identical to game.js's
 * fieldGeo(drapedFrom(...).draped, ...) (weldTris' first-use vertex order, fieldUV, the colour, three's
 * computeVertexNormals), without the draped triangle arrays or a three.js geometry.
 * @param {number[][]} pts  [x, z] per topology point
 * @param {number[][]} tris  [a, b, c] per triangle
 * @param {ArrayLike<number>} y  each point's final height
 * @returns {{ position: Float32Array, normal: Float32Array, uv: Float32Array, color: Float32Array, index: Uint32Array }}
 */
export function fieldArrays(pts, tris, y, cx, cz, dir, base, tile = 20) {
  const vertexOf = new Int32Array(pts.length).fill(-1), order = [], index = new Uint32Array(tris.length * 3);
  for (let t = 0; t < tris.length; t++) {
    const tri = tris[t], a = tri[0], b = tri[1], c = tri[2], A = pts[a], B = pts[b], C = pts[c];
    const flip = (B[1] - A[1]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[1] - A[1]) < 0;   // face up (+y), as drapedFrom
    // #2200: the three corners in turn, without a corner array per triangle
    for (let k = 0; k < 3; k++) {
      const id = k === 0 ? a : (k === 1) !== flip ? b : c;
      if (vertexOf[id] < 0) { vertexOf[id] = order.length; order.push(id); }
      index[t * 3 + k] = vertexOf[id];
    }
  }
  const n = order.length, position = new Float32Array(n * 3), uv = new Float32Array(n * 2), color = new Float32Array(n * 3);
  const cs = Math.cos(dir), sn = Math.sin(dir);
  for (let v = 0; v < n; v++) {
    const id = order[v], x = pts[id][0], z = pts[id][1], dx = x - cx, dz = z - cz;
    position[v * 3] = x; position[v * 3 + 1] = y[id]; position[v * 3 + 2] = z;
    uv[v * 2] = (dx * cs + dz * sn) / tile; uv[v * 2 + 1] = (-dx * sn + dz * cs) / tile;   // world.js fieldUV, inlined
    color[v * 3] = base.r; color[v * 3 + 1] = base.g; color[v * 3 + 2] = base.b;
  }
  return { position, normal: vertexNormals(position, index, new Float32Array(n * 3)), uv, color, index };
}
