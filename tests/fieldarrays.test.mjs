// #2200: the ground stage's fast field path must be bit-identical to the one it replaces -- fieldArrays against
// game.js's fieldGeo(drapedFrom(...).draped) (weldTris, fieldUV, Float32BufferAttribute, three's computeVertexNormals,
// ported here independently), bandsMiss against splitByBands, subdivideTris against its array-per-triangle original.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drapedFrom, ringCentroid, fieldArrays, bandsMiss, fieldTopology, liftField } from '../fielddrape.js';
import { weldTris, fieldUV, splitByBands, subdivideTris } from '../world.js';
import { triangulateRing } from '../triangulate.js';

// three r187 BufferGeometry.computeVertexNormals, indexed branch: each corner reads the accumulated normal back from
// the Float32 attribute, adds the face normal and stores it again; then Vector3.normalize per vertex
function referenceNormals(position, index) {
  const normal = new Float32Array(position.length);
  for (let t = 0; t < index.length; t += 3) {
    const [vA, vB, vC] = [index[t], index[t + 1], index[t + 2]];
    const p = (v) => [position[v * 3], position[v * 3 + 1], position[v * 3 + 2]];
    const [A, B, C] = [p(vA), p(vB), p(vC)];
    const cb = [C[0] - B[0], C[1] - B[1], C[2] - B[2]], ab = [A[0] - B[0], A[1] - B[1], A[2] - B[2]];
    const n = [cb[1] * ab[2] - cb[2] * ab[1], cb[2] * ab[0] - cb[0] * ab[2], cb[0] * ab[1] - cb[1] * ab[0]];
    const sums = [vA, vB, vC].map((v) => [normal[v * 3] + n[0], normal[v * 3 + 1] + n[1], normal[v * 3 + 2] + n[2]]);
    [vA, vB, vC].forEach((v, k) => { normal[v * 3] = sums[k][0]; normal[v * 3 + 1] = sums[k][1]; normal[v * 3 + 2] = sums[k][2]; });
  }
  for (let v = 0; v < normal.length; v += 3) {
    const [x, y, z] = [normal[v], normal[v + 1], normal[v + 2]], inv = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
    normal[v] = x * inv; normal[v + 1] = y * inv; normal[v + 2] = z * inv;
  }
  return normal;
}

// game.js's fieldGeo, as plain arrays: Float32BufferAttribute rounds the JS arrays, then computeVertexNormals
function referenceFieldGeo(tris, cx, cz, dir, base) {
  const { pos, index } = weldTris(tris), uv = [], colr = [];
  for (let i = 0; i < pos.length; i += 3) { uv.push(...fieldUV(pos[i], pos[i + 2], cx, cz, dir)); colr.push(base.r, base.g, base.b); }
  const position = Float32Array.from(pos);
  return { position, uv: Float32Array.from(uv), color: Float32Array.from(colr), index, normal: referenceNormals(position, index) };
}

const terrainH = (x, z) => 3.7 + Math.sin(x * 0.071) * 2.3 + Math.cos(z * 0.053) * 1.1;
const opts = { triangulate: triangulateRing, terrainH, depotRect: null, refine: false };
const PARCELS = [
  { ring: [[-3517.3, 1288.71], [-3301.9, 1270.2], [-3290.4, 1420.8], [-3530.1, 1433.3]], holes: [], dir: 0.31 },
  { ring: [[812.4, -640.2], [1010.7, -655.9], [1031.3, -470.1], [905.5, -402.2], [800.1, -511.6]], holes: [[[880.2, -600.3], [880.2, -540.7], [940.6, -540.7], [940.6, -600.3]]], dir: -1.2 },
];

test('fieldArrays equals fieldGeo(drapedFrom(...).draped) bit for bit', () => {
  for (const f of PARCELS) {
    const { pts, tris } = fieldTopology(f, opts), y = liftField(pts, tris, terrainH), { cx, cz } = ringCentroid(f);
    const base = { r: 0.71234, g: 0.6543, b: 0.30123 };
    const got = fieldArrays(pts, tris, y, cx, cz, f.dir, base);
    const want = referenceFieldGeo(drapedFrom(f, pts, tris, y).draped, cx, cz, f.dir, base);
    for (const k of ['position', 'uv', 'color', 'index', 'normal']) assert.deepEqual(Array.from(got[k]), Array.from(want[k]), k);
  }
});

test('bandsMiss is true only when splitByBands would return every triangle outside, unchanged', () => {
  const f = PARCELS[0], { pts, tris } = fieldTopology(f, opts), y = liftField(pts, tris, terrainH), draped = drapedFrom(f, pts, tris, y).draped;
  const far = [{ a: [0, 0], b: [100, 0], hw: 20 }], near = [{ a: [-3400, 1200], b: [-3400, 1500], hw: 15 }], edge = [{ a: [-3600, 1250], b: [-3600, 1450], hw: 70.1 }];
  assert.equal(bandsMiss(pts, far), true);
  const r = splitByBands(draped, far); assert.equal(r.inside.length, 0); assert.ok(r.outside.every((t, k) => t === draped[k]));
  assert.equal(bandsMiss(pts, near), false); assert.ok(splitByBands(draped, near).inside.length > 0);
  assert.equal(bandsMiss(pts, [...far, near[0]]), false);
  assert.equal(bandsMiss(pts, edge), false);   // its box reaches 0.2 m into the parcel's box
});

// the array-per-triangle original (#40) -- the reference subdivideTris must match exactly
function referenceSubdivide(pts, tris, maxEdge) {
  const out = pts.slice(), done = [], todo = tris.map((t) => t.slice()), mid = new Map();
  const len = (a, b) => Math.hypot(out[a][0] - out[b][0], out[a][1] - out[b][1]);
  const midpoint = (a, b) => { const key = a < b ? `${a},${b}` : `${b},${a}`; if (!mid.has(key)) { out.push([(out[a][0] + out[b][0]) / 2, (out[a][1] + out[b][1]) / 2]); mid.set(key, out.length - 1); } return mid.get(key); };
  while (todo.length) {
    const [a, b, c] = todo.pop();
    const [p, q, r] = [[a, b, c], [b, c, a], [c, a, b]].reduce((best, e) => (len(e[0], e[1]) > len(best[0], best[1]) ? e : best));
    if (len(p, q) <= maxEdge) { done.push([a, b, c]); continue; }
    const m = midpoint(p, q); todo.push([p, m, r], [m, q, r]);
  }
  return { pts: out, tris: done };
}

test('subdivideTris matches the array-per-triangle original, ties and edges exactly at maxEdge included', () => {
  const square = [[0, 0], [48, 0], [48, 48], [0, 48]], squareTris = [[0, 1, 2], [0, 2, 3]];   // equal legs, edges exactly 48
  assert.deepEqual(subdivideTris(square, squareTris, 48), referenceSubdivide(square, squareTris, 48));
  assert.deepEqual(subdivideTris(square, squareTris, 20), referenceSubdivide(square, squareTris, 20));
  for (const f of PARCELS) {
    const all = [f.ring, ...f.holes].flat(), coarse = triangulateRing(f.ring, f.holes);
    for (const e of [48, 17.3, 8]) assert.deepEqual(subdivideTris(all, coarse, e), referenceSubdivide(all, coarse, e));
  }
});
