// #1551: what the car, the flight and the beam ask of the world, behind one shape: today one slice (and the node fixture
// tests), later the loaded tiles. Pure: no three.js, no DOM, so node --test can load it.
import { makeGrid, gridAdd, gridAddSegment, gridQuery } from '../../../world.js';
import { SLICE } from './zuerich-slice.js';
import { heightAt as terrainHeightAt, pointInRing } from './zuerich-geom.js';
import { buildRoadGrid, nearestRoad } from './zuerich-driveworld.js';
import { createTunnelIndex } from './zuerich-tunnels.js';
import { fountainFootprint } from './zuerich-fountains.js';
import { createCuttingIndex } from './zuerich-cuttings.js';
import { createPropIndex } from './zuerich-props.js';

/**
 * @typedef {object} WorldBridges
 * @property {(x: number, z: number, y: number) => (number|null)} surfaceAt  deck height under (x, z) for a car at height y, else null
 * @property {(x: number, z: number, r: number, y: number) => Array<Array<[number, number]>>} wallsNear  parapet rings around a car at height y
 * @property {(x: number, z: number, y: number) => number} groundAt  what the car stands on: a deck it is on, else the terrain
 * @property {(road: object) => (object|null)} pieceFor  the bridge piece drawn for a road, or null
 * @property {(road: object) => (object|null)} areaFor  the deck area (#1583) drawn for a road, or null
 * @property {object[]} pieces  the bridge pieces (for drawing)
 * @property {object[]} areas  the deck areas (for drawing)
 */

/**
 * @typedef {object} WorldView
 * @property {{x0: number, x1: number, z0: number, z1: number}} box  the car and the flight stay inside it
 * @property {(x: number, z: number) => number} heightAt  the terrain height (0 without terrain)
 * @property {(x: number, z: number, r: number) => object[]} buildingsNear  buildings whose footprint holds (x, z) or lies within r of it
 * @property {(x: number, z: number, r: number) => object[]} roadsNear  at least every road with a point within r of (x, z), in data order
 * @property {(x: number, z: number) => {gap: number, bridge: boolean}} nearestRoad  m to the nearest carriageway edge (negative on it)
 * @property {(x: number, z: number, r: number, y: number) => Array<Array<[number, number]>>} tramRingsNear  #2685: the boxes of the drawn tram modules near (x, z) on the car's level y; none by default
 * @property {(x: number, z: number, r: number, y: number) => Array<Array<[number, number]>>} carRingsNear  #2787: the boxes of the traffic cars near (x, z) on the car's level y at their drawn pose; none by default (the page replaces it)
 * @property {(x: number, z: number) => boolean} groundReady  #2787: the tiles under (x, z) are loaded, the drawn ground there is final
 * @property {(x: number, z: number, r: number) => Array<Array<[number, number]>>} fountainRingsNear  #2681: the footprints of the fountains holding (x, z) or within r
 * @property {(x: number, z: number, r: number, y: number) => Array<Array<[number, number]>>} propRingsNear  #2780: the rings of the solid props (lamp posts and masts, tree trunks, signal masts, pier columns) near (x, z) on the car's level y, none carriageway-bound; none by default
 * @property {(x: number, z: number, r: number) => Array<Array<[number, number]>>} waterRingsNear  water rings holding (x, z) or within r
 * @property {object[]} water  the water bodies (levels, names)
 * @property {WorldBridges} bridges  the decks the car drives on and their parapets
 * @property {object} tunnels  the tunnel index (#1590, zuerich-tunnels.js); empty when the world has no tunnel data
 * @property {object} cuttings  the street cutting index (#1989, zuerich-cuttings.js); empty when the world has no cutting data
 */

const BUILDING_CELL = 32;
const WATER_CELL = 64;
const FOUNTAIN_CELL = 32;
const ROAD_CELL = 64;

function segmentDistance(x, z, [ax, az], [bx, bz]) {
  const ex = bx - ax;
  const ez = bz - az;
  const len2 = ex * ex + ez * ez;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / len2));
  return Math.hypot(x - (ax + ex * t), z - (az + ez * t));
}

/** Whether (x, z) lies in the ring or within r of its outline. */
function ringReaches(ring, x, z, r) {
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    if (segmentDistance(x, z, ring[j], ring[i]) <= r) return true;
  }
  return pointInRing(x, z, ring);
}

function ringBox(ring) {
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
  return [minX, minZ, maxX, maxZ];
}

/** Items with a ring in a grid; `near` keeps the ones whose ring reaches (x, z), in the grid's order. */
export function ringIndex(items, ringOf, cell) {
  const grid = makeGrid(cell);
  for (const item of items) gridAdd(grid, ...ringBox(ringOf(item)), item);
  return (x, z, r) => [...gridQuery(grid, x, z, r)].filter((item) => ringReaches(ringOf(item), x, z, r));
}

/** Roads by the cells their segments cross; `near` gives each road once, in the slice's order. */
export function roadIndex(roads) {
  const grid = makeGrid(ROAD_CELL);
  roads.forEach((road, order) => {
    for (let i = 1; i < road.pts.length; i++) {
      const [ax, az] = road.pts[i - 1];
      const [bx, bz] = road.pts[i];
      gridAddSegment(grid, ax, az, bx, bz, 0, { road, order });
    }
  });
  return (x, z, r) => {
    const byOrder = new Map();
    for (const { road, order } of gridQuery(grid, x, z, r)) byOrder.set(order, road);
    return [...byOrder.keys()].sort((a, b) => a - b).map((order) => byOrder.get(order));
  };
}

function bridgesOf(bridges, heightAt) {
  if (!bridges) {
    return {
      surfaceAt: () => null, wallsNear: () => [], groundAt: (x, z) => heightAt(x, z), pieceFor: () => null, areaFor: () => null,
      pieces: [], areas: []
    };
  }
  const { surfaceAt, wallsNear, groundAt, pieceFor, areaFor, pieces, areas } = bridges;
  return { surfaceAt, wallsNear, groundAt, pieceFor, areaFor, pieces, areas };
}

/**
 * The WorldView of one slice ({roads, buildings, water}). Without terrain the ground is flat at 0; without bridges
 * (createBridges) there are no decks and the car stands on that ground. Read slice.water after prepareWater.
 * @returns {WorldView}
 */
export function viewFromSlice(slice, terrain = null, bridges = null) {
  const heightAt = terrain ? (x, z) => terrainHeightAt(terrain, x, z) : () => 0;
  const water = slice.water || [];
  const roadGrid = buildRoadGrid(slice.roads || []);
  const waterRings = water.flatMap((body) => body.rings);
  const roadsNear = roadIndex(slice.roads || []);
  const props = createPropIndex(slice.props || []);   // #2780: the solid props, in the frame as the tiles' stages draw them
  return {
    box: SLICE,
    heightAt,
    buildingsNear: ringIndex(slice.buildings || [], (building) => building.ring, BUILDING_CELL),
    roadsNear,
    nearestRoad: (x, z) => nearestRoad(roadGrid, x, z),
    fountainRingsNear: ringIndex((slice.fountains || []).map(fountainFootprint), (ring) => ring, FOUNTAIN_CELL),
    tramRingsNear: () => [],   // #2685: the page replaces it with the drawn trams' boxes
    carRingsNear: () => [],   // #2787: the page replaces it with the traffic cars' boxes
    groundReady: () => true,   // #2787: a one-piece world has all its ground
    propRingsNear: (x, z, r, y) => props.near(x, z, r, y, roadsNear),
    waterRingsNear: ringIndex(waterRings, (ring) => ring, WATER_CELL),
    water,
    bridges: bridgesOf(bridges, heightAt),
    tunnels: createTunnelIndex(slice.tunnels || []),
    cuttings: createCuttingIndex(slice.cuttings || [])
  };
}
