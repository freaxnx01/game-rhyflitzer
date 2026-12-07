/* #1494: the paved-ground rule of the Zürich PoC -- within 25 m of a building footprint or a road centreline. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAVE_RADIUS, buildPavementIndex, distanceToPavementSource, isPaved } from '../poc/webgpu-zuerich/js/zuerich-pavement.js';

const building = { ring: [[0, 0], [10, 0], [10, 10], [0, 10]] };
const road = { pts: [[100, -50], [100, 150]] };
const index = buildPavementIndex([building], [road]);

test('isPaved_nearABuildingWall_isTrue', () => {
  assert.equal(PAVE_RADIUS, 25);
  assert.equal(isPaved(index, 10 + 24.9, 5), true);
  assert.equal(isPaved(index, 5, 5), true);
  assert.equal(isPaved(index, -15, -15), true);
});

test('isPaved_beyondTheRadiusFromEverything_isFalse', () => {
  assert.equal(isPaved(index, 10 + 25.5, 5), false);
  assert.equal(isPaved(index, 60, 60), false);
  assert.equal(isPaved(index, -20, -20), false);   // 28 m from the nearest corner
});

test('isPaved_nearARoadCentreline_isTrue', () => {
  assert.equal(isPaved(index, 100 + 24, 40), true);
  assert.equal(isPaved(index, 100 - 26, 40), false);
  assert.equal(isPaved(index, 100, 149), true);
  assert.equal(isPaved(index, 100, 150 + 26), false);
});

test('distanceToPavementSource_picksTheNearestSource', () => {
  assert.equal(distanceToPavementSource(index, 15, 5), 5);
  assert.equal(distanceToPavementSource(index, 90, 40), 10);
  assert.equal(distanceToPavementSource(index, 500, 500), Infinity);
});

test('isPaved_withoutBuildingsOrRoads_isFalse', () => {
  assert.equal(isPaved(buildPavementIndex([], []), 0, 0), false);
});
