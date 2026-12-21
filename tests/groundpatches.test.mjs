// #2285 (A1): buildPatches must be bit-identical to today's per-cell `THREE.PlaneGeometry` + snapSeams +
// computeVertexNormals path (game.js's old patchGeo), merged in the same order. Node cannot import three.js (the
// importmap is browser-only, see tests/cubshape.test.mjs:1), so this test carries its own small reference port of
// three r187's PlaneGeometry vertex/index loop, rotateX/translate and computeVertexNormals (indexed branch), from
// https://cdn.jsdelivr.net/npm/three@0.187.0/{src/geometries/PlaneGeometry.js,src/core/BufferGeometry.js,
// src/math/{Matrix4,Vector3}.js} -- independent of groundpatches.js's own implementation, not a copy of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapSeamEdge } from '../world.js';
import { buildPatches, groundPlaneArrays, keptCellsIndex } from '../groundpatches.js';

// three r187 PlaneGeometry(width, height, widthSegments, heightSegments): vertices/uvs/indices in iy-outer/ix-inner
// order -- ported verbatim (PlaneGeometry.js constructor)
function referencePlane(width, height, n) {
  const gridX = n, gridY = n, gridX1 = gridX + 1, gridY1 = gridY + 1;
  const segW = width / gridX, segH = height / gridY, wHalf = width / 2, hHalf = height / 2;
  const position = [];
  for (let iy = 0; iy < gridY1; iy++) {
    const y = iy * segH - hHalf;
    for (let ix = 0; ix < gridX1; ix++) { const x = ix * segW - wHalf; position.push(x, -y, 0); }
  }
  const index = [];
  for (let iy = 0; iy < gridY; iy++) {
    for (let ix = 0; ix < gridX; ix++) {
      const a = ix + gridX1 * iy, b = ix + gridX1 * (iy + 1), c = (ix + 1) + gridX1 * (iy + 1), d = (ix + 1) + gridX1 * iy;
      index.push(a, b, d, b, c, d);
    }
  }
  return { position, index };
}

// three r187 Matrix4.makeRotationX(theta) + Vector3.applyMatrix4: a literal port, not the closed-form shortcut
// groundpatches.js itself relies on -- a real independent check of that shortcut's reasoning.
function rotateXThenTranslate(position, theta, tx, ty, tz) {
  const c = Math.cos(theta), s = Math.sin(theta);
  // Matrix4.makeRotationX row-major (n11..n44), elements column-major: e[0]=1,e[4]=0,e[8]=0,e[12]=0,
  // e[1]=0,e[5]=c,e[9]=-s,e[13]=0, e[2]=0,e[6]=s,e[10]=c,e[14]=0
  // two separate BufferGeometry calls, each storing its result in the Float32 position attribute: rotateX, then
  // translate -- the float32 rounding in between is what makes a real world coordinate differ from a one-step f64 sum
  const out = Float32Array.from(position);
  for (let i = 0; i < out.length; i += 3) {
    const x = out[i], y = out[i + 1], z = out[i + 2];
    out[i] = 1 * x + 0 * y + 0 * z + 0;
    out[i + 1] = 0 * x + c * y + -s * z + 0;
    out[i + 2] = 0 * x + s * y + c * z + 0;
  }
  for (let i = 0; i < out.length; i += 3) { out[i] += tx; out[i + 1] += ty; out[i + 2] += tz; }
  return Array.from(out);
}

// three r187 BufferGeometry.computeVertexNormals, indexed branch -- a literal port. normalAttribute is a
// Float32Array: each triangle's nA.fromBufferAttribute/setXYZ round-trips the *current* accumulated normal through
// float32, so the sum at each vertex is rounded after every triangle that touches it, not once at the end -- a
// plain float64 accumulator array would (very slightly) disagree with three's own real output.
function referenceNormals(position, index) {
  const normal = new Float32Array(position.length);
  for (let t = 0; t < index.length; t += 3) {
    const vA = index[t], vB = index[t + 1], vC = index[t + 2];
    const pAx = position[vA * 3], pAy = position[vA * 3 + 1], pAz = position[vA * 3 + 2];
    const pBx = position[vB * 3], pBy = position[vB * 3 + 1], pBz = position[vB * 3 + 2];
    const pCx = position[vC * 3], pCy = position[vC * 3 + 1], pCz = position[vC * 3 + 2];
    const cbx = pCx - pBx, cby = pCy - pBy, cbz = pCz - pBz;
    const abx = pAx - pBx, aby = pAy - pBy, abz = pAz - pBz;
    // cb.cross(ab)
    const nx = cby * abz - cbz * aby, ny = cbz * abx - cbx * abz, nz = cbx * aby - cby * abx;
    for (const v of [vA, vB, vC]) { normal[v * 3] += nx; normal[v * 3 + 1] += ny; normal[v * 3 + 2] += nz; }
  }
  for (let v = 0; v < normal.length; v += 3) {
    // Vector3.normalize(): divideScalar(length() || 1) = multiplyScalar(1 / (Math.sqrt(x*x + y*y + z*z) || 1))
    const x = normal[v], y = normal[v + 1], z = normal[v + 2], inv = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
    normal[v] = x * inv; normal[v + 1] = y * inv; normal[v + 2] = z * inv;
  }
  return normal;
}

// reproduces game.js's patchGeo(i, j, n, flips) + snapSeams, independently of groundpatches.js, as the float32
// rounding patchGeo's real THREE.Float32BufferAttribute storage applies
function referencePatch(grid, i, j, n, flips, groundVertex, cellRes) {
  const { position: rawPos, index: rawIndex } = referencePlane(grid.dx, grid.dz, n);
  const W = n + 1;
  if (flips) { for (let b = 0; b < n; b++) for (let k = 0; k < n; k++) if (flips[b * n + k]) { const a = k + W * b, c = a + n + 2; rawIndex.splice((b * n + k) * 6, 6, a, a + n + 1, c, a, c, a + 1); } }
  const moved = rotateXThenTranslate(rawPos, -Math.PI / 2, grid.x0 + (i + 0.5) * grid.dx, 0, grid.z0 + (j + 0.5) * grid.dz);
  let position = Float32Array.from(moved), uv = new Float32Array((W * W) * 2), color = new Float32Array((W * W) * 3);
  for (let v = 0; v < W * W; v++) {
    const x = position[v * 3], z = position[v * 3 + 2], { h, c } = groundVertex(x, z);
    position[v * 3 + 1] = h; uv[v * 2] = (x - grid.x0) / 20; uv[v * 2 + 1] = (grid.z0 + grid.GD - z) / 20;
    color[v * 3] = c.r; color[v * 3 + 1] = c.g; color[v * 3 + 2] = c.b;
  }
  position = Float32Array.from(position); color = Float32Array.from(color);   // re-round after height/colour writes
  const x0 = grid.x0 + i * grid.dx, z0 = grid.z0 + j * grid.dz, eps = 1e-3;
  for (const [di, dj, along, edge, at] of [[-1, 0, 'z', 'x', x0], [1, 0, 'z', 'x', x0 + grid.dx], [0, -1, 'x', 'z', z0], [0, 1, 'x', 'z', z0 + grid.dz]]) {
    const i2 = i + di, j2 = j + dj;
    if (i2 < 0 || j2 < 0 || i2 >= grid.nx || j2 >= grid.nz) continue;
    const res = cellRes(i2, j2); if (res >= n) continue;
    const side = [];
    for (let v = 0; v < W * W; v++) { const x = position[v * 3], z = position[v * 3 + 2]; if (Math.abs((edge === 'x' ? x : z) - at) < eps) side.push(v); }
    side.sort((p, q) => (along === 'x' ? position[p * 3] - position[q * 3] : position[p * 3 + 2] - position[q * 3 + 2]));
    const step = n / res, ys = snapSeamEdge(side.map((v) => position[v * 3 + 1]), step), cs = [0, 1, 2].map((c) => snapSeamEdge(side.map((v) => color[v * 3 + c]), step));
    side.forEach((v, k) => { position[v * 3 + 1] = ys[k]; for (let c = 0; c < 3; c++) color[v * 3 + c] = cs[c][k]; });
  }
  position = Float32Array.from(position); color = Float32Array.from(color);
  const normal = Float32Array.from(referenceNormals(Array.from(position), rawIndex));
  return { position, uv, color, normal, index: Uint32Array.from(rawIndex), count: W * W };
}

function referenceMerge(patches) {
  const vertCount = patches.reduce((s, p) => s + p.count, 0), indexCount = patches.reduce((s, p) => s + p.index.length, 0);
  const position = new Float32Array(vertCount * 3), normal = new Float32Array(vertCount * 3);
  const uv = new Float32Array(vertCount * 2), color = new Float32Array(vertCount * 3), index = new Uint32Array(indexCount);
  let vOff = 0, iOff = 0;
  for (const p of patches) {
    position.set(p.position, vOff * 3); normal.set(p.normal, vOff * 3); uv.set(p.uv, vOff * 2); color.set(p.color, vOff * 3);
    for (let k = 0; k < p.index.length; k++) index[iOff + k] = p.index[k] + vOff;
    vOff += p.count; iOff += p.index.length;
  }
  return { position, normal, uv, color, index };
}

// a 4x4-cell grid: a CUT cell (n = 4, with flips) at (0, 0), a FIT cell (n = 2) at (1, 0) beside it (coarser: res 2 <
// the cut cell's n 4, so the cut cell's right edge snaps to it) and at (0, 1) below the cut cell (also coarser: the
// grid-default res 1 < 4, so the cut cell's bottom edge also snaps) -- every other cell defaults to res 1 (no patch)
// real-world-like coordinates (an origin far from 0, a cell size that is no power of two), so every float32 rounding
// of patchGeo's path shows -- a grid at 0 with dx = 4 hid the missing roundings that moved the world fingerprint
const GRID = { x0: -3517.3, z0: 1288.71, dx: 20.3, dz: 20.3, nx: 4, nz: 4, GD: 81.2 };
const CUT_N = 4, FIT_N = 2;
function cellRes(i, j) { if (i === 0 && j === 0) return CUT_N; if (i === 1 && j === 0) return FIT_N; return 1; }
function groundVertex(x, z) { return { h: Math.sin(x * 31.7) * 3 + Math.cos(z * 23.3) * 0.5, c: { r: (x + 10) / 40, g: (z + 10) / 40, b: 0.5 } }; }
const FLIPS = new Uint8Array(CUT_N * CUT_N); FLIPS[0] = 1; FLIPS[CUT_N * CUT_N - 1] = 1;
function flipsFor(i, j) { return (i === 0 && j === 0) ? FLIPS : null; }

const CELLS = [{ i: 0, j: 0, n: CUT_N }, { i: 1, j: 0, n: FIT_N }];

test('buildPatches matches a reference port of patchGeo + snapSeams + computeVertexNormals, merged in order', () => {
  const got = buildPatches(CELLS, { grid: GRID, groundVertex, cellRes, flipsFor });
  const want = referenceMerge(CELLS.map(({ i, j, n }) => referencePatch(GRID, i, j, n, flipsFor(i, j), groundVertex, cellRes)));
  assert.deepEqual(Array.from(got.position), Array.from(want.position));
  assert.deepEqual(Array.from(got.uv), Array.from(want.uv));
  assert.deepEqual(Array.from(got.color), Array.from(want.color));
  assert.deepEqual(Array.from(got.index), Array.from(want.index));
  assert.deepEqual(Array.from(got.normal), Array.from(want.normal));
});

test('buildPatches: two fit cells next to each other, same resolution, neither snaps', () => {
  const cells = [{ i: 1, j: 0, n: FIT_N }, { i: 2, j: 0, n: FIT_N }];
  const res = (i, j) => (i === 1 || i === 2) && j === 0 ? FIT_N : 1;
  const got = buildPatches(cells, { grid: GRID, groundVertex, cellRes: res, flipsFor: () => null });
  const want = referenceMerge(cells.map(({ i, j, n }) => referencePatch(GRID, i, j, n, null, groundVertex, res)));
  assert.deepEqual(Array.from(got.position), Array.from(want.position));
  assert.deepEqual(Array.from(got.color), Array.from(want.color));
  assert.deepEqual(Array.from(got.index), Array.from(want.index));
  assert.deepEqual(Array.from(got.normal), Array.from(want.normal));
});

test('buildPatches (#2200): groundInto writing into an out object gives the same arrays as groundVertex', () => {
  const groundInto = (x, z, o) => { const { h, c } = groundVertex(x, z); o.h = h; o.r = c.r; o.g = c.g; o.b = c.b; };
  const a = buildPatches(CELLS, { grid: GRID, groundVertex, cellRes, flipsFor });
  const b = buildPatches(CELLS, { grid: GRID, groundInto, cellRes, flipsFor });
  for (const k of ['position', 'normal', 'uv', 'color', 'index']) assert.deepEqual(Array.from(b[k]), Array.from(a[k]), k);
});

test('groundPlaneArrays (#2200) matches PlaneGeometry(GW, GD, nx, nz) -> rotateX(-PI/2) -> translate, uv scaled per tile', () => {
  const G = { x0: -4688.660478663165, z0: -2349.79941922077, nx: 7, nz: 5, GW: 7 * 16, GD: 5 * 16 };
  // three r187 PlaneGeometry with separate x/y segment counts (PlaneGeometry.js constructor), then the two moves
  const position = [], uv = [], index = [], W = G.nx + 1;
  for (let iy = 0; iy <= G.nz; iy++) for (let ix = 0; ix <= G.nx; ix++) { position.push(ix * (G.GW / G.nx) - G.GW / 2, -(iy * (G.GD / G.nz) - G.GD / 2), 0); uv.push(ix / G.nx, 1 - (iy / G.nz)); }
  for (let iy = 0; iy < G.nz; iy++) for (let ix = 0; ix < G.nx; ix++) { const a = ix + W * iy, b = ix + W * (iy + 1), c = (ix + 1) + W * (iy + 1), d = (ix + 1) + W * iy; index.push(a, b, d, b, c, d); }
  const moved = Float32Array.from(rotateXThenTranslate(position, -Math.PI / 2, G.x0 + G.GW / 2, 0, G.z0 + G.GD / 2));
  const u32 = Float32Array.from(uv), wantUv = new Float32Array(u32.length);
  for (let i = 0; i < u32.length; i += 2) { wantUv[i] = u32[i] * G.GW / 20; wantUv[i + 1] = u32[i + 1] * G.GD / 20; }
  const got = groundPlaneArrays(G);
  for (let i = 0; i < moved.length; i += 3) { assert.equal(got.position[i], moved[i]); assert.equal(got.position[i + 2], moved[i + 2]); }
  assert.deepEqual(Array.from(got.uv), Array.from(wantUv));
  assert.deepEqual(Array.from(got.index), index);
});

test('keptCellsIndex (#2200) keeps exactly the triangles the old centroid scan kept, in order', () => {
  const G = { x0: -4688.660478663165, z0: -2349.79941922077, nx: 9, nz: 7, GW: 9 * 16, GD: 7 * 16, dx: 16, dz: 16 };
  const { position: pa, index: idx } = groundPlaneArrays(G);
  const drop = new Uint8Array(G.nx * G.nz);
  for (const c of [0, 5, 13, 14, 30, 62]) drop[c] = 1;
  // game.js's old scan: each triangle's centroid -> its cell -> dropped or kept
  const want = [];
  for (let k = 0; k < idx.length; k += 3) {
    const a = idx[k] * 3, b = idx[k + 1] * 3, c = idx[k + 2] * 3;
    const cx = (pa[a] + pa[b] + pa[c]) / 3, cz = (pa[a + 2] + pa[b + 2] + pa[c + 2]) / 3;
    const i = Math.floor((cx - G.x0) / G.dx), j = Math.floor((cz - G.z0) / G.dz);
    if (!drop[i + j * G.nx]) want.push(idx[k], idx[k + 1], idx[k + 2]);
  }
  assert.deepEqual(Array.from(keptCellsIndex(idx, G.nx, G.nz, drop)), want);
});
