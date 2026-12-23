// tiles.js (#2200, fps on the Tab A8): a whole-map role mesh split into square tiles of `size` m in x/z, so the frustum
// and the fog cull skip what is out of sight. Every triangle goes to the tile of its centroid; a tile stores only the
// vertices its triangles use (a vertex on a border is copied into each tile that uses it), with the same array types.
// Pure: no three.js. geo = { position: Float32Array (xyz), index: Uint16/32Array | null, attrs: { name: { array, itemSize } } }
// -> [{ key: 'i,j', position, index | null, attrs: { name: TypedArray } }], tiles in the order their first triangle comes.
// #2200: typed arrays throughout (a tile id per triangle, counting sort into one order array, a stamp per vertex) -- the
// ground's 1.4 M triangles took ~2.5 s on the Tab A8 with per-tile JS arrays and a closure per corner read.

const TILE_BIAS = 32768;   // tile coordinates are packed as (i + bias) * 65536 + (j + bias): a world of +-16 000 km at 512 m

function copyRows(src, k, rows, n) {
  const dst = new src.constructor(n * k);
  if (k === 3) for (let i = 0, d = 0; i < n; i++, d += 3) { const s = rows[i] * 3; dst[d] = src[s]; dst[d + 1] = src[s + 1]; dst[d + 2] = src[s + 2]; }
  else if (k === 4) for (let i = 0, d = 0; i < n; i++, d += 4) { const s = rows[i] * 4; dst[d] = src[s]; dst[d + 1] = src[s + 1]; dst[d + 2] = src[s + 2]; dst[d + 3] = src[s + 3]; }
  else if (k === 2) for (let i = 0, d = 0; i < n; i++, d += 2) { const s = rows[i] * 2; dst[d] = src[s]; dst[d + 1] = src[s + 1]; }
  else for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) dst[i * k + j] = src[rows[i] * k + j];
  return dst;
}

export function splitTiles(geo, size) {
  const p = geo.position, ix = geo.index, nTri = (ix ? ix.length : p.length / 3) / 3, inv = 1 / (3 * size);
  // the tile of every triangle, as a dense id in the order tiles first appear
  const triTile = new Uint32Array(nTri), ids = new Map(), packed = [];
  let lastKey = -1, lastId = 0;
  for (let t = 0; t < nTri; t++) {
    const a = ix ? ix[3 * t] : 3 * t, b = ix ? ix[3 * t + 1] : 3 * t + 1, c = ix ? ix[3 * t + 2] : 3 * t + 2;
    const i = Math.floor((p[3 * a] + p[3 * b] + p[3 * c]) * inv), j = Math.floor((p[3 * a + 2] + p[3 * b + 2] + p[3 * c + 2]) * inv), key = (i + TILE_BIAS) * 65536 + (j + TILE_BIAS);
    if (key !== lastKey) { let id = ids.get(key); if (id === undefined) { id = packed.length; ids.set(key, id); packed.push(key); } lastKey = key; lastId = id; }   // neighbours mostly share a tile
    triTile[t] = lastId;
  }
  // counting sort: the triangles of tile k are order[start[k] .. start[k + 1]), in their original order
  const nTiles = packed.length, start = new Uint32Array(nTiles + 1);
  for (let t = 0; t < nTri; t++) start[triTile[t] + 1]++;
  for (let k = 0; k < nTiles; k++) start[k + 1] += start[k];
  const fill = start.slice(0, nTiles), order = new Uint32Array(nTri);
  for (let t = 0; t < nTri; t++) order[fill[triTile[t]]++] = t;
  const names = Object.keys(geo.attrs), nVert = p.length / 3;
  const stamp = ix ? new Int32Array(nVert).fill(-1) : null, local = ix ? new Uint32Array(nVert) : null, rows = new Uint32Array(ix ? nVert : 3 * nTri);
  const out = [];
  for (let k = 0; k < nTiles; k++) {
    const t0 = start[k], t1 = start[k + 1]; let n = 0, index = null;
    if (ix) {
      index = new ix.constructor((t1 - t0) * 3);
      for (let q = t0, o = 0; q < t1; q++) { const t = order[q]; for (let c = 0; c < 3; c++) { const v = ix[3 * t + c]; if (stamp[v] !== k) { stamp[v] = k; local[v] = n; rows[n++] = v; } index[o++] = local[v]; } }
    } else for (let q = t0; q < t1; q++) { const t = order[q]; rows[n++] = 3 * t; rows[n++] = 3 * t + 1; rows[n++] = 3 * t + 2; }
    const attrs = {}; for (const name of names) attrs[name] = copyRows(geo.attrs[name].array, geo.attrs[name].itemSize, rows, n);
    const key = packed[k], i = Math.floor(key / 65536) - TILE_BIAS, j = key % 65536 - TILE_BIAS;
    out.push({ key: i + ',' + j, position: copyRows(p, 3, rows, n), index, attrs });
  }
  return out;
}

// #2438: three.js builds a wireframe's line index from a geometry's index array, or from its position array when it has
// none -- the very arrays a light tile drops after upload. The keeper brings them back while the wireframe view is on, by
// splitting the role mesh again (its own position and index stay on the CPU, and splitTiles is deterministic).
// role / tiles: geometries, the tiles in splitTiles' order.
const topologyOf = (g) => g.index || g.attributes.position;

export function createTopologyKeeper(size) {
  const entries = [];
  let held = false;
  function refill({ role, tiles }) {
    if (tiles.every((t) => topologyOf(t).array)) return;
    const again = splitTiles({ position: role.attributes.position.array, index: role.index ? role.index.array : null, attrs: {} }, size);
    tiles.forEach((t, i) => { const a = topologyOf(t); if (!a.array) a.array = again[i].index || again[i].position; });
  }
  return {
    uploaded() { this.onGpu = true; if (!held) this.array = null; },   // for BufferAttribute.onUpload: `this` is the attribute
    add(role, tiles) { entries.push({ role, tiles }); },
    hold() { if (held) return; held = true; entries.forEach(refill); },
    release() { held = false; for (const { tiles } of entries) for (const t of tiles) { const a = topologyOf(t); if (a.onGpu) a.array = null; } },   // one never uploaded still needs its array
  };
}
