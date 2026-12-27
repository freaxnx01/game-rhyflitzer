import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fountainIndex } from '../poc/webgpu-zuerich/js/zuerich-fountains.js';

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const read = (name) => JSON.parse(fs.readFileSync(new URL(name, DATA), 'utf8'));
const grid = { x0: 0, z0: 0, size: 500, cols: 1, rows: 1 };
const square = { ring: [[90, 90], [110, 90], [110, 110], [90, 110]] };

test('fountainIndex_KeepsNumberPlacesAndDropsInBuilding', () => {
  const tiles = new Map([['0_0', { roads: [], buildings: [square] }]]);
  const rows = fountainIndex([[10, 20, 1, 4, 0, '880.1'], [100, 100, 0, 0, 1, '7']], tiles, grid, () => 3);
  assert.deepEqual(rows, [['880.1', 10, 20, 1, 4, 0, 3]]);
});

test('fountainIndex_CommittedFile_MatchesTheTiles', () => {
  const doc = read('fountain-index.json');
  assert.equal(doc.format, 'FTI1');
  const drawn = fs.readdirSync(new URL('tiles/', DATA)).filter((name) => name.endsWith('.json'))
    .flatMap((name) => read(`tiles/${name}`).fountains ?? []).map(([x, z, , kind, mat, water]) => [x, z, kind, mat, water].join());
  assert.deepEqual(doc.fountains.map((row) => row.slice(1, 6).join()).sort(), drawn.sort());
  assert.equal(new Set(doc.fountains.map((row) => row[0])).size, doc.fountains.length);
  assert.ok(doc.fountains.every((row) => Number.isInteger(row[6]) && row[6] >= 0 && row[6] <= 12));
});
