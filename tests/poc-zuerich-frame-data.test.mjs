// #1775: the shipped data and TILE agree, and the new west/north strips are in the J directory.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { TILE, tileOf, tileId, parseTileId } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';

const read = (name) => JSON.parse(fs.readFileSync(new URL(`../poc/webgpu-zuerich/data/${name}`, import.meta.url)));
const index = read('index.json');
const meta = read('meta.json');
const jump = read('jump.json');

test('indexJson_frameAndTileEqualTILE', () => {
  assert.deepEqual(index.tile, { ...TILE });
  assert.deepEqual(index.frame, { x0: -7376, x1: 4124, z0: -3628, z1: 3872 });
  assert.deepEqual(meta.bbox.lv95, [2676000, 1243500, 2687500, 1251000]);
});

test('indexJson_everyTileIdIsOnTheGrid', () => {
  for (const id of Object.keys(index.tiles)) {
    const { i, j } = parseTileId(id);
    assert.ok(i >= 0 && i < TILE.cols && j >= 0 && j < TILE.rows, id);
  }
});

test('indexJson_newWestColumnHoldsData', () => {
  assert.ok(Object.keys(index.tiles).some((id) => parseTileId(id).i < 6));
});

test('indexJson_newNorthRowsHoldData', () => {
  assert.ok(Object.keys(index.tiles).some((id) => parseTileId(id).j < 2));
});

test('indexJson_everyTileFileIsListedAndEveryListedTileHasItsFiles', () => {
  const dir = new URL('../poc/webgpu-zuerich/data/tiles/', import.meta.url);
  const listed = new Set(Object.keys(index.tiles));
  for (const id of listed) {
    assert.ok(fs.existsSync(new URL(`${id}.json`, dir)), `${id}.json`);
    assert.ok(fs.existsSync(new URL(`${id}.zth`, dir)), `${id}.zth`);
  }
  for (const file of fs.readdirSync(dir)) {
    const match = /^(\d+_\d+)\.(json|zth)$/.exec(file);
    if (match) assert.ok(listed.has(match[1]), `${file} is not in index.json`);
  }
});

// the maintainer's report: Gruenauring 29 (world x -4182, z -2637) lay 12 m north of the old frame's north edge
test('gruenauring29_isInsideTheFrameAndItsTileHoldsData', () => {
  const cell = tileOf(-4182, -2637);
  assert.notEqual(cell, null);
  const id = tileId(cell.i, cell.j);
  assert.ok(index.tiles[id], `${id} holds data`);
  assert.ok(index.tiles[id].buildings > 0, `${id} has buildings`);
});

test('jumpJson_findsFarbhofAndWerdhoelzli', () => {
  const names = new Set(jump.entries.map((entry) => entry.label));
  for (const name of ['Farbhofstrasse', 'Werdhölzlistrasse']) assert.ok(names.has(name), name);
  // "Werdhölzli" itself is no entry of its own: J finds it through the streets that carry the name (Werdhölzlisteg, Erlebnissteg ... Werdhölzli)
  assert.ok([...names].some((name) => name.includes('Werdhölzli')), 'Werdhölzli');
});

test('jumpJson_gruenauring29HasAHouseNumber', () => {
  assert.ok(jump.numbers['Grünauring'].some((row) => row[0] === '29'));
});
