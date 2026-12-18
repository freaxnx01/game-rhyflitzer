// #1813: the Hochrhein assembled once (#1802) -- the six parts wired to each other and the one WorldView over them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missingMembers } from '../worldview.js';
import { createHochrheinWorld } from '../hochrhein-world.js';
import { gridAdd } from '../world.js';

// the smallest world there is: the hand-traced region, no layout and no measured terrain
const HAND = { layout: null, real: null, region: { id: 'hochrhein', handFallback: true } };

const hooks = (over = {}) => ({
  eraOn: () => false, futureOn: () => false, futureDecks: () => [], pontoonDecks: () => [],
  hideout: () => null, ramp: () => null,
  handRiver: () => ({ hw: 100, pts: [[-1000, 0], [1000, 0]] }), handBridges: () => [],
  scale: 2.54, ...over,
});

test('createHochrheinWorld: the assembled view satisfies the contract', () => {
  const world = createHochrheinWorld(HAND, hooks());
  assert.deepEqual(missingMembers(world.view), []);
  assert.equal(world.view.id, 'hochrhein');
});

test("createHochrheinWorld: the view's ground is the ground module's", () => {
  const world = createHochrheinWorld(HAND, hooks());
  assert.equal(world.view.groundAt(500, 500, 2), world.ground.groundH(500, 500, 2));
  assert.equal(world.view.heightAt(500, 500), world.terrain.terrainH(500, 500));
  assert.equal(world.view.levels, world.ground.levels);
  assert.equal(world.view.grid, world.terrain.grid);
  assert.deepEqual(world.view.box, { x0: -3200, x1: 3200, z0: -1840, z1: 1960 });
});

test('createHochrheinWorld: the hand river is the water the view measures to', () => {
  const world = createHochrheinWorld(HAND, hooks());
  assert.equal(world.view.waterDist(0, 0), -100);   // on the river's centre line, half-width 100
  assert.equal(world.view.waterDist(0, 250), 150);
});

test('createHochrheinWorld: the colliders come out of the roads module through the active level', () => {
  const world = createHochrheinWorld(HAND, hooks());
  gridAdd(world.roads.surfaceColliders, -1, -1, 1, 1, 'wall');
  assert.deepEqual([...world.view.collidersNear(0, 0, 2)], ['wall']);
});

test('createHochrheinWorld: a hook flipped after creation is honoured, so game state may follow', () => {
  let ramp = null;
  const world = createHochrheinWorld(HAND, hooks({ ramp: () => ramp }));
  const flat = world.view.groundAt(0, 500, 1);
  ramp = { x0: -10, x1: 10, z0: 495, z1: 505, h: 4 };
  assert.equal(world.view.groundAt(0, 500, 1), flat + 2);   // half way up a 4 m deck
});

// #2146: the light graphics profile's fitN option reaches the terrain
test('createHochrheinWorld: the fitN option reaches the terrain', () => {
  assert.equal(createHochrheinWorld(HAND, hooks()).terrain.FIT_N, 4);
  assert.equal(createHochrheinWorld(HAND, hooks(), { fitN: 2 }).terrain.FIT_N, 2);
});
