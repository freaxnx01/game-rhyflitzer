// #2472: the Zürich metre grid's road-edge gap posts -- how far the road edge stands over the ground beside it
// (the main game's ground grid #2422 ported to the Zürich PoC). Pure: no three.js, no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GAP_OK, GAP_WARN, gapColor, gapStats, gapLine, roadEdgeSamples, stiltTransforms,
  loadGrid, saveGrid, createRoadGapPosts, roadGapLine
} from '../poc/webgpu-zuerich/js/zuerich-road-gap.js';

test('gapColor_byGap_blueWhenTheGroundStandsOverTheRoad', () => {
  assert.deepEqual(gapColor(-0.11), [0.2, 0.5, 1]);
});

test('gapColor_byGap_greenUpToTheOkThresholdOnBothSides', () => {
  assert.deepEqual(gapColor(-0.1), [0.2, 0.9, 0.2]);
  assert.deepEqual(gapColor(0.1), [0.2, 0.9, 0.2]);
});

test('gapColor_byGap_yellowOverTheOkThresholdUpToWarn', () => {
  assert.deepEqual(gapColor(0.1001), [1, 0.85, 0.1]);
  assert.deepEqual(gapColor(0.3), [1, 0.85, 0.1]);
});

test('gapColor_byGap_redBeyondWarn', () => {
  assert.deepEqual(gapColor(0.31), [1, 0.15, 0.1]);
});

test('gapThresholds_okAndWarn', () => {
  assert.equal(GAP_OK, 0.1);
  assert.equal(GAP_WARN, 0.3);
});

test('gapStats_empty_nNull', () => {
  assert.deepEqual(gapStats([], 0, 0), { n: 0, mean: null, max: null, near: null });
});

test('gapStats_three_meanMaxNear', () => {
  const s = gapStats([{ x: 0, z: 5, gap: 0.1 }, { x: 0, z: -5, gap: 0.5 }, { x: 9, z: 5, gap: 0.3 }], 0, -3);
  assert.equal(s.n, 3);
  assert.ok(Math.abs(s.mean - 0.3) < 1e-9);
  assert.equal(s.max, 0.5);
  assert.equal(s.near, 0.5);   // the sample nearest the car, at (0, -5)
});

test('gapLine_empty', () => {
  assert.equal(gapLine({ n: 0, mean: null, max: null, near: null }), 'gap — no road edge near');
});

test('gapLine_values', () => {
  assert.equal(gapLine({ n: 84, mean: 0.05, max: 0.31, near: 0.12 }), 'gap near 0.12 m · mean 0.05 · max 0.31 · n 84');
});

// a 4 m wide road along x from (0,0) to (20,0): its ribbon (zuerich-geom.js roadRibbon) has edges at z = +2 and z = -2,
// cross-sections every 2 m (its own RIBBON_STEP)
const ROAD = { pts: [[0, 0], [10, 0], [20, 0]], w: 4 };
const SLOPED_GROUND = (x, z) => 0.02 * x;   // rises along the road, flat across it: the ground beside the edge is level with it

test('roadEdgeSamples_flatRoad_gapIsLift', () => {
  const samples = roadEdgeSamples([ROAD], 10, 0, 45, SLOPED_GROUND);
  assert.ok(samples.length > 0);
  for (const s of samples) assert.ok(Math.abs(s.gap - 0.06) < 1e-6, `gap ${s.gap}`);
  assert.ok(samples.every((s) => Math.abs(s.top - (SLOPED_GROUND(s.x, s.z) + 0.06)) < 1e-6));
  assert.ok(samples.every((s) => Math.abs(s.ground - SLOPED_GROUND(s.x, s.z)) < 1e-6));
});

test('roadEdgeSamples_stepBesideEdge_gapIsStep', () => {
  // the ground 0.5 m outside the edge lies 0.4 m lower: the edge floats gap = lift + 0.4, red
  const samples = roadEdgeSamples([ROAD], 10, 0, 45, (x, z) => (Math.abs(z) <= 2 ? 0 : -0.4));
  assert.ok(samples.length > 0);
  for (const s of samples) {
    assert.ok(Math.abs(s.gap - 0.46) < 1e-6, `gap ${s.gap}`);
    assert.deepEqual(gapColor(s.gap), [1, 0.15, 0.1]);
  }
});

test('roadEdgeSamples_bridge_skipped', () => {
  const bridge = { pts: [[0, 0], [10, 0], [20, 0]], w: 4, bridge: true };
  assert.deepEqual(roadEdgeSamples([bridge], 10, 0, 45, () => 0), []);
  // a bridge among ground roads: only the ground road's edges show up
  const samples = roadEdgeSamples([bridge, ROAD], 10, 0, 45, () => 0);
  assert.ok(samples.length > 0);
});

test('roadEdgeSamples_beyondRadius_skipped', () => {
  assert.deepEqual(roadEdgeSamples([ROAD], 100, 100, 40, () => 0), []);   // the road lies nowhere near
  const near = roadEdgeSamples([ROAD], 0, 0, 45, () => 0);   // every sample, out to x = 20
  const within = roadEdgeSamples([ROAD], 0, 0, 10, () => 0);  // only the ones within 10 m of the car
  assert.equal(near.length, 22);
  assert.ok(within.length > 0 && within.length < near.length);
  for (const s of within) assert.ok(Math.hypot(s.x - 0, s.z - 0) <= 10 + 1e-9);
});

test('roadEdgeSamples_bothEdges_present', () => {
  const samples = roadEdgeSamples([ROAD], 10, 0, 45, () => 0);
  const plus = samples.filter((s) => Math.abs(s.z - 2) < 1e-9);
  const minus = samples.filter((s) => Math.abs(s.z + 2) < 1e-9);
  assert.ok(plus.length > 0, 'samples on the +w/2 edge');
  assert.ok(minus.length > 0, 'samples on the -w/2 edge');
  assert.equal(plus.length, minus.length);
});

test('roadEdgeSamples_twoMetreSpacing_elevenPerEdge', () => {
  // the 20 m road: a sample every 2 m along each edge, the endpoints included -- 11 per edge, 22 in all
  assert.equal(roadEdgeSamples([ROAD], 10, 0, 45, () => 0).length, 22);
});

test('roadEdgeSamples_cap_keepsTheNearest', () => {
  // car off the centre line, so no two samples share a distance: the 3 nearest are (10,2), (8,2), (12,2)
  const samples = roadEdgeSamples([ROAD], 10, 3, 45, () => 0, 2, 3);
  assert.equal(samples.length, 3);
  assert.deepEqual(samples.map((s) => [s.x, s.z]), [[10, 2], [8, 2], [12, 2]]);
});

test('stiltTransforms_post_spansLowToHighPlusRise', () => {
  const { matrices } = stiltTransforms([{ x: 1, z: 5, top: 2, ground: 1.6, gap: 0.4 }], 0.3);
  assert.equal(matrices.length, 16);
  assert.deepEqual([...matrices], [0.12, 0, 0, 0, 0, 2.3 - 1.6, 0, 0, 0, 0, 0.12, 0, 1, 1.6, 5, 1].map(Math.fround));
  // the ground over the road: the post still spans from the lower to 0.3 m over the higher
  const over = stiltTransforms([{ x: 0, z: 0, top: 1.6, ground: 2, gap: -0.4 }], 0.3).matrices;
  assert.deepEqual([...over], [0.12, 0, 0, 0, 0, 2.3 - 1.6, 0, 0, 0, 0, 0.12, 0, 0, 1.6, 0, 1].map(Math.fround));
});

test('stiltTransforms_colorMatchesGap', () => {
  const { colors } = stiltTransforms([
    { x: 0, z: 0, top: 0, ground: 0, gap: 0.05 },
    { x: 0, z: 0, top: 0, ground: 0, gap: 0.2 },
    { x: 0, z: 0, top: 0, ground: 0, gap: 0.5 },
    { x: 0, z: 0, top: 0, ground: 0, gap: -0.2 }
  ]);
  assert.deepEqual([...colors], [
    ...gapColor(0.05), ...gapColor(0.2), ...gapColor(0.5), ...gapColor(-0.2)
  ].map(Math.fround));
});

// a localStorage stand-in: `throws` one blocks storage entirely (private mode, full quota)
function fakeStorage(throws = false) {
  const map = new Map();
  return {
    getItem: (key) => { if (throws) throw new Error('blocked'); return map.get(key) ?? null; },
    setItem: (key, value) => { if (throws) throw new Error('blocked'); map.set(key, value); }
  };
}

test('gridStore_roundTrip', () => {
  assert.equal(loadGrid(fakeStorage()), false, 'absent means off');
  assert.equal(loadGrid(fakeStorage(true)), false, 'a blocked storage means off');
  const store = fakeStorage();
  saveGrid(store, true);
  assert.equal(store.getItem('zh-grid'), '1');
  assert.equal(loadGrid(store), true);
  saveGrid(store, false);
  assert.equal(store.getItem('zh-grid'), '0');
  assert.equal(loadGrid(store), false);
  assert.doesNotThrow(() => saveGrid(fakeStorage(true), true), 'a blocked storage must not break the toggle');
});

// the fake lib createRoadGapPosts draws with: a unit box, an instanced mesh that takes per-instance matrices and colours
class FakeBox {
  constructor() { this.translated = null; }
  translate(x, y, z) { this.translated = [x, y, z]; return this; }
}
class FakeInstancedMesh {
  constructor(geometry, material, count) {
    this.geometry = geometry;
    this.material = material;
    this.count = count;
    this.instanceMatrix = { array: new Float32Array(count * 16), needsUpdate: false };
    this.visible = true;
    this.frustumCulled = true;
    this.renderOrder = 0;
  }
  setMatrixAt(index, matrix) { this.instanceMatrix.array.set(matrix.elements, index * 16); }
  setColorAt(index, colour) {
    (this.instanceColor ??= { array: new Float32Array(this.count * 3), needsUpdate: false });
    this.instanceColor.array.set([colour.r, colour.g, colour.b], index * 3);
  }
}
class FakeMatrix4 {
  fromArray(array, offset) { this.elements = array.subarray(offset, offset + 16); return this; }
}
class FakeColor {
  fromArray(array, offset) { [this.r, this.g, this.b] = [array[offset], array[offset + 1], array[offset + 2]]; return this; }
}
const fakeScene = () => {
  const added = [];
  return { added, add: (mesh) => added.push(mesh) };
};
const gapLib = { THREE: { BoxGeometry: FakeBox, MeshBasicMaterial: function () {}, InstancedMesh: FakeInstancedMesh, Matrix4: FakeMatrix4, Color: FakeColor } };
// one post per sample of the 20 m road: a view that answers the road and a flat ground
const gapView = (calls = { n: 0 }) => ({
  calls,
  roadsNear: () => { calls.n++; return [ROAD]; },
  heightAt: () => 0
});

test('roadGapPosts_update_drawsOnePostPerSample', () => {
  const scene = fakeScene();
  const posts = createRoadGapPosts({ scene, lib: gapLib });
  assert.equal(posts.shown, false, 'hidden until the grid asks for them');
  posts.update(10, 0, gapView());
  const [mesh] = scene.added;
  assert.equal(posts.shown, true);
  assert.equal(posts.count, 22);
  assert.equal(mesh.count, 22);
  assert.equal(mesh.visible, true);
  assert.equal(mesh.frustumCulled, false, 'the instance box would cull wrongly');
  assert.ok(mesh.renderOrder > 0, 'drawn over the scene');
  assert.equal(mesh.geometry.translated?.[1], 0.5, 'the unit box spans y 0..1');
  assert.equal(mesh.instanceMatrix.needsUpdate, true);
  assert.equal(mesh.instanceColor.needsUpdate, true);
  // every drawn post is 0.06 m over flat ground: green
  assert.deepEqual([...mesh.instanceColor.array].slice(0, 6), [...gapColor(0.06), ...gapColor(0.06)].map(Math.fround));
  const stats = posts.stats();
  assert.equal(stats.n, 22);
  assert.ok(Math.abs(stats.near - 0.06) < 1e-9);
});

test('roadGapPosts_rebuildOnlyAfterEightMetres', () => {
  const posts = createRoadGapPosts({ scene: fakeScene(), lib: gapLib });
  const view = gapView();
  posts.update(10, 0, view);
  assert.equal(view.calls.n, 1);
  posts.update(12, 0, view);   // 2 m: no rebuild
  assert.equal(view.calls.n, 1);
  posts.update(17.99, 0, view);   // still under 8 m since the build at 10
  assert.equal(view.calls.n, 1);
  posts.update(18.01, 0, view);   // 8.01 m: rebuilt
  assert.equal(view.calls.n, 2);
});

test('roadGapPosts_hideAndReturn', () => {
  const posts = createRoadGapPosts({ scene: fakeScene(), lib: gapLib });
  posts.update(10, 0, gapView());
  posts.hide();
  assert.equal(posts.shown, false);
  assert.equal(posts.count, 0);
  const view = gapView();
  posts.update(10, 0, view);   // hidden posts rebuild even though the car did not move
  assert.equal(posts.shown, true);
  assert.equal(posts.count, 22);
  assert.equal(view.calls.n, 1);
  const stats = posts.stats();
  assert.equal(stats.n, 22);
  for (const key of ['mean', 'max', 'near']) assert.ok(Math.abs(stats[key] - 0.06) < 1e-9, `${key} ${stats[key]}`);
});

test('roadGapPosts_noRoads_countZeroAndStatsEmpty', () => {
  const posts = createRoadGapPosts({ scene: fakeScene(), lib: gapLib });
  posts.update(10, 0, { roadsNear: () => [], heightAt: () => 0 });
  assert.equal(posts.shown, true);
  assert.equal(posts.count, 0);
  assert.deepEqual(posts.stats(), { n: 0, mean: null, max: null, near: null });
  assert.deepEqual(posts.colours(), []);
});

test('roadGapLine_prefix_withValues', () => {
  assert.equal(roadGapLine({ n: 84, mean: 0.05, max: 0.31, near: 0.12 }), 'Fahrbahnrand gap near 0.12 m · mean 0.05 · max 0.31 · n 84');
});

test('roadGapLine_emptyStats_keinerInDerNaehe', () => {
  assert.equal(roadGapLine({ n: 0, mean: null, max: null, near: null }), 'Fahrbahnrand: keiner in der Nähe');
});

// a wide junction: the edges of a road that run inside another drivable road's ribbon are not road edges (as lampSpots drops
// lamps standing on another street's ribbon, #2057)
test('roadEdgeSamples_edgeInsideOtherRibbon_skipped', () => {
  const main = { pts: [[0, 0], [20, 0], [40, 0]], w: 8 };
  const side = { pts: [[20, -20], [20, 0], [20, 20]], w: 4 };   // crosses main: its edges between z -4 and 4 lie inside main
  const alone = roadEdgeSamples([side], 20, 0, 45, () => 0);
  const crossed = roadEdgeSamples([main, side], 20, 0, 45, () => 0);
  const onMain = (s) => Math.abs(s.z) < 3.9 && Math.abs(s.x - 20) > 1.9 && Math.abs(s.x - 20) < 2.1;   // side's own edges x=18/22
  assert.ok(alone.some(onMain));
  assert.ok(!crossed.some(onMain));
  // main's own edges (z = +-4) stay, also where the side road meets them
  assert.ok(crossed.some((s) => Math.abs(Math.abs(s.z) - 4) < 1e-6 && Math.abs(s.x - 5) < 1.5));
});

test('roadEdgeSamples_footwayAndBridgeDoNotBlock', () => {
  const main = { pts: [[0, 0], [20, 0], [40, 0]], w: 8 };
  const path = { pts: [[20, -20], [20, 0], [20, 20]], w: 4, cls: 'footway' };
  const deck = { pts: [[20, -20], [20, 0], [20, 20]], w: 4, bridge: true };
  const count = roadEdgeSamples([main], 20, 0, 45, () => 0).length;
  assert.equal(roadEdgeSamples([main, path], 20, 0, 45, () => 0).filter((s) => Math.abs(Math.abs(s.z) - 4) < 1e-6).length >= 1, true);
  assert.equal(roadEdgeSamples([main, deck], 20, 0, 45, () => 0).length, count);
});

test('roadGapPosts_stats_nearFollowsTheCarBetweenRebuilds', () => {
  const posts = createRoadGapPosts({ scene: fakeScene(), lib: gapLib });
  // ground drops 0.5 m beside the road beyond x = 15, so the gap there is 0.56 m, 0.06 m before it
  const view = { roadsNear: () => [ROAD], heightAt: (x, z) => (x > 15.4 && Math.abs(z) > 2.2 ? -0.5 : 0) };
  posts.update(10, 0, view);
  assert.ok(Math.abs(posts.stats().near - 0.06) < 1e-9);
  posts.update(17, 0, view);   // 7 m on: no rebuild, but the car now stands by the step
  assert.ok(Math.abs(posts.stats().near - 0.56) < 1e-9, 'the readout is the gap at the car, not at the last rebuild');
});
