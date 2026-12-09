// PoC Zürich: the landmark models' plan (poc/webgpu-zuerich/js/zuerich-landmark-plan.js) and the checked-in data it works on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LANDMARK_LOOK, FACE, splitReplaced, classifyFaces, boundsOf } from '../poc/webgpu-zuerich/js/zuerich-landmark-plan.js';

const POC = new URL('../poc/webgpu-zuerich/', import.meta.url);
const readJson = (path) => JSON.parse(readFileSync(new URL(path, POC), 'utf8'));
const index = readJson('assets/landmarks/index.json');
const replaces = readJson('assets/landmarks/replaces.json');
const world = readJson('data/world.json');
const meta = readJson('data/meta.json');

test('splitReplaced_BuildingsOfTwoLandmarks_GroupsThemAndKeepsTheRest', () => {
  const buildings = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
  const { kept, replaced } = splitReplaced(buildings, { a: [2, 4], b: [3], c: [99] });
  assert.deepEqual(kept, [{ id: 1 }]);
  assert.deepEqual(replaced.get('a'), [{ id: 2 }, { id: 4 }]);
  assert.deepEqual(replaced.get('b'), [{ id: 3 }]);
  assert.deepEqual(replaced.get('c'), []);
});

test('splitReplaced_NoReplacesFile_KeepsEveryBuilding', () => {
  const buildings = [{ id: 1 }, { id: 2 }];
  assert.deepEqual(splitReplaced(buildings, undefined).kept, buildings);
  assert.equal(splitReplaced(buildings, {}).replaced.size, 0);
});

// one wall facing +x (counter-clockwise seen from outside), one roof slope, one steep helmet face high up
const WALL = [0, 0, 0, 0, 0, -4, 0, 3, 0];
const ROOF = [0, 10, 0, 4, 10, 0, 0, 12, -4];
const HELMET = [0, 50, 0, 1, 50, 0, 0.5, 58, -1];

test('classifyFaces_WallRoofAndHelmet_TellsThemApartByNormalAndHeight', () => {
  const { kind } = classifyFaces(new Float32Array([...WALL, ...ROOF, ...HELMET]), { wall: 1, roof: 2, spire: 3, spireFrom: 40 });
  assert.deepEqual([...kind], [FACE.wall, FACE.wall, FACE.wall, FACE.roof, FACE.roof, FACE.roof, FACE.spire, FACE.spire, FACE.spire]);
});

test('classifyFaces_LookWithoutSpire_PaintsTheHelmetAsRoof', () => {
  const { kind } = classifyFaces(new Float32Array(HELMET), { wall: 1, roof: 2 });
  assert.deepEqual([...kind], [FACE.roof, FACE.roof, FACE.roof]);
});

test('classifyFaces_Wall_GivesAUnitNormalPerFaceAndMetresAlongIt', () => {
  const { normal, along } = classifyFaces(new Float32Array(WALL));
  assert.deepEqual([...normal].map((n) => Math.round(n) + 0), [1, 0, 0, 1, 0, 0, 1, 0, 0]);
  assert.equal(Math.abs(along[1] - along[0]), 4);   // the second vertex is 4 m along the wall
  assert.equal(along[2], along[0]);                 // the third is straight above the first
});

test('boundsOf_Positions_ReturnsMinAndMax', () => {
  assert.deepEqual(boundsOf(new Float32Array([1, 2, 3, -1, 5, 0])), { min: [-1, 2, 0], max: [1, 5, 3] });
});

test('landmarkIndex_Origin_IsThePageWorldFrame', () => {
  // the models are added to the scene untransformed: that only holds while both files name the same origin and base height
  assert.equal(index.origin.e, meta.origin.E);
  assert.equal(index.origin.n, meta.origin.N);
  assert.equal(index.origin.h, meta.base);
});

test('landmarkData_EveryModel_HasALookAndReplacesBuildingsOfTheWorld', () => {
  const ids = Object.keys(index.landmarks);
  assert.equal(ids.length, 7);
  assert.deepEqual(Object.keys(replaces).sort(), [...ids].sort());
  const byId = new Map(world.buildings.map((building) => [building.id, building]));
  for (const id of ids) {
    assert.ok(LANDMARK_LOOK[id], `${id} has no look`);
    assert.ok(replaces[id].length >= 1, `${id} replaces no building`);
    const { min, max } = index.landmarks[id].bounds;
    for (const buildingId of replaces[id]) {
      const building = byId.get(buildingId);
      assert.ok(building, `${id}: building ${buildingId} is not in world.json`);
      // tools/landmark-replaces.mjs picks by footprint overlap, so a replaced outline overlaps the model's box
      const xs = building.ring.map((point) => point[0]);
      const zs = building.ring.map((point) => point[1]);
      assert.ok(Math.max(...xs) > min[0] && Math.min(...xs) < max[0] && Math.max(...zs) > min[2] && Math.min(...zs) < max[2], `${id}: ${buildingId} lies outside the model`);
    }
  }
  const all = Object.values(replaces).flat();
  assert.equal(new Set(all).size, all.length, 'a building is replaced by one model only');
});
