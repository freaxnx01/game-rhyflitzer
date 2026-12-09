// PoC Zürich: the landmarks as real 3D models (swissBUILDINGS3D 3.0 © swisstopo, assets/landmarks/, Draco GLB, no textures).
// The models are in the page's world frame already (x east, z south, y = metres over meta.json `base`), so they are added as
// they are. They load beside the rest of the page; the OSM buildings a model stands in for (assets/landmarks/replaces.json,
// tools/landmark-replaces.mjs) are left out of the city, and built after all if their model does not load.
import * as THREE from 'three/webgpu';
import { Fn, float, vec2, attribute, floor, fract, abs, mix, step, select, smoothstep, fwidth, clamp, max, positionWorld } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { noise2D } from './zuerich-materials.js';
import { LANDMARK_LOOK, DEFAULT_LOOK, FACE, classifyFaces, boundsOf } from './zuerich-landmark-plan.js';

export const LANDMARKS_URL = './assets/landmarks/';
const COURSE = 0.62;    // m: height of a course of dressed stone
const BLOCK = 1.35;     // m: length of a block
const JOINT = 0.012;    // m: half the width of a joint

const hash = Fn(([p]) => fract(p.dot(vec2(127.1, 311.7)).sin().mul(43758.5453)));

/**
 * One material for every landmark: the colour of a face rides in the vertex colour, `face` = (kind, metres along the wall,
 * metres over the ground).
 * Walls are dressed stone in courses, shaded per block and clouded as the plaster of the houses is (zuerich-facades.js
 * wallSurfaces); roofs get the mottle of the houses' roofs (zuerich-materials.js createRoofMaterial).
 */
function createLandmarkMaterial() {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0.0 });
  const face = attribute('face', 'vec3');
  const isWall = step(face.x, FACE.wall + 0.5);
  mat.colorNode = Fn(() => {
    const base = attribute('color', 'vec3');
    const at = vec2(face.y, positionWorld.y);
    const row = floor(at.y.div(COURSE));
    const block = vec2(floor(at.x.div(BLOCK).add(fract(row.mul(0.5)))), row);   // every other course is set off by half a block
    const fw = max(fwidth(at.x), fwidth(at.y));
    const close = float(1.0).sub(smoothstep(0.03, 0.12, fw));   // the joints fade out once they are thinner than a pixel
    const mid = float(1.0).sub(smoothstep(0.15, 0.5, fw));      // ... and the single blocks a good deal later
    const inCourse = abs(fract(at.y.div(COURSE)).sub(0.5)).mul(COURSE);
    const inBlock = abs(fract(at.x.div(BLOCK).add(fract(row.mul(0.5)))).sub(0.5)).mul(BLOCK);
    const joint = max(clamp(inCourse.sub(COURSE / 2 - JOINT).div(fw).add(0.5), 0.0, 1.0), clamp(inBlock.sub(COURSE / 2 - JOINT + (BLOCK - COURSE) / 2).div(fw).add(0.5), 0.0, 1.0)).mul(close);
    const clouds = noise2D(at.mul(0.21));
    const streaks = noise2D(vec2(at.x.mul(0.9), at.y.mul(0.07)));   // what the rain leaves on a high wall
    const mottle = noise2D(at.mul(2.6));
    const weathered = float(1.0).add(clouds.sub(0.5).mul(0.16)).add(streaks.sub(0.5).mul(0.12)).add(mottle.sub(0.5).mul(0.05)).add(hash(block).sub(0.5).mul(0.13).mul(mid));
    const foot = mix(float(0.8), float(1.0), smoothstep(0.2, 3.0, face.z));   // the foot of a wall is darker, as on the houses
    const stone = base.mul(weathered).mul(foot).mul(mix(float(1.0), float(0.78), joint));
    const tile = noise2D(positionWorld.xz.mul(3.2));
    const roof = base.mul(mix(float(0.82), float(1.08), smoothstep(0.25, 0.8, tile)));
    return select(isWall.greaterThan(0.5), stone, roof);
  })();
  mat.roughnessNode = mix(float(0.78), float(0.92), isWall);
  return mat;
}

/** The mesh of one model: unindexed, with a hard normal per face, the look's colours and the `face` attribute. */
function landmarkMesh(id, gltf, material, groundAt) {
  const parts = [];
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((node) => {
    if (!node.isMesh) return;
    const geometry = node.geometry.index ? node.geometry.toNonIndexed() : node.geometry;
    parts.push(geometry.applyMatrix4(node.matrixWorld).attributes.position.array);
  });
  const positions = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0));
  parts.reduce((offset, part) => (positions.set(part, offset), offset + part.length), 0);

  const look = LANDMARK_LOOK[id] ?? DEFAULT_LOOK;
  const { kind, along, normal } = classifyFaces(positions, look);
  const paints = { [FACE.wall]: new THREE.Color(look.wall), [FACE.roof]: new THREE.Color(look.roof), [FACE.spire]: new THREE.Color(look.spire ?? look.roof) };
  const colours = new Float32Array(positions.length);
  const face = new Float32Array(kind.length * 3);
  for (let i = 0; i < kind.length; i++) {
    paints[kind[i]].toArray(colours, i * 3);
    face.set([kind[i], along[i], positions[i * 3 + 1] - groundAt(positions[i * 3], positions[i * 3 + 2])], i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  geometry.setAttribute('face', new THREE.BufferAttribute(face, 3));
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = id;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.bounds = boundsOf(positions);
  return mesh;
}

/**
 * Starts loading every model of `index` (assets/landmarks/index.json; none without it) and returns at once.
 * `addTo(scene, groundAt, onMissing)` puts each model into the scene as it arrives (`groundAt(x, z)` is the terrain); `onMissing(id)`
 * is called for a model that did not load, so the page can build the OSM buildings it left out for it. `state()` says what is
 * there, for the tests.
 */
export function createLandmarks(index = {}) {
  const entries = Object.entries(index.landmarks ?? {});
  const group = new THREE.Group();
  group.name = 'landmarks';
  const status = new Map(entries.map(([id]) => [id, 'loading']));
  let loads = [];
  if (entries.length > 0) {
    // the decoder comes from the same three release as the loader (the importmap), as in the game
    const draco = new DRACOLoader().setDecoderPath(import.meta.resolve('three/addons/libs/draco/gltf/'));
    const loader = new GLTFLoader().setDRACOLoader(draco);
    loads = entries.map(([, landmark]) => loader.loadAsync(LANDMARKS_URL + landmark.file).catch(() => null));
    Promise.all(loads).then(() => draco.dispose());
  }
  const material = createLandmarkMaterial();
  return {
    group,
    addTo(scene, groundAt, onMissing) {
      scene.add(group);
      entries.forEach(([id], i) => loads[i].then((gltf) => {
        status.set(id, gltf ? 'loaded' : 'missing');
        if (gltf) group.add(landmarkMesh(id, gltf, material, groundAt));
        else onMissing(id);
      }));
    },
    /** landmark id -> { status: 'loading' | 'loaded' | 'missing', bounds: { min, max } | null, triangles }. */
    state: () => Object.fromEntries(entries.map(([id]) => {
      const mesh = group.getObjectByName(id);
      return [id, { status: status.get(id), bounds: mesh ? mesh.userData.bounds : null, triangles: mesh ? mesh.geometry.attributes.position.count / 3 : 0 }];
    }))
  };
}
