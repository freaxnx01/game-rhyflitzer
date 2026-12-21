// #2240: the road bake -- a binary codec (RPB1) for the baked markings (left/right/hl/hr/dist per run) and road
// discs (ring heights). Pure: no three.js, no DOM, no fetch -- the same code runs in the pipeline (Node) and the
// browser. Mirrors fieldbake.js's FPB1 / terrainbake.js's TPB1 codecs.

// bump by hand on any change to hochrhein-roadbuild.js's output (markLines/keptRuns/surfFolds/surfTriAt, ribbonFrame/
// ribbonHeights/ribbonFinish) or the disc ring. v2 (#2240 A2): adds the ribbons section (each road's pre-extension
// edge heights, hl/hr as float32) -- an RPB1 (v1) file is rejected like a bad magic, the whole roads bake falls back live.
// v3 (#2200): adds the rails and bounds sections (each L.rail / L.boundaries line's edge heights, RB.lineHeights -- the
// rail's #290 lift included), same record as a road ribbon's.
export const ROAD_BAKE_VERSION = 3;

const MAGIC = 'RPB1';
const TILE = 500;   // m, the tile a record is grouped under (the 500 m cell its first point falls in)

/** The staleness key: the terrain bake's own key, chained (C4: the road bake loads only with the matching terrain bake). */
export function roadBakeKey(terrainKey) { return `${terrainKey}-r${ROAD_BAKE_VERSION}`; }

function assertFinite(arr) { for (let k = 0; k < arr.length; k++) if (!Number.isFinite(arr[k])) throw new Error('roadbake: non-finite value'); }
function toCm32(v) { const cm = Math.round(v * 100); if (cm > 2147483647 || cm < -2147483648) throw new Error('roadbake: value exceeds int32 range'); return cm; }
function deltaCm16(cm, prevCm) { const d = cm - prevCm; if (d > 32767 || d < -32768) throw new Error('roadbake: delta exceeds int16 range'); return d; }
function deltaMm16(mm, prevMm) { const d = mm - prevMm; if (d > 65535 || d < 0) throw new Error('roadbake: dist delta exceeds uint16 range (or goes backwards)'); return d; }
function offsetCm16(v, ref) { const cm = Math.round((v - ref) * 100); if (cm > 32767 || cm < -32768) throw new Error('roadbake: offset exceeds int16 range'); return cm; }

// one marking run: order, its key/era flag, the dash/gap tile length, then n samples of (left.x, left.z, right.x,
// right.z, hl, hr) and the centre-line arc length (dist) -- the first sample absolute (int32 cm), the rest as
// int16 cm deltas + a uint16 mm delta of dist (dist[0] is always 0, as ribbonData's own dist -- never stored).
// Every value is rounded to the cm (dist to the mm) first and the deltas taken between those rounded values, so the
// decoder's running sum lands on each rounded value: deltas of the exact values would add their rounding errors up
// along the run (1.7 m on the full bake's longest run, 1055 samples).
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
    const cm = (k) => [left[k][0], left[k][1], right[k][0], right[k][1], hl[k], hr[k]].map(toCm32);
    let prev = cm(0), prevMm = 0;
    for (let k = 1; k < n; k++) {
      const cur = cm(k), mm = Math.round(dist[k] * 1000);
      for (let j = 0; j < 6; j++) { dv.setInt16(o, deltaCm16(cur[j], prev[j]), true); o += 2; }
      dv.setUint16(o, deltaMm16(mm, prevMm), true); o += 2;
      prev = cur; prevMm = mm;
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
    // the running sums stay in integer cm/mm (exact), divided per sample -- summing the divided deltas drifts in float
    const cm = [0, 1, 2, 3, 4, 5].map((j) => dv.getInt32(pos + j * 4, true)); pos += 24;
    let mm = 0;
    const put = (k) => { left[k] = [cm[0] / 100, cm[1] / 100]; right[k] = [cm[2] / 100, cm[3] / 100]; hl[k] = cm[4] / 100; hr[k] = cm[5] / 100; dist[k] = mm / 1000; };
    put(0);
    if (pos + (n - 1) * 14 > end) throw new Error('roadbake: truncated mark record');
    for (let k = 1; k < n; k++) {
      for (let j = 0; j < 6; j++) { cm[j] += dv.getInt16(pos, true); pos += 2; }
      mm += dv.getUint16(pos, true); pos += 2;
      put(k);
    }
  }
  return { record: { order, keyIndex, modern, tileLen, left, right, hl, hr, dist }, pos };
}

// #2240 (A2, Task 2): one road ribbon's pre-extension edge heights (hochrhein-roadbuild.js's ribbonHeights output --
// before the #1231 lim extension ribbonFinish applies live) -- n samples of hl/hr as plain float32 (no cm
// quantisation: the browser's own road geometry already stores heights as float32, so this is the exact value it
// would compute live, within three.js's own float32 rounding, not an extra lossy step). In roadIndex order (array
// index = roadIndex, the index buildRoadSurfaces assigns as it iterates the non-bridge roads) -- no order field.
function encodeRibbonRecord({ n, hl, hr }) {
  assertFinite(hl); assertFinite(hr);
  if (hl.length !== n || hr.length !== n) throw new Error('roadbake: ribbon record length mismatch');
  const buf = new ArrayBuffer(4 + n * 8), dv = new DataView(buf);
  let o = 0;
  dv.setUint32(o, n, true); o += 4;
  for (let k = 0; k < n; k++) { dv.setFloat32(o, hl[k], true); o += 4; }
  for (let k = 0; k < n; k++) { dv.setFloat32(o, hr[k], true); o += 4; }
  return new Uint8Array(buf);
}

function decodeRibbonRecord(dv, pos, end) {
  if (pos + 4 > end) throw new Error('roadbake: truncated ribbon record');
  const n = dv.getUint32(pos, true); pos += 4;
  if (pos + n * 8 > end) throw new Error('roadbake: truncated ribbon record');
  const hl = new Float32Array(n), hr = new Float32Array(n);
  for (let k = 0; k < n; k++) { hl[k] = dv.getFloat32(pos, true); pos += 4; }
  for (let k = 0; k < n; k++) { hr[k] = dv.getFloat32(pos, true); pos += 4; }
  return { record: { n, hl, hr }, pos };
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
 * Encodes the baked ribbon heights, rail heights, markings and road discs (RPB1 magic, version ROAD_BAKE_VERSION).
 * @param {object} opts
 * @param {string} opts.terrainKey  the baked terrain's `bakeKey(...)` for this profile (C4: the roads load only with it)
 * @param {string} opts.profile  `'full'` | `'light'`
 * @param {{key: string, spec: object}[]} opts.keys  marking keys in first-seen order (markingRuns' own)
 * @param {{keyIndex: number, modern: boolean, tileLen: number, left: number[][], right: number[][], hl: number[], hr: number[], dist: number[]}[]} opts.marks  in markingRuns order
 * @param {{x: number, z: number, r: number, modern: boolean, yRef: number, y: number[]}[]} opts.discs  endDiscs then junctionDiscs order
 * @param {{n: number, hl: Float32Array, hr: Float32Array}[]} [opts.ribbons]  #2240 (A2): one per road buildRoadSurfaces
 *   emits, in its own iteration order (array index = roadIndex) -- the pre-extension edge heights (ribbonHeights'
 *   own output). Defaults to `[]` so marks/discs-only callers (tests) are unaffected.
 * @param {{n: number, hl: Float32Array, hr: Float32Array}[]} [opts.rails]  #2200: one per L.rail line, in its order --
 *   the rail ribbon's edge heights (RB.lineHeights('rail'), the #290 lift included). Defaults to `[]`.
 * @param {{n: number, hl: Float32Array, hr: Float32Array}[]} [opts.bounds]  #2200: one per L.boundaries line, in its order
 *   (RB.lineHeights('boundary')). Defaults to `[]`.
 * @returns {Uint8Array}
 */
export function encodeRoadBake({ terrainKey, profile, keys, marks, discs, ribbons = [], rails = [], bounds = [] }) {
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
  // #2240 (A2): ribbons are not tiled -- array index = roadIndex already answers heightsFor's own lookup, no
  // spatial query needed (unlike marks/discs, which SURF_GRID-style streaming may one day want by tile)
  const ribbonChunks = ribbons.map(encodeRibbonRecord);
  const ribbonBytes = ribbonChunks.reduce((s, b) => s + b.byteLength, 0);
  const railChunks = [...rails, ...bounds].map(encodeRibbonRecord), railBytes = railChunks.reduce((s, b) => s + b.byteLength, 0);   // rails, then bounds
  const markSection = section(markTiles, encodeMarkRecord);
  const discSection = section(discTiles, encodeDiscRecord);

  const header = {
    format: MAGIC, version: ROAD_BAKE_VERSION, key, terrainKey, profile, keys, tile: TILE,
    ribbons: { count: ribbons.length },
    rails: { count: rails.length },
    bounds: { count: bounds.length },
    marks: { tiles: markSection.tileHeader, count: marks.length },
    discs: { tiles: discSection.tileHeader, count: discs.length },
  };
  const headerBytes = new TextEncoder().encode(JSON.stringify(header));
  const out = new Uint8Array(4 + 4 + headerBytes.length + ribbonBytes + railBytes + markSection.bytes + discSection.bytes);
  const dv = new DataView(out.buffer);
  out.set(new TextEncoder().encode(MAGIC), 0);
  dv.setUint32(4, headerBytes.length, true);
  out.set(headerBytes, 8);
  let pos = 8 + headerBytes.length;
  for (const buf of [...ribbonChunks, ...railChunks, ...markSection.chunks, ...discSection.chunks]) { out.set(buf, pos); pos += buf.byteLength; }
  return out;
}

/**
 * Decodes an RPB2 buffer.
 * @param {Uint8Array} u8
 * @returns {{ header: object, ribbons: object[], rails: object[], bounds: object[], marks: object[], discs: object[] }}  ribbons in roadIndex order, rails/bounds in L.rail/L.boundaries order; marks/discs sorted back into their original (order) sequence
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
  const ribbons = [];
  for (let i = 0; i < header.ribbons.count; i++) { const { record, pos: next } = decodeRibbonRecord(dv, pos, end); pos = next; ribbons.push(record); }
  const rails = [];
  for (let i = 0; i < header.rails.count; i++) { const { record, pos: next } = decodeRibbonRecord(dv, pos, end); pos = next; rails.push(record); }
  const bounds = [];
  for (let i = 0; i < header.bounds.count; i++) { const { record, pos: next } = decodeRibbonRecord(dv, pos, end); pos = next; bounds.push(record); }
  const marks = [];
  for (let i = 0; i < header.marks.count; i++) { const { record, pos: next } = decodeMarkRecord(dv, pos, end); pos = next; marks.push(record); }
  const discs = [];
  for (let i = 0; i < header.discs.count; i++) { const { record, pos: next } = decodeDiscRecord(dv, pos, end); pos = next; discs.push(record); }
  marks.sort((a, b) => a.order - b.order);
  discs.sort((a, b) => a.order - b.order);
  return { header, ribbons, rails, bounds, marks, discs };
}
