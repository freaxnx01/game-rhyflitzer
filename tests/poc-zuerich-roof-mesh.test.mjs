/* #1661 part 2: the baked roof mesh a Zürich building carries in its tile (`rm`, js/zuerich-roof-mesh.js) -- the pure
   decoder's output: positions above the eaves and the tops of the walls that rise to the roof. #2659: the roof surface
   over a point (roofHeightAt) decides the wall tops, so no listed top or missing `w` entry undercuts the roof. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasRoofMesh, roofHeightAt, roofMeshPositions, roofMeshWallTop } from '../poc/webgpu-zuerich/js/zuerich-roof-mesh.js';

const RING = [[10, 20], [18, 20], [18, 32], [10, 32]];                      // 8 x 12 m
const HIP = { n: [40, 40, 30, 40, 80, 30], t: [0, 1, 4, 1, 2, 5, 1, 5, 4, 2, 3, 5, 3, 0, 4, 3, 4, 5] };   // ridge (14,24)-(14,28), 3 m
const GABLE = { n: [40, 0, 30, 40, 120, 30], t: [1, 2, 5, 1, 5, 4, 3, 0, 4, 3, 4, 5], w: [[0, 0, 4, 1], [2, 2, 5, 3]] };
const house = (rm) => ({ id: 7, ring: RING, rm });

test('roofMeshPositions_Hip_NodesInMetresAboveTheEaves', () => {
  const p = roofMeshPositions(house(HIP), 100);
  assert.equal(p.length, 54);
  assert.deepEqual([...p.slice(0, 9)].sort((a, b) => a - b), [10, 14, 18, 20, 20, 24, 100, 100, 103]);
});

test('roofMeshPositions_AnyWinding_EveryTriangleFacesUp', () => {
  for (const t of [HIP.t, [...HIP.t].reverse()]) {
    const p = roofMeshPositions(house({ ...HIP, t }), 100);
    for (let i = 0; i < p.length; i += 9) assert.ok((p[i + 5] - p[i + 2]) * (p[i + 6] - p[i]) - (p[i + 3] - p[i]) * (p[i + 8] - p[i + 2]) > 0);
  }
});

test('roofHeightAt_RidgePoint_IsTheRidgeHeight', () => {
  assert.ok(Math.abs(roofHeightAt(house(HIP), 14, 24, 0) - 3) < 1e-6);
});
test('roofHeightAt_EavesCorner_IsZero', () => {
  assert.equal(roofHeightAt(house(HIP), 10, 20, 0), 0);
});
test('roofHeightAt_PointOnASlopeBetweenNodes_Interpolates', () => {
  assert.ok(Math.abs(roofHeightAt(house(HIP), 12, 24, 0) - 1.5) < 0.05);
});
test('roofHeightAt_JustOutsideTheMesh_TakesTheNearestTriangle_FarOutsideIsNull', () => {
  assert.ok(roofHeightAt(house(HIP), 14, 24, 0) !== null);
  assert.equal(roofHeightAt(house(HIP), 50, 50, 0), null);
});

test('roofMeshWallTop_GableEdge_RisesToTheNode_BothDirections_LevelEdgeNull', () => {
  const top = roofMeshWallTop(house(GABLE), 100);
  assert.deepEqual(top([10, 20], [18, 20]), [{ x: 10, z: 20, y: 100 }, { x: 14, z: 20, y: 103 }, { x: 18, z: 20, y: 100 }]);
  assert.deepEqual(top([10, 32], [18, 32]).map((q) => q.x), [10, 14, 18]);   // stored edge 2 runs the other way
  assert.equal(top([18, 20], [18, 32]), null);
});

// Edge without a `w` entry under a raised roof boundary: today it is level at the eaves (the 284661601 pattern).
const RAISED = { n: [0, 0, 39, 80, 0, 39, 80, 120, 39, 0, 120, 39], t: [4, 5, 6, 4, 6, 7] };   // flat roof 3.9 m over the whole ring
test('roofMeshWallTop_EdgeWithoutWUnderRaisedRoof_RisesToTheRoof', () => {
  const top = roofMeshWallTop(house(RAISED), 100);
  const edge = top([18, 20], [18, 32]);
  assert.deepEqual(edge.map((q) => q.y), [103.9, 103.9]);
});
test('roofMeshWallTop_ListedRingVertexAtZeroUnderRaisedRoof_IsLifted', () => {
  const top = roofMeshWallTop(house({ ...RAISED, w: [[0, 0, 4, 5, 1]] }), 100);
  assert.deepEqual(top([10, 20], [18, 20]).map((q) => q.y), [103.9, 103.9, 103.9, 103.9]);
});
test('roofMeshWallTop_HipEaves_StaysAtTheEaves', () => {
  assert.equal(roofMeshWallTop(house(HIP), 100)([10, 20], [18, 20]), null);   // the hip's eaves edges stay level (null)
});
test('roofMeshWallTop_GableExisting_Unchanged', () => {
  const top = roofMeshWallTop(house(GABLE), 100);
  assert.deepEqual(top([10, 20], [18, 20]), [{ x: 10, z: 20, y: 100 }, { x: 14, z: 20, y: 103 }, { x: 18, z: 20, y: 100 }]);
  assert.equal(top([18, 20], [18, 32]), null);
});

test('roofMesh_IndexOutOfRange_ThrowsWithBuildingId', () => {
  assert.throws(() => roofMeshPositions(house({ ...HIP, t: [0, 1, 9] }), 100), /7/);
});

test('hasRoofMesh_NeedsNodesAndTriangles', () => {
  assert.equal(hasRoofMesh({}), false);
  assert.equal(hasRoofMesh({ rm: { n: [], t: [] } }), false);
  assert.equal(hasRoofMesh(house(HIP)), true);
});

test('roofMeshPositions_Budget_ThousandRoofsUnder100ms', () => {
  const start = process.hrtime.bigint();
  for (let k = 0; k < 1000; k++) roofMeshPositions(house(HIP), 100);
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  assert.ok(ms < 100, `${ms.toFixed(1)} ms for a thousand decodes`);
});
