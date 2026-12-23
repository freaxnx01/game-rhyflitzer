// staticfreeze.js (#2200, fps on the Tab A8): three.js walks every object of the scene on every frame to update its matrix
// -- at the Sisslerfeld ~7 700 of them, about 40 % of renderer.render's CPU time, though the forest and the ground tiles
// never move. Light composes a static object's matrices once, and a frozen root with children no longer walks its subtree
// each frame. Only for objects nothing moves afterwards: a frozen object no longer follows its position.
// Pure: no three.js (node --test imports it); objects are anything with matrixAutoUpdate, matrixWorldNeedsUpdate,
// children, updateMatrixWorld and traverse.

const WALK = Symbol('walk');   // a frozen root's own updateMatrixWorld, which walks its subtree

// roots: objects already in their final place; returns how many objects it froze. Freezing a root again (after a child was
// added to it) freezes the new children and skips the walk again.
export function freezeStatic(roots) {
  let frozen = 0;
  for (const root of roots) {
    root.updateMatrixWorld(true);
    root.traverse((o) => { if (o.matrixAutoUpdate) { o.matrixAutoUpdate = false; frozen++; } });
    if (root.children.length) skipFrozenWalk(root);
  }
  return frozen;
}

// the subtree is walked only when that can change something: three.js forces it (a parent moved), the root was marked for
// an update, or a child was added since the freeze (it may still need its first matrix)
function skipFrozenWalk(root) {
  const walk = root[WALK] ? root[WALK].walk : root.updateMatrixWorld, count = root.children.length;
  root[WALK] = { walk, count };
  root.updateMatrixWorld = function (force) { if (force || this.matrixWorldNeedsUpdate || this.children.length !== count) walk.call(this, force); };
}

// containers that never move but hold things that do (the scene, a time layer's group): only their own matrix is composed
// once. An auto-updating object recomposes its matrix every frame, which forces a matrix update on its whole subtree --
// a moving scene root would undo every freeze below it. What a container holds keeps updating itself.
export function freezeContainers(nodes) {
  for (const o of nodes) { o.updateMatrix(); o.matrixAutoUpdate = false; }
}

// how many objects one frame's updateMatrixWorld visits from root, against how many there are: an auto-updating object
// forces its subtree, a frozen root with unchanged children stops the walk unless forced
export function matrixWalk(root) {
  let objects = 0, walked = 0;
  root.traverse(() => { objects++; });
  const visit = (o, force) => {
    walked++;
    const forced = force || o.matrixAutoUpdate || o.matrixWorldNeedsUpdate;
    if (o[WALK] && !forced && o.children.length === o[WALK].count) return;
    for (const c of o.children) visit(c, forced);
  };
  visit(root, false);
  return { objects, walked };
}
