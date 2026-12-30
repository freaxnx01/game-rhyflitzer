// PoC Zürich (#1553, #1551): the railway on screen, one tile at a time -- the ballast bed of the tile's cells, every sleeper as an
// instance of one box, the rails of all tracks, and the slabs under the spans and rail bridges. The bed is cut into 250 m chunks,
// sleepers and rails into 100 m chunks, so the renderer skips what is out of view. A chunk further than 120 m from the eye is drawn
// in its far version (a sleeper is its top face, a rail its head); the near version's sides thin out from 60 m (#1784), so the swap
// does not show; sleepers further than 300 m are not drawn at all (they fade into
// the ballast before that). The geometry and the rule for the tunnels are in zuerich-rail.js (pure); the colours are the game's
// rail ribbon (game.js TEX.rail). Every material comes from the shared cache (keys rail/*), never from a tile.
// three.js is not installed in node: the node tests inject fakes through the trailing `lib` argument.
import { threeLib, addTileCell, nullInNode, bayerThresholdNode } from './zuerich-tile-fade.js';
import { heightAt } from './zuerich-geom.js';
import {
  TRACK, TUNNEL_SHARE, sleeperSpots, railStripsAndHeadsSteps, bedSurfaceSteps, deckSlabs, chunkSpotSteps, chunkSurfaceSteps, chunkInReach
} from './zuerich-rail.js';
import { finish, surfaceGeometrySteps, boundingSphereSteps } from './zuerich-surface.js';
import { spend, startStep } from './zuerich-step-work.js';

// the city shading (cityUniforms, noise2D) needs three as well
const city = await import('./zuerich-materials.js').catch(nullInNode);

const BALLAST = 0x7a7468;
const SLEEPER = 0x5a4a3a;
const RAIL = 0xb8b8b8;
const SLAB = 0x8b8a85;   // concrete
// The game draws these colours in flat light; the PoC's sun and tone mapping show an albedo about twice as bright (measured on
// screenshots at midday: the ballast came out near white). Scaled so the colours on screen are the game's.
const LOOK_GAIN = 0.45;
const gameColour = (lib, hex) => new lib.THREE.Color(hex).multiplyScalar(LOOK_GAIN);

// Crushed stone: the game's ballast grey, mottled at two scales, darker when the roads are wet.
function ballastColour(lib) {
  const { Fn, vec3, float, mix, positionWorld, smoothstep } = lib.tsl;
  const { cityUniforms, noise2D } = city;
  return Fn(() => {
    const stone = gameColour(lib, BALLAST);
    const grain = noise2D(positionWorld.xz.mul(9.0)).mul(0.22).add(0.89);
    const patch = noise2D(positionWorld.xz.mul(0.35)).mul(0.14).add(0.93);
    const wet = mix(float(1.0), float(0.72), smoothstep(0.2, 0.8, cityUniforms.uRoadWetness));
    return vec3(stone.r, stone.g, stone.b).mul(grain).mul(patch).mul(wet);
  })();
}

export function createBallastMaterial(lib = threeLib) {
  const material = new lib.THREE.MeshStandardNodeMaterial({ roughness: 0.97, metalness: 0.0 });
  material.colorNode = ballastColour(lib);
  return material;
}

// The frame is spent on shading pixels, not on triangles (measured: half the triangles changed nothing). Everything here lies in
// world coordinates around the origin, so the renderer cannot sort it by depth and drew the tracks last: every pixel of the
// field shaded as ground, again as ballast, again as sleeper and rail. Drawn first and from the top down, each pixel is shaded
// once and the ground under the bed fails the depth test.
const DRAW_FIRST = { 'rail-rails': -40, 'rail-sleepers': -30, 'rail-slabs': -20, 'rail-bed': -10 };

const FADE_FROM = 0.6;   // share of TRACK.sleeperReach from which a sleeper fades

/**
 * #1784: the side faces (normal not up) thin out by the dither from TRACK.sideFadeFrom and are gone at TRACK.detailReach, as
 * sideShare in zuerich-rail.js: the near version then looks like the far one where a chunk swaps. Tops are always drawn.
 */
function sideMask(lib) {
  const { abs, normalLocal, positionWorld, cameraPosition, smoothstep, float } = lib.tsl;
  const away = positionWorld.sub(cameraPosition).length();
  const share = float(1).sub(smoothstep(TRACK.sideFadeFrom, TRACK.detailReach, away));
  return abs(normalLocal.y).greaterThan(0.5).or(share.greaterThanEqual(bayerThresholdNode(lib)));
}

/** Wood that turns into the ballast it lies on towards TRACK.sleeperReach, so the sleepers end without an edge. */
function createSleeperMaterial(lib) {
  const { Fn, vec3, mix, positionWorld, cameraPosition, smoothstep } = lib.tsl;
  const material = new lib.THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0.0 });
  material.maskNode = sideMask(lib);
  const wood = gameColour(lib, SLEEPER);
  material.colorNode = Fn(() => {
    const away = positionWorld.sub(cameraPosition).length();
    const faded = smoothstep(TRACK.sleeperReach * FADE_FROM, TRACK.sleeperReach, away);
    return mix(vec3(wood.r, wood.g, wood.b), ballastColour(lib), faded);
  })();
  return material;
}

export const plainMaterial = (lib, hex, roughness, metalness = 0) => new lib.THREE.MeshStandardNodeMaterial({ color: gameColour(lib, hex), roughness, metalness });

// no metalness: the pipeline marches a screen-space reflection ray for every metallic pixel, a third of the tracks' cost
function createRailMaterial(lib) {
  const material = plainMaterial(lib, RAIL, 0.35);
  material.side = lib.THREE.DoubleSide;
  material.maskNode = sideMask(lib);
  return material;
}

// A surface as a mesh (null for an empty one); a generator: its copies and normals run in steps (zuerich-surface.js).
function* meshSteps(lib, name, surface, material, cell) {
  const geometry = yield* surfaceGeometrySteps(surface, cell, lib);
  if (!geometry) return null;
  const mesh = new lib.THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.receiveShadow = true;
  return mesh;
}

// A surface as one mesh per chunk (chunkSurface): [] for an empty surface.
function* chunkMeshSteps(lib, name, surface, material, size, cell) {
  const meshes = [];
  for (const chunk of yield* chunkSurfaceSteps(surface, size)) meshes.push(yield* meshSteps(lib, name, chunk, material, cell));
  return meshes;
}

function geometryOf(lib, { positions, normals, indices }, cell) {
  const { THREE } = lib;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(normals), 3));
  geometry.setIndex(new THREE.BufferAttribute(new Uint16Array(indices), 1));
  return addTileCell(geometry, cell, lib);
}

// A sleeper (width on x, length on z, as the BoxGeometry it replaces) without the face that lies on the bed.
function sleeperBox(lib, cell) {
  const { length, width, height } = TRACK.sleeper;
  const [hx, hz] = [width / 2, length / 2];
  const y0 = TRACK.bedLift, y1 = height + TRACK.bedLift;
  const positions = [], normals = [], indices = [];
  const quad = (corners, normal) => {
    const base = positions.length / 3;
    for (const corner of corners) { positions.push(...corner); normals.push(...normal); }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  quad([[-hx, y1, hz], [hx, y1, hz], [hx, y1, -hz], [-hx, y1, -hz]], [0, 1, 0]);
  quad([[hx, y0, hz], [hx, y1, hz], [-hx, y1, hz], [-hx, y0, hz]], [0, 0, 1]);
  quad([[-hx, y0, -hz], [-hx, y1, -hz], [hx, y1, -hz], [hx, y0, -hz]], [0, 0, -1]);
  quad([[hx, y0, -hz], [hx, y1, -hz], [hx, y1, hz], [hx, y0, hz]], [1, 0, 0]);
  quad([[-hx, y0, hz], [-hx, y1, hz], [-hx, y1, -hz], [-hx, y0, -hz]], [-1, 0, 0]);
  return geometryOf(lib, { positions, normals, indices }, cell);
}

// The far version: the box's top face alone.
function sleeperTop(lib, cell) {
  const { length, width, height } = TRACK.sleeper;
  const [hx, hz, y] = [width / 2, length / 2, height + TRACK.bedLift];
  const positions = [-hx, y, hz, hx, y, hz, hx, y, -hz, -hx, y, -hz];
  const normals = [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0];
  return geometryOf(lib, { positions, normals, indices: [0, 1, 2, 0, 2, 3] }, cell);
}

// Sleepers composed between two checks of the step budget
const SLEEPER_CHUNK = 512;

// Where every sleeper of the chunk lies, square to its track: the instance matrices, shared by the near and the far mesh. A
// generator: it yields once a step is full (zuerich-step-work.js).
function* sleeperMatrixSteps(lib, chunk) {
  const { THREE } = lib;
  const matrices = new THREE.InstancedBufferAttribute(new Float32Array(chunk.spots.length * 16), 16);
  const matrix = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3(1, 1, 1);
  for (let start = 0; start < chunk.spots.length; start += SLEEPER_CHUNK) {
    const end = Math.min(chunk.spots.length, start + SLEEPER_CHUNK);
    for (let index = start; index < end; index++) {
      const spot = chunk.spots[index];
      // the box is long across the track: its local x runs along it. three turns x towards -z, the yaw towards +z
      turn.setFromAxisAngle(up, -spot.yaw);
      matrix.compose(position.set(spot.x, spot.y, spot.z), turn, scale).toArray(matrices.array, index * 16);
    }
    if (spend('sleeper', end - start)) yield;
  }
  return matrices;
}

// Made with no instances and then given the chunk's: three's constructor fills an identity matrix per instance, which the
// matrices replace anyway (3 ms for the HB field's 37 000 near and far sleepers in the browser).
function sleeperMesh(lib, chunk, geometry, material, matrices) {
  const { THREE } = lib;
  const sleepers = new THREE.InstancedMesh(geometry, material, 0);
  sleepers.name = 'rail-sleepers';
  sleepers.receiveShadow = true;
  sleepers.instanceMatrix = matrices;
  sleepers.count = chunk.spots.length;
  sleepers.boundingSphere = new THREE.Sphere(new THREE.Vector3(...chunk.centre), chunk.radius);
  return sleepers;
}

// Each chunk of sleepers twice: { chunk, near, far }, the boxes and their tops. A generator (zuerich-step-work.js).
function* buildSleepers(lib, spots, material, cell) {
  const box = sleeperBox(lib, cell);
  const top = sleeperTop(lib, cell);
  const out = [];
  for (const chunk of yield* chunkSpotSteps(spots)) {
    const matrices = yield* sleeperMatrixSteps(lib, chunk);
    out.push({ chunk, near: sleeperMesh(lib, chunk, box, material, matrices), far: sleeperMesh(lib, chunk, top, material, matrices) });
  }
  return out;
}


// Each chunk of rails twice: { chunk: { centre, radius }, near, far }, the full rails and their heads.
// A generator (#1551): it yields between tracks, triangles and chunks once a step is full (zuerich-step-work.js).
function* buildRails(lib, tracks, material, cell) {
  const parts = { full: [], heads: [] };
  for (const track of tracks) yield* railStripsAndHeadsSteps(track, parts, (points) => spend('railPoint', points));
  const farOf = new Map((yield* chunkSurfaceSteps(parts.heads)).map((chunk) => [chunk.cell, chunk]));
  const out = [];
  for (const chunk of yield* chunkSurfaceSteps(parts.full)) {
    const near = yield* meshSteps(lib, 'rail-rails', chunk, material, cell);
    // three's computeBoundingSphere, in steps
    const { center, radius } = yield* boundingSphereSteps(near.geometry.getAttribute('position').array);
    near.geometry.boundingSphere = new lib.THREE.Sphere(new lib.THREE.Vector3(...center), radius);
    out.push({ chunk: { centre: center, radius }, near, far: yield* meshSteps(lib, 'rail-rails', farOf.get(chunk.cell), material, cell) });
  }
  return out;
}

// Which version of each chunk the eye [x, y, z] gets: the near one within TRACK.detailReach, the far one within `reach`.
function showChunks(chunks, eye, reach) {
  for (const { chunk, near, far } of chunks) {
    near.visible = chunkInReach(chunk, eye, TRACK.detailReach);
    far.visible = !near.visible && chunkInReach(chunk, eye, reach);
  }
}

// #1590: the committed tiles were cut before the tunnels of swissTLM3D were known, so the rail rule (zuerich-rail.js
// tunnelRail) is applied again to the tracks of a loaded tile. A rail bridge is a deck in the open, it is never in a tube.
const inTunnel = (track, tunnels) =>
  track.kind === 'ground' && !!tunnels && tunnels.undergroundShare(track.pts, 'rail') >= TUNNEL_SHARE;

/**
 * The railway of one tile (`tileRail`: one entry of cutRail in zuerich-rail.js, or a whole prepareRail) as a Group. `view` is a
 * WorldView (heightAt, tunnels) and may carry `terrainOrigin` ({ x0, z0 }, the terrain header: the bed's grid is laid on its lines);
 * `materials` the shared cache (get(key, layer, make)); `cell` the tile's cell for the fade; `box` the tile's box: the bed is
 * emitted only for the cells inside it, so the neighbouring tiles' beds join without a gap or an overlap (no box: the whole bed).
 * `group.userData` = { stats: { drawn, bridges, drawnMetres, sleepers, draws, meshes }, update(eye), sleepersNear(x, z, r), sleepersShown() }.
 */
export const buildRailTile = (...args) => finish(railTileSteps(...args));

/** buildRailTile as a generator that yields between bounded steps (#1551: the streamer may stop between them). */
export function* railTileSteps(tileRail, view, materials, cell, box = null, lib = threeLib) {
  const origin = view.terrainOrigin ?? (box && { x0: box.x0, z0: box.z0 });
  if (!origin) throw new Error('buildRailTile needs a box or a view.terrainOrigin to lay the bed on');
  startStep();
  const tracks = [];
  for (const track of tileRail.tracks) {
    if (!inTunnel(track, view.tunnels)) tracks.push(track);
    if (spend('point', 4 * track.pts.length)) yield;
  }
  const spots = [];
  const slabSurface = { positions: [], indices: [] };
  for (const track of tracks) {
    for (const spot of sleeperSpots(track)) spots.push(spot);
    if (spend('point', 2 * track.pts.length)) yield;
    const before = slabSurface.positions.length;
    deckSlabs([track], slabSurface);
    // a raised point's slab is eight offset rows, one vertex each
    if (spend('point', 2 * track.pts.length + (slabSurface.positions.length - before) / 3)) yield;
  }

  const group = new lib.THREE.Group();
  group.name = 'rail';
  const slabs = yield* meshSteps(lib, 'rail-slabs', slabSurface, materials.get('rail/plain', 'detail', () => plainMaterial(lib, SLAB, 0.85)), cell);
  if (slabs) slabs.castShadow = true;
  const sleepers = yield* buildSleepers(lib, spots, materials.get('rail/sleepers', 'detail', () => createSleeperMaterial(lib)), cell);
  const rails = yield* buildRails(lib, tracks, materials.get('rail/rails', 'detail', () => createRailMaterial(lib)), cell);
  const bed = yield* bedSurfaceSteps(tracks, view.heightAt, origin, box);
  const bedMeshes = yield* chunkMeshSteps(lib, 'rail-bed', bed, materials.get('rail/ballast', 'detail', () => createBallastMaterial(lib)), TRACK.bedChunk, cell);
  const versions = (chunks) => chunks.flatMap(({ near, far }) => [near, far]);
  const parts = [
    ...bedMeshes,
    ...versions(sleepers),
    ...versions(rails),
    slabs
  ].filter(Boolean);
  for (const part of parts) part.renderOrder = DRAW_FIRST[part.name];
  if (parts.length > 0) group.add(...parts);   // three logs an error for add() without an object (a tile without rail)

  group.userData = {
    // draws: the most the tile's tracks can take in a frame (every chunk in one of its two versions)
    stats: {
      ...tileRail.stats, sleepers: spots.length, meshes: [...new Set(parts.map((part) => part.name))],
      draws: parts.length - sleepers.length - rails.length
    },
    sleepersNear: (x, z, r) => spots.filter((spot) => Math.hypot(spot.x - x, spot.z - z) <= r).length,
    update: (eye) => {
      showChunks(sleepers, [eye.x, eye.y, eye.z], TRACK.sleeperReach);
      showChunks(rails, [eye.x, eye.y, eye.z], Infinity);
    },
    sleepersShown: () => sleepers.reduce((sum, { chunk, near, far }) => sum + (near.visible || far.visible ? chunk.spots.length : 0), 0)
  };
  return group;
}

// The page's whole-slice rail has no tile fade: its materials come from a plain memo, not the shared cache.
const memoCache = () => {
  const made = new Map();
  return { get: (key, layer, make) => { if (!made.has(key)) made.set(key, make()); return made.get(key); } };
};

/**
 * Draws the whole railway `rail` (prepareRail in zuerich-rail.js) as one tile. Returns `stats` (the counts for `__poc.state().rail`),
 * `sleepersNear(x, z, r)`, the number of sleepers laid within r metres (the test's proof that the HB field is there),
 * `update(eye)`, to call every frame with the camera's position: it shows the sleeper chunks in reach of it, and
 * `sleepersShown()`, the number of sleepers in those chunks.
 */
export function buildRail(scene, rail, terrain) {
  const view = { heightAt: (x, z) => heightAt(terrain, x, z), terrainOrigin: terrain.hdr };
  const group = buildRailTile(rail, view, memoCache(), 0);
  scene.add(group);
  const { stats, ...api } = group.userData;
  const { draws, ...counts } = stats;
  return { group, stats: { ...counts, drawCalls: draws }, ...api };
}
