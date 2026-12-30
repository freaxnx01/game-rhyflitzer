// PoC Zürich (#1940): one terrain triangle split by one convex ring, in plan (x, z), heights carried along on the triangle's own
// plane. The hole the ground has over a tunnel used to be made by dropping whole 4 m triangles by their centroid, which left the
// saw-tooth edge the issue reports; the cut now runs exactly along the ring. Pure: no three.js, no DOM.

const EPS = 1e-9;          // m2 of cross product: nearer than this to an edge counts as on it
const SLIVER = 1e-6;       // m2: a piece this small is nothing and is dropped rather than drawn

// Twice the signed area of the (x, z) loop: positive where it is wound so that its inside lies left of every edge.
function windingArea(ring) {
  let sum = 0;
  for (let k = 0; k < ring.length; k++) {
    const [ax, az] = ring[k];
    const [bx, bz] = ring[(k + 1) % ring.length];
    sum += ax * bz - bx * az;
  }
  return sum;
}

// Which side of the ring edge (a, b) the point lies on: positive inside, negative outside, 0 on it.
const sideOf = (a, b, p) => (b[0] - a[0]) * (p[2] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);

/**
 * Where the segment (p, q) crosses the line through (a, b), the point interpolated on the segment so its height stays on the
 * triangle's plane. Computed from the segment's endpoints in lexicographic order, so the two triangles sharing an edge get the
 * bit-identical point and the cut leaves no crack in the ground.
 */
function crossing(p, q, a, b) {
  const [from, to] = p[0] < q[0] || (p[0] === q[0] && p[2] <= q[2]) ? [p, q] : [q, p];
  const here = sideOf(a, b, from);
  const there = sideOf(a, b, to);
  const u = here / (here - there);
  return [from[0] + (to[0] - from[0]) * u, from[1] + (to[1] - from[1]) * u, from[2] + (to[2] - from[2]) * u];
}

// The convex polygon cut by the line through the ring edge (a, b): the part on the inside and the part outside, each still convex.
function splitByEdge(polygon, a, b) {
  const sides = polygon.map((p) => sideOf(a, b, p));
  const keep = [];
  const drop = [];
  for (let i = 0; i < polygon.length; i++) {
    const j = (i + 1) % polygon.length;
    if (sides[i] >= -EPS) keep.push(polygon[i]);
    if (sides[i] <= EPS) drop.push(polygon[i]);
    if ((sides[i] > EPS && sides[j] < -EPS) || (sides[i] < -EPS && sides[j] > EPS)) {
      const point = crossing(polygon[i], polygon[j], a, b);
      keep.push(point);
      drop.push(point);
    }
  }
  return { keep, drop };
}

// A convex polygon as a fan of triangles, the slivers left out.
const fan = (polygon) => Array.from({ length: Math.max(0, polygon.length - 2) }, (_, k) => [polygon[0], polygon[k + 1], polygon[k + 2]])
  .filter((triangle) => Math.abs(sideOf([triangle[0][0], triangle[0][2]], [triangle[1][0], triangle[1][2]], triangle[2])) / 2 > SLIVER);

// The lowest value of the loop's points along the direction (nx, nz).
function lowest(loop, nx, nz) {
  let lo = Infinity;
  for (let i = 0; i < loop.length; i++) lo = Math.min(lo, loop[i][0] * nx + loop[i][1] * nz);
  return lo;
}

// The highest one.
function highest(loop, nx, nz) {
  let hi = -Infinity;
  for (let i = 0; i < loop.length; i++) hi = Math.max(hi, loop[i][0] * nx + loop[i][1] * nz);
  return hi;
}

// Whether the two convex loops are kept apart by the line through one edge of `edges`: the separating-axis test, one half of it.
// #2845: no arrays per edge, the terrain and the sidewalks ask it some hundred thousand times a tile beside a cutting.
function apartAlong(edges, here, there) {
  for (let k = 0; k < edges.length; k++) {
    const a = edges[k];
    const b = edges[k + 1 < edges.length ? k + 1 : 0];
    const nx = -(b[1] - a[1]);
    const nz = b[0] - a[0];
    if (highest(here, nx, nz) <= lowest(there, nx, nz) + EPS || highest(there, nx, nz) <= lowest(here, nx, nz) + EPS) return true;
  }
  return false;
}

/**
 * #2821: the part of `triangle` where `clear(x, z, y)` is not negative, as triangles. `clear` runs straight over the triangle, so the cut is the
 * line between its corners' values, taken in one order like `crossing` does, so two triangles sharing an edge agree on it.
 */
export function clearPart(triangle, clear) {
  const values = triangle.map(([x, y, z]) => clear(x, z, y));
  if (values.every((value) => value >= 0)) return [triangle];
  const kept = [];
  for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3;
    if (values[i] >= 0) kept.push(triangle[i]);
    if ((values[i] >= 0) === (values[j] >= 0)) continue;
    const [p, q] = [triangle[i], triangle[j]];
    const [from, to] = p[0] < q[0] || (p[0] === q[0] && p[2] <= q[2]) ? [i, j] : [j, i];
    const u = values[from] / (values[from] - values[to]);
    kept.push(triangle[from].map((value, axis) => value + (triangle[to][axis] - value) * u));
  }
  return fan(kept);
}

/**
 * Whether the two convex loops ([[x, z], ...]) overlap at all; touching along an edge or a corner does not count. The terrain asks
 * it before splitting: a shape that only shares a cell with a triangle would otherwise cut it along the whole line its edge lies
 * on, for no change to the surface -- which, over a tunnel running diagonally through a tile, is thousands of vertices.
 */
export const loopsOverlap = (one, other) => !apartAlong(one, one, other) && !apartAlong(other, one, other);

/**
 * `triangle` ([[x, y, z] x 3]) split by the convex `ring` ([[x, z], ...], either winding): { inside, outside }, lists of triangles
 * that together tile the triangle. The triangle is cut by one ring edge after the other; what falls outside an edge is finished and
 * what is left goes on to the next, so `inside` is the part under the whole ring.
 */
export function splitTriangle(triangle, ring) {
  const loop = windingArea(ring) >= 0 ? ring : [...ring].reverse();
  let pending = [triangle];
  const outside = [];
  for (let k = 0; k < loop.length && pending.length > 0; k++) {
    const a = loop[k];
    const b = loop[(k + 1) % loop.length];
    const next = [];
    for (const polygon of pending) {
      const { keep, drop } = splitByEdge(polygon, a, b);
      if (keep.length >= 3) next.push(keep);
      if (drop.length >= 3) outside.push(drop);
    }
    pending = next;
  }
  return { inside: pending.flatMap(fan), outside: outside.flatMap(fan) };
}
