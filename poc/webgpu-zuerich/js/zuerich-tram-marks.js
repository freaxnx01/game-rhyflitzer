// PoC Zürich (#2412): the tram rails of one way and the index over the baked tram ways (data/tram.json TRM1). Zürich's
// trams are metre gauge: two steel strips 1.07 m centre to centre, 0.08 m wide, set into the pavement (the mesh lays
// them onto the road ribbon, zuerich-tram-mesh.js). Pure: no three.js, no DOM, so node --test can load it.
import { ribbonNormals } from './zuerich-geom.js';

/**
 * The rails as they lie in the street: metre gauge (1000 mm between the heads plus half a head, centre to centre
 * 1.07 m), a 0.08 m strip per rail, 0.06 m over the road so a rail crossing a zebra never z-fights with the paint.
 */
export const TRAM = Object.freeze({ halfGauge: 0.535, railWidth: 0.08, lift: 0.06 });

// The polyline with consecutive repeats dropped.
function withoutRepeats(pts) {
  const out = [];
  for (const point of pts) {
    const last = out[out.length - 1];
    if (last && last[0] === point[0] && last[1] === point[1]) continue;
    out.push(point);
  }
  return out;
}

// The polyline moved `off` along its averaged normals -- the road ribbon's own rule (ribbonNormals, as #2378's bike
// lanes offset their centre line), so the rail stays parallel to the drawn road edge instead of pinching at a corner.
function offsetLine(pts, off) {
  const normals = ribbonNormals(pts);
  return pts.map(([x, z], i) => [x + normals[i][0] * off, z + normals[i][1] * off]);
}

// One rail along the offset `line`: a quad per segment, its corners at the segment ends moved half the rail width
// along the line's own averaged normals -- mitred, so consecutive quads share their corners at a bend. Wound as
// crossingStripes winds its bars: facing up.
function railQuads(line) {
  const normals = ribbonNormals(line);
  const half = TRAM.railWidth / 2;
  const quads = [];
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1];
    const [bx, bz] = line[i];
    const [nax, naz] = normals[i - 1];
    const [nbx, nbz] = normals[i];
    quads.push([
      [ax - nax * half, az - naz * half], [ax + nax * half, az + naz * half],
      [bx + nbx * half, bz + nbz * half], [bx - nbx * half, bz - nbz * half]
    ]);
  }
  return quads;
}

/**
 * The rails of one tram way (or a tile's piece of one), `[[x, z], ...]`: a quad of four corners per segment per rail,
 * facing up, two rails half a gauge either side of the centre line, mitred at the joints. A way with fewer than two
 * points gets none.
 */
export function tramRailStrips(pts) {
  const line = withoutRepeats(pts ?? []);
  if (line.length < 2) return [];
  return [TRAM.halfGauge, -TRAM.halfGauge].flatMap((off) => railQuads(offsetLine(line, off)));
}

// The part of segment a -> b inside the half-open box [x0, x1) x [z0, z1) (Liang-Barsky): `[t0, t1]`, or null where
// the segment stays out. x1/z1 belong to the next tile: a piece running along them stays out, one along x0/z0 stays in,
// so two touching tiles never draw the same metre.
function clipT(ax, az, bx, bz, box) {
  let t0 = 0;
  let t1 = 1;
  for (const [p, d, lo, hi] of [[ax, bx - ax, box.x0, box.x1], [az, bz - az, box.z0, box.z1]]) {
    if (d === 0) {
      if (p < lo || p >= hi) return null;
      continue;
    }
    const into = (lo - p) / d;
    const out = (hi - p) / d;
    const low = Math.min(into, out);
    const high = Math.max(into, out);
    if (low > t0) t0 = low;
    if (high < t1) t1 = high;
    if (t0 >= t1) return null;
  }
  return t0 < 1 && t1 > 0 ? [Math.max(t0, 0), Math.min(t1, 1)] : null;
}

// The way's pieces inside the box: each segment clipped (clipT), consecutive kept segments joined into one polyline --
// a way leaving and re-entering the box yields two.
function piecesInBox(pts, box) {
  const pieces = [];
  let lastEnd = -2;   // the segment index the last piece was taken from
  let lastWhole = false;   // it ended at its end vertex, not at the box edge
  for (let i = 1; i < pts.length; i++) {
    const t = clipT(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], box);
    if (!t) continue;
    const [ax, az] = pts[i - 1];
    const [bx, bz] = pts[i];
    const start = t[0] === 0 ? [ax, az] : [ax + (bx - ax) * t[0], az + (bz - az) * t[0]];
    const end = t[1] === 1 ? [bx, bz] : [ax + (bx - ax) * t[1], az + (bz - az) * t[1]];
    // the piece begins where the last one ended -- at their shared vertex: one polyline
    if (lastEnd === i - 1 && lastWhole && t[0] === 0) pieces[pieces.length - 1].push(end);
    else pieces.push([start, end]);
    lastEnd = i;
    lastWhole = t[1] === 1;
  }
  return pieces;
}

function wayBox(pts) {
  const box = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  for (const [x, z] of pts) {
    box.x0 = Math.min(box.x0, x);
    box.x1 = Math.max(box.x1, x);
    box.z0 = Math.min(box.z0, z);
    box.z1 = Math.max(box.z1, z);
  }
  return box;
}

/**
 * The baked tram ways (`[[[x, z], ...], ...]`, data/tram.json TRM1) as an index. `inBox(box)` answers every way's
 * pieces inside the half-open box `[x0, x1) x [z0, z1)` (like tileOf): a tile draws only its own part of a way. An
 * empty index answers nothing.
 */
export function createTramIndex(ways = []) {
  const boxes = ways.map((pts) => wayBox(pts ?? []));   // #2845: every tile clipped every segment of the frame's ways
  return {
    ways,
    inBox(box) {
      const out = [];
      for (let i = 0; i < ways.length; i++) {
        const pts = ways[i];
        const way = boxes[i];
        if ((pts ?? []).length < 2 || way.x1 < box.x0 || way.x0 > box.x1 || way.z1 < box.z0 || way.z0 > box.z1) continue;
        out.push(...piecesInBox(pts, box));
      }
      return out;
    }
  };
}
