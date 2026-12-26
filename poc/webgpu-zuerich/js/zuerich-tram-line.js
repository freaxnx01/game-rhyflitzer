// PoC Zürich (#2685): one tram line's own geometry -- the position at an arbitrary arc length, which bridge/tunnel
// span (if any) covers it, and the straight-ahead joints of an articulated tram's body standing on it. Pure: no
// three.js, no DOM, so node --test can load it. World metres, x east, z south; th = atan2(dz, dx) (zuerich-geom.js
// convention), a growing th turns right.

function cumulative(pts) {
  const c = [0];
  for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return c;
}

// The point at arc length `s`: interpolated inside [0, length], extrapolated in a straight line along the
// boundary segment's own direction before 0 or after the end -- a tram queued before its line's start, or a
// module whose tail reaches past where `s` was asked for, still gets a finite pose ("the line continues straight").
function pointAt(pts, cum, s) {
  const n = pts.length - 1;
  const length = cum[n];
  if (s <= 0) {
    const [ax, az] = pts[0];
    const [bx, bz] = pts[Math.min(1, n)];
    const segLen = cum[Math.min(1, n)] || 1;
    const ux = (bx - ax) / segLen, uz = (bz - az) / segLen;
    return { x: ax + ux * s, z: az + uz * s };
  }
  if (s >= length) {
    const [ax, az] = pts[Math.max(n - 1, 0)];
    const [bx, bz] = pts[n];
    const segLen = (cum[n] - cum[Math.max(n - 1, 0)]) || 1;
    const ux = (bx - ax) / segLen, uz = (bz - az) / segLen;
    const over = s - length;
    return { x: bx + ux * over, z: bz + uz * over };
  }
  let i = 0;
  while (cum[i + 1] < s) i++;
  const segLen = (cum[i + 1] - cum[i]) || 1;
  const u = (s - cum[i]) / segLen;
  return { x: pts[i][0] + (pts[i + 1][0] - pts[i][0]) * u, z: pts[i][1] + (pts[i + 1][1] - pts[i][1]) * u };
}

/**
 * One line's geometry from its `data/tram-lines.json` (TRL1) record: `id`, `ref`, `to`, `length`, a world-metre
 * bounding `box`, its stops' arc lengths (`stopS`), the point at an arc length (`at`) and which span (if any)
 * covers it (`spanAt`).
 */
export function createLine(line) {
  const pts = line.pts;
  const cum = cumulative(pts);
  const length = cum[cum.length - 1];
  const xs = pts.map((p) => p[0]);
  const zs = pts.map((p) => p[1]);
  const spans = line.spans ?? [];
  return {
    id: line.id,
    ref: line.ref,
    to: line.to,
    length,
    box: { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) },
    stopS: (line.stops ?? []).map((stop) => stop.s),
    at(s) {
      return pointAt(pts, cum, s);
    },
    spanAt(s) {
      for (const span of spans) {
        if (s >= span.s0 && s <= span.s1) return span.kind;
      }
      return null;
    },
  };
}

// The point at straight-line distance `dist` behind (originX, originZ), walking backward along the polyline from
// arc length `fromS`: the first segment behind the cursor whose far end is at or beyond `dist` gets the exact
// crossing point solved as a quadratic in the segment's own parameter; a cursor that reaches pts[0] without
// covering `dist` keeps walking on the straight extension of the first segment (the line "continues straight").
function stepBack(pts, cum, originX, originZ, fromS, dist) {
  const n = cum.length - 1;
  const [ax0, az0] = pts[0];
  const [bx0, bz0] = pts[Math.min(1, n)];
  const firstLen = cum[Math.min(1, n)] || 1;
  const ux = (bx0 - ax0) / firstLen;
  const uz = (bz0 - az0) / firstLen;

  let idx = fromS <= 0 ? -1 : (() => {
    let i = 0;
    while (i < n - 1 && cum[i + 1] < fromS) i++;
    return i;
  })();
  let cursor = pointAt(pts, cum, fromS);
  let cursorS = fromS;

  for (;;) {
    const infinite = idx < 0;
    const dx = infinite ? -ux : pts[idx][0] - cursor.x;
    const dz = infinite ? -uz : pts[idx][1] - cursor.z;
    const segStartS = infinite ? null : cum[idx];
    const fx = cursor.x - originX;
    const fz = cursor.z - originZ;
    const a = dx * dx + dz * dz;
    const b = 2 * (fx * dx + fz * dz);
    const c = fx * fx + fz * fz - dist * dist;
    if (a > 1e-15) {
      const disc = b * b - 4 * a * c;
      if (disc >= 0) {
        const sq = Math.sqrt(disc);
        const hi = infinite ? Infinity : 1 + 1e-9;
        const roots = [(-b + sq) / (2 * a), (-b - sq) / (2 * a)]
          .filter((t) => t >= -1e-9 && t <= hi)
          .map((t) => Math.max(0, t))
          .sort((x, y) => x - y);
        if (roots.length) {
          const t = roots[0];
          const px = cursor.x + t * dx;
          const pz = cursor.z + t * dz;
          const ps = infinite ? cursorS - t : cursorS + t * (segStartS - cursorS);
          return { x: px, z: pz, s: ps };
        }
      }
    }
    if (idx < 0) return { x: cursor.x, z: cursor.z, s: cursorS }; // guard: should not happen for dist, firstLen > 0
    cursor = { x: pts[idx][0], z: pts[idx][1] };
    cursorS = cum[idx];
    idx -= 1;
  }
}

/**
 * The `lengths.length + 1` joints of an articulated tram whose front is at arc length `s` on `line.pts`: front
 * first, each following joint at the straight-line distance of its module's length behind the one before.
 */
export function jointsAt(line, s, lengths) {
  const pts = line.pts;
  const cum = cumulative(pts);
  const front = pointAt(pts, cum, s);
  const joints = [{ x: front.x, z: front.z, s }];
  for (const moduleLength of lengths) {
    const prev = joints[joints.length - 1];
    joints.push(stepBack(pts, cum, prev.x, prev.z, prev.s, moduleLength));
  }
  return joints;
}

/**
 * One pose per module between consecutive joints: its middle, heading (forward = rear -> front, as `th =
 * atan2(dz, dx)`), and the arc length `s` at the mean of its two joints' own `s`.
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
      rear,
    });
  }
  return poses;
}
