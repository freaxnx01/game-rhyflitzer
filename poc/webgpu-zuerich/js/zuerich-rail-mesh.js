// PoC Zürich (#1553): the railway on screen -- one merged ballast bed, every sleeper as an instance of one box, the rails of all
// tracks as one mesh, and the slabs under the spans and rail bridges. Four draw calls for 25 km of track. The geometry and the
// rule for the tunnels are in zuerich-rail.js (pure); the colours are the game's rail ribbon (game.js TEX.rail).
import * as THREE from 'three/webgpu';
import { Fn, vec3, float, mix, positionWorld, smoothstep } from 'three/tsl';
import { heightAt } from './zuerich-geom.js';
import { cityUniforms, noise2D } from './zuerich-materials.js';
import { TRACK, sleeperSpots, railStrips, bedSurface, deckSlabs } from './zuerich-rail.js';

const BALLAST = 0x7a7468;
const SLEEPER = 0x5a4a3a;
const RAIL = 0xb8b8b8;
const SLAB = 0x8b8a85;   // concrete
// The game draws these colours in flat light; the PoC's sun and tone mapping show an albedo about twice as bright (measured on
// screenshots at midday: the ballast came out near white). Scaled so the colours on screen are the game's.
const LOOK_GAIN = 0.45;
const gameColour = (hex) => new THREE.Color(hex).multiplyScalar(LOOK_GAIN);

/** Crushed stone: the game's ballast grey, mottled at two scales, darker when the roads are wet. */
function createBallastMaterial() {
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.97, metalness: 0.0 });
  const stone = gameColour(BALLAST);
  material.colorNode = Fn(() => {
    const grain = noise2D(positionWorld.xz.mul(9.0)).mul(0.22).add(0.89);
    const patch = noise2D(positionWorld.xz.mul(0.35)).mul(0.14).add(0.93);
    const wet = mix(float(1.0), float(0.72), smoothstep(0.2, 0.8, cityUniforms.uRoadWetness));
    return vec3(stone.r, stone.g, stone.b).mul(grain).mul(patch).mul(wet);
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

// Every sleeper of every track as one instanced box, lying on the bed, square to its track.
function buildSleepers(spots) {
  const { length, width, height } = TRACK.sleeper;
  const geometry = new THREE.BoxGeometry(width, height, length);
  geometry.translate(0, height / 2 + TRACK.bedLift, 0);
  const sleepers = new THREE.InstancedMesh(geometry, plainMaterial(SLEEPER, 0.9), spots.length);
  sleepers.name = 'rail-sleepers';
  sleepers.receiveShadow = true;

  const matrix = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3(1, 1, 1);
  spots.forEach((spot, index) => {
    // the box is long across the track: its local x runs along it. three turns x towards -z, the yaw towards +z
    turn.setFromAxisAngle(up, -spot.yaw);
    sleepers.setMatrixAt(index, matrix.compose(position.set(spot.x, spot.y, spot.z), turn, scale));
  });
  sleepers.instanceMatrix.needsUpdate = true;
  sleepers.computeBoundingSphere();
  return sleepers;
}

/**
 * Draws the railway `rail` (prepareRail in zuerich-rail.js). Returns `stats` (the counts for `__poc.state().rail`) and
 * `sleepersNear(x, z, r)`, the number of sleepers drawn within r metres (the test's proof that the HB field is there).
 */
export function buildRail(scene, rail, terrain) {
  const groundAt = (x, z) => heightAt(terrain, x, z);
  const spots = rail.tracks.flatMap((track) => sleeperSpots(track));
  const strips = { positions: [], indices: [] };
  for (const track of rail.tracks) railStrips(track, strips);

  const group = new THREE.Group();
  group.name = 'rail';
  const railMaterial = plainMaterial(RAIL, 0.35, 0.35);
  railMaterial.side = THREE.DoubleSide;
  const slabs = meshOf('rail-slabs', deckSlabs(rail.tracks), plainMaterial(SLAB, 0.85));
  if (slabs) slabs.castShadow = true;
  const parts = [
    meshOf('rail-bed', bedSurface(rail.tracks, groundAt, terrain.hdr), createBallastMaterial()),
    spots.length > 0 ? buildSleepers(spots) : null,
    meshOf('rail-rails', strips, railMaterial),
    slabs
  ].filter(Boolean);
  group.add(...parts);
  scene.add(group);

  return {
    group,
    stats: { ...rail.stats, sleepers: spots.length, meshes: parts.map((part) => part.name) },
    sleepersNear: (x, z, r) => spots.filter((spot) => Math.hypot(spot.x - x, spot.z - z) <= r).length
  };
}
