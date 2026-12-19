// #2240: the road bake -- a binary codec (RPB1) for the baked markings (left/right/hl/hr/dist per run) and road
// discs (ring heights). Pure: no three.js, no DOM, no fetch -- the same code runs in the pipeline (Node) and the
// browser. Mirrors fieldbake.js's FPB1 / terrainbake.js's TPB1 codecs.

// bump by hand on any change to hochrhein-roadbuild.js's output (markLines/keptRuns/surfFolds/surfTriAt) or the disc ring
export const ROAD_BAKE_VERSION = 1;

const MAGIC = 'RPB1';
const TILE = 500;   // m, the tile a record is grouped under (the 500 m cell its first point falls in)

/** The staleness key: the terrain bake's own key, chained (C4: the road bake loads only with the matching terrain bake). */
export function roadBakeKey(terrainKey) { return `${terrainKey}-r${ROAD_BAKE_VERSION}`; }

function assertFinite(arr) { for (let k = 0; k < arr.length; k++) if (!Number.isFinite(arr[k])) throw new Error('roadbake: non-finite value'); }
function toCm32(v) { const cm = Math.round(v * 100); if (cm > 2147483647 || cm < -2147483648) throw new Error('roadbake: value exceeds int32 range'); return cm; }
function deltaCm16(v, prev) { const cm = Math.round((v - prev) * 100); if (cm > 32767 || cm < -32768) throw new Error('roadbake: delta exceeds int16 range'); return cm; }
function deltaMm16(v, prev) { const mm = Math.round((v - prev) * 1000); if (mm > 65535 || mm < 0) throw new Error('roadbake: dist delta exceeds uint16 range (or goes backwards)'); return mm; }
function offsetCm16(v, ref) { const cm = Math.round((v - ref) * 100); if (cm > 32767 || cm < -32768) throw new Error('roadbake: offset exceeds int16 range'); return cm; }

// one marking run: order, its key/era flag, the dash/gap tile length, then n samples of (left.x, left.z, right.x,
// right.z, hl, hr) and the centre-line arc length (dist) -- the first sample absolute (int32 cm), the rest as
// int16 cm deltas + a uint16 mm delta of dist (dist[0] is always 0, as ribbonData's own dist -- never stored)
function encodeMarkRecord({ order, keyIndex, modern, tileLen, left, right, hl, hr, dist }) {
  const n = left.length;
  assertFinite(left.flat()); assertFinite(right.flat()); assertFinite(hl); assertFinite(hr); assertFinite(dist);
  if (n > 0 && dist[0] !== 0) throw new Error('roadbake: a run\'s first sample must be at arc length 0');
  const size = 4 + 1 + 1 + 2 + 4 + 4 + (n > 0 ? 24 : 0) + Math.max(0, n - 1) * 14;
  const buf = new ArrayBuffer(size), dv = new DataView(buf);
  let o = 0;
  dv.setUint32(o, order, true); o += 4;
  dv.setUint8(o, keyIndex); o += 1;
  dv.setUint8(o, modern ? 1 : 0); o += 1;
  dv.setUint16(o, 0, true); o += 2;
  dv.setFloat32(o, tileLen, true); o += 4;
  dv.setUint32(o, n, true); o += 4;
  if (n > 0) {
    dv.setInt32(o, toCm32(left[0][0]), true); o += 4;
    dv.setInt32(o, toCm32(left[0][1]), true); o += 4;
    dv.setInt32(o, toCm32(right[0][0]), true); o += 4;
    dv.setInt32(o, toCm32(right[0][1]), true); o += 4;
    dv.setInt32(o, toCm32(hl[0]), true); o += 4;
    dv.setInt32(o, toCm32(hr[0]), true); o += 4;
    for (let k = 1; k < n; k++) {
      dv.setInt16(o, deltaCm16(left[k][0], left[k - 1][0]), true); o += 2;
      dv.setInt16(o, deltaCm16(left[k][1], left[k - 1][1]), true); o += 2;
      dv.setInt16(o, deltaCm16(right[k][0], right[k - 1][0]), true); o += 2;
      dv.setInt16(o, deltaCm16(right[k][1], right[k - 1][1]), true); o += 2;
      dv.setInt16(o, deltaCm16(hl[k], hl[k - 1]), true); o += 2;
      dv.setInt16(o, deltaCm16(hr[k], hr[k - 1]), true); o += 2;
      dv.setUint16(o, deltaMm16(dist[k], dist[k - 1]), true); o += 2;
    }
  }
  return new Uint8Array(buf);
}

function decodeMarkRecord(dv, pos, end) {
  if (pos + 16 > end) throw new Error('roadbake: truncated mark record');
  const order = dv.getUint32(pos, true); pos += 4;
  const keyIndex = dv.getUint8(pos); pos += 1;
  const modern = !!dv.getUint8(pos); pos += 1;
  pos += 2;
  const tileLen = dv.getFloat32(pos, true); pos += 4;
  const n = dv.getUint32(pos, true); pos += 4;
  const left = new Array(n), right = new Array(n), hl = new Array(n), hr = new Array(n), dist = new Array(n);
  if (n > 0) {
    if (pos + 24 > end) throw new Error('roadbake: truncated mark record');
    left[0] = [dv.getInt32(pos, true) / 100, dv.getInt32(pos + 4, true) / 100]; pos += 8;
    right[0] = [dv.getInt32(pos, true) / 100, dv.getInt32(pos + 4, true) / 100]; pos += 8;
    hl[0] = dv.getInt32(pos, true) / 100; hr[0] = dv.getInt32(pos + 4, true) / 100; pos += 8;
    dist[0] = 0;
    if (pos + (n - 1) * 14 > end) throw new Error('roadbake: truncated mark record');
    for (let k = 1; k < n; k++) {
      const dlx = dv.getInt16(pos, true) / 100, dlz = dv.getInt16(pos + 2, true) / 100; pos += 4;
      const drx = dv.getInt16(pos, true) / 100, drz = dv.getInt16(pos + 2, true) / 100; pos += 4;
      const dhl = dv.getInt16(pos, true) / 100, dhr = dv.getInt16(pos + 2, true) / 100; pos += 4;
      const ddist = dv.getUint16(pos, true) / 1000; pos += 2;
      left[k] = [left[k - 1][0] + dlx, left[k - 1][1] + dlz];
      right[k] = [right[k - 1][0] + drx, right[k - 1][1] + drz];
      hl[k] = hl[k - 1] + dhl; hr[k] = hr[k - 1] + dhr; dist[k] = dist[k - 1] + ddist;
    }
  }
  return { record: { order, keyIndex, modern, tileLen, left, right, hl, hr, dist }, pos };
}

// one road disc: order, centre/radius, the era flag, the ring's vertex count (<= 255, A4: 60 for RingGeometry(0, r,
// 14, 3)), the height at centre (yRef) and n int16 cm offsets from it (the browser adds these straight to yRef)
function encodeDiscRecord({ order, x, z, r, modern, yRef, y }) {
  const n = y.length;
  assertFinite([x, z, r, yRef]); assertFinite(y);
  if (n > 255) throw new Error('roadbake: disc vertex count exceeds uint8 range');
  const size = 4 + 4 + 4 + 4 + 1 + 1 + 2 + 4 + n * 2;
  const buf = new ArrayBuffer(size), dv = new DataView(buf);
  let o = 0;
  dv.setUint32(o, order, true); o += 4;
  dv.setFloat32(o, x, true); o += 4;
  dv.setFloat32(o, z, true); o += 4;
  dv.setFloat32(o, r, true); o += 4;
  dv.setUint8(o, modern ? 1 : 0); o += 1;
  dv.setUint8(o, n); o += 1;
  dv.setUint16(o, 0, true); o += 2;
  dv.setFloat32(o, yRef, true); o += 4;
  for (let k = 0; k < n; k++) { dv.setInt16(o, offsetCm16(y[k], yRef), true); o += 2; }
  return new Uint8Array(buf);
}

function decodeDiscRecord(dv, pos, end) {
  if (pos + 24 > end) throw new Error('roadbake: truncated disc record');
  const order = dv.getUint32(pos, true); pos += 4;
  const x = dv.getFloat32(pos, true); pos += 4;
  const z = dv.getFloat32(pos, true); pos += 4;
  const r = dv.getFloat32(pos, true); pos += 4;
  const modern = !!dv.getUint8(pos); pos += 1;
  const n = dv.getUint8(pos); pos += 1;
  pos += 2;
  const yRef = dv.getFloat32(pos, true); pos += 4;
  if (pos + n * 2 > end) throw new Error('roadbake: truncated disc record');
  const y = new Array(n);
  for (let k = 0; k < n; k++) { y[k] = yRef + dv.getInt16(pos, true) / 100; pos += 2; }
  return { record: { order, x, z, r, modern, yRef, y }, pos };
}

/**
 * Encodes the baked markings and road discs as RPB1.
 * @param {object} opts
 * @param {string} opts.terrainKey  the baked terrain's `bakeKey(...)` for this profile (C4: the roads load only with it)
 * @param {string} opts.profile  `'full'` | `'light'`
 * @param {{key: string, spec: object}[]} opts.keys  marking keys in first-seen order (markingRuns' own)
 * @param {{keyIndex: number, modern: boolean, tileLen: number, left: number[][], right: number[][], hl: number[], hr: number[], dist: number[]}[]} opts.marks  in markingRuns order
 * @param {{x: number, z: number, r: number, modern: boolean, yRef: number, y: number[]}[]} opts.discs  endDiscs then junctionDiscs order
 * @returns {Uint8Array}
 */
export function encodeRoadBake({ terrainKey, profile, keys, marks, discs }) {
  const key = roadBakeKey(terrainKey);
  const markTiles = new Map(), discTiles = new Map();
  const addTo = (map, tx, tz, rec) => { const tk = tx + ',' + tz; let t = map.get(tk); if (!t) map.set(tk, t = { tx, tz, records: [] }); t.records.push(rec); };
  marks.forEach((m, order) => addTo(markTiles, Math.floor((m.left[0]?.[0] ?? 0) / TILE), Math.floor((m.left[0]?.[1] ?? 0) / TILE), { ...m, order }));
  discs.forEach((d, order) => addTo(discTiles, Math.floor(d.x / TILE), Math.floor(d.z / TILE), { ...d, order }));

  const section = (tiles, encodeRecord) => {
    const chunks = [], tileHeader = []; let offset = 0;
    for (const { tx, tz, records } of tiles.values()) {
      const start = offset;
      for (const rec of records) { const buf = encodeRecord(rec); chunks.push(buf); offset += buf.byteLength; }
      tileHeader.push({ tx, tz, offset: start, count: records.length });
    }
    return { chunks, tileHeader, bytes: offset };
  };
  const markSection = section(markTiles, encodeMarkRecord);
  const discSection = section(discTiles, encodeDiscRecord);

  const header = {
    format: MAGIC, version: ROAD_BAKE_VERSION, key, terrainKey, profile, keys, tile: TILE,
    marks: { tiles: markSection.tileHeader, count: marks.length },
    discs: { tiles: discSection.tileHeader, count: discs.length },
  };
  const headerBytes = new TextEncoder().encode(JSON.stringify(header));
  const out = new Uint8Array(4 + 4 + headerBytes.length + markSection.bytes + discSection.bytes);
  const dv = new DataView(out.buffer);
  out.set(new TextEncoder().encode(MAGIC), 0);
  dv.setUint32(4, headerBytes.length, true);
  out.set(headerBytes, 8);
  let pos = 8 + headerBytes.length;
  for (const buf of [...markSection.chunks, ...discSection.chunks]) { out.set(buf, pos); pos += buf.byteLength; }
  return out;
}

/**
 * Decodes an RPB1 buffer.
 * @param {Uint8Array} u8
 * @returns {{ header: object, marks: object[], discs: object[] }}  marks/discs sorted back into their original (order) sequence
 */
export function decodeRoadBake(u8) {
  if (u8.byteLength < 8) throw new Error('roadbake: truncated header');
  if (new TextDecoder().decode(u8.subarray(0, 4)) !== MAGIC) throw new Error('roadbake: bad magic');
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const headerLen = dv.getUint32(4, true);
  if (8 + headerLen > u8.byteLength) throw new Error('roadbake: truncated header');
  const header = JSON.parse(new TextDecoder().decode(u8.subarray(8, 8 + headerLen)));
  if (header.format !== MAGIC || header.version !== ROAD_BAKE_VERSION) throw new Error('roadbake: bad version');
  let pos = 8 + headerLen;
  const end = u8.byteLength;
  const marks = [];
  for (let i = 0; i < header.marks.count; i++) { const { record, pos: next } = decodeMarkRecord(dv, pos, end); pos = next; marks.push(record); }
  const discs = [];
  for (let i = 0; i < header.discs.count; i++) { const { record, pos: next } = decodeDiscRecord(dv, pos, end); pos = next; discs.push(record); }
  marks.sort((a, b) => a.order - b.order);
  discs.sort((a, b) => a.order - b.order);
  return { header, marks, discs };
}
