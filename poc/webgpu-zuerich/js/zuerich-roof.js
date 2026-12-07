// #1494: the gable roof on the footprint ring. The ridge runs along the long axis of the fitted rectangle through its
// centre; a point's roof height follows its signed distance `v` across that axis, so each side of the ridge is one
// planar slope and no roof stands outside the walls. Pure: no three.js, no DOM (zuerich-buildings.js triangulates the
// ring with three's ShapeUtils and hands the faces in).
import { ridgeRise } from './zuerich-building-facts.js';

const EPS = 1e-9;

/** The ridge line of a fitted rectangle [cx, cz, long, short, angle]: a point and unit vectors along (u) and across (v). */
export function ridgeAxis(rect) {
  const [cx, cz, , , angle] = rect;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { cx, cz, ux: cos, uz: sin, vx: -sin, vz: cos };
}

/** Signed distance of (x, z) from the ridge line, positive on the +v side. */
export const acrossRidge = (axis, x, z) => (x - axis.cx) * axis.vx + (z - axis.cz) * axis.vz;

/** The largest distance of any ring vertex from the ridge line: the roof reaches the eaves there. */
export function ringHalfWidth(ring, axis) {
  return Math.max(...ring.map(([x, z]) => Math.abs(acrossRidge(axis, x, z))));
}

/** Roof height at across-distance `v`: the ridge height on the ridge line, the eaves at `halfWidth` and beyond. */
export const roofHeight = (v, halfWidth, eaves, rise) => eaves + rise * Math.max(0, 1 - Math.abs(v) / halfWidth);

const crossing = (a, b, va, vb) => {
  const t = va / (va - vb);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
};

/**
 * The top edge of one wall from `from` to `to` ([x, z] each) as points { x, z, y }: the roof height at both ends and,
 * where the edge crosses the ridge line, a vertex on it, so the gable end is closed with wall.
 */
export function wallTopProfile(from, to, axis, halfWidth, eaves, rise) {
  const vFrom = acrossRidge(axis, from[0], from[1]);
  const vTo = acrossRidge(axis, to[0], to[1]);
  const at = ([x, z], v) => ({ x, z, y: roofHeight(v, halfWidth, eaves, rise) });
  if (vFrom * vTo >= -EPS) return [at(from, vFrom), at(to, vTo)];
  const [x, z] = crossing(from, to, vFrom, vTo);
  return [at(from, vFrom), at([x, z], 0), at(to, vTo)];
}

/** Clips a convex polygon to one side of the ridge line (side = +1 or -1), keeping the points on the line. */
function clipToSide(points, axis, side) {
  const out = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const va = acrossRidge(axis, a[0], a[1]) * side;
    const vb = acrossRidge(axis, b[0], b[1]) * side;
    if (va >= -EPS) out.push(a);
    if ((va > EPS && vb < -EPS) || (va < -EPS && vb > EPS)) out.push(crossing(a, b, va, vb));
  }
  return out;
}

const area2 = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);

/** One triangle [[x, z] x3] cut at the ridge line into triangles that each lie on one side of it. */
export function splitTriangle(triangle, axis) {
  const sides = triangle.map(([x, z]) => acrossRidge(axis, x, z));
  if (sides.every((v) => v >= -EPS) || sides.every((v) => v <= EPS)) return [triangle];
  const parts = [];
  for (const side of [1, -1]) {
    const polygon = clipToSide(triangle, axis, side);
    for (let i = 1; i + 1 < polygon.length; i++) {
      if (Math.abs(area2(polygon[0], polygon[i], polygon[i + 1])) > EPS) parts.push([polygon[0], polygon[i], polygon[i + 1]]);
    }
  }
  return parts;
}

/**
 * The roof over `ring` as upward-facing triangles of [x, y, z] points. `faces` is a triangulation of the ring (index
 * triples). Each triangle is cut at the ridge line and every vertex lifted by roofHeight, so the roof stays inside the
 * ring and meets the wall tops (wallTopProfile) exactly. `rise` is ridgeRise of the rectangle's short side.
 */
export function gableRoof(ring, rect, eaves, faces) {
  const axis = ridgeAxis(rect);
  const halfWidth = ringHalfWidth(ring, axis);
  const rise = ridgeRise(rect[3]);
  const lift = ([x, z]) => [x, roofHeight(acrossRidge(axis, x, z), halfWidth, eaves, rise), z];
  const triangles = [];
  for (const face of faces) {
    for (const part of splitTriangle(face.map((i) => ring[i]), axis)) {
      const lifted = part.map(lift);
      triangles.push(area2(part[0], part[1], part[2]) > 0 ? [lifted[0], lifted[2], lifted[1]] : lifted);
    }
  }
  return { axis, halfWidth, rise, triangles };
}
