// PoC Zürich (#2685): a tram line's geometry -- the polyline a tram's 7 modules follow, and where its joints land at
// a given arc-length `s`. Pure: no three.js, no DOM, so node --test can load it. `s` is the arc length along the
// line's own `pts` (data/tram-lines.json TRL1); behind s = 0 and past the line's end the line continues straight.

function unit(dx, dz) {
  const length = Math.hypot(dx, dz) || 1;
  return { x: dx / length, z: dz / length };
}

function along(point, dir, distance) {
  return { x: point[0] + dir.x * distance, z: point[1] + dir.z * distance };
}

// The point at arc length `s` on `pts` (cumulative arc lengths `cumulative`): linear interpolation on the line, or
// a straight extension beyond either end.
function pointAt(pts, cumulative, s) {
  if (pts.length === 1) return { x: pts[0][0], z: pts[0][1] };
  const length = cumulative[cumulative.length - 1];
  if (s <= 0) return along(pts[0], unit(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]), -s);
  if (s >= length) {
    const last = pts.length - 1;
    return along(pts[last], unit(pts[last][0] - pts[last - 1][0], pts[last][1] - pts[last - 1][1]), s - length);
  }
  let i = 0;
  while (cumulative[i + 1] < s) i++;
  const span = cumulative[i + 1] - cumulative[i];
  const t = span > 0 ? (s - cumulative[i]) / span : 0;
  return { x: pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, z: pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t };
}

/**
 * A TRL1 line (`{ id, ref, colour, from, to, pts, stops, spans }`) as a geometry: `{ id, ref, to, length, box, stopS,
 * at(s), spanAt(s) }`. `at(s)` is the point at arc length `s`, continuing straight behind 0 and past the end.
 * `spanAt(s)` is `'bridge'` / `'tunnel'` / null, from the line's own spans (`{ kind, s0, s1 }`). `points` and
 * `cumulative` are kept for `jointsAt`, in this same module.
 */
export function createLine(line) {
  const pts = line.pts;
  const cumulative = [0];
  for (let i = 1; i < pts.length; i++) {
    cumulative.push(cumulative[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  }
  const length = cumulative[cumulative.length - 1];
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (const [x, z] of pts) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    z0 = Math.min(z0, z);
    z1 = Math.max(z1, z);
  }
  const spans = line.spans ?? [];
  return {
    id: line.id,
    ref: line.ref,
    to: line.to,
    length,
    box: { x0, x1, z0, z1 },
    stopS: (line.stops ?? []).map((stop) => stop.s),
    at: (s) => pointAt(pts, cumulative, s),
    spans,
    spanAt: (s) => spans.find((span) => s >= span.s0 && s <= span.s1)?.kind ?? null,
    points: pts,
    cumulative
  };
}

// The first point of segment p -> q (both { x, z }) at straight-line distance `L` from `anchor`, moving away from
// `p` (whose distance to `anchor` must already be < L): the positive root of the segment/circle intersection, or
// null when the whole segment stays inside the circle.
function segmentCircleHit(p, q, anchor, length) {
  const dx = q.x - p.x;
  const dz = q.z - p.z;
  const a = dx * dx + dz * dz;
  if (a === 0) return null;
  const fx = p.x - anchor.x;
  const fz = p.z - anchor.z;
  const b = 2 * (fx * dx + fz * dz);
  const c = fx * fx + fz * fz - length * length;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const t = (-b + Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? { x: p.x + dx * t, z: p.z + dz * t, t } : null;
}

// The point on the ray from `origin` in direction `dir` (unit vector) at straight-line distance `L` from `anchor`:
// origin's own distance to `anchor` must already be < L, so a forward (t >= 0) root always exists.
function rayCircleHit(origin, dir, anchor, length) {
  const fx = origin.x - anchor.x;
  const fz = origin.z - anchor.z;
  const b = 2 * (fx * dir.x + fz * dir.z);
  const c = fx * fx + fz * fz - length * length;
  const disc = Math.max(b * b - 4 * c, 0);
  const t = (-b + Math.sqrt(disc)) / 2;
  return { x: origin.x + dir.x * t, z: origin.z + dir.z * t, t };
}

// The joint straight-line distance `moduleLength` behind `anchor` (at arc length `anchorS`): walk the line's own
// points backwards solving the circle intersection on each segment, then the straight extension before the start.
function jointBehind(points, cumulative, anchor, anchorS, moduleLength) {
  let previousPoint = anchor;
  let previousS = anchorS;
  for (let k = cumulative.length - 1; k >= 0; k--) {
    if (cumulative[k] >= anchorS) continue;
    const vertex = { x: points[k][0], z: points[k][1] };
    const hit = segmentCircleHit(previousPoint, vertex, anchor, moduleLength);
    if (hit) return { x: hit.x, z: hit.z, s: previousS + (cumulative[k] - previousS) * hit.t };
    previousPoint = vertex;
    previousS = cumulative[k];
  }
  const dir = unit(points[0][0] - points[1][0], points[0][1] - points[1][1]);
  const hit = rayCircleHit(previousPoint, dir, anchor, moduleLength);
  return { x: hit.x, z: hit.z, s: previousS - hit.t };
}

/**
 * The tram's `lengths.length + 1` joints (front first) with their front at arc length `s`: each one the straight-
 * line distance of the module ahead of it (`lengths`, front to rear) behind the one before, on `line`'s own points
 * (behind s = 0 the line continues straight, so joints never go undefined there).
 */
export function jointsAt(line, s, lengths) {
  const front = line.at(s);
  const joints = [{ x: front.x, z: front.z, s }];
  for (const moduleLength of lengths) {
    const last = joints[joints.length - 1];
    joints.push(jointBehind(line.points, line.cumulative, { x: last.x, z: last.z }, last.s, moduleLength));
  }
  return joints;
}

/**
 * One pose per module between consecutive joints: `{ x, z, th, s, front, rear }` -- the midpoint, the heading from
 * the rear joint to the front one (`th`: forward = (cos th, sin th)), the mean of the two joints' `s`, and the
 * joints themselves (so a later stage can seat each end on its own ground/deck height).
 */
export function modulePoses(joints) {
  const poses = [];
  for (let i = 0; i < joints.length - 1; i++) {
    const front = joints[i];
    const rear = joints[i + 1];
    poses.push({
      x: (front.x + rear.x) / 2,
      z: (front.z + rear.z) / 2,
      th: Math.atan2(front.z - rear.z, front.x - rear.x),
      s: (front.s + rear.s) / 2,
      front,
      rear
    });
  }
  return poses;
}
