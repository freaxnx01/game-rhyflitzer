// #2445 Task 6: the coarse ground behind the loaded tiles takes the frame's own colour map. Each coarse mesh carries a
// per-vertex weight from index.tiles[id].gnd -- 0 keeps today's colours, so a tile the bake left black in the map does
// not turn black -- and one shared texture is swapped in per object, as on the tile materials. A failed request (the
// page's own catch, main.js) passes no bitmap: the meshes then sample the transparent placeholder and keep today's
// look. Built from the committed frame data: the real index (whose only tile without gnd is 0_0), coarse.zth and the
// global forests. three.js is not installed in node: the fake lib stands in for it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseZth } from '../poc/webgpu-zuerich/js/zuerich-zth.js';
import { buildCoarseTiles } from '../poc/webgpu-zuerich/js/zuerich-tile-mesh.js';

const read = (name) => fs.readFileSync(new URL(`../poc/webgpu-zuerich/data/${name}`, import.meta.url));
const index = JSON.parse(read('index.json'));
const global = JSON.parse(read('global.json'));
const coarse = parseZth(read('coarse.zth'));

class FakeAttribute {
  constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; this.count = array.length / itemSize; }
}
class FakeGeometry {
  constructor() { this.attributes = {}; }
  getAttribute(name) { return this.attributes[name]; }
  setAttribute(name, attribute) { this.attributes[name] = attribute; }
  setIndex() {}
  computeVertexNormals() {}
  computeBoundingSphere() { this.boundingSphere = { center: { x: 0, y: 0, z: 0 }, radius: 1 }; }
}
class FakeMesh {
  constructor(geometry, material) { this.geometry = geometry; this.material = material; this.userData = {}; }
}
class FakeTexture {
  constructor(image) { this.image = image; this.disposed = 0; }
  dispose() { this.disposed++; }
}
const fakeLib = {
  THREE: {
    Mesh: FakeMesh, BufferGeometry: FakeGeometry, BufferAttribute: FakeAttribute, Texture: FakeTexture,
    DataTexture: class extends FakeTexture {
      constructor(data, width, height) { super({ data, width, height }); }
    },
    SRGBColorSpace: 'srgb', LinearMipmapLinearFilter: 1008, LinearFilter: 1006
  },
  tsl: {}
};

function stubCache() {
  const made = new Map();
  return {
    get(key, layer, make) {
      if (!made.has(key)) made.set(key, { key, layer });
      return made.get(key);
    },
    all: () => [...made.values()],
    keys: () => [...made.keys()]
  };
}

const bitmap = () => ({ closed: 0, close() { this.closed++; } });

test('buildCoarseTiles_withTheMap_oneSharedTextureAndTheGndWeight', () => {
  const materials = stubCache();
  const meshes = buildCoarseTiles(coarse, global, index, materials, bitmap(), fakeLib);
  assert.equal(meshes.size, index.tile.cols * index.tile.rows);
  const textures = new Set();
  let weighted = 0;
  let zeroWeighted = 0;
  for (const [id, mesh] of meshes) {
    assert.ok(mesh.userData.groundColour, `${id} carries the coarse map texture`);
    textures.add(mesh.userData.groundColour);
    const weight = mesh.geometry.getAttribute('aerialWeight');
    assert.ok(weight, `${id} has no aerialWeight attribute`);
    assert.equal(weight.count, mesh.geometry.getAttribute('position').count);
    const gnd = index.tiles[id]?.gnd;
    if (gnd) {
      weighted++;
      assert.ok(weight.array.every((v) => v === 1), `${id} is fully weighted`);
    } else {
      zeroWeighted++;
      assert.ok(weight.array.every((v) => v === 0), `${id} keeps today's colours`);
    }
  }
  assert.equal(textures.size, 1, 'one shared texture, swapped in per object');
  assert.ok(weighted > 300 && zeroWeighted >= 1, `${weighted} tiles with a map, ${zeroWeighted} without (0_0)`);
  assert.deepEqual(materials.keys(), ['coarse']);
});

test('buildCoarseTiles_withoutAMap_assignsNothingButKeepsTheWeight', () => {
  const meshes = buildCoarseTiles(coarse, global, index, stubCache(), null, fakeLib);
  for (const [id, mesh] of meshes) {
    assert.equal(mesh.userData.groundColour, undefined, `${id} samples the transparent placeholder`);
    assert.ok(mesh.geometry.getAttribute('aerialWeight'), `${id} keeps the attribute`);
  }
});
