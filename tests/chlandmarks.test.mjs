import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REPLACES, landmarkOffset, chLandmarksFor, roofOrWall, plateBuildings } from '../chlandmarks.js';

const LM = { crs: 'EPSG:2056', e: 2640000, n: 1267000, h: 280 };
const WORLD = { E: 2639781.3458206826, N: 1266787.080520644, crs: 'EPSG:2056' };
const INDEX = { origin: LM, landmarks: { 'fridolinskapelle-sisseln': { file: 'fridolinskapelle-sisseln.glb',
  bounds: { min: [1513.3, 20.48, -221.29], max: [1537.45, 44.62, -207.21] } } } };

test('landmarkOffset_hochrhein_movesTheLandmarkFrameOntoTheWorldFrame', () => {
  const o = landmarkOffset(LM, WORLD, 284);
  assert.ok(Math.abs(o.x - 218.654) < 0.01, o.x);
  assert.equal(o.y, -4);   // origin.h - base: 280 - 284
  assert.ok(Math.abs(o.z + 212.919) < 0.01, o.z);
});

test('chLandmarksFor_hochrhein_placesTheChapelOverItsOsmFootprint', () => {
  const [c] = chLandmarksFor(INDEX, 'hochrhein', WORLD, 284);
  assert.equal(c.id, 'fridolinskapelle-sisseln');
  assert.equal(c.osm, 171822707);
  const cx = (1513.3 + 1537.45) / 2 + c.offset.x, cz = (-221.29 - 207.21) / 2 + c.offset.z;
  assert.ok(Math.hypot(cx - 1744.18, cz + 424.69) < 3, [cx, cz]);   // OSM rect centre of way 171822707
  assert.ok(Math.abs(c.top - (324.62 - 284)) < 0.05, c.top);          // turret top, world y
});

test('chLandmarksFor_otherRegionOrMissingData_placesNothing', () => {
  assert.deepEqual(chLandmarksFor(INDEX, 'ehrendingen', WORLD, 284), []);
  assert.deepEqual(chLandmarksFor(INDEX, 'hochrhein', null, 284), []);
  assert.deepEqual(chLandmarksFor(INDEX, 'hochrhein', WORLD, null), []);
  assert.deepEqual(chLandmarksFor(null, 'hochrhein', WORLD, 284), []);
});

test('chLandmarksFor_landmarkWithoutReplacesEntry_isSkipped', () => {
  const idx = { ...INDEX, landmarks: { ...INDEX.landmarks, 'unknown-x': INDEX.landmarks['fridolinskapelle-sisseln'] } };
  assert.deepEqual(chLandmarksFor(idx, 'hochrhein', WORLD, 284).map(c => c.id), ['fridolinskapelle-sisseln']);
});

test('REPLACES_Chapel_isWay171822707InHochrhein', () => {
  assert.deepEqual(REPLACES['fridolinskapelle-sisseln'], { osm: 171822707, region: 'hochrhein' });
});

const INDEX3 = { origin: LM, landmarks: { ...INDEX.landmarks,
  'kirche-bruder-klaus-stein': { file: 'kirche-bruder-klaus-stein.glb', bounds: { min: [-1441.34, 14.68, 883.74], max: [-1399.91, 36.46, 929.24] } },
  'reformierte-kirche-stein': { file: 'reformierte-kirche-stein.glb', bounds: { min: [-1410.64, 15.63, 990.39], max: [-1376.15, 35.46, 1022.79] } } } };

test('REPLACES_ChurchesOfStein_BruderKlausReplacesItsBox_ReformedHasItsOwnRect', () => {
  assert.deepEqual(REPLACES['kirche-bruder-klaus-stein'], { osm: 407386050, region: 'hochrhein' });
  assert.deepEqual(REPLACES['reformierte-kirche-stein'], { osm: null, region: 'hochrhein', rect: [-1177.97, 795.86, 34.75, 26.71, -2.7343] });
});

test('chLandmarksFor_hochrhein_placesAllThree_andPassesTheRectThrough', () => {
  const placed = chLandmarksFor(INDEX3, 'hochrhein', WORLD, 284);
  assert.deepEqual(placed.map(c => c.id), ['fridolinskapelle-sisseln', 'kirche-bruder-klaus-stein', 'reformierte-kirche-stein']);
  const ref = placed.find(c => c.id === 'reformierte-kirche-stein');
  assert.equal(ref.osm, null);
  assert.deepEqual(ref.rect, [-1177.97, 795.86, 34.75, 26.71, -2.7343]);
  assert.ok(Math.abs(ref.top - (35.46 - 4)) < 1e-9, ref.top);
  assert.equal('rect' in placed.find(c => c.id === 'kirche-bruder-klaus-stein'), false);
});

test('roofOrWall_byNormal_roofFacesUpWallsStand', () => {
  assert.equal(roofOrWall(0.9), 'roof');
  assert.equal(roofOrWall(0.4), 'roof');
  assert.equal(roofOrWall(0.1), 'wall');
  assert.equal(roofOrWall(-1), 'wall');
});

test('plateBuildings_replacedBuilding_isDropped', () => {
  const B = [{ id: 1, addr: '1' }, { id: 171822707, addr: '6.1' }, { id: 3, addr: '3' }];
  const replaced = new Map([[171822707, { id: 'fridolinskapelle-sisseln' }]]);
  assert.deepEqual(plateBuildings(B, replaced).map(b => b.id), [1, 3]);
});

test('plateBuildings_nothingReplaced_keepsEveryBuildingInOrder', () => {
  const B = [{ id: 1 }, { id: 2 }];
  assert.deepEqual(plateBuildings(B, new Map()), B);
  assert.deepEqual(plateBuildings(B, undefined), B);
});

test('plateBuildings_realHochrhein_dropsOnlyThePlacedLandmarks', async () => {
  const fs = await import('node:fs');
  const world = JSON.parse(fs.readFileSync(new URL('../data/world_hochrhein.json', import.meta.url)));
  const index = JSON.parse(fs.readFileSync(new URL('../assets/landmarks/index.json', import.meta.url)));
  const placed = chLandmarksFor(index, 'hochrhein', world.origin, 284);
  const byOsm = new Map(placed.filter(c => c.osm != null).map(c => [c.osm, c]));
  const kept = plateBuildings(world.buildings, byOsm);
  assert.ok(!kept.some(b => b.id === 171822707), 'Fridolinskapelle has no plate');
  assert.ok(!kept.some(b => b.id === 407386050), 'Kirche Bruder Klaus has no plate');
  assert.equal(kept.length, world.buildings.length - byOsm.size, 'every other building stays');
});

import { replacedOsmIds, landmarkColors, LANDMARK_DEFAULT_COLORS } from '../chlandmarks.js';

test('landmarkColors_entryWithColours_usesThem', () => {
  assert.deepEqual(landmarkColors({ wall: '#e3d5b7', roof: '#98a0aa' }), { wall: '#e3d5b7', roof: '#98a0aa' });
});

test('landmarkColors_noColoursOrBadValue_fallsBackToTheDefaults', () => {
  assert.deepEqual(landmarkColors({}), LANDMARK_DEFAULT_COLORS);
  assert.deepEqual(landmarkColors(undefined), LANDMARK_DEFAULT_COLORS);
  assert.deepEqual(landmarkColors({ wall: 'red', roof: '#12345' }), LANDMARK_DEFAULT_COLORS);
  assert.deepEqual(landmarkColors({ wall: '#aaa392' }), { wall: '#aaa392', roof: '#5d4a40' });
});

test('REPLACES_SchoolQuarter_replacesTheSixOsmWays', () => {
  const ids = Object.entries(REPLACES).filter(([id]) => /^(gemeindehaus|schulhaus|neues-schulhaus|turnhalle|kindergarten)-sisseln$/.test(id));
  assert.equal(ids.length, 5);
  assert.ok(ids.every(([, r]) => r.region === 'hochrhein'));
  assert.deepEqual(ids.flatMap(([, r]) => replacedOsmIds(r)).sort(),
    [171822808, 171822721, 199616274, 282842878, 171822870, 282842923].sort());
});

test('replacedOsmIds_mainPlusAlso_andNoneForARectOnlyLandmark', () => {
  assert.deepEqual(replacedOsmIds({ osm: 1, also: [2, 3] }), [1, 2, 3]);
  assert.deepEqual(replacedOsmIds({ osm: 1 }), [1]);
  assert.deepEqual(replacedOsmIds({ osm: null }), []);
});

test('chLandmarksFor_indexColours_arePassedThrough_andAbsentOnesStayAbsent', () => {
  const idx = { origin: LM, landmarks: {
    'turnhalle-sisseln': { file: 't.glb', bounds: { min: [0, 0, 0], max: [1, 9, 1] }, wall: '#e3d5b7', roof: '#98a0aa' },
    'schulhaus-sisseln': { file: 's.glb', bounds: { min: [0, 0, 0], max: [1, 9, 1] } } } };
  const [t, s] = chLandmarksFor(idx, 'hochrhein', WORLD, 284);
  assert.equal(t.wall, '#e3d5b7'); assert.equal(t.roof, '#98a0aa');
  assert.equal('wall' in s, false);
  assert.deepEqual(s.also, [199616274]);
});

import { readFileSync } from 'node:fs';
import { ATLAS } from '../landmarkfacade.js';

const SCHOOL_IDS = ['gemeindehaus-sisseln', 'schulhaus-sisseln', 'neues-schulhaus-sisseln', 'turnhalle-sisseln', 'kindergarten-sisseln'];
const SHIPPED = JSON.parse(readFileSync(new URL('../assets/landmarks/index.json', import.meta.url)));

test('chLandmarksFor_facade_isPassedOnWithTheDoorInTheLandmarkFrame', () => {
  const facade = { storey: 3, windows: [], door: { kind: 'niche', w: 2, h: 2, at: [2641487.5, 1267149] } };
  const idx = { origin: LM, landmarks: { 'kindergarten-sisseln': { ...INDEX.landmarks['fridolinskapelle-sisseln'], facade }, 'schulhaus-sisseln': INDEX.landmarks['fridolinskapelle-sisseln'] } };
  const [kindergarten, school] = chLandmarksFor(idx, 'hochrhein', WORLD, 284);
  assert.deepEqual(kindergarten.facade.door.at, [1487.5, -149]);
  assert.equal(kindergarten.facade.storey, 3);
  assert.deepEqual(facade.door.at, [2641487.5, 1267149], 'the index entry itself is not changed');
  assert.equal('facade' in school, false);
});

test('facades_shippedIndex_onlyTheSchoolQuarterAndTheWoodOnTwo', () => {
  const withFacade = Object.entries(SHIPPED.landmarks).filter(([, lm]) => lm.facade);
  assert.deepEqual(withFacade.map(([id]) => id).sort(), [...SCHOOL_IDS].sort());
  assert.deepEqual(withFacade.filter(([, lm]) => lm.facade.siding === 'battens').map(([id]) => id).sort(), ['kindergarten-sisseln', 'neues-schulhaus-sisseln']);
  for (const [id, { facade }] of withFacade) for (const p of [...facade.windows, facade.door]) assert.ok(ATLAS.cells[p.kind], `${id}: ${p.kind}`);
});

test('facades_landmarksYamlAndIndex_sayTheSame', () => {
  const yaml = readFileSync(new URL('../landmarks.yaml', import.meta.url), 'utf8');
  for (const id of SCHOOL_IDS) {
    const entry = yaml.split(/\n {2}- id: /).find((block) => block.startsWith(`${id}\n`)), line = entry.match(/\n {4}facade: (\{.*\})/);
    assert.ok(line, `${id} has no facade line`);
    assert.deepEqual(JSON.parse(line[1]), SHIPPED.landmarks[id].facade, id);
  }
});
