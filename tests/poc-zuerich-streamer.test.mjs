// #1551 Task 19: the tile streamer and its frame budget. Deterministic: a fake clock (each fake build step advances it by
// `stepMs`), a fake fetch (immediate or deferred) and fake build generators; no wall clock, no three.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TILE, tileBox, tileId, boxDistance, viewDistances } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';
import { REACH } from '../poc/webgpu-zuerich/js/zuerich-driveworld.js';
import { createStreamer, FADE_MS } from '../poc/webgpu-zuerich/js/zuerich-streamer.js';

const LINE = (cols) => ({ x0: 0, z0: 0, size: 500, cols, rows: 1 });
const FAR_AWAY = { load: 1e5, unload: 1e5 + 300, buildingsLoad: 1e5, buildingsUnload: 1e5 + 300 };
const flush = () => new Promise((resolve) => setImmediate(resolve));

function gridIds(grid) {
  const ids = [];
  for (let j = 0; j < grid.rows; j++) for (let i = 0; i < grid.cols; i++) ids.push(tileId(i, j));
  return ids;
}

function setup({ grid = LINE(5), distances = FAR_AWAY, steps = 3, stepMs = 1, deferred = false, parallel, removePerFrame, throwIn = {}, failFetch = [], ground = false } = {}) {
  const clock = { t: 0 };
  const log = { fetched: [], built: [], added: [], removed: [], disposed: [], maxInFlight: 0, closed: 0 };
  const pending = new Map();
  let inFlight = 0;
  // #2445: a fake bitmap, closed exactly once by whichever side owns it
  const bitmap = ground ? { close() { log.closed += 1; } } : null;
  const fetchTile = (id) => {
    log.fetched.push(id);
    inFlight++;
    log.maxInFlight = Math.max(log.maxInFlight, inFlight);
    const files = { json: { id }, zth: new ArrayBuffer(8), ground: bitmap };
    const done = (value) => { inFlight--; return value; };
    if (failFetch.includes(id)) {
      inFlight--;
      return Promise.reject(new DOMException('The operation timed out.', 'TimeoutError'));
    }
    if (!deferred) return Promise.resolve(files).then(done);
    return new Promise((resolve) => pending.set(id, () => resolve(files))).then(done);
  };
  const generator = (kind) => function* (record) {
    log.built.push(`${kind} ${record.id}`);
    for (let k = 0; k < steps; k++) {
      clock.t += stepMs;
      if (k === 1 && throwIn[kind] === record.id) throw new Error(`${kind} ${record.id} broke`);
      yield;
    }
    return { kind, id: record.id };
  };
  const tiles = new Map();
  const world = {
    *addTileSteps(id, files) {
      yield;
      if (throwIn.addTile === id) throw new Error(`addTile ${id} broke`);
      log.added.push(id);
      tiles.set(id, { id, ground: files.ground ?? null });   // the record takes the bitmap over
    },
    removeTile(id) { log.removed.push(id); tiles.delete(id); },
    tile: (id) => tiles.get(id) ?? null,
    loadedIds: () => [...tiles.keys()]
  };
  const values = new Map();
  const fade = {
    set: (id, layer, value) => values.set(`${id} ${layer}`, value),
    get: (id, layer) => values.get(`${id} ${layer}`) ?? 0
  };
  const scene = new Set();
  const sceneApi = {
    add: (object) => { assert.ok(object, 'scene.add got a group'); scene.add(object); },
    remove: (object) => scene.delete(object)
  };
  const coarseMeshes = new Map(gridIds(grid).map((id) => [id, { visible: true }]));
  const farCity = new Map(gridIds(grid).map((id) => [id, { visible: true }]));
  const streamer = createStreamer({
    world, grid, distances, fetchTile, buildTile: generator('detail'), buildTileBuildings: generator('buildings'),
    disposeTile: (group) => {
      assert.ok(group, 'disposeTile got a group');
      log.disposed.push(`${group.kind} ${group.id}`);
    },
    scene: sceneApi, coarseMeshes, farCity, fade,
    now: () => clock.t, ...(parallel ? { parallel } : {}), ...(removePerFrame ? { removePerFrame } : {})
  });
  const inScene = (kind, id) => [...scene].some((group) => group.kind === kind && group.id === id);
  const resolveFetch = (id) => { pending.get(id)(); pending.delete(id); };
  return { clock, log, streamer, world, fade, scene, inScene, coarseMeshes, farCity, pending, resolveFetch };
}

// Ticks to completion: build everything fetched, then let every fade run out.
async function settle(s) {
  for (let round = 0; round < 10; round++) {
    await flush();
    s.streamer.tick(Infinity);
    s.clock.t += FADE_MS;
    s.streamer.tick(Infinity);
  }
}

test('tick_respectsBudget', async () => {
  const s = setup({ steps: 10, stepMs: 1 });
  s.streamer.update({ x: 250, z: 250 });
  await flush();
  const before = s.clock.t;
  s.streamer.tick();
  assert.equal(s.clock.t - before, 4, 'generators of 1 ms per step stop after 4 steps');
  assert.equal(s.streamer.stats().lastBuildMs, 4);
  s.streamer.tick(2);
  assert.equal(s.clock.t - before, 6);
});

test('tick_infinityBuildsAll', async () => {
  const s = setup({ steps: 7 });
  s.streamer.update({ x: 250, z: 250 });
  await flush();
  s.streamer.tick(Infinity);
  for (const id of gridIds(LINE(5))) {
    assert.ok(s.inScene('detail', id), `detail ${id} built`);
    assert.ok(s.inScene('buildings', id), `buildings ${id} built`);
  }
  const stats = s.streamer.stats();
  assert.equal(stats.building, null);
  assert.equal(stats.queued, 0);
  assert.deepEqual(stats.layers, { detail: 5, buildings: 5 });
  assert.deepEqual([...stats.loaded].sort(), gridIds(LINE(5)));
});

test('fetch_atMost4InFlight', async () => {
  const s = setup({ grid: LINE(10), deferred: true });
  s.streamer.update({ x: 250, z: 250 });
  assert.equal(s.log.fetched.length, 4);
  assert.deepEqual(s.log.fetched, ['0_0', '1_0', '2_0', '3_0'], 'nearest first');
  s.resolveFetch('0_0');
  await flush();
  assert.equal(s.log.fetched.length, 5, 'a freed slot starts the next fetch');
  while (s.pending.size) {
    s.resolveFetch(s.pending.keys().next().value);
    await flush();
    s.streamer.update({ x: 250, z: 250 });
  }
  assert.equal(s.log.fetched.length, 10);
  assert.equal(s.log.maxInFlight, 4);
});

test('remove_atMost2PerTick', async () => {
  const s = setup({ grid: LINE(6) });
  s.streamer.update({ x: 250, z: 250 });
  await settle(s);
  assert.equal(s.streamer.stats().loaded.length, 6);
  s.streamer.update({ x: 1e6, z: 1e6 });
  s.clock.t += FADE_MS;
  s.streamer.tick();
  assert.equal(s.log.removed.length, 2);
  s.streamer.tick();
  assert.equal(s.log.removed.length, 4);
  s.streamer.tick();
  assert.equal(s.log.removed.length, 6);
  assert.equal(s.scene.size, 0, 'both layers left the scene');
  assert.equal(s.log.disposed.length, 12, 'every detail and buildings group disposed');
});

test('coarse_hiddenOnlyWhileDetailShown', async () => {
  const s = setup({ grid: LINE(1), distances: { ...FAR_AWAY, buildingsLoad: 0, buildingsUnload: 0 } });
  const coarse = s.coarseMeshes.get('0_0');
  s.streamer.update({ x: 250, z: 250 });
  await flush();
  assert.equal(coarse.visible, true, 'before the build');
  s.streamer.tick(Infinity);
  assert.equal(coarse.visible, true, 'built, fade 0');
  s.streamer.tick();   // #1551 round 5: the frame that first draws the fresh build (at 0); its fade starts here
  s.clock.t += FADE_MS / 2;
  s.streamer.tick();
  assert.equal(coarse.visible, true, 'half faded in');
  s.clock.t += FADE_MS / 2;
  s.streamer.tick();
  assert.equal(s.fade.get('0_0', 'detail'), 1);
  assert.equal(coarse.visible, false, 'detail fully shown');
  s.streamer.update({ x: 1e6, z: 1e6 });
  assert.equal(coarse.visible, true, 'shown again before the fade-out starts');
  s.clock.t += FADE_MS / 2;
  s.streamer.tick();
  assert.equal(coarse.visible, true, 'during the fade-out');
  s.clock.t += FADE_MS / 2;
  s.streamer.tick();
  assert.deepEqual(s.log.removed, ['0_0']);
  assert.equal(coarse.visible, true, 'after removal');
});

test('staleFetch_dropped', async () => {
  const s = setup({ grid: LINE(3), deferred: true, distances: { load: 600, unload: 900, buildingsLoad: 600, buildingsUnload: 900 } });
  s.streamer.update({ x: 250, z: 250 });
  assert.deepEqual(s.log.fetched, ['0_0', '1_0']);
  s.streamer.update({ x: 1e6, z: 250 });   // both tiles leave the plan while their fetches run
  s.resolveFetch('0_0');
  s.resolveFetch('1_0');
  await flush();
  s.streamer.tick(Infinity);
  assert.deepEqual(s.log.built, []);
  assert.deepEqual(s.log.added, []);
  assert.equal(s.streamer.stats().queued, 0);
});

test('teleport_reordersQueue', async () => {
  const s = setup({ grid: LINE(10) , parallel: 10 });
  s.streamer.update({ x: -100, z: 250 });
  await flush();
  assert.equal(s.streamer.stats().queued, 10, '10 tiles fetched and waiting for their build');
  s.streamer.update({ x: 5100, z: 250 });  // teleport past the east end
  s.streamer.tick(0.5);
  assert.equal(s.log.built[0], 'detail 9_0', 'the nearest tile to the new focus builds first');
  s.streamer.tick(Infinity);
  assert.deepEqual(s.log.built.filter((b) => b.startsWith('detail')).slice(0, 3), ['detail 9_0', 'detail 8_0', 'detail 7_0']);
});

test('fade_rampsOver500ms', async () => {
  const s = setup({ grid: LINE(1) });
  s.streamer.update({ x: 250, z: 250 });
  await flush();
  s.streamer.tick(Infinity);
  assert.equal(s.fade.get('0_0', 'detail'), 0, 'a built layer starts invisible');
  s.streamer.tick();   // #1551 round 5: the frame that first draws the fresh build (at 0); its fade starts here
  s.clock.t += 250;
  s.streamer.tick();
  const half = s.fade.get('0_0', 'detail');
  assert.ok(Math.abs(half - 0.5) <= 0.05, `0.25 s: ${half}`);
  s.clock.t += 250;
  s.streamer.tick();
  assert.equal(s.fade.get('0_0', 'detail'), 1);
});

test('remove_onlyAfterFadeOut', async () => {
  const s = setup({ grid: LINE(1) });
  s.streamer.update({ x: 250, z: 250 });
  await settle(s);
  assert.equal(s.fade.get('0_0', 'detail'), 1);
  s.streamer.update({ x: 1e6, z: 1e6 });
  s.streamer.tick();
  assert.deepEqual(s.log.removed, [], 'not removed when the fade-out starts');
  s.clock.t += 250;
  s.streamer.tick();
  const half = s.fade.get('0_0', 'detail');
  assert.ok(Math.abs(half - 0.5) <= 0.05, `fading out: ${half}`);
  assert.deepEqual(s.log.removed, [], 'not removed half way');
  assert.ok(s.inScene('detail', '0_0'));
  s.clock.t += 250;
  s.streamer.tick();
  assert.deepEqual(s.log.removed, ['0_0']);
  assert.equal(s.fade.get('0_0', 'detail'), 0);
  assert.equal(s.fade.get('0_0', 'buildings'), 0);
  assert.ok(!s.inScene('detail', '0_0'));
});

test('buildingsLayer_followsOwnDistance', async () => {
  // the desktop fps fallback: tiles to 1500 m (unload 1800), buildings to 1000 m (unload 1300)
  const distances = viewDistances('', false, true);
  assert.deepEqual(distances, { load: 1500, unload: 1800, buildingsLoad: 1000, buildingsUnload: 1300 });
  const s = setup({ grid: LINE(5), distances });
  s.streamer.update({ x: -200, z: 250 });  // box distances 200, 700, 1200, 1700, 2200 m
  await settle(s);
  assert.ok(s.inScene('detail', '2_0'), 'the tile at 1200 m has its detail');
  assert.ok(!s.inScene('buildings', '2_0'), 'but no buildings layer');
  assert.ok(!s.log.built.includes('buildings 2_0'));
  assert.equal(s.farCity.get('2_0').visible, true, 'its far city stands in');
  assert.ok(s.inScene('buildings', '1_0'), 'the tile at 700 m has buildings');
  assert.equal(s.farCity.get('1_0').visible, false, 'whose far city hides once they are fully shown');
  assert.ok(!s.log.fetched.includes('3_0'), 'the tile at 1700 m is not loaded');
});

test('farCity_visibleWhileBuildingsFade', async () => {
  const s = setup({ grid: LINE(1) });
  const far = s.farCity.get('0_0');
  s.streamer.update({ x: 250, z: 250 });
  await flush();
  s.streamer.tick(Infinity);
  s.streamer.tick();   // #1551 round 5: the frame that first draws the fresh build (at 0); its fade starts here
  s.clock.t += 250;
  s.streamer.tick();
  assert.equal(far.visible, true, 'buildings half faded in');
  s.clock.t += 250;
  s.streamer.tick();
  assert.equal(far.visible, false);
  s.streamer.update({ x: 1e6, z: 1e6 });
  assert.equal(far.visible, true, 'shown before the buildings fade out');
});

test('plan_coversQueryReach', async () => {
  // ?rt=0 asks for no tiles at all; the streamer still keeps every tile within the drive queries' reach loaded.
  // Limmatquai sits 2.5 m south of the edge z = -128, so the tile north of it must load too.
  const s = setup({ grid: TILE, distances: viewDistances('?rt=0&rb=0', false), parallel: 1000 });
  const focus = { x: 16.0, z: -125.5 };
  s.streamer.update(focus);
  const reach = [];
  for (let j = 0; j < TILE.rows; j++) {
    for (let i = 0; i < TILE.cols; i++) {
      if (boxDistance(tileBox(i, j, TILE), focus.x, focus.z) <= REACH) reach.push(tileId(i, j));
    }
  }
  assert.ok(reach.length >= 2, `the focus is near an edge: ${reach}`);
  for (const id of reach) assert.ok(s.log.fetched.includes(id), `${id} lies within ${REACH} m`);
});

test('whenIdle_resolvesAfterBuildsAndFades', async () => {
  const s = setup({ grid: LINE(2) });
  let idle = false;
  s.streamer.update({ x: 250, z: 250 });
  s.streamer.whenIdle().then(() => { idle = true; });
  await flush();
  s.streamer.tick(Infinity);
  await flush();
  assert.equal(idle, false, 'fades still running');
  s.streamer.tick();   // #1551 round 5: the frame that first draws the fresh build (at 0); its fade starts here
  s.clock.t += FADE_MS;
  s.streamer.tick();
  await flush();
  assert.equal(idle, true);
});

test('setDistances_replansAroundTheLastFocus', async () => {
  const s = setup({ grid: LINE(5), distances: { load: 600, unload: 900, buildingsLoad: 600, buildingsUnload: 900 } });
  s.streamer.update({ x: 250, z: 250 });
  await settle(s);
  assert.deepEqual([...s.streamer.stats().loaded].sort(), ['0_0', '1_0']);
  s.streamer.setDistances(FAR_AWAY);
  await settle(s);
  assert.equal(s.streamer.stats().loaded.length, 5);
});

test('reenter_whileFadingOut_fadesBackIn', async () => {
  const s = setup({ grid: LINE(1) });
  s.streamer.update({ x: 250, z: 250 });
  await settle(s);
  s.streamer.update({ x: 1e6, z: 1e6 });
  s.clock.t += 250;
  s.streamer.tick();
  s.streamer.update({ x: 250, z: 250 });
  s.clock.t += 125;
  s.streamer.tick();
  const value = s.fade.get('0_0', 'detail');
  assert.ok(Math.abs(value - 0.75) <= 0.05, `fades back in from where it was: ${value}`);
  s.clock.t += FADE_MS;
  s.streamer.tick();
  assert.deepEqual(s.log.removed, []);
  assert.equal(s.fade.get('0_0', 'detail'), 1);
  assert.equal(s.log.fetched.length, 1, 'not fetched again');
});

// A failing build is logged and leaves its tile coarse; the streamer keeps building the rest.
async function failingRun(throwIn) {
  const warnings = [];
  const warn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    const s = setup({ grid: LINE(4), throwIn });
    s.streamer.update({ x: 250, z: 250 });
    await settle(s);
    return { s, warnings };
  } finally {
    console.warn = warn;
  }
}

test('buildThrows_tileStaysCoarse', async () => {
  const { s, warnings } = await failingRun({ detail: '1_0' });
  assert.equal(warnings.length, 1, 'the failure is logged');
  assert.deepEqual([...s.streamer.stats().loaded].sort(), ['0_0', '2_0', '3_0'], 'the other tiles still build');
  assert.ok(!s.inScene('detail', '1_0'));
  assert.deepEqual(s.world.loadedIds().sort(), ['0_0', '2_0', '3_0'], 'the half-built tile left the world again');
  assert.equal(s.coarseMeshes.get('1_0').visible, true);
  assert.equal(s.streamer.stats().building, null);
  assert.equal(s.log.built.filter((b) => b === 'detail 1_0').length, 1, 'no retry while it stays in range');
  s.streamer.update({ x: 1e6, z: 1e6 });
  await settle(s);
  assert.equal(s.scene.size, 0);
  assert.deepEqual(s.world.loadedIds(), []);
  assert.ok(!s.log.disposed.includes('detail 1_0'), 'nothing to dispose for the failed tile');
});

test('addTileThrows_tileStaysCoarse', async () => {
  const { s, warnings } = await failingRun({ addTile: '2_0' });
  assert.equal(warnings.length, 1);
  assert.deepEqual([...s.streamer.stats().loaded].sort(), ['0_0', '1_0', '3_0']);
  assert.deepEqual(s.world.loadedIds().sort(), ['0_0', '1_0', '3_0']);
  assert.ok(!s.log.built.includes('detail 2_0'), 'the builder never ran');
  assert.equal(s.coarseMeshes.get('2_0').visible, true);
});

test('buildingsThrow_detailStays', async () => {
  const { s, warnings } = await failingRun({ buildings: '0_0' });
  assert.equal(warnings.length, 1);
  assert.ok(s.inScene('detail', '0_0'), 'the tile keeps its detail');
  assert.ok(!s.inScene('buildings', '0_0'));
  assert.equal(s.farCity.get('0_0').visible, true, 'its far city stands in');
  assert.deepEqual(s.streamer.stats().layers, { detail: 4, buildings: 3 });
  s.streamer.update({ x: 1e6, z: 1e6 });
  await settle(s);
  assert.equal(s.scene.size, 0);
  assert.deepEqual(s.world.loadedIds(), []);
});

// #1551 fix round 1: while a teleport waits, the detail layers of its target ring are built before anything else -- before a
// nearer buildings layer (distance 0 ties ahead of a detail layer 200 m off) and before nearer detail tiles outside the ring.
test('prioritize_buildsWaitedForDetailFirst', async () => {
  const s = setup({ grid: LINE(5), parallel: 5 });
  s.streamer.update({ x: 250, z: 250 });
  await flush();
  s.streamer.tick(0.5);
  assert.deepEqual(s.log.built, ['detail 0_0'], 'one step: the nearest detail starts');
  s.streamer.prioritize(['3_0', '4_0']);   // the running build finishes first, then the ring
  s.streamer.tick(Infinity);
  assert.deepEqual(s.log.built.slice(1, 3), ['detail 3_0', 'detail 4_0'], 'the waited-for detail layers come first');
  assert.ok(s.log.built.indexOf('buildings 0_0') > 2, 'the nearer buildings layer waits');
  assert.ok(s.log.built.indexOf('detail 1_0') > 2, 'the nearer detail outside the ring waits');
});

test('prioritize_fetchesWaitedForFirst_andNullClears', async () => {
  const s = setup({ grid: LINE(5), parallel: 1, deferred: true });
  s.streamer.update({ x: 250, z: 250 });
  assert.deepEqual(s.log.fetched, ['0_0']);
  s.streamer.prioritize(['4_0']);
  s.resolveFetch('0_0');
  await flush();
  assert.deepEqual(s.log.fetched, ['0_0', '4_0'], 'the free fetch slot goes to the waited-for tile');
  s.streamer.prioritize(null);
  s.resolveFetch('4_0');
  await flush();
  assert.deepEqual(s.log.fetched, ['0_0', '4_0', '1_0'], 'nearest first again');
});

test('stats_listFailedDetailLayers', async () => {
  const { s } = await failingRun({ detail: '1_0' });
  assert.deepEqual(s.streamer.stats().failed, ['1_0']);
});

test('resetMaxBuildMs_startsTheMaximumAfresh', async () => {
  const s = setup({ steps: 10, stepMs: 1 });
  s.streamer.update({ x: 250, z: 250 });
  await flush();
  s.streamer.tick(6);
  assert.equal(s.streamer.stats().maxBuildMs, 6);
  s.streamer.resetMaxBuildMs();
  assert.equal(s.streamer.stats().maxBuildMs, 0);
  s.streamer.tick(2);
  assert.equal(s.streamer.stats().maxBuildMs, 2, 'the maximum counts again from the reset');
});

test('maxStepMs_isTheLongestSingleStep_notTheFramesBudget', async () => {
  const s = setup({ steps: 10, stepMs: 3 });
  s.streamer.update({ x: 250, z: 250 });
  await flush();
  s.streamer.tick(30);
  const stats = s.streamer.stats();
  assert.equal(stats.maxStepMs, 3, 'every step takes 3 ms');
  assert.ok(stats.maxBuildMs >= 30, `the build call ran its ${stats.maxBuildMs} ms budget`);
  s.streamer.resetMaxBuildMs();
  assert.equal(s.streamer.stats().maxStepMs, 0);
});

test('fadeIn_startsAtTheFirstTickAfterTheBuild_notAtItsEnd', async () => {
  // #1551 round 5: the frame after a build draws the new layer at 0, and that first draw (WebGL compiles, uploads) can be long;
  // the fade must not count it, or the layer's first visible frame is already part faded in (a pop-in).
  const s = setup({ grid: LINE(1), distances: { ...FAR_AWAY, buildingsLoad: 0, buildingsUnload: 0 } });
  s.streamer.update({ x: 250, z: 250 });
  await flush();
  s.streamer.tick(Infinity);
  s.clock.t += 300;   // the first render of the new tile
  s.streamer.tick();
  assert.equal(s.fade.get('0_0', 'detail'), 0, 'still invisible on the tick after the long first render');
  s.clock.t += 50;
  s.streamer.tick();
  const first = s.fade.get('0_0', 'detail');
  assert.ok(Math.abs(first - 0.1) <= 1e-9, `one 50 ms frame into the fade: ${first}`);
  s.clock.t += FADE_MS;
  s.streamer.tick();
  assert.equal(s.fade.get('0_0', 'detail'), 1);
});

// #1551 final review I2: a tile fetch past its deadline rejects; the tile is failed (stays coarse) and the streamer still goes idle.
test('fetchTimesOut_tileFailed_streamerIdle', async () => {
  const warnings = [];
  const warn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    const s = setup({ grid: LINE(3), failFetch: ['1_0'] });
    let idle = false;
    s.streamer.update({ x: 250, z: 250 });
    s.streamer.whenIdle().then(() => { idle = true; });
    await settle(s);
    await flush();
    assert.deepEqual(s.streamer.stats().failed, ['1_0']);
    assert.equal(s.coarseMeshes.get('1_0').visible, true);
    assert.equal(s.streamer.stats().queued, 0);
    assert.equal(warnings.length, 1, 'the timeout is logged');
    assert.equal(idle, true, 'a timed-out fetch does not keep the streamer busy');
  } finally {
    console.warn = warn;
  }
});

// ---------------------------------------------------------------- #2445: the ground bitmap's life in the streamer

// A fetched tile's ground bitmap reaches the record (the texture of #2445 Task 4 takes it over from there); the
// streamer hands it over and never closes it on the way through.
test('groundBitmap_aFetchedTile_handsItToTheRecordUnclosed', async () => {
  const s = setup({ grid: LINE(2), ground: true });
  s.streamer.update({ x: 250, z: 250 });
  await settle(s);
  assert.equal(s.log.closed, 0, 'a built tile\'s bitmap belongs to its texture now');
  for (const id of ['0_0', '1_0']) assert.ok(s.world.tile(id).ground, `${id} took the bitmap over`);
});

test('groundBitmap_tileLeavesThePlanDuringItsFetch_isClosed', async () => {
  const s = setup({ grid: LINE(3), deferred: true, ground: true,
    distances: { load: 600, unload: 900, buildingsLoad: 600, buildingsUnload: 900 } });
  s.streamer.update({ x: 250, z: 250 });
  assert.deepEqual(s.log.fetched, ['0_0', '1_0'], 'the tile at 750 m is out of the load distance');
  s.streamer.update({ x: 1e6, z: 250 });   // the tiles leave the plan while their fetches run
  s.resolveFetch('0_0');
  s.resolveFetch('1_0');
  await flush();
  s.streamer.tick(Infinity);
  assert.equal(s.log.closed, 2, 'every cancelled fetch closes its bitmap, exactly once');
  assert.deepEqual(s.log.added, [], 'no record was built');
});

test('groundBitmap_failedBuild_isClosedWithTheHalfBuiltRecord', async () => {
  const warnings = [];
  const warn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    const s = setup({ grid: LINE(2), ground: true, throwIn: { detail: '1_0' } });
    s.streamer.update({ x: 250, z: 250 });
    await settle(s);
    assert.ok(s.inScene('detail', '0_0'), 'the healthy tile stands');
    assert.ok(!s.inScene('detail', '1_0'));
    assert.equal(s.log.closed, 1, 'the failed build\'s record owned the bitmap, and closed it');
    assert.deepEqual(s.world.loadedIds(), ['0_0'], 'the half-built tile left the world again');
  } finally {
    console.warn = warn;
  }
});

test('groundBitmap_failedAddTile_isClosedWithTheFiles', async () => {
  const warnings = [];
  const warn = console.warn;
  console.warn = (...args) => warnings.push(args);
  try {
    const s = setup({ grid: LINE(2), ground: true, throwIn: { addTile: '1_0' } });
    s.streamer.update({ x: 250, z: 250 });
    await settle(s);
    assert.ok(s.inScene('detail', '0_0'));
    assert.equal(s.log.closed, 1, 'addTileSteps broke before the record took over: the files\' bitmap is closed');
    assert.deepEqual(s.world.loadedIds(), ['0_0']);
  } finally {
    console.warn = warn;
  }
});
