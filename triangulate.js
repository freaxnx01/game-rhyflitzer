// #2212: the earcut triangulator, vendored (vendor/earcut/earcut.js) so the pipeline (Node) and the browser run the
// same code -- mirrors THREE.ShapeUtils.triangulateShape (src/extras/ShapeUtils.js), without a three.js dependency.
import earcut from './vendor/earcut/earcut.js';

function flatten(vertices, ring) {
  const len = ring.length > 2 && ring[ring.length - 1][0] === ring[0][0] && ring[ring.length - 1][1] === ring[0][1] ? ring.length - 1 : ring.length;
  for (let i = 0; i < len; i++) vertices.push(ring[i][0], ring[i][1]);
}

/** Triangulates a 2D ring with optional holes ([x, z] arrays), returning index triples into the ring+holes order. */
export function triangulateRing(ring, holes = []) {
  const vertices = [], holeIndices = [];
  flatten(vertices, ring);
  for (const hole of holes) { holeIndices.push(vertices.length / 2); flatten(vertices, hole); }
  const triangles = earcut(vertices, holeIndices);
  const faces = [];
  for (let i = 0; i < triangles.length; i += 3) faces.push([triangles[i], triangles[i + 1], triangles[i + 2]]);
  return faces;
}
