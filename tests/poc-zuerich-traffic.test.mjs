// #1578: the traffic document of the Zürich PoC -- parsed, validated and cut by tile.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTraffic, bucketTraffic, setsById, EMPTY_TRAFFIC } from '../poc/webgpu-zuerich/js/zuerich-traffic.js';
import { FIXTURE_GRID } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';

const DOC = {
  format: 'TRF1',
  junctions: [[-1000, -1000, 4.8], [0, 0, 5]],
  sets: [[7, -1000, -1000, 0], [8, 100, 100, 1]],
  heads: [[7, -990, -1000, 0, 0, 0, 0], [7, -1000, -990, 1.57, 1, 0, 1], [8, 100, 100, 3.1, 0, 1, 0]],
  stopLines: [[-985, -1000, 3.14, 4.5]]
};

test('parseTraffic_badDocument_isEmpty', () => {
  for (const bad of [undefined, null, {}, 5, 'x', { sets: 'no', heads: 3, stopLines: {}, junctions: false }]) {
    const parsed = parseTraffic(bad);
    assert.deepEqual([parsed.sets, parsed.heads, parsed.stopLines, parsed.junctions], [[], [], [], []]);
  }
  assert.equal(parseTraffic(undefined), EMPTY_TRAFFIC);
});

test('parseTraffic_readsTheRows', () => {
  const parsed = parseTraffic(DOC);
  assert.deepEqual(parsed.sets[0], { id: 7, x: -1000, z: -1000, kind: 0, group: 7 });
  assert.deepEqual(parsed.heads[1], { set: 7, x: -1000, z: -990, th: 1.57, axis: 1, ped: false, deck: true });
  assert.equal(parsed.heads[2].ped, true);
  assert.deepEqual(parsed.stopLines[0], { x: -985, z: -1000, th: 3.14, w: 4.5 });
  assert.deepEqual(parsed.junctions[1], { x: 0, z: 0, r: 5 });
  assert.equal(setsById(parsed).get(8).kind, 1);
});

test('parseTraffic_dropsBrokenEntries', () => {
  const parsed = parseTraffic({
    sets: [[1, 0, 0, 0], [2, NaN, 0, 0], [3, 0, 0, 5], 'x', [4, 0]],
    heads: [[1, 0, 0, 0, 0, 0, 0], [9, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 2, 0, 0], [1, Infinity, 0, 0, 0, 0, 0], [1, 0, 0]],
    stopLines: [[0, 0, 0, 4], [0, 0, 0, 0], [0, 0, 'a', 4]], junctions: [[0, 0, 5], [0, 0, -1], [0, 0, NaN]]
  });
  assert.deepEqual(parsed.sets.map((set) => set.id), [1]);
  assert.equal(parsed.heads.length, 1);
  assert.equal(parsed.stopLines.length, 1);
  assert.equal(parsed.junctions.length, 1);
});

test('bucketTraffic_putsEachEntryInItsTile', () => {
  const buckets = bucketTraffic(parseTraffic(DOC), FIXTURE_GRID);
  const near = buckets.get('0_0');
  assert.equal(near.heads.length, 2);
  assert.equal(near.discs.length, 1);
  assert.equal(near.stopLines.length, 1);
  assert.equal(buckets.get('2_2').heads.length, 1);
  assert.equal(buckets.get('2_2').discs.length, 1);   // the disc at (0, 0)
  assert.equal(buckets.get('1_1'), undefined);
});

test('bucketTraffic_outsideGrid_isDropped', () => {
  const parsed = parseTraffic({ sets: [[1, 9999, 9999, 0]], heads: [[1, 9999, 9999, 0, 0, 0, 0]], stopLines: [[9999, 9999, 0, 4]], junctions: [[9999, 9999, 5]] });
  assert.equal(bucketTraffic(parsed, FIXTURE_GRID).size, 0);
});
