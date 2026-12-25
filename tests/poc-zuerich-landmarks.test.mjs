// PoC Zürich: the landmark models' plan (poc/webgpu-zuerich/js/zuerich-landmark-plan.js) and the checked-in data it works on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  LANDMARK_LOOK, LANDMARK_STYLE, FACE, OPENING, splitReplaced, remainderBuildings, classifyFaces, boundsOf, withoutDuplicates, wallPanels,
  panelOpenings, landmarkGeometry, landmarksInBox, warmStone, hexToLinearRgb, STONE_MAX_LUMINANCE, FRAME_MAX_LUMINANCE
} from '../poc/webgpu-zuerich/js/zuerich-landmark-plan.js';
import { WALL_BUFFERS } from '../poc/webgpu-zuerich/js/zuerich-building-plan.js';
import { SLICE } from '../poc/webgpu-zuerich/js/zuerich-slice.js';

const POC = new URL('../poc/webgpu-zuerich/', import.meta.url);
const readJson = (path) => JSON.parse(readFileSync(new URL(path, POC), 'utf8'));
const index = readJson('assets/landmarks/index.json');
const replaces = readJson('assets/landmarks/replaces.json');
// #1551: the slice the page draws today became the test fixture; the frame's tiles (data/tiles) are where the tiled page reads
// the buildings from, so every replaced outline must be in them too (the buildings layer hides it per tile)
const FIXTURE = new URL('./fixtures/poc-zuerich/', import.meta.url);
const readFixture = (name) => JSON.parse(readFileSync(new URL(name, FIXTURE), 'utf8'));
const world = readFixture('world.json');
const meta = readFixture('meta.json');
const frameTiles = readJson('data/index.json').tiles;
const frameBuildings = () => new Map(Object.keys(frameTiles).flatMap((id) => readJson(`data/tiles/${id}.json`).buildings.map((building) => [building.id, building])));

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
  assert.equal(ids.length, 19);
  assert.deepEqual(Object.keys(replaces).sort(), [...ids].sort());
  const inSlice = Object.keys(landmarksInBox(index, SLICE).landmarks);
  // the two towers of Zürich West stand west of the slice; #1551: replaces.json is made from the frame tiles, which hold them,
  // so every model replaces at least one building -- the slice's world.json is checked for the models inside it
  assert.deepEqual(ids.filter((id) => !inSlice.includes(id)), ['prime-tower', 'mobimo-tower']);
  const byId = new Map(world.buildings.map((building) => [building.id, building]));
  for (const id of ids) {
    assert.ok(LANDMARK_LOOK[id], `${id} has no look`);
    assert.ok(LANDMARK_STYLE[id]?.rules.length >= 1, `${id} has no style`);
    assert.ok(replaces[id].length >= 1, `${id} replaces ${replaces[id].length} buildings`);
    const { min, max } = index.landmarks[id].bounds;
    for (const buildingId of inSlice.includes(id) ? replaces[id] : []) {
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

test('landmarkData_EveryReplacedBuilding_IsInTheFrameTilesUnderItsModel', () => {
  const byId = frameBuildings();
  const all = Object.entries(replaces).flatMap(([id, buildingIds]) => buildingIds.map((buildingId) => [id, buildingId]));
  assert.ok(all.length >= 18, `${all.length} replaced buildings`);
  for (const [id, buildingId] of all) {
    const building = byId.get(buildingId);
    assert.ok(building, `${id}: building ${buildingId} is in no frame tile`);
    const { min, max } = index.landmarks[id].bounds;
    const xs = building.ring.map((point) => point[0]);
    const zs = building.ring.map((point) => point[1]);
    assert.ok(Math.max(...xs) > min[0] && Math.min(...xs) < max[0] && Math.max(...zs) > min[2] && Math.min(...zs) < max[2], `${id}: ${buildingId} lies outside the model`);
  }
  for (const parts of Object.values(readJson('assets/landmarks/remainders.json'))) for (const part of parts) assert.ok(byId.has(part.of), `remainder of ${part.of} is in no frame tile`);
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
// linear Rec. 709 luminance of an sRGB hex, the measure the warm stone caps
const luminanceOf = (hex) => { const [r, g, b] = hexToLinearRgb(hex); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
// the opera's style is `notched`: its panels read where 70 % of them are
const operaPanel = (length, top, extra = {}) => panel(length, top, { usualTop: top, usualBottom: -5, ...extra });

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

test('wallPanels_WallWithAPorchInFrontOfAFifthOfIt_KeepsBothTheStrictAndTheUsualBottom', () => {
  // 20 m of wall from -3 to 12, but along 4 m of it a porch stands in front: there the wall starts at 6
  const { panels } = panelsOf([...wallAt(0, 8, -3, 12), ...wallAt(-8, 4, 6, 12), ...wallAt(-12, 8, -3, 12)]);
  assert.equal(panels.length, 1);
  assert.deepEqual([panels[0].bottom, panels[0].usualBottom, panels[0].top, panels[0].usualTop], [6, -3, 12, 12]);
});

test('panelOpenings_NotchedStyle_LaysTheWallOutWhereMostOfItIs', () => {
  const rules = [{ kind: 'single', when: { minLength: 5, minHeight: 7 }, bay: 5, width: 1.5, sill: 2, head: 1, maxHeight: 8 }];
  const notchedWall = panel(20, 12, { bottom: 6, usualBottom: -3, usualTop: 12 });
  assert.equal(panelOpenings(notchedWall, { rules }, 0).openings, 0, 'strict: 6 m of clear wall are too few');
  const layout = panelOpenings(notchedWall, { rules, notched: true }, 0);
  assert.equal(layout.openings, 4);
  assert.ok(layout.origin + layout.groundTop > 0, 'the openings still start over the ground');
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

test('landmarksInBox_ModelsInsideAcrossAndOutside_KeepsTheOnesThatReachIn', () => {
  const at = (x0, x1) => ({ file: 'm.glb', bounds: { min: [x0, 0, -5], max: [x1, 30, 5] } });
  const all = { origin: { e: 1 }, landmarks: { inside: at(-10, 10), across: at(90, 120), outside: at(101, 140), south: { bounds: { min: [0, 0, 60], max: [9, 9, 80] } } } };
  const kept = landmarksInBox(all, { x0: -100, x1: 100, z0: -50, z1: 50 });
  assert.deepEqual(Object.keys(kept.landmarks), ['inside', 'across']);
  assert.deepEqual(kept.origin, { e: 1 });
  assert.deepEqual(landmarksInBox(undefined, SLICE).landmarks, {});
});

const ARCADED = { rules: [{ kind: 'storeys', when: { minLength: 4 }, base: 1, storey: 4, bay: 4, w: 0.4, h: 0.6, arcade: 3 }] };

test('panelOpenings_WallReachingUnderTheArcadeFloor_StandsOnArchesUnderTheFirstRow', () => {
  // datum 10, first row at 11: the arcade is 8..11, and this wall goes down to the river bed at 4
  const layout = panelOpenings(panel(16, 24, { ground: 4, bottom: 2 }), ARCADED, 10);
  assert.deepEqual([layout.origin, layout.groundTop, layout.rowStart, layout.storey, layout.rowsTop], [8, 3, 0, 4, 15]);
  assert.equal(layout.origin + layout.groundTop, 11, 'the rows start where they start on the other walls');
  assert.equal(layout.wallTop, 16);
  assert.equal(layout.openings, 4 * 4);   // four arches and three rows of four windows
});

test('panelOpenings_WallStandingOnTheQuay_HasNoArcade', () => {
  const layout = panelOpenings(panel(16, 24, { ground: 10 }), ARCADED, 10);
  assert.deepEqual([layout.origin, layout.groundTop, layout.rowStart, layout.rowsTop], [10, 1, 1, 13]);
});

test('landmarkGeometry_ArcadedStyleAndPlainStyle_NameTheGroundTheirMaterialDraws', () => {
  assert.equal(landmarkGeometry(new Float32Array(wallAt(0, 12, -3, 20)), 'helmhaus', flatGround).ground, 'arcade');
  assert.equal(landmarkGeometry(new Float32Array(wallAt(0, 12, -3, 20)), 'opernhaus', flatGround).ground, 'none');
});

test('landmarkGeometry_GlassTower_MarksEveryWallAsCurtainWallWithABandPerStorey', () => {
  const built = landmarkGeometry(new Float32Array([...wallAt(0, 30, -3, 120), ...wallAt(-40, 1, -3, 120)]), 'prime-tower', flatGround);
  const extra = built.walls.dExtra.array;
  assert.deepEqual([...extra].filter((_, i) => i % 4 === 3), new Array(12).fill(1), 'the narrow wall is glass too');
  assert.ok(built.openings > 30 * 11, String(built.openings));   // 11 bays, some 30 storeys
  assert.equal(landmarkGeometry(new Float32Array(wallAt(0, 30, -3, 20)), 'eth-hauptgebaeude', flatGround).walls.dExtra.array[3], 0);
});

test('landmarkStyle_ChurchesAndTheFinnedExtension_HaveNoStoreyGrid', () => {
  for (const id of ['grossmuenster', 'fraumuenster', 'st-peter', 'wasserkirche', 'kirche-enge', 'liebfrauenkirche', 'kunsthaus-erweiterung']) {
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

// --- #1653: the landmarks' warm sandstone tone and the opera's painted columns --------------------------------------------------

test('warmStone_PaleOperaStone_IsCappedAndWarm', () => {
  const out = warmStone(0xc2b59c, STONE_MAX_LUMINANCE);
  assert.ok(luminanceOf(out) <= STONE_MAX_LUMINANCE + 0.005, luminanceOf(out).toFixed(3));
  assert.ok(luminanceOf(out) >= 0.36, 'not darkened past the cap');
  const [r, g, b] = hexToLinearRgb(out);
  assert.ok(r > g && g > b, out.toString(16));
  assert.ok(b / r < hexToLinearRgb(0xc2b59c)[2] / hexToLinearRgb(0xc2b59c)[0], 'warmer than before');
});

test('warmStone_DarkStoneUnderTheCap_KeepsItsLuminance', () => {
  const out = warmStone(0x94836f, STONE_MAX_LUMINANCE);
  assert.ok(Math.abs(luminanceOf(out) - luminanceOf(0x94836f)) < 0.01);
});

test('warmStone_Sandstone_StaysSandstone', () => {
  const out = warmStone(0xb0957a, STONE_MAX_LUMINANCE);
  for (const shift of [16, 8, 0]) assert.ok(Math.abs(((out >> shift) & 255) - ((0xb0957a >> shift) & 255)) <= 2);
});

test('landmarkGeometry_EveryStoneLandmark_HasWarmCappedWallsAndFrames', () => {
  for (const id of Object.keys(LANDMARK_LOOK)) {
    if (LANDMARK_STYLE[id]?.glass) continue;
    const built = landmarkGeometry(new Float32Array(wallAt(0, 12, -3, 20)), id, flatGround);
    const [r, g, b] = built.walls.dPlaster.array.slice(0, 3);
    assert.ok(0.2126 * r + 0.7152 * g + 0.0722 * b <= STONE_MAX_LUMINANCE + 0.005, id);
    assert.ok(r >= g && g >= b, id);
    const [fr, fg, fb] = built.walls.dFrame.array.slice(0, 3);
    assert.ok(0.2126 * fr + 0.7152 * fg + 0.0722 * fb <= FRAME_MAX_LUMINANCE + 0.005, id);
  }
});

test('landmarkGeometry_GlassTower_KeepsItsSpandrelColour', () => {
  const built = landmarkGeometry(new Float32Array(wallAt(0, 30, -3, 120)), 'prime-tower', flatGround);
  assert.deepEqual([...built.walls.dPlaster.array.slice(0, 3)].map((v) => v.toFixed(5)), hexToLinearRgb(LANDMARK_LOOK['prime-tower'].wall).map((v) => v.toFixed(5)));
});

test('panelOpenings_OperaFront_PutsColumnsBetweenTheArches', () => {
  const layout = panelOpenings(operaPanel(18.6, 31, { nx: -0.46, nz: -0.89 }), LANDMARK_STYLE.opernhaus, 0);
  assert.equal(layout.columns, 0.7);
  assert.equal(layout.loggia, 0);
  assert.equal(layout.shape, OPENING.arch);
  assert.ok(layout.openings > 0);
});

test('panelOpenings_OperaNarrowTallPanel_IsOneColumnInALoggia', () => {
  const layout = panelOpenings(operaPanel(1.42, 31), LANDMARK_STYLE.opernhaus, 0);
  assert.equal(layout.loggia, 1);
  assert.ok(Math.abs(layout.columns - 0.62 * 1.42) < 1e-6);
  assert.ok(Math.abs(layout.bayWidth - 1.42) < 1e-6);
  assert.equal(layout.openings, 0);
});

test('panelOpenings_OperaSliverOrLowNarrowPanel_StaysPlain', () => {
  for (const p of [operaPanel(0.2, 31), operaPanel(1.2, 6)]) {
    const layout = panelOpenings(p, LANDMARK_STYLE.opernhaus, 0);
    assert.equal(layout.columns, 0, JSON.stringify(p));
    assert.equal(layout.loggia, 0);
  }
});

test('landmarkGeometry_OperaAndOtherLandmark_CarryColumnsInTheFreeSlots', () => {
  const opera = landmarkGeometry(new Float32Array(wallAt(0, 1.4, -3, 20)), 'opernhaus', flatGround);
  assert.ok(opera.walls.dShape.array[3] > 0);
  assert.equal(opera.walls.dFrame.array[3], 1);
  const eth = landmarkGeometry(new Float32Array(wallAt(0, 12, -3, 20)), 'eth-hauptgebaeude', flatGround);
  assert.ok([...eth.walls.dShape.array].every((v, i) => i % 4 !== 3 || v === 0));
  assert.ok([...eth.walls.dFrame.array].every((v, i) => i % 4 !== 3 || v === 0));
});

// the facade shader needs three.js/WebGPU, so its wiring is checked on the source: the landmark material passes the two free
// attribute slots into the look, and the houses' materials draw no columns
test('landmarkFacadeMaterial_Source_PassesColumnsAndLoggiaFromTheFreeSlots', () => {
  const source = readFileSync(new URL('js/zuerich-facades.js', POC), 'utf8');
  const material = source.slice(source.indexOf('export function createLandmarkFacadeMaterial'));
  assert.match(material.slice(0, material.indexOf('\n}\n')), /columns:\s*shape\.w/);
  assert.match(material.slice(0, material.indexOf('\n}\n')), /loggia:\s*frame\.w/);
  const houses = source.slice(source.indexOf('export function createFacadeMaterial'), source.indexOf('export function createLandmarkFacadeMaterial'));
  assert.doesNotMatch(houses, /columns:/, 'the houses draw no columns');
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

// #1551 fix round 1: far-slots.json (tools/landmark-replaces.mjs) names the far.json box of every replaced building: its home
// tile and its place there (far.json lists a tile's boxes in the order of the tile's buildings).
test('landmarkData_FarSlots_NameTheBoxOfEveryReplacedBuilding', () => {
  const slots = readJson('assets/landmarks/far-slots.json');
  const far = readJson('data/far.json');
  assert.deepEqual(Object.keys(slots).sort(), Object.keys(replaces).sort());
  for (const [id, buildingIds] of Object.entries(replaces)) {
    assert.equal(slots[id].length, buildingIds.length, id);
    for (const [tile, k] of slots[id]) {
      const building = readJson(`data/tiles/${tile}.json`).buildings[k];
      assert.ok(buildingIds.includes(building.id), `${id}: ${tile} ${k} is building ${building.id}`);
      const xs = building.ring.map((point) => point[0]);
      const zs = building.ring.map((point) => point[1]);
      const [cx, cz] = far[tile][k];
      assert.ok(cx >= Math.min(...xs) && cx <= Math.max(...xs) && cz >= Math.min(...zs) && cz <= Math.max(...zs), `${id}: the box of ${tile} ${k} lies on its outline`);
    }
  }
});
