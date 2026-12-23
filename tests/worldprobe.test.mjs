import { test } from 'node:test';
import assert from 'node:assert/strict';
import { probeGrid, probeYs, probeValue, probeRow, bridgeRef, positionSums, arraySum, digestEntry, digestLabel, digestKey, digestAdd, digestOf } from '../worldprobe.js';

test('probeGrid: n x n cell centres over the terrain grid, row by row', () => {
  const pts = probeGrid({ x0: -100, z0: 20, GW: 400, GD: 200 }, 2);
  assert.deepEqual(pts, [[0, 70], [200, 70], [0, 170], [200, 170]]);
  assert.equal(probeGrid({ x0: 0, z0: 0, GW: 32, GD: 32 }).length, 32 * 32);
});

test('probeYs: no y, just above the ground, below it, and the sky', () => {
  assert.deepEqual(probeYs(10), [undefined, 10.5, 7, 1e4]);
});

test('probeValue: numbers rounded to 1e-6, infinities and NaN as strings, null kept', () => {
  assert.equal(probeValue(1.23456789), 1.234568);
  assert.equal(probeValue(-0.0000001), 0);
  assert.ok(Object.is(probeValue(-0.0000001), 0));
  assert.equal(probeValue(-Infinity), '-inf');
  assert.equal(probeValue(Infinity), 'inf');
  assert.equal(probeValue(NaN), 'nan');
  assert.equal(probeValue(null), null);
  assert.equal(probeValue(undefined), null);
  assert.equal(probeValue(true), true);
  assert.equal(probeValue('osm'), 'osm');
  assert.deepEqual(probeValue([1.0000004, -Infinity, null]), [1, '-inf', null]);
});

test('probeRow: every field through probeValue, key order kept', () => {
  const row = probeRow({ terrainH: 3.14159265, groundH: -Infinity, bridge: null, road: [1.5, 2.0000001] });
  assert.deepEqual(row, { terrainH: 3.141593, groundH: '-inf', bridge: null, road: [1.5, 2] });
  assert.deepEqual(Object.keys(row), ['terrainH', 'groundH', 'bridge', 'road']);
});

test('bridgeRef: the hit as [kind, index in its list, t], null without a hit', () => {
  const a = {}, b = {}, h = {}, f = {}, p = {};
  const lists = { osm: [a, b], hand: [h], future: [f] };
  assert.equal(bridgeRef(null, lists), null);
  assert.deepEqual(bridgeRef({ b, t: 12.3456789, osm: true }, lists), ['osm', 1, 12.345679]);
  assert.deepEqual(bridgeRef({ b: a, t: 0, osm: true, fill: true }, lists), ['osm-fill', 0, 0]);
  assert.deepEqual(bridgeRef({ b: h, t: 4 }, lists), ['hand', 0, 4]);
  assert.deepEqual(bridgeRef({ b: f, t: 2, pontoon: true, future: true }, lists), ['future', 0, 2]);
  assert.deepEqual(bridgeRef({ b: p, t: 1, pontoon: true }, lists), ['pontoon', -1, 1]);
});

test('positionSums: x, y, z summed over count items of an array with a stride', () => {
  assert.deepEqual(positionSums(new Float32Array([1, 2, 3, 4, 5, 6]), 3, 2), [5, 7, 9]);
  assert.deepEqual(positionSums(new Float32Array([1, 2, 3, 4]), 2, 2), [4, 6, 0]);
  assert.deepEqual(positionSums(new Float32Array([1, 2, 3, 9, 4, 5, 6, 9]), 4, 2), [5, 7, 9]);   // interleaved: stride 4
});

test('arraySum: every element of a typed array', () => {
  assert.equal(arraySum(new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 6, 7, 1])), 22);
  assert.equal(arraySum(new Float32Array(0)), 0);
});

test('digestEntry: [count, sx, sy, sz] rounded to 1e-3, an instance sum as a fifth value', () => {
  assert.deepEqual(digestEntry(2, [1.00049, 2.0006, -0.0001]), [2, 1, 2.001, 0]);
  assert.deepEqual(digestEntry(2, [1, 2, 3], 16.00001), [2, 1, 2, 3, 16]);
});

test('digestLabel: type and the object or material name', () => {
  assert.equal(digestLabel({ type: 'Mesh', name: 'car', material: { name: 'paint' } }), 'Mesh:car');
  assert.equal(digestLabel({ type: 'Mesh', name: '', material: { name: 'paint' } }), 'Mesh:paint');
  assert.equal(digestLabel({ type: 'Mesh', name: '', material: [{ name: 'a' }, { name: 'b' }] }), 'Mesh:a|b');
  assert.equal(digestLabel({ type: 'Points', name: '' }), 'Points:');
});

test('digestKey: the label path below the scene and the how-many-th object on that path', () => {
  const scene = { type: 'Scene', name: '', parent: null };
  const group = { type: 'Group', name: 'car', parent: scene };
  const body = { type: 'Mesh', name: 'body', parent: group };
  const seen = new Map();
  assert.equal(digestKey(seen, body), 'Group:car/Mesh:body#0');
  assert.equal(digestKey(seen, { type: 'Sprite', name: '', parent: scene }), 'Sprite:#0');
  assert.equal(digestKey(seen, { type: 'Sprite', name: '', parent: scene }), 'Sprite:#1');
  assert.equal(digestKey(seen, body), 'Group:car/Mesh:body#1');
});

test('digestKey: a light tile group (#2200) is left out of the path, so light keys its objects as before the grouping', () => {
  const scene = { type: 'Scene', name: '', parent: null };
  const tile = { type: 'Group', name: '', parent: scene, userData: { lightTile: true } };
  const seen = new Map();
  assert.equal(digestKey(seen, { type: 'InstancedMesh', name: 'crown', parent: tile, userData: {} }), 'InstancedMesh:crown#0');
  assert.equal(digestKey(seen, { type: 'InstancedMesh', name: 'crown', parent: scene, userData: {} }), 'InstancedMesh:crown#1');
});

test('digestAdd/digestOf: two position sums fold into one digestEntry, added before the milli rounding (#2338)', () => {
  const acc = digestAdd(digestAdd(null, 3, [1.0004, 2, 3]), 2, [0.0004, 1, 1]);
  assert.deepEqual(digestOf(acc), digestEntry(5, [1.0008, 3, 4]));
});

test('digestAdd/digestOf: an instance sum is folded the same way as the position sums', () => {
  const acc = digestAdd(digestAdd(null, 2, [1, 2, 3], 5), 2, [1, 2, 3], 7);
  assert.deepEqual(digestOf(acc), digestEntry(4, [2, 4, 6], 12));
});

test('digestAdd/digestOf: a single add equals digestEntry(n, s, i) directly', () => {
  assert.deepEqual(digestOf(digestAdd(null, 5, [1, 2, 3])), digestEntry(5, [1, 2, 3]));
  assert.deepEqual(digestOf(digestAdd(null, 5, [1, 2, 3], 9)), digestEntry(5, [1, 2, 3], 9));
});

test('digestKey: an object added earlier on another path does not renumber the rest (#1836: glTF cars arrive at any time)', () => {
  const scene = { type: 'Scene', name: '', parent: null }, sprite = { type: 'Sprite', name: '', parent: scene };
  const car = { type: 'Mesh', name: 'body_1', parent: { type: 'Group', name: '', parent: scene } };
  const before = new Map(), after = new Map();
  digestKey(before, sprite); const late = digestKey(before, sprite);
  digestKey(after, car); digestKey(after, sprite);
  assert.equal(digestKey(after, sprite), late);
});
