/* mmh2.js (#2166): the MMH2 terrain format -- heights in centimetres, encoded row-major as int16 deltas (column 0
   against the cell above, else the left neighbour), split into a low-byte and a high-byte plane so gzip/Brotli
   compress the mostly-small deltas well. NaN cells (the backdrop's play-area hole) are header `holes` runs
   (flat row-major [[start, count], ...]); the planes carry a delta of 0 there. Pure: no DOM, so node --test imports
   it. game.js (parseMMH) and worlds.js (parseMmh) both decode through here so nothing downstream changes: both
   still get back a plain { hdr, data: Float32Array }. See docs/superpowers/specs/2026-12-16-terrain-mmh2-design.md. */

export function isMmh2(u8) {
  return u8.length >= 4 && String.fromCharCode(u8[0], u8[1], u8[2], u8[3]) === 'MMH2';
}

export function decodeMmh2(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (!isMmh2(u8)) throw new Error('not an MMH2 buffer');
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const n = dv.getUint32(4, true);
  if (8 + n > u8.byteLength) throw new Error('MMH2: header runs past the buffer');
  const hdr = JSON.parse(new TextDecoder().decode(u8.subarray(8, 8 + n)));
  const w = hdr.w, h = hdr.h, cells = w * h;
  if (8 + n + 2 * cells !== u8.byteLength) throw new Error('MMH2: wrong buffer length for w*h');
  const lo = u8.subarray(8 + n, 8 + n + cells), hi = u8.subarray(8 + n + cells, 8 + n + 2 * cells);
  const data = new Float32Array(cells);
  const cm = new Int32Array(cells);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      const d = ((hi[k] << 8) | lo[k]) << 16 >> 16;                      // int16, little-endian, two's complement
      cm[k] = i > 0 ? cm[k - 1] + d : (j > 0 ? cm[k - w] + d : d);
      data[k] = cm[k] / 100;
    }
  }
  for (const run of Array.isArray(hdr.holes) ? hdr.holes : []) {
    const [start, count] = run;
    if (Number.isInteger(start) && Number.isInteger(count)) data.fill(NaN, start, start + count);
  }
  if (!Array.isArray(hdr.sources)) hdr.sources = [];
  return { hdr, data };
}
