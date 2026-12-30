// PoC Zürich (#1485), copied from poc/webgpu-sisseln/: the ground -- the terrain mesh with the farmland and forest colours painted
// into its vertices, the water bodies and the streams. #1551: the terrain is built per tile (buildTerrainTile, with skirts), the
// water and the streams once for the whole frame (buildGlobalWater); buildGround keeps the whole-slice page as it was.
// Materials come from the shared cache. three.js is not installed in node: the node tests inject fakes through the trailing `lib`.
import { threeLib, nullInNode } from './zuerich-tile-fade.js';
import { makeGrid, gridAdd, FIELD_KINDS } from '../../../world.js';
import { heightAt, roadRibbon, pointInRing, gridCellItems, ringWork } from './zuerich-geom.js';
import { emptyPavementIndex, addPavementLine, isPaved } from './zuerich-pavement.js';
import { parkIndexSteps, parkGroundAt } from './zuerich-parks.js';
import { terrainSurface, terrainSurfaceSteps, withSkirts, frameEdgeSkirts } from './zuerich-terrain.js';
import { emptySurface, appendSurface, capSurface, surfaceGeometry, surfaceGeometrySteps, surfaceArraySteps, geometryOfArrays, finish } from './zuerich-surface.js';
import { spend, spendPair, startStep } from './zuerich-step-work.js';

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
// #1551: a tile's colouring runs in steps bounded by zuerich-step-work.js (the pavement lines and the rings of the indexes by their
// points, the colours by their vertices and the ring edges they test), so the streamer can stop between them and keep to its few
// milliseconds per frame.
const takeRingEdges = () => {
  const edges = ringWork.edges;
  ringWork.edges = 0;
  return edges;
};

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
    gridAdd(grid, bounds.minX, bounds.minZ, bounds.maxX, bounds.maxZ, { ring: item.ring, color: colorOf(item), ...bounds });
  }
  return grid;
}

/** indexRings as a generator that yields once a step is full (a ring's points are the unit), returning the grid. */
export function* indexRingsSteps(items, colorOf) {
  const grid = makeGrid(64);
  for (const item of items) {
    const bounds = ringBounds(item.ring);
    gridAdd(grid, bounds.minX, bounds.minZ, bounds.maxX, bounds.maxZ, { ring: item.ring, color: colorOf(item), ...bounds });
    if (spend('point', item.ring.length)) yield;
  }
  return grid;
}

export function colourAt(grid, x, z, fallback) {
  const parcels = gridCellItems(grid, x, z);
  for (let k = 0; k < parcels.length; k++) {   // indexed: for-of made an iterator result per item in cold code (per ground vertex)
    const parcel = parcels[k];
    if (x < parcel.minX || x > parcel.maxX || z < parcel.minZ || z > parcel.maxZ) continue;   // the cell reaches past the ring's box
    if (pointInRing(x, z, parcel.ring)) return parcel.color;
  }
  return fallback;
}

const CROP_COLOURS = Object.fromEntries(Object.entries(FIELD_KINDS).map(([kind, { color }]) => [kind, linearColour(color)]));
const cropColour = (field) => CROP_COLOURS[field.kind] || CROP_COLOURS.meadow;

/**
 * The vertex colours of the ground at `positions` (x, y, z per vertex): forest floor, park ground, pavement (around `buildings`,
 * `roads`, `railLines` and the plain polylines `paving`; #1553: the ground along the tracks is yard, not meadow), crop colour,
 * else grass. A generator that yields between bounded steps and returns { colors (rgb per vertex), paved (1 where the ground is
 * paved: it darkens when wet) }.
 */
export function* groundColourSteps(positions, { buildings = [], roads = [], railLines = [], paving = [], forests = [], fields = [], parks = [] }) {
  ringWork.edges = 0;   // edges tested by anything before (scattering trees) are not this colouring's work
  const pavement = emptyPavementIndex();
  const lines = [
    ...buildings.map((building) => [building.ring, true]),
    ...[...roads, ...railLines].map((line) => [line.pts, false]),
    ...paving.map((pts) => [pts, false])
  ];
  for (const [points, closed] of lines) {
    addPavementLine(pavement, points, closed);
    if (spend('point', points.length)) yield;
  }
  const fieldIndex = yield* indexRingsSteps(fields, cropColour);
  const forestIndex = yield* indexRingsSteps(forests, () => FOREST_FLOOR);
  const parkIndex = yield* parkIndexSteps(parks);
  yield;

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
    // a vertex inside a big ring tests every edge of it: the ring edges tested count as well as the vertices
    if (spendPair('colour', 1, 'edge', takeRingEdges())) yield;
  }
  return { colors, paved };
}

export const groundColours = (positions, sources) => finish(groundColourSteps(positions, sources));

/** A ground mesh of `surface` in `colours` ({ colors, paved, aerial? }), named `name`, receiving shadows; a generator
 * (its normals run in steps). #2445: `aerial` (the coarse ground's per-vertex gnd weight) becomes the aerialWeight
 * attribute the coarse material reads. */
export function* groundMeshSteps(surface, colours, material, cell, name, lib = threeLib) {
  const attributes = { color: [colours.colors, 3], paved: [colours.paved, 1] };
  if (colours.aerial) attributes.aerialWeight = [colours.aerial, 1];
  const geometry = yield* surfaceGeometrySteps(surface, cell, lib, attributes);
  const mesh = new lib.THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.name = name;
  return mesh;
}

export const groundMesh = (...args) => finish(groundMeshSteps(...args));

// #2445: `grid` (which tile box the aerial map's UV spans) defaults to the Zürich frame in zuerich-materials.js.
export const createTerrainMaterial = (grid) => city.createTerrainMaterial(grid);

/**
 * The terrain of one tile (a TileRecord, zuerich-tiled-world.js): its 4 m heights over its box with skirts `data.skirt` deep,
 * coloured from its own file alone (its buildings and `data.ground`: the paving polylines and the forest, field and park rings
 * that reach past its box, zuerich-tile-cut.js), so its edge matches the neighbour's whatever is loaded. One mesh, material
 * `terrain` (layer detail), stamped with the tile's cell. `cut` (#1590/#1940, the tunnel index) opens the ground over a tunnel.
 * #1657: with `frame` (the view's box), the edges lying on the frame boundary hang 25 m skirts -- never shallower than the
 * tile's own -- so no sky shows between the frame and the horizon ring.
 * A generator that yields between bounded steps and returns the mesh.
 */
export function* terrainTileSteps(tile, materials, cut = null, lib = threeLib, frame = null) {
  startStep();
  return terrainMeshOf(tile, yield* terrainArraySteps(tile, cut, frame), materials, lib);
}

/** The terrain mesh of terrainArraySteps' result, wherever it was made; the drawn surface goes onto the tile's record. */
export function terrainMeshOf(tile, { surface, arrays, colors, paved }, materials, lib = threeLib) {
  tile.surface = surface;   // #2621: the patrol measures the drawn terrain against the road ribbons with it (no copy)
  const geometry = geometryOfArrays(arrays, tile.cell, lib, { color: [colors, 3], paved: [paved, 1] });
  const mesh = new lib.THREE.Mesh(geometry, materials.get('terrain', 'detail', createTerrainMaterial));
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return mesh;
}

/**
 * Everything of a tile's terrain that needs no three.js: `{ surface, arrays, colors, paved }`, all typed arrays (and the surface's
 * grid lines). `tile` is the record, or as much of it as this reads ({ id, box, heights, data: { ground, skirt, buildings } }): the
 * terrain worker has no more (#2845).
 */
export function* terrainArraySteps(tile, cut, frame) {
  const ground = tile.data.ground;
  if (!ground) throw new Error(`tile ${tile.id} has no ground colouring data (data.ground): rebuild the tiles`);
  const surface = yield* terrainSurfaceSteps(tile.heights, tile.box, cut);
  yield;
  const own = tile.data.skirt;
  const edges = frame && frameEdgeSkirts(tile.box, frame, own);
  const skirted = withSkirts(surface, surface.xs.length, surface.zs.length, own,
    edges && { n: Math.max(edges.n, own), e: Math.max(edges.e, own), s: Math.max(edges.s, own), w: Math.max(edges.w, own) });
  yield;
  const { colors, paved } = yield* groundColourSteps(skirted.positions, { buildings: tile.data.buildings, ...ground });
  yield;
  return { surface, arrays: yield* surfaceArraySteps(skirted), colors, paved };
}

export const buildTerrainTile = (tile, materials, cut = null, lib = threeLib) => finish(terrainTileSteps(tile, materials, cut, lib));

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
