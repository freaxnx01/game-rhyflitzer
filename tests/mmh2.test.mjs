/* #2166: the MMH2 terrain decoder (centimetre row deltas, low/high byte planes) -- pure, no DOM. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeMmh2 } from '../mmh2.js';
import { parseMmh, WorldError } from '../worlds.js';

const FILE = new URL('./fixtures/mmh2-small.mmh', import.meta.url);
// a fresh Uint8Array, not the raw Buffer: fs.readFileSync pools small files at a nonzero byteOffset, which
// worlds.js's ownBuffer doesn't special-case (Buffer#slice() is a view, not a copy, unlike Uint8Array#slice())
const fixtureBytes = () => new Uint8Array(readFileSync(FILE));
const EXPECTED = [
  [10.00, 10.05, -2.50, 10.10],
  [9.80, NaN, NaN, 9.95],
  [10.20, 10.25, 10.30, 10.15],
];

function assertFixture(hdr, data) {
  assert.equal(hdr.w, 4); assert.equal(hdr.h, 3); assert.equal(hdr.step, 8);
  for (let j = 0; j < 3; j++) {
    for (let i = 0; i < 4; i++) {
      const v = data[j * 4 + i], exp = EXPECTED[j][i];
      if (Number.isNaN(exp)) assert.ok(Number.isNaN(v), `[${j}][${i}]`);
      else assert.ok(Math.abs(v - exp) < 1e-6, `[${j}][${i}]: ${v} != ${exp}`);
    }
  }
}

test('decodeMmh2 reads the fixture back to the literal centimetre values', () => {
  const { hdr, data } = decodeMmh2(fixtureBytes());
  assert.ok(data instanceof Float32Array);
  assertFixture(hdr, data);
});

test('worlds.js parseMmh decodes MMH2 the same way, plus a buf', () => {
  const { hdr, data, buf } = parseMmh(fixtureBytes());
  assertFixture(hdr, data);
  assert.ok(buf instanceof ArrayBuffer);
});

function mmh1(w, h) {
  const hj = JSON.stringify({ format: 'MMH1', w, h, step: 4, x0: 0, z0: 0 });
  const padded = hj + ' '.repeat((-(8 + hj.length)) % 4);
  const buf = new ArrayBuffer(8 + padded.length + w * h * 4), u8 = new Uint8Array(buf);
  u8.set([77, 77, 72, 49], 0); new DataView(buf).setUint32(4, padded.length, true); u8.set(new TextEncoder().encode(padded), 8);
  new Float32Array(buf, 8 + padded.length, w * h).set([1, 2, 3, 4, 5, 6]);
  return buf;
}

test('parseMmh still reads MMH1 buffers', () => {
  const { hdr, data } = parseMmh(mmh1(3, 2));
  assert.equal(hdr.w, 3); assert.deepEqual(Array.from(data), [1, 2, 3, 4, 5, 6]);
});

test('parseMmh refuses an MMH2 file with a wrong length', () => {
  const buf = fixtureBytes(), bad = buf.subarray(0, buf.length - 4);
  assert.throws(() => parseMmh(bad), WorldError);
});

test('decodeMmh2 throws on a truncated buffer', () => {
  const buf = fixtureBytes();
  assert.throws(() => decodeMmh2(buf.subarray(0, buf.length - 4)));
});
