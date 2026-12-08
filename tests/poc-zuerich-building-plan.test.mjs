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
  rowStart, wallHigh, WINDOW_SILL, derivedSelection
} from '../poc/webgpu-zuerich/js/zuerich-building-plan.js';

const read = (path) => fs.readFileSync(new URL(`../poc/webgpu-zuerich/${path}`, import.meta.url));
const slice = sliceWorld(JSON.parse(read('data/world.json')));
const terrain = parseMmh(read('data/terrain.mmh'));
slice.water = prepareWater(slice, terrain);
const context = {
  ground: (x, z) => heightAt(terrain, x, z),
  gwr: JSON.parse(read('data/gwr.json')),
  facadeParams: parseFacadeParams(JSON.parse(read('data/facade-params.json'))),
  streetPieces: streetPiecesOf(slice)
};
const plan = (id) => buildingPlan(slice.buildings.find((b) => b.id === id), context);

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

test('shownWallSet_derivedHouse_showsItsDerivedWallsOnlyInDerivedMode', () => {
  const p = plan(285612569);
  assert.equal(shownWallSet(p, 'derived'), 'derived');
  assert.equal(shownWallSet(p, 'procedural'), 'procedural');
  assert.equal(shownWallSet(p, 'photo'), 'procedural');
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

// #1543: per wall, the window rows start at the first whole storey above the highest ground along that wall
test('rowStart_groundAtTheFacadeFloorOrJustOver_rowsStartAtTheGround', () => {
  assert.equal(rowStart(10, 10, 3.4), 0);
  assert.equal(rowStart(9, 10, 3.4), 0);
  assert.equal(rowStart(10 + WINDOW_SILL, 10, 3.4), 0);
});

test('rowStart_groundTwoMetresUp_rowsStartOneStoreyUp_threeAndAHalf_twoStoreys', () => {
  assert.equal(rowStart(12, 10, 3.4), 3.4);
  assert.ok(Math.abs(rowStart(13.5, 10, 3.4) - 3.4) < 1e-9);
  assert.ok(Math.abs(rowStart(14.5, 10, 3.4) - 6.8) < 1e-9);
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
  assert.ok(uphill.rowStart - (uphill.high - p.base - WINDOW_SILL) < p.storeyHeight, 'the first whole storey above, not more');
  assert.ok(Math.abs(uphill.rowStart / p.storeyHeight - Math.round(uphill.rowStart / p.storeyHeight)) < 1e-9, 'whole storeys');
});

test('buildingPlan_40478435_slopeOfOneAndAHalfMetres_twoWallsStartOneStoreyUp', () => {
  const p = plan(40478435);
  assert.deepEqual(p.walls.map((w) => (w.rowStart > 0 ? 1 : 0)), [0, 0, 1, 1]);
  assert.ok(Math.abs(p.walls[2].rowStart - p.storeyHeight) < 1e-9);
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
