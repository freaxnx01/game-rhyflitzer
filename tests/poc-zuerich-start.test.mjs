/* #1485: the Zürich PoC's pure start pose. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startPose, spotPose } from '../poc/webgpu-zuerich/js/zuerich-start.js';

const roads = [
  { n: 'Limmatquai', pts: [[0, 0], [10, 0]] },
  { n: 'Limmatquai', pts: [[100, 100], [100, 140], [100, 180]] },
  { n: 'Bahnhofstrasse', pts: [[500, 500], [900, 900]] }
];

test('startPose_onLimmatquai_isMidpointOfLongestPieceAlongIt', () => {
  const pose = startPose(roads, 'Limmatquai');
  assert.ok(Math.abs(pose.x - 100) < 1e-9);
  assert.ok(Math.abs(pose.z - 140) < 1e-9);
  assert.ok(Math.abs(Math.cos(pose.th) - 0) < 1e-9);
  assert.ok(Math.abs(Math.sin(pose.th) - 1) < 1e-9);
});

test('startPose_midpointByLength_notVertexIndex', () => {
  const pose = startPose([{ n: 'A', pts: [[0, 0], [2, 0], [20, 0]] }], 'A');
  assert.ok(Math.abs(pose.x - 10) < 1e-9);
  assert.ok(Math.abs(pose.th) < 1e-9);
});

test('startPose_noStreet_fallsBack', () => {
  assert.deepEqual(startPose(roads, 'Nirgendwo'), { x: 0, z: 0, th: 0 });
  assert.deepEqual(startPose([], 'Limmatquai'), { x: 0, z: 0, th: 0 });
});

test('spotPose_fromIndexSpots_copiesThePose', () => {
  const spots = { Limmatquai: { x: 16, z: -125.5, th: -1.58 } };
  assert.deepEqual(spotPose(spots, 'Limmatquai'), { x: 16, z: -125.5, th: -1.58 });
  assert.notEqual(spotPose(spots, 'Limmatquai'), spots.Limmatquai);
});

test('spotPose_unknownStreet_isNull', () => {
  assert.equal(spotPose({}, 'Limmatquai'), null);
  assert.equal(spotPose(undefined, 'Limmatquai'), null);
});
