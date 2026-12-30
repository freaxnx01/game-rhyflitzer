// #1551 Task 14: beyond the buildings layer every building is a grey box at its true height, one InstancedMesh per tile.
// far.json: { "i_j": [[cx, cz, w, d, angle, y0, y1], ...] }.
import { threeLib } from './zuerich-tile-fade.js';
import { parseTileId, tileCell } from './zuerich-tile-grid.js';

/** A unit box on x, z in [-0.5, 0.5], y in [0, 1]: top and four sides, no bottom (20 vertices, 10 triangles). */
export function farBoxArrays() {
  const corners = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];
  const position = [];
  const normal = [];
  const index = [];
  const quad = (points, n) => {
    const base = position.length / 3;
    for (const p of points) {
      position.push(...p);
      normal.push(...n);
    }
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  quad(corners.map(([x, z]) => [x, 1, z]).reverse(), [0, 1, 0]);
  for (let k = 0; k < 4; k += 1) {
    const [ax, az] = corners[k];
    const [bx, bz] = corners[(k + 1) % 4];
    quad([[ax, 0, az], [ax, 1, az], [bx, 1, bz], [bx, 0, bz]], [bz - az, 0, ax - bx]);
  }
  return { position: new Float32Array(position), normal: new Float32Array(normal), index: new Uint16Array(index) };
}

/** Column-major matrix of one box: footprint w x d turned by angle (ridge axis convention), bottom y0, top y1. */
export function farMatrix([cx, cz, w, d, angle, y0, y1], out = new Float32Array(16), offset = 0) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  out.set([w * cos, 0, w * sin, 0, 0, y1 - y0, 0, 0, -d * sin, 0, d * cos, 0, cx, y0, cz, 1], offset);
  return out;
}

const ZERO = new Float32Array(16);
const slotKey = (id, k) => `${id} ${k}`;

/**
 * #1551: the far boxes of the buildings landmark models stand in for, as slot keys ("<tile> <k>": box k of far.json[tile]).
 * `slots` is assets/landmarks/far-slots.json ({ landmark: [[tile, k], ...] }); a landmark in `missing` (its model did not load)
 * keeps its boxes.
 */
export function hiddenFarSlots(slots = {}, missing = new Set()) {
  return new Set(Object.entries(slots).filter(([id]) => !missing.has(id)).flatMap(([, list]) => list.map(([tile, k]) => slotKey(tile, k))));
}

/** Draws box k of tile `id` again (shown) or collapses it to nothing (a zero matrix draws no triangle). */
export function setFarBoxShown(meshes, far, id, k, shown) {
  const mesh = meshes.get(id);
  if (!mesh) return;
  if (shown) farMatrix(far[id][k], mesh.instanceMatrix.array, k * 16);
  else mesh.instanceMatrix.array.set(ZERO, k * 16);
  mesh.instanceMatrix.needsUpdate = true;
}

/**
 * #2593: centre and radius of the sphere around every box of a tile, hidden ones included (a box that a landmark gives
 * back lies in the bounds already). A turned footprint reaches (|w cos| + |d sin|) / 2 in x and (|w sin| + |d cos|) / 2
 * in z, so a box that reaches over its tile's edge stays inside too.
 */
export function farTileSphere(boxes) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [cx, cz, w, d, angle, y0, y1] of boxes) {
    const cos = Math.abs(Math.cos(angle));
    const sin = Math.abs(Math.sin(angle));
    const rx = (w * cos + d * sin) / 2;
    const rz = (w * sin + d * cos) / 2;
    minX = Math.min(minX, cx - rx); maxX = Math.max(maxX, cx + rx);
    minZ = Math.min(minZ, cz - rz); maxZ = Math.max(maxZ, cz + rz);
    minY = Math.min(minY, y0); maxY = Math.max(maxY, y1);
  }
  return { center: [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2], radius: Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) / 2 };
}

/** One InstancedMesh per tile of `far`; the boxes whose slot is in `hidden` (hiddenFarSlots) are collapsed. */
export function buildFarCity(far, grid, material, lib = threeLib, hidden = new Set()) {
  const { THREE } = lib;
  const arrays = farBoxArrays();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(arrays.position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(arrays.normal, 3));
  geometry.setIndex(new THREE.BufferAttribute(arrays.index, 1));
  const meshes = new Map();
  for (const [id, boxes] of Object.entries(far)) {
    if (boxes.length === 0) continue;
    const { i, j } = parseTileId(id);
    const sphere = farTileSphere(boxes);
    const mesh = new THREE.InstancedMesh(geometry.clone(), material, boxes.length);
    boxes.forEach((box, k) => {
      // three starts every instance at the identity (a unit box at the origin): a hidden slot is zeroed explicitly
      if (hidden.has(slotKey(id, k))) mesh.instanceMatrix.array.set(ZERO, k * 16);
      else farMatrix(box, mesh.instanceMatrix.array, k * 16);
    });
    mesh.geometry.setAttribute('tileCell', new THREE.InstancedBufferAttribute(new Float32Array(boxes.length).fill(tileCell(i, j, grid)), 1));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = false;
    // #2593: three never computes its own sphere (a hidden slot is a zero matrix, which has no valid position); it culls by the one set here
    mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(...sphere.center), sphere.radius);
    // #2593: culling stays off until setFarCulling turns it on after the first frame, so every tile is compiled and uploaded behind the loading overlay
    mesh.frustumCulled = false;
    mesh.name = `far_${id}`;
    meshes.set(id, mesh);
  }
  return meshes;
}

/** #2593: turns three's frustum culling of the far `meshes` (their blocks, #2845) on or off; main.js switches it on once the first frame is rendered. */
export function setFarCulling(meshes, culled) {
  for (const mesh of meshes.values()) mesh.frustumCulled = culled;
}

/** One grey material; the scene's aerial fog (scene.fogNode) applies to every node material by itself. */
export function farMaterial(fade, lib = threeLib) {
  const material = new lib.THREE.MeshStandardNodeMaterial({ color: 0x9a9a9a, roughness: 0.95, metalness: 0 });
  material.maskNode = fade.farMaskNode();
  material.maskShadowNode = lib.tsl.bool(true); // boxes cast no shadow anyway; never dither the shadow pass
  return material;
}
