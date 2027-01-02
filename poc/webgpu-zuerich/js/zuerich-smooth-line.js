// PoC Zürich (#2809): smooth lines from the polylines of the map -- a corner rounded into an arc, a curve that joins two lines
// in their own directions, a line moved aside by an amount that changes along it, a taper's S. The motorway's lines, rails and
// the edge of its asphalt are made with them (zuerich-motorway.js), so none of them kinks at a point of the network.
// World x east, z south, heading th = atan2(dz, dx), right of a travel direction t is (-t.z, t.x). Pure: no three.js, no DOM.
import { HANDLE, wrap } from './zuerich-lane-geom.js';

export const SMOOTH = Object.freeze({
  cut: 10,       // m: a corner is rounded over at most this far to either side of its vertex ...
  dev: 0.4,      // ... and so that the arc passes the vertex no further off than this, m
  turn: 0.03,    // rad: no vertex of an arc or a connector turns more than this (1.7 degrees)
  straight: 0.002, // rad: a vertex turning less is left alone
  join: 0.05     // m: points nearer than this are one
});

const CONNECT_FROM = 1;            // m: a shorter connector is the straight piece (nothing to see of a curve)
const CONNECT_TURN = Math.PI / 3;  // rad: so is one whose end points more than this away from the other end (no loop, no hook)

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const headingOf = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);

/** 0 below 0, 1 above 1, an S with level ends between. */
export function smoothstep(u) {
  const t = Math.min(1, Math.max(0, u));
  return t * t * (3 - 2 * t);
}

/** `pts` without the points that lie within SMOOTH.join of the one before (the last point is kept). */
export function withoutShortPieces(pts, min = SMOOTH.join) {
  const out = [];
  for (const p of pts) {
    if (out.length > 0 && dist(out[out.length - 1], p) < min) continue;
    out.push([p[0], p[1]]);
  }
  const last = pts[pts.length - 1];
  if (out.length > 1 && last && dist(out[out.length - 1], last) > 0) out[out.length - 1] = [last[0], last[1]];
  return out;
}

/** The heading of the first and of the last piece of `pts`. */
export const startHeading = (pts) => headingOf(pts[0], pts[1]);
export const endHeading = (pts) => headingOf(pts[pts.length - 2], pts[pts.length - 1]);

/**
 * `pts` with every corner rounded: an arc (a quadratic Bezier on the corner's two sides) that leaves the line `t` m before the
 * vertex and meets it again `t` m after it -- `t` at most `cut`, half of either side, and what keeps the arc within `dev` of
 * the vertex. The ends stay where they are; an arc gets a point at least every `turn` rad.
 */
export function rounded(pts, { cut = SMOOTH.cut, dev = SMOOTH.dev, turn = SMOOTH.turn } = {}) {
  const line = withoutShortPieces(pts);
  if (line.length < 3) return line;
  const out = [line[0]];
  for (let i = 1; i < line.length - 1; i++) {
    const [a, p, b] = [line[i - 1], line[i], line[i + 1]];
    const theta = Math.abs(wrap(headingOf(p, b) - headingOf(a, p)));
    if (theta < SMOOTH.straight) {
      out.push(p);
      continue;
    }
    const [la, lb] = [dist(a, p), dist(p, b)];
    const t = Math.min(cut, la / 2, lb / 2, 2 * dev / Math.sin(theta / 2));
    const from = [p[0] + (a[0] - p[0]) * t / la, p[1] + (a[1] - p[1]) * t / la];
    const to = [p[0] + (b[0] - p[0]) * t / lb, p[1] + (b[1] - p[1]) * t / lb];
    const arc = (parts) => Array.from({ length: parts + 1 }, (_, k) => {
      const u = k / parts;
      const v = 1 - u;
      return [v * v * from[0] + 2 * v * u * p[0] + u * u * to[0], v * v * from[1] + 2 * v * u * p[1] + u * u * to[1]];
    });
    out.push(...fine(arc, Math.max(2, Math.ceil(theta / turn)), turn, Infinity));
  }
  out.push(line[line.length - 1]);
  return withoutShortPieces(out, 1e-6);
}

// `make(parts)` with as many parts as it takes for no vertex to turn more than `turn` and no piece to be longer than `step`.
function fine(make, parts, turn, step) {
  let count = parts;
  for (let round = 0; round < 12; round++) {
    const pts = make(count);
    let worst = 0;
    let longest = 0;
    for (let i = 1; i < pts.length; i++) {
      longest = Math.max(longest, dist(pts[i - 1], pts[i]));
      if (i < pts.length - 1) worst = Math.max(worst, Math.abs(wrap(headingOf(pts[i], pts[i + 1]) - headingOf(pts[i - 1], pts[i]))));
    }
    if ((worst <= turn && longest <= step) || count > 4000) return pts;
    count = Math.ceil(count * Math.max(1.25, Math.min(4, worst / turn, longest / step)));
  }
  return make(count);
}

/** `pts` with point i moved `offsets[i]` m to the right of the travel direction (negative: left), mitred at the vertices. */
export function offsetVarying(pts, offsets) {
  if (pts.length < 2) return pts.map((p) => [p[0], p[1]]);
  const normals = [];
  for (let i = 1; i < pts.length; i++) {
    const length = dist(pts[i - 1], pts[i]) || 1;
    normals.push([-(pts[i][1] - pts[i - 1][1]) / length, (pts[i][0] - pts[i - 1][0]) / length]);
  }
  return pts.map((p, i) => {
    const a = normals[Math.max(i - 1, 0)];
    const b = normals[Math.min(i, normals.length - 1)];
    const denom = Math.max(1 + a[0] * b[0] + a[1] * b[1], 0.35);
    return [p[0] + (a[0] + b[0]) * offsets[i] / denom, p[1] + (a[1] + b[1]) * offsets[i] / denom];
  });
}

function bezier(p0, th0, p3, th3, parts) {
  const k = HANDLE * dist(p0, p3);
  const p1 = [p0[0] + Math.cos(th0) * k, p0[1] + Math.sin(th0) * k];
  const p2 = [p3[0] - Math.cos(th3) * k, p3[1] - Math.sin(th3) * k];
  const out = [];
  for (let i = 0; i <= parts; i++) {
    const t = i / parts;
    const u = 1 - t;
    out.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]
    ]);
  }
  return out;
}

/**
 * The curve from `a` (leaving with heading `thA`) to `b` (arriving with heading `thB`): a cubic Bezier, so a line that runs
 * into it and one that runs on from it do not kink. A point at least every `step` m and every SMOOTH.turn rad. Two points
 * where the ends are one, and the straight piece where the ends are too near or point too far away from each other.
 */
export function connector(a, thA, b, thB, step = 2) {
  const chord = dist(a, b);
  if (chord < SMOOTH.join) return [[a[0], a[1]], [b[0], b[1]]];
  const along = headingOf(a, b);
  const lengthParts = Math.max(1, Math.ceil(chord / step - 1e-9));
  const straight = () => Array.from({ length: lengthParts + 1 }, (_, i) => [a[0] + (b[0] - a[0]) * i / lengthParts, a[1] + (b[1] - a[1]) * i / lengthParts]);
  if (chord < CONNECT_FROM || Math.abs(wrap(thA - along)) > CONNECT_TURN || Math.abs(wrap(thB - along)) > CONNECT_TURN) return straight();
  return fine((parts) => bezier(a, thA, b, thB, parts), lengthParts, SMOOTH.turn, step + 1e-9);
}

/** `pts` again with a point exactly every `step` m of its length and its last point: `[[x, z], ...]`. */
export function uniform(pts, step) {
  const out = [[pts[0][0], pts[0][1]]];
  let want = step;
  let run = 0;
  for (let i = 1; i < pts.length; i++) {
    const seg = dist(pts[i - 1], pts[i]);
    while (seg > 0 && want <= run + seg + 1e-9) {
      const t = Math.min(1, (want - run) / seg);
      out.push([pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]);
      want += step;
    }
    run += seg;
  }
  const last = pts[pts.length - 1];
  if (dist(out[out.length - 1], last) > 1e-6) out.push([last[0], last[1]]);
  else out[out.length - 1] = [last[0], last[1]];
  return out;
}

/** `count` points evenly along `pts` (first and last included). */
export function spread(pts, count) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
  const total = cum[cum.length - 1];
  const out = [];
  let i = 1;
  for (let k = 0; k < count; k++) {
    const s = count === 1 ? 0 : total * k / (count - 1);
    while (i < pts.length - 1 && cum[i] < s) i += 1;
    const seg = cum[i] - cum[i - 1];
    const t = seg > 1e-12 ? Math.min(1, Math.max(0, (s - cum[i - 1]) / seg)) : 0;
    out.push([pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]);
  }
  return out;
}

/**
 * The turn at every inner vertex of `pts` as `{ angle (rad), perMetre (rad per m: the angle over the mean of the two pieces
 * that meet there), x, z }`. The measure of how smooth a drawn line is.
 */
export function turnsOf(pts) {
  const out = [];
  for (let i = 1; i < pts.length - 1; i++) {
    const [la, lb] = [dist(pts[i - 1], pts[i]), dist(pts[i], pts[i + 1])];
    if (la < 1e-6 || lb < 1e-6) continue;
    const angle = Math.abs(wrap(headingOf(pts[i], pts[i + 1]) - headingOf(pts[i - 1], pts[i])));
    out.push({ angle, perMetre: angle / ((la + lb) / 2), x: pts[i][0], z: pts[i][1] });
  }
  return out;
}
