// #2735: the Hochrhein game's ground grid (groundgap.js, #2422) in the Zürich PoC debug window -- a wire lattice on the
// ground within 40 m of the viewpoint and a post per road edge, coloured by how far the edge stands over the ground
// beside it. Its own checkbox and storage key (zh-ground-grid), separate from the K grid (zuerich-metre-grid.js, purely
// visual) and from #2472's zuerich-road-gap.js (its own, separate reimplementation, tied to the K grid and left alone).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heightsOf, createGroundGrid, tileChangeNear, loadGroundGrid, saveGroundGrid, groundGridStrings, groundGapLine, GROUND_GRID_KEY } from '../poc/webgpu-zuerich/js/zuerich-ground-grid.js';
import { gapColor, GAP_OK } from '../groundgap.js';

// a fake tiled-world `view`: a flat road along x from (0,0) to (20,0), 4 m wide (edges at z = +-2), flat ground at `ground`
// everywhere except where `step` says otherwise; `bridgeDeck(x, z)` answers view.bridges.surfaceAt, null off a deck.
function fakeView({ ground = () => 0, bridgeDeck = () => null, bridge = false, floor = (x, z, terrain) => terrain } = {}) {
  return {
    roadsNear: () => [{ pts: [[0, 0], [20, 0]], w: 4, bridge }],
    heightAt: (x, z) => ground(x, z),
    cuttings: { groundAt: (x, z, heightAt) => heightAt(x, z) },
    tunnels: { roadFloorAt: floor },
    bridges: { surfaceAt: (x, z, y) => bridgeDeck(x, z, y) },
    nearestRoad: (x, z) => (Math.abs(z) <= 2 && x >= 0 && x <= 20 ? { gap: -1, bridge } : { gap: 1, bridge: false })
  };
}

test('heightsOf_flatRoadOverFlatGround_topIsGroundPlusLift', () => {
  const h = heightsOf(fakeView());
  assert.ok(Number.isFinite(h.surf(10, 2)));
  assert.ok(!Number.isFinite(h.surf(10, 5)), 'off the ribbon: not finite');
  assert.ok(Math.abs(h.top(10, 2) - 0.06) < 1e-9);
  assert.equal(h.ground(10, 5), 0);
  assert.equal(h.beside(10, 5, h.top(10, 2)), 0);
});

test('heightsOf_bridgeDeck_topIsTheDeckNotTheGroundBelow', () => {
  // the ground far below (a valley), but a deck at 12 m carries the road
  const h = heightsOf(fakeView({ ground: () => -20, bridgeDeck: () => 12, bridge: true }));
  assert.equal(h.top(10, 2), 12, 'the deck, not ground - 20 + lift');
  assert.equal(h.beside(10, 5, h.top(10, 2)), 12, 'a ribbon edge running onto the deck is measured against it');
});

test('heightsOf_besideNoDeck_fallsBackToGround', () => {
  const h = heightsOf(fakeView({ ground: () => 3 }));
  assert.equal(h.beside(10, 5, h.top(10, 2)), 3);
});

// the mesh/update behaviour: a fake three.js, just enough for LineSegments + BufferGeometry + BufferAttribute
class FakeMaterial { dispose() {} }
class FakeAttribute { constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; } }
class FakeGeometry {
  constructor() { this.attributes = {}; this.disposed = false; }
  setAttribute(name, attr) { this.attributes[name] = attr; return this; }
  dispose() { this.disposed = true; }
}
class FakeLineSegments {
  constructor(geometry, material) { this.geometry = geometry; this.material = material; this.visible = true; this.frustumCulled = true; this.renderOrder = 0; }
}
const fakeLib = { THREE: { BufferGeometry: FakeGeometry, BufferAttribute: FakeAttribute, LineSegments: FakeLineSegments, LineBasicMaterial: FakeMaterial } };
const fakeScene = () => { const added = []; return { added, add: (m) => added.push(m), remove: (...ms) => { for (const m of ms) { const i = added.indexOf(m); if (i >= 0) added.splice(i, 1); } } }; };

// a flat road, flat ground: every post is 0.06 m (ROAD_LIFT) over the ground -- green, "no gap" in game terms
const FLAT_ROAD = () => fakeView();

test('groundGrid_offByDefault_nothingDrawnOrComputed', () => {
  const view = { ...FLAT_ROAD(), nearestRoad: () => { throw new Error('must not be called while off'); } };
  const grid = createGroundGrid({ view, scene: fakeScene(), lib: fakeLib });
  assert.equal(grid.on, false);
  grid.update({ x: 10, z: 0 }, 1);
  assert.equal(grid.stats, null);
});

test('groundGrid_setOn_buildsLatticeAndPostsWithinRadius', () => {
  const scene = fakeScene();
  const grid = createGroundGrid({ view: FLAT_ROAD(), scene, lib: fakeLib });
  grid.set(true);
  assert.equal(grid.on, true);
  grid.update({ x: 10, z: 0 }, 1);
  const [lattice, posts] = scene.added;
  assert.equal(lattice.visible, true);
  assert.equal(posts.visible, true);
  assert.ok(lattice.geometry.attributes.position.array.length > 0);
  assert.ok(posts.geometry.attributes.position.array.length > 0);
  assert.ok(posts.geometry.attributes.color.array.length > 0);
  const stats = grid.stats;
  assert.ok(stats.n > 0);
  assert.ok(Math.abs(stats.near - 0.06) < 1e-6, 'flat road over flat ground: the lift only (the drawn ribbon is float32), well under GAP_OK');
  assert.ok(stats.near < GAP_OK);
  // #2735 Task 2: __poc.groundGrid reads these without reaching into the drawn meshes itself
  assert.equal(grid.posts, stats.n);
  assert.equal(grid.segments, lattice.geometry.attributes.position.array.length / 3 / 2);
  assert.ok(grid.segments > 0);
});

test('groundGrid_segmentsAndPosts_zeroWhileOff', () => {
  const grid = createGroundGrid({ view: FLAT_ROAD(), scene: fakeScene(), lib: fakeLib });
  grid.set(true);
  grid.update({ x: 10, z: 0 }, 1);
  assert.ok(grid.segments > 0 && grid.posts > 0);
  grid.set(false);
  assert.equal(grid.segments, 0);
  assert.equal(grid.posts, 0);
});

test('groundGrid_bridgeDeck_postMeasuredAgainstDeck', () => {
  const view = fakeView({ ground: () => -20, bridgeDeck: () => 12, bridge: true });
  const grid = createGroundGrid({ view, scene: fakeScene(), lib: fakeLib });
  grid.set(true);
  grid.update({ x: 10, z: 0 }, 1);
  assert.ok(Math.abs(grid.stats.near) < 1e-9, 'edge measured against the deck it runs onto, not the valley floor');
});

test('groundGrid_rebuildOnlyAfterEightMetresOrTilesVersionChange', () => {
  let builds = 0;
  const base = FLAT_ROAD();
  const view = { ...base, nearestRoad: (x, z) => { builds++; return base.nearestRoad(x, z); } };
  const grid = createGroundGrid({ view, scene: fakeScene(), lib: fakeLib });
  grid.set(true);
  grid.update({ x: 10, z: 0 }, 1);
  const afterFirst = builds;
  grid.update({ x: 12, z: 0 }, 1);   // 2 m: no rebuild
  assert.equal(builds, afterFirst);
  grid.update({ x: 17.99, z: 0 }, 1);   // still under 8 m since the build at 10
  assert.equal(builds, afterFirst);
  grid.update({ x: 18.01, z: 0 }, 1);   // 8.01 m: rebuilt
  assert.ok(builds > afterFirst);
  const afterMove = builds;
  grid.update({ x: 18.01, z: 0 }, 2);   // same spot, tiles changed: rebuilt
  assert.ok(builds > afterMove);
});

test('groundGrid_setOff_hidesAndStatsNull', () => {
  const grid = createGroundGrid({ view: FLAT_ROAD(), scene: fakeScene(), lib: fakeLib });
  grid.set(true);
  grid.update({ x: 10, z: 0 }, 1);
  grid.set(false);
  assert.equal(grid.stats, null);
});

test('groundGrid_noRoadNear_statsEmptyButNoThrow', () => {
  const view = { roadsNear: () => [], heightAt: () => 0, cuttings: { groundAt: (x, z, h) => h(x, z) }, tunnels: { roadFloorAt: (x, z, t) => t }, bridges: { surfaceAt: () => null }, nearestRoad: () => ({ gap: 1, bridge: false }) };
  const grid = createGroundGrid({ view, scene: fakeScene(), lib: fakeLib });
  grid.set(true);
  grid.update({ x: 1000, z: 1000 }, 1);
  assert.deepEqual(grid.stats, { n: 0, mean: null, max: null, near: null });
});

// the drawn road is a ribbon with a vertex every 2 m, lifted onto the ground there and straight between them -- NOT the
// ground's height at every point. A terrain peak between two vertices pokes through the ribbon: the edge must read blue.
test('groundGrid_terrainPeakBetweenRibbonVertices_edgeReadsBlue', () => {
  const peak = (x) => 0.5 * Math.max(0, 1 - Math.abs(x - 11));   // 0.5 m tent at x = 11, zero at the vertices x = 10 and 12
  const grid = createGroundGrid({ view: fakeView({ ground: peak }), scene: fakeScene(), lib: fakeLib });
  grid.set(true);
  grid.update({ x: 11, z: 2 }, 1);
  assert.ok(grid.stats.near < -0.3, `the ribbon is 0.06 over zero there, the ground 0.5: gap ${grid.stats.near}`);
});

test('groundGrid_ribbonOnSlope_edgeStaysGreen', () => {
  const grid = createGroundGrid({ view: fakeView({ ground: (x) => x * 0.1 }), scene: fakeScene(), lib: fakeLib });
  grid.set(true);
  grid.update({ x: 11, z: 2 }, 1);
  assert.ok(Math.abs(grid.stats.near - 0.06) < 1e-6, `a straight slope: ribbon and ground agree, gap ${grid.stats.near}`);
});

test('heightsOf_tunnelOrCuttingFloor_isTheGroundAndTheRoadLiesOnIt', () => {
  const h = heightsOf(fakeView({ floor: (x, z, terrain) => terrain - 3 }));
  assert.equal(h.ground(10, 5), -3);
  assert.ok(Math.abs(h.top(10, 2) - (-3 + 0.06)) < 1e-9);
});

test('heightsOf_latticeOnDeckOnlyWhereTheViewpointHeightReachesIt', () => {
  const deck = (x, z, y) => (y >= 11.5 ? 12 : null);
  const view = fakeView({ ground: () => -20, bridgeDeck: deck });
  assert.equal(heightsOf(view, { y: 12.3 }).lattice(10, 5), 12, 'on the deck: the lattice lies on it');
  assert.equal(heightsOf(view, { y: -19 }).lattice(10, 5), -20, 'under the deck: on the ground');
  assert.equal(heightsOf(view).lattice(10, 5), -20, 'no height known: the ground');
});

test('groundGrid_viewpointRisesOntoDeck_rebuilds', () => {
  let builds = 0;
  const base = fakeView();
  const view = { ...base, nearestRoad: (x, z) => { builds++; return base.nearestRoad(x, z); } };
  const grid = createGroundGrid({ view, scene: fakeScene(), lib: fakeLib });
  grid.set(true);
  grid.update({ x: 10, z: 0, y: 0 }, 1);
  const after = builds;
  grid.update({ x: 10, z: 0, y: 0.5 }, 1);
  assert.equal(builds, after, 'a small height change is no reason');
  grid.update({ x: 10, z: 0, y: 3 }, 1);
  assert.ok(builds > after, 'rising 3 m (a ramp onto a bridge) rebuilds');
});

test('tileChangeNear_onlyTilesWithinRadiusCount', () => {
  const grid = { x0: 0, z0: 0, size: 100, cols: 10, rows: 10 };
  const at = { x: 50, z: 50 };
  assert.equal(tileChangeNear({ added: ['0_0'], removed: [] }, at, grid, 40), true);
  assert.equal(tileChangeNear({ added: [], removed: ['5_5'] }, at, grid, 40), false);
  assert.equal(tileChangeNear({ added: ['5_5'], removed: ['0_0'] }, at, grid, 40), true, 'the nearby one is enough');
});

const memoryStorage = () => { const data = new Map(); return { data, getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)) }; };
const blockedStorage = { getItem() { throw new Error('SecurityError'); }, setItem() { throw new Error('QuotaExceededError'); } };

test('loadGroundGrid_firstVisit_off', () => {
  assert.equal(loadGroundGrid(memoryStorage()), false);
});

test('saveGroundGrid_thenLoad_remembersUnderZhGroundGrid', () => {
  const storage = memoryStorage();
  saveGroundGrid(storage, true);
  assert.equal(GROUND_GRID_KEY, 'zh-ground-grid');
  assert.equal(storage.data.get('zh-ground-grid'), '1');
  assert.equal(loadGroundGrid(storage), true);
  saveGroundGrid(storage, false);
  assert.equal(loadGroundGrid(storage), false);
});

test('groundGridStorage_blocked_toleratedAndOff', () => {
  assert.equal(loadGroundGrid(blockedStorage), false);
  assert.doesNotThrow(() => saveGroundGrid(blockedStorage, true));
});

test('groundGridStrings_deAndEn_labelThe', () => {
  assert.match(groundGridStrings('de').label, /^Bodengitter/);
  assert.match(groundGridStrings('en').label, /^Ground grid/);
  assert.equal(groundGridStrings('fr').label, groundGridStrings('en').label);
});

test('groundGapLine_withEdges_isTheGamesGapLineUnderTheNewName', () => {
  assert.equal(groundGapLine({ n: 3, mean: 0.1, max: 0.3, near: 0.06 }), 'Bodengitter gap near 0.06 m · mean 0.10 · max 0.30 · n 3');
  assert.equal(groundGapLine({ n: 0, mean: null, max: null, near: null }), 'Bodengitter: keine Fahrbahnränder in der Nähe');
});

test('groundGrid_builds_countedAndTimed', () => {
  const grid = createGroundGrid({ view: FLAT_ROAD(), scene: fakeScene(), lib: fakeLib });
  assert.equal(grid.builds, 0);
  grid.set(true);
  grid.update({ x: 10, z: 0 }, 1);
  grid.update({ x: 11, z: 0 }, 1);
  assert.equal(grid.builds, 1, 'the second update moved 1 m: no rebuild');
  assert.ok(grid.lastBuildMs >= 0);
});

// a rebuild must not hitch a frame: with a time budget it runs in slices over several update() calls and swaps in at the end
const runToEnd = (grid, at, version = 1, limit = 500) => {
  let calls = 0;
  const before = grid.builds;
  while (grid.builds === before && calls < limit) { grid.update(at, version); calls++; }
  return calls;
};

test('groundGrid_zeroBudget_spreadsTheBuildOverCallsAndGivesTheSameResult', () => {
  const whole = createGroundGrid({ view: FLAT_ROAD(), scene: fakeScene(), lib: fakeLib });
  whole.set(true);
  whole.update({ x: 10, z: 0 }, 1);
  const sliced = createGroundGrid({ view: FLAT_ROAD(), scene: fakeScene(), lib: fakeLib, budgetMs: 0 });
  sliced.set(true);
  sliced.update({ x: 10, z: 0 }, 1);
  assert.equal(sliced.builds, 0, 'one slice is not the whole build');
  assert.equal(sliced.segments, 0, 'nothing is shown before the first build completes');
  const calls = runToEnd(sliced, { x: 10, z: 0 });
  assert.ok(calls > 3 && calls < 500, `calls ${calls}`);
  assert.equal(sliced.posts, whole.posts);
  assert.equal(sliced.stats.n, whole.stats.n);
  assert.ok(Math.abs(sliced.stats.near - whole.stats.near) < 1e-9);
  assert.ok(sliced.segments >= whole.segments && sliced.segments > 0);
});

test('groundGrid_rebuildInSlices_keepsTheOldPictureUntilTheNewOneIsReady', () => {
  const grid = createGroundGrid({ view: FLAT_ROAD(), scene: fakeScene(), lib: fakeLib, budgetMs: 0 });
  grid.set(true);
  runToEnd(grid, { x: 10, z: 0 });
  const posts = grid.posts;
  grid.update({ x: 19, z: 0 }, 1);   // moved 9 m: a rebuild starts
  assert.equal(grid.builds, 1);
  assert.equal(grid.posts, posts, 'the old posts stay drawn meanwhile');
  runToEnd(grid, { x: 19, z: 0 });
  assert.equal(grid.builds, 2);
});

test('groundGrid_setOffMidBuild_dropsTheBuild', () => {
  const grid = createGroundGrid({ view: FLAT_ROAD(), scene: fakeScene(), lib: fakeLib, budgetMs: 0 });
  grid.set(true);
  grid.update({ x: 10, z: 0 }, 1);
  grid.set(false);
  grid.update({ x: 10, z: 0 }, 1);
  assert.equal(grid.builds, 0);
  assert.equal(grid.segments, 0);
});

test('groundGrid_drivingFasterThanItBuilds_stillFinishesABuild', () => {
  // 1 m per frame: the 8 m rebuild distance passes long before a build of many slices ends
  const grid = createGroundGrid({ view: FLAT_ROAD(), scene: fakeScene(), lib: fakeLib, budgetMs: 0 });
  grid.set(true);
  for (let k = 0; k < 1500; k++) grid.update({ x: k, z: 0 }, 1);
  assert.ok(grid.builds >= 2, `${grid.builds} builds over 1500 m`);
});

test('groundGrid_teleportMidBuild_startsOverAtTheNewPlace', () => {
  const grid = createGroundGrid({ view: FLAT_ROAD(), scene: fakeScene(), lib: fakeLib, budgetMs: 0 });
  grid.set(true);
  grid.update({ x: 5000, z: 0 }, 1);
  runToEnd(grid, { x: 10, z: 0 });
  assert.equal(grid.builds, 1);
  assert.ok(grid.stats.n > 0, 'the build stands at the new place, where the road is');
});

test('heightsOf_crownedGround_theRibbonFollowsItAcrossTheWidth', () => {
  // #2741: a wide road is drawn with rows across its width, so its middle lies on the crown, not on a line between the edges
  const crown = (x, z) => 0.3 * (1 - Math.min(1, Math.abs(z) / 5));
  const view = {
    ...fakeView({ ground: crown }), roadsNear: () => [{ pts: [[0, 0], [20, 0]], w: 10, bridge: false }],
    nearestRoad: (x, z) => ({ gap: Math.abs(z) <= 5 ? -1 : 1, bridge: false })
  };
  const h = heightsOf(view, { x: 10, z: 0, y: 0 });
  assert.ok(Math.abs(h.top(10, 0) - 0.06 - crown(10, 0)) < 0.02, `ribbon ${h.top(10, 0)} over a crown of ${crown(10, 0)}`);
});
