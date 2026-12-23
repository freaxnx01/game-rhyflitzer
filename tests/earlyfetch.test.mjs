// #2200: earlyfetch.js asks for the data files the load will want, game.js takes each once
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { earlyUrls, startEarly, earlyFetch, dropEarly, bakeUrl, HOCHRHEIN_FILES } from '../earlyfetch.js';
import { REGIONS } from '../regions.js';
import { profileSettings } from '../gfxprofile.js';

const GAME = readFileSync(new URL('../game.js', import.meta.url), 'utf8');

test('earlyUrls_defaultLight_worldTerrainAndTheFourLightBakes', () => {
  assert.deepEqual(earlyUrls({ search: '?gfx=light', profile: 'light' }), [
    './data/world_hochrhein.json', './data/terrain_hochrhein.mmh', './data/bake_hochrhein_light_terrain.bin',
    './data/bake_hochrhein_light_fields.bin', './data/bake_hochrhein_light_ground.bin', './data/bake_hochrhein_light_fine.bin', './data/bake_hochrhein_light_roads.bin',
  ]);
});

test('earlyUrls_full_noFieldOrFineBake', () => {
  assert.deepEqual(earlyUrls({ search: '', profile: 'full' }).slice(2), ['./data/bake_hochrhein_full_terrain.bin', './data/bake_hochrhein_full_roads.bin']);
});

test('earlyUrls_generatedWorldOrOtherRegion_nothing', () => {
  assert.deepEqual(earlyUrls({ search: '?world=abc123', profile: 'light' }), []);
  assert.deepEqual(earlyUrls({ search: '?region=ehrendingen', profile: 'light' }), []);
  assert.equal(earlyUrls({ search: '?region=Hochrhein', profile: 'light' }).length, 7);
  assert.ok(!earlyUrls({ search: '?groundbake=0', profile: 'light' }).some((u) => u.includes('_ground.bin')));   // the ground built live: its bake is not fetched
});

test('earlyUrls_nobake_onlyWorldAndTerrain', () => {
  assert.deepEqual(earlyUrls({ search: '?nobake=1', profile: 'light' }), [HOCHRHEIN_FILES.world, HOCHRHEIN_FILES.terrain]);
});

test('hochrheinFiles_matchTheRegion', () => {
  assert.equal(HOCHRHEIN_FILES.world, REGIONS.hochrhein.world);
  assert.equal(HOCHRHEIN_FILES.terrain, REGIONS.hochrhein.terrain);
});

// the bakes game.js asks for are the ones started early: the same URL, the same profile conditions
test('bakeUrl_fieldsAndFineAreLightOnly_asGameJsAsks', () => {
  assert.equal(bakeUrl('full', 'terrain'), './data/bake_hochrhein_full_terrain.bin');
  assert.equal(bakeUrl('light', 'fields'), './data/bake_hochrhein_light_fields.bin');
  assert.equal(profileSettings('light').fieldRefine, false);
  assert.equal(profileSettings('full').fieldRefine, true);
  for (const part of ['terrain', 'fields', 'ground', 'fine', 'roads']) assert.ok(GAME.includes(`earlyFetch(bakeUrl(GFX.profile, '${part}'))`), part);
  assert.ok(!/fetch\(`?'?\.\/data\/bake_hochrhein/.test(GAME), 'game.js fetches no bake past earlyFetch');
});

test('earlyFetch_notStarted_fetchesItself', async () => {
  const asked = [];
  const r = await earlyFetch('./data/x.bin', (u) => { asked.push(u); return Promise.resolve('fresh'); });
  assert.equal(r, 'fresh');
  assert.deepEqual(asked, ['./data/x.bin']);
});

test('startEarly_handsEachResponseOutOnce_thenFetchesAfresh', async () => {
  const asked = [];
  const fetchFn = (u) => { asked.push(u); return Promise.resolve(`r${asked.length}`); };
  startEarly(['./a.bin'], fetchFn);
  assert.equal(await earlyFetch('./a.bin', fetchFn), 'r1');
  assert.equal(await earlyFetch('./a.bin', fetchFn), 'r2');
  assert.deepEqual(asked, ['./a.bin', './a.bin']);
});

test('startEarly_worldFileFirst_theRestAtLowPriority', () => {
  const opts = [];
  startEarly(['./w.json', './t.mmh'], (u, o) => { opts.push(o); return Promise.resolve(u); });
  assert.deepEqual(opts, [undefined, { priority: 'low' }]);
  dropEarly();
});

test('startEarly_offline_theTakerSeesTheRejection', async () => {
  startEarly(['./b.bin'], () => Promise.reject(new Error('offline')));
  await assert.rejects(earlyFetch('./b.bin'), /offline/);
});

test('dropEarly_forgetsWhatNobodyTook', async () => {
  let cancelled = 0;
  startEarly(['./c.bin'], () => Promise.resolve({ body: { cancel: () => { cancelled++; } } }));
  dropEarly();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(cancelled, 1);
  assert.equal(await earlyFetch('./c.bin', () => Promise.resolve('fresh')), 'fresh');
});

// game.js starts the list before the map stage and takes the world file, the terrain and the bakes through it
test('gameJs_startsEarlyBeforeTheMapStage_andTakesTheFilesThroughEarlyFetch', () => {
  const started = GAME.indexOf('startEarly(earlyUrls({ search: location.search, profile: GFX.profile }), DATA_CACHE.fetch);');   // #2163: through the data cache
  assert.ok(started > GAME.indexOf('const GFX = (() => {'));
  assert.ok(started < GAME.indexOf("await loadStage('map');"));
  assert.equal((GAME.match(/fetch: \(u\) => earlyFetch\(u\)/g) || []).length, 2);
  assert.ok(GAME.indexOf('dropEarly();') > GAME.indexOf('await loadHochrheinTerrain('));
});
