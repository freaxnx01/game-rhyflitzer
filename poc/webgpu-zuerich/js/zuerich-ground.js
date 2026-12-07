// PoC Zürich (#1485), copied from poc/webgpu-sisseln/: the ground of the slice -- the terrain mesh with the farmland and forest colours painted into
// its vertices, the Rhine and the village ponds, and the streams.
import * as THREE from 'three/webgpu';
import { makeGrid, gridAdd, gridQuery, FIELD_KINDS } from '../../../world.js';
import { heightAt, roadRibbon, pointInRing } from './zuerich-geom.js';
import { capGeometry, mergeGeometries, outwardRing } from './zuerich-mesh.js';
import { buildPavementIndex, isPaved } from './zuerich-pavement.js';
import { createTerrainMaterial, createWaterMaterial } from './zuerich-materials.js';

// One terrain vertex every 8 m (the Zürich terrain.mmh has a 4 m step), so the mesh resolves everything the data holds.
const TERRAIN_STEP = 8;

const GRASS = new THREE.Color(0x6d8a46);
const FOREST_FLOOR = new THREE.Color(0x3c4b2a);
// #1494: grey cobble and asphalt around buildings and streets, a little different at every vertex
const PAVEMENT = new THREE.Color(0x908e8a);
const PAVEMENT_VARIATION = 0.12;

// A fixed pseudo-random 0..1 per ground point, so the pavement tone does not change between loads.
const pavementNoise = (x, z) => {
  const n = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return n - Math.floor(n);
};

function ringBounds(ring) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of ring) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  return { minX, maxX, minZ, maxZ };
}

// A spatial index of coloured rings, so colouring a vertex only tests the parcels that can possibly contain it.
function indexRings(items, colorOf) {
  const grid = makeGrid(64);
  for (const item of items) {
    const bounds = ringBounds(item.ring);
    gridAdd(grid, bounds.minX, bounds.minZ, bounds.maxX, bounds.maxZ, { ring: item.ring, color: colorOf(item) });
  }
  return grid;
}

function colourAt(grid, x, z, fallback) {
  for (const parcel of gridQuery(grid, x, z, 0)) {
    if (pointInRing(x, z, parcel.ring)) return parcel.color;
  }
  return fallback;
}

const cropColour = (field) => new THREE.Color((FIELD_KINDS[field.kind] || FIELD_KINDS.meadow).color);

/** The terrain over `box`, with the field and forest colours baked into its vertex colours. */
function buildTerrain(slice, terrain, box) {
  const width = box.x1 - box.x0;
  const depth = box.z1 - box.z0;
  const columns = Math.round(width / TERRAIN_STEP);
  const rows = Math.round(depth / TERRAIN_STEP);

  const geometry = new THREE.PlaneGeometry(width, depth, columns, rows);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(box.x0 + width / 2, 0, box.z0 + depth / 2);

  const pavement = buildPavementIndex(slice.buildings, slice.roads);
  const fields = indexRings(slice.fields, cropColour);
  const forests = indexRings(slice.forests, () => FOREST_FLOOR);

  const position = geometry.attributes.position;
  const colors = new Float32Array(position.count * 3);
  const paved = new Float32Array(position.count);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const z = position.getZ(i);
    position.setY(i, heightAt(terrain, x, z));
    const forest = colourAt(forests, x, z, null);
    const isStreet = !forest && isPaved(pavement, x, z);
    const shade = forest || (isStreet ? PAVEMENT : colourAt(fields, x, z, GRASS));
    const tone = isStreet ? 1 + (pavementNoise(x, z) - 0.5) * PAVEMENT_VARIATION : 1;
    colors[i * 3] = shade.r * tone;
    colors[i * 3 + 1] = shade.g * tone;
    colors[i * 3 + 2] = shade.b * tone;
    paved[i] = isStreet ? 1 : 0;
  }
  geometry.setAttribute('paved', new THREE.BufferAttribute(paved, 1));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();

  const mesh = new THREE.Mesh(geometry, createTerrainMaterial());
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return mesh;
}

/** The water bodies: flat surfaces at their own `level`, which is what makes the Rhine sit in its valley. */
function buildWater(slice, material) {
  const geometries = [];
  for (const body of slice.water) {
    for (const ring of body.rings) geometries.push(capGeometry(outwardRing(ring), body.level));
  }
  if (geometries.length === 0) return null;
  const mesh = new THREE.Mesh(mergeGeometries(geometries), material);
  mesh.receiveShadow = true;
  mesh.name = 'water';
  return mesh;
}

/** Streams as narrow ribbons following the terrain, drawn with the same water material. */
function buildStreams(slice, terrain, material) {
  const geometries = [];
  for (const stream of slice.streams) {
    const ribbon = roadRibbon(stream.pts, Math.max(stream.w || 2, 1.5));
    if (ribbon.indices.length === 0) continue;
    for (let i = 0; i < ribbon.positions.length; i += 3) {
      ribbon.positions[i + 1] = heightAt(terrain, ribbon.positions[i], ribbon.positions[i + 2]) + 0.03;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(ribbon.positions, 3));
    geometry.setIndex(new THREE.BufferAttribute(ribbon.indices, 1));
    geometry.computeVertexNormals();
    geometries.push(geometry);
  }
  if (geometries.length === 0) return null;
  const mesh = new THREE.Mesh(mergeGeometries(geometries), material);
  mesh.name = 'streams';
  return mesh;
}

/** Terrain, water and streams, added to the scene. */
export function buildGround(scene, slice, terrain, box) {
  const waterMaterial = createWaterMaterial();
  const terrainMesh = buildTerrain(slice, terrain, box);
  const water = buildWater(slice, waterMaterial);
  const streams = buildStreams(slice, terrain, waterMaterial);

  scene.add(terrainMesh);
  if (water) scene.add(water);
  if (streams) scene.add(streams);
  return { terrainMesh, water, streams };
}
