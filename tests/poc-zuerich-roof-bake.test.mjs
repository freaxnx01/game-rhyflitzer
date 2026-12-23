// #1661 part 3: the bake tools -- eaves polygon, skeleton faces, the roof mesh and the fallback ladder
// (tools/roof-mesh.mjs), all with the skeleton injected as a function; one test over the real npm package runs only
// with ROOF_SKELETON set to its entry point (installed outside the repo, nothing of it ships with the game).
import test from 'node:test';
import assert from 'node:assert/strict';
import { eavesPolygon, roofFaces, meshOf, checkMesh, bakedRoof, loadSkeleton, MAX_RING } from '../poc/webgpu-zuerich/tools/roof-mesh.mjs';
import { roofMeshPositions, roofMeshWallTop } from '../poc/webgpu-zuerich/js/zuerich-roof-mesh.js';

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

// ---------------------------------------------------------------- Task 2: heights, mesh, check, ladder

const decoded = (baked, eaves = 100) => roofMeshPositions({ id: 1, ring: RING, rm: baked.rm }, eaves);

/** The plan area of a decoded mesh (nine numbers per triangle, x y z), rounded. */
const planArea = (positions) => {
  let area = 0;
  for (let i = 0; i < positions.length; i += 9) {
    const [ax, az, bx, bz, cx, cz] = [positions[i], positions[i + 2], positions[i + 3], positions[i + 5], positions[i + 6], positions[i + 8]];
    area += ((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) / 2;
  }
  return Math.round(Math.abs(area));
};

test('bakedRoof_Gable_WallsRiseToTheRidge_EavesLevel', () => {
  const baked = bakedRoof(RING, ['gable', 5, 'gege'], rectSkeleton);
  assert.equal(baked.roof, 'gable');
  const top = roofMeshWallTop({ id: 1, ring: RING, rm: baked.rm }, 100);
  assert.deepEqual(top([10, 20], [18, 20]), [{ x: 10, z: 20, y: 100 }, { x: 14, z: 20, y: 105 }, { x: 18, z: 20, y: 100 }]);
  assert.equal(top([18, 20], [18, 32]), null);                          // the eaves wall stays level
  assert.equal(planArea(decoded(baked)), 96);
});

test('bakedRoof_Mansard_BreakAtRbThenShallowTop', () => {
  const baked = bakedRoof(RING, ['mansard', 4.5, 'eeee', 3.0], rectSkeleton);
  assert.deepEqual([...new Set(baked.rm.n.filter((_, i) => i % 3 === 2))].sort(), [30, 45]);
  assert.equal(baked.rm.n.length / 3, 6);                                // 4 break corners, 2 ridge ends
});

test('bakedRoof_Ladder_HipWhenTheRolesFail_FlatWhenTheSkeletonFails', () => {
  let calls = 0;
  const hip = bakedRoof(RING, ['gable', 4.8, 'gege'], (p) => (calls++ === 0 ? null : rectSkeleton(p)));
  assert.deepEqual([hip.roof, hip.fallback], ['hipped', 'hip']);
  assert.deepEqual(bakedRoof(RING, ['gambrel', 4.5, 'gege', 3], () => null), { roof: 'flat', fallback: 'flat' });
});

test('bakedRoof_FlatRecord_And_RingOver40Vertices_Flat', () => {
  assert.deepEqual(bakedRoof(RING, ['flat'], rectSkeleton), { roof: 'flat', fallback: null });
  const ring = Array.from({ length: MAX_RING + 1 }, (_, i) => {
    const angle = (2 * Math.PI * i) / (MAX_RING + 1);
    return [Math.round(Math.cos(angle) * 100) / 10, Math.round(Math.sin(angle) * 100) / 10];
  });
  assert.deepEqual(bakedRoof(ring, ['gable', 5, 'e'.repeat(MAX_RING + 1)], rectSkeleton), { roof: 'flat', fallback: null });
});

test('checkMesh_AreaOff_NodeOutside_HeightOverRr_NamesTheReason', () => {
  const good = meshOf(RING, roofFaces(RING, 'gege', rectSkeleton), 5, undefined);
  assert.equal(checkMesh(RING, 5, good), null);
  assert.equal(checkMesh(RING, 5, { ...good, t: good.t.slice(0, 3) }), 'area');
  const outside = structuredClone(good);
  outside.n[1] = -60;                                                   // the ridge node pushed 6 m south of the wall
  assert.equal(checkMesh(RING, 5, outside), 'node outside');
  const high = structuredClone(good);
  high.n[2] = 150;                                                      // 15 m of ridge on rr 5: 3x too tall, a realistic defect
  assert.equal(checkMesh(RING, 5, high), 'height');
});

test('bakedRoof_RealSkeleton_LShape_HasAValleyAndFullArea', { skip: !process.env.ROOF_SKELETON }, async () => {
  const skeleton = await loadSkeleton(process.env.ROOF_SKELETON);
  const L = [[0, 0], [8, 0], [8, 4], [12, 4], [12, 12], [0, 12]];
  const baked = bakedRoof(L, ['hipped', 4, 'eeeeee'], skeleton);
  assert.equal(baked.roof, 'hipped');
  assert.equal(checkMesh(L, 4, baked.rm), null);
  assert.equal(planArea(roofMeshPositions({ id: 1, ring: L, rm: baked.rm }, 100)), 128);   // 8·12 + 4·8: the L's full area
  const valley = baked.rm.n.findIndex((value, i) => i % 3 === 0 && value === 80 && baked.rm.n[i + 1] === 80) / 3;
  const valleyNode = L.length + valley;                                 // the valley's top, up from the reflex corner (8, 4)
  assert.ok(baked.rm.t.some((_, i) => i % 3 === 0 && baked.rm.t.slice(i, i + 3).includes(2) && baked.rm.t.slice(i, i + 3).includes(valleyNode)));
});
