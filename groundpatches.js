// #2285 (A1): the ground stage's cut/fit patches (game.js's old patchGeo, one `THREE.PlaneGeometry` + snapSeams +
// computeVertexNormals per cell), built straight into one set of typed arrays instead of one three.js geometry per
// cell merged afterwards -- bit-identical to that per-cell path, in the same push order (CUT_CELLS then FIT_CELLS).
// Pure: no three.js, no DOM -- a cell's own geometry never needs to exist as an object, only its numbers do.
import { snapSeamEdge } from './world.js';

// one cell's own (n + 1)^2 vertices, in PlaneGeometry's iy-outer/ix-inner order. The x and z go through the same
// float32 roundings as PlaneGeometry(dx, dz, n, n) -> rotateX(-PI/2) -> translate(cell centre): the plane's own x / -y
// are stored as float32, rotateX(-PI/2) maps (x, -y, 0) to (x, ~0, y) exactly (sin(-PI/2) = -1 in IEEE 754), and the
// translate adds the centre and stores float32 again. groundVertex is sampled at those float32 x, z (patchGeo read
// them back with getX / getZ), so the heights match it bit for bit; y itself is overwritten by the height.
function cellVertices(grid, i, j, n, groundVertex) {
  const f32 = Math.fround, W = n + 1, count = W * W;
  const sw = grid.dx / n, sh = grid.dz / n, cx = grid.x0 + (i + 0.5) * grid.dx, cz = grid.z0 + (j + 0.5) * grid.dz;
  const position = new Float32Array(count * 3), uv = new Float32Array(count * 2), color = new Float32Array(count * 3);
  for (let iy = 0; iy <= n; iy++) {
    for (let ix = 0; ix <= n; ix++) {
      const v = iy * W + ix, x = f32(f32(ix * sw - grid.dx / 2) + cx), z = f32(f32(iy * sh - grid.dz / 2) + cz);
      const { h, c } = groundVertex(x, z);
      position[v * 3] = x; position[v * 3 + 1] = h; position[v * 3 + 2] = z;
      uv[v * 2] = (x - grid.x0) / 20; uv[v * 2 + 1] = (grid.z0 + grid.GD - z) / 20;
      color[v * 3] = c.r; color[v * 3 + 1] = c.g; color[v * 3 + 2] = c.b;
    }
  }
  return { position, uv, color, W };
}

// PlaneGeometry(n, n)'s two triangles per sub-cell (a, b, d) / (b, c, d), or -- where `flips` marks a sub-cell --
// split along a-c instead: (a, b, c) / (a, c, d), as patchH reads it (#1265)
function cellIndex(n, flips) {
  const W = n + 1, index = new Uint32Array(n * n * 6);
  for (let iy = 0; iy < n; iy++) {
    for (let ix = 0; ix < n; ix++) {
      const a = ix + W * iy, b = ix + W * (iy + 1), c = (ix + 1) + W * (iy + 1), d = (ix + 1) + W * iy, o = (iy * n + ix) * 6;
      if (flips && flips[iy * n + ix]) index.set([a, b, c, a, c, d], o);
      else index.set([a, b, d, b, c, d], o);
    }
  }
  return index;
}

// #1243: a fine patch side next to a coarser cell lies on that cell's straight edge -- moved here verbatim from
// game.js's snapSeams, operating on this cell's own typed arrays instead of a BufferAttribute
function snapCellSeams(grid, i, j, n, position, color, cellRes) {
  const x0 = grid.x0 + i * grid.dx, z0 = grid.z0 + j * grid.dz, eps = 1e-3, W = n + 1;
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
}

// three r187's BufferGeometry.computeVertexNormals, indexed branch: per-triangle area-weighted face normals summed
// at each corner (rounded to float32 after every add, as setXYZ does), then normalized the way Vector3.normalize()
// does it: multiplied by 1 / Math.sqrt(x*x + y*y + z*z), or left as is for a zero vector
function cellNormals(position, index) {
  const normal = new Float32Array(position.length);
  for (let t = 0; t < index.length; t += 3) {
    const vA = index[t], vB = index[t + 1], vC = index[t + 2];
    const abx = position[vA * 3] - position[vB * 3], aby = position[vA * 3 + 1] - position[vB * 3 + 1], abz = position[vA * 3 + 2] - position[vB * 3 + 2];
    const cbx = position[vC * 3] - position[vB * 3], cby = position[vC * 3 + 1] - position[vB * 3 + 1], cbz = position[vC * 3 + 2] - position[vB * 3 + 2];
    const nx = cby * abz - cbz * aby, ny = cbz * abx - cbx * abz, nz = cbx * aby - cby * abx;
    for (const v of [vA, vB, vC]) { normal[v * 3] += nx; normal[v * 3 + 1] += ny; normal[v * 3 + 2] += nz; }
  }
  for (let v = 0; v < normal.length; v += 3) {
    const x = normal[v], y = normal[v + 1], z = normal[v + 2], inv = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
    normal[v] = x * inv; normal[v + 1] = y * inv; normal[v + 2] = z * inv;
  }
  return normal;
}

/**
 * Builds every cut/fit cell's patch directly into one set of typed arrays, merged in `cells`' order (today's push
 * order: #2285 A1, replacing one `THREE.PlaneGeometry` + snapSeams + computeVertexNormals per cell + mergeGeometries).
 * @param {{ i: number, j: number, n: number }[]} cells
 * @param {object} opts
 * @param {{ x0: number, z0: number, dx: number, dz: number, nx: number, nz: number, GD: number }} opts.grid
 * @param {(x: number, z: number) => { h: number, c: { r: number, g: number, b: number } }} opts.groundVertex
 * @param {(i: number, j: number) => number} opts.cellRes
 * @param {(i: number, j: number) => (Uint8Array|null)} opts.flipsFor
 * @returns {{ position: Float32Array, normal: Float32Array, uv: Float32Array, color: Float32Array, index: Uint32Array }}
 */
export function buildPatches(cells, { grid, groundVertex, cellRes, flipsFor }) {
  const parts = []; let vertCount = 0, indexCount = 0;
  for (const { i, j, n } of cells) {
    const { position, uv, color, W } = cellVertices(grid, i, j, n, groundVertex);
    snapCellSeams(grid, i, j, n, position, color, cellRes);
    const index = cellIndex(n, flipsFor(i, j)), normal = cellNormals(position, index);
    parts.push({ position, uv, color, normal, index, count: W * W });
    vertCount += W * W; indexCount += index.length;
  }
  const position = new Float32Array(vertCount * 3), normal = new Float32Array(vertCount * 3);
  const uv = new Float32Array(vertCount * 2), color = new Float32Array(vertCount * 3), index = new Uint32Array(indexCount);
  let vOff = 0, iOff = 0;
  for (const p of parts) {
    position.set(p.position, vOff * 3); normal.set(p.normal, vOff * 3); uv.set(p.uv, vOff * 2); color.set(p.color, vOff * 3);
    for (let k = 0; k < p.index.length; k++) index[iOff + k] = p.index[k] + vOff;
    vOff += p.count; iOff += p.index.length;
  }
  return { position, normal, uv, color, index };
}
