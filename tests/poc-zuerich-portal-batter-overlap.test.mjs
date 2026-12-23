// #1775: two portals whose batters share grid points (the twin tubes of a motorway mouth stand 15 m apart): the batter only ever
// raises the ground, so the later portal must not pull down a point the earlier one has raised. At the Uetlibergtunnel's west mouth
// portal 44's batter (127.64) overwrote portal 41's (130.62) at the points both had graded, and the ground beside portal 41's wing
// stepped 1.62 m within one metre.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gradeTile } from '../poc/webgpu-zuerich/js/zuerich-portal-batter.js';

const tile = () => ({ hdr: { x0: 0, z0: 0, step: 4, w: 2, h: 2 }, data: new Float32Array([1, 1, 1, 1]) });

test('gradeTile_twoPortalsGradeTheSamePoint_theHigherBatterStands', () => {
  const heights = tile();
  gradeTile(heights, [{ batter: [[0, 0, 5], [4, 0, 6]] }, { batter: [[0, 0, 3], [4, 0, 7]] }]);
  assert.deepEqual([...heights.data], [5, 7, 1, 1]);
});

test('gradeTile_theLaterPortalHigher_isUnchanged', () => {
  const heights = tile();
  gradeTile(heights, [{ batter: [[0, 0, 3]] }, { batter: [[0, 0, 5]] }]);
  assert.deepEqual([...heights.data], [5, 1, 1, 1]);
});

test('gradeTile_railBedStillWinsOverTheHigherBatter', () => {
  const heights = tile();
  gradeTile(heights, [{ batter: [[0, 0, 5]] }, { batter: [[0, 0, 3]] }], [[0, 0, 2]]);
  assert.deepEqual([...heights.data], [2, 1, 1, 1]);
});
