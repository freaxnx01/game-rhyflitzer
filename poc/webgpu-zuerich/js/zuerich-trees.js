// PoC Sisseln (#987): the forests of the slice. The world file holds forest polygons, not single trees, so trees
// are scattered inside the rings with a seeded generator and drawn as two instanced meshes.
import * as THREE from 'three/webgpu';
import { heightAt, scatterInRing } from './zuerich-geom.js';
import { createFoliageMaterial, createStructureMaterial } from './zuerich-materials.js';
import { parkTreeShape } from './zuerich-parks.js';
import { crownFor } from '../../../treegeo.js';
import { color, smoothstep, uv } from 'three/tsl';

// Trees per square metre of a forest ring's bounding box, and the budget for the whole slice.
const TREE_DENSITY = 0.006;
const TREE_BUDGET = 4000;
const SCATTER_SEED = 0x5155;

function treePositions(forests) {
  const trees = [];
  forests.forEach((forest, index) => {
    for (const point of scatterInRing(forest.ring, TREE_DENSITY, SCATTER_SEED + index)) trees.push(point);
  });
  // Thin the whole slice down to the budget evenly, so no single forest is dropped outright
  if (trees.length <= TREE_BUDGET) return trees;
  const stride = trees.length / TREE_BUDGET;
  return Array.from({ length: TREE_BUDGET }, (_, i) => trees[Math.floor(i * stride)]);
}

export function buildTrees(scene, slice, terrain) {
  const trees = treePositions(slice.forests);
  if (trees.length === 0) return { count: 0, group: null };

  const trunkGeometry = new THREE.CylinderGeometry(0.16, 0.26, 1, 5);
  trunkGeometry.translate(0, 0.5, 0);
  const trunks = new THREE.InstancedMesh(trunkGeometry, createStructureMaterial(0x4a3a2a, 0.95), trees.length);
  trunks.castShadow = true;

  // Two stacked cones read as a crown from a car window and cost four triangles more than one
  const crownGeometry = new THREE.ConeGeometry(1, 1, 7);
  crownGeometry.translate(0, 0.5, 0);
  const crowns = new THREE.InstancedMesh(crownGeometry, createFoliageMaterial(), trees.length * 2);
  crowns.castShadow = true;

  const matrix = new THREE.Matrix4();
  const quiet = new THREE.Quaternion();
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();

  trees.forEach((tree, index) => {
    // A deterministic spread of sizes from the tree's own coordinates, so no extra random state is needed
    const spread = Math.abs(Math.sin(tree.x * 12.9898 + tree.z * 78.233) * 43758.5453) % 1;
    const height = 9 + spread * 11;
    const radius = height * (0.21 + spread * 0.08);
    const ground = heightAt(terrain, tree.x, tree.z);
    const trunk = height * 0.35;

    position.set(tree.x, ground, tree.z);
    scale.set(1, trunk, 1);
    trunks.setMatrixAt(index, matrix.compose(position, quiet, scale));

    position.set(tree.x, ground + trunk, tree.z);
    scale.set(radius, height * 0.5, radius);
    crowns.setMatrixAt(index * 2, matrix.compose(position, quiet, scale));

    position.set(tree.x, ground + trunk + height * 0.3, tree.z);
    scale.set(radius * 0.72, height * 0.42, radius * 0.72);
    crowns.setMatrixAt(index * 2 + 1, matrix.compose(position, quiet, scale));
  });
  trunks.instanceMatrix.needsUpdate = true;
  crowns.instanceMatrix.needsUpdate = true;

  const group = new THREE.Group();
  group.name = 'trees';
  group.add(trunks, crowns);
  scene.add(group);
  return { count: trees.length, group };
}

/**
 * #1555: the trees of the OSM parks and squares (tests/fixtures/poc-zuerich/parks.json: mapped natural=tree where the park has any, else a
 * sparse scatter off its paths), drawn as broadleaf trees with the game's own deciduous crown (treegeo.js, the 80-triangle
 * lumpy ball, flat-shaded) on a trunk, so the Lindenhof's limes do not read as the forest's conifers. As the game's forest
 * trees, they cast no real-time shadow (the Lindenhof's 55 trees in the shadow pass cost about a third of the frame rate);
 * a soft blob on the ground, turned to the slope, stands in for it. Three instanced meshes, three draw calls for all of them.
 */
function crownGeometry() {
  const crown = crownFor('deciduous', 'fine');
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(crown.position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(crown.normal, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(crown.color, 3));
  return geometry;
}

function createBlobMaterial() {
  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  material.colorNode = color(0x0b0e08);
  material.opacityNode = smoothstep(1.0, 0.45, uv().sub(0.5).length().mul(2)).mul(BLOB_OPACITY);
  material.polygonOffset = true;
  material.polygonOffsetFactor = -2;
  material.polygonOffsetUnits = -2;
  return material;
}

const BLOB_OPACITY = 0.6;
const BLOB_LIFT = 0.06;
const UP = new THREE.Vector3(0, 1, 0);

function groundNormal(terrain, x, z, out) {
  const step = 1.5;
  const dx = heightAt(terrain, x + step, z) - heightAt(terrain, x - step, z);
  const dz = heightAt(terrain, x, z + step) - heightAt(terrain, x, z - step);
  return out.set(-dx, 2 * step, -dz).normalize();
}

export function buildParkTrees(scene, trees, terrain) {
  if (trees.length === 0) return { count: 0, group: null, setRealShadows: () => {} };

  const trunkGeometry = new THREE.CylinderGeometry(0.18, 0.3, 1, 6);
  trunkGeometry.translate(0, 0.5, 0);
  const trunks = new THREE.InstancedMesh(trunkGeometry, createStructureMaterial(0x4a3a2a, 0.95), trees.length);

  const foliage = createFoliageMaterial();
  foliage.vertexColors = true;
  foliage.flatShading = true;
  const crowns = new THREE.InstancedMesh(crownGeometry(), foliage, trees.length);

  const blobGeometry = new THREE.PlaneGeometry(2, 2);
  blobGeometry.rotateX(-Math.PI / 2);
  const blobs = new THREE.InstancedMesh(blobGeometry, createBlobMaterial(), trees.length);
  blobs.renderOrder = 1;

  const matrix = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  const tilt = new THREE.Quaternion();
  const normal = new THREE.Vector3();
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();

  trees.forEach((tree, index) => {
    const shape = parkTreeShape(tree.x, tree.z);
    const ground = heightAt(terrain, tree.x, tree.z);
    turn.setFromAxisAngle(UP, (shape.height * 7.31) % (Math.PI * 2));   // the crown's lumps turned per tree

    position.set(tree.x, ground, tree.z);
    scale.set(1, shape.crownBase + shape.crownHeight * 0.3, 1);
    trunks.setMatrixAt(index, matrix.compose(position, turn, scale));

    position.set(tree.x, ground + shape.crownBase, tree.z);
    scale.set(shape.crownRadius, shape.crownHeight, shape.crownRadius);
    crowns.setMatrixAt(index, matrix.compose(position, turn, scale));

    tilt.setFromUnitVectors(UP, groundNormal(terrain, tree.x, tree.z, normal));
    position.set(tree.x, ground + BLOB_LIFT, tree.z);
    scale.set(shape.blobRadius, 1, shape.blobRadius);
    blobs.setMatrixAt(index, matrix.compose(position, tilt, scale));
  });
  for (const mesh of [trunks, crowns, blobs]) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }

  const group = new THREE.Group();
  group.name = 'park-trees';
  group.add(blobs, trunks, crowns);
  scene.add(group);
  /** Debug and measurement only: the real-time shadow instead of the blob (on), or the blob (off, the default). */
  const setRealShadows = (on) => {
    trunks.castShadow = on;
    crowns.castShadow = on;
    blobs.visible = !on;
  };
  return { count: trees.length, group, setRealShadows };
}
