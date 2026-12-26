// PoC Sisseln (#987): the OSM roads as one wet-capable asphalt ribbon, plus the street lamps along them -- every lamp glows,
// but only the handful nearest the car cast real light. #1551: buildRoadTile builds one tile's roads and lamps (materials from
// the shared cache, every geometry stamped with the tile's cell); buildRoads keeps the whole-slice page and its lamp lights.
// three.js is not installed in node: the node tests inject fakes through the trailing `lib`.
import { threeLib, addTileCell, nullInNode } from './zuerich-tile-fade.js';
import { heightAt, roadRibbon, lampSpots, pickLampLights, lampRoads, LAMP_SPACING } from './zuerich-geom.js';
import { profileAlong } from './zuerich-bridges.js';
import { emptySurface, appendSurface, capSurface, surfaceGeometrySteps, finish } from './zuerich-surface.js';
import { spend, startStep } from './zuerich-step-work.js';
import { memoCache } from './zuerich-ground.js';

const city = await import('./zuerich-materials.js').catch(nullInNode);

// Roads sit a few centimetres over the terrain so the ground cannot poke through them on a slope.
export const ROAD_LIFT = 0.06;
const LAMP_HEIGHT = 7.2;
const LAMP_CAP = 1600;
// The clustered lighting path can afford this many shadowless point lights; the rest of the lamps glow only.
const LAMP_LIGHTS = 16;
const LAMP_LIGHT_INTENSITY = 420;
const LAMP_LIGHT_DISTANCE = 42;
// Moving 16 lights every frame is wasted work: the car covers under 13 m in half a second at top speed.
const LAMP_REFRESH_SECONDS = 0.5;

// The ribbon of a bridge follows its deck profile (the uv's v is the arc length along it); any other road lies on the ground.
function liftRibbon(ribbon, piece, groundAt) {
  for (let v = 0; v < ribbon.positions.length / 3; v++) {
    const i = v * 3;
    const ground = piece
      ? profileAlong(piece, ribbon.uvs[v * 2 + 1])
      : groundAt(ribbon.positions[i], ribbon.positions[i + 2]);
    ribbon.positions[i + 1] = ground + ROAD_LIFT;
  }
}

/**
 * The road surface of `roads` as one plain surface ({ positions, uvs, indices }, zuerich-surface.js): a ribbon per road on
 * `groundAt` or on its bridge deck (`bridges.pieceFor`); #1545: a square over the water (the Rathausbrücke, `bridges.areaFor`)
 * is paved all over at its deck height, not drawn as a ribbon on its outline. A generator: it yields between roads once a step
 * is full (zuerich-step-work.js: a road's vertices count as ground samples). #1719: a road whose `origId` is in
 * `hidden` is left out entirely -- the outline ribbon of a square, or a path drawn as its paving instead.
 */
export function* roadSurfaceSteps(roads, groundAt, bridges, lib = threeLib, hidden = new Set()) {
  const surface = emptySurface();
  for (const road of roads) {
    if (hidden.has(road.origId)) continue;
    const before = surface.positions.length;
    addRoad(surface, road, groundAt, bridges, lib);
    if (spend('sample', (surface.positions.length - before) / 3)) yield;
  }
  return surface;
}

function addRoad(surface, road, groundAt, bridges, lib) {
  const area = bridges.areaFor(road);
  if (area) {
    appendSurface(surface, capSurface(area.ring, (x, z) => area.heightAt(x, z) + ROAD_LIFT, lib));
    return;
  }
  const piece = bridges.pieceFor(road);
  const ribbon = roadRibbon(piece ? piece.pts : road.pts, Math.max(road.w || 4, 2.5));
  if (ribbon.indices.length === 0) return;
  liftRibbon(ribbon, piece, groundAt);
  appendSurface(surface, ribbon);
}

export const roadSurface = (roads, groundAt, bridges, lib = threeLib, hidden = new Set()) =>
  finish(roadSurfaceSteps(roads, groundAt, bridges, lib, hidden));

function* roadMeshSteps(surface, material, cell, lib) {
  const geometry = yield* surfaceGeometrySteps(surface, cell, lib);
  if (!geometry) return null;
  const mesh = new lib.THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.name = 'roads';
  return mesh;
}

// One translation matrix per spot (column-major, as three stores instance matrices).
function lampMatrices(spots, lib) {
  const array = new Float32Array(spots.length * 16);
  spots.forEach((spot, index) => {
    array.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, spot.x, spot.ground, spot.z, 1], index * 16);
  });
  return new lib.THREE.InstancedBufferAttribute(array, 16);
}

function lampMesh(name, geometry, material, spots, lib) {
  const mesh = new lib.THREE.InstancedMesh(geometry, material, spots.length);
  mesh.instanceMatrix = lampMatrices(spots, lib);
  mesh.name = name;
  return mesh;
}

/** One instanced post and one instanced head for every spot (spot.y is set to the head's height). Null without spots. */
function buildLampPosts(spots, groundAt, materials, cell, lib) {
  if (spots.length === 0) return null;
  const { THREE } = lib;
  for (const spot of spots) {
    spot.ground = groundAt(spot.x, spot.z);
    spot.y = spot.ground + LAMP_HEIGHT;
  }
  const postGeometry = new THREE.CylinderGeometry(0.09, 0.13, LAMP_HEIGHT, 6).translate(0, LAMP_HEIGHT / 2, 0);
  const headGeometry = new THREE.BoxGeometry(0.58, 0.18, 0.3).translate(0, LAMP_HEIGHT, 0);
  if (cell !== null) {
    addTileCell(postGeometry, cell, lib);
    addTileCell(headGeometry, cell, lib);
  }
  const posts = lampMesh('lamp-posts', postGeometry, materials.get('lamp/post', 'detail', () => city.createStructureMaterial(0x6f757b, 0.55)), spots, lib);
  posts.castShadow = true;
  const heads = lampMesh('lamp-heads', headGeometry, materials.get('lamp/globe', 'detail', () => city.createLampGlobeMaterial()), spots, lib);

  const group = new THREE.Group();
  group.name = 'lamps';
  group.add(posts, heads);
  return group;
}

/**
 * The roads of one tile (or of the whole slice): { surface (the `roads` mesh, or null), lamps (a group, or null), spots (the lamp
 * spots with their y), ribbon (the plain surface the mesh was made from: the markings lie on it, #1902) }. `groundAt` is the ground under a road, `bridges` answers pieceFor/areaFor/surfaceAt; materials `roadSurface`,
 * `lamp/post` and `lamp/globe` (layer detail) come from `materials`; `cell` stamps every geometry (null: none). #2057:
 * `nearRoads(x, z)` gives the roads lampSpots drops spots on a ribbon against (the roads stage passes the view's
 * roadsNear: a tile's own roads are cut at its box, so the neighbour's road at an edge is only reachable through the
 * view). #1719: `hidden` (a Set of `origId`s, the squares stage's `tile.data.squareRoads`) leaves out a square's
 * outline ribbon and the lamps that would have stood along it. A generator that yields between bounded steps
 * (roadTileSteps); buildRoadTile runs it to the end.
 */
export function* roadTileSteps(roads, groundAt, bridges, materials, cell, lib = threeLib, nearRoads, hidden = new Set()) {
  startStep();
  const material = materials.get('roadSurface', 'detail', () => city.createRoadSurfaceMaterial());
  const ribbon = yield* roadSurfaceSteps(roads, groundAt, bridges, lib, hidden);
  const surface = yield* roadMeshSteps(ribbon, material, cell, lib);
  yield;
  const visible = roads.filter((road) => !hidden.has(road.origId));
  const spots = lampSpots(lampRoads(visible, bridges), LAMP_SPACING, nearRoads).slice(0, LAMP_CAP);
  const lampGround = (x, z) => bridges.surfaceAt(x, z) ?? groundAt(x, z);
  const lamps = buildLampPosts(spots, lampGround, materials, cell, lib);
  return { surface, lamps, spots, ribbon };
}

export const buildRoadTile = (...args) => finish(roadTileSteps(...args));

/**
 * The real lamp lights. They are created once and re-placed around the focus point, so the frame rate holds along
 * a long lit road: the cost is a fixed 16 lights however many lamp posts are loaded. #1551: `update(elapsed, focus, spotsOf)`
 * picks the 16 nearest of `spotsOf()` (the lamp spots of the loaded tiles, or the slice's), asked only when it re-places them.
 */
export function createLampLights(scene) {
  const lights = [];
  for (let i = 0; i < LAMP_LIGHTS; i++) {
    const light = new threeLib.THREE.PointLight(0xffd9a8, 0, LAMP_LIGHT_DISTANCE, 2);
    light.visible = false;
    scene.add(light);
    lights.push(light);
  }
  let litAt = -Infinity;
  let lampsOn = false;
  return {
    setNight(isNight) {
      lampsOn = isNight;
      litAt = -Infinity; // re-place at once, rather than at the next refresh
    },
    update(elapsed, focus, spotsOf) {
      if (elapsed - litAt < LAMP_REFRESH_SECONDS) return;
      litAt = elapsed;
      const nearest = lampsOn ? pickLampLights(spotsOf(), focus.x, focus.z, LAMP_LIGHTS) : [];
      lights.forEach((light, index) => {
        const spot = nearest[index];
        light.visible = Boolean(spot);
        light.intensity = spot ? LAMP_LIGHT_INTENSITY : 0;
        if (spot) light.position.set(spot.x, spot.y, spot.z);
      });
    }
  };
}

export function buildRoads(scene, slice, terrain, bridges) {
  const { surface, lamps: posts, spots } = buildRoadTile(slice.roads, (x, z) => heightAt(terrain, x, z), bridges, memoCache(), null);
  if (surface) scene.add(surface);
  if (posts) scene.add(posts);
  const lights = createLampLights(scene);
  return {
    surface,
    posts,
    lampCount: spots.length,
    setNight: lights.setNight,
    update: (elapsed, focus) => lights.update(elapsed, focus, () => spots)
  };
}
