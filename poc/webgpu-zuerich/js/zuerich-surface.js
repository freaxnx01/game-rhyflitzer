// #1551 Task 16: plain surfaces ({ positions, indices, uvs? } in arrays) for the ground, road and bridge builders, and the one step
// that turns a surface into a BufferGeometry stamped with its tile's cell. The builders then run in node, where three.js is not
// installed (the tests inject fakes through `lib`); only the polygon triangulation is three's (ShapeUtils, earcut).
import { threeLib, addTileCell } from './zuerich-tile-fade.js';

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
  for (const value of part.positions) out.positions.push(value);
  for (const index of part.indices) out.indices.push(base + index);
  if (out.uvs && part.uvs) for (const value of part.uvs) out.uvs.push(value);
  else out.uvs = null;
  return out;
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

/**
 * A BufferGeometry of `surface`, normals computed; `attributes` adds more per-vertex arrays ({ name: [array, itemSize] }).
 * `cell` (a tile's cell, or null for a mesh outside the tiles) is stamped as the tileCell attribute. Null for an empty surface.
 */
export function surfaceGeometry(surface, cell, lib = threeLib, attributes = {}) {
  if (surface.indices.length === 0) return null;
  const { BufferGeometry, BufferAttribute } = lib.THREE;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(Float32Array.from(surface.positions), 3));
  if (surface.uvs && surface.uvs.length > 0) geometry.setAttribute('uv', new BufferAttribute(Float32Array.from(surface.uvs), 2));
  for (const [name, [array, itemSize]] of Object.entries(attributes)) geometry.setAttribute(name, new BufferAttribute(array, itemSize));
  geometry.setIndex(new BufferAttribute(Uint32Array.from(surface.indices), 1));
  geometry.computeVertexNormals();
  if (cell !== null) addTileCell(geometry, cell, lib);
  return geometry;
}
