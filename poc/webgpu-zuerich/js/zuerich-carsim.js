// PoC Zürich: the car's simulation without the mesh -- the game's drive step (zuerich-drive.js) against the slice's ground
// (bridge decks or terrain) and walls (building footprints, parapets, water). Pure: no three.js, no DOM, so node --test can
// drive a car across a bridge with exactly what the page drives.
import { makeGrid, gridAdd, gridQuery } from '../../../world.js';
import { BULLDOG } from '../../../bulldog.js';
import { SLICE } from './zuerich-slice.js';
import { stepDrive, pushOutOfRings } from './zuerich-drive.js';
import { capsuleOffsets, capsuleCircles } from '../../../bus.js';
import { buildRoadGrid, nearestRoad, keepInBox } from './zuerich-driveworld.js';

export const STEP = 1 / 60;   // fixed simulation step, s
const NEAR_RINGS = BULLDOG.collision.r + BULLDOG.collision.hl + 2;   // m around the car in which footprints are tested: the capsule's reach plus the game's margin

function addRing(grid, ring) {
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
  gridAdd(grid, minX, minZ, maxX, maxZ, ring);
}

// Every building footprint in the slice, indexed so a collision test only looks at the ones nearby.
function footprintGrid(buildings) {
  const grid = makeGrid(32);
  for (const building of buildings) addRing(grid, building.ring);
  return grid;
}

// Water bodies as rings in a grid of their own: the car does not drive into the Limmat or the lake.
function waterGrid(water) {
  const grid = makeGrid(64);
  for (const body of water) {
    for (const ring of body.rings) addRing(grid, ring);
  }
  return grid;
}

function ringsNear(grid, x, z) {
  return [...gridQuery(grid, x, z, NEAR_RINGS)];
}

/**
 * The car as the game drives it: P in the game's convention (forward = (cos th, sin th)), `step(input)` one fixed step of
 * stepDrive plus the wall response, `setPose` puts it standing on the ground under a pose.
 */
export function createCarSim(slice, bridges) {
  const footprints = footprintGrid(slice.buildings);
  const water = waterGrid(slice.water);
  const roadGrid = buildRoadGrid(slice.roads);
  const P = { x: 0, y: 0, z: 0, vx: 0, vz: 0, vy: 0, th: 0 };
  const env = {
    groundH: (x, z, y) => bridges.groundAt(x, z, y),
    roadDist: (x, z) => nearestRoad(roadGrid, x, z).gap,
    inWood: () => false
  };
  const body = { collision: BULLDOG.collision, mass: BULLDOG.mass };

  const offsets = capsuleOffsets(body.collision);

  // The water outlines reach onto the bank roads and under the deck ends (OSM draws the river to the quay wall, the road and the
  // deck end over it). So the water is a wall only while no part of the car stands on a deck or a road: a capsule whose nose is
  // already on the deck, or whose tail is still on the bank road, drives on.
  function onDeckOrRoad() {
    return capsuleCircles(P.x, P.z, P.th, offsets).some(([x, z]) => {
      if (bridges.surfaceAt(x, z, P.y) !== null) return true;
      const road = nearestRoad(roadGrid, x, z);
      return road.gap < 0 && !road.bridge;   // under a deck it drives on (the river bed), the water still counts
    });
  }

  // Walls: building footprints always, the parapets of the deck the car is on, water unless the car is on a deck or a road.
  function collide() {
    pushOutOfRings(P, ringsNear(footprints, P.x, P.z), body.collision, body.mass);
    pushOutOfRings(P, bridges.wallsNear(P.x, P.z, NEAR_RINGS, P.y), body.collision, body.mass);
    if (onDeckOrRoad()) return;
    pushOutOfRings(P, ringsNear(water, P.x, P.z), body.collision, body.mass);
  }

  return {
    P,
    step(input) {
      stepDrive(P, input, env, BULLDOG.drive, STEP);
      collide();
      keepInBox(P, SLICE);
    },
    setPose({ x, z, th }) {
      Object.assign(P, { x, z, th, y: bridges.groundAt(x, z, Infinity), vx: 0, vz: 0, vy: 0 });
    }
  };
}
