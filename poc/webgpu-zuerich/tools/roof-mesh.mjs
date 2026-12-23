// #1661 part 3: the roof bake -- the eaves polygon of a footprint (gable edges pushed outward), the straight-skeleton
// faces over it cut back to the footprint, and the mesh with its heights and checks (Task 2 below). Pure: the skeleton
// comes in as a function (npm `straight-skeleton`, CGAL as Wasm, installed outside the repo -- nothing of it ships).
export const PUSH = 30;                    // m: a gable edge's line is moved this far outward before the skeleton runs
export const MANSARD_TILT = 70;             // degrees: the steep lower band of a mansard
export const BREAK_MAX = 0.8;               // the mansard break lies at most this far in (of tmax)
export const MAX_RING = 40;                 // vertices: a longer ring is baked flat
export const AREA_TOLERANCE = 0.01;         // the mesh's plan area may differ from the footprint's by this share
const MIN_FACE_AREA = 0.01;                 // m2: a smaller skeleton face is dropped
const PARALLEL = 1e-9;                      // cross product under which two edge lines count as parallel

/** Twice the signed area of a ring: positive counter-clockwise. */
function shoelace(ring) {
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x, z] = ring[i];
    const [nx, nz] = ring[(i + 1) % ring.length];
    area += x * nz - nx * z;
  }
  return area;
}

/** Whether a ring's non-adjacent edges cross each other (a corner may lie on a neighbour's line, so ends get slack). */
function selfIntersecting(ring) {
  const crosses = (a, b, c, d) => {
    const side = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    const d1 = side(a, b, c);
    const d2 = side(a, b, d);
    const d3 = side(c, d, a);
    const d4 = side(c, d, b);
    return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
  };
  for (let i = 0; i < ring.length; i++) {
    for (let j = i + 2; j < ring.length; j++) {
      if (i === 0 && j === ring.length - 1) continue;
      if (crosses(ring[i], ring[(i + 1) % ring.length], ring[j], ring[(j + 1) % ring.length])) return true;
    }
  }
  return false;
}

/**
 * The polygon the skeleton runs on: every `g` edge's line moved PUSH metres outward, the corners at the intersections of
 * the neighbouring edge lines. Null when neighbours are parallel with different roles, or the result is not simple.
 */
export function eavesPolygon(ring, roles) {
  if (!Array.isArray(ring) || ring.length < 3 || roles.length !== ring.length) return null;
  const orientation = Math.sign(shoelace(ring));
  if (orientation === 0) return null;
  if (![...roles].some((role) => role === 'g')) return ring.map(([x, z]) => [x, z]);
  const lines = ring.map((point, i) => {
    const next = ring[(i + 1) % ring.length];
    const dx = next[0] - point[0];
    const dz = next[1] - point[1];
    const len = Math.hypot(dx, dz);
    if (len < 1e-9) return null;
    const nx = (orientation > 0 ? dz : -dz) / len;              // the outward normal, both windings
    const nz = (orientation > 0 ? -dx : dx) / len;
    return { px: roles[i] === 'g' ? point[0] + PUSH * nx : point[0], pz: roles[i] === 'g' ? point[1] + PUSH * nz : point[1], dx, dz, nx, nz, role: roles[i] };
  });
  if (lines.some((line) => !line)) return null;
  const corners = [];
  for (let i = 0; i < ring.length; i++) {
    const prev = lines[(i + ring.length - 1) % ring.length];
    const line = lines[i];
    const denom = prev.dx * line.dz - prev.dz * line.dx;
    if (Math.abs(denom) < PARALLEL) {
      // consecutive parallel edges are collinear: both lines pass through the corner (both e) or its pushed image (both g)
      if (prev.role !== line.role) return null;                  // one line shifted, the other not: no corner exists
      if (prev.role === 'e') corners.push([ring[i][0], ring[i][1]]);
      else corners.push([ring[i][0] + PUSH * line.nx, ring[i][1] + PUSH * line.nz]);
      continue;
    }
    const t = ((line.px - prev.px) * line.dz - (line.pz - prev.pz) * line.dx) / denom;
    const x = prev.px + t * prev.dx;
    const z = prev.pz + t * prev.dz;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
    corners.push([x, z]);
  }
  if (Math.sign(shoelace(corners)) !== orientation || selfIntersecting(corners)) return null;
  return corners;
}

/**
 * Sutherland-Hodgman: `points` ([[x, z, t], ...], any extra components interpolated with them) cut to the side of the
 * `valueOf` sign that `keep` names (1 keeps the positive side, -1 the negative). Serves the gable half-planes and the
 * mansard break.
 */
export function cutByValue(points, valueOf, keep) {
  const out = [];
  for (let i = 0; i < points.length; i++) {
    const cur = points[i];
    const next = points[(i + 1) % points.length];
    const here = valueOf(cur) * keep;
    const there = valueOf(next) * keep;
    if (here >= 0) out.push(cur);
    if ((here >= 0) !== (there >= 0)) out.push(cur.map((c, k) => c + (next[k] - c) * (here / (here - there))));
  }
  return out;
}

/** The plan area of a face's [[x, z, ...], ...] points. */
function faceArea(points) {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const [x, z] = points[i];
    const [nx, nz] = points[(i + 1) % points.length];
    area += x * nz - nx * z;
  }
  return Math.abs(area) / 2;
}

/**
 * The skeleton's faces over the eaves polygon, cut back to the inner side of every `g` edge: [[[x, z, t], ...], ...],
 * `t` the distance run in from the edges. Null when the eaves polygon, the skeleton or every face fails.
 */
export function roofFaces(ring, roles, skeleton) {
  const eaves = eavesPolygon(ring, roles);
  if (!eaves) return null;
  const orientation = Math.sign(shoelace(ring));
  const counterClockwise = shoelace(eaves) > 0 ? eaves : [...eaves].reverse();
  let result = null;
  try {
    result = skeleton([...counterClockwise, counterClockwise[0]]);
  } catch {
    return null;                                                 // a throwing skeleton counts as no skeleton
  }
  if (!result || !Array.isArray(result.vertices) || !Array.isArray(result.polygons)) return null;
  const faces = [];
  for (const polygon of result.polygons) {
    let points = polygon.map((index) => {
      const [x, z, t] = result.vertices[index];
      return [x, z, t];
    });
    for (let i = 0; i < ring.length && points.length >= 3; i++) {
      if (roles[i] !== 'g') continue;
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const nx = (orientation > 0 ? b[1] - a[1] : a[1] - b[1]) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
      const nz = (orientation > 0 ? a[0] - b[0] : b[0] - a[0]) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
      points = cutByValue(points, ([x, z]) => (x - a[0]) * nx + (z - a[1]) * nz, -1);   // keep the inner side
    }
    if (points.length >= 3 && faceArea(points) >= MIN_FACE_AREA) faces.push(points);
  }
  return faces.length ? faces : null;
}
