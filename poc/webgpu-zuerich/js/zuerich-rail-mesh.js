// PoC Zürich (#1553): the railway on screen -- one ballast bed, every sleeper as an instance of one box, the rails of all
// tracks, and the slabs under the spans and rail bridges. The bed is cut into 250 m chunks, sleepers and rails into 100 m
// chunks, so the renderer skips what is out of view. A chunk further than 120 m from the eye is drawn in its far version (a
// sleeper is its top face, a rail its head); sleepers further than 300 m are not drawn at all (they fade into the ballast
// before that). The geometry and the rule for the tunnels are in zuerich-rail.js (pure); the colours are the
// game's rail ribbon (game.js TEX.rail).
import * as THREE from 'three/webgpu';
import { Fn, vec3, float, mix, positionWorld, cameraPosition, smoothstep } from 'three/tsl';
import { heightAt } from './zuerich-geom.js';
import { cityUniforms, noise2D } from './zuerich-materials.js';
import { TRACK, sleeperSpots, railStrips, railHeads, bedSurface, deckSlabs, chunkSpots, chunkSurface, chunkInReach } from './zuerich-rail.js';

const BALLAST = 0x7a7468;
const SLEEPER = 0x5a4a3a;
const RAIL = 0xb8b8b8;
const SLAB = 0x8b8a85;   // concrete
// The game draws these colours in flat light; the PoC's sun and tone mapping show an albedo about twice as bright (measured on
// screenshots at midday: the ballast came out near white). Scaled so the colours on screen are the game's.
const LOOK_GAIN = 0.45;
const gameColour = (hex) => new THREE.Color(hex).multiplyScalar(LOOK_GAIN);

// Crushed stone: the game's ballast grey, mottled at two scales, darker when the roads are wet.
const ballastColour = Fn(() => {
  const stone = gameColour(BALLAST);
  const grain = noise2D(positionWorld.xz.mul(9.0)).mul(0.22).add(0.89);
  const patch = noise2D(positionWorld.xz.mul(0.35)).mul(0.14).add(0.93);
  const wet = mix(float(1.0), float(0.72), smoothstep(0.2, 0.8, cityUniforms.uRoadWetness));
  return vec3(stone.r, stone.g, stone.b).mul(grain).mul(patch).mul(wet);
});

function createBallastMaterial() {
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.97, metalness: 0.0 });
  material.colorNode = ballastColour();
  return material;
}

// The frame is spent on shading pixels, not on triangles (measured: half the triangles changed nothing). Everything here lies in
// world coordinates around the origin, so the renderer cannot sort it by depth and drew the tracks last: every pixel of the
// field shaded as ground, again as ballast, again as sleeper and rail. Drawn first and from the top down, each pixel is shaded
// once and the ground under the bed fails the depth test.
const DRAW_FIRST = { 'rail-rails': -40, 'rail-sleepers': -30, 'rail-slabs': -20, 'rail-bed': -10 };

const FADE_FROM = 0.6;   // share of TRACK.sleeperReach from which a sleeper fades

/** Wood that turns into the ballast it lies on towards TRACK.sleeperReach, so the sleepers end without an edge. */
function createSleeperMaterial() {
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0.0 });
  const wood = gameColour(SLEEPER);
  material.colorNode = Fn(() => {
    const away = positionWorld.sub(cameraPosition).length();
    const faded = smoothstep(TRACK.sleeperReach * FADE_FROM, TRACK.sleeperReach, away);
    return mix(vec3(wood.r, wood.g, wood.b), ballastColour(), faded);
  })();
  return material;
}

const plainMaterial = (hex, roughness, metalness = 0) => new THREE.MeshStandardNodeMaterial({ color: gameColour(hex), roughness, metalness });

function meshOf(name, surface, material) {
  if (surface.indices.length === 0) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(surface.positions), 3));
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(surface.indices), 1));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.receiveShadow = true;
  return mesh;
}

// A surface as one mesh per chunk (chunkSurface): [] for an empty surface.
function chunkMeshes(name, surface, material, size) {
  return chunkSurface(surface, size).map((chunk) => meshOf(name, chunk, material));
}

function sleeperBox() {
  const { length, width, height } = TRACK.sleeper;
  const geometry = new THREE.BoxGeometry(width, height, length);
  geometry.translate(0, height / 2 + TRACK.bedLift, 0);
  // without the face that lies on the bed: BoxGeometry's faces are +x, -x, +y, -y, +z, -z, six indices each
  geometry.setIndex([...geometry.index.array].filter((_, i) => i < 18 || i >= 24));
  return geometry;
}

// The far version: the box's top face alone.
function sleeperTop() {
  const { length, width, height } = TRACK.sleeper;
  const geometry = new THREE.PlaneGeometry(width, length);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, height + TRACK.bedLift, 0);
  return geometry;
}

// Where every sleeper of the chunk lies, square to its track: the instance matrices, shared by the near and the far mesh.
function sleeperMatrices(chunk) {
  const matrices = new THREE.InstancedBufferAttribute(new Float32Array(chunk.spots.length * 16), 16);
  const matrix = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3(1, 1, 1);
  chunk.spots.forEach((spot, index) => {
    // the box is long across the track: its local x runs along it. three turns x towards -z, the yaw towards +z
    turn.setFromAxisAngle(up, -spot.yaw);
    matrix.compose(position.set(spot.x, spot.y, spot.z), turn, scale).toArray(matrices.array, index * 16);
  });
  return matrices;
}

function sleeperMesh(chunk, geometry, material, matrices) {
  const sleepers = new THREE.InstancedMesh(geometry, material, chunk.spots.length);
  sleepers.name = 'rail-sleepers';
  sleepers.receiveShadow = true;
  sleepers.instanceMatrix = matrices;
  sleepers.boundingSphere = new THREE.Sphere(new THREE.Vector3(...chunk.centre), chunk.radius);
  return sleepers;
}

// Each chunk of sleepers twice: { chunk, near, far }, the boxes and their tops.
function buildSleepers(spots) {
  const material = createSleeperMaterial();
  const box = sleeperBox();
  const top = sleeperTop();
  return chunkSpots(spots).map((chunk) => {
    const matrices = sleeperMatrices(chunk);
    return { chunk, near: sleeperMesh(chunk, box, material, matrices), far: sleeperMesh(chunk, top, material, matrices) };
  });
}

// Each chunk of rails twice: { chunk: { centre, radius }, near, far }, the full rails and their heads.
function buildRails(tracks, material) {
  const full = { positions: [], indices: [] };
  const heads = { positions: [], indices: [] };
  for (const track of tracks) {
    railStrips(track, full);
    railHeads(track, heads);
  }
  const farOf = new Map(chunkSurface(heads).map((chunk) => [chunk.cell, chunk]));
  return chunkSurface(full).map((chunk) => {
    const near = meshOf('rail-rails', chunk, material);
    near.geometry.computeBoundingSphere();
    const { center, radius } = near.geometry.boundingSphere;
    return { chunk: { centre: [center.x, center.y, center.z], radius }, near, far: meshOf('rail-rails', farOf.get(chunk.cell), material) };
  });
}

// Which version of each chunk the eye [x, y, z] gets: the near one within TRACK.detailReach, the far one within `reach`.
function showChunks(chunks, eye, reach) {
  for (const { chunk, near, far } of chunks) {
    near.visible = chunkInReach(chunk, eye, TRACK.detailReach);
    far.visible = !near.visible && chunkInReach(chunk, eye, reach);
  }
}

/**
 * Draws the railway `rail` (prepareRail in zuerich-rail.js). Returns `stats` (the counts for `__poc.state().rail`),
 * `sleepersNear(x, z, r)`, the number of sleepers laid within r metres (the test's proof that the HB field is there),
 * `update(eye)`, to call every frame with the camera's position: it shows the sleeper chunks in reach of it, and
 * `sleepersShown()`, the number of sleepers in those chunks.
 */
export function buildRail(scene, rail, terrain) {
  const groundAt = (x, z) => heightAt(terrain, x, z);
  const spots = rail.tracks.flatMap((track) => sleeperSpots(track));

  const group = new THREE.Group();
  group.name = 'rail';
  // no metalness: the pipeline marches a screen-space reflection ray for every metallic pixel, a third of the tracks' cost
  const railMaterial = plainMaterial(RAIL, 0.35);
  railMaterial.side = THREE.DoubleSide;
  const slabs = meshOf('rail-slabs', deckSlabs(rail.tracks), plainMaterial(SLAB, 0.85));
  if (slabs) slabs.castShadow = true;
  const sleepers = buildSleepers(spots);
  const rails = buildRails(rail.tracks, railMaterial);
  const versions = (chunks) => chunks.flatMap(({ near, far }) => [near, far]);
  const parts = [
    ...chunkMeshes('rail-bed', bedSurface(rail.tracks, groundAt, terrain.hdr), createBallastMaterial(), TRACK.bedChunk),
    ...versions(sleepers),
    ...versions(rails),
    slabs
  ].filter(Boolean);
  for (const part of parts) part.renderOrder = DRAW_FIRST[part.name];
  group.add(...parts);
  scene.add(group);

  return {
    group,
    // drawCalls: the most the tracks can take in a frame (every chunk in one of its two versions)
    stats: { ...rail.stats, sleepers: spots.length, meshes: [...new Set(parts.map((part) => part.name))], drawCalls: parts.length - sleepers.length - rails.length },
    sleepersNear: (x, z, r) => spots.filter((spot) => Math.hypot(spot.x - x, spot.z - z) <= r).length,
    update: (eye) => {
      showChunks(sleepers, [eye.x, eye.y, eye.z], TRACK.sleeperReach);
      showChunks(rails, [eye.x, eye.y, eye.z], Infinity);
    },
    sleepersShown: () => sleepers.reduce((sum, { chunk, near, far }) => sum + (near.visible || far.visible ? chunk.spots.length : 0), 0)
  };
}
