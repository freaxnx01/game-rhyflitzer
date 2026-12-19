// #2212: the field-ground bake -- a binary codec (FPB1) for the baked light-profile field heights. Pure: no three.js,
// no DOM, no fetch -- the same code runs in the pipeline (Node) and the browser. Mirrors terrainbake.js's TPB1 codec.
// #2285 (A1): FPB2 adds each parcel's 2D topology (pts, tris) alongside the heights, so the browser's baked path can
// skip fieldTopology (triangulate + subdivideTris + cutRect) entirely instead of only skipping the lift (meshLift).

// bump by hand on any change to the light field output: fielddrape.js, subdivideTris/cutRect/meshLift in world.js,
// triangulate.js, or the depot rect (depot.js)
export const FIELD_BAKE_VERSION = 2;

const MAGIC = 'FPB2';
const TILE = 500;   // m, the tile a record is grouped under (the 500 m cell its parcel's centroid falls in)

function assertFinite(y) { for (let k = 0; k < y.length; k++) if (!Number.isFinite(y[k])) throw new Error('fieldbake: non-finite value'); }
function minOf(y) { let m = Infinity; for (let k = 0; k < y.length; k++) if (y[k] < m) m = y[k]; return m === Infinity ? 0 : m; }
function toCm(v, ref) {
  const cm = Math.round((v - ref) * 100);
  if (cm > 32767 || cm < -32768) throw new Error('fieldbake: offset exceeds int16 range');
  return cm;
}

// one record: list (0 today, 1 1952), a reserved byte and uint16, the parcel's index into that list, its point count
// n, its triangle count tnum, a float32 ref (the min of y) and n int16 cm height offsets from it, then the topology:
// n (x, z) float32 pairs and tnum (a, b, c) uint32 triples, indices into the point list above; n = 0 for a parcel
// with no triangles. pts/tris mirror fieldTopology(f, opts)'s own `{ pts: [[x, z]...], tris: [[a, b, c]...] }` shape.
function encodeRecord({ list, index, y, pts = [], tris = [] }) {
  assertFinite(y);
  const n = y.length, tnum = tris.length;
  const size = 1 + 1 + 2 + 4 + 4 + 4 + 4 + n * 2 + n * 8 + tnum * 12;
  const buf = new ArrayBuffer(size), dv = new DataView(buf);
  let o = 0;
  dv.setUint8(o, list); o += 1;
  dv.setUint8(o, 0); o += 1;
  dv.setUint16(o, 0, true); o += 2;
  dv.setUint32(o, index, true); o += 4;
  dv.setUint32(o, n, true); o += 4;
  dv.setUint32(o, tnum, true); o += 4;
  const ref = minOf(y);
  dv.setFloat32(o, ref, true); o += 4;
  for (let k = 0; k < n; k++) { dv.setInt16(o, toCm(y[k], ref), true); o += 2; }
  for (let k = 0; k < n; k++) { dv.setFloat32(o, pts[k][0], true); o += 4; dv.setFloat32(o, pts[k][1], true); o += 4; }
  for (let k = 0; k < tnum; k++) { dv.setUint32(o, tris[k][0], true); o += 4; dv.setUint32(o, tris[k][1], true); o += 4; dv.setUint32(o, tris[k][2], true); o += 4; }
  return new Uint8Array(buf);
}

/**
 * Encodes the baked light-profile field heights and topology as FPB2.
 * @param {object} opts
 * @param {string} opts.terrainKey  the light terrain bake's `bakeKey(...)` (C4: the fields load only with it)
 * @param {string} opts.profile  `'light'`
 * @param {{ list: 0|1, index: number, cx: number, cz: number, y: Float32Array, pts: number[][], tris: number[][] }[]} opts.records
 * @returns {Uint8Array}
 */
export function encodeFieldBake({ terrainKey, profile, records }) {
  const tiles = new Map();   // "tx,tz" -> { tx, tz, records: [] }
  const addTo = (tx, tz, rec) => { const tk = tx + ',' + tz; let t = tiles.get(tk); if (!t) tiles.set(tk, t = { tx, tz, records: [] }); t.records.push(rec); };
  const counts = [0, 0];
  for (const r of records) { addTo(Math.floor(r.cx / TILE), Math.floor(r.cz / TILE), r); counts[r.list]++; }

  const chunks = [], tileHeader = []; let offset = 0;
  for (const { tx, tz, records: recs } of tiles.values()) {
    const start = offset;
    for (const rec of recs) { const buf = encodeRecord(rec); chunks.push(buf); offset += buf.byteLength; }
    tileHeader.push({ tx, tz, offset: start, count: recs.length });
  }
  const header = { format: MAGIC, version: FIELD_BAKE_VERSION, terrainKey, profile, tile: TILE, tiles: tileHeader, counts };
  const headerBytes = new TextEncoder().encode(JSON.stringify(header));
  const out = new Uint8Array(4 + 4 + headerBytes.length + offset);
  const dv = new DataView(out.buffer);
  out.set(new TextEncoder().encode(MAGIC), 0);
  dv.setUint32(4, headerBytes.length, true);
  out.set(headerBytes, 8);
  let pos = 8 + headerBytes.length;
  for (const buf of chunks) { out.set(buf, pos); pos += buf.byteLength; }
  return out;
}

/**
 * Decodes an FPB2 buffer.
 * @param {Uint8Array} u8
 * @returns {{ header: object, lists: [Map<number, { y: Float32Array, pts: Float32Array, tris: Uint32Array }>, Map<number, { y: Float32Array, pts: Float32Array, tris: Uint32Array }>] }}
 */
export function decodeFieldBake(u8) {
  if (u8.byteLength < 8) throw new Error('fieldbake: truncated header');
  if (new TextDecoder().decode(u8.subarray(0, 4)) !== MAGIC) throw new Error('fieldbake: bad magic');
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const headerLen = dv.getUint32(4, true);
  if (8 + headerLen > u8.byteLength) throw new Error('fieldbake: truncated header');
  const header = JSON.parse(new TextDecoder().decode(u8.subarray(8, 8 + headerLen)));
  if (header.format !== MAGIC || header.version !== FIELD_BAKE_VERSION) throw new Error('fieldbake: bad version');
  let pos = 8 + headerLen;
  const total = header.counts[0] + header.counts[1];
  const lists = [new Map(), new Map()];
  for (let r = 0; r < total; r++) {
    if (pos + 16 > u8.byteLength) throw new Error('fieldbake: truncated record');
    const list = dv.getUint8(pos); pos += 1;
    pos += 1; pos += 2;   // reserved
    const index = dv.getUint32(pos, true); pos += 4;
    const n = dv.getUint32(pos, true); pos += 4;
    const tnum = dv.getUint32(pos, true); pos += 4;
    if (pos + 4 > u8.byteLength) throw new Error('fieldbake: truncated record');
    const ref = dv.getFloat32(pos, true); pos += 4;
    if (pos + n * 2 > u8.byteLength) throw new Error('fieldbake: truncated record');
    const y = new Float32Array(n);
    for (let k = 0; k < n; k++) { y[k] = ref + dv.getInt16(pos, true) / 100; pos += 2; }
    if (pos + n * 8 > u8.byteLength) throw new Error('fieldbake: truncated record');
    const pts = new Float32Array(n * 2);
    for (let k = 0; k < n * 2; k++) { pts[k] = dv.getFloat32(pos, true); pos += 4; }
    if (pos + tnum * 12 > u8.byteLength) throw new Error('fieldbake: truncated record');
    const tris = new Uint32Array(tnum * 3);
    for (let k = 0; k < tnum * 3; k++) { tris[k] = dv.getUint32(pos, true); pos += 4; }
    if (list !== 0 && list !== 1) throw new Error('fieldbake: bad list index');
    lists[list].set(index, { y, pts, tris });
  }
  return { header, lists };
}
