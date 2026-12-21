// #2200: the ground bake (GPB1) -- what the ground stage still asked live per vertex of the light ground plane and
// of every cut/fit patch (1.2 M vertices): is this vertex on the riverbed (riverDist, openWaterAt, the abutment
// check) and in a wood (FOREST.inside), and the riverbed's own height there; plus the streams' draped edge heights
// (ribbonHeights: terrainH + #290's lift, the stream ribbons' whole cost). All of it exact: a flag byte per vertex,
// the bed heights as the float32 the position attribute stores, the stream heights as the float64 surface the
// stream queries read -- so the drawn ground and every height query are bit for bit the live build's.
// The heights themselves (terrainH) stay live: a float32 height per vertex is ~4 MB, past the 5 MB light budget.
// Pure: no three.js, no DOM, no fetch -- the same code runs in the pipeline (Node) and the browser.

export const GROUND_BAKE_VERSION = 1;   // bump by hand on any change to groundSample (groundpatches.js), the patch cell order/vertex order, bedDepth or ribbonHeights
const MAGIC = 'GPB1';
export const BED = 1, WOOD = 2;   // the flag bits

/** The staleness key: the terrain bake's own key, chained (as fineBakeKey / roadBakeKey). */
export function groundBakeKey(terrainKey) { return `${terrainKey}-g${GROUND_BAKE_VERSION}`; }

// a typed array's bytes stored plane by plane (all first bytes, then all second ...): floats gzip to about two thirds
function planes(arr) {
  const raw = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength), w = arr.BYTES_PER_ELEMENT, N = arr.length, out = new Uint8Array(raw.length);
  for (let k = 0; k < N; k++) for (let b = 0; b < w; b++) out[b * N + k] = raw[k * w + b];
  return out;
}
function unplanes(body, Type, N) {
  const arr = new Type(N), raw = new Uint8Array(arr.buffer), w = Type.BYTES_PER_ELEMENT;
  for (let b = 0; b < w; b++) { const o = b * N; for (let k = 0; k < N; k++) raw[k * w + b] = body[o + k]; }
  return arr;
}
function assertFinite(a) { for (let k = 0; k < a.length; k++) if (!Number.isFinite(a[k])) throw new Error('groundbake: non-finite value'); }

/**
 * Encodes the ground bake as GPB1.
 * @param {object} opts
 * @param {string} opts.key  `groundBakeKey(...)`
 * @param {string} opts.profile
 * @param {{ nx: number, nz: number, flags: Uint8Array, bedY: Float32Array }} opts.plane  one flag per plane vertex, in
 *   groundPlaneArrays' order, and the bed vertices' heights in that order
 * @param {{ i: number, j: number, n: number, flags: Uint8Array, bedY: Float32Array }[]} opts.cells  the patch cells in
 *   the ground stage's build order, each with its (n + 1)^2 flags and its bed heights
 * @param {{ index: number, hl: ArrayLike<number>, hr: ArrayLike<number> }[]} opts.streams  L.streams[index]'s edge heights
 * @returns {Uint8Array}
 */
export function encodeGroundBake({ key, profile, plane, cells, streams }) {
  const W1 = plane.nx + 1, planeVerts = W1 * (plane.nz + 1);
  if (plane.flags.length !== planeVerts) throw new Error('groundbake: plane flag count mismatch');
  const cellNo = new Uint32Array(cells.length), cellN = new Uint8Array(cells.length);
  let flagLen = planeVerts, bedLen = plane.bedY.length;
  cells.forEach(({ i, j, n, flags, bedY }, k) => {
    if (!(i >= 0 && i <= plane.nx && j >= 0 && j <= plane.nz)) throw new Error('groundbake: cell outside the grid');
    if (flags.length !== (n + 1) * (n + 1) || n > 255) throw new Error('groundbake: cell flag count mismatch');
    cellNo[k] = j * W1 + i; cellN[k] = n; flagLen += flags.length; bedLen += bedY.length;
  });
  const flags = new Uint8Array(flagLen), bedY = new Float32Array(bedLen);
  flags.set(plane.flags, 0); bedY.set(plane.bedY, 0);
  let fo = planeVerts, bo = plane.bedY.length;
  for (const c of cells) { flags.set(c.flags, fo); fo += c.flags.length; bedY.set(c.bedY, bo); bo += c.bedY.length; }
  assertFinite(bedY);
  let bedCount = 0; for (let k = 0; k < flagLen; k++) if (flags[k] & BED) bedCount++;
  if (bedCount !== bedLen) throw new Error('groundbake: bed height count does not match the bed flags');
  const streamIndex = new Uint32Array(streams.length), streamPts = new Uint32Array(streams.length);
  let ptsTotal = 0;
  streams.forEach(({ index, hl, hr }, k) => { if (hl.length !== hr.length) throw new Error('groundbake: stream edge length mismatch'); streamIndex[k] = index; streamPts[k] = hl.length; ptsTotal += hl.length; });
  const heights = new Float64Array(ptsTotal * 2);
  let ho = 0; for (const { hl, hr } of streams) { heights.set(hl, ho); heights.set(hr, ho + hl.length); ho += hl.length * 2; }
  assertFinite(heights);
  const header = { format: MAGIC, version: GROUND_BAKE_VERSION, key, profile, nx: plane.nx, nz: plane.nz,
    counts: { cells: cells.length, flags: flagLen, bed: bedLen, streams: streams.length, streamPts: ptsTotal } };
  const sections = [planes(cellNo), cellN, flags, planes(bedY), planes(streamIndex), planes(streamPts), planes(heights)];
  const headerBytes = new TextEncoder().encode(JSON.stringify(header));
  const out = new Uint8Array(8 + headerBytes.length + sections.reduce((s, a) => s + a.length, 0));
  out.set(new TextEncoder().encode(MAGIC), 0);
  new DataView(out.buffer).setUint32(4, headerBytes.length, true);
  out.set(headerBytes, 8);
  let pos = 8 + headerBytes.length; for (const s of sections) { out.set(s, pos); pos += s.length; }
  return out;
}

/**
 * #2200: the per-cell lookup the ground stage uses: find(i, j, n, k) -> the bake's index of patch cell (i, j) at
 * density n, or -1 when the bake lacks it (that cell samples live). The bake keeps the stage's own cell order, so cell
 * k is tried first; any other cell is found by its number (a map built on the first miss), and the next guess follows it.
 * @param {ReturnType<typeof decodeGroundBake>} decoded
 */
export function groundCellFinder(decoded) {
  const { cells: { count, no, n: dens }, header: { nx, nz } } = decoded, W1 = nx + 1;
  let byNo = null, next = 0;
  return (i, j, n, k) => {
    if (!(i >= 0 && i <= nx && j >= 0 && j <= nz)) return -1;
    const c = j * W1 + i;
    if (next < count && no[next] === c && dens[next] === n) return next++;
    if (k < count && no[k] === c && dens[k] === n) { next = k + 1; return k; }
    if (!byNo) { byNo = new Map(); for (let b = 0; b < count; b++) byNo.set(no[b] * 256 + dens[b], b); }
    const b = byNo.get(c * 256 + n);
    if (b === undefined) return -1;
    next = b + 1; return b;
  };
}

/**
 * Decodes a GPB1 buffer.
 * @param {Uint8Array} u8
 * @returns {{ header: object, plane: { flags: Uint8Array, bedY: Float32Array }, cells: { count: number, no: Uint32Array,
 *   n: Uint8Array, flagAt: Uint32Array, bedAt: Uint32Array }, flags: Uint8Array, bedY: Float32Array,
 *   streams: Map<number, { hl: number[], hr: number[] }> }}  cell k's flags are flags[flagAt[k] ...], its bed heights
 *   bedY[bedAt[k] ...]; `no` is the cell's number j * (nx + 1) + i
 */
export function decodeGroundBake(u8) {
  if (u8.byteLength < 8) throw new Error('groundbake: truncated header');
  if (new TextDecoder().decode(u8.subarray(0, 4)) !== MAGIC) throw new Error('groundbake: bad magic');
  const headerLen = new DataView(u8.buffer, u8.byteOffset, u8.byteLength).getUint32(4, true);
  if (8 + headerLen > u8.byteLength) throw new Error('groundbake: truncated header');
  const header = JSON.parse(new TextDecoder().decode(u8.subarray(8, 8 + headerLen)));
  if (header.format !== MAGIC || header.version !== GROUND_BAKE_VERSION) throw new Error('groundbake: bad version');
  const { cells: C, flags: F, bed: B, streams: S, streamPts: P } = header.counts;
  if (8 + headerLen + C * 5 + F + B * 4 + S * 8 + P * 16 !== u8.byteLength) throw new Error('groundbake: body length mismatch');
  let pos = 8 + headerLen;
  const take = (len) => { const s = u8.subarray(pos, pos + len); pos += len; return s; };
  const no = unplanes(take(C * 4), Uint32Array, C), n = take(C).slice(), flags = take(F).slice(), bedY = unplanes(take(B * 4), Float32Array, B);
  const streamIndex = unplanes(take(S * 4), Uint32Array, S), streamPts = unplanes(take(S * 4), Uint32Array, S), heights = unplanes(take(P * 16), Float64Array, P * 2);
  const planeVerts = (header.nx + 1) * (header.nz + 1);
  let planeBed = 0; for (let k = 0; k < planeVerts; k++) if (flags[k] & BED) planeBed++;
  const flagAt = new Uint32Array(C), bedAt = new Uint32Array(C);
  let fo = planeVerts, bo = planeBed;
  for (let k = 0; k < C; k++) {
    flagAt[k] = fo; bedAt[k] = bo;
    const end = fo + (n[k] + 1) * (n[k] + 1);
    for (; fo < end; fo++) if (flags[fo] & BED) bo++;
  }
  const streams = new Map();
  let ho = 0;
  for (let k = 0; k < S; k++) {
    const m = streamPts[k];
    streams.set(streamIndex[k], { hl: Array.from(heights.subarray(ho, ho + m)), hr: Array.from(heights.subarray(ho + m, ho + 2 * m)) });
    ho += 2 * m;
  }
  return { header, plane: { flags: flags.subarray(0, planeVerts), bedY: bedY.subarray(0, planeBed) },
    cells: { count: C, no, n, flagAt, bedAt }, flags, bedY, streams };
}
