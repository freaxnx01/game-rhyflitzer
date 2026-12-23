// #1788: the rule that draws a building under a rail-bridge deck flat up to the deck's underside, instead of as a gable house
// the rails run through (the Im Viadukt arches). Also pins it against the checked-in tiles (Task 3): every building the rule
// would touch there is already flat and meets the deck, Viaduktstrasse 25 is one of them, and the count is exactly 45.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { deckSamplesIn, underDeck, underDeckAll, MIN_DECK_SAMPLES } from '../poc/webgpu-zuerich/js/zuerich-under-deck.js';
import { TRACK } from '../poc/webgpu-zuerich/js/zuerich-rail.js';
import { ringCentre } from '../poc/webgpu-zuerich/js/zuerich-building-facts.js';
import { heightAt } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import { parseZth } from '../poc/webgpu-zuerich/js/zuerich-zth.js';
import { patchTiles } from '../poc/webgpu-zuerich/tools/under-deck-tiles.mjs';

const ring = [[0, 0], [10, 0], [10, 8], [0, 8]];
const house = { id: 1, h: 12.5, rh: 3.6, roof: 'gable', rect: [5, 4, 10, 8, 0], ring };
const bridge = (ys) => ({ kind: 'bridge', pts: ys.map((_, i) => [1 + i * 2, 4]), ys });
const ground = () => 10;

test('underDeck_bridgeOverHouse_flatUpToSlabUnderside', () => {
  const out = underDeck(house, [bridge([26.5, 26.7, 26.9])], ground);
  assert.equal(out.roof, 'flat');
  assert.equal(out.rh, 0);
  assert.equal(out.deck, true);
  assert.equal(out.h, 15.3);         // 26.5 - 1.2 - 10
  assert.equal(house.roof, 'gable'); // input not mutated
});

test('underDeck_oneSampleInside_unchanged', () => {
  assert.equal(underDeck(house, [{ kind: 'bridge', pts: [[5, 4], [50, 4]], ys: [26, 26] }], ground), house);
});

test('underDeck_groundTrackRaised_unchanged', () => {
  assert.equal(underDeck(house, [{ ...bridge([26, 26, 26]), kind: 'ground' }], ground), house);
});

test('underDeck_deckBelowMinHeight_dropped', () => {
  assert.equal(underDeck(house, [bridge([13.5, 13.5])], ground), null);   // clearance 2.3 < 2.4
});

test('underDeckAll_reportsChangedAndDropped', () => {
  const other = { ...house, id: 2, ring: ring.map(([x, z]) => [x + 100, z]) };
  const r = underDeckAll([house, other], [bridge([26.5, 26.5])], ground);
  assert.deepEqual(r.changed, [1]);
  assert.deepEqual(r.dropped, []);
  assert.equal(r.buildings[1], other);
});

// ---------------------------------------------------------------- checked-in tiles (Task 3)

const TILES_DIR = new URL('../poc/webgpu-zuerich/data/tiles/', import.meta.url);

function tileIds() {
  return fs.readdirSync(TILES_DIR).filter((name) => name.endsWith('.json')).map((name) => name.replace('.json', ''));
}

function readTile(id) {
  const json = JSON.parse(fs.readFileSync(new URL(`${id}.json`, TILES_DIR)));
  const zth = parseZth(fs.readFileSync(new URL(`${id}.zth`, TILES_DIR)));
  return { json, zth };
}

test('checkedInTiles_buildingsUnderBridgeDeck_flatAndMeetTheDeck', () => {
  const tiles = new Map(tileIds().map((id) => [id, readTile(id)]));
  const tracks = [...tiles.values()].flatMap((tile) => tile.json.rail.tracks);
  let checked = 0;
  for (const tile of tiles.values()) {
    for (const building of tile.json.buildings) {
      const samples = deckSamplesIn(building.ring, tracks);
      if (samples.length < MIN_DECK_SAMPLES) continue;
      checked++;
      assert.equal(building.roof, 'flat', `building ${building.id} in tile ${tile.json.id}`);
      assert.equal(building.deck, true, `building ${building.id} in tile ${tile.json.id}`);
      const ground = heightAt(tile.zth, ...ringCentre(building.ring));
      const underside = Math.min(...samples) - TRACK.slab;
      assert.ok(Math.abs(ground + building.h - underside) <= 0.1, `building ${building.id}: ${ground + building.h} vs ${underside}`);
    }
  }
  assert.ok(checked >= 45, `${checked} buildings found with ${MIN_DECK_SAMPLES}+ deck samples`);
});

test('patchTiles_secondRun_changesNothing', () => {
  const tiles = new Map(['11_3', '11_4', '12_3'].map((id) => [id, readTile(id)]));
  patchTiles(tiles);
  const before = new Map([...tiles].map(([id, tile]) => [id, JSON.stringify(tile.json.buildings)]));
  const { changed, dropped } = patchTiles(tiles);
  assert.deepEqual(dropped, []);
  for (const id of changed) assert.fail(`building ${id} changed again on the second run`);
  for (const [id, tile] of tiles) assert.equal(JSON.stringify(tile.json.buildings), before.get(id), `tile ${id}`);
});

test('checkedInTiles_viaduktstrasse25_flatAt13_4', () => {
  const { json } = readTile('12_3');
  const building = json.buildings.find((b) => b.id === 374528975);
  assert.ok(building, 'building 374528975 in tile 12_3');
  assert.equal(building.roof, 'flat');
  assert.ok(Math.abs(building.h - 13.4) <= 0.1, `h = ${building.h}`);
});

test('checkedInTiles_deckBuildings_exactly45', () => {
  let count = 0;
  let groundTrackBuilding = null;
  for (const id of tileIds()) {
    const { json } = readTile(id);
    for (const building of json.buildings) {
      if (building.deck) count++;
      if (building.id === 111516675) groundTrackBuilding = building;
    }
  }
  assert.equal(count, 45);
  assert.ok(groundTrackBuilding, 'building 111516675 should still be in the tiles');
  assert.equal(groundTrackBuilding.deck, undefined);
});
