// #1555: the OSM parks and squares of the slice (tests/fixtures/poc-zuerich/parks.json, pipeline/parks_osm.py) -- which ground a point lies on,
// and their trees. Pure: no three.js, no DOM, so node --test can load it.
import { makeGrid, gridAdd } from '../../../world.js';
import { pointInRing, gridCellItems } from './zuerich-geom.js';
import { inSlice, ringTouches } from './zuerich-slice.js';
import { spend } from './zuerich-step-work.js';

export const PARK_GROUNDS = ['grass', 'gravel', 'paved'];

const isPoint = (p) => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);
const isRing = (ring) => Array.isArray(ring) && ring.length >= 3 && ring.every(isPoint);
const list = (value) => (Array.isArray(value) ? value : []);

function parsePark(park) {
  if (!park || !isRing(park.ring)) return null;
  const ground = PARK_GROUNDS.includes(park.ground) ? park.ground : 'grass';
  return { ...park, ground, holes: list(park.holes).filter(isRing) };
}

/** The parks document, with broken rings and trees dropped; a missing or bad document is empty. */
export function parseParks(doc) {
  const parks = list(doc && doc.parks).map(parsePark).filter(Boolean);
  const trees = list(doc && doc.trees)
    .filter((tree) => tree && Number.isFinite(tree.x) && Number.isFinite(tree.z))
    .map((tree) => ({ x: tree.x, z: tree.z, osm: tree.osm === true }));
  return { parks, trees };
}

/** The parks and trees that touch `box`. */
export function parksInBox({ parks, trees }, box) {
  return {
    parks: parks.filter((park) => ringTouches(park.ring, box)),
    trees: trees.filter((tree) => inSlice(tree.x, tree.z, box))
  };
}

function ringArea(ring) {
  let twice = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) twice += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
  return Math.abs(twice) / 2;
}

function ringBounds(ring) {
  const xs = ring.map((p) => p[0]);
  const zs = ring.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
}

/** A spatial index of the parks, so a ground point only tests the parks that can contain it. */
export function buildParkIndex(parks) {
  const grid = makeGrid(64);
  for (const park of parks) addPark(grid, park);
  return grid;
}

function addPark(grid, park) {
  const [x0, z0, x1, z1] = ringBounds(park.ring);
  gridAdd(grid, x0, z0, x1, z1, { park, area: ringArea(park.ring), minX: x0, maxX: x1, minZ: z0, maxZ: z1 });
}

/** buildParkIndex as a generator that yields once a step is full (a ring's points are the unit), returning the grid. */
export function* parkIndexSteps(parks) {
  const grid = makeGrid(64);
  for (const park of parks) {
    addPark(grid, park);
    if (spend('point', park.ring.length)) yield;
  }
  return grid;
}

const inPark = (park, x, z) => pointInRing(x, z, park.ring) && !list(park.holes).some((hole) => pointInRing(x, z, hole));

/** The ground of the park under (x, z), or null off every park; where parks overlap the smaller (more specific) one wins. */
export function parkGroundAt(index, x, z) {
  let best = null;
  const entries = gridCellItems(index, x, z);
  for (let k = 0; k < entries.length; k++) {   // indexed: for-of made an iterator result per item in cold code (per ground vertex)
    const entry = entries[k];
    if (x < entry.minX || x > entry.maxX || z < entry.minZ || z > entry.maxZ) continue;   // the cell reaches past the park's box
    if ((!best || entry.area < best.area) && inPark(entry.park, x, z)) best = entry;
  }
  return best ? best.park.ground : null;
}

/**
 * The size of a park tree at (x, z), from a hash of its position so no random state is needed: a 9..16 m broadleaf tree,
 * its crown (base height, height, radius) and the radius of the soft shadow blob on the ground under it (#1555: park
 * trees cast no real-time shadow, the blob stands in for it).
 */
export function parkTreeShape(x, z) {
  const spread = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1;
  const height = 9 + spread * 7;
  const crownRadius = height * 0.3;
  const crownHeight = crownRadius * 1.8;
  return { height, crownBase: height - crownHeight, crownHeight, crownRadius, blobRadius: crownRadius * 1.25 };
}
