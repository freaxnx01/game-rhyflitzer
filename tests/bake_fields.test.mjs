// #2212: checkFields's comparison logic (bake_fields.mjs --check), exercised against synthetic FPB1 files on disk
// so the test doesn't need a full Node field bake
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkFields } from '../pipeline/bake_fields.mjs';
import { encodeFieldBake } from '../fieldbake.js';

const terrainKey = 'aaaa-bbbb-n2-v1';
const COARSE = [[0, 1, 2]];
function baked(value, key = terrainKey, coarse = COARSE, splits = []) {
  const records = [{ list: 0, index: 0, cx: 10, cz: 10, y: Float32Array.from([value, value + 0.1, value + 0.2]), coarse, splits }];
  return { terrainKey: key, encoded: encodeFieldBake({ terrainKey: key, profile: 'light', records }) };
}

let dir;
test.beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'bake-fields-test-')); });
test.afterEach(() => rmSync(dir, { recursive: true, force: true }));

test('checkFields: true when the fresh encoding matches the committed file', () => {
  const path = join(dir, 'fields.bin');
  writeFileSync(path, baked(10).encoded);
  assert.equal(checkFields(baked(10), path), true);
});

test('checkFields: false when the committed file is missing', () => {
  assert.equal(checkFields(baked(10), join(dir, 'missing.bin')), false);
});

test('checkFields: false when the terrain key differs', () => {
  const path = join(dir, 'fields.bin');
  writeFileSync(path, baked(10).encoded);
  assert.equal(checkFields(baked(10, 'cccc-dddd-n2-v1'), path), false);
});

test('checkFields: false when a value differs by more than 0.01 m', () => {
  const path = join(dir, 'fields.bin');
  writeFileSync(path, baked(10).encoded);
  assert.equal(checkFields(baked(10.02), path), false);
});

test('checkFields: true when a value differs by less than 0.01 m', () => {
  const path = join(dir, 'fields.bin');
  writeFileSync(path, baked(10).encoded);
  assert.equal(checkFields(baked(10.005), path), true);
});

test('checkFields: false when the baked coarse triangles drift (#2285: a stale bake must not ship silently)', () => {
  const path = join(dir, 'fields.bin');
  writeFileSync(path, baked(10).encoded);
  assert.equal(checkFields(baked(10, terrainKey, [[0, 2, 1]]), path), false);   // same count, different order
});

test('checkFields: false when the baked splits drift', () => {
  const path = join(dir, 'fields.bin');
  writeFileSync(path, baked(10).encoded);
  assert.equal(checkFields(baked(10, terrainKey, COARSE, [[[0, 1]]]), path), false);
});
