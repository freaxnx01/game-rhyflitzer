// PoC Zürich: the landmark models' plan (poc/webgpu-zuerich/js/zuerich-landmark-plan.js) and the checked-in data it works on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  LANDMARK_LOOK, LANDMARK_STYLE, FACE, OPENING, splitReplaced, remainderBuildings, classifyFaces, boundsOf, withoutDuplicates, wallPanels,
  panelOpenings, landmarkGeometry
} from '../poc/webgpu-zuerich/js/zuerich-landmark-plan.js';
import { WALL_BUFFERS } from '../poc/webgpu-zuerich/js/zuerich-building-plan.js';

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

// --- round 2: openings on the walls, the rest of a replaced outline -------------------------------------------------------------

/** A wall facing +x from z = `from` to `from - length`, y from `bottom` to `top`, as two triangles. */
const wallAt = (from, length, bottom, top) => [
  0, bottom, from, 0, bottom, from - length, 0, top, from - length,
  0, bottom, from, 0, top, from - length, 0, top, from
];
const flatGround = () => 0;
const panelsOf = (triangles, groundAt = flatGround) => {
  const positions = new Float32Array(triangles);
  const faces = classifyFaces(positions);
  return wallPanels(positions, faces.kind, faces.normal, groundAt);
};
const panel = (length, top, extra = {}) => ({ nx: 1, nz: 0, d: 0, from: 0, length, top, bottom: -5, peak: top, ground: 0, ...extra });

test('withoutDuplicates_TriangleTwiceAndOnceTurned_KeepsOneOfEachWinding', () => {
  const turned = [...WALL.slice(3, 6), ...WALL.slice(0, 3), ...WALL.slice(6, 9)];
  const rotated = [...WALL.slice(3, 9), ...WALL.slice(0, 3)];   // the same triangle, started at its second corner
  const out = withoutDuplicates(new Float32Array([...WALL, ...ROOF, ...WALL, ...rotated, ...turned]));
  assert.deepEqual([...out], [...WALL, ...ROOF, ...turned]);
});

test('wallPanels_OneWallOfTwoTriangles_IsOnePanelWithItsEdges', () => {
  const { panels, panelOf, along } = panelsOf(wallAt(0, 12, -3, 9));
  assert.equal(panels.length, 1);
  assert.deepEqual([...panelOf], [0, 0, 0, 0, 0, 0]);
  const [wall] = panels;
  assert.deepEqual([wall.nx, wall.nz, wall.length, wall.top, wall.bottom, wall.ground], [1, 0, 12, 9, -3, 0]);
  assert.deepEqual([...along].map((metres) => Math.round(metres) + 0).sort((a, b) => a - b), [0, 0, 0, 12, 12, 12]);
});

test('wallPanels_TwoWallsInOnePlaneWithAGap_AreTwoPanels', () => {
  const { panels } = panelsOf([...wallAt(0, 6, 0, 9), ...wallAt(-10, 5, 0, 20)]);
  assert.deepEqual(panels.map((wall) => [Math.round(wall.length), wall.top]).sort((a, b) => a[0] - b[0]), [[5, 20], [6, 9]]);
});

test('wallPanels_GroundRisingAlongTheWall_TakesTheHighestGround', () => {
  const { panels } = panelsOf(wallAt(0, 12, -3, 9), (x, z) => -z / 4);
  assert.ok(panels[0].ground > 2.8 && panels[0].ground <= 3, String(panels[0].ground));   // sampled every metre along the wall
});

test('wallPanels_RoofFaces_BelongToNoPanel', () => {
  assert.deepEqual([...panelsOf(ROOF).panelOf], [-1, -1, -1]);
});

test('panelOpenings_NarrowWall_StaysPlain', () => {
  const style = { rules: [{ kind: 'storeys', when: { minLength: 5 }, base: 1, storey: 4, bay: 3.6, w: 0.4, h: 0.6 }] };
  assert.equal(panelOpenings(panel(2.4, 20), style, 0).bayWidth, 0);
  assert.equal(panelOpenings(panel(2.4, 20), style, 0).openings, 0);
});

test('panelOpenings_WallUnderTheGround_StaysPlain', () => {
  for (const id of Object.keys(LANDMARK_STYLE)) {
    assert.equal(panelOpenings(panel(30, -1, { bottom: -12 }), LANDMARK_STYLE[id], 0).openings, 0, id);
  }
});

test('panelOpenings_Storeys_StartOverTheGroundOnTheDatumGrid', () => {
  const style = { rules: [{ kind: 'storeys', when: { minLength: 5 }, base: 1, storey: 4, bay: 4, w: 0.4, h: 0.6 }] };
  // the datum is 2 m over this wall's ground 3: rows at 1, 5, 9... over the datum, the first whole one over the ground
  const layout = panelOpenings(panel(20, 17, { ground: 3 }), style, 5);
  assert.deepEqual([layout.origin, layout.bayWidth, layout.storey, layout.rowStart, layout.rowsTop], [5, 4, 4, 1, 9]);
  assert.equal(layout.openings, 10);
  assert.ok(layout.origin + layout.rowStart >= 3, 'no row under the ground');
  assert.ok(layout.origin + layout.rowsTop <= 17, 'no row over the top');
});

test('panelOpenings_Belfry_OpensOnlyUnderTheTopOfTheTower', () => {
  const layout = panelOpenings(panel(8.5, 40), LANDMARK_STYLE.grossmuenster, 0);
  assert.equal(layout.shape, OPENING.pointed);
  assert.equal(layout.louvre, 1);
  assert.equal(layout.openings, 2);
  const from = layout.origin + layout.rowsTop - layout.storey + (layout.storey - layout.h * layout.storey);
  assert.ok(from > 30 && layout.origin + layout.rowsTop <= 40, JSON.stringify(layout));
});

test('panelOpenings_StationFront_GetsTheGreatArchOnlyTowardsTheSquare', () => {
  const front = panelOpenings(panel(7.6, 14.4, { nx: -0.36, nz: 0.93 }), LANDMARK_STYLE.hauptbahnhof, 0);
  const side = panelOpenings(panel(7.6, 14.4, { nx: 0.93, nz: 0.36 }), LANDMARK_STYLE.hauptbahnhof, 0);
  assert.equal(front.shape, OPENING.arch);
  assert.ok(front.w * front.bayWidth > 5 && front.h * front.storey > 10, JSON.stringify(front));
  assert.ok(side.w * side.bayWidth < 3, JSON.stringify(side));
});

test('landmarkStyle_Churches_HaveNoStoreyGrid', () => {
  for (const id of ['grossmuenster', 'fraumuenster', 'st-peter']) {
    assert.ok(LANDMARK_STYLE[id].rules.every((rule) => rule.kind !== 'storeys'), id);
  }
});

test('landmarkGeometry_WallAndRoof_SplitsThemAndFillsTheWallLayout', () => {
  const built = landmarkGeometry(new Float32Array([...wallAt(0, 12, -3, 9), ...wallAt(0, 12, -3, 9), ...ROOF]), 'eth-hauptgebaeude', flatGround);
  assert.equal(built.triangles, 3);   // the wall came twice
  assert.equal(built.walls.position.array.length, 18);
  assert.equal(built.roofs.position.array.length, 9);
  assert.deepEqual(Object.keys(built.walls).sort(), WALL_BUFFERS.landmark.flat().sort());
  for (const [name, { array, size }] of Object.entries(built.walls)) assert.equal(array.length, 6 * size, name);
  assert.equal(built.panels, 1);
  assert.ok(built.openings > 0);
  assert.deepEqual([...built.walls.normal.array.slice(0, 3)], [1, 0, 0]);
});

test('remainderBuildings_RestOfAnOutline_IsThatBuildingWithTheRestAsRing', () => {
  const buildings = [{ id: 7, h: 14, roof: 'gable', ring: [[0, 0], [9, 0], [9, 9]] }];
  const out = remainderBuildings(buildings, { museum: [{ of: 7, ring: [[0, 0], [4, 0], [4, 4]] }], gone: [{ of: 99, ring: [] }] });
  assert.deepEqual(Object.keys(out), ['museum']);
  assert.deepEqual(out.museum, [{ id: 7, h: 14, roof: 'flat', palette: 'industrial', ring: [[0, 0], [4, 0], [4, 4]] }]);
  assert.deepEqual(remainderBuildings(buildings, undefined), {});
});

test('landmarkData_Remainders_AreRestsOfReplacedBuildingsAndTheMuseumHasItsWing', () => {
  const remainders = readJson('assets/landmarks/remainders.json');
  for (const [id, parts] of Object.entries(remainders)) {
    for (const part of parts) {
      assert.ok(replaces[id].includes(part.of), `${id}: ${part.of}`);
      assert.ok(part.ring.length >= 3);
    }
  }
  assert.deepEqual(remainders.landesmuseum.map((part) => part.of), [4281153]);
});
