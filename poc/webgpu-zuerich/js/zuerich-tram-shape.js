// PoC Zürich (#2685, #2839): the building blocks of the tram's shapes -- faces, boxes and bars appended to pure arrays. The
// body (zuerich-tram-model.js) and the interior (zuerich-tram-interior.js) are made of them.

const srgb = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map((value) => {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
/**
 * A paint: linear colour, roughness, glow (times its colour; negative: the share of the cabin light it stands in, which is faint
 * by day and bright at night).
 */
export const paintOf = (hex, roughness, glow = 0) => Object.freeze({ colour: srgb(hex), roughness, glow });

const emptyPart = () => ({ positions: [], normals: [], colours: [], surface: [], indices: [] });
/** An empty shape; its `glass` is a shape of its own, because the panes are drawn by a see-through material. */
export const emptyShape = () => ({ ...emptyPart(), glass: emptyPart() });

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const along = (p, dir, d) => [p[0] + dir[0] * d, p[1] + dir[1] * d, p[2] + dir[2] * d];
export function unit(v) {
  const length = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / length, v[1] / length, v[2] / length];
}
function centroid(points) {
  const sum = [0, 0, 0];
  for (const p of points) for (let k = 0; k < 3; k++) sum[k] += p[k] / points.length;
  return sum;
}

export const AXIS_Y = 1.7;
// The point on the body's axis beside `points`: a wall, roof or floor panel faces away from it.
const axisBeside = (points) => [centroid(points)[0], AXIS_Y, 0];

// A flat polygon of 3 or 4 corners in loop order, wound so that it faces away from `inside`.
export function addFace(shape, corners, paint, inside = axisBeside(corners)) {
  const part = paint.glass ? shape.glass : shape;
  let normal = cross(sub(corners[1], corners[0]), sub(corners[corners.length - 1], corners[0]));
  let loop = corners;
  if (dot(normal, sub(centroid(corners), inside)) < 0) {
    loop = [...corners].reverse();
    normal = [-normal[0], -normal[1], -normal[2]];
  }
  normal = unit(normal);
  const base = part.positions.length / 3;
  for (const p of loop) {
    part.positions.push(p[0], p[1], p[2]);
    part.normals.push(normal[0], normal[1], normal[2]);
    part.colours.push(paint.colour[0], paint.colour[1], paint.colour[2]);
    part.surface.push(paint.roughness, paint.glow);
  }
  part.indices.push(base, base + 1, base + 2);
  if (loop.length === 4) part.indices.push(base, base + 2, base + 3);
}

/** The same polygon seen from within: it faces the body's axis (or `inside`), as a lining or a ceiling does. */
export function addInnerFace(shape, corners, paint, inside = axisBeside(corners)) {
  const middle = centroid(corners);
  addFace(shape, corners, paint, middle.map((value, k) => 2 * value - inside[k]));
}

const BOX_FACES = Object.freeze([
  [0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [2, 1]   // axis, end (0 low, 1 high)
]);
// An axis-aligned box from `low` to `high`; `open` lists the faces left out as 'x0', 'y1' and so on.
export function addBox(shape, low, high, paint, open = ['y0']) {
  const inside = mix(low, high, 0.5);
  for (const [axis, end] of BOX_FACES) {
    if (open.includes('xyz'[axis] + end)) continue;
    const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
    const corner = (a, b) => {
      const p = [0, 0, 0];
      p[axis] = end ? high[axis] : low[axis];
      p[u] = a ? high[u] : low[u];
      p[v] = b ? high[v] : low[v];
      return p;
    };
    addFace(shape, [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)], paint, inside);
  }
}

// A square bar from `from` to `to` (both in a plane of constant z), `thick` across: the pantograph's arms.
export function addBar(shape, from, to, thick, paint) {
  const dir = unit(sub(to, from));
  const side = [0, 0, 1];
  const up = cross(side, dir);
  const inside = mix(from, to, 0.5);
  const ring = (p) => [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => along(along(p, side, (a * thick) / 2), up, (b * thick) / 2));
  const [near, far] = [ring(from), ring(to)];
  for (let k = 0; k < 4; k++) addFace(shape, [near[k], near[(k + 1) % 4], far[(k + 1) % 4], far[k]], paint, inside);
}
