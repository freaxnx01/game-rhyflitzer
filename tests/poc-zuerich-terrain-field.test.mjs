// #1551: per-tile heights (ZTH1), the terrain field over loaded tiles with a coarse 20 m fallback, and the skirts that hide
// the seam between a detail tile and the coarse ground next to it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseMmh } from '../worlds.js';
import { heightAt } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import { terrainSurface, withSkirts } from '../poc/webgpu-zuerich/js/zuerich-terrain.js';
import { TILE, FIXTURE_GRID, tileBox, tileId } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';
import { encodeZth, parseZth, padHeader } from '../poc/webgpu-zuerich/js/zuerich-zth.js';
import {
  cutTerrain, createTerrainField, coarseSurface, skirtDepth,
} from '../poc/webgpu-zuerich/js/zuerich-terrain-field.js';

const terrain = parseMmh(fs.readFileSync(new URL('./fixtures/poc-zuerich/terrain.mmh', import.meta.url)));
const CM = 0.005 + 1e-4; // half a centimetre, plus float32 slack at ~400-600 m

// The fixture's 20 m grid: every fifth 4 m sample.
function everyFifth(t) {
  const w = (t.hdr.w - 1) / 5 + 1;
  const h = (t.hdr.h - 1) / 5 + 1;
  const data = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) data[j * w + i] = t.data[j * 5 * t.hdr.w + i * 5];
  return { hdr: { w, h, step: t.hdr.step * 5, x0: t.hdr.x0, z0: t.hdr.z0 }, data };
}
const coarse = everyFifth(terrain);

// The coarse ground as drawn: the same two triangles per cell as the coarse mesh (#1541: queried ground = drawn ground).
const coarseGround = (x, z) => heightAt(coarse, x, z);

// Plain bilinear on the coarse grid, only to show the field does NOT use it.
function bilinear(c, x, z) {
  const { w, h, step, x0, z0 } = c.hdr;
  const gx = Math.min(Math.max((x - x0) / step, 0), w - 1);
  const gz = Math.min(Math.max((z - z0) / step, 0), h - 1);
  const i = Math.min(Math.floor(gx), w - 2);
  const j = Math.min(Math.floor(gz), h - 2);
  const u = gx - i;
  const v = gz - j;
  const at = (a, b) => c.data[b * w + a];
  return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
}

// The height of the drawn coarse mesh at (x, z), read from coarseSurface's own positions and indices: the triangle whose
// xz projection holds the point, interpolated barycentrically.
function meshHeight(surface, x, z) {
  const p = (v) => surface.positions.subarray(v * 3, v * 3 + 3);
  for (let k = 0; k < surface.indices.length; k += 3) {
    const [a, b, c] = [p(surface.indices[k]), p(surface.indices[k + 1]), p(surface.indices[k + 2])];
    const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
    const l1 = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det;
    const l2 = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det;
    const l3 = 1 - l1 - l2;
    if (l1 >= -1e-9 && l2 >= -1e-9 && l3 >= -1e-9) return l1 * a[1] + l2 * b[1] + l3 * c[1];
  }
  return null;
}

// A tile's heights as the tiler ships them: cut, encoded, parsed.
function shipped(i, j) {
  const cut = cutTerrain(terrain, tileBox(i, j, FIXTURE_GRID));
  return parseZth(encodeZth(cut.hdr, cut.data));
}

test('cutTerrain_580mTile_146x146', () => {
  const cut = cutTerrain(terrain, tileBox(1, 1, FIXTURE_GRID));
  assert.deepEqual(cut.hdr, { w: 146, h: 146, step: 4, x0: -580, z0: -580 });
  assert.equal(cut.data.length, 146 * 146);
  assert.equal(cut.data[0], terrain.data[145 * 581 + 145]);
});

test('heightAt_onEdge_sameFromBothTiles', () => {
  const west = shipped(1, 1);
  const east = shipped(2, 1);
  const field = createTerrainField(coarse, FIXTURE_GRID);
  field.addTile(tileId(1, 1), west);
  field.addTile(tileId(2, 1), east);
  for (let k = 0; k < 100; k++) {
    const z = -580 + (580 * k) / 99 + (k % 2 ? 0.37 : 0);
    const zc = Math.min(z, 0);
    const want = heightAt(terrain, 0, zc);
    assert.ok(Math.abs(heightAt(west, 0, zc) - want) <= CM, `west at z ${zc}`);
    assert.ok(Math.abs(heightAt(east, 0, zc) - want) <= CM, `east at z ${zc}`);
    assert.ok(Math.abs(field.heightAt(0, zc) - want) <= CM, `field at z ${zc}`);
  }
});

test('heightAt_onEdge_onlyWestLoaded_usesDetail', () => {
  const field = createTerrainField(coarse, FIXTURE_GRID);
  field.addTile(tileId(1, 1), shipped(1, 1));
  for (let k = 0; k < 50; k++) {
    const z = -575 + k * 11.3;
    const detail = field.detailAt(0, z);
    assert.notEqual(detail, null, `edge z ${z}`);
    assert.ok(Math.abs(detail - heightAt(terrain, 0, z)) <= CM, `edge z ${z}`);
    assert.ok(field.hasDetail(0, z));
    assert.equal(field.detailAt(1, z), null, `1 m east, z ${z}`);
    assert.equal(field.hasDetail(1, z), false);
    assert.ok(Math.abs(field.heightAt(1, z) - coarseGround(1, z)) < 1e-4, `coarse 1 m east, z ${z}`);
  }
  field.removeTile(tileId(1, 1));
  assert.equal(field.detailAt(-300, -300), null);
});

test('heightAt_unloaded_fallsBackToCoarse', () => {
  const field = createTerrainField(coarse, FIXTURE_GRID);
  for (let k = 0; k < 200; k++) {
    const x = -1160 + ((k * 37.7) % 2320);
    const z = -1160 + ((k * 53.1) % 2320);
    assert.equal(field.detailAt(x, z), null);
    assert.ok(Math.abs(field.heightAt(x, z) - coarseGround(x, z)) < 1e-4, `(${x}, ${z})`);
  }
});

test('heightAt_offGrid_matchesDrawnCoarseTriangle', () => {
  const field = createTerrainField(coarse, FIXTURE_GRID);
  const box = tileBox(1, 1, FIXTURE_GRID);
  const surface = coarseSurface(coarse, box);
  let unlikeBilinear = 0;
  for (let k = 0; k < 60; k++) {
    const x = box.x0 + 3.1 + ((k * 47.3) % 570);
    const z = box.z0 + 2.7 + ((k * 71.9) % 570);
    const drawn = meshHeight(surface, x, z);
    assert.notEqual(drawn, null, `(${x}, ${z}) on the mesh`);
    assert.ok(Math.abs(field.heightAt(x, z) - drawn) < 1e-3, `(${x}, ${z}): field ${field.heightAt(x, z)} vs drawn ${drawn}`);
    if (Math.abs(bilinear(coarse, x, z) - drawn) > 0.01) unlikeBilinear++;
  }
  assert.ok(unlikeBilinear > 10, `bilinear differs from the drawn mesh at ${unlikeBilinear} of 60 points`);
});

test('zth_neighbourEdges_bitIdentical', () => {
  // Synthetic: the same 441.125 on the shared column, but different tile minima (and so different offsets).
  const west = parseZth(encodeZth({ w: 2, h: 2, step: 4, x0: 0, z0: 0 }, new Float32Array([400.37, 441.125, 400.37, 441.125])));
  const east = parseZth(encodeZth({ w: 2, h: 2, step: 4, x0: 4, z0: 0 }, new Float32Array([441.125, 400, 441.125, 400])));
  assert.equal(west.data[1], east.data[0]);
  assert.equal(west.data[3], east.data[2]);
  // The fixture: every shared edge line between neighbouring tiles is bit-identical after encode -> parse.
  const tiles = new Map();
  const get = (i, j) => tiles.get(`${i}_${j}`) ?? tiles.set(`${i}_${j}`, shipped(i, j)).get(`${i}_${j}`);
  for (let j = 0; j < 4; j++) {
    for (let i = 0; i < 4; i++) {
      const a = get(i, j);
      const { w, h } = a.hdr;
      if (i < 3) {
        const b = get(i + 1, j);
        for (let r = 0; r < h; r++) assert.equal(a.data[r * w + w - 1], b.data[r * w], `${i}_${j}|${i + 1}_${j} row ${r}`);
      }
      if (j < 3) {
        const b = get(i, j + 1);
        for (let c = 0; c < w; c++) assert.equal(a.data[(h - 1) * w + c], b.data[c], `${i}_${j}/${i}_${j + 1} col ${c}`);
      }
    }
  }
});

test('zth_samplesLittleEndian', () => {
  const buf = encodeZth({ w: 2, h: 2, step: 4, x0: 0, z0: 0 }, new Float32Array([100, 100.01, 102.56, 100]));
  const n = new DataView(buf).getUint32(4, true);
  const view = new DataView(buf, 8 + n);
  assert.deepEqual([0, 1, 2, 3].map(k => view.getUint16(k * 2, true)), [0, 1, 256, 0]);
  assert.deepEqual(Array.from(new Uint8Array(buf, 8 + n + 4, 2)), [0, 1]);
});

test('zth_roundTrip_within5mm', () => {
  const buf = encodeZth(terrain.hdr, terrain.data);
  assert.ok(buf instanceof ArrayBuffer);
  const back = parseZth(buf);
  for (const key of ['w', 'h', 'step', 'x0', 'z0']) assert.equal(back.hdr[key], terrain.hdr[key], key);
  assert.ok(Number.isFinite(back.hdr.off));
  assert.ok(back.data instanceof Float32Array);
  assert.equal(back.data.length, terrain.data.length);
  let worst = 0;
  for (let k = 0; k < terrain.data.length; k++) worst = Math.max(worst, Math.abs(back.data[k] - terrain.data[k]));
  assert.ok(worst <= CM, `worst ${worst}`);
  // A Node Buffer that is a view into a larger pool parses too.
  const pooled = Buffer.concat([Buffer.alloc(3), Buffer.from(buf)]).subarray(3);
  assert.equal(parseZth(pooled).data[123], back.data[123]);
});

test('zth_samplesTwoByteAligned', () => {
  for (let n = 1; n <= 8; n++) {
    const padded = padHeader('x'.repeat(n));
    assert.ok(padded.length >= n && padded.startsWith('x'.repeat(n)));
    assert.equal(padded.trimEnd(), 'x'.repeat(n));
    assert.equal((8 + padded.length) % 2, 0, `raw ${n}`);
    assert.equal(padded.length % 4, 0, `raw ${n}`);
  }
  // Real headers of eight successive lengths: the samples start 2-byte aligned and parse.
  const data = new Float32Array([400, 401.23, 402.5, 399.99]);
  for (let digits = 1; digits <= 8; digits++) {
    const buf = encodeZth({ w: 2, h: 2, step: 4, x0: Number('1'.repeat(digits)), z0: 0 }, data);
    const headerLength = new DataView(buf).getUint32(4, true);
    assert.equal((8 + headerLength) % 2, 0, `digits ${digits}`);
    assert.equal(buf.byteLength, 8 + headerLength + 4 * 2);
    assert.ok(Math.abs(parseZth(buf).data[1] - 401.23) <= CM);
  }
});

test('zth_refusesBadMagicOrLength', () => {
  const buf = encodeZth({ w: 2, h: 2, step: 4, x0: 0, z0: 0 }, new Float32Array([1, 2, 3, 4]));
  const badMagic = new Uint8Array(buf.slice(0));
  badMagic[0] = 'M'.charCodeAt(0);
  assert.throws(() => parseZth(badMagic.buffer), /zth/i);
  assert.throws(() => parseZth(buf.slice(0, buf.byteLength - 2)), /zth/i);
  const longer = new Uint8Array(buf.byteLength + 2);
  longer.set(new Uint8Array(buf));
  assert.throws(() => parseZth(longer.buffer), /zth/i);
  const badHeaderLength = new Uint8Array(buf.slice(0));
  new DataView(badHeaderLength.buffer).setUint32(4, 1e6, true);
  assert.throws(() => parseZth(badHeaderLength.buffer), /zth/i);
  assert.throws(() => parseZth(new ArrayBuffer(4)), /zth/i);
});

test('withSkirts_addsDownwardRing', () => {
  const box = { x0: -100, x1: 0, z0: -60, z1: 0 };
  const surface = terrainSurface(terrain, box);
  const columns = surface.xs.length;
  const rows = surface.zs.length;
  const n = surface.positions.length / 3;
  const depth = 3.25;
  const skirted = withSkirts(surface, columns, rows, depth);
  assert.equal(skirted.positions.length / 3, n + 2 * (columns + rows));
  assert.equal(skirted.indices.length, surface.indices.length + 12 * (columns + rows - 2));
  assert.deepEqual(Array.from(skirted.positions.subarray(0, n * 3)), Array.from(surface.positions));
  assert.deepEqual(Array.from(skirted.indices.subarray(0, surface.indices.length)), Array.from(surface.indices));
  const top = new Map();
  for (let v = 0; v < n; v++) {
    const [x, y, z] = surface.positions.subarray(v * 3, v * 3 + 3);
    if (x === box.x0 || x === box.x1 || z === box.z0 || z === box.z1) top.set(`${x},${z}`, y);
  }
  const corners = new Map();
  for (let v = n; v < skirted.positions.length / 3; v++) {
    const [x, y, z] = skirted.positions.subarray(v * 3, v * 3 + 3);
    const key = `${x},${z}`;
    assert.ok(top.has(key), `skirt vertex ${key} sits under a perimeter vertex`);
    assert.ok(Math.abs(y - (top.get(key) - depth)) < 1e-4, `skirt vertex ${key}`);
    corners.set(key, (corners.get(key) || 0) + 1);
  }
  for (const x of [box.x0, box.x1]) for (const z of [box.z0, box.z1]) assert.equal(corners.get(`${x},${z}`), 2);
  for (let k = surface.indices.length; k < skirted.indices.length; k++) {
    assert.ok(skirted.indices[k] < skirted.positions.length / 3);
  }
  // Every skirt triangle stands vertical and faces out of the box.
  const p = (v) => skirted.positions.subarray(v * 3, v * 3 + 3);
  const mid = [(box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2];
  for (let k = surface.indices.length; k < skirted.indices.length; k += 3) {
    const [a, b, c] = [p(skirted.indices[k]), p(skirted.indices[k + 1]), p(skirted.indices[k + 2])];
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const normal = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const out = [a[0] - mid[0], a[2] - mid[1]];
    assert.ok(normal[0] * out[0] + normal[2] * out[1] > 0, `triangle ${k / 3} faces out`);
  }
});

test('skirtDepth_coversCoarseDifference', () => {
  const box = tileBox(1, 1, FIXTURE_GRID);
  const tile = shipped(1, 1);
  const depth = skirtDepth(tile, coarse, box);
  let worst = 0;
  for (let s = 0; s <= 580; s += 4) {
    for (const [x, z] of [[box.x0 + s, box.z0], [box.x0 + s, box.z1], [box.x0, box.z0 + s], [box.x1, box.z0 + s]]) {
      worst = Math.max(worst, Math.abs(heightAt(tile, x, z) - coarseGround(x, z)));
    }
  }
  assert.ok(depth >= worst + 0.5 - 1e-6, `depth ${depth} vs worst ${worst}`);
  assert.ok(depth < 20, `depth ${depth}`);
});

test('coarseSurface_500mTile_26x26', () => {
  const w = 426;
  const h = 326;
  const data = new Float32Array(w * h).map((_, k) => 400 + (k % w) * 0.1 + Math.floor(k / w) * 0.05);
  const frameCoarse = { hdr: { w, h, step: 20, x0: TILE.x0, z0: TILE.z0 }, data };
  const box = tileBox(8, 5);
  const surface = coarseSurface(frameCoarse, box);
  assert.equal(surface.positions.length / 3, 676);
  assert.equal(surface.indices.length, 25 * 25 * 6);
  const [x, y, z] = surface.positions.subarray(0, 3);
  assert.deepEqual([x, z], [box.x0, box.z0]);
  const i = (box.x0 - TILE.x0) / 20;
  const j = (box.z0 - TILE.z0) / 20;
  assert.ok(Math.abs(y - data[j * w + i]) < 1e-4);
});
