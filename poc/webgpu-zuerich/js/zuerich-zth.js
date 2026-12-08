// #1551: ZTH1, the Zürich PoC's per-tile height file. Layout (little-endian):
//   'ZTH1' | uint32 header length n | n bytes of JSON {w, h, step, x0, z0, off}, padded with spaces to a multiple of 4 |
//   w * h uint16 samples, row-major (x fastest), height = off + v / 100 (cm).
// The padding makes the samples start 2-byte aligned, so they are read as one Uint16Array. The parsed header has the MMH1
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

function quantised(data) {
  let min = Infinity;
  let max = -Infinity;
  for (const h of data) {
    if (!Number.isFinite(h)) fail('height not finite');
    min = Math.min(min, h);
    max = Math.max(max, h);
  }
  const off = Math.floor(min * 100) / 100;
  if (Math.round((max - off) * 100) > MAX_SAMPLE) fail(`height range ${max - min} m exceeds 655 m`);
  const samples = new Uint16Array(data.length);
  data.forEach((h, k) => { samples[k] = Math.min(Math.max(Math.round((h - off) * 100), 0), MAX_SAMPLE); });
  return { off, samples };
}

/** The heights as a ZTH1 file. */
export function encodeZth({ w, h, step, x0, z0 }, data) {
  if (data.length !== w * h) fail(`${data.length} samples for ${w} x ${h}`);
  const { off, samples } = quantised(data);
  const header = new TextEncoder().encode(padHeader(JSON.stringify({ w, h, step, x0, z0, off })));
  const out = new ArrayBuffer(PREFIX + header.length + samples.byteLength);
  const bytes = new Uint8Array(out);
  bytes.set(new TextEncoder().encode(MAGIC), 0);
  new DataView(out).setUint32(4, header.length, true);
  bytes.set(header, PREFIX);
  bytes.set(new Uint8Array(samples.buffer), PREFIX + header.length);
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
  if (n < 2 || n > MAX_HEADER || n % 4 !== 0 || PREFIX + n > ab.byteLength) fail('header length');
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
  const samples = new Uint16Array(ab, PREFIX + n, hdr.w * hdr.h);
  const data = new Float32Array(samples.length);
  for (let k = 0; k < samples.length; k++) data[k] = hdr.off + samples[k] / 100;
  return { hdr, data };
}
