// staticfreeze.js (#2200, fps on the Tab A8): light computes a static object's matrices once and then leaves it out of
// three.js's per-frame matrix work.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { freezeStatic, freezeContainers, matrixWalk } from '../staticfreeze.js';

// a stand-in for a three.js Object3D: what freezeStatic touches, plus a log of the forced matrix updates
function node(children = [], log = []) {
  const o = { matrixAutoUpdate: true, matrixWorldNeedsUpdate: false, children, log };
  o.updateMatrixWorld = function (force) { log.push(force); };
  o.traverse = (fn) => { fn(o); for (const c of o.children) c.traverse(fn); };
  return o;
}

test('freezeStatic_rootWithChildren_turnsOffAutoUpdateOnEveryNode', () => {
  const leafA = node(), leafB = node(), root = node([leafA, node([leafB])]);
  freezeStatic([root]);
  const all = []; root.traverse((o) => all.push(o.matrixAutoUpdate));
  assert.deepEqual(all, [false, false, false, false]);
});

test('freezeStatic_beforeFreezing_forcesOneMatrixUpdatePerRoot', () => {
  const log = [], a = node([], log), b = node([], log);
  freezeStatic([a, b]);
  assert.deepEqual(log, [true, true]);
});

test('freezeStatic_returnsHowManyNodesItFroze', () => {
  const already = node(); already.matrixAutoUpdate = false;
  assert.equal(freezeStatic([node([node(), already])]), 2);
});

test('freezeStatic_emptyList_freezesNothing', () => {
  assert.equal(freezeStatic([]), 0);
});

// a frozen root's walk: three.js calls updateMatrixWorld on every object every frame; a frozen root with children only
// walks its subtree when that can change something
function walkedRoot() {
  const log = [], root = node([node(), node()], log);
  freezeStatic([root]);
  log.length = 0;
  return { root, log };
}

test('freezeStatic_frozenRootUnforced_skipsItsSubtree', () => {
  const { root, log } = walkedRoot();
  root.updateMatrixWorld(false);
  assert.deepEqual(log, []);
});

test('freezeStatic_frozenRootForcedByAMovedParent_walksItsSubtree', () => {
  const { root, log } = walkedRoot();
  root.updateMatrixWorld(true);
  assert.deepEqual(log, [true]);
});

test('freezeStatic_frozenRootMarkedForUpdate_walksItsSubtree', () => {
  const { root, log } = walkedRoot();
  root.matrixWorldNeedsUpdate = true;
  root.updateMatrixWorld(false);
  assert.deepEqual(log, [false]);
});

test('freezeStatic_childAddedAfterFreezing_walksItsSubtree', () => {
  const { root, log } = walkedRoot();
  root.children.push(node());
  root.updateMatrixWorld(false);
  assert.deepEqual(log, [false]);
});

test('freezeStatic_frozenAgainAfterAChildWasAdded_skipsItsSubtreeAgain', () => {
  const { root, log } = walkedRoot();
  root.children.push(node());
  freezeStatic([root]);
  log.length = 0;
  root.updateMatrixWorld(false);
  assert.deepEqual(log, []);
});

test('freezeStatic_frozenAgain_forcedUpdateStillReachesTheOriginalWalkOnce', () => {
  const { root, log } = walkedRoot();
  freezeStatic([root]);
  log.length = 0;
  root.updateMatrixWorld(true);
  assert.deepEqual(log, [true]);
});

// a container that never moves (the scene, a time layer's group) composes its own matrix once; three.js would otherwise
// recompose it every frame and, with it, force a matrix update on everything below it
test('freezeContainers_container_composesItsOwnMatrixOnceAndStopsAutoUpdate', () => {
  const calls = [], child = node(), root = node([child]);
  root.updateMatrix = () => calls.push('updateMatrix');
  freezeContainers([root]);
  assert.deepEqual(calls, ['updateMatrix']);
  assert.equal(root.matrixAutoUpdate, false);
});

test('freezeContainers_container_leavesWhatItHoldsUpdatingItself', () => {
  const child = node(), root = node([child]);
  root.updateMatrix = () => {};
  freezeContainers([root]);
  assert.equal(child.matrixAutoUpdate, true);
});

// how many objects one frame's matrix update visits, against how many there are -- the number light cuts (#2200)
test('matrixWalk_nothingFrozen_visitsEveryObject', () => {
  const root = node([node([node()]), node()]);
  assert.deepEqual(matrixWalk(root), { objects: 4, walked: 4 });
});

test('matrixWalk_frozenSubtreeUnderAFrozenContainer_isSkipped', () => {
  const tile = node([node(), node(), node()]), root = node([tile, node()]);
  root.updateMatrix = () => {};
  freezeStatic([tile]); freezeContainers([root]);
  assert.deepEqual(matrixWalk(root), { objects: 6, walked: 3 });
});

test('matrixWalk_frozenSubtreeUnderAMovingParent_isWalked', () => {
  const tile = node([node(), node()]), root = node([tile]);
  freezeStatic([tile]);
  assert.deepEqual(matrixWalk(root), { objects: 4, walked: 4 });
});
