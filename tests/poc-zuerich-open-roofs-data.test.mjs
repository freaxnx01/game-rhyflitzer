// #2853: the committed data/open-roofs.json -- what the page draws. A re-bake that loses the Bellevue's roofs, homes a roof
// on the wrong tile or stands a post in a kiosk fails here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { KIND, LOOK, ringCentroid } from '../poc/webgpu-zuerich/js/zuerich-open-roofs.js';
import { pointInRing } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import { tileOf, tileId } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';

const read = (name) => JSON.parse(fs.readFileSync(new URL(`../poc/webgpu-zuerich/data/${name}`, import.meta.url)));
const doc = read('open-roofs.json');
const index = read('index.json');
const pairs = (flat) => Array.from({ length: flat.length / 2 }, (_, k) => [flat[2 * k], flat[2 * k + 1]]);
const rows = Object.values(doc.tiles).flat();

test('openRoofsData_theFourBellevueRoofsStandInTheirTile_withTheHerterLook', () => {
  const bellevue = new Map(doc.tiles['15_8'].filter((row) => row.s === LOOK.herter).map((row) => [row.id, row]));
  assert.deepEqual([...bellevue.keys()].sort(), ['r3082962', 'r3082963', 'w503589441', 'w503589442']);
  const rotunda = bellevue.get('r3082962');
  assert.equal(rotunda.k, KIND.stop);
  assert.equal(rotunda.h, 4.4);
  assert.equal(rotunda.o.length, 1, 'the kiosk stands in a hole');
  assert.ok(rotunda.p.length / 2 >= 6 && rotunda.p.length / 2 <= 12, `${rotunda.p.length / 2} columns`);
  assert.ok(pointInRing(200, 536, pairs(rotunda.o[0])), 'the kiosk at (200, 536)');
});

test('openRoofsData_everyRoofIsHomedOnTheTileOfItsCentre_andCounted', () => {
  assert.equal(doc.format, 'ORF1');
  assert.equal(rows.length, doc.counts.drawn);
  assert.equal(new Set(rows.map((row) => row.id)).size, rows.length);
  for (const [id, list] of Object.entries(doc.tiles)) {
    for (const row of list) {
      const tile = tileOf(...ringCentroid(pairs(row.r)), index.tile);
      assert.equal(tileId(tile.i, tile.j), id, row.id);
    }
  }
});

test('openRoofsData_everyRoofHasAKindAHeightAndAnOutline', () => {
  for (const row of rows) {
    assert.ok(row.k >= 0 && row.k <= 4, row.id);
    assert.ok(row.h >= 2 && row.h <= 12, `${row.id}: ${row.h} m`);
    assert.ok(row.r.length >= 6 && row.r.length % 2 === 0, row.id);
  }
});

test('openRoofsData_everyPostStandsUnderItsRoof_noneInAHole', () => {
  for (const row of rows) {
    const ring = pairs(row.r);
    const holes = (row.o ?? []).map(pairs);
    for (const [x, z] of pairs(row.p ?? [])) {
      assert.ok(pointInRing(x, z, ring), `${row.id}: post (${x}, ${z}) outside its roof`);
      assert.ok(!holes.some((hole) => pointInRing(x, z, hole)), `${row.id}: post (${x}, ${z}) in a hole`);
    }
  }
});
