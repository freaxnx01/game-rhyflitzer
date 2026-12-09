// PoC Zürich (#1485), copied from poc/webgpu-sisseln/: the ground -- the terrain mesh with the farmland and forest colours painted
// into its vertices, the water bodies and the streams. #1551: the terrain is built per tile (buildTerrainTile, with skirts), the
// water and the streams once for the whole frame (buildGlobalWater); buildGround keeps the whole-slice page as it was.
// Materials come from the shared cache. three.js is not installed in node: the node tests inject fakes through the trailing `lib`.
import { threeLib, nullInNode } from './zuerich-tile-fade.js';
import { makeGrid, gridAdd, gridQuery, FIELD_KINDS } from '../../../world.js';
import { heightAt, roadRibbon, pointInRing } from './zuerich-geom.js';
import { buildPavementIndex, isPaved, PAVE_RADIUS } from './zuerich-pavement.js';
import { buildParkIndex, parkGroundAt } from './zuerich-parks.js';
import { terrainSurface, withSkirts } from './zuerich-terrain.js';
import { emptySurface, appendSurface, capSurface, surfaceGeometry } from './zuerich-surface.js';

const city = await import('./zuerich-materials.js').catch(nullInNode);

/** A colour as three.js's Color(hex) holds it: the sRGB hex converted to linear (three's colour management). */
export function linearColour(hex) {
  const value = typeof hex === 'string' ? parseInt(hex.replace('#', ''), 16) : hex;
  const linear = (c) => (c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4));
  return { r: linear(((value >> 16) & 255) / 255), g: linear(((value >> 8) & 255) / 255), b: linear((value & 255) / 255) };
}

export const GRASS = linearColour(0x6d8a46);
export const FOREST_FLOOR = linearColour(0x3c4b2a);
// #1494: grey cobble and asphalt around buildings and streets, a little different at every vertex
export const PAVEMENT = linearColour(0x908e8a);
const PAVEMENT_VARIATION = 0.12;
// #1555: OSM parks and squares -- a lawn a little greener than the open grass, and a gravel square's sand
const PARK_GROUND = { grass: linearColour(0x5f8a3c), gravel: linearColour(0xb3a58a) };
const STREAM_LIFT = 0.03;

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

/** A spatial index of coloured rings, so colouring a vertex only tests the parcels that can possibly contain it. */
export function indexRings(items, colorOf) {
  const grid = makeGrid(64);
  for (const item of items) {
    const bounds = ringBounds(item.ring);
    gridAdd(grid, bounds.minX, bounds.minZ, bounds.maxX, bounds.maxZ, { ring: item.ring, color: colorOf(item) });
  }
  return grid;
}

export function colourAt(grid, x, z, fallback) {
  for (const parcel of gridQuery(grid, x, z, 0)) {
    if (pointInRing(x, z, parcel.ring)) return parcel.color;
  }
  return fallback;
}

const CROP_COLOURS = Object.fromEntries(Object.entries(FIELD_KINDS).map(([kind, { color }]) => [kind, linearColour(color)]));
const cropColour = (field) => CROP_COLOURS[field.kind] || CROP_COLOURS.meadow;

/**
 * The vertex colours of the ground at `positions` (x, y, z per vertex): forest floor, park ground, pavement (around `buildings`,
 * `roads` and `railLines`, #1553: the ground along the tracks is yard, not meadow), crop colour, else grass. Returns
 * { colors (rgb per vertex), paved (1 where the ground is paved: it darkens when wet) }.
 */
export function groundColours(positions, { buildings = [], roads = [], railLines = [], forests = [], fields = [], parks = [] }) {
  const pavement = buildPavementIndex(buildings, [...roads, ...railLines]);
  const fieldIndex = indexRings(fields, cropColour);
  const forestIndex = indexRings(forests, () => FOREST_FLOOR);
  const parkIndex = buildParkIndex(parks);

  const count = positions.length / 3;
  const colors = new Float32Array(count * 3);
  const paved = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const x = positions[i * 3];
    const z = positions[i * 3 + 2];
    const forest = colourAt(forestIndex, x, z, null);
    const park = forest ? null : parkGroundAt(parkIndex, x, z);
    const isStreet = !forest && (park ? park === 'paved' : isPaved(pavement, x, z));
    const shade = forest || PARK_GROUND[park] || (isStreet ? PAVEMENT : colourAt(fieldIndex, x, z, GRASS));
    const tone = isStreet ? 1 + (pavementNoise(x, z) - 0.5) * PAVEMENT_VARIATION : 1;
    colors[i * 3] = shade.r * tone;
    colors[i * 3 + 1] = shade.g * tone;
    colors[i * 3 + 2] = shade.b * tone;
    paved[i] = isStreet ? 1 : 0;
  }
  return { colors, paved };
}

/** A ground mesh of `surface` in `colours` ({ colors, paved }), named `name`, receiving shadows. */
export function groundMesh(surface, colours, material, cell, name, lib = threeLib) {
  const geometry = surfaceGeometry(surface, cell, lib, { color: [colours.colors, 3], paved: [colours.paved, 1] });
  const mesh = new lib.THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.name = name;
  return mesh;
}

export const createTerrainMaterial = () => city.createTerrainMaterial();

// What paves a tile's ground: its own buildings and roads, and those of the loaded tiles within PAVE_RADIUS of its box, so the
// pavement runs on across the tile edge (a building just over the edge paves this side too).
function pavementSources(tile, view) {
  const { box, data } = tile;
  if (!view.buildingsNear) return { buildings: data.buildings, roads: data.roads };
  const [cx, cz] = [(box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2];
  const reach = Math.hypot(box.x1 - box.x0, box.z1 - box.z0) / 2 + PAVE_RADIUS;
  return {
    buildings: [...new Set([...data.buildings, ...view.buildingsNear(cx, cz, reach)])],
    roads: [...new Set([...data.roads, ...view.roadsNear(cx, cz, reach)])]
  };
}

/**
 * The terrain of one tile (a TileRecord, zuerich-tiled-world.js): its 4 m heights over its box with skirts `data.skirt` deep,
 * coloured from its forests, fields, parks and pavement. One mesh, material `terrain` (layer detail), stamped with the tile's cell.
 */
export function buildTerrainTile(tile, view, materials, lib = threeLib) {
  const surface = terrainSurface(tile.heights, tile.box);
  const skirted = withSkirts(surface, surface.xs.length, surface.zs.length, tile.data.skirt);
  const colours = groundColours(skirted.positions, {
    ...pavementSources(tile, view),
    railLines: tile.data.rail?.lines ?? [],
    forests: tile.data.forests,
    fields: tile.data.fields,
    parks: tile.data.parks
  });
  return groundMesh(skirted, colours, materials.get('terrain', 'detail', createTerrainMaterial), tile.cell, 'terrain', lib);
}

/** The water bodies: flat surfaces at their own `level`, which is what makes the Limmat sit in its valley. */
function waterMesh(water, material, lib) {
  const surface = emptySurface();
  for (const body of water) {
    for (const ring of body.rings) appendSurface(surface, capSurface(ring, () => body.level, lib));
  }
  const geometry = surfaceGeometry(surface, null, lib);
  if (!geometry) return null;
  const mesh = new lib.THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.name = 'water';
  return mesh;
}

/** Streams as narrow ribbons following the ground (`groundAt`), drawn with the water material. */
function streamMesh(streams, groundAt, material, lib) {
  const surface = emptySurface();
  for (const stream of streams) {
    const ribbon = roadRibbon(stream.pts, Math.max(stream.w || 2, 1.5));
    if (ribbon.indices.length === 0) continue;
    for (let i = 0; i < ribbon.positions.length; i += 3) {
      ribbon.positions[i + 1] = groundAt(ribbon.positions[i], ribbon.positions[i + 2]) + STREAM_LIFT;
    }
    appendSurface(surface, ribbon);
  }
  const geometry = surfaceGeometry(surface, null, lib);
  if (!geometry) return null;
  const mesh = new lib.THREE.Mesh(geometry, material);
  mesh.name = 'streams';
  return mesh;
}

/**
 * The water of the whole frame (`global`: { water, streams }), always drawn: one group with the `water` surface and the
 * `streams`, which follow `groundAt` (the view's heightAt). Materials `water` and `stream`, not faded (layer null).
 */
export function buildGlobalWater(global, materials, groundAt, lib = threeLib) {
  const group = new lib.THREE.Group();
  group.name = 'global-water';
  const water = waterMesh(global.water || [], materials.get('water', null, () => city.createWaterMaterial()), lib);
  const streams = streamMesh(global.streams || [], groundAt, materials.get('stream', null, () => city.createWaterMaterial()), lib);
  for (const mesh of [water, streams]) if (mesh) group.add(mesh);
  return group;
}

/** The page's whole slice has no tile fade: its materials come from a plain memo, not the shared cache. */
export const memoCache = () => {
  const made = new Map();
  return { get: (key, layer, make) => { if (!made.has(key)) made.set(key, make()); return made.get(key); } };
};

/** Terrain, water and streams of the whole slice, added to the scene. */
export function buildGround(scene, slice, terrain, box) {
  const materials = memoCache();
  const surface = terrainSurface(terrain, box);
  const colours = groundColours(surface.positions, { ...slice, railLines: slice.rail?.lines ?? [], parks: slice.parks || [] });
  const terrainMesh = groundMesh(surface, colours, materials.get('terrain', 'detail', createTerrainMaterial), null, 'terrain');
  const water = buildGlobalWater(slice, materials, (x, z) => heightAt(terrain, x, z));
  scene.add(terrainMesh, water);
  return { terrainMesh, water };
}
