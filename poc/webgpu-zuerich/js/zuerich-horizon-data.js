// #1657: ZHR1, the Zürich PoC's horizon ring file -- the hills around the tile frame and the Alps as ridges. Layout
// (little-endian), mirroring ZTH1 (zuerich-zth.js):
//   'ZHR1' | uint32 header length n (multiple of 4, the JSON padded with spaces) | header JSON
//     { base, q, hole, bands: [{ x0, z0, w, h, step, off, hole }], ridges: { layers, az, from, to } } |
//   per band: w * h uint16 heights (h = off + v * q, 0xFFFF = no sample; NaN on parse), then w * h uint8 classes
//   (0 open, 1 forest, 2 water, 3 built-up), the block padded to an even byte count so the next band stays aligned |
//   ridges: layers * az * 3 float32 points [layer][az] -> (x, y, z), NaN = no ridge.
// Heights are metres over `base` (the frame's base height, as coarse.zth's); `hole` is the frame box [x0, z0, x1, z1].
// Pure: no DOM, no three.js, so node --test imports it.

import { padHeader } from './zuerich-zth.js';

const MAGIC = 'ZHR1';
const PREFIX = 8;
const MAX_HEADER = 4096;
const MAX_SIDE = 8192;
const MAX_SAMPLE = 0xffff;

function fail(why) {
  throw new Error(`ZHR1: ${why}`);
}

const intIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const finite4 = (v) => Array.isArray(v) && v.length === 4 && v.every(finite);

/** The bytes one band occupies after its header entry: heights, classes, one pad byte when w * h is odd. */
function bandBytes(band) {
  const samples = band.w * band.h;
  return samples * 2 + samples + (samples % 2);
}

/** The header as the file carries it: the bands' geometry and the ridge block's shape, no sample data. */
function headerOf({ base, q, hole, bands, ridges }) {
  return {
    base, q, hole,
    bands: bands.map(({ x0, z0, w, h, step, off, hole }) => ({ x0, z0, w, h, step, off, hole })),
    ridges: { layers: ridges.layers, az: ridges.az, from: ridges.from, to: ridges.to }
  };
}

function checkBandFields(band, at) {
  if (!intIn(band.w, 1, MAX_SIDE) || !intIn(band.h, 1, MAX_SIDE)) fail(`${at} fields`);
  if (!finite(band.step) || band.step <= 0) fail(`${at} fields`);
  if (!finite(band.x0) || !finite(band.z0) || !finite(band.off)) fail(`${at} fields`);
  if (band.hole !== null && !finite4(band.hole)) fail(`${at} fields`);
}

function checkFields({ base, q, hole, bands, ridges }) {
  if (!finite(base) || !finite(q) || q <= 0) fail('header fields');
  if (hole !== null && !finite4(hole)) fail('header fields');
  if (!Array.isArray(bands) || bands.length === 0 || bands.length > 4) fail('header fields');
  bands.forEach((band, k) => checkBandFields(band, `band ${k}`));
  if (!intIn(ridges.layers, 0, 16) || !intIn(ridges.az, 0, 65536)) fail('header fields');
  if (!finite(ridges.from) || !finite(ridges.to) || ridges.from < 0 || ridges.to < ridges.from) fail('header fields');
}

/** The ZHR1 file of a parsed-or-built ring: { base, q, hole, bands: [{ x0, z0, w, h, step, off, hole, heights, classes }], ridges: { layers, az, from, to, points } }. */
export function encodeZhr(zhr) {
  checkFields({ ...zhr, bands: zhr.bands });
  for (let b = 0; b < zhr.bands.length; b++) {
    const band = zhr.bands[b];
    if (band.heights.length !== band.w * band.h || band.classes.length !== band.w * band.h) fail(`band ${b} fields`);
    for (const h of band.heights) {
      if (Number.isNaN(h)) continue;
      if (!Number.isFinite(h)) fail(`band ${b} height not finite`);
      const v = Math.round((h - band.off) / zhr.q);
      if (v < 0 || v > MAX_SAMPLE - 1) fail(`band ${b} height ${h} out of the ${zhr.q} grid over off ${band.off}`);
    }
  }
  const ridges = zhr.ridges;
  if (ridges.points.length !== ridges.layers * ridges.az * 3) fail('ridge fields');
  for (const v of ridges.points) if (!Number.isFinite(v) && !Number.isNaN(v)) fail('ridge points not finite');

  const header = new TextEncoder().encode(padHeader(JSON.stringify(headerOf(zhr))));
  if (header.length > MAX_HEADER) fail('header length');
  const bandsEnd = PREFIX + header.length + zhr.bands.reduce((sum, band) => sum + bandBytes(band), 0);
  const out = new ArrayBuffer(bandsEnd + ridges.points.length * 4);
  const bytes = new Uint8Array(out);
  const view = new DataView(out);
  bytes.set(new TextEncoder().encode(MAGIC), 0);
  view.setUint32(4, header.length, true);
  bytes.set(header, PREFIX);
  let at = PREFIX + header.length;
  for (const band of zhr.bands) {
    band.heights.forEach((h, k) => view.setUint16(at + k * 2, Number.isNaN(h) ? MAX_SAMPLE : Math.round((h - band.off) / zhr.q), true));
    at += band.w * band.h * 2;
    bytes.set(band.classes, at);
    at += bandBytes(band) - band.w * band.h * 2;
  }
  ridges.points.forEach((v, k) => view.setFloat32(bandsEnd + k * 4, v, true));
  return out;
}

// The bytes as an ArrayBuffer of their own, so the sample views can start at aligned offsets (as zuerich-zth.js).
function ownBuffer(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return u8.byteOffset === 0 && u8.byteLength === u8.buffer.byteLength ? u8.buffer : new Uint8Array(u8).buffer;
}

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
  checkFields(hdr);
  const bandsEnd = PREFIX + n + hdr.bands.reduce((sum, band) => sum + bandBytes(band), 0);
  const want = bandsEnd + hdr.ridges.layers * hdr.ridges.az * 3 * 4;
  if (ab.byteLength !== want) fail('length');
  return { n, hdr, bandsEnd };
}

/** A ZHR1 file (ArrayBuffer or Uint8Array) as encodeZhr's input shape, heights NaN where the file has no sample. */
export function parseZhr(buf) {
  const ab = ownBuffer(buf);
  const { n, hdr, bandsEnd } = readHeader(ab);
  const view = new DataView(ab, PREFIX + n);
  let at = 0;
  const bands = hdr.bands.map((band) => {
    const samples = band.w * band.h;
    const heights = new Float32Array(samples);
    for (let k = 0; k < samples; k++) {
      const v = view.getUint16(at + k * 2, true);
      heights[k] = v === MAX_SAMPLE ? NaN : band.off + v * hdr.q;
    }
    const classes = new Uint8Array(ab, PREFIX + n + at + samples * 2, samples);
    at += bandBytes(band);
    return { ...band, hole: band.hole ?? null, heights, classes: new Uint8Array(classes) };
  });
  const points = new Float32Array(hdr.ridges.layers * hdr.ridges.az * 3);
  for (let k = 0; k < points.length; k++) points[k] = view.getFloat32(bandsEnd - (PREFIX + n) + k * 4, true);
  return { base: hdr.base, q: hdr.q, hole: hdr.hole ?? null, bands, ridges: { ...hdr.ridges, points } };
}

// The bilinear height of one band at (x, z), or null where the band does not reach or a corner has no sample.
function bilinearAt(band, x, z) {
  const fx = (x - band.x0) / band.step;
  const fz = (z - band.z0) / band.step;
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  if (i < 0 || j < 0 || i >= band.w - 1 || j >= band.h - 1) return null;
  const k = j * band.w + i;
  const corners = [band.heights[k], band.heights[k + 1], band.heights[k + band.w], band.heights[k + band.w + 1]];
  if (!corners.every(Number.isFinite)) return null;
  const tx = fx - i;
  const tz = fz - j;
  return (corners[0] + (corners[1] - corners[0]) * tx) * (1 - tz) + (corners[2] + (corners[3] - corners[2]) * tx) * tz;
}

/** The ring's height at (x, z): band 0's bilinear answer where all four corners have samples, else band 1's, else NaN. */
export function ringHeightAt(zhr, x, z) {
  for (const band of zhr.bands) {
    const h = bilinearAt(band, x, z);
    if (h !== null) return h;
  }
  return NaN;
}

/** The land-use class of the nearest sample at (x, z): 0 open, 1 forest, 2 water, 3 built-up; -1 with no sample. */
export function ringClassAt(zhr, x, z) {
  for (const band of zhr.bands) {
    const i = Math.round((x - band.x0) / band.step);
    const j = Math.round((z - band.z0) / band.step);
    if (i < 0 || j < 0 || i >= band.w || j >= band.h) continue;
    const k = j * band.w + i;
    if (Number.isFinite(band.heights[k])) return band.classes[k];
  }
  return -1;
}
