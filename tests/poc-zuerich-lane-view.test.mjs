// #2783: the debug view's line segments (pure part): which lanes, movements and control posts are drawn round a point, and in what colours.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseLanes, LEVEL } from '../poc/webgpu-zuerich/js/zuerich-lanes.js';
import { laneSegments, COLOURS } from '../poc/webgpu-zuerich/js/zuerich-lane-view.js';

const net = parseLanes(JSON.parse(readFileSync(new URL('./fixtures/lanes-cross.json', import.meta.url), 'utf8')));
const flat = () => 0;

test('laneSegments_atTheCross_drawsEveryLaneMovementAndControlPost', () => {
  const view = laneSegments(net, 0, 0, 120, flat);
  assert.equal(view.lanes, 8);
  assert.equal(view.movements, 12);
  assert.equal(view.posts, 4, 'a signal head, a stop sign and the two priority-to-the-right approaches');
});

test('laneSegments_positionsAndColours_haveSixFloatsPerSegment', () => {
  const view = laneSegments(net, 0, 0, 120, flat);
  assert.equal(view.positions.length % 6, 0);
  assert.equal(view.positions.length, view.colours.length);
  assert.ok(view.positions.length > 0);
});

test('laneSegments_farFromTheNetwork_isEmpty', () => {
  const view = laneSegments(net, 5000, 5000, 100, flat);
  assert.deepEqual([view.lanes, view.movements, view.posts, view.positions.length], [0, 0, 0, 0]);
});

test('laneSegments_surfaceFunction_setsTheHeightOfEveryPoint', () => {
  const view = laneSegments(net, 0, 0, 120, () => 50);
  for (let i = 1; i < view.positions.length; i += 3) assert.ok(view.positions[i] >= 50);
});

test('COLOURS_everyLevelTurnAndControl_hasOne', () => {
  for (const level of Object.values(LEVEL)) assert.ok(COLOURS.lane[level] !== undefined);
  assert.equal(Object.keys(COLOURS.movement).length, 3);
  assert.ok(Object.keys(COLOURS.control).length >= 5);
});
