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
  WEBGPU_LIMITS, WALL_BUFFERS, layoutSize, fitsLimits, shownWallSet, streetPiecesOf, buildingPlan, outwardRing, signedArea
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
