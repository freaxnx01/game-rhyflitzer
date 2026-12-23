// PoC Zürich (#2503): data/rail-bed.json is what tools/rail-bed.mjs bakes from the committed frame, and with it the ground stands
// over the rails only in the places listed here. A re-tile or a new data/portals.json moves the ground: bake the file again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { bakeRailBed, FORMAT } from '../poc/webgpu-zuerich/tools/rail-bed.mjs';
import { createTiledWorld } from '../poc/webgpu-zuerich/js/zuerich-tiled-world.js';
import { toLocal } from '../poc/webgpu-zuerich/js/zuerich-portals.js';
import { groundOverSeat } from '../poc/webgpu-zuerich/js/zuerich-rail-bed.js';
import { checkTerrainOverRail } from '../poc/webgpu-zuerich/js/zuerich-patrol-checks.js';

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const readJson = (name) => JSON.parse(readFileSync(new URL(name, DATA), 'utf8'));
const frame = readJson('index.json');
const { portals } = readJson('portals.json');
const committed = readJson('rail-bed.json');

// The whole frame loaded as the page loads it, with the rail bed or without.
function frameWith(railBed) {
  const view = createTiledWorld({ index: frame, coarse: readFileSync(new URL('coarse.zth', DATA)), global: readJson('global.json'), portals, railBed });
  for (const id of Object.keys(frame.tiles)) {
    if (!existsSync(new URL(`tiles/${id}.json`, DATA))) continue;
    view.addTile(id, { json: readJson(`tiles/${id}.json`), zth: readFileSync(new URL(`tiles/${id}.zth`, DATA)) });
  }
  return view;
}

const before = frameWith([]);
const after = frameWith(committed.points);
const tilesOf = (view) => view.loadedIds().map((id) => view.tile(id).data);
const findingsIn = (view) => tilesOf(view).flatMap((data) => (data.rail?.tracks ?? []).filter((track) => track.kind === 'ground'))
  .map((track) => checkTerrainOverRail(track, view.detailAt)).filter(Boolean);

test('railBedJson_isTheRebuildFromTheCommittedTiles', () => {
  assert.equal(committed.format, FORMAT);
  assert.deepEqual(committed, bakeRailBed(), 'data/rail-bed.json is stale: run node poc/webgpu-zuerich/tools/rail-bed.mjs');
});

test('patrol_withoutTheRailBed_listsTheBuriedTracks', () => {
  const found = findingsIn(before);
  assert.ok(found.length >= 70, `${found.length} findings`);   // 79 measured on 2026-12-23
});

test('patrol_withTheRailBed_leavesTheStatedResidue', () => {
  const found = findingsIn(after);
  assert.ok(found.length <= 10, found.map((f) => `${f.id} ${f.value.toFixed(2)}`).join(', '));   // 9 measured on 2026-12-23; 10 over the re-cut frame (#1775), all inside the old frame around the Hauptbahnhof
});

// #2503 names portals 4 and 19: every sample up to the mouth within 40 m, not only runs of two. Behind the mouth line the hill stays.
test('railBed_atPortals4And19_noGroundOverTheRails', () => {
  for (const id of [4, 19]) {
    const portal = portals.find((entry) => entry.id === id);
    const [px, pz] = portal.origin;
    let measured = 0;
    for (const track of tilesOf(after).flatMap((data) => data.rail?.tracks ?? []).filter((t) => t.kind === 'ground')) {
      track.pts.forEach(([x, z], i) => {
        if (track.hidden[i] || Math.hypot(x - px, z - pz) > 40 || toLocal(portal, x, z).d > 0) return;
        const over = groundOverSeat(track, i, after.detailAt);
        if (!over) return;
        measured++;
        assert.ok(over.centre <= 0.1 && over.sleeper <= 0.5, `portal ${id}, track ${track.index} at ${x}, ${z}: ${JSON.stringify(over)}`);
      });
    }
    assert.ok(measured > 20, `portal ${id}: ${measured} samples`);
  }
});

test('railBed_everyStreet_keepsItsGround', () => {
  for (const data of tilesOf(after)) {
    for (const road of data.roads) {
      if (road.bridge || ['footway', 'steps', 'path', 'cycleway'].includes(road.cls)) continue;
      for (const [x, z] of road.pts) assert.equal(after.heightAt(x, z), before.heightAt(x, z), `road ${road.id} at ${x}, ${z}`);
    }
  }
});