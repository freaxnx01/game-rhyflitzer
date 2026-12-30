// #1661 part 2: the baked roof mesh a building carries in its tile as `rm` -- nodes in decimetres from ring[0], triangles
// over the ring vertices and those nodes, and the tops of the walls that rise to it (the gables). Part 3 bakes the key; a
// building without it is drawn as before. Pure: no three.js, no DOM (zuerich-buildings.js builds the geometry from here).
const DECIMETRE = 0.1;
const SEARCH = 0.5;   // m: how far a point may lie off the mesh for the roof-surface search (rounded nodes, collapsed slivers)
const LEVEL = 0.05;   // m: a wall whose end points rise no more than this above the eaves counts as level

/** Whether `building` carries a baked roof mesh: `rm.n` and `rm.t` are arrays and `rm.t` is not empty. */
export const hasRoofMesh = (building) => Array.isArray(building?.rm?.n) && Array.isArray(building?.rm?.t) && building.rm.t.length > 0;

/** One mesh index: a ring vertex at the eaves (index < ring.length), else a node in decimetres from ring[0] above them. */
function pointAt(building, eaves, index) {
  const { ring } = building;
  if (!Number.isInteger(index) || index < 0 || index >= ring.length + building.rm.n.length / 3) {
    throw new RangeError(`roof mesh index ${index} out of range (building ${building.id})`);
  }
  if (index < ring.length) return [ring[index][0], eaves, ring[index][1]];
  const at = (index - ring.length) * 3;
  return [ring[0][0] + building.rm.n[at] * DECIMETRE, eaves + building.rm.n[at + 2] * DECIMETRE, ring[0][1] + building.rm.n[at + 1] * DECIMETRE];
}

/** The mesh's triangle vertices as one flat array (x, y, z per vertex, nine numbers per triangle), each wound so its
 * normal points up. Doubles, not the Float32 the GPU gets: a surface height must stay exact at a node. */
function meshVertices(building, eaves) {
  const triangles = building.rm.t;
  const vertices = [];
  for (let k = 0; k < triangles.length; k += 3) {
    const a = pointAt(building, eaves, triangles[k]);
    const b = pointAt(building, eaves, triangles[k + 1]);
    const c = pointAt(building, eaves, triangles[k + 2]);
    // the winding says nothing about the facing (the bake may store either): a triangle faces up when this is positive
    const up = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) > 0;
    vertices.push(...(up ? [...a, ...b, ...c] : [...a, ...c, ...b]));
  }
  return vertices;
}

/** The mesh's triangles as positions (x y z per vertex, nine numbers per triangle), each wound so its normal points up. */
export function roofMeshPositions(building, eaves) {
  return Float32Array.from(meshVertices(building, eaves));
}

/** The [distance, height] of (x, z) from one mesh segment: its nearest point, the height linear between its ends. */
function segmentAt(x, z, ax, ay, az, bx, by, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const lengthSq = dx * dx + dz * dz;
  const t = lengthSq === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / lengthSq));
  return [Math.hypot(x - (ax + t * dx), z - (az + t * dz)), (1 - t) * ay + t * by];
}

/** The [distance, height] of (x, z) from one triangle of the flat mesh vertices: distance 0 and the surface height
 * (barycentric) inside, else the nearest of its three edges with the height linear along it. */
function triangleAt(vertices, at, x, z) {
  const ax = vertices[at], ay = vertices[at + 1], az = vertices[at + 2];
  const bx = vertices[at + 3], by = vertices[at + 4], bz = vertices[at + 5];
  const cx = vertices[at + 6], cy = vertices[at + 7], cz = vertices[at + 8];
  const det = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
  if (det !== 0) {
    const u = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / det;
    const v = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / det;
    if (u >= 0 && v >= 0 && u + v <= 1) return [0, (1 - u - v) * ay + u * by + v * cy];
  }
  let best = null;
  for (const [s, e] of [[0, 3], [3, 6], [6, 0]]) {
    const found = segmentAt(x, z, vertices[at + s], vertices[at + s + 1], vertices[at + s + 2], vertices[at + e], vertices[at + e + 1], vertices[at + e + 2]);
    if (best === null || found[0] < best[0] - 1e-9 || (found[0] <= best[0] + 1e-9 && found[1] > best[1])) best = found;
  }
  return best;
}

// Whether the triangle lies wholly more than SEARCH to one side of `value` along `axis` (0 x, 2 z): nothing of it is near enough then.
function farFrom(vertices, at, axis, value) {
  const [a, b, c] = [vertices[at + axis], vertices[at + axis + 3], vertices[at + axis + 6]];
  const reach = SEARCH + 1e-6;
  return (a > value + reach && b > value + reach && c > value + reach) || (a < value - reach && b < value - reach && c < value - reach);
}

/** The surface height over (x, z) from decoded mesh vertices: the triangle that contains the point, or the nearest one
 * within SEARCH (ties within 1e-3 by the highest); null when the mesh stands farther away than that. */
function surfaceHeightAt(vertices, x, z) {
  let nearest = Infinity;
  let height = null;
  for (let at = 0; at < vertices.length; at += 9) {
    if (farFrom(vertices, at, 0, x) || farFrom(vertices, at, 2, z)) continue;
    const found = triangleAt(vertices, at, x, z);
    if (found[0] > SEARCH) continue;
    if (height === null || found[0] < nearest - 1e-3) { nearest = found[0]; height = found[1]; }
    else if (found[0] <= nearest + 1e-3) height = Math.max(height, found[1]);
  }
  return height;
}

/** The height of the roof surface over (x, z) when the mesh sits at `eaves`: the triangle that contains the point, or the
 * nearest one within SEARCH (ties by the highest); null when no triangle is near enough. #2659 */
export function roofHeightAt(building, x, z, eaves) {
  return surfaceHeightAt(meshVertices(building, eaves), x, z);
}

/**
 * The tops of the walls of a meshed roof: `(from, to) => [{ x, z, y }, ...] | null` -- the top of the wall between two
 * neighbouring ring points, in the direction asked (`rm.w` stores it along the stored ring), or null for a level wall.
 * The page's own ring may be the stored one reversed, so an edge is looked up by its end points in both directions.
 * #2659: no top undercuts the roof over it -- a bake node rounded to a decimetre can sit off its ring vertex, so the bake
 * may list a top at the eaves or leave an edge without a `w` entry while the roof stands metres above. Every listed point
 * rises to the surface under it, and an edge without a list gets a two-point top at the surface over its end points
 * (null when both are level). The mesh is decoded once per call, not per edge.
 */
export function roofMeshWallTop(building, eaves) {
  const { ring } = building;
  const topAt = (index) => {
    const [x, y, z] = pointAt(building, eaves, index);
    return { x, z, y };
  };
  const tops = new Map();
  for (const wall of building.rm.w ?? []) {
    const [edge, ...indices] = wall;
    const a = ring[edge];
    const b = ring[(edge + 1) % ring.length];
    tops.set(`${a[0]},${a[1]}|${b[0]},${b[1]}`, indices.map(topAt));
  }
  let vertices = null;
  const surface = (x, z) => {
    vertices ??= meshVertices(building, eaves);
    return surfaceHeightAt(vertices, x, z);
  };
  const lifted = (point) => {
    const h = surface(point.x, point.z);
    const y = h === null ? point.y : Math.max(point.y, h);
    return y === point.y ? point : { x: point.x, z: point.z, y };
  };
  return (from, to) => {
    const forward = tops.get(`${from[0]},${from[1]}|${to[0]},${to[1]}`);
    if (forward) return forward.map(lifted);
    const backward = tops.get(`${to[0]},${to[1]}|${from[0]},${from[1]}`);
    if (backward) return [...backward].reverse().map(lifted);
    const h0 = surface(from[0], from[1]);
    const h1 = surface(to[0], to[1]);
    const rise = (h) => (h === null ? 0 : h - eaves);
    if (rise(h0) <= LEVEL && rise(h1) <= LEVEL) return null;
    return [{ x: from[0], z: from[1], y: h0 ?? eaves }, { x: to[0], z: to[1], y: h1 ?? eaves }];
  };
}
