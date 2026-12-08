// PoC Sisseln (#987): the OSM roads of the slice as one wet-capable asphalt ribbon, plus the street lamps along
// them -- every lamp glows, but only the handful nearest the car cast real light.
import * as THREE from 'three/webgpu';
import { heightAt, roadRibbon, lampSpots, pickLampLights } from './zuerich-geom.js';
import { profileAlong } from './zuerich-bridges.js';
import { mergeGeometries, capGeometry } from './zuerich-mesh.js';
import { createRoadSurfaceMaterial, createLampGlobeMaterial, createStructureMaterial } from './zuerich-materials.js';

// Roads sit a few centimetres over the terrain so the ground cannot poke through them on a slope.
const ROAD_LIFT = 0.06;
const LAMP_SPACING = 30;
const LAMP_HEIGHT = 7.2;
const LAMP_CAP = 1600;
// The clustered lighting path can afford this many shadowless point lights; the rest of the lamps glow only.
const LAMP_LIGHTS = 16;
const LAMP_LIGHT_INTENSITY = 420;
const LAMP_LIGHT_DISTANCE = 42;
// Moving 16 lights every frame is wasted work: the car covers under 13 m in half a second at top speed.
const LAMP_REFRESH_SECONDS = 0.5;

// The ribbon of a bridge follows its deck profile (the uv's v is the arc length along it); any other road lies on the terrain.
function liftRibbon(ribbon, piece, terrain) {
  for (let v = 0; v < ribbon.positions.length / 3; v++) {
    const i = v * 3;
    const ground = piece
      ? profileAlong(piece, ribbon.uvs[v * 2 + 1])
      : heightAt(terrain, ribbon.positions[i], ribbon.positions[i + 2]);
    ribbon.positions[i + 1] = ground + ROAD_LIFT;
  }
}

// #1545: a square over the water (the Rathausbrücke) is paved all over at its deck height, not drawn as a ribbon on its outline.
function deckAreaSurface(area) {
  const geometry = capGeometry(area.ring, 0);
  const position = geometry.attributes.position;
  for (let v = 0; v < position.count; v++) position.setY(v, area.heightAt(position.getX(v), position.getZ(v)) + ROAD_LIFT);
  geometry.computeVertexNormals();
  return geometry;
}

function buildRoadSurface(roads, terrain, bridges) {
  const geometries = [];
  for (const road of roads) {
    const area = bridges.areaFor(road);
    if (area) {
      geometries.push(deckAreaSurface(area));
      continue;
    }
    const piece = bridges.pieceFor(road);
    const ribbon = roadRibbon(piece ? piece.pts : road.pts, Math.max(road.w || 4, 2.5));
    if (ribbon.indices.length === 0) continue;
    liftRibbon(ribbon, piece, terrain);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(ribbon.positions, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(ribbon.uvs, 2));
    geometry.setIndex(new THREE.BufferAttribute(ribbon.indices, 1));
    geometry.computeVertexNormals();
    geometries.push(geometry);
  }
  if (geometries.length === 0) return null;
  const mesh = new THREE.Mesh(mergeGeometries(geometries), createRoadSurfaceMaterial());
  mesh.receiveShadow = true;
  mesh.name = 'roads';
  return mesh;
}

function placeInstance(mesh, index, x, y, z) {
  const matrix = new THREE.Matrix4().makeTranslation(x, y, z);
  mesh.setMatrixAt(index, matrix);
}

/** One instanced post and one instanced head for every lamp in the slice. */
function buildLampPosts(spots, groundAt) {
  const group = new THREE.Group();
  group.name = 'lamps';

  const postGeometry = new THREE.CylinderGeometry(0.09, 0.13, LAMP_HEIGHT, 6);
  postGeometry.translate(0, LAMP_HEIGHT / 2, 0);
  const posts = new THREE.InstancedMesh(postGeometry, createStructureMaterial(0x6f757b, 0.55), spots.length);
  posts.castShadow = true;

  const headGeometry = new THREE.BoxGeometry(0.58, 0.18, 0.3);
  headGeometry.translate(0, LAMP_HEIGHT, 0);
  const heads = new THREE.InstancedMesh(headGeometry, createLampGlobeMaterial(), spots.length);

  spots.forEach((spot, index) => {
    const ground = groundAt(spot.x, spot.z);
    spot.y = ground + LAMP_HEIGHT;
    placeInstance(posts, index, spot.x, ground, spot.z);
    placeInstance(heads, index, spot.x, ground, spot.z);
  });
  posts.instanceMatrix.needsUpdate = true;
  heads.instanceMatrix.needsUpdate = true;

  group.add(posts, heads);
  return group;
}

/**
 * The real lamp lights. They are created once and re-placed around the focus point, so the frame rate holds along
 * a long lit road: the cost is a fixed 16 lights however many lamp posts the slice has.
 */
function createLampLights(scene) {
  const lights = [];
  for (let i = 0; i < LAMP_LIGHTS; i++) {
    const light = new THREE.PointLight(0xffd9a8, 0, LAMP_LIGHT_DISTANCE, 2);
    light.visible = false;
    scene.add(light);
    lights.push(light);
  }
  return lights;
}

// Lamps on a bridge stand on its parapet line, on the deck; the pseudo road is as wide as the lamp offset puts them there.
const LAMP_OFFSET_ROOM = 2 * 1.2;

function lampRoads(roads, bridges) {
  return roads.filter((road) => !bridges.areaFor(road)).map((road) => {
    const piece = bridges.pieceFor(road);
    return piece ? { ...road, pts: piece.pts, w: Math.max(road.w - LAMP_OFFSET_ROOM, 0) } : road;
  });
}

export function buildRoads(scene, slice, terrain, bridges) {
  const surface = buildRoadSurface(slice.roads, terrain, bridges);
  if (surface) scene.add(surface);

  const spots = lampSpots(lampRoads(slice.roads, bridges), LAMP_SPACING).slice(0, LAMP_CAP);
  const posts = spots.length > 0
    ? buildLampPosts(spots, (x, z) => bridges.surfaceAt(x, z) ?? heightAt(terrain, x, z))
    : null;
  if (posts) scene.add(posts);

  const lights = createLampLights(scene);
  let litAt = -Infinity;
  let lampsOn = false;

  return {
    surface,
    posts,
    lampCount: spots.length,
    setNight(isNight) {
      lampsOn = isNight;
      litAt = -Infinity; // re-place at once, rather than at the next refresh
    },
    update(elapsed, focus) {
      if (elapsed - litAt < LAMP_REFRESH_SECONDS) return;
      litAt = elapsed;
      const nearest = lampsOn ? pickLampLights(spots, focus.x, focus.z, LAMP_LIGHTS) : [];
      lights.forEach((light, index) => {
        const spot = nearest[index];
        light.visible = Boolean(spot);
        light.intensity = spot ? LAMP_LIGHT_INTENSITY : 0;
        if (spot) light.position.set(spot.x, spot.y, spot.z);
      });
    }
  };
}
