// #1551 Task 16: plain surfaces ({ positions, indices, uvs? } in arrays) for the ground, road and bridge builders, and the one step
// that turns a surface into a BufferGeometry stamped with its tile's cell. The builders then run in node, where three.js is not
// installed (the tests inject fakes through `lib`); only the polygon triangulation is three's (ShapeUtils, earcut).
import { threeLib, addTileCell } from './zuerich-tile-fade.js';
import { spend } from './zuerich-step-work.js';

/** Runs a build generator (one that yields between bounded steps) to its end and returns its value. */
export function finish(steps) {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

export const emptySurface = () => ({ positions: [], indices: [], uvs: [] });

/** Appends `part` ({ positions, indices, uvs? }) to `out`; uvs are kept only while every part has them. */
export function appendSurface(out, part) {
  const base = out.positions.length / 3;
  // indexed: for-of made an iterator result per value in cold code (#1551)
  for (let k = 0; k < part.positions.length; k++) out.positions.push(part.positions[k]);
  for (let k = 0; k < part.indices.length; k++) out.indices.push(base + part.indices[k]);
  if (out.uvs && part.uvs) for (let k = 0; k < part.uvs.length; k++) out.uvs.push(part.uvs[k]);
  else out.uvs = null;
  return out;
}

/**
 * Two rows of vertices ([x, y, z] each, the same length) appended to `out` ({ positions, indices } in arrays) as a quad strip.
 * `flip` turns the winding, so a face looks the way its normal should: with rowA left of rowB along the direction of travel,
 * `true` faces up (or towards rowB where the rows stand over each other), `false` the other way.
 */
export function appendStrip(out, rowA, rowB, flip) {
  const base = out.positions.length / 3;
  for (const row of [rowA, rowB]) for (const p of row) out.positions.push(p[0], p[1], p[2]);
  const n = rowA.length;
  for (let i = 0; i < n - 1; i++) {
    const a0 = base + i, a1 = base + i + 1, b0 = base + n + i, b1 = base + n + i + 1;
    if (flip) out.indices.push(a0, b0, a1, a1, b0, b1);
    else out.indices.push(a0, a1, b0, a1, b1, b0);
  }
}

// The y of the normal of triangle (a, b, c) in xz, doubled: > 0 when it faces up.
function upness(positions, a, b, c) {
  const [ax, az] = [positions[a * 3], positions[a * 3 + 2]];
  return (positions[b * 3 + 2] - az) * (positions[c * 3] - ax) - (positions[b * 3] - ax) * (positions[c * 3 + 2] - az);
}

/**
 * A flat cap over `ring` ([[x, z], ...]) with every vertex at y = yAt(x, z), its triangles facing up (or down with `down`).
 * uvs are (x, -z), as three's ShapeGeometry gave the caps before. Triangulated by three's ShapeUtils (earcut).
 */
export function capSurface(ring, yAt, lib = threeLib, down = false) {
  const { Vector2, ShapeUtils } = lib.THREE;
  const contour = ring.map(([x, z]) => new Vector2(x, -z));
  const positions = ring.flatMap(([x, z]) => [x, yAt(x, z), z]);
  const indices = [];
  for (const [a, b, c] of ShapeUtils.triangulateShape(contour, [])) {
    const up = upness(positions, a, b, c) > 0;
    indices.push(...(up !== down ? [a, b, c] : [a, c, b]));
  }
  return { positions, indices, uvs: ring.flatMap(([x, z]) => [x, -z]) };
}

// #1551 Task 20b: triangles, vertices or values handled between two checks of the step budget (zuerich-step-work.js)
const CHUNK = 1024;

/**
 * `source` (a plain or typed array) copied into a new `Type` array in steps: a big road or terrain surface is not copied in one
 * go. Each value counts as a third of a vertex.
 */
export function* copySteps(source, Type) {
  const out = new Type(source.length);
  for (let start = 0; start < source.length; start += 3 * CHUNK) {
    const end = Math.min(source.length, start + 3 * CHUNK);
    for (let i = start; i < end; i++) out[i] = source[i];
    if (spend('vertex', (end - start) / 3)) yield;
  }
  return out;
}

/**
 * The vertex normals of an indexed surface, as three's computeVertexNormals makes them (each triangle's (c - b) x (a - b) added
 * to its three vertices in float32, then every normal normalised), but in steps: three does a whole tile's terrain in one call,
 * up to 30 ms in the browser. `positions` a Float32Array, `indices` the triangles; returns the normals (Float32Array).
 */
export function* vertexNormalSteps(positions, indices) {
  const normals = new Float32Array(positions.length);
  for (let start = 0; start < indices.length; start += 3 * CHUNK) {
    const end = Math.min(indices.length, start + 3 * CHUNK);
    for (let t = start; t < end; t += 3) addTriangleNormal(positions, normals, indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3);
    if (spend('normal', (end - start) / 3)) yield;
  }
  const count = positions.length / 3;
  for (let start = 0; start < count; start += CHUNK) {
    const end = Math.min(count, start + CHUNK);
    for (let v = start; v < end; v++) normalise(normals, v * 3);
    if (spend('normal', end - start)) yield;
  }
  return normals;
}

/**
 * The bounding sphere three's computeBoundingSphere gives `positions` (Float32Array): the centre of their box, the radius to the
 * farthest of them. In steps (two passes over the vertices); returns { center: [x, y, z], radius }.
 */
export function* boundingSphereSteps(positions) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const count = positions.length / 3;
  for (let start = 0; start < count; start += CHUNK) {
    const end = Math.min(count, start + CHUNK);
    for (let v = start; v < end; v++) {
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], positions[v * 3 + k]);
        max[k] = Math.max(max[k], positions[v * 3 + k]);
      }
    }
    if (spend('vertex', end - start)) yield;
  }
  const center = [0, 1, 2].map((k) => (min[k] + max[k]) * 0.5);
  let farthest = 0;
  for (let start = 0; start < count; start += CHUNK) {
    const end = Math.min(count, start + CHUNK);
    for (let v = start; v < end; v++) {
      const dx = positions[v * 3] - center[0], dy = positions[v * 3 + 1] - center[1], dz = positions[v * 3 + 2] - center[2];
      farthest = Math.max(farthest, dx * dx + dy * dy + dz * dz);
    }
    if (spend('vertex', end - start)) yield;
  }
  return { center, radius: Math.sqrt(farthest) };
}

// three: cb = c - b, ab = a - b, cb x ab added to each corner (all three read before any is written, as three does)
function addTriangleNormal(p, n, a, b, c) {
  const cbx = p[c] - p[b], cby = p[c + 1] - p[b + 1], cbz = p[c + 2] - p[b + 2];
  const abx = p[a] - p[b], aby = p[a + 1] - p[b + 1], abz = p[a + 2] - p[b + 2];
  const x = cby * abz - cbz * aby, y = cbz * abx - cbx * abz, z = cbx * aby - cby * abx;
  const ax = n[a] + x, ay = n[a + 1] + y, az = n[a + 2] + z;
  const bx = n[b] + x, by = n[b + 1] + y, bz = n[b + 2] + z;
  const cx = n[c] + x, cy = n[c + 1] + y, cz = n[c + 2] + z;
  n[a] = ax; n[a + 1] = ay; n[a + 2] = az;
  n[b] = bx; n[b + 1] = by; n[b + 2] = bz;
  n[c] = cx; n[c + 1] = cy; n[c + 2] = cz;
}

// three's Vector3.normalize: divided by the length, or by 1 for a zero normal
function normalise(n, i) {
  const x = n[i], y = n[i + 1], z = n[i + 2];
  const scale = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
  n[i] = x * scale;
  n[i + 1] = y * scale;
  n[i + 2] = z * scale;
}

/**
 * A BufferGeometry of `surface`, normals computed; `attributes` adds more per-vertex arrays ({ name: [array, itemSize] }).
 * `cell` (a tile's cell, or null for a mesh outside the tiles) is stamped as the tileCell attribute. Null for an empty surface.
 * A generator (#1551 Task 20b): the copies and the normals run in steps bounded by zuerich-step-work.js.
 */
export function* surfaceGeometrySteps(surface, cell, lib = threeLib, attributes = {}) {
  if (surface.indices.length === 0) return null;
  const { BufferGeometry, BufferAttribute } = lib.THREE;
  const positions = yield* copySteps(surface.positions, Float32Array);
  const indices = yield* copySteps(surface.indices, Uint32Array);
  const uvs = surface.uvs && surface.uvs.length > 0 ? yield* copySteps(surface.uvs, Float32Array) : null;
  const normals = yield* vertexNormalSteps(positions, indices);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  if (uvs) geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
  for (const [name, [array, itemSize]] of Object.entries(attributes)) geometry.setAttribute(name, new BufferAttribute(array, itemSize));
  geometry.setAttribute('normal', new BufferAttribute(normals, 3));   // where computeVertexNormals put it
  geometry.setIndex(new BufferAttribute(indices, 1));
  if (cell !== null) addTileCell(geometry, cell, lib);
  return geometry;
}

export const surfaceGeometry = (surface, cell, lib = threeLib, attributes = {}) => finish(surfaceGeometrySteps(surface, cell, lib, attributes));
