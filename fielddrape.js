// #2210: the field-draping core of fieldMeshes, moved verbatim from game.js (C2); every input is an argument (C1)
// #2212: split into topology (triangulate + cut, shared by the live and baked paths), the lift (meshLift, live-only
// cost the bake skips) and the draped triangles (shared again) -- drapeField and drapeFieldBaked compose them.
import { subdivideTris, cutRect, refineDraped, meshLift } from './world.js';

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

// #2285 (A1): the cheap deterministic part after earcut -- split long edges, cut the depot's slab out -- from the
// coarse earcut triangles (index triples into [ring, ...holes].flat()). The browser runs it on the baked coarse
// triangles, the live path on triangulate's output: same code, so bit-identical pts/tris and the baked y lines up.
export function topologyFrom(f, coarse, { depotRect }) {
  if (!coarse.length) return null;
  let { pts, tris } = subdivideTris([f.ring, ...(f.holes || [])].flat(), coarse, FIELD_EDGE);
  if (depotRect) ({ pts, tris } = cutRect(pts, tris, depotRect));   // #1409: keep off the depot's slab
  if (!tris.length) return null;
  return { pts, tris };
}

// #2212: the 2D part -- triangulate (earcut, the expensive step), then topologyFrom. Same on the live and baked path.
export function fieldTopology(f, opts) {
  return topologyFrom(f, opts.triangulate(f.ring, f.holes || []), opts);
}

// #2212: the live-only cost the bake skips -- each point's final world y (terrain height + FIELD_LIFT + meshLift's rise)
export function liftField(pts, tris, terrainH) {
  const h = pts.map(([x, z]) => terrainH(x, z) + FIELD_LIFT), up = meshLift(pts, tris, h, ([x, z]) => terrainH(x, z));
  return pts.map((_, i) => h[i] + up[i]);
}

// #2212: the drawable triangles from a topology and its points' final heights -- shared by the live and baked path
export function drapedFrom(f, pts, tris, y) {
  let cx = 0, cz = 0; for (const [x, z] of f.ring) { cx += x; cz += z; } cx /= f.ring.length; cz /= f.ring.length;
  const draped = tris.map(([a, b, c]) => {
    let [ib, ic] = [b, c];
    const A = pts[a], B = pts[b], C = pts[c];
    if ((B[1] - A[1]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[1] - A[1]) < 0) [ib, ic] = [c, b];   // face up (+y), as in waterPolys
    return Object.assign([a, ib, ic].map((i) => [pts[i][0], y[i], pts[i][1]]), { ids: [a, ib, ic] });   // #2147: the ids let fieldGeo share the corners
  });
  return { draped, cx, cz };
}

// #2210: one parcel's draped triangles, or null. triangulate([x, z] ring, holes) -> index triples
export function drapeField(f, opts) {
  const { terrainH, refine } = opts;
  const topo = fieldTopology(f, opts); if (!topo) return null;
  let { pts, tris } = topo;
  if (refine) ({ pts, tris } = refineDraped(pts, tris, ([x, z]) => terrainH(x, z), FIELD_TOL, FIELD_MIN_EDGE, FIELD_STEP));   // #1943: follow the ground; #2146: skipped in the light profile
  return drapedFrom(f, pts, tris, liftField(pts, tris, terrainH));
}

// #2212: like drapeField, but takes the baked lift `y` (one float per topology point, in topology order) instead of
// computing it live -- `live` tells the caller whether it actually used `y` (A4: a point-count mismatch drapes live)
// #2285 (A1): optional baked `coarse` earcut triangles ([[a, b, c]...], FPB3) replace the triangulate call; the rest of
// fieldTopology is recomputed from them. Stale coarse data that no longer matches y's point count falls back to live.
export function drapeFieldBaked(f, y, opts, coarse = null) {
  const topo = coarse ? topologyFrom(f, coarse, opts) : fieldTopology(f, opts);
  if (!topo) return { d: null, live: false };
  const { pts, tris } = topo;
  if (!y || y.length !== pts.length) return { d: drapeField(f, opts), live: true };
  return { d: drapedFrom(f, pts, tris, y), live: false };
}
