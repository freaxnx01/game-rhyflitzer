// tiles.js (#2200, fps on the Tab A8): a whole-map role mesh split into square tiles of `size` m in x/z, so the frustum
// and the fog cull skip what is out of sight. Every triangle goes to the tile of its centroid; a tile stores only the
// vertices its triangles use (a vertex on a border is copied into each tile that uses it), with the same array types.
// Pure: no three.js. geo = { position: Float32Array (xyz), index: Uint16/32Array | null, attrs: { name: { array, itemSize } } }
// -> [{ key: 'i,j', position, index | null, attrs: { name: TypedArray } }]

function tileOf(p, a, b, c, size) {
  const x = (p[3 * a] + p[3 * b] + p[3 * c]) / 3, z = (p[3 * a + 2] + p[3 * b + 2] + p[3 * c + 2]) / 3;
  return Math.floor(x / size) + ',' + Math.floor(z / size);
}

function corners(geo) {
  const ix = geo.index, n = ix ? ix.length : geo.position.length / 3;
  return { n: n / 3, at: ix ? (k) => ix[k] : (k) => k };
}

export function splitTiles(geo, size) {
  const { n, at } = corners(geo), byTile = new Map(), p = geo.position;
  for (let t = 0; t < n; t++) { const key = tileOf(p, at(3 * t), at(3 * t + 1), at(3 * t + 2), size); let l = byTile.get(key); if (!l) byTile.set(key, l = []); l.push(t); }
  const names = Object.keys(geo.attrs), stamp = geo.index ? new Int32Array(p.length / 3).fill(-1) : null, local = stamp ? new Uint32Array(p.length / 3) : null;
  const out = []; let tileNo = 0;
  for (const [key, tris] of byTile) {
    const verts = [];
    if (stamp) for (const t of tris) for (let c = 0; c < 3; c++) { const v = at(3 * t + c); if (stamp[v] !== tileNo) { stamp[v] = tileNo; local[v] = verts.length; verts.push(v); } }
    else for (const t of tris) verts.push(3 * t, 3 * t + 1, 3 * t + 2);
    const take = (src, k) => { const dst = new src.constructor(verts.length * k); for (let i = 0; i < verts.length; i++) for (let j = 0; j < k; j++) dst[i * k + j] = src[verts[i] * k + j]; return dst; };
    const attrs = {}; for (const name of names) attrs[name] = take(geo.attrs[name].array, geo.attrs[name].itemSize);
    let index = null;
    if (stamp) { index = new geo.index.constructor(tris.length * 3); let o = 0; for (const t of tris) for (let c = 0; c < 3; c++) index[o++] = local[at(3 * t + c)]; }
    out.push({ key, position: take(p, 3), index, attrs });
    tileNo++;
  }
  return out;
}
