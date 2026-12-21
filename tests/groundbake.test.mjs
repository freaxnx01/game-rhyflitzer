// #2200: the GPB1 ground bake codec (groundbake.js) round-trips exactly, finds its cells by position and by number,
// and groundSampler (groundpatches.js) is game.js's old groundInto height/bed/wood logic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeGroundBake, decodeGroundBake, groundBakeKey, groundCellFinder, BED, WOOD, GROUND_BAKE_VERSION } from '../groundbake.js';
import { groundSampler } from '../groundpatches.js';

const plane = { nx: 2, nz: 1, flags: Uint8Array.from([0, BED, WOOD, BED, 0, 0]), bedY: Float32Array.from([1.25, -3.5]) };
const cells = [
  { i: 1, j: 0, n: 1, flags: Uint8Array.from([0, 0, BED, WOOD]), bedY: Float32Array.from([Math.fround(2.1)]) },
  { i: 0, j: 1, n: 2, flags: Uint8Array.from([BED, BED, 0, 0, 0, 0, 0, 0, WOOD]), bedY: Float32Array.from([7, 8]) },
];
const streams = [{ index: 3, hl: [1.0000001, 2.5], hr: [Math.PI, -1e-9] }, { index: 0, hl: [5], hr: [6] }];
const encode = () => encodeGroundBake({ key: groundBakeKey('abc'), profile: 'light', plane, cells, streams });

test('groundbake: encode -> decode round-trips flags, bed heights and float64 stream heights exactly', () => {
  const d = decodeGroundBake(encode());
  assert.equal(d.header.key, `abc-g${GROUND_BAKE_VERSION}`);
  assert.deepEqual(Array.from(d.plane.flags), Array.from(plane.flags));
  assert.deepEqual(Array.from(d.plane.bedY), Array.from(plane.bedY));
  assert.equal(d.cells.count, 2);
  cells.forEach((c, k) => {
    const nv = (c.n + 1) ** 2;
    assert.deepEqual(Array.from(d.flags.subarray(d.cells.flagAt[k], d.cells.flagAt[k] + nv)), Array.from(c.flags));
    assert.deepEqual(Array.from(d.bedY.subarray(d.cells.bedAt[k], d.cells.bedAt[k] + c.bedY.length)), Array.from(c.bedY));
  });
  assert.deepEqual(d.streams.get(3), { hl: streams[0].hl, hr: streams[0].hr });
  assert.deepEqual(d.streams.get(0), { hl: [5], hr: [6] });
});

test('groundbake: a truncated or foreign buffer throws instead of decoding garbage', () => {
  const u8 = encode();
  assert.throws(() => decodeGroundBake(u8.subarray(0, u8.length - 1)), /body length/);
  const bad = u8.slice(); bad[0] = 0x58;
  assert.throws(() => decodeGroundBake(bad), /magic/);
});

test('groundbake: encode refuses bed heights that do not match the bed flags', () => {
  assert.throws(() => encodeGroundBake({ key: 'k', profile: 'light', plane: { ...plane, bedY: Float32Array.from([1]) }, cells, streams }), /bed height count/);
});

test('groundCellFinder: the stage order first, any other cell by its number, a missing one -1', () => {
  const find = groundCellFinder(decodeGroundBake(encode()));
  assert.equal(find(1, 0, 1, 0), 0);
  assert.equal(find(0, 1, 2, 1), 1);
  assert.equal(find(1, 0, 1, 7), 0);   // out of order: found by number
  assert.equal(find(1, 0, 2, 0), -1);  // the same cell at another density is not it
  assert.equal(find(5, 5, 1, 0), -1);  // outside the grid
});

test('groundSampler: the bed below open water, the terrain (and the wood flag) elsewhere, the abutment keeps the terrain', () => {
  const deps = { terrainH: (x) => 10 + x, riverDist: (x) => (x < 0 ? -4 : 5), openWaterAt: () => 9, bedDepth: (rd) => -rd * 0.3,
    abutmentAt: (x) => x === -2, forestInside: (x) => x > 3 };
  const s = groundSampler(deps), o = { h: 0, flags: 0 };
  s(-1, 0, o); assert.deepEqual(o, { h: Math.min(9, 9 - 1.2), flags: BED });
  s(-2, 0, o); assert.deepEqual(o, { h: 8, flags: 0 });
  s(1, 0, o); assert.deepEqual(o, { h: 11, flags: 0 });
  s(4, 0, o); assert.deepEqual(o, { h: 14, flags: WOOD });
});
