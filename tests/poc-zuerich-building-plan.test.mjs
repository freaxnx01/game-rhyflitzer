// #1547: the plan zuerich-buildings.js draws each building from -- the derived houses (#1504), which wall set shows in which
// facade mode, and the vertex buffers the wall meshes need against a WebGPU device's limits (the derived walls needed 9 of 8,
// so WebGPU drew none of them and their roofs floated).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseMmh } from '../worlds.js';
import { sliceWorld } from '../poc/webgpu-zuerich/js/zuerich-slice.js';
import { heightAt } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import { prepareWater } from '../poc/webgpu-zuerich/js/zuerich-water.js';
import { parseFacadeParams } from '../poc/webgpu-zuerich/js/zuerich-facade-params.js';
import {
  WEBGPU_LIMITS, WALL_BUFFERS, layoutSize, fitsLimits, shownWallSet, streetPiecesOf, buildingPlan, outwardRing, signedArea,
  rowStart, wallHigh, WINDOW_SILL, derivedSelection, pileFootprint, DECK
} from '../poc/webgpu-zuerich/js/zuerich-building-plan.js';

const read = (path) => fs.readFileSync(new URL(`../poc/webgpu-zuerich/${path}`, import.meta.url));
const readFixture = (name) => fs.readFileSync(new URL(`./fixtures/poc-zuerich/${name}`, import.meta.url));
const slice = sliceWorld(JSON.parse(readFixture('world.json')));
const terrain = parseMmh(readFixture('terrain.mmh'));
slice.water = prepareWater(slice, terrain);
const context = {
  ground: (x, z) => heightAt(terrain, x, z),
  gwr: JSON.parse(readFixture('gwr.json')),
  facadeParams: parseFacadeParams(JSON.parse(read('data/facade-params.json'))),
  streetPieces: streetPiecesOf(slice)
};
const plan = (id) => buildingPlan(slice.buildings.find((b) => b.id === id), context);

// #1588: pileFootprint and the piles plan, checked against the real data (not the fixture): 611595644 is the hut off
// Utoquai the issue measured, fully in the Zürichsee at 13.72 m; 101720840 is fully in a pond but 21.7 m, taller than a
// house standing on piles; 132725948 has only 2 of its 4 ring vertices in water; 106454070 stands on land.
const readJson = (path) => JSON.parse(read(path));
const globalWater = readJson('data/global.json').water;
const tile = (name) => readJson(`data/tiles/${name}.json`);
const buildingIn = (tileData, id) => tileData.buildings.find((b) => b.id === id);
const houseInLake = buildingIn(tile('15_9'), 611595644);
const pondBuilding = buildingIn(tile('16_11'), 101720840);
const partlyInWater = buildingIn(tile('18_14'), 132725948);
const landBuilding = buildingIn(tile('15_9'), 106454070);

test('pileFootprint_611595644_fullyInTheZuerichsee_returnsItsLevel', () => {
  assert.deepEqual(pileFootprint(houseInLake, globalWater), { level: 13.72 });
});

test('pileFootprint_twoOfFourRingVerticesInWater_returnsNull', () => {
  assert.equal(partlyInWater.ring.length, 4);
  assert.equal(pileFootprint(partlyInWater, globalWater), null);
});

test('pileFootprint_tallHouseFullyInAPond_returnsNull', () => {
  assert.ok(pondBuilding.h > 8);
  assert.equal(pileFootprint(pondBuilding, globalWater), null);
});

test('pileFootprint_houseOnLand_returnsNull', () => {
  assert.equal(pileFootprint(landBuilding, globalWater), null);
});

test('buildingPlan_611595644_onPilesOverTheLake_decksAboveTheLevel_noWallBelowIt', () => {
  const p = buildingPlan(houseInLake, { ground: () => 8, waterLevelOf: (b) => pileFootprint(b, globalWater)?.level ?? null });
  assert.equal(p.base, 13.72 + DECK);
  assert.ok(p.foot >= 13.72 - 0.1, `foot ${p.foot}`);
  assert.ok(p.piles, 'no piles plan');
  assert.equal(p.piles.top, p.foot);
  assert.ok(p.piles.bottom < 12, `bottom ${p.piles.bottom}`);
  assert.ok(p.piles.posts.length >= 4 && p.piles.posts.length <= 24, `${p.piles.posts.length} posts`);
});

test('buildingPlan_landHouse_hasNoPiles', () => {
  const p = buildingPlan(landBuilding, { ground: () => 420, waterLevelOf: () => null });
  assert.equal(p.piles, undefined);
});

test('outwardRing_counterClockwiseInXz_isReversed_andAnOutwardRingIsKept', () => {
  const square = [[0, 0], [0, 10], [10, 10], [10, 0]];
  assert.ok(signedArea(square) < 0);
  assert.equal(outwardRing(square), square);
  assert.deepEqual(outwardRing([...square].reverse()), square);
});

test('buildingPlan_285612569_onLimmatquai_isDerived', () => {
  const p = plan(285612569);
  assert.equal(p.derived, true);
  assert.ok(p.derivedEdge >= 0);
  assert.ok(p.look && p.eaves > p.base && p.foot < p.base, JSON.stringify(p));
});

test('buildingPlan_everyHouseWithDerivedValues_isDerived_exceptWithoutAStreetWall', () => {
  const derived = slice.buildings.map((b) => buildingPlan(b, context)).filter((p) => p && p.derived);
  assert.equal(derived.length, 21);
});

test('buildingPlan_285612559_withoutDerivedValues_staysProcedural', () => {
  assert.equal(plan(285612559).derived, false);
});

// #1572: the photo band fades to the derived walls near the camera, so photo mode draws the derived walls under it
test('shownWallSet_derivedHouse_showsItsDerivedWallsInDerivedAndPhotoMode', () => {
  const p = plan(285612569);
  assert.equal(shownWallSet(p, 'derived'), 'derived');
  assert.equal(shownWallSet(p, 'procedural'), 'procedural');
  assert.equal(shownWallSet(p, 'photo'), 'derived');
  assert.equal(shownWallSet(plan(285612559), 'derived'), 'procedural');
});

test('wallBuffers_beforeTheFix_derivedWallsNeedNineBuffers_overTheWebGpuLimit', () => {
  // what the material bound before #1547: one buffer per attribute
  const before = [['position'], ['normal'], ['uv'], ['facade'], ['wallTop'], ['dPlaster'], ['dFrame'], ['dShutter'], ['dShape']];
  assert.equal(layoutSize(before).buffers, 9);
  assert.equal(fitsLimits(layoutSize(before), WEBGPU_LIMITS), false);
});

test('wallBuffers_everyWallSet_fitsTheWebGpuLimits', () => {
  for (const [set, layout] of Object.entries(WALL_BUFFERS)) {
    assert.ok(fitsLimits(layoutSize(layout)), `${set}: ${JSON.stringify(layoutSize(layout))}`);
  }
  assert.deepEqual(WEBGPU_LIMITS, { buffers: 8, attributes: 16 });
});

// #1551: the walls carry their tile's cell (the fade reads it) in the interleaved buffer of wallTop and rowStart, so no wall set
// binds another vertex buffer. The brief's 7 / 11 attributes predate #1572's `levels` and `shop`: 9 / 13 now.
test('wallBuffers_withTileCell_fitLimits', () => {
  for (const set of ['procedural', 'derived']) {
    const shared = WALL_BUFFERS[set].find((buffer) => buffer.includes('wallTop'));
    assert.deepEqual(shared, ['wallTop', 'rowStart', 'levels', 'shop', 'tileCell', ...(set === 'procedural' ? ['era'] : [])], set);
  }
  // #2845: the era rides as one more attribute in the shared buffer, so all eras are one mesh; still 5 buffers
  assert.deepEqual(layoutSize(WALL_BUFFERS.procedural), { buffers: 5, attributes: 10 });
  assert.deepEqual(layoutSize(WALL_BUFFERS.derived), { buffers: 6, attributes: 13 });
  assert.ok(fitsLimits(layoutSize(WALL_BUFFERS.procedural)));
  assert.ok(fitsLimits(layoutSize(WALL_BUFFERS.derived)));
});

// #1543: per wall, the window rows start at the first whole storey above the highest ground along that wall
const EQUAL = { ground: 3.4, upper: 3.4 };
test('rowStart_groundAtTheFacadeFloorOrJustOver_rowsStartAtTheGround', () => {
  assert.equal(rowStart(10, 10, EQUAL), 0);
  assert.equal(rowStart(9, 10, EQUAL), 0);
  assert.equal(rowStart(10 + WINDOW_SILL, 10, EQUAL), 0);
});

test('rowStart_groundTwoMetresUp_rowsStartOneStoreyUp_threeAndAHalf_twoStoreys', () => {
  assert.equal(rowStart(12, 10, EQUAL), 3.4);
  assert.ok(Math.abs(rowStart(13.5, 10, EQUAL) - 3.4) < 1e-9);
  assert.ok(Math.abs(rowStart(14.5, 10, EQUAL) - 6.8) < 1e-9);
});

// #1572: the ground storey has its own height, so the rows start on the floor of a storey of the house's own layout
test('rowStart_shopOfFourMetresUnderStoreysOfThree_rowsStartOnAFloorOfThatLayout', () => {
  const layout = { ground: 4, upper: 3 };
  assert.equal(rowStart(12, 10, layout), 4);
  assert.equal(rowStart(15.5, 10, layout), 7);
  assert.equal(rowStart(18.2, 10, layout), 10);
});

test('wallHigh_slopeAlongTheWall_isTheHighestPointOnIt', () => {
  assert.equal(wallHigh([0, 0], [10, 0], (x) => x * 0.5), 5);
  assert.equal(wallHigh([0, 0], [10, 0], (x) => 3 - Math.abs(x - 4)), 3);
});

test('buildingPlan_39514468_onTheSlope_uphillWallStartsHigher_downhillWallAtTheGround', () => {
  const p = plan(39514468);
  const starts = p.walls.map((w) => w.rowStart);
  assert.equal(Math.min(...starts), 0, JSON.stringify(starts));
  const uphill = p.walls.reduce((a, b) => (b.high > a.high ? b : a));
  assert.ok(uphill.high - p.base > 7, `${uphill.high} vs ${p.base}`);
  assert.ok(p.base + uphill.rowStart >= uphill.high - WINDOW_SILL - 1e-9, JSON.stringify(uphill));
  assert.ok(uphill.rowStart - (uphill.high - p.base - WINDOW_SILL) < Math.max(p.groundHeight, p.storeyHeight), 'the first whole storey above, not more');
  const upperStoreys = (uphill.rowStart - p.groundHeight) / p.storeyHeight;
  assert.ok(Math.abs(upperStoreys - Math.round(upperStoreys)) < 1e-9, 'whole storeys');
});

test('buildingPlan_40478435_slopeOfOneAndAHalfMetres_twoWallsStartOneStoreyUp', () => {
  const p = plan(40478435);
  assert.deepEqual(p.walls.map((w) => (w.rowStart > 0 ? 1 : 0)), [0, 0, 1, 1]);
  assert.ok(Math.abs(p.walls[2].rowStart - p.groundHeight) < 1e-9);
});

test('buildingPlan_33854826_halfAMetreOfSlopeOnLimmatquai_everyWallStartsAtTheGround', () => {
  assert.deepEqual(plan(33854826).walls.map((w) => w.rowStart), plan(33854826).walls.map(() => 0));
});

// #1547: Limmatquai 76 (285611275) looked the same in Abgeleitet and Prozedural; every house with values must get them
test('derivedSelection_everyHouseInFacadeParams_getsTheDerivedFacade', () => {
  const raw = JSON.parse(read('data/facade-params.json'));
  const selection = derivedSelection({
    rawIds: Object.keys(raw.buildings), facadeParams: context.facadeParams, buildings: slice.buildings, streetPieces: context.streetPieces
  });
  assert.deepEqual(selection.skipped, []);
  assert.equal(selection.derived.length, 21);
  assert.ok(selection.derived.includes(285611275));
});

test('derivedSelection_badValuesNoBuildingOrNoStreetWall_sayWhy', () => {
  const look = context.facadeParams.get('285611275');
  const selection = derivedSelection({
    rawIds: ['1', '2', '3', '285611275'],
    facadeParams: new Map([['2', look], ['3', look], ['285611275', look]]),
    buildings: [...slice.buildings, { id: 3, ring: [[0, 0], [1, 0], [1, 1], [0, 1]] }],
    streetPieces: context.streetPieces
  });
  assert.deepEqual(selection.derived, [285611275]);
  assert.deepEqual(selection.skipped.map((s) => `${s.id} ${s.why}`), ['1 Werte ungültig', '2 nicht im Ausschnitt', '3 keine Wand ≥ 3 m zur Strasse']);
});

test('buildingPlan_285611275_limmatquai76_streetWallFacesTheLimmatquai', () => {
  const p = plan(285611275);
  assert.equal(p.derived, true);
  const wall = p.walls[p.derivedEdge];
  assert.ok(Math.abs(wall.from[0] - 22) < 0.5 && Math.abs(wall.to[0] - 22) < 0.5, JSON.stringify(wall));   // the west wall, x 22
});

// #1572: the storeys a house is drawn with
test('buildingPlan_285611275_theHouseAtTheStart_hasAShopOf3m40AndTwoStoreysOf2m40', () => {
  const p = plan(285611275);
  assert.equal(p.groundHeight, 3.4);
  assert.ok(Math.abs(p.storeyHeight - (p.height - 3.4) / 2) < 1e-9 && p.storeyHeight < 2.6, JSON.stringify([p.height, p.storeyHeight]));
  assert.ok(Math.abs(p.rowsTop - p.height) < 1e-9);
});

test('buildingPlan_everyDerivedHouse_streetWallHasBaysOfAtLeastAMetreAndAHalf', () => {
  for (const id of context.facadeParams.keys()) {
    const p = plan(Number(id));
    const wall = p.walls[p.derivedEdge];
    const length = Math.hypot(wall.to[0] - wall.from[0], wall.to[1] - wall.from[1]);
    assert.ok(p.streetBays >= 1 && p.streetBays <= p.look.bays, id);
    assert.ok(length / p.streetBays >= 1.5 || p.streetBays === 1, `${id}: ${length} m in ${p.streetBays} bays`);
  }
});

// #1576: with datum street pieces (every road of the slice that is neither a bridge nor on another layer) the plan's
// storey grid starts at the street datum -- 75732015's Limmatquai wall stands about 1.8 m below its centre. Without
// them the datum is the centre height, today's behaviour for every caller that passes none.
test('buildingPlan_75732015_withDatumPieces_startsItsGridAtTheStreetDatum', () => {
  const datumPieces = slice.roads.filter((road) => !road.bridge && road.layer === 0).map((road) => road.pts);
  const p = buildingPlan(slice.buildings.find((b) => b.id === 75732015), { ...context, datumPieces });
  const drop = p.base - p.datum;
  assert.ok(drop > 1.5 && drop < 2.1, `drop ${drop.toFixed(2)} m`);
  const uphill = p.walls.reduce((a, b) => (b.high > a.high ? b : a));
  assert.ok(p.datum + uphill.rowStart >= uphill.high - WINDOW_SILL - 1e-9, JSON.stringify(uphill));
  const without = plan(75732015);
  assert.equal(without.datum, without.base, 'no datum pieces: the centre height is the origin');
});
