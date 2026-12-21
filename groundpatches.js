// #2285 (A1): the ground stage's cut/fit patches (game.js's old patchGeo, one `THREE.PlaneGeometry` + snapSeams +
// computeVertexNormals per cell), built straight into one set of typed arrays instead of one three.js geometry per
// cell merged afterwards -- bit-identical to that per-cell path, in the same push order (CUT_CELLS then FIT_CELLS).
// Pure: no three.js, no DOM -- a cell's own geometry never needs to exist as an object, only its numbers do.
// #2200: every cell is written in place into the merged arrays (no per-cell arrays, no copy), and groundInto(x, z, out)
// may replace groundVertex so no { h, c } object is allocated per vertex.
import { vertexNormals } from './normals.js';
import { BED, WOOD } from './groundbake.js';

// one cell's own (n + 1)^2 vertices, in PlaneGeometry's iy-outer/ix-inner order, written at vertex offset `v0`. The x
// and z go through the same float32 roundings as PlaneGeometry(dx, dz, n, n) -> rotateX(-PI/2) -> translate(cell
// centre): the plane's own x / -y are stored as float32, rotateX(-PI/2) maps (x, -y, 0) to (x, ~0, y) exactly
// (sin(-PI/2) = -1 in IEEE 754), and the translate adds the centre and stores float32 again. The ground is sampled at
// those float32 x, z (patchGeo read them back with getX / getZ), so the heights match it bit for bit; y itself is
// overwritten by the height.
function cellVertices(out, v0, grid, i, j, n, sample, gv) {
  const f32 = Math.fround, W = n + 1, { position, uv, color } = out;
  const sw = grid.dx / n, sh = grid.dz / n, cx = grid.x0 + (i + 0.5) * grid.dx, cz = grid.z0 + (j + 0.5) * grid.dz;
  for (let iy = 0; iy <= n; iy++) {
    const z = f32(f32(iy * sh - grid.dz / 2) + cz), vz = (grid.z0 + grid.GD - z) / 20;
    for (let ix = 0; ix <= n; ix++) {
      const v = v0 + iy * W + ix, x = f32(f32(ix * sw - grid.dx / 2) + cx);
      sample(x, z, gv);
      position[v * 3] = x; position[v * 3 + 1] = gv.h; position[v * 3 + 2] = z;
      uv[v * 2] = (x - grid.x0) / 20; uv[v * 2 + 1] = vz;
      color[v * 3] = gv.r; color[v * 3 + 1] = gv.g; color[v * 3 + 2] = gv.b;
    }
  }
}

// PlaneGeometry(n, n)'s two triangles per sub-cell (a, b, d) / (b, c, d), or -- where `flips` marks a sub-cell --
// split along a-c instead: (a, b, c) / (a, c, d), as patchH reads it (#1265). Written at `o0`, offset by `v0`.
function cellIndex(index, o0, v0, n, flips) {
  const W = n + 1;
  for (let iy = 0; iy < n; iy++) {
    for (let ix = 0; ix < n; ix++) {
      const a = v0 + ix + W * iy, b = a + W, c = b + 1, d = a + 1, o = o0 + (iy * n + ix) * 6;
      if (flips && flips[iy * n + ix]) { index[o] = a; index[o + 1] = b; index[o + 2] = c; index[o + 3] = a; index[o + 4] = c; index[o + 5] = d; }
      else { index[o] = a; index[o + 1] = b; index[o + 2] = d; index[o + 3] = b; index[o + 4] = c; index[o + 5] = d; }
    }
  }
}

// the vertices of one side of the cell, in order along it: the column ix = 0 / n or the row iy = 0 / n. Exactly the
// set (and order) the old scan found -- every vertex within 1e-3 of the side's line, sorted along it -- as the
// sub-cells are >= 1 m apart and a side vertex lies within a few float32 ulps of the line; checked, else scanned.
function sideVertices(position, v0, n, horizontal, last, edgeAxis, at) {
  const W = n + 1, eps = 1e-3, side = sideScratch(W);
  for (let k = 0; k < W; k++) {
    const v = v0 + (horizontal ? (last ? n : 0) * W + k : k * W + (last ? n : 0));
    if (!(Math.abs(position[v * 3 + edgeAxis] - at) < eps)) return null;
    side[k] = v;
  }
  return side;
}
// #2200: one reused array for sideVertices (a fresh one per side was ~280 k arrays on light); its first W entries are the side
let SIDE = new Int32Array(0);
function sideScratch(W) { if (SIDE.length !== W) SIDE = new Int32Array(W); return SIDE; }
function scanSide(position, v0, n, edgeAxis, alongAxis, at) {
  const W = n + 1, eps = 1e-3, side = [];
  for (let v = v0; v < v0 + W * W; v++) if (Math.abs(position[v * 3 + edgeAxis] - at) < eps) side.push(v);
  side.sort((p, q) => position[p * 3 + alongAxis] - position[q * 3 + alongAxis]);
  return side;
}

// #1243: a fine patch side next to a coarser cell lies on that cell's straight edge -- game.js's old snapSeams
// #2200: world.js's snapSeamEdge done in place on the arrays (the same expression, per sample): it keeps every step-th
// sample and only writes the ones between, from those kept ones, so reading them back from the arrays is the same
function snapCellSeams(out, v0, grid, i, j, n, cellRes) {
  const { position, color } = out, x0 = grid.x0 + i * grid.dx, z0 = grid.z0 + j * grid.dz;
  // the four sides: [di, dj, the side is a row (along x), the side is the last row/column, the line it lies on]
  for (let s = 0; s < 4; s++) {
    const horizontal = s >= 2, last = s % 2 === 1, di = horizontal ? 0 : last ? 1 : -1, dj = horizontal ? (last ? 1 : -1) : 0;
    const at = horizontal ? (last ? z0 + grid.dz : z0) : (last ? x0 + grid.dx : x0);
    const i2 = i + di, j2 = j + dj;
    if (i2 < 0 || j2 < 0 || i2 >= grid.nx || j2 >= grid.nz) continue;
    const res = cellRes(i2, j2); if (res >= n) continue;
    const edgeAxis = horizontal ? 2 : 0, alongAxis = horizontal ? 0 : 2;
    const side = sideVertices(position, v0, n, horizontal, last, edgeAxis, at) || scanSide(position, v0, n, edgeAxis, alongAxis, at);
    snapSide(position, 3, 1, side, n / res);
    for (let c = 0; c < 3; c++) snapSide(color, 3, c, side, n / res);
  }
}
// snapSeamEdge(side's values, step) written back: values[a] + (values[a + step] - values[a]) * k / step between kept samples
function snapSide(arr, stride, c, side, step) {
  if (step <= 1) return;
  for (let a = 0; a + step < side.length; a += step) {
    const p = arr[side[a] * stride + c], q = arr[side[a + step] * stride + c];
    for (let k = 1; k < step; k++) arr[side[a + k] * stride + c] = p + (q - p) * k / step;
  }
}

/**
 * Builds every cut/fit cell's patch directly into one set of typed arrays, merged in `cells`' order (today's push
 * order: #2285 A1, replacing one `THREE.PlaneGeometry` + snapSeams + computeVertexNormals per cell + mergeGeometries).
 * @param {{ i: number, j: number, n: number }[]} cells
 * @param {object} opts
 * @param {{ x0: number, z0: number, dx: number, dz: number, nx: number, nz: number, GD: number }} opts.grid
 * @param {(x: number, z: number) => { h: number, c: { r: number, g: number, b: number } }} [opts.groundVertex]
 * @param {(x: number, z: number, out: { h: number, r: number, g: number, b: number }) => void} [opts.groundInto]
 *   the same sample written into `out` (no allocation); used instead of groundVertex when given
 * @param {(i: number, j: number) => number} opts.cellRes
 * @param {(i: number, j: number, cell: object) => (Uint8Array|null)} opts.flipsFor  the cell's flips (#1265), given the cell itself too
 * @param {(cell: object, k: number) => (function|null)} [opts.samplerFor]  #2200: cell k's own sampler (x, z, out), called
 *   once per vertex in the cell's vertex order (the ground bake's); null takes groundInto / groundVertex
 * @returns {{ position: Float32Array, normal: Float32Array, uv: Float32Array, color: Float32Array, index: Uint32Array }}
 */
export function buildPatches(cells, { grid, groundVertex, groundInto, cellRes, flipsFor, samplerFor = null }) {
  let vertCount = 0, indexCount = 0;
  for (const { n } of cells) { vertCount += (n + 1) * (n + 1); indexCount += n * n * 6; }
  const out = { position: new Float32Array(vertCount * 3), normal: new Float32Array(vertCount * 3),
    uv: new Float32Array(vertCount * 2), color: new Float32Array(vertCount * 3), index: new Uint32Array(indexCount) };
  const sample = groundInto || ((x, z, o) => { const { h, c } = groundVertex(x, z); o.h = h; o.r = c.r; o.g = c.g; o.b = c.b; });
  const gv = { h: 0, r: 0, g: 0, b: 0 };
  let v0 = 0, o0 = 0;
  for (let k = 0; k < cells.length; k++) {
    const cell = cells[k], { i, j, n } = cell, count = (n + 1) * (n + 1), tris = n * n * 6;
    cellVertices(out, v0, grid, i, j, n, (samplerFor && samplerFor(cell, k)) || sample, gv);
    snapCellSeams(out, v0, grid, i, j, n, cellRes);
    cellIndex(out.index, o0, v0, n, flipsFor(i, j, cell));
    vertexNormals(out.position, out.index, out.normal, o0, o0 + tris, v0, v0 + count);
    v0 += count; o0 += tris;
  }
  return out;
}

/**
 * #2200: the ground plane's arrays without a three.js PlaneGeometry + rotateX(-PI/2) + translate -- the same float32
 * roundings as that chain (see cellVertices: x = f32(f32(ix * dx - GW / 2) + x0 + GW / 2), z likewise), its uv
 * (f32(ix / nx), f32(1 - iy / nz)) already scaled by the caller's tile (u * GW / 20, v * GD / 20, as game.js did on the
 * attribute), its (a, b, d) / (b, c, d) index and a zero normal array (game.js recomputes the normals after the heights).
 * y is left 0 for the caller's heights.
 * @param {{ x0: number, z0: number, nx: number, nz: number, GW: number, GD: number }} grid
 * @returns {{ position: Float32Array, normal: Float32Array, uv: Float32Array, index: Uint32Array }}
 */
export function groundPlaneArrays({ x0, z0, nx, nz, GW, GD }, tile = 20) {
  const f32 = Math.fround, W = nx + 1, count = W * (nz + 1), sw = GW / nx, sh = GD / nz, tx = x0 + GW / 2, tz = z0 + GD / 2;
  const position = new Float32Array(count * 3), uv = new Float32Array(count * 2), index = new Uint32Array(nx * nz * 6);
  for (let iy = 0; iy <= nz; iy++) {
    const z = f32(f32(iy * sh - GD / 2) + tz), v = f32(f32(1 - iy / nz) * GD / tile);
    for (let ix = 0; ix <= nx; ix++) {
      const k = iy * W + ix;
      position[k * 3] = f32(ix * sw - GW / 2) + tx; position[k * 3 + 2] = z;
      uv[k * 2] = f32(ix / nx) * GW / tile; uv[k * 2 + 1] = v;
    }
  }
  for (let iy = 0, o = 0; iy < nz; iy++) {
    for (let ix = 0; ix < nx; ix++, o += 6) {
      const a = ix + W * iy, b = a + W, c = b + 1, d = a + 1;
      index[o] = a; index[o + 1] = b; index[o + 2] = d; index[o + 3] = b; index[o + 4] = c; index[o + 5] = d;
    }
  }
  return { position, normal: new Float32Array(count * 3), uv, index };
}

/**
 * #2200: groundPlaneArrays' index without the cells `drop` marks (Uint8Array, cell i + j * nx), in index order -- what
 * game.js's old per-triangle scan kept: a triangle's centroid lies 1/3 or 2/3 into its own cell, so the cell its
 * centroid falls in is always the cell whose 6 indices it sits among (cell i + j * nx at 6 * (i + j * nx)).
 * @param {Uint32Array} index  groundPlaneArrays' index (nx * nz * 6)
 * @returns {Uint32Array} the kept indices (a fresh array of exactly that length)
 */
export function keptCellsIndex(index, nx, nz, drop) {
  const cells = nx * nz; let kept = 0;
  for (let c = 0; c < cells; c++) if (!drop[c]) kept++;
  const out = new Uint32Array(kept * 6);
  for (let c = 0, o = 0; c < cells; c++) {
    if (drop[c]) continue;
    const s = c * 6;
    out[o] = index[s]; out[o + 1] = index[s + 1]; out[o + 2] = index[s + 2]; out[o + 3] = index[s + 3]; out[o + 4] = index[s + 4]; out[o + 5] = index[s + 5]; o += 6;
  }
  return out;
}

/**
 * #2200: the ground's height and what its colour depends on at (x, z) -- game.js's groundInto without the colour
 * arithmetic (that reads the season's palette): `o.h` the height (#101: a vertex in the open Rhine goes down to the
 * bed; #336: not under an abutment or a deck end's fill), `o.flags` BED (the sandy bed colour) or WOOD (#13: the
 * forest floor blend). Shared by game.js and the ground bake (pipeline/bake_ground.mjs), so both sample the same.
 * @returns {(x: number, z: number, o: { h: number, flags: number }) => void}
 */
export function groundSampler({ terrainH, riverDist, openWaterAt, bedDepth, abutmentAt, forestInside }) {
  return (x, z, o) => {
    const h = terrainH(x, z), rd = riverDist(x, z), wl = rd < 0 && !abutmentAt(x, z) ? openWaterAt(x, z) : null;
    if (wl !== null) { o.h = Math.min(h, wl - bedDepth(rd)); o.flags = BED; return; }
    o.h = h; o.flags = forestInside(x, z) ? WOOD : 0;
  };
}
