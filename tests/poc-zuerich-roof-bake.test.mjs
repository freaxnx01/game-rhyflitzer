// #1661 part 3: the bake tools -- eaves polygon, skeleton faces, the roof mesh and the fallback ladder
// (tools/roof-mesh.mjs), all with the skeleton injected as a function; one test over the real npm package runs only
// with ROOF_SKELETON set to its entry point (installed outside the repo, nothing of it ships with the game).
import test from 'node:test';
import assert from 'node:assert/strict';
import { eavesPolygon, roofFaces } from '../poc/webgpu-zuerich/tools/roof-mesh.mjs';

const RING = [[10, 20], [18, 20], [18, 32], [10, 32]];          // 8 x 12 m

/** The exact skeleton of an axis-aligned rectangle: two nodes on the long axis at t = short / 2, four faces (one per edge). */
const rectSkeleton = (polygon) => {
  const ring = polygon.length > 3 && polygon[polygon.length - 1][0] === polygon[0][0] && polygon[polygon.length - 1][1] === polygon[0][1]
    ? polygon.slice(0, -1)
    : polygon;
  if (ring.length !== 4) return null;
  const xs = ring.map((p) => p[0]);
  const zs = ring.map((p) => p[1]);
  const [minx, maxx] = [Math.min(...xs), Math.max(...xs)];
  const [minz, maxz] = [Math.min(...zs), Math.max(...zs)];
  const [width, height] = [maxx - minx, maxz - minz];
  const t = Math.min(width, height) / 2;
  const [midx, midz] = [(minx + maxx) / 2, (minz + maxz) / 2];
  const vertices = ring.map(([x, z]) => [x, z, 0]);
  const square = width === height;
  const nodes = square
    ? [[midx, midz, t]]
    : height > width ? [[midx, minz + t, t], [midx, maxz - t, t]] : [[minx + t, midz, t], [maxx - t, midz, t]];
  const near = (corner) => {
    if (square) return nodes[0];
    const along = height > width ? corner[1] : corner[0];
    const mid = height > width ? midz : midx;
    return along < mid ? nodes[0] : nodes[1];
  };
  const polygons = ring.map((corner, i) => {
    const next = ring[(i + 1) % 4];
    const horizontal = corner[1] === next[1];
    const endEdge = horizontal === (height >= width);            // in a tall rectangle the horizontal edges are the ends
    return endEdge
      ? [i, (i + 1) % 4, vertices.length + nodes.indexOf(near(corner))]
      : [i, (i + 1) % 4, vertices.length + nodes.indexOf(near(next)), vertices.length + nodes.indexOf(near(corner))];
  });
  return { vertices: [...vertices, ...nodes], polygons };
};

test('eavesPolygon_GableEdgesPushedOut_EavesEdgesStay', () => {
  assert.deepEqual(eavesPolygon(RING, 'gege'), [[10, -10], [18, -10], [18, 62], [10, 62]]);
  assert.deepEqual(eavesPolygon(RING, 'eeee'), RING);
});

test('eavesPolygon_CollinearNeighboursWithDifferentRoles_Null', () => {
  assert.equal(eavesPolygon([[0, 0], [5, 0], [10, 0], [10, 8], [0, 8]], 'egeee'), null);
});

test('roofFaces_Gable_RidgeRunsFromWallToWall', () => {
  const faces = roofFaces(RING, 'gege', rectSkeleton);
  assert.equal(faces.length, 2);                                 // the end faces lie outside
  assert.ok(faces.flat().every(([x, z, t]) => z >= 20 && z <= 32 && Math.abs(t - Math.min(x - 10, 18 - x)) < 1e-9));
});

test('roofFaces_SkeletonNull_Null', () => {
  assert.equal(roofFaces(RING, 'eeee', () => null), null);
});
