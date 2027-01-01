// PoC Sisseln (#987): the forests of the slice. The world file holds forest polygons, not single trees, so trees
// are scattered inside the rings with a seeded generator and drawn as two instanced meshes.
// #1551 Task 18: the same trees per tile (buildTreesForTile / treeTileSteps). three.js is not installed in node: the module loads
// without it there, the node tests inject fakes through the trailing `lib`.
import { threeLib, nullInNode, addTileCell } from './zuerich-tile-fade.js';
import { heightAt, scatterInRing, scatterInRingSteps, pointInRing, gridCellItems } from './zuerich-geom.js';
import { makeGrid, gridAdd } from '../../../world.js';
import { spend, startStep, STEP_WORK } from './zuerich-step-work.js';
import { parkTreeShape } from './zuerich-parks.js';
import { crownFor } from '../../../treegeo.js';
import { streetTreeRows, streetTreeShape, dedupeParkTrees } from './zuerich-street-trees.js';
import { underRoofs } from './zuerich-open-roofs.js';
import { openRoofsOfTile } from './zuerich-open-roof-data.js';
import { crownShape, streetTreeLook, parkTreeLook, forestTreeLook, CROWN_SET, NEAR_CROWNS, NEAR_CROWNS_LIGHT } from './zuerich-foliage.js';

const city = await import('./zuerich-materials.js').catch(nullInNode);
const leaves = await import('./zuerich-foliage-material.js').catch(nullInNode);
const { THREE } = threeLib ?? {};
const { createFoliageMaterial, createStructureMaterial } = city ?? {};
const { createLeafMaterial, prepareLeafTexture } = leaves ?? {};

// Trees per square metre of a forest ring's bounding box, and the budget for the whole slice.
const TREE_DENSITY = 0.006;
const TREE_BUDGET = 4000;
const SCATTER_SEED = 0x5155;

/** m: the drawn trunks' foot radius -- the forest's five-sided trunk and the park and street trees' six-sided one (#2780: the car obstacle is this wide). */
export const TRUNK_RADIUS = Object.freeze({ forest: 0.26, park: 0.3 });

/**
 * A forest tree's size from its own coordinates (a deterministic spread, no random state): `height` 9..20 m, `radius` of the lower
 * crown cone (its widest part), `trunk` the bare stem under the crown.
 */
export function forestTreeShape(x, z) {
  const spread = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;
  const height = 9 + spread * 11;
  return { height, radius: height * (0.21 + spread * 0.08), trunk: height * 0.35 };
}

/** m (#1786): a forest tree's crown keeps this far from a house wall. */
export const TREE_WALL_GAP = 0.5;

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

  const trunkGeometry = new THREE.CylinderGeometry(0.16, TRUNK_RADIUS.forest, 1, 5);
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
    const { height, radius, trunk } = forestTreeShape(tree.x, tree.z);
    const ground = heightAt(terrain, tree.x, tree.z);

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
function crownGeometry(lib = threeLib, species = 'deciduous', tier = 'fine') {
  const { THREE } = lib;
  const crown = crownFor(species, tier);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(crown.position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(crown.normal, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(crown.color, 3));
  return geometry;
}

function createBlobMaterial(lib = threeLib) {
  const { THREE } = lib;
  const { color, smoothstep, uv } = lib.tsl;
  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  material.colorNode = color(0x0b0e08);
  material.opacityNode = smoothstep(1.0, BLOB_CORE, uv().sub(0.5).length().mul(2)).mul(BLOB_OPACITY);
  material.polygonOffset = true;
  material.polygonOffsetFactor = -2;
  material.polygonOffsetUnits = -2;
  return material;
}

/** A tree's ground blob: how dark its middle is, and the share of its radius that is fully dark (#2846: the grass under it takes the same shade). */
export const BLOB_OPACITY = 0.6;
export const BLOB_CORE = 0.45;

/** #2846: the ground blobs a tile's street `rows` and park `spots` draw, as [x, z, radius] each. */
export function treeBlobs(rows, parkSpots) {
  return [
    ...rows.map(([x, z, height, crown, kind]) => [x, z, streetTreeShape({ height, crown, kind }).blobRadius]),
    ...parkSpots.map(({ x, z }) => [x, z, parkTreeShape(x, z).blobRadius])
  ];
}
const BLOB_LIFT = 0.06;
const UP = THREE ? new THREE.Vector3(0, 1, 0) : null;

function groundNormal(terrain, x, z, out) {
  const step = 1.5;
  const dx = heightAt(terrain, x + step, z) - heightAt(terrain, x - step, z);
  const dz = heightAt(terrain, x, z + step) - heightAt(terrain, x, z - step);
  return out.set(-dx, 2 * step, -dz).normalize();
}

export function buildParkTrees(scene, trees, terrain) {
  if (trees.length === 0) return { count: 0, group: null, setRealShadows: () => {} };

  const trunkGeometry = new THREE.CylinderGeometry(0.18, TRUNK_RADIUS.park, 1, 6);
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

// ---------------------------------------------------------------- #1551 Task 18: the trees of one tile

/** At most this many forest trees per tile, thinned evenly over the tile's forests. */
export const TILE_TREE_BUDGET = 600;
/** Trees (or park or street trees) written per generator step at most: a forest tree is a unit of step-work `tree`, a park or street tree three. */
export const TREE_BATCH = STEP_WORK.tree;
const TREE_WEIGHT = 3;   // a park or street tree asks the ground three times (height, normal) and composes three matrices
// One piece of setup (a geometry, an instanced mesh with its matrix array) fills a step of its own.
// A batch of trees is a step of its own (a batch is at most the step's budget): it is counted, and the step starts empty again.
const batchDone = (units) => {
  spend('tree', units);
  startStep();
};
const setupStep = () => spend('tree', STEP_WORK.tree);

// FNV-1a of the tile id: the seed of a tile's forests, the forest's index added.
function seedOf(tileId) {
  let hash = 0x811c9dc5;
  for (const char of String(tileId)) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
  return hash >>> 0;
}

const insideBox = (point, box) => point.x >= box.x0 && point.x <= box.x1 && point.z >= box.z0 && point.z <= box.z1;

// m: the cells of the house index; a house is entered in every cell its outline, grown by the widest clearance, touches
const HOUSE_CELL = 32;
const HOUSE_REACH = 7;

// #1786: the house outlines a tile's trees keep clear of: its own houses and the other tiles' houses near its box (treeKeepOut).
function houseIndex(data) {
  const grid = makeGrid(HOUSE_CELL);
  const rings = [...(data.buildings ?? []).map((building) => building.ring), ...(data.treeKeepOut ?? [])];
  for (const ring of rings) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [x, z] of ring) {
      x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z);
    }
    gridAdd(grid, x0 - HOUSE_REACH, z0 - HOUSE_REACH, x1 + HOUSE_REACH, z1 + HOUSE_REACH, ring);
  }
  return { grid, edges: rings.reduce((sum, ring) => sum + ring.length, 0) };
}

function nearWall(x, z, ring, clearance) {
  for (let k = 0; k < ring.length; k++) {
    const [ax, az] = ring[k];
    const [bx, bz] = ring[(k + 1) % ring.length];
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    if (Math.hypot(x - ax - t * dx, z - az - t * dz) < clearance) return true;
  }
  return false;
}

// The spots whose crown stays TREE_WALL_GAP clear of every house wall and out of every house; each ring tested counts its edges
// twice (in the ring, distance to the walls).
function* clearOfHousesSteps(points, houses) {
  const clear = [];
  for (const point of points) {
    const clearance = forestTreeShape(point.x, point.z).radius + TREE_WALL_GAP;
    let blocked = false;
    for (const ring of gridCellItems(houses.grid, point.x, point.z)) {
      blocked = pointInRing(point.x, point.z, ring) || nearWall(point.x, point.z, ring, clearance);
      if (spend('edge', 2 * ring.length)) yield;
      if (blocked) break;
    }
    if (!blocked) clear.push(point);
  }
  return clear;
}

/**
 * The forest trees of one tile, a generator that yields after each forest (and inside a big one, zuerich-step-work.js) and returns the spots {x, z}: scattered inside the tile's
 * forests (cut to the tile box) with a seed from the tile id and the forest's index, so the same tile always gets the same trees,
 * none in or against a house (#1786), at most TILE_TREE_BUDGET, thinned evenly.
 */
export function* treeSpotSteps(tile) {
  const seed = seedOf(tile.id);
  const spots = [];
  const forests = tile.data.forests ?? [];
  const houses = forests.length > 0 ? houseIndex(tile.data) : null;
  if (houses && spend('edge', houses.edges)) yield;
  for (let index = 0; index < forests.length; index++) {
    const scattered = (yield* scatterInRingSteps(forests[index].ring, TREE_DENSITY, seed + index)).filter((point) => insideBox(point, tile.box));
    for (const point of yield* clearOfHousesSteps(scattered, houses)) spots.push(point);
    yield;
  }
  if (spots.length <= TILE_TREE_BUDGET) return spots;
  const stride = spots.length / TILE_TREE_BUDGET;
  return Array.from({ length: TILE_TREE_BUDGET }, (_, i) => spots[Math.floor(i * stride)]);
}

function finish(steps) {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

export const treeSpots = (tile) => finish(treeSpotSteps(tile));

// Column-major TRS matrix into `array` at instance `index` (three stores instance matrices as 16 floats); q = (x, y, z, w).
function composeInto(array, index, position, q, scale) {
  // indexed, no destructuring and no temporary array: this runs for every tree instance (three times), and array destructuring
  // runs the iterator protocol, which is slow until the function is optimised
  const x = q[0], y = q[1], z = q[2], w = q[3];
  const sx = scale[0], sy = scale[1], sz = scale[2];
  const o = index * 16;
  array[o] = (1 - 2 * (y * y + z * z)) * sx; array[o + 1] = 2 * (x * y + z * w) * sx; array[o + 2] = 2 * (x * z - y * w) * sx; array[o + 3] = 0;
  array[o + 4] = 2 * (x * y - z * w) * sy; array[o + 5] = (1 - 2 * (x * x + z * z)) * sy; array[o + 6] = 2 * (y * z + x * w) * sy; array[o + 7] = 0;
  array[o + 8] = 2 * (x * z + y * w) * sz; array[o + 9] = 2 * (y * z - x * w) * sz; array[o + 10] = (1 - 2 * (x * x + y * y)) * sz; array[o + 11] = 0;
  array[o + 12] = position[0]; array[o + 13] = position[1]; array[o + 14] = position[2]; array[o + 15] = 1;
}

const IDENTITY = [0, 0, 0, 1];
const turnAbout = (angle) => [0, Math.sin(angle / 2), 0, Math.cos(angle / 2)];

// The rotation taking (0, 1, 0) to the unit vector n.
function tiltTo(n) {
  const s = 1 + n.y;
  if (s < 1e-6) return [1, 0, 0, 0];
  const length = Math.hypot(n.z, -n.x, s);
  return [n.z / length, 0, -n.x / length, s / length];
}

function groundNormalAt(heightOf, x, z) {
  const step = 1.5;
  const dx = heightOf(x + step, z) - heightOf(x - step, z);
  const dz = heightOf(x, z + step) - heightOf(x, z - step);
  const length = Math.hypot(dx, 2 * step, dz);
  return { x: -dx / length, y: 2 * step / length, z: -dz / length };
}

function instanced(name, geometry, material, count, cell, lib) {
  addTileCell(geometry, cell, lib);
  const mesh = new lib.THREE.InstancedMesh(geometry, material, count);
  mesh.instanceMatrix = new lib.THREE.InstancedBufferAttribute(new Float32Array(count * 16), 16);
  mesh.name = name;
  return mesh;
}

// #2847: how far from the camera the trees wear the fine crown (a second mesh); beyond it the coarse one.
const foliage = { reach: NEAR_CROWNS };

/**
 * #2847: the light profile (a tablet, a weak machine) draws the fine crowns over a shorter range (NEAR_CROWNS_LIGHT) and
 * the leaf pictures smaller. Call it before the first tile is built.
 */
export function setLightFoliage(light) {
  foliage.reach = light ? NEAR_CROWNS_LIGHT : NEAR_CROWNS;
  prepareLeafTexture?.(light);   // drawn here, at the page's start: a quarter of a second no tile's build step should hold
}

/**
 * #2847: a crown of leaf cards (zuerich-foliage.js, tier 'fine' | 'coarse') for `count` trees: the shared arrays wrapped in a
 * geometry of the tile's own, with `treeLook` (four floats a tree: atlas cell, crown set, tint, seed) and `treeSpot` (three:
 * the crown's middle, which the shader measures the tree's distance from) over `trees.looks` and `trees.spots`.
 */
function leafCrownGeometry(tier, trees, lib) {
  const { THREE } = lib;
  const crown = crownShape(tier);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(crown.position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(crown.normal, 3));
  geometry.setAttribute('leaf', new THREE.BufferAttribute(crown.leaf, 4));
  geometry.setIndex(new THREE.BufferAttribute(crown.index, 1));
  geometry.setAttribute('treeLook', new THREE.InstancedBufferAttribute(trees.looks, 4));
  geometry.setAttribute('treeSpot', new THREE.InstancedBufferAttribute(trees.spots, 3));
  return geometry;
}

// The per-tree floats of `count` crowns: `looks` (four a tree) and `spots` (three a tree), filled as the trees are placed.
const crownData = (count) => ({ looks: new Float32Array(count * 4), spots: new Float32Array(count * 3) });

// The leaf materials: the coarse crowns (beyond the near crowns' range) and the fine ones (within it).
const farLeaves = () => createLeafMaterial('far', foliage.reach);
const nearLeaves = () => createLeafMaterial('near', foliage.reach);

// The fine crowns of the trees whose matrices `far` holds: the same matrices and looks, a second instanced mesh.
function nearCrownMesh(name, far, materials, cell, lib) {
  const trees = { looks: far.geometry.getAttribute('treeLook').array, spots: far.geometry.getAttribute('treeSpot').array };
  const near = instanced(name, leafCrownGeometry('fine', trees, lib), materials.get('parkTree/leaves', 'detail', nearLeaves), far.count, cell, lib);
  near.instanceMatrix = new lib.THREE.InstancedBufferAttribute(far.instanceMatrix.array, 16);
  near.visible = false;   // until showNearCrowns finds the camera near
  return near;
}

// The box [x0, z0, x1, z1] around the spots a matrix array holds (16 floats a tree).
function spotBox(array, count) {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (let k = 0; k < count; k++) {
    const x = array[k * 16 + 12], z = array[k * 16 + 14];
    box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], z); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], z);
  }
  return box;
}

/** m: a near-crown mesh is switched on this far before its first tree comes into the near range (the widest crown, and a frame's travel). */
export const NEAR_CROWN_MARGIN = 25;

/**
 * #2847: shows the fine crowns of a tile (`near`: the list treeTileSteps reports as userData.nearCrowns, `{ mesh, box }`)
 * while the eye is within the near range of their trees, and hides them else: a hidden mesh is no draw call. The
 * shader dithers the fine crowns out and the coarse ones in over the profile's range, so nothing pops when a mesh is switched.
 */
export function showNearCrowns(near, eye, range = foliage.reach.to + NEAR_CROWN_MARGIN) {
  for (const { mesh, box } of near) {
    const dx = Math.max(box[0] - eye.x, 0, eye.x - box[2]);
    const dz = Math.max(box[1] - eye.z, 0, eye.z - box[3]);
    mesh.visible = dx * dx + dz * dz < range * range;
  }
}

/** Where a forest tree's crown starts, as a share of its bare stem (forestTreeShape's `trunk`). */
export const FOREST_CROWN_FOOT = Object.freeze({ conifer: 0.45, broadleaf: 0.8 });

function* forestTreeSteps(spots, heightOf, materials, cell, lib) {
  if (spots.length === 0) return null;
  const { THREE } = lib;
  const trunkGeometry = new THREE.CylinderGeometry(0.16, TRUNK_RADIUS.forest, 1, 5);
  trunkGeometry.translate(0, 0.5, 0);
  const trees = crownData(spots.length);
  if (setupStep()) yield;
  const trunks = instanced('trees-trunks', trunkGeometry, materials.get('tree/trunk', 'detail', () => createStructureMaterial(0x4a3a2a, 0.95)), spots.length, cell, lib);
  if (setupStep()) yield;
  const crowns = instanced('trees-crowns', leafCrownGeometry('coarse', trees, lib), materials.get('tree/foliage', 'detail', farLeaves), spots.length, cell, lib);
  if (setupStep()) yield;
  const near = nearCrownMesh('trees-leaves', crowns, materials, cell, lib);
  if (setupStep()) yield;
  trunks.castShadow = true;
  crowns.castShadow = true;   // the coarse crowns cast for the fine ones too: one shadow a tree
  for (let from = 0; from < spots.length; from += TREE_BATCH) {
    for (let index = from; index < Math.min(from + TREE_BATCH, spots.length); index++) {
      const { x, z } = spots[index];
      const { height, radius, trunk } = forestTreeShape(x, z);
      const ground = heightOf(x, z);
      composeInto(trunks.instanceMatrix.array, index, [x, ground, z], IDENTITY, [1, trunk, 1]);
      const look = forestTreeLook(x, z);
      // a conifer's boughs start low on the stem, a broadleaf's crown sits on top of it; both reach the tree's height
      const foot = trunk * (look[1] === CROWN_SET.conifer ? FOREST_CROWN_FOOT.conifer : FOREST_CROWN_FOOT.broadleaf);
      trees.looks.set(look, index * 4);
      trees.spots.set([x, ground + (foot + height) / 2, z], index * 3);
      composeInto(crowns.instanceMatrix.array, index, [x, ground + foot, z], turnAbout(look[3] * Math.PI * 2), [radius, height - foot, radius]);
    }
    batchDone(Math.min(TREE_BATCH, spots.length - from));
    yield;
  }
  const group = new THREE.Group();
  group.name = 'trees';
  group.add(trunks, crowns);
  group.add(near);
  return group;
}

function* parkTreeSteps(spots, heightOf, materials, cell, lib) {
  if (spots.length === 0) return null;
  const { THREE } = lib;
  const trunkGeometry = new THREE.CylinderGeometry(0.18, TRUNK_RADIUS.park, 1, 6);
  trunkGeometry.translate(0, 0.5, 0);
  const blobGeometry = new THREE.PlaneGeometry(2, 2);
  blobGeometry.rotateX(-Math.PI / 2);
  const trees = crownData(spots.length);
  if (setupStep()) yield;
  const blobs = instanced('park-tree-blobs', blobGeometry, materials.get('parkTree/blob', 'detail', () => createBlobMaterial(lib)), spots.length, cell, lib);
  if (setupStep()) yield;
  const trunks = instanced('park-tree-trunks', trunkGeometry, materials.get('parkTree/trunk', 'detail', () => createStructureMaterial(0x4a3a2a, 0.95)), spots.length, cell, lib);
  if (setupStep()) yield;
  const crowns = instanced('park-tree-crowns', leafCrownGeometry('coarse', trees, lib), materials.get('parkTree/crown', 'detail', farLeaves), spots.length, cell, lib);
  if (setupStep()) yield;
  const near = nearCrownMesh('park-tree-leaves', crowns, materials, cell, lib);
  if (setupStep()) yield;
  blobs.renderOrder = 1;
  const perStep = Math.floor(TREE_BATCH / TREE_WEIGHT);
  for (let from = 0; from < spots.length; from += perStep) {
    for (let index = from; index < Math.min(from + perStep, spots.length); index++) {
      const { x, z } = spots[index];
      const shape = parkTreeShape(x, z);
      const ground = heightOf(x, z);
      const turn = turnAbout((shape.height * 7.31) % (Math.PI * 2));
      trees.looks.set(parkTreeLook(x, z), index * 4);
      trees.spots.set([x, ground + shape.crownBase + shape.crownHeight / 2, z], index * 3);
      composeInto(trunks.instanceMatrix.array, index, [x, ground, z], turn, [1, shape.crownBase + shape.crownHeight * 0.3, 1]);
      composeInto(crowns.instanceMatrix.array, index, [x, ground + shape.crownBase, z], turn, [shape.crownRadius, shape.crownHeight, shape.crownRadius]);
      composeInto(blobs.instanceMatrix.array, index, [x, ground + BLOB_LIFT, z], tiltTo(groundNormalAt(heightOf, x, z)), [shape.blobRadius, 1, shape.blobRadius]);
    }
    batchDone(TREE_WEIGHT * Math.min(perStep, spots.length - from));
    yield;
  }
  const group = new THREE.Group();
  group.name = 'park-trees';
  group.add(blobs, trunks, crowns);
  group.add(near);
  return group;
}

/**
 * #1900: the register's street trees of one tile, drawn like the park trees -- the park-tree trunk and blob and a crown of
 * leaf cards (#2847, zuerich-foliage.js), materials `parkTree/blob|trunk|crown|leaves` (layer detail) shared with them.
 * Broadleaves and conifers are one mesh: the crown geometry holds both sets and a tree's look picks one. Trunk and crown
 * are turned by the height's hash; no real-time shadow by default, the blob stands in for it. Three instanced meshes for
 * the whole tile (blobs, trunks, the coarse crowns) and a fourth with the fine crowns of the same trees, which
 * showNearCrowns switches on only near the camera. `rows` are the sidecar rows the tile draws (streetTreeRows' budget pick).
 */
export function* streetTreeSteps(rows, heightOf, materials, cell, lib) {
  if (rows.length === 0) return null;
  const { THREE } = lib;
  const trunkGeometry = new THREE.CylinderGeometry(0.18, TRUNK_RADIUS.park, 1, 6);
  trunkGeometry.translate(0, 0.5, 0);
  const blobGeometry = new THREE.PlaneGeometry(2, 2);
  blobGeometry.rotateX(-Math.PI / 2);
  const trees = crownData(rows.length);
  if (setupStep()) yield;
  const blobs = instanced('street-tree-blobs', blobGeometry, materials.get('parkTree/blob', 'detail', () => createBlobMaterial(lib)), rows.length, cell, lib);
  if (setupStep()) yield;
  const trunks = instanced('street-tree-trunks', trunkGeometry, materials.get('parkTree/trunk', 'detail', () => createStructureMaterial(0x4a3a2a, 0.95)), rows.length, cell, lib);
  if (setupStep()) yield;
  const crowns = instanced('street-tree-crowns', leafCrownGeometry('coarse', trees, lib), materials.get('parkTree/crown', 'detail', farLeaves), rows.length, cell, lib);
  if (setupStep()) yield;
  const near = nearCrownMesh('street-tree-leaves', crowns, materials, cell, lib);
  if (setupStep()) yield;
  blobs.renderOrder = 1;
  const perStep = Math.floor(TREE_BATCH / TREE_WEIGHT);
  for (let from = 0; from < rows.length; from += perStep) {
    for (let index = from; index < Math.min(from + perStep, rows.length); index++) {
      const [x, z, height, crown, kind] = rows[index];
      const shape = streetTreeShape({ height, crown, kind });
      const ground = heightOf(x, z);
      const turn = turnAbout((height * 7.31) % (Math.PI * 2));
      trees.looks.set(streetTreeLook({ height, crown, kind }, x, z), index * 4);
      trees.spots.set([x, ground + shape.crownBase + shape.crownHeight / 2, z], index * 3);
      composeInto(trunks.instanceMatrix.array, index, [x, ground, z], turn, [1, shape.trunkScale, 1]);
      composeInto(crowns.instanceMatrix.array, index, [x, ground + shape.crownBase, z], turn, [shape.crownRadius, shape.crownHeight, shape.crownRadius]);
      composeInto(blobs.instanceMatrix.array, index, [x, ground + BLOB_LIFT, z], tiltTo(groundNormalAt(heightOf, x, z)), [shape.blobRadius, 1, shape.blobRadius]);
    }
    batchDone(TREE_WEIGHT * Math.min(perStep, rows.length - from));
    yield;
  }
  const group = new THREE.Group();
  group.name = 'street-trees';
  group.add(blobs, trunks, crowns);
  group.add(near);
  return group;
}

/**
 * #2780: the solid trunks of what a tile draws -- its forest `spots` ({ x, z }), street `rows` (the sidecar rows) and park `spots` --
 * each from the ground `heightOf` gives up to the top of the drawn trunk (the crown over it hangs above the car). Pure; the same lists
 * the meshes are made from, so a tree dropped by the budget or the dedupe has no trunk here either.
 */
export function treeProps(forestSpots, streetRows, parkSpots, heightOf) {
  const props = [];
  for (const { x, z } of forestSpots) {
    const ground = heightOf(x, z);
    props.push({ kind: 'forestTree', x, z, r: TRUNK_RADIUS.forest, y0: ground, y1: ground + forestTreeShape(x, z).trunk });
  }
  for (const [x, z, height, crown, kind] of streetRows) {
    const ground = heightOf(x, z);
    props.push({ kind: 'streetTree', x, z, r: TRUNK_RADIUS.park, y0: ground, y1: ground + streetTreeShape({ height, crown, kind }).trunkScale });
  }
  for (const { x, z } of parkSpots) {
    const ground = heightOf(x, z);
    const shape = parkTreeShape(x, z);
    props.push({ kind: 'parkTree', x, z, r: TRUNK_RADIUS.park, y0: ground, y1: ground + shape.crownBase + shape.crownHeight * 0.3 });
  }
  return props;
}

/**
 * The forest, street and park trees of one tile (THREE.Groups), a generator that yields after each
 * forest and after every TREE_BATCH trees. `view.heightAt` is the ground; materials `tree/foliage`,
 * `tree/trunk`, `parkTree/blob|crown|trunk` (layer detail) come from `materials`; every geometry carries
 * the tile's cell. The street trees come from the tile's sidecar rows (streetTreeRows, #1900), drawn
 * before the park trees, and the park trees dedupeParkTrees keeps are the ones drawn. group.userData
 * reports forestCount, parkCount and streetCount, `nearCrowns` (#2847: the fine crown meshes with their trees' boxes, for
 * showNearCrowns) and setRealShadows(on) switches the street and the park trees between their ground blobs (default) and
 * real-time shadows.
 */
export function* treeTileSteps(tile, view, materials, lib = threeLib) {
  startStep();
  const group = new lib.THREE.Group();
  group.name = 'tile-trees';
  // #2847: a tree whose trunk would stand through one of the tile's free-standing roofs (#2853) is left out, trunk and all
  const underRoof = underRoofs(openRoofsOfTile(tile.id));
  const rows = streetTreeRows(tile).filter((row) => !underRoof(row[0], row[1]));
  const forestSpots = yield* treeSpotSteps(tile);
  const parkSpots = dedupeParkTrees(tile.data.parkTrees ?? [], rows).filter((tree) => !underRoof(tree.x, tree.z));
  const forest = yield* forestTreeSteps(forestSpots, view.heightAt, materials, tile.cell, lib);
  const street = yield* streetTreeSteps(rows, view.heightAt, materials, tile.cell, lib);
  const park = yield* parkTreeSteps(parkSpots, view.heightAt, materials, tile.cell, lib);
  for (const part of [forest, street, park]) if (part) group.add(part);
  // #2847: the fine crowns, each with the box of its trees (showNearCrowns)
  const nearCrowns = [forest, street, park].flatMap((part) => part?.children ?? []).filter((mesh) => mesh.name.endsWith('-leaves'))
    .map((mesh) => ({ mesh, box: spotBox(mesh.instanceMatrix.array, mesh.count) }));
  group.userData = {
    forestCount: forest ? forest.children[0].count : 0,
    parkCount: park ? park.children[0].count : 0,
    streetCount: street ? street.children[0].count : 0,
    props: treeProps(forestSpots, rows, parkSpots, view.heightAt),   // #2780: the trunks the car cannot drive through
    nearCrowns,
    blobs: treeBlobs(street ? rows : [], park ? parkSpots : []),   // #2846
    // the coarse crowns cast for the whole tile; the fine ones of the same trees would only cast the same shadow again
    setRealShadows: (on) => {
      for (const part of [park, street]) {
        if (!part) continue;
        const [blobs, trunks, crowns] = part.children;
        trunks.castShadow = on;
        crowns.castShadow = on;
        blobs.visible = !on;
      }
    }
  };
  return group;
}

export const buildTreesForTile = (tile, view, materials, lib = threeLib) => finish(treeTileSteps(tile, view, materials, lib));
