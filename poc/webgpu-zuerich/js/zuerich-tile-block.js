// #2845: the coarse ground and the far city as one mesh per block of BLOCK x BLOCK tiles instead of one per tile: 345 and 310
// meshes made up to a quarter of the draw calls of a view over the lake. The streamer still shows and hides single tiles: each tile
// keeps a handle with `visible`, which takes its triangles or its boxes out of the block's buffer. Blocks, not one mesh over the
// whole city, so that what lies behind the camera is still culled.
// three.js is not installed in node: the node tests inject fakes through `lib`.
import { threeLib } from './zuerich-tile-fade.js';
import { parseTileId } from './zuerich-tile-grid.js';

export const BLOCK = 3;   // tiles along a block's side

/** A Map<tile id, mesh> sorted into blocks: Map<"i_j" of the block, Array<[tile id, mesh]>>. */
function byBlock(meshes) {
  const blocks = new Map();
  for (const [id, mesh] of meshes) {
    const { i, j } = parseTileId(id);
    const key = `${Math.floor(i / BLOCK)}_${Math.floor(j / BLOCK)}`;
    if (!blocks.has(key)) blocks.set(key, []);
    blocks.get(key).push([id, mesh]);
  }
  return blocks;
}

/** The sphere around `spheres`; three's own (a union of two at a time) grows with their order, this one starts at their middle. */
function sphereAround(spheres, { THREE }) {
  const center = new THREE.Vector3();
  for (const sphere of spheres) center.add(sphere.center);
  center.multiplyScalar(1 / spheres.length);
  return new THREE.Sphere(center, Math.max(...spheres.map((sphere) => sphere.center.distanceTo(center) + sphere.radius)));
}

/**
 * A tile's handle in a block: `visible` as on a mesh. `write(shown)` puts the tile's part of the buffer in or takes it out; the
 * block itself is off while none of its tiles shows.
 */
function tileHandle(block, handles, write, more = {}) {
  let shown = true;
  const handle = {
    ...more,
    get visible() { return shown; },
    set visible(on) {
      if (on === shown) return;
      shown = on;
      write(on);
      block.visible = handles.some((other) => other.visible);
    }
  };
  handles.push(handle);
  return handle;
}

/** Copies `items` numbers per vertex of every geometry's `name` into one array. */
function joined(geometries, name, { THREE }) {
  const { itemSize } = geometries[0].getAttribute(name);
  const array = new Float32Array(geometries.reduce((sum, geometry) => sum + geometry.getAttribute(name).array.length, 0));
  let at = 0;
  for (const geometry of geometries) {
    const part = geometry.getAttribute(name).array;
    array.set(part, at);
    at += part.length;
  }
  return new THREE.BufferAttribute(array, itemSize);
}

/**
 * Tile meshes (indexed geometries with the same attributes and one shared material, `meshes`: Map<tile id, mesh>) joined into
 * blocks: { blocks: Array<Mesh>, tiles: Map<tile id, handle> }. A hidden tile's indices are zeroed: its triangles have no area.
 */
export function blockMeshes(meshes, name, lib = threeLib) {
  const { THREE } = lib;
  const blocks = [];
  const tiles = new Map();
  for (const [key, members] of byBlock(meshes)) {
    const geometries = members.map(([, mesh]) => mesh.geometry);
    const geometry = new THREE.BufferGeometry();
    for (const attribute of Object.keys(geometries[0].attributes)) geometry.setAttribute(attribute, joined(geometries, attribute, lib));
    const indices = new Uint32Array(geometries.reduce((sum, part) => sum + part.index.array.length, 0));
    const index = new THREE.BufferAttribute(indices, 1);
    geometry.setIndex(index);
    const [, first] = members[0];
    const block = new THREE.Mesh(geometry, first.material);
    block.receiveShadow = first.receiveShadow;
    block.userData = { ...first.userData };   // the ground colour map, one for all of them
    block.name = `${name} ${key}`;
    const handles = [];
    let start = 0;
    let vertex = 0;
    for (const [id, mesh] of members) {
      const own = mesh.geometry.index.array.map((i) => i + vertex);
      const from = start;
      indices.set(own, from);
      tiles.set(id, tileHandle(block, handles, (shown) => {
        if (shown) indices.set(own, from);
        else indices.fill(0, from, from + own.length);
        index.needsUpdate = true;
      }));
      start += own.length;
      vertex += mesh.geometry.getAttribute('position').count;
    }
    blocks.push(block);
  }
  return { blocks, tiles };
}

/**
 * The far city's instanced tile meshes (buildFarCity) joined into blocks: { blocks: Array<InstancedMesh>, tiles: Map<tile id,
 * handle> }. A handle also has the tile's box `count` and its `instanceMatrix` ({ array, needsUpdate }): setFarBoxShown writes a
 * box there and it reaches the block. A hidden tile's boxes have zero matrices, as hidden slots have.
 */
export function blockInstances(meshes, name, lib = threeLib) {
  const { THREE } = lib;
  const blocks = [];
  const tiles = new Map();
  for (const [key, members] of byBlock(meshes)) {
    const [, first] = members[0];
    const count = members.reduce((sum, [, mesh]) => sum + mesh.count, 0);
    const cellOf = members.map(([, mesh]) => mesh.geometry.getAttribute('tileCell').array[0]);   // before the first geometry gets the block's
    const matrices = new Float32Array(count * 16);
    const cells = new Float32Array(count);
    const { geometry } = first;
    geometry.setAttribute('tileCell', new THREE.InstancedBufferAttribute(cells, 1));
    const block = new THREE.InstancedMesh(geometry, first.material, 0);   // no instances: three would fill in identities first
    block.instanceMatrix = new THREE.InstancedBufferAttribute(matrices, 16);
    block.count = count;
    block.castShadow = first.castShadow;
    block.frustumCulled = first.frustumCulled;
    block.boundingSphere = sphereAround(members.map(([, mesh]) => mesh.boundingSphere), lib);
    block.name = `${name} ${key}`;
    const handles = [];
    let start = 0;
    members.forEach(([id, mesh], k) => {
      const from = start;
      const { array } = mesh.instanceMatrix;
      cells.fill(cellOf[k], from, from + mesh.count);
      const write = (shown) => {
        if (shown) matrices.set(array, from * 16);
        else matrices.fill(0, from * 16, (from + mesh.count) * 16);
        block.instanceMatrix.needsUpdate = true;
      };
      const handle = tileHandle(block, handles, write, { count: mesh.count });
      handle.instanceMatrix = { array, set needsUpdate(on) { if (on && handle.visible) write(true); } };
      write(true);
      tiles.set(id, handle);
      start += mesh.count;
    });
    blocks.push(block);
  }
  return { blocks, tiles };
}
