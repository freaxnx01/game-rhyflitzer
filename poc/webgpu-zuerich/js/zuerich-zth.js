// #1551: ZTH1, the Zürich PoC's per-tile height file. Layout (little-endian):
//   'ZTH1' | uint32 header length n | n bytes of JSON {w, h, step, x0, z0, off}, padded with spaces to a multiple of 4 |
//   w * h uint16 little-endian samples, row-major (x fastest), height = off + v / 100; off is a whole number of cm.
// The padding makes the samples start 2-byte aligned (a Uint16Array view stays possible; read via DataView here). The parsed header has the MMH1
// field names, so heightAt (zuerich-geom.js) and terrainSurface (zuerich-terrain.js) take it unchanged. Pure: no DOM.

const MAGIC = 'ZTH1';
const PREFIX = 8;
const MAX_SIDE = 4096;
const MAX_HEADER = 4096;
const MAX_SAMPLE = 0xffff;

function fail(why) {
  throw new Error(`bad zth: ${why}`);
}

/** The header text padded with spaces so 8 + its byte length is a multiple of 4. */
export function padHeader(text) {
  return text + ' '.repeat((4 - (text.length % 4)) % 4);
}

// Whole centimetres, rounded per sample before the tile's offset is chosen: a height shared by two neighbouring tiles
// (their common edge line) gets the same centimetre in both, whatever each tile's minimum.
function quantised(data) {
  const cm = new Float64Array(data.length);
  let min = Infinity;
  let max = -Infinity;
  data.forEach((h, k) => {
    if (!Number.isFinite(h)) fail('height not finite');
    cm[k] = Math.round(h * 100);
    min = Math.min(min, cm[k]);
    max = Math.max(max, cm[k]);
  });
  if (max - min > MAX_SAMPLE) fail(`height range ${(max - min) / 100} m exceeds ${MAX_SAMPLE / 100} m`);
  return { offCm: min, samples: cm.map(c => c - min) };
}

/** The heights as a ZTH1 file. */
export function encodeZth({ w, h, step, x0, z0 }, data) {
  if (data.length !== w * h) fail(`${data.length} samples for ${w} x ${h}`);
  const { offCm, samples } = quantised(data);
  const header = new TextEncoder().encode(padHeader(JSON.stringify({ w, h, step, x0, z0, off: offCm / 100 })));
  if (header.length > MAX_HEADER) fail('header length');
  const out = new ArrayBuffer(PREFIX + header.length + samples.length * 2);
  const bytes = new Uint8Array(out);
  const view = new DataView(out);
  bytes.set(new TextEncoder().encode(MAGIC), 0);
  view.setUint32(4, header.length, true);
  bytes.set(header, PREFIX);
  samples.forEach((v, k) => view.setUint16(PREFIX + header.length + k * 2, v, true));
  return out;
}

// The bytes as an ArrayBuffer of their own, so the sample view can start at an aligned offset. A copy through
// new Uint8Array, not .slice(): a Node Buffer's slice is a view into its shared pool.
function ownBuffer(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return u8.byteOffset === 0 && u8.byteLength === u8.buffer.byteLength ? u8.buffer : new Uint8Array(u8).buffer;
}

const intIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const finite = (v) => typeof v === 'number' && Number.isFinite(v);

function readHeader(ab) {
  if (ab.byteLength < PREFIX || String.fromCharCode(...new Uint8Array(ab, 0, 4)) !== MAGIC) fail('magic');
  const n = new DataView(ab).getUint32(4, true);
  if (n > MAX_HEADER || n % 4 !== 0 || PREFIX + n > ab.byteLength) fail('header length');
  let hdr;
  try {
    hdr = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, PREFIX, n)));
  } catch {
    fail('header JSON');
  }
  const ok = hdr && intIn(hdr.w, 2, MAX_SIDE) && intIn(hdr.h, 2, MAX_SIDE) && finite(hdr.step) && hdr.step > 0
    && finite(hdr.x0) && finite(hdr.z0) && finite(hdr.off);
  if (!ok) fail('header fields');
  if (ab.byteLength !== PREFIX + n + hdr.w * hdr.h * 2) fail('length');
  return { n, hdr: { w: hdr.w, h: hdr.h, step: hdr.step, x0: hdr.x0, z0: hdr.z0, off: hdr.off } };
}

/** A ZTH1 file (ArrayBuffer or Uint8Array) as { hdr, data: Float32Array } of heights in metres. */
export function parseZth(buf) {
  const ab = ownBuffer(buf);
  const { n, hdr } = readHeader(ab);
  const view = new DataView(ab, PREFIX + n);
  const offCm = Math.round(hdr.off * 100);
  const data = new Float32Array(hdr.w * hdr.h);
  // One division of a whole number of cm, so equal samples in two tiles give bit-identical heights.
  for (let k = 0; k < data.length; k++) data[k] = (offCm + view.getUint16(k * 2, true)) / 100;
  return { hdr, data };
}
