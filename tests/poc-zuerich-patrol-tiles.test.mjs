// #1551 Task 22 fix round 1: the patrol's tile feed -- a failed tile settles, a removed tile takes its entries and roofs with it,
// a reloaded tile gets its roofs again, and a tile's entries are built in counted steps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseMmh } from '../worlds.js';
import { FIXTURE_GRID, tileBox } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';
import { cutWorld } from '../poc/webgpu-zuerich/js/zuerich-tile-cut.js';
import { LANDMARKS } from '../poc/webgpu-zuerich/js/zuerich-jump.js';
import { createTiledWorld } from '../poc/webgpu-zuerich/js/zuerich-tiled-world.js';
import { createTileFeed, whenSettled } from '../poc/webgpu-zuerich/js/zuerich-patrol-tiles.js';

const read = (name) => fs.readFileSync(new URL(`./fixtures/poc-zuerich/${name}`, import.meta.url));
const json = (name) => JSON.parse(read(name));
const cut = cutWorld({
  world: json('world.json'), terrain: parseMmh(read('terrain.mmh')), gwr: json('gwr.json'), parks: json('parks.json'),
  stations: json('stations.json'), districts: json('districts.json'), places: [],
  facadeParams: JSON.parse(fs.readFileSync(new URL('../poc/webgpu-zuerich/data/facade-params.json', import.meta.url))),
  meta: json('meta.json')
}, FIXTURE_GRID, { landmarks: LANDMARKS });
const newWorld = () => createTiledWorld({ index: cut.index, coarse: cut.coarse, global: cut.global, grid: FIXTURE_GRID });
const worldWith = (ids) => {
  const world = newWorld();
  for (const id of ids) world.addTile(id, cut.tiles.get(id));
  return world;
};
const drain = (feed) => {
  let guard = 0;
  while (feed.pending > 0 && guard++ < 10000) feed.step();
};
const visits = (feed, x, z) => {
  const found = [];
  feed.scanner.near(x, z, (entry) => found.push(entry));
  return found;
};

test('whenSettled_failedTileInTheRing_resolves', async () => {
  const world = worldWith(['1_1', '2_1']);
  const ids = ['1_1', '2_1', '3_3'];   // 3_3 failed to load: it never joins the world
  const failed = [];
  let resolved = false;
  const waiting = whenSettled({ world, ids, failed: () => failed, poll: 5 }).then(() => { resolved = true; });
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(resolved, false, 'an unsettled tile keeps start waiting');
  failed.push('3_3');   // the streamer reports it failed: the page goes on without it
  await waiting;
  assert.equal(resolved, true);
});

test('whenSettled_tileLoadsLater_resolvesOnChange', async () => {
  const world = worldWith(['1_1']);
  const waiting = whenSettled({ world, ids: ['1_1', '2_1'], poll: 1000 });
  world.addTile('2_1', cut.tiles.get('2_1'));
  await waiting;
});

test('feed_removedTile_takesItsEntriesAndRoofs', () => {
  const world = worldWith(['1_1']);
  const box = tileBox(1, 1, FIXTURE_GRID);
  const house = { id: 'h1', x: box.x0 + 100.123, z: box.z0 + 100.321, base: 0, roofBase: 0, wallTop: 0 };
  let drawn = [];
  const feed = createTileFeed({ world, houses: () => drawn, radius: 60, grid: FIXTURE_GRID });
  feed.start();
  drain(feed);
  assert.ok(feed.scanner.has('1_1'));
  drawn = [house];
  feed.indexRoofs();
  assert.ok(visits(feed, house.x, house.z).some((entry) => entry.x === house.x && entry.z === house.z), 'the roof is indexed');
  world.removeTile('1_1');   // the patrol's onChange path
  assert.equal(feed.scanner.has('1_1'), false);
  assert.equal(feed.scanner.size, 0, 'the roof batch left with its tile');
  assert.equal(visits(feed, house.x, house.z).length, 0);
});

test('feed_reloadedTile_indexesItsRoofsAgain', () => {
  const world = worldWith(['1_1']);
  const box = tileBox(1, 1, FIXTURE_GRID);
  const house = { id: 'h1', x: box.x0 + 100.123, z: box.z0 + 100.321, base: 0, roofBase: 0, wallTop: 0 };
  let drawn = [house];
  const feed = createTileFeed({ world, houses: () => drawn, radius: 60, grid: FIXTURE_GRID });
  feed.start();
  drain(feed);
  assert.ok(visits(feed, house.x, house.z).some((entry) => entry.x === house.x), 'indexed with the tile');
  world.removeTile('1_1');
  drawn = [];   // the buildings layer is not drawn yet when the tile comes back
  world.addTile('1_1', cut.tiles.get('1_1'));
  drain(feed);
  assert.equal(visits(feed, house.x, house.z).some((entry) => entry.x === house.x && entry.z === house.z), false);
  drawn = [house];   // the layer is drawn
  feed.indexRoofs();
  assert.ok(visits(feed, house.x, house.z).some((entry) => entry.x === house.x && entry.z === house.z), 'its roof is indexed again');
});

test('feed_stepsAreCounted_andNeverExceedTheirWork', () => {
  const world = worldWith(['1_1', '1_3', '2_1']);
  const feed = createTileFeed({ world, houses: () => [], radius: 60, grid: FIXTURE_GRID, perStep: 40 });
  feed.start();
  const works = [];
  let guard = 0;
  while (feed.pending > 0 && guard++ < 10000) works.push(feed.step());
  assert.equal(feed.stats.tiles, 3);
  assert.ok(works.length > 9, `${works.length} steps for 3 tiles`);
  assert.equal(feed.stats.steps, works.length);
  assert.ok(feed.stats.mostWork <= Math.max(40, ...[...cut.tiles.values()].map((t) => t.json.bridges.pieces.length)), `most work ${feed.stats.mostWork}`);
});
