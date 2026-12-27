// #2735: the Hochrhein game's ground grid (groundgap.js, #2422) in the Zürich PoC debug window -- a wire lattice on the
// ground within 40 m of the viewpoint and a post per road edge, coloured by how far the edge stands over the ground
// beside it. Its own checkbox and storage key (zh-ground-grid), separate from the K grid (zuerich-metre-grid.js, purely
// visual) and from #2472's zuerich-road-gap.js (its own, separate reimplementation, tied to the K grid and left alone).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heightsOf, createGroundGrid } from '../poc/webgpu-zuerich/js/zuerich-ground-grid.js';
import { gapColor, GAP_OK } from '../groundgap.js';

// a fake tiled-world `view`: a flat road along x from (0,0) to (20,0), 4 m wide (edges at z = +-2), flat ground at `ground`
// everywhere except where `step` says otherwise; `bridgeDeck(x, z)` answers view.bridges.surfaceAt, null off a deck.
function fakeView({ ground = () => 0, bridgeDeck = () => null, bridge = false } = {}) {
  return {
    heightAt: (x, z) => ground(x, z),
    cuttings: { groundAt: (x, z, heightAt) => heightAt(x, z) },
    tunnels: { roadFloorAt: (x, z, terrain) => terrain },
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
  assert.ok(Math.abs(stats.near - 0.06) < 1e-9, 'flat road over flat ground: the lift only, well under GAP_OK');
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
  const view = { heightAt: () => 0, cuttings: { groundAt: (x, z, h) => h(x, z) }, tunnels: { roadFloorAt: (x, z, t) => t }, bridges: { surfaceAt: () => null }, nearestRoad: () => ({ gap: 1, bridge: false }) };
  const grid = createGroundGrid({ view, scene: fakeScene(), lib: fakeLib });
  grid.set(true);
  grid.update({ x: 1000, z: 1000 }, 1);
  assert.deepEqual(grid.stats, { n: 0, mean: null, max: null, near: null });
});
