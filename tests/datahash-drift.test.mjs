// #2163: datahash.js names the hash and size of every data file the load can ask for early; a returning player's stored
// copy counts only when it matches, so a stale datahash.js would keep an old file on the device -- this test catches it
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { earlyUrls } from '../earlyfetch.js';
import { DATA_HASHES } from '../datahash.js';
import { dataUrls, renderHashes } from '../pipeline/data_hashes.mjs';

test('dataUrls_coverBothProfiles_onceEach', () => {
  const want = new Set([...earlyUrls({ search: '', profile: 'full' }), ...earlyUrls({ search: '', profile: 'light' })]);
  assert.deepEqual([...dataUrls()].sort(), [...want].sort());
  assert.deepEqual(Object.keys(DATA_HASHES).sort(), [...want].sort());
});

test('datahashJs_matchesTheCommittedFiles', () => {
  const committed = readFileSync(new URL('../datahash.js', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  assert.equal(committed, renderHashes(), 'datahash.js is stale: run node pipeline/data_hashes.mjs');
});
