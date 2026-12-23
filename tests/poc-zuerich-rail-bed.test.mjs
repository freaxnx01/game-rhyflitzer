// PoC Zürich (#2503): the rule that lowers the ground beside a rail track (zuerich-rail-bed.js), over a hand-made hillside.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groundOverSeat } from '../poc/webgpu-zuerich/js/zuerich-rail-bed.js';

// a track along x at z = 20 with its seat at 10; the ground climbs 1.2 m per m on the +z side from 1 m beside the centre line
const track = (over = {}) => {
  const pts = Array.from({ length: 21 }, (_, i) => [i * 2, over.z ?? 20]);
  return { index: 7, pts, ys: pts.map(() => 10), raised: pts.map(() => false), hidden: pts.map(() => false), ...over };
};
const hillside = (x, z) => 10 + Math.max(0, z - 21) * 1.2 + (z > 20 ? 0.5 : 0);

test('groundOverSeat_bankOnOneSide_givesTheHigherSleeperEnd', () => {
  const over = groundOverSeat(track(), 5, hillside);
  assert.equal(over.centre, 0);
  assert.ok(Math.abs(over.sleeper - 0.86) < 1e-9, JSON.stringify(over));
});

test('groundOverSeat_unknownGround_isNull', () => {
  assert.equal(groundOverSeat(track(), 5, () => null), null);
  assert.equal(groundOverSeat(track(), 5, () => NaN), null);
});