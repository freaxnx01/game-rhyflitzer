// #2783: the plane geometry of the lane network -- offset lines, trims, the Bezier a movement follows, arc-length tables.
// World x east, z south, heading th = atan2(dz, dx); the right-hand side of a travel direction t is (-t.z, t.x). Every function
// has a twin in pipeline/lanes_geom.py (the bake checks lanes against the drawn roads with it); tests/poc-zuerich-lane-geom.test.mjs
// reads golden vectors the Python side wrote, so the two stay equal. The idea of the cubic Bezier with an arc-length table is the
// New York demo's road-network.js (makeCurve, MIT); the handles here are a fixed fraction of the chord instead of the corner
// intersection, so an irregular junction cannot throw one off. Pure: no three.js, no DOM.

export const MITER_FLOOR = 0.35;   // 1 + cos of the turn angle is never taken below this
export const HANDLE = 0.38;        // a movement's Bezier handles: this fraction of the chord
export const LANE_MIN = 2.2;       // m: the narrowest lane the geometry makes (twin in pipeline/lanes_geom.py)
export const LANE_MAX = 3.75;      // m: the widest: a motorway lane is 3.75 m (#2787)
export const CURVE_STEPS = 16;     // samples of a movement curve (and its arc-length table)

/** The unit vector of (dx, dz); (1, 0) for a zero one. */
export function unit(dx, dz) {
  const length = Math.hypot(dx, dz);
  return length > 1e-9 ? [dx / length, dz / length] : [1, 0];
}

/** Length of the polyline `pts` ([[x, z], ...]). */
export function lengthOf(pts) {
  let sum = 0;
  for (let i = 1; i < pts.length; i++) sum += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return sum;
}

/** The part of `pts` from arc length `start` to `length - end`; a line shorter than both trims keeps 0.2 m of its middle. */
export function trimPolyline(pts, start, end) {
  const total = lengthOf(pts);
  let s0 = start;
  let s1 = total - end;
  if (s1 - s0 < 0.2) {
    const mid = total / 2;
    s0 = Math.max(0, mid - 0.1);
    s1 = Math.min(total, mid + 0.1);
  }
  const out = [];
  let run = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (seg <= 0) continue;
    const lo = run;
    const hi = run + seg;
    run = hi;
    if (hi <= s0 || lo >= s1) continue;
    const t0 = Math.max(0, (s0 - lo) / seg);
    const t1 = Math.min(1, (s1 - lo) / seg);
    const p = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0];
    if (out.length === 0 || Math.hypot(p[0] - out[out.length - 1][0], p[1] - out[out.length - 1][1]) > 1e-6) out.push(p);
    out.push([a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1]);
  }
  return out.length >= 2 ? out : [pts[0], pts[pts.length - 1]];
}

/** `pts` moved `d` m to the right of the travel direction (negative: left), mitred at the vertices. */
export function offsetPolyline(pts, d) {
  if (Math.abs(d) < 1e-9 || pts.length < 2) return pts.map((p) => [p[0], p[1]]);
  const normals = [];
  for (let i = 1; i < pts.length; i++) {
    const t = unit(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    normals.push([-t[1], t[0]]);
  }
  return pts.map((p, i) => {
    if (i === 0) return [p[0] + normals[0][0] * d, p[1] + normals[0][1] * d];
    if (i === pts.length - 1) return [p[0] + normals[i - 1][0] * d, p[1] + normals[i - 1][1] * d];
    const a = normals[i - 1];
    const b = normals[i];
    const denom = Math.max(1 + a[0] * b[0] + a[1] * b[1], MITER_FLOOR);
    return [p[0] + (a[0] + b[0]) * d / denom, p[1] + (a[1] + b[1]) * d / denom];
  });
}

/**
 * The rail of one lane: the edge's centre line (stored first-to-last) in travel order, cut by the trims at the lane's own start
 * and end (`trimStart`/`trimEnd` are the edge's, by edge end), then moved `offset` m to the right.
 */
export function laneRail(centre, forward, offset, trimStart, trimEnd) {
  const line = forward ? centre : centre.slice().reverse();
  const [lo, hi] = forward ? [trimStart, trimEnd] : [trimEnd, trimStart];
  return offsetPolyline(trimPolyline(line, lo, hi), offset);
}

/** Width of a lane on a carriageway `w` m wide; a two-way road shares it between both sides. */
export function laneWidth(w, nThis, nOther) {
  const n = Math.max(nThis, nOther, 1);
  const span = nOther > 0 && nThis > 0 ? w / 2 : w;
  return Math.max(LANE_MIN, Math.min(LANE_MAX, span / n));
}

/** Signed offset (right positive) of lane `index` (0 = leftmost in travel direction) from the edge's centre line. */
export function laneOffset(index, nThis, nOther, w) {
  const lw = laneWidth(w, nThis, nOther);
  return nOther > 0 ? (index + 0.5) * lw : (index - (nThis - 1) / 2) * lw;
}

/** Wrap an angle to (-pi, pi]. */
export function wrap(angle) {
  return ((angle + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
}

/** The cubic Bezier from `p0` leaving with heading `th0` to `p3` arriving with heading `th3`, `steps + 1` points. */
export function bezierPoints(p0, th0, p3, th3, steps = CURVE_STEPS) {
  const k = HANDLE * Math.hypot(p3[0] - p0[0], p3[1] - p0[1]);
  const p1 = [p0[0] + Math.cos(th0) * k, p0[1] + Math.sin(th0) * k];
  const p2 = [p3[0] - Math.cos(th3) * k, p3[1] - Math.sin(th3) * k];
  const out = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    out.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]
    ]);
  }
  return out;
}

/** A polyline with its cumulative arc lengths: `{ pts, cum, length }`. */
export function withTable(pts) {
  const cum = new Float64Array(pts.length);
  for (let i = 1; i < pts.length; i++) cum[i] = cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return { pts, cum, length: cum[pts.length - 1] };
}

/** The point at arc length `s` (clamped) of a `withTable` line and its heading: `{ x, z, th }`. */
export function pointAtLength(line, s) {
  const { pts, cum } = line;
  const clamped = Math.min(Math.max(s, 0), line.length);
  let lo = 1;
  let hi = pts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] < clamped) lo = mid + 1;
    else hi = mid;
  }
  const a = pts[lo - 1];
  const b = pts[lo];
  const seg = cum[lo] - cum[lo - 1];
  const t = seg > 1e-9 ? (clamped - cum[lo - 1]) / seg : 0;
  return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, th: Math.atan2(b[1] - a[1], b[0] - a[0]) };
}

/** Distance from (x, z) to the polyline `pts` and the arc length of the nearest point (`{ d, s }`). */
export function nearestOnPolyline(pts, x, z) {
  let best = { d: Infinity, s: 0 };
  let run = 0;
  for (let i = 1; i < pts.length; i++) {
    const ax = pts[i - 1][0];
    const az = pts[i - 1][1];
    const dx = pts[i][0] - ax;
    const dz = pts[i][1] - az;
    const seg2 = dx * dx + dz * dz;
    const seg = Math.sqrt(seg2);
    const t = seg2 > 1e-12 ? Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / seg2)) : 0;
    const d = Math.hypot(x - (ax + dx * t), z - (az + dz * t));
    if (d < best.d) best = { d, s: run + seg * t };
    run += seg;
  }
  return best;
}
