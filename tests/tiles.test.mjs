// #2200 (fps on the Tab A8): a whole-map role mesh split into square tiles, so the frustum and the fog cull can skip what is
// out of sight -- every triangle lands in exactly one tile, by its centroid, with its corners' attributes unchanged
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitTiles, createTopologyKeeper } from '../tiles.js';

// a strip of 4 quads along x from 0 to 40 (each 10 m), indexed: 10 vertices, 8 triangles; colour = vertex number
function strip() {
  const pos = [], col = [], idx = [];
  for (let i = 0; i <= 4; i++) { pos.push(i * 10, 0, 0, i * 10, 0, 10); col.push(2 * i, 0, 0, 2 * i + 1, 0, 0); }
  for (let i = 0; i < 4; i++) { const a = 2 * i, b = a + 1, c = a + 2, d = a + 3; idx.push(a, b, c, b, d, c); }
  return { position: new Float32Array(pos), index: new Uint32Array(idx), attrs: { color: { array: new Uint8Array(col), itemSize: 3 } } };
}
const tri = (t, k) => { const ix = t.index ? [t.index[3 * k], t.index[3 * k + 1], t.index[3 * k + 2]] : [3 * k, 3 * k + 1, 3 * k + 2]; return ix.map((v) => [t.position[3 * v], t.position[3 * v + 2], t.attrs.color[3 * v]]); };

test('splitTiles_IndexedStrip_EveryTriangleInTheTileOfItsCentroid', () => {
  const tiles = splitTiles(strip(), 20);
  assert.deepEqual(tiles.map((t) => t.key).sort(), ['0,0', '1,0']);
  const n = tiles.reduce((s, t) => s + t.index.length / 3, 0);
  assert.equal(n, 8);
  for (const t of tiles) for (let k = 0; k < t.index.length / 3; k++) {
    const c = tri(t, k), cx = (c[0][0] + c[1][0] + c[2][0]) / 3;
    assert.equal(Math.floor(cx / 20), Number(t.key.split(',')[0]));
  }
});

test('splitTiles_IndexedStrip_KeepsEachCornersAttributes', () => {
  const tiles = splitTiles(strip(), 20);
  for (const t of tiles) for (let k = 0; k < t.index.length / 3; k++) for (const [x, z, c] of tri(t, k)) assert.equal(c, (x / 10) * 2 + (z ? 1 : 0));
});

test('splitTiles_IndexedStrip_ATileOnlyStoresTheVerticesItUses', () => {
  const tiles = splitTiles(strip(), 20);
  for (const t of tiles) assert.equal(t.position.length / 3, 6);   // three columns of two vertices each, the border column in both
});

test('splitTiles_NonIndexed_CopiesWholeTriangles', () => {
  const s = strip(), flat = { position: new Float32Array(s.index.length * 3), index: null, attrs: { color: { array: new Uint8Array(s.index.length * 3), itemSize: 3 } } };
  s.index.forEach((v, i) => { flat.position.set(s.position.subarray(3 * v, 3 * v + 3), 3 * i); flat.attrs.color.array.set(s.attrs.color.array.subarray(3 * v, 3 * v + 3), 3 * i); });
  const tiles = splitTiles(flat, 20);
  assert.equal(tiles.reduce((n, t) => n + t.position.length / 9, 0), 8);
  assert.ok(tiles.every((t) => t.index === null));
  for (const t of tiles) for (let k = 0; k < t.position.length / 9; k++) for (const [x, z, c] of tri(t, k)) assert.equal(c, (x / 10) * 2 + (z ? 1 : 0));
});

test('splitTiles_KeepsTheArrayTypes', () => {
  const [t] = splitTiles(strip(), 1000);
  assert.ok(t.position instanceof Float32Array && t.attrs.color instanceof Uint8Array && t.index instanceof Uint32Array);
});

// #2438: the wireframe needs a tile's index (or, without one, its positions) that light drops after upload
const attr = (array) => ({ array });
const geoOf = (g) => ({ index: g.index ? attr(g.index) : null, attributes: { position: attr(g.position) } });
function tiledRole(keeper, src) {
  const tiles = splitTiles(src, 20).map(geoOf);
  keeper.add(geoOf(src), tiles);
  return tiles;
}
const flatStrip = () => { const s = strip(), position = new Float32Array(s.index.length * 3); s.index.forEach((v, i) => position.set(s.position.subarray(3 * v, 3 * v + 3), 3 * i)); return { position, index: null, attrs: {} }; };

test('topologyKeeper_NotHeld_UploadDropsTheArray', () => {
  const k = createTopologyKeeper(20), [t] = tiledRole(k, strip());
  k.uploaded.call(t.index);
  assert.equal(t.index.array, null);
});

test('topologyKeeper_Hold_BringsDroppedIndexesBack', () => {
  const k = createTopologyKeeper(20), tiles = tiledRole(k, strip()), before = tiles.map((t) => [...t.index.array]);
  for (const t of tiles) k.uploaded.call(t.index);
  k.hold();
  assert.deepEqual(tiles.map((t) => [...t.index.array]), before);
});

test('topologyKeeper_HoldNonIndexed_BringsPositionsBack', () => {
  const k = createTopologyKeeper(20), tiles = tiledRole(k, flatStrip()), before = tiles.map((t) => [...t.attributes.position.array]);
  for (const t of tiles) k.uploaded.call(t.attributes.position);
  k.hold();
  assert.deepEqual(tiles.map((t) => [...t.attributes.position.array]), before);
});

test('topologyKeeper_UploadWhileHeld_KeepsTheArrayUntilRelease', () => {
  const k = createTopologyKeeper(20), [t] = tiledRole(k, strip());
  k.hold();
  k.uploaded.call(t.index);
  assert.ok(t.index.array);
  k.release();
  assert.equal(t.index.array, null);
});

test('topologyKeeper_Release_LeavesATileThatWasNeverUploaded', () => {
  const k = createTopologyKeeper(20), [seen, unseen] = tiledRole(k, strip());
  k.uploaded.call(seen.index);
  k.hold();
  k.release();
  assert.equal(seen.index.array, null);
  assert.ok(unseen.index.array);   // its first normal draw still has to upload it
});
