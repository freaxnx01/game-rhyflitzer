// PoC Zürich: the landmarks as real 3D models (swissBUILDINGS3D 3.0 © swisstopo, assets/landmarks/, Draco GLB, no textures).
// The models are in the page's world frame already (x east, z south, y = metres over meta.json `base`), so they are added as
// they are. They load beside the rest of the page; the OSM buildings a model stands in for (assets/landmarks/replaces.json,
// tools/landmark-replaces.mjs) are left out of the city, and built after all if their model does not load.
import * as THREE from 'three/webgpu';
import { Fn, float, attribute, mix, smoothstep, positionWorld } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { noise2D } from './zuerich-materials.js';
import { createLandmarkFacadeMaterial } from './zuerich-facades.js';
import { interleaveBuffers, vertexBufferSize } from './zuerich-mesh.js';
import { WALL_BUFFERS } from './zuerich-building-plan.js';
import { landmarkGeometrySteps } from './zuerich-landmark-plan.js';
import { finish } from './zuerich-surface.js';

export const LANDMARKS_URL = './assets/landmarks/';

/** Roofs, helmets and domes of every landmark: the colour of a face rides in the vertex colour, mottled as the houses' roofs are. */
function createLandmarkRoofMaterial() {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0.0 });
  mat.colorNode = Fn(() => {
    const tile = noise2D(positionWorld.xz.mul(3.2));
    return attribute('color', 'vec3').mul(mix(float(0.82), float(1.08), smoothstep(0.25, 0.8, tile)));
  })();
  return mat;
}

function meshOf(name, attributes, material, layout = null) {
  const geometry = new THREE.BufferGeometry();
  for (const [attributeName, { array, size }] of Object.entries(attributes)) geometry.setAttribute(attributeName, new THREE.BufferAttribute(array, size));
  const mesh = new THREE.Mesh(layout ? interleaveBuffers(geometry, layout) : geometry, material);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

let sharedMaterials = null;
/** The landmark facade and roof materials, created once and shared by every model (hand landmarks and churches alike). */
function landmarkMaterials() {
  if (!sharedMaterials) {
    sharedMaterials = { none: createLandmarkFacadeMaterial('none'), arcade: createLandmarkFacadeMaterial('arcade'), roof: createLandmarkRoofMaterial() };
  }
  return sharedMaterials;
}

/**
 * A GLTFLoader + DRACOLoader pair for the models under `urlPrefix`: `load(file)` resolves the parsed GLTF or rejects (the
 * caller decides what a failed model means), `dispose()` frees the decoder once every load has settled.
 */
export function createGlbLoader(urlPrefix) {
  // the decoder comes from the same three release as the loader (the importmap), as in the game
  const draco = new DRACOLoader().setDecoderPath(import.meta.resolve('three/addons/libs/draco/gltf/'));
  const loader = new GLTFLoader().setDRACOLoader(draco);
  return { load: (file) => loader.loadAsync(urlPrefix + file), dispose: () => draco.dispose() };
}

/** One model as a group of two meshes: its walls with their openings (the facade material) and its roofs. `override` as landmarkGeometry's. */
const landmarkGroup = (...args) => finish(landmarkGroupSteps(...args));

function* landmarkGroupSteps(id, gltf, materials, groundAt, yOffset, override = null) {
  const parts = [];
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((node) => {
    if (!node.isMesh) return;
    const geometry = node.geometry.index ? node.geometry.toNonIndexed() : node.geometry;
    parts.push(geometry.applyMatrix4(node.matrixWorld).attributes.position.array);
  });
  const raw = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0));
  parts.reduce((offset, part) => (raw.set(part, offset), offset + part.length), 0);
  if (yOffset !== 0) for (let k = 1; k < raw.length; k += 3) raw[k] += yOffset;

  yield;
  const built = yield* landmarkGeometrySteps(raw, id, groundAt, override);
  yield;
  const group = new THREE.Group();
  group.name = id;
  const walls = meshOf(`${id} walls`, built.walls, materials[built.ground], WALL_BUFFERS.landmark);
  group.add(walls, meshOf(`${id} roofs`, built.roofs, materials.roof));
  group.userData = { bounds: built.bounds, triangles: built.triangles, panels: built.panels, openings: built.openings, wallSet: vertexBufferSize(walls.geometry) };
  return group;
}

/**
 * #1717: a church model (or any model built outside createLandmarks), sharing the same materials as the hand landmarks. A generator
 * that yields between bounded steps (#2845: it is part of its tile's build).
 */
export function* buildLandmarkGroupSteps(id, gltf, groundAt, yOffset, override = null) {
  return yield* landmarkGroupSteps(id, gltf, landmarkMaterials(), groundAt, yOffset, override);
}

/**
 * Starts loading every model of `index` (assets/landmarks/index.json; none without it) and returns at once. `yOffset` lifts every
 * model into the page's frame (#1551: the models are built on index.json `origin.h` 399, the tiled frame's meta base is 392, so
 * the page passes origin.h - base).
 * `addTo(scene, groundAt, onMissing)` puts each model into the scene as it arrives (`groundAt(x, z)` is the terrain); `onMissing(id)`
 * is called for a model that did not load, so the page can build the OSM buildings it left out for it. `state()` says what is
 * there, for the tests.
 */
export function createLandmarks(index = {}, { yOffset = 0 } = {}) {
  const entries = Object.entries(index.landmarks ?? {});
  const group = new THREE.Group();
  group.name = 'landmarks';
  const status = new Map(entries.map(([id]) => [id, 'loading']));
  let loads = [];
  if (entries.length > 0) {
    const glb = createGlbLoader(LANDMARKS_URL);
    loads = entries.map(([, landmark]) => glb.load(landmark.file).catch(() => null));
    Promise.all(loads).then(glb.dispose);
  }
  const materials = landmarkMaterials();
  return {
    group,
    addTo(scene, groundAt, onMissing) {
      scene.add(group);
      entries.forEach(([id], i) => loads[i].then((gltf) => {
        status.set(id, gltf ? 'loaded' : 'missing');
        if (gltf) group.add(landmarkGroup(id, gltf, materials, groundAt, yOffset));
        else onMissing(id);
      }));
    },
    /** landmark id -> { status: 'loading' | 'loaded' | 'missing', bounds: { min, max } | null, triangles, panels, openings, wallSet }. */
    state: () => Object.fromEntries(entries.map(([id]) => [id, { status: status.get(id), bounds: null, triangles: 0, ...group.getObjectByName(id)?.userData }]))
  };
}
