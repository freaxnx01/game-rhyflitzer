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

// ---------------------------------------------------------------- heights and the mesh

/** The distance of a point from a ring's nearest edge (footprint edges as segments). */
function distanceToRing(x, z, ring) {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz));
  }
  return best;
}

function insideRing(x, z, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Ear clipping of one polygon of [x, z, ...] points (any height component rides along): index triples, CCW output. */
function triangulate(points) {
  const order = [...points.keys()];
  if (shoelace(points) < 0) order.reverse();                             // clip counter-clockwise
  const out = [];
  let guard = points.length * points.length;
  while (order.length > 3 && guard-- > 0) {
    let clipped = false;
    for (let i = 0; i < order.length; i++) {
      const a = points[order[(i + order.length - 1) % order.length]];
      const b = points[order[i]];
      const c = points[order[(i + 1) % order.length]];
      const convex = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0;
      if (!convex) continue;
      const free = order.every((k) => {
        const p = points[k];
        if (p === a || p === b || p === c) return true;
        const sides = [[a, b], [b, c], [c, a]].map(([p1, p2]) => (p2[0] - p1[0]) * (p[1] - p1[1]) - (p2[1] - p1[1]) * (p[0] - p1[0]));
        return !(sides.every((s) => s > 0) || sides.every((s) => s < 0));
      });
      if (!free) continue;
      out.push(order[(i + order.length - 1) % order.length], order[i], order[(i + 1) % order.length]);
      order.splice(i, 1);
      clipped = true;
      break;
    }
    if (!clipped) break;
  }
  if (order.length === 3) out.push(...order);
  return out;
}

/**
 * The roof mesh over cut faces: heights from the skeleton time `t` (single profile `h = rr · t / tmax`, a mansard's break
 * at `rb` in two stages), every face cut at the break, ear-clipped, rounded to decimetres around ring[0]. A point on a
 * ring vertex at height 0 is that ring index, every other point a node welded by its rounded triple; triangles that
 * collapse are dropped. `w`: per edge the roof rises over, the mesh points on it from its start (a gable wall's top).
 */
export function meshOf(ring, faces, rr, rb) {
  const [x0, z0] = ring[0];
  const tmax = Math.max(...faces.flat().map(([, , t]) => t));
  const parts = [];
  const emit = (points, height) => {
    if (points.length >= 3 && faceArea(points) >= MIN_FACE_AREA) parts.push(points.map(([x, z, t]) => [x, z, height(t)]));
  };
  if (rr <= 0 || tmax <= 0) return null;
  if (rb > 0) {
    const tb = Math.min(rb / Math.tan((MANSARD_TILT * Math.PI) / 180), BREAK_MAX * tmax);
    for (const face of faces) {
      emit(cutByValue(face, ([, , t]) => t - tb, -1), (t) => (rb * t) / tb);
      emit(cutByValue(face, ([, , t]) => t - tb, 1), (t) => rb + ((rr - rb) * (t - tb)) / (tmax - tb));
    }
  } else {
    for (const face of faces) emit(face, (t) => (rr * t) / tmax);
  }
  const ringAt = new Map();
  for (let i = 0; i < ring.length; i++) ringAt.set(`${Math.round((ring[i][0] - x0) * 10)},${Math.round((ring[i][1] - z0) * 10)}`, i);
  const nodes = [];                                                     // { key, x, z, h } in decimetres, in first-use order
  const nodeAt = new Map();
  const pointIndex = ([x, z, h]) => {
    const dx = Math.round((x - x0) * 10);
    const dz = Math.round((z - z0) * 10);
    const dh = Math.round(h * 10);
    if (dh === 0 && ringAt.has(`${dx},${dz}`)) return ringAt.get(`${dx},${dz}`);
    const key = `${dx},${dz},${dh}`;
    if (!nodeAt.has(key)) {
      nodeAt.set(key, ring.length + nodes.length);
      nodes.push({ key, x: x0 + dx / 10, z: z0 + dz / 10, h: dh / 10 });
    }
    return nodeAt.get(key);
  };
  const positionOf = (index) => (index < ring.length ? [...ring[index], 0] : [nodes[index - ring.length].x, nodes[index - ring.length].z, nodes[index - ring.length].h]);
  const triangles = [];
  for (const part of parts) {
    const local = triangulate(part);
    for (let i = 0; i < local.length; i += 3) {
      const indices = local.slice(i, i + 3).map((k) => pointIndex(part[k]));
      if (indices[0] === indices[1] || indices[1] === indices[2] || indices[0] === indices[2]) continue;   // welded into a line
      const [a, b, c] = indices.map(positionOf);
      if (Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) < 1e-9) continue;         // flat after rounding
      triangles.push(...indices);
    }
  }
  const w = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len2 = dx * dx + dz * dz || 1;
    const onEdge = (x, z, index, raised) => {
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / len2));
      const px = a[0] + t * dx;
      const pz = a[1] + t * dz;
      return Math.hypot(x - px, z - pz) <= 0.05 ? { index, t, raised } : null;
    };
    const points = [];
    for (let k = 0; k < ring.length; k++) {
      const hit = onEdge(ring[k][0], ring[k][1], k, false);
      if (hit) points.push(hit);
    }
    for (const [index, node] of nodes.entries()) {
      const hit = onEdge(node.x, node.z, ring.length + index, node.h > 0);
      if (hit) points.push(hit);
    }
    points.sort((p, q) => p.t - q.t);
    const merged = [];
    for (const point of points) {
      const last = merged[merged.length - 1];
      if (last && Math.abs(point.t - last.t) < 1e-6) {                 // a corner: the raised node if there is one
        if (point.raised && !last.raised) merged[merged.length - 1] = point;
      } else merged.push(point);
    }
    if (merged.some((point) => point.raised)) w.push([i, ...merged.map((point) => point.index)]);
  }
  const used = new Set([...triangles, ...w.flat()]);
  const remap = new Map();
  const n = [];
  let next = ring.length;
  for (const [key, index] of nodeAt) {
    if (!used.has(index)) continue;
    remap.set(index, next++);
    n.push(...key.split(',').map(Number));
  }
  const t = triangles.map((index) => (index < ring.length ? index : remap.get(index)));
  const walls = w.map(([edge, ...indices]) => [edge, ...indices.map((index) => (index < ring.length ? index : remap.get(index)))]);
  return { n, t, ...(walls.length ? { w: walls } : {}) };
}

/**
 * Why a mesh cannot ship: a node outside the footprint (0.15 m slack), a height outside `0 .. rr · 10 + 1`, or a plan
 * area more than AREA_TOLERANCE off the ring's. Null when the mesh is good.
 */
export function checkMesh(ring, rr, rm) {
  if (!rm || !Array.isArray(rm.n) || !Array.isArray(rm.t) || rm.t.length === 0) return 'no mesh';
  const [x0, z0] = ring[0];
  const nodes = [];
  for (let i = 0; i < rm.n.length; i += 3) nodes.push([x0 + rm.n[i] / 10, z0 + rm.n[i + 1] / 10, rm.n[i + 2] / 10]);
  for (const [x, z, h] of nodes) {
    if (!insideRing(x, z, ring) && distanceToRing(x, z, ring) > 0.15) return 'node outside';
    if (!(h >= 0 && h <= rr * 10 + 1)) return 'height';
  }
  const at = (index) => (index < ring.length ? [ring[index][0], ring[index][1]] : [nodes[index - ring.length][0], nodes[index - ring.length][1]]);
  let area = 0;
  for (let i = 0; i < rm.t.length; i += 3) {
    const [ax, az] = at(rm.t[i]);
    const [bx, bz] = at(rm.t[i + 1]);
    const [cx, cz] = at(rm.t[i + 2]);
    area += ((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) / 2;
  }
  if (Math.abs(Math.abs(area) - Math.abs(shoelace(ring)) / 2) > AREA_TOLERANCE * (Math.abs(shoelace(ring)) / 2)) return 'area';
  return null;
}

/** What the bake writes for one record: the record's shape, or a hip when the roles fail, or flat (`fallback` names it). */
export function bakedRoof(ring, record, skeleton) {
  if (!Array.isArray(record) || record[0] === 'flat') return { roof: 'flat', fallback: null };
  const [name, rr, roles, rb] = record;
  if (!Array.isArray(ring) || ring.length > MAX_RING) return { roof: 'flat', fallback: null };
  const bake = (roofName, edgeRoles) => {
    const faces = roofFaces(ring, edgeRoles, skeleton);
    if (!faces) return null;
    const rm = meshOf(ring, faces, rr, rb);
    if (!rm || checkMesh(ring, rr, rm)) return null;
    return { roof: roofName, rr, rm, fallback: null };
  };
  const direct = bake(name, roles);
  if (direct) return direct;
  const hip = bake(name === 'gable' ? 'hipped' : name === 'gambrel' ? 'mansard' : name, 'e'.repeat(ring.length));
  return hip ? { ...hip, fallback: 'hip' } : { roof: 'flat', fallback: 'flat' };
}

/** Loads the npm `straight-skeleton` package (CGAL as Wasm) from `path`, outside the repo: `(polygon) -> skeleton | null`. */
export async function loadSkeleton(path) {
  globalThis.self = globalThis.window = globalThis;
  const wasm = await import(path);
  const { SkeletonBuilder } = wasm.default ?? wasm;
  await SkeletonBuilder.init();
  return (polygon) => SkeletonBuilder.buildFromPolygon([polygon]);
}
