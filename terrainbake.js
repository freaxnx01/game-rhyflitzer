// #2215: the terrain patch bake -- a 32-bit FNV-1a hash/key for staleness, and the TPB1 binary codec for the baked
// cut/fit cells. Pure: no three.js, no DOM, no fetch -- the same code runs in the pipeline (Node) and the browser.

export const BAKE_VERSION = 1;   // bump by hand on any change to terrainpatch.js's output

const MAGIC = 'TPB1';
const TILE = 500;   // m, the tile a record is grouped under (the cell's south-west corner)

/** 32-bit FNV-1a of a byte array, as an 8-hex-digit lowercase string. */
export function fnv1a(bytes) {
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** The staleness key: the two input files' bytes, the fit density and the bake format together. */
export function bakeKey({ worldHash, terrainHash, fitN }) {
  return `${worldHash}-${terrainHash}-n${fitN}-v${BAKE_VERSION}`;
}

function cellXZ(key, grid) {
  const [i, j] = key.split(',').map(Number);
  return { i, j, x: grid.x0 + i * grid.dx, z: grid.z0 + j * grid.dz };
}

function assertFinite(p) { for (let k = 0; k < p.length; k++) if (!Number.isFinite(p[k])) throw new Error('terrainbake: non-finite value'); }
function minOf(p) { let m = Infinity; for (let k = 0; k < p.length; k++) if (p[k] < m) m = p[k]; return m; }
function toCm(v, ref) {
  const cm = Math.round((v - ref) * 100);
  if (cm > 32767 || cm < -32768) throw new Error('terrainbake: offset exceeds int16 range');
  return cm;
}

// one record: i, j, kind (0 cut, 1 fit), flags (1 base present, 2 flips present), a float32 ref and int16 cm
// offsets from it for `p`; a base adds its own ref + offsets, flips add CUT_N^2 raw bytes
function encodeRecord({ i, j, kind, p, base, flips }) {
  assertFinite(p); if (base) assertFinite(base);
  const n = p.length, flags = (base ? 1 : 0) | (flips ? 2 : 0);
  const size = 4 + 4 + 1 + 1 + 2 + 4 + n * 2 + (base ? 4 + n * 2 : 0) + (flips ? flips.length : 0);
  const buf = new ArrayBuffer(size), dv = new DataView(buf);
  let o = 0;
  dv.setInt32(o, i, true); o += 4;
  dv.setInt32(o, j, true); o += 4;
  dv.setUint8(o, kind); o += 1;
  dv.setUint8(o, flags); o += 1;
  dv.setUint16(o, 0, true); o += 2;
  const ref = minOf(p);
  dv.setFloat32(o, ref, true); o += 4;
  for (let k = 0; k < n; k++) { dv.setInt16(o, toCm(p[k], ref), true); o += 2; }
  if (base) {
    const bref = minOf(base);
    dv.setFloat32(o, bref, true); o += 4;
    for (let k = 0; k < n; k++) { dv.setInt16(o, toCm(base[k], bref), true); o += 2; }
  }
  if (flips) { new Uint8Array(buf, o, flips.length).set(flips); o += flips.length; }
  return new Uint8Array(buf);
}

/**
 * Encodes the baked cut/fit cells as TPB1.
 * @param {object} opts
 * @param {string} opts.key  `bakeKey(...)`
 * @param {string} opts.profile  `'full'` | `'light'`
 * @param {number} opts.fitN
 * @param {number} opts.CUT_N
 * @param {{x0: number, z0: number, dx: number, dz: number}} opts.grid  the terrain grid (TGRID), for the cell -> world -> tile mapping
 * @param {Map<string, {p: Float32Array, base: ?Float32Array, flips: ?Uint8Array}>} opts.cut
 * @param {Map<string, Float32Array>} opts.fit
 * @returns {Uint8Array}
 */
export function encodeTerrainBake({ key, profile, fitN, CUT_N, grid, cut, fit }) {
  const tiles = new Map();   // "tx,tz" -> { tx, tz, records: [] }
  const addTo = (tx, tz, rec) => { const tk = tx + ',' + tz; let t = tiles.get(tk); if (!t) tiles.set(tk, t = { tx, tz, records: [] }); t.records.push(rec); };
  for (const [ck, c] of cut) { const { i, j, x, z } = cellXZ(ck, grid); addTo(Math.floor(x / TILE), Math.floor(z / TILE), { i, j, kind: 0, p: c.p, base: c.base, flips: c.flips }); }
  for (const [ck, p] of fit) { const { i, j, x, z } = cellXZ(ck, grid); addTo(Math.floor(x / TILE), Math.floor(z / TILE), { i, j, kind: 1, p, base: null, flips: null }); }

  const chunks = [], tileHeader = []; let offset = 0;
  for (const { tx, tz, records } of tiles.values()) {
    const start = offset;
    for (const rec of records) { const buf = encodeRecord(rec); chunks.push(buf); offset += buf.byteLength; }
    tileHeader.push({ tx, tz, offset: start, count: records.length });
  }
  const header = { format: MAGIC, version: BAKE_VERSION, key, profile, fitN, CUT_N, tile: TILE, tiles: tileHeader, counts: { cut: cut.size, fit: fit.size } };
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
 * Decodes a TPB1 buffer.
 * @param {Uint8Array} u8
 * @returns {{ header: object, cut: {key: string, p: Float32Array, base: ?Float32Array, flips: ?Uint8Array}[], fit: {key: string, p: Float32Array}[] }}
 */
export function decodeTerrainBake(u8) {
  if (u8.byteLength < 8) throw new Error('terrainbake: truncated header');
  if (new TextDecoder().decode(u8.subarray(0, 4)) !== MAGIC) throw new Error('terrainbake: bad magic');
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const headerLen = dv.getUint32(4, true);
  if (8 + headerLen > u8.byteLength) throw new Error('terrainbake: truncated header');
  const header = JSON.parse(new TextDecoder().decode(u8.subarray(8, 8 + headerLen)));
  if (header.format !== MAGIC || header.version !== BAKE_VERSION) throw new Error('terrainbake: bad version');
  let pos = 8 + headerLen;
  const cut = [], fit = [], total = header.counts.cut + header.counts.fit;
  for (let r = 0; r < total; r++) {
    if (pos + 12 > u8.byteLength) throw new Error('terrainbake: truncated record');
    const i = dv.getInt32(pos, true); pos += 4;
    const j = dv.getInt32(pos, true); pos += 4;
    const kind = dv.getUint8(pos); pos += 1;
    const flags = dv.getUint8(pos); pos += 1;
    pos += 2;
    if (pos + 4 > u8.byteLength) throw new Error('terrainbake: truncated record');
    const ref = dv.getFloat32(pos, true); pos += 4;
    const n = kind === 0 ? (header.CUT_N + 1) ** 2 : (header.fitN + 1) ** 2;
    if (pos + n * 2 > u8.byteLength) throw new Error('terrainbake: truncated record');
    const p = new Float32Array(n);
    for (let k = 0; k < n; k++) { p[k] = ref + dv.getInt16(pos, true) / 100; pos += 2; }
    let base = null, flips = null;
    if (flags & 1) {
      if (pos + 4 + n * 2 > u8.byteLength) throw new Error('terrainbake: truncated record');
      const bref = dv.getFloat32(pos, true); pos += 4;
      base = new Float32Array(n);
      for (let k = 0; k < n; k++) { base[k] = bref + dv.getInt16(pos, true) / 100; pos += 2; }
    }
    if (flags & 2) {
      const flen = header.CUT_N ** 2;
      if (pos + flen > u8.byteLength) throw new Error('terrainbake: truncated record');
      flips = u8.slice(pos, pos + flen); pos += flen;
    }
    const key = i + ',' + j;
    if (kind === 0) cut.push({ key, p, base, flips }); else fit.push({ key, p });
  }
  return { header, cut, fit };
}
