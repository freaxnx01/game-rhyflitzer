// #2845: the coarse ground and the far city as one mesh per block of tiles (zuerich-tile-block.js), three.js faked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blockInstances, blockMeshes } from '../poc/webgpu-zuerich/js/zuerich-tile-block.js';
import { setFarBoxShown } from '../poc/webgpu-zuerich/js/zuerich-far-city.js';

class Attribute { constructor(array, itemSize) { Object.assign(this, { array, itemSize, count: array.length / itemSize }); } }
class Geometry {
  constructor() { this.attributes = {}; }
  setAttribute(name, attribute) { this.attributes[name] = attribute; }
  getAttribute(name) { return this.attributes[name]; }
  setIndex(index) { this.index = index; }
}
class Mesh { constructor(geometry, material) { Object.assign(this, { geometry, material, visible: true, userData: {} }); } }
class Instanced extends Mesh { constructor(geometry, material, count) { super(geometry, material); this.count = count; } }
class Vector3 {
  constructor(x = 0, y = 0, z = 0) { Object.assign(this, { x, y, z }); }
  add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
  multiplyScalar(s) { this.x *= s; this.y *= s; this.z *= s; return this; }
  distanceTo(v) { return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z); }
}
class Sphere { constructor(center, radius) { Object.assign(this, { center, radius }); } }
const lib = { THREE: { BufferGeometry: Geometry, BufferAttribute: Attribute, InstancedBufferAttribute: Attribute, Mesh, InstancedMesh: Instanced, Vector3, Sphere } };
const material = { name: 'shared' };

/** A tile's ground: one triangle at x `at`. */
function ground(at) {
  const geometry = new Geometry();
  geometry.setAttribute('position', new Attribute(new Float32Array([at, 0, 0, at + 1, 0, 0, at, 0, 1]), 3));
  geometry.setAttribute('tileCell', new Attribute(new Float32Array(3).fill(at), 1));
  geometry.setIndex(new Attribute(new Uint32Array([0, 2, 1]), 1));
  const mesh = new Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.userData.groundColour = 'map';
  return mesh;
}

/** `count` far boxes of tile cell `cell`, their matrices filled with `value`. */
function boxes(count, cell, value) {
  const mesh = new Instanced(new Geometry(), material, count);
  mesh.geometry.setAttribute('tileCell', new Attribute(new Float32Array(count).fill(cell), 1));
  mesh.instanceMatrix = new Attribute(new Float32Array(count * 16).fill(value), 16);
  mesh.boundingSphere = new Sphere(new Vector3(cell * 10, 0, 0), 5);
  mesh.castShadow = false;
  mesh.frustumCulled = false;
  return mesh;
}

const triangles = (block) => Array.from({ length: block.geometry.index.array.length / 3 }, (_, k) => [...block.geometry.index.array.subarray(k * 3, k * 3 + 3)]);
const xOf = (block, vertex) => block.geometry.getAttribute('position').array[vertex * 3];

test('blockMeshes_threeByThreeTiles_everyTriangleKeepsItsVertices', () => {
  const { blocks, tiles } = blockMeshes(new Map([['0_0', ground(0)], ['2_2', ground(20)], ['3_0', ground(30)]]), 'coarse', lib);
  assert.deepEqual(blocks.map((block) => block.name), ['coarse 0_0', 'coarse 1_0']);
  assert.deepEqual([...tiles.keys()], ['0_0', '2_2', '3_0']);
  assert.deepEqual(triangles(blocks[0]), [[0, 2, 1], [3, 5, 4]]);
  assert.deepEqual([xOf(blocks[0], 0), xOf(blocks[0], 3), xOf(blocks[1], 0)], [0, 20, 30]);
  assert.deepEqual([...blocks[0].geometry.getAttribute('tileCell').array], [0, 0, 0, 20, 20, 20]);
  assert.equal(blocks[0].material, material);
  assert.equal(blocks[0].receiveShadow, true);
  assert.equal(blocks[0].userData.groundColour, 'map');
});

test('blockMeshes_hiddenTile_drawsNoTriangleAndComesBack', () => {
  const { blocks: [block], tiles } = blockMeshes(new Map([['0_0', ground(0)], ['1_0', ground(10)]]), 'coarse', lib);
  tiles.get('0_0').visible = false;
  assert.deepEqual(triangles(block), [[0, 0, 0], [3, 5, 4]]);
  assert.equal(block.geometry.index.needsUpdate, true);
  assert.equal(block.visible, true);
  tiles.get('1_0').visible = false;
  assert.equal(block.visible, false, 'a block with nothing to show is not drawn');
  tiles.get('0_0').visible = true;
  assert.deepEqual(triangles(block), [[0, 2, 1], [0, 0, 0]]);
  assert.equal(block.visible, true);
  assert.equal(tiles.get('0_0').visible, true);
});

test('tileHandle_sameValueAgain_uploadsNothing', () => {
  const { blocks: [block], tiles } = blockMeshes(new Map([['0_0', ground(0)]]), 'coarse', lib);
  tiles.get('0_0').visible = true;   // the streamer sets it every frame of a fade
  assert.equal(block.geometry.index.needsUpdate, undefined);
});

test('blockInstances_boxesOfABlockAreOneMesh_withTheirCells', () => {
  const { blocks, tiles } = blockInstances(new Map([['0_0', boxes(2, 7, 1)], ['1_1', boxes(1, 9, 2)], ['0_3', boxes(1, 11, 3)]]), 'far', lib);
  assert.deepEqual(blocks.map((block) => [block.name, block.count]), [['far 0_0', 3], ['far 0_1', 1]]);
  assert.deepEqual([...blocks[0].geometry.getAttribute('tileCell').array], [7, 7, 9]);
  assert.deepEqual([0, 16, 32].map((k) => blocks[0].instanceMatrix.array[k]), [1, 1, 2]);
  assert.equal(tiles.get('0_0').count, 2);
  assert.equal(blocks[0].frustumCulled, false);
  const { center, radius } = blocks[0].boundingSphere;
  for (const at of [70, 90]) assert.ok(Math.abs(at - center.x) + 5 <= radius + 1e-9, `the boxes at ${at} lie in the sphere`);
});

test('blockInstances_hiddenTile_hasZeroMatrices_andKeepsABoxShownMeanwhile', () => {
  const far = { '0_0': [[1, 2, 3, 4, 0, 5, 6]], '1_0': [[1, 2, 3, 4, 0, 5, 6]] };
  const { blocks: [block], tiles } = blockInstances(new Map([['0_0', boxes(1, 0, 0)], ['1_0', boxes(1, 1, 4)]]), 'far', lib);
  tiles.get('1_0').visible = false;
  assert.ok(block.instanceMatrix.array.subarray(16, 32).every((v) => v === 0));
  setFarBoxShown(tiles, far, '1_0', 0, true);   // a landmark did not load while the tile was hidden
  assert.ok(block.instanceMatrix.array.subarray(16, 32).every((v) => v === 0), 'still hidden');
  tiles.get('1_0').visible = true;
  assert.equal(block.instanceMatrix.array[16 + 13], 5);
  setFarBoxShown(tiles, far, '0_0', 0, true);
  assert.equal(block.instanceMatrix.array[13], 5, 'a shown tile gets its box at once');
});
