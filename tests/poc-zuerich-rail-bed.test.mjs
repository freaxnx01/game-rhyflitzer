// PoC Zürich (#2503): the rule that lowers the ground beside a rail track (zuerich-rail-bed.js), over a hand-made hillside.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groundOverSeat, RAIL_BED, railBedPoints } from '../poc/webgpu-zuerich/js/zuerich-rail-bed.js';
import { gradeTile } from '../poc/webgpu-zuerich/js/zuerich-portal-batter.js';
import { KEEP } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';

// a track along x at z = 20 with its seat at 10; the ground climbs 1.2 m per m on the +z side from 1 m beside the centre line
const track = (over = {}) => {
  const pts = Array.from({ length: 21 }, (_, i) => [i * 2, over.z ?? 20]);
  return { index: 7, pts, ys: pts.map(() => 10), raised: pts.map(() => false), hidden: pts.map(() => false), ...over };
};
const hillside = (x, z) => 10 + Math.max(0, z - 21) * 1.2 + (z > 20 ? 0.5 : 0);

const LATTICE = { x0: 0, z0: 0, step: 4 };
const flat = () => 10;
const heightOf = (points, x, z) => points.find((p) => p[0] === x && p[1] === z)?.[2] ?? null;

test('groundOverSeat_bankOnOneSide_givesTheHigherSleeperEnd', () => {
  const over = groundOverSeat(track(), 5, hillside);
  assert.equal(over.centre, 0);
  assert.ok(Math.abs(over.sleeper - 0.86) < 1e-9, JSON.stringify(over));
});

test('groundOverSeat_unknownGround_isNull', () => {
  assert.equal(groundOverSeat(track(), 5, () => null), null);
  assert.equal(groundOverSeat(track(), 5, () => NaN), null);
});
test('railBedPoints_flatGround_lowersNothing', () => {
  assert.deepEqual(railBedPoints([track()], [], flat, LATTICE), []);
});

test('railBedPoints_hillside_lowersToALevelStripAndABank', () => {
  const points = railBedPoints([track()], [], hillside, LATTICE);
  // z = 24 is 4 m beside the centre line: 1 m past the strip, so 1 m of bank over the sunk seat; z = 28 is 5 m past it
  assert.equal(heightOf(points, 20, 24), 10 - RAIL_BED.sink + 1);
  assert.equal(heightOf(points, 20, 28), 10 - RAIL_BED.sink + 5);
  assert.equal(heightOf(points, 20, 16), null, 'the valley side is not touched');
  assert.ok(points.every(([x, z, y]) => y < hillside(x, z)), 'only ever lowered');
});

test('railBedPoints_hiddenTrack_lowersNothing', () => {
  assert.deepEqual(railBedPoints([track({ hidden: Array(21).fill(true) })], [], hillside, LATTICE), []);
});

test('railBedPoints_raisedTrackBesideABank_isTreatedToo', () => {
  // a slab over a dip can still run into the bank beside it (the left track at the Hirschengrabentunnel)
  const points = railBedPoints([track({ raised: Array(21).fill(true) })], [], hillside, LATTICE);
  assert.equal(heightOf(points, 20, 24), 10 - RAIL_BED.sink + 1);
});

test('railBedPoints_streetOnTheBank_keepsItsGround', () => {
  const street = { cls: 'residential', w: 4, pts: [[0, 26], [40, 26]] };
  const points = railBedPoints([track()], [street], hillside, LATTICE);
  assert.equal(heightOf(points, 20, 24), null);
  assert.equal(heightOf(points, 20, 28), null);
  const path = { ...street, cls: 'footway' };
  assert.notEqual(heightOf(railBedPoints([track()], [path], hillside, LATTICE), 20, 24), null, 'a footway does not hold the bank');
});

test('railBedPoints_higherTrackBeside_keepsItsSupport', () => {
  const upper = track({ index: 8, z: 24, ys: Array(21).fill(15) });
  const points = railBedPoints([track(), upper], [], (x, z) => (z > 21 ? 15 : 10.5), LATTICE);
  assert.equal(heightOf(points, 20, 24), 15 - RAIL_BED.support);
});

test('railBedPoints_hillOverARailTube_staysHighEnoughToBeDrawn', () => {
  // the page cuts the ground away where it lies less than KEEP.rail over a rail tube's floor: a hill it draws must not sink under that
  const tunnel = { kind: 'rail', w: 5, portals: [true, true], pts: [[20, 20, 10], [80, 20, 10]] };
  const hill = (x) => (x > 20 ? 30 : 10);
  assert.ok(heightOf(railBedPoints([track()], [], hill, LATTICE), 32, 20) < 10, 'without the tunnel the hill is dug away');
  const points = railBedPoints([track()], [], hill, LATTICE, [tunnel]);
  assert.equal(heightOf(points, 32, 20), 10 + KEEP.rail + RAIL_BED.sink);
});

test('gradeTile_railBed_winsOverTheBatter', () => {
  const heights = { hdr: { x0: 0, z0: 0, step: 4, w: 2, h: 2 }, data: new Float32Array([1, 1, 1, 1]) };
  gradeTile(heights, [{ batter: [[0, 0, 5], [4, 0, 6]] }], [[4, 0, 2], [40, 40, 9]]);
  assert.deepEqual([...heights.data], [5, 2, 1, 1]);
});
