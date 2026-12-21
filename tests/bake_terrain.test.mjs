// #2215: checkProfile's comparison logic (bake_terrain.mjs --check), exercised against synthetic TPB1 files on
// disk so the test doesn't need a full (multi-second) Node terrain load
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkProfile } from '../pipeline/bake_terrain.mjs';
import { encodeTerrainBake, bakeKey } from '../terrainbake.js';

const GRID = { x0: 0, z0: 0, dx: 16, dz: 16 }, CUT_N = 4, FIT_N = 2, cutLen = (CUT_N + 1) ** 2;
const key = bakeKey({ worldHash: 'aaaa', terrainHash: 'bbbb', fitN: FIT_N });

function makeCut(value) { return new Map([['0,0', { p: Float32Array.from({ length: cutLen }, () => value), base: null, flips: null }]]); }
function baked(value, bakeKeyValue = key) { return { profile: 'full', key: bakeKeyValue, encoded: encodeTerrainBake({ key: bakeKeyValue, profile: 'full', fitN: FIT_N, CUT_N, grid: GRID, cut: makeCut(value), fit: new Map() }) }; }

let dir;
test.beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'bake-terrain-test-')); });
test.afterEach(() => rmSync(dir, { recursive: true, force: true }));

test('checkProfile: true when the fresh encoding matches the committed file', () => {
  const path = join(dir, 'full.bin');
  const committed = baked(10);
  writeFileSync(path, committed.encoded);
  assert.equal(checkProfile(baked(10), path), true);
});

test('checkProfile: false when the committed file is missing', () => {
  assert.equal(checkProfile(baked(10), join(dir, 'missing.bin')), false);
});

test('checkProfile: false when the key differs', () => {
  const path = join(dir, 'full.bin');
  writeFileSync(path, baked(10).encoded);
  const otherKey = bakeKey({ worldHash: 'cccc', terrainHash: 'dddd', fitN: FIT_N });
  assert.equal(checkProfile(baked(10, otherKey), path), false);
});

test('checkProfile: false when a cell value differs by more than 0.01 m', () => {
  const path = join(dir, 'full.bin');
  writeFileSync(path, baked(10).encoded);
  assert.equal(checkProfile(baked(10.02), path), false);
});

test('checkProfile: true when a cell value differs by less than 0.01 m', () => {
  const path = join(dir, 'full.bin');
  writeFileSync(path, baked(10).encoded);
  assert.equal(checkProfile(baked(10.005), path), true);
});
