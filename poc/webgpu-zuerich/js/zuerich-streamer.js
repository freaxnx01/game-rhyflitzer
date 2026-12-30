// #1551 Task 19: the tile streamer. It decides which tiles (detail layer) and which buildings layers to hold around the focus,
// fetches tiles (at most `parallel` at once), runs their build generators inside a per-frame budget, fades each layer in after
// its build and out before its removal, and removes at most `removePerFrame` per frame. Pure: no three.js, no DOM -- the
// builders, scene, meshes and fade are injected.
import { planLoads, tileBox, tileId, boxDistance } from './zuerich-tile-grid.js';
import { BUILD_WAITS } from './zuerich-step-work.js';
import { REACH } from './zuerich-driveworld.js';

export const FADE_MS = 500;

// A layer's life: wait (for a fetch slot) -> fetching -> queued (for the builder) -> building -> shown (fading in or full)
// -> hiding (fading out) -> removed. Buildings layers skip the fetch: they start queued once their tile's detail is shown.
const PENDING = new Set(['wait', 'fetching', 'queued', 'building']);
const VISIBLE = new Set(['shown', 'hiding']);

/**
 * The effective plan distances: the tile load distance never drops below the drive queries' reach (driveworld REACH), so a
 * focus near a tile edge always has the neighbour its road and ground queries read; unload is never below load.
 */
function planDistances(distances) {
  const load = Math.max(distances.load, REACH);
  const buildingsLoad = distances.buildingsLoad;
  return {
    load, unload: Math.max(distances.unload, load),
    buildingsLoad, buildingsUnload: Math.max(distances.buildingsUnload, buildingsLoad)
  };
}

function layerValue(layer, t) {
  if (layer.t0 === null) return layer.from;   // a fresh build whose fade has not started (startFadeIn)
  const value = layer.from + layer.dir * (t - layer.t0) / FADE_MS;
  return Math.min(1, Math.max(0, value));
}

/**
 * createStreamer({world, grid, distances, fetchTile, buildTile, buildTileBuildings, disposeTile, scene, coarseMeshes, farCity,
 * fade, now, budgetMs = 4, parallel = 4, removePerFrame = 2}).
 * - `fetchTile(id) -> Promise<{json, zth}>`; the files go to `world.addTileSteps` (a generator) as the first steps of the tile's
 *   build job.
 * - `buildTile(record, world)` / `buildTileBuildings(record, world)` are generators that yield between bounded steps and return
 *   the group (the page binds materials and stages); `disposeTile(group)` frees a removed group of either layer.
 * - `coarseMeshes` / `farCity`: Map<id, {visible}>. A tile's coarse ground hides once its detail fade is 1 and shows again before
 *   its fade-out; its far city shows while its buildings fade is below 1.
 * - `now()` in milliseconds (performance.now in the page).
 * update(focus) replans; tick(budgetMs) fades, removes and builds; whenIdle(); stats(); setDistances(distances); prioritize(ids).
 */
export function createStreamer({
  world, grid, distances, fetchTile, buildTile, buildTileBuildings, disposeTile, scene, coarseMeshes, farCity, fade, now,
  budgetMs = 4, parallel = 4, removePerFrame = 2
}) {
  const detail = new Map();      // id -> layer
  const buildings = new Map();   // id -> layer
  const distance = new Map();    // id -> box distance to the last focus
  let plan = planDistances(distances);
  let focus = null;
  let inFlight = 0;
  let current = null;            // { layer, steps }
  let lastBuildMs = 0;
  let maxBuildMs = 0;
  let maxStepMs = 0;   // the longest single build step: what the counted work bounds (maxBuildMs also holds the frame's budget)
  let idleWaiters = [];
  let priority = new Set();       // detail ids built (and fetched) before anything else: the ring a teleport waits for

  const show = (meshes, id, visible) => {
    const mesh = meshes?.get(id);
    if (mesh) mesh.visible = visible;
  };
  const distanceOf = (id) => distance.get(id) ?? Infinity;
  const first = (layer) => (layer.kind === 'detail' && priority.has(layer.id) ? 0 : 1);
  const ahead = (a, b) => first(a) - first(b) || distanceOf(a.id) - distanceOf(b.id);
  const nearest = (layers) => layers.reduce((best, layer) => (best === null || ahead(layer, best) < 0 ? layer : best), null);

  function measure() {
    for (let j = 0; j < grid.rows; j++) {
      for (let i = 0; i < grid.cols; i++) distance.set(tileId(i, j), boxDistance(tileBox(i, j, grid), focus.x, focus.z));
    }
  }

  function startFade(layer, dir) {
    const t = now();
    layer.from = VISIBLE.has(layer.state) ? layerValue(layer, t) : 0; // a fresh build starts invisible
    layer.t0 = t;
    layer.dir = dir;
    layer.state = dir > 0 ? 'shown' : 'hiding';
    layer.value = layerValue(layer, t);
    fade.set(layer.id, layer.kind, layer.value);
  }

  // A freshly built layer fades in from the first tick after its build, not from the build's end: the frame that follows the build
  // draws it at 0, and that first draw (WebGL compiles and uploads) can take a few hundred ms, which would otherwise count as fade
  // time (#1551: a tile's first visible frame was 44 % faded in). advanceFades starts the clock.
  function startFadeIn(layer) {
    layer.from = 0;
    layer.t0 = null;
    layer.dir = +1;
    layer.state = 'shown';
    layer.value = 0;
    fade.set(layer.id, layer.kind, 0);
  }

  function hide(layer) {
    if (layer.kind === 'detail') show(coarseMeshes, layer.id, true);
    else show(farCity, layer.id, true);
    startFade(layer, -1);
  }

  // Drops a layer that has nothing in the scene yet (a running build finishes first and is then faded out).
  function forget(map, layer) {
    if (layer.state !== 'building') map.delete(layer.id);
  }

  function planDetail() {
    const loaded = new Set(detail.keys());
    const { add, remove } = planLoads({ focus, loaded, pending: new Set(), load: plan.load, unload: plan.unload, grid });
    for (const id of add) detail.set(id, { id, kind: 'detail', state: 'wait' });
    for (const id of remove) {
      const layer = detail.get(id);
      if (layer.state === 'shown') hide(layer);
      else if (layer.state !== 'hiding') forget(detail, layer);
    }
    for (const layer of detail.values()) {
      if (layer.state === 'hiding' && distanceOf(layer.id) <= plan.load) startFade(layer, +1);
    }
  }

  function planBuildings() {
    const loaded = new Set(buildings.keys());
    const ineligible = new Set([...distance.keys()].filter((id) => detail.get(id)?.state !== 'shown'));
    const { add, remove } = planLoads({
      focus, loaded, pending: ineligible, load: plan.buildingsLoad, unload: plan.buildingsUnload, grid
    });
    for (const id of add) buildings.set(id, { id, kind: 'buildings', state: 'queued' });
    for (const layer of buildings.values()) {
      const detailShown = detail.get(layer.id)?.state === 'shown';
      const out = !detailShown || remove.includes(layer.id);
      if (out && layer.state === 'shown') hide(layer);
      else if (out && (layer.state === 'queued' || layer.state === 'failed')) forget(buildings, layer);
      else if (!out && layer.state === 'hiding' && distanceOf(layer.id) <= plan.buildingsLoad) startFade(layer, +1);
    }
  }

  function pumpFetches() {
    while (inFlight < parallel) {
      const layer = nearest([...detail.values()].filter((l) => l.state === 'wait'));
      if (!layer) return;
      layer.state = 'fetching';
      inFlight++;
      fetchTile(layer.id).then(
        (files) => {
          if (detail.get(layer.id) !== layer) { // the tile left the plan while its fetch ran
            files.ground?.close();   // #2445: nothing else will ever read the dropped files' bitmap
            return;
          }
          layer.files = files;
          layer.state = 'queued';
        },
        (error) => {
          console.warn(`Zürich streamer: tile ${layer.id} failed to load and stays coarse.`, error);
          if (detail.get(layer.id) === layer) layer.state = 'failed';
        }
      ).finally(() => {
        inFlight--;
        pumpFetches();
        settleIdle();
      });
    }
  }

  function* detailJob(layer) {
    yield* world.addTileSteps(layer.id, layer.files);
    layer.files = null;
    yield;
    return yield* buildTile(world.tile(layer.id), world);
  }

  function nextJob() {
    const queued = [...detail.values(), ...buildings.values()].filter((l) => l.state === 'queued');
    // the prioritized detail layers first, then nearest first; on a tie the detail layer (it carries the ground the buildings stand on)
    queued.sort((a, b) => ahead(a, b) || (a.kind === 'detail' ? -1 : 1) - (b.kind === 'detail' ? -1 : 1));
    const layer = queued[0];
    if (!layer) return null;
    layer.state = 'building';
    const steps = layer.kind === 'detail' ? detailJob(layer) : buildTileBuildings(world.tile(layer.id), world);
    return { layer, steps };
  }

  function finish(layer, group) {
    layer.group = group;
    scene.add(group);
    startFadeIn(layer);
    if (!focus) return;
    if (layer.kind === 'detail') {
      if (distanceOf(layer.id) > plan.unload) hide(layer);
      planBuildings();
    } else if (distanceOf(layer.id) > plan.buildingsUnload || detail.get(layer.id)?.state !== 'shown') {
      hide(layer);
    }
  }

  function removeGroup(map, layer) {
    map.delete(layer.id);
    fade.set(layer.id, layer.kind, 0);
    scene.remove(layer.group);
    disposeTile(layer.group);
  }

  // Removes a faded-out tile (with its buildings layer) or buildings layer; false while its buildings are still building.
  function remove(layer) {
    if (layer.kind === 'buildings') {
      removeGroup(buildings, layer);
      show(farCity, layer.id, true);
      return true;
    }
    const own = buildings.get(layer.id);
    if (own?.state === 'building') return false;
    if (own && VISIBLE.has(own.state)) removeGroup(buildings, own);
    else if (own) buildings.delete(own.id);
    show(farCity, layer.id, true);
    removeGroup(detail, layer);
    world.removeTile(layer.id);
    show(coarseMeshes, layer.id, true);
    return true;
  }

  function advanceFades(t) {
    for (const layer of [...detail.values(), ...buildings.values()]) {
      if (!VISIBLE.has(layer.state)) continue;
      if (layer.t0 === null) layer.t0 = t;   // drawn once at 0 since its build: its fade starts now
      const value = layerValue(layer, t);
      if (value !== layer.value) {
        layer.value = value;
        fade.set(layer.id, layer.kind, value);
      }
      if (layer.state !== 'shown') continue;
      if (layer.kind === 'detail') show(coarseMeshes, layer.id, value < 1);
      else show(farCity, layer.id, value < 1);
    }
  }

  function removeFaded() {
    const faded = [...detail.values(), ...buildings.values()]
      .filter((layer) => layer.state === 'hiding' && layer.value === 0)
      .sort((a, b) => distanceOf(b.id) - distanceOf(a.id));
    let removed = 0;
    for (const layer of faded) {
      if (removed >= removePerFrame) return;
      if (layer.kind === 'buildings' && (buildings.get(layer.id) !== layer || detail.get(layer.id)?.state === 'hiding')) continue; // goes with its tile
      if (remove(layer)) removed++;
    }
  }

  // One step of a build job, or null when it threw: the layer is then failed like a failed fetch (logged, the tile stays coarse
  // or keeps its far city, no retry until it leaves the unload distance) and a half-added tile leaves the world again.
  // #2445: the ground colour map bitmap goes with it -- it is still held by the files (addTileSteps threw before the
  // record took it) or by the record itself (the build threw after detailJob cleared the files), and nothing else frees it.
  function runStep(layer, steps) {
    try {
      return steps.next();
    } catch (error) {
      console.warn(`Zürich streamer: the ${layer.kind} layer of tile ${layer.id} failed to build and stays out.`, error);
      layer.state = 'failed';
      const ground = layer.kind === 'detail' ? (layer.files?.ground ?? world.tile(layer.id)?.ground ?? null) : null;
      layer.files = null;
      if (layer.kind === 'detail' && world.tile(layer.id)) world.removeTile(layer.id);
      ground?.close();
      return null;
    }
  }

  function build(budget) {
    const start = now();
    while (now() - start < budget) {
      current ??= nextJob();
      if (!current) break;
      const { layer, steps } = current;
      const stepStart = now();
      const step = runStep(layer, steps);
      if (step && !step.done) {
        maxStepMs = Math.max(maxStepMs, now() - stepStart);
        if (step.value === BUILD_WAITS) break;
        continue;
      }
      current = null;
      if (step) finish(layer, step.value);
      maxStepMs = Math.max(maxStepMs, now() - stepStart);
    }
    lastBuildMs = now() - start;
    if (Number.isFinite(budget)) maxBuildMs = Math.max(maxBuildMs, lastBuildMs);
  }

  function isIdle() {
    if (current || inFlight > 0) return false;
    return [...detail.values(), ...buildings.values()].every((layer) => {
      if (PENDING.has(layer.state) || layer.state === 'hiding') return false;
      return layer.state !== 'shown' || layer.value === 1;
    });
  }

  function settleIdle() {
    if (!idleWaiters.length || !isIdle()) return;
    const waiters = idleWaiters;
    idleWaiters = [];
    for (const resolve of waiters) resolve();
  }

  function replan() {
    measure();
    planDetail();
    planBuildings();
    pumpFetches();
  }

  return {
    budgetMs,
    update(next) {
      focus = { x: next.x, z: next.z };
      replan();
    },
    tick(budget = this.budgetMs) {
      advanceFades(now());
      removeFaded();
      build(budget);
      settleIdle();
    },
    whenIdle() {
      return new Promise((resolve) => {
        idleWaiters.push(resolve);
        settleIdle();
      });
    },
    stats() {
      const count = (map) => [...map.values()].filter((layer) => VISIBLE.has(layer.state)).length;
      return {
        loaded: [...detail.values()].filter((layer) => VISIBLE.has(layer.state)).map((layer) => layer.id),
        queued: [...detail.values(), ...buildings.values()].filter((l) => ['wait', 'fetching', 'queued'].includes(l.state)).length,
        building: current ? current.layer.id : null,
        failed: [...detail.values()].filter((layer) => layer.state === 'failed').map((layer) => layer.id),
        lastBuildMs,
        maxBuildMs,
        maxStepMs,
        layers: { detail: count(detail), buildings: count(buildings) }
      };
    },
    /** #1551: starts the maxBuildMs maximum afresh (the GPU tests measure a drive or a teleport after the page's own warm-up). */
    resetMaxBuildMs() {
      maxBuildMs = 0;
      maxStepMs = 0;
    },
    /** #1551: the detail layers of `ids` are fetched and built before any other layer (a teleport's ring); null clears it. */
    prioritize(ids) {
      priority = new Set(ids ?? []);
      pumpFetches();
    },
    setDistances(next) {
      plan = planDistances(next);
      if (focus) replan();
    }
  };
}
