import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outlineSegments, markLabel } from '../poc/webgpu-zuerich/js/zuerich-debug-mark.js';
import { directionWord, buildingLines } from '../poc/webgpu-zuerich/js/zuerich-building-facts.js';

const square = [[0, 0], [10, 0], [10, 10], [0, 10]];

test('outlineSegments_square_hasTwoLoopsAndFourCornerLines', () => {
  const positions = outlineSegments(square, () => 5, 14);
  assert.equal(positions.length / 6, 12);   // 4 ground + 4 eaves + 4 vertical segments, 6 floats each
});

test('outlineSegments_loops_lieAtGroundAndEavesHeight', () => {
  const positions = outlineSegments(square, (x) => 5 + x * 0.1, 14);
  const ys = new Set();
  for (let i = 1; i < positions.length; i += 3) ys.add(+positions[i].toFixed(2));
  assert.deepEqual([...ys].sort((a, b) => a - b), [5, 6, 14]);
});

test('outlineSegments_cornerLines_runFromGroundToEaves', () => {
  const positions = outlineSegments(square, () => 5, 14);
  const vertical = [];
  for (let i = 0; i < positions.length; i += 6) {
    if (positions[i] === positions[i + 3] && positions[i + 2] === positions[i + 5]) vertical.push([positions[i + 1], positions[i + 4]]);
  }
  assert.equal(vertical.length, 4);
  assert.ok(vertical.every(([from, to]) => from === 5 && to === 14));
});

test('outlineSegments_degenerateRing_isEmpty', () => {
  assert.equal(outlineSegments([[0, 0], [1, 1]], () => 0, 5).length, 0);
});

test('markLabel_withYear_isYearAndId', () => {
  assert.equal(markLabel({ id: 285940485, year: 1924 }), '1924 · bldg 285940485');
});

test('markLabel_withoutYear_saysSo', () => {
  assert.equal(markLabel({ id: 7, year: null }), 'Baujahr ? · bldg 7');
});

// th = 0: the car looks along +x, its right-hand side is +z (z grows to the south)
test('directionWord_straightAhead_isVorne', () => {
  assert.equal(directionWord({ x: 0, z: 0 }, 0, [20, 1]), 'vorne');
});

test('directionWord_rightAhead_isRechtsVorne', () => {
  assert.equal(directionWord({ x: 0, z: 0 }, 0, [10, 10]), 'rechts vorne');
});

test('directionWord_leftSide_isLinks', () => {
  assert.equal(directionWord({ x: 0, z: 0 }, 0, [0, -15]), 'links');
});

test('directionWord_behindLeft_isLinksHinten', () => {
  assert.equal(directionWord({ x: 0, z: 0 }, 0, [-10, -10]), 'links hinten');
});

test('directionWord_followsTheHeading', () => {
  // the car now looks along +z: a point at +z is straight ahead, +x is on its left
  assert.equal(directionWord({ x: 0, z: 0 }, Math.PI / 2, [0, 20]), 'vorne');
  assert.equal(directionWord({ x: 0, z: 0 }, Math.PI / 2, [20, 0]), 'links');
});

test('buildingLines_withADirection_namesItBeforeTheDistance', () => {
  const building = { id: 7, ring: square, h: 9 };
  const facts = { gable: false, rise: 0, ridge: 0, base: 400, eaves: 409, height: 9, ground: { lo: 400, hi: 400 }, era: 'unknown', category: 'unknown', year: null };
  const lines = buildingLines({ building, inside: false, distance: 12.04, direction: 'rechts vorne' }, facts);
  assert.ok(lines.includes('bldg 7 · rechts vorne, 12.0 m'));
});
