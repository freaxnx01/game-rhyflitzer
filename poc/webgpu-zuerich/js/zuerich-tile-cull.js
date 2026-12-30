// #2845: culls whole tiles. three visits every mesh of the scene in every pass (the picture and both shadow cascades): it
// updates its matrix and tests its sphere against the frustum, about 3000 meshes three times a frame although two thirds of them
// lie in tiles behind the camera. Here a tile's group (or a block of far tiles, zuerich-tile-block.js) is tested once per pass with one box around all
// of it and switched off for that pass when the camera cannot see it; three still culls the meshes of the tiles that are left.
// three.js is not installed in node: the node tests inject fakes through `lib`.
import { threeLib } from './zuerich-tile-fade.js';

const MARGIN = 2;   // m around a group's box: a traffic light lifted onto its deck after the box was made stays inside
const still = () => {};

/** The sphere three itself culls `mesh` by (made here if three has not yet: it is kept on the mesh, so nothing is worked out twice). */
function sphereOf(mesh) {
  const owner = mesh.isInstancedMesh ? mesh : mesh.geometry;
  if (!owner.boundingSphere) owner.computeBoundingSphere();
  return owner.boundingSphere;
}

/** The box around everything a group draws, hidden parts included (the facade modes and the rail's versions switch them on later). */
export function groupBox(group, lib = threeLib) {
  const { Box3, Sphere } = lib.THREE;
  const box = new Box3();
  const world = new Sphere();
  const part = new Box3();
  group.traverse((node) => {
    if (!node.isMesh) return;
    const sphere = sphereOf(node);
    if (!(sphere.radius >= 0)) return;   // nothing in it
    box.union(world.copy(sphere).applyMatrix4(node.matrixWorld).getBoundingBox(part));
  });
  return box.isEmpty() ? box : box.expandByScalar(MARGIN);
}

/**
 * createTileCulling(lib): `add(group, { casts = true })` takes a group that never moves -- its matrices are updated once and then
 * left alone; without `casts` it is left out of the shadow passes. `renew(group)` after its meshes changed, `remove(group)` when
 * it leaves the scene. `before(camera)` switches the groups out of the camera's sight off and `after()` on again: the scene's
 * onBeforeRender and onAfterRender. The shadow passes run inside the picture's own, after its meshes were picked, so `before`
 * first gives back what the pass around it switched off.
 */
export function createTileCulling(lib = threeLib) {
  const { Frustum, Matrix4 } = lib.THREE;
  const entries = new Map();   // group -> { casts, box: Box3 | null }
  const frustum = new Frustum();
  const matrix = new Matrix4();
  let hidden = [];

  function settle(group) {
    delete group.updateMatrixWorld;
    group.updateMatrixWorld(true);
    group.updateMatrixWorld = still;
  }

  function after() {
    for (const group of hidden) group.visible = true;
    hidden = [];
  }

  function before(camera) {
    after();
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(matrix, camera.coordinateSystem, camera.reversedDepth);
    const shadowPass = camera.isOrthographicCamera === true;   // only the sun's cascades are
    for (const [group, entry] of entries) {
      if (!group.visible) continue;   // switched off by the page: not this pass's to give back
      entry.box ??= groupBox(group, lib);
      if ((!shadowPass || entry.casts) && frustum.intersectsBox(entry.box)) continue;
      group.visible = false;
      hidden.push(group);
    }
  }

  return {
    add(group, { casts = true } = {}) {
      settle(group);
      entries.set(group, { casts, box: null });
    },
    renew(group) {
      const entry = entries.get(group);
      if (!entry) return;
      settle(group);
      entry.box = null;
    },
    remove(group) {
      entries.delete(group);
      delete group.updateMatrixWorld;
      if (!hidden.includes(group)) return;
      group.visible = true;
      hidden = hidden.filter((other) => other !== group);
    },
    before,
    after,
    get size() { return entries.size; }
  };
}
