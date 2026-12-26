// PoC Zürich: the car's simulation without the mesh -- the game's drive step (zuerich-drive.js) against the world's ground
// (bridge decks or terrain) and walls (building footprints, parapets, water), all asked of a WorldView (zuerich-worldview.js).
// Pure: no three.js, no DOM, so node --test can drive a car across a bridge with exactly what the page drives.
import { BULLDOG } from '../../../bulldog.js';
import { stepDrive, pushOutOfRings } from './zuerich-drive.js';
import { capsuleOffsets, capsuleCircles } from '../../../bus.js';
import { keepInBox } from './zuerich-driveworld.js';

export const STEP = 1 / 60;   // fixed simulation step, s
const NEAR_RINGS = BULLDOG.collision.r + BULLDOG.collision.hl + 2;   // m around the car in which footprints are tested: the capsule's reach plus the game's margin

/**
 * The car as the game drives it: P in the game's convention (forward = (cos th, sin th)), `step(input)` one fixed step of
 * stepDrive plus the wall response, `setPose` puts it standing on the ground under a pose. The car stays in `view.box`.
 * @param {import('./zuerich-worldview.js').WorldView} view
 */
export function createCarSim(view) {
  const { bridges } = view;
  const P = { x: 0, y: 0, z: 0, vx: 0, vz: 0, vy: 0, th: 0 };
  const env = {
    groundH: (x, z, y) => bridges.groundAt(x, z, y),
    roadDist: (x, z) => view.nearestRoad(x, z).gap,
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
      const road = view.nearestRoad(x, z);
      return road.gap < 0 && !road.bridge;   // under a deck it drives on (the river bed), the water still counts
    });
  }

  // Walls: building and fountain footprints always, the parapets of the deck the car is on, water unless the car is on a deck or a road.
  // #1590: inside a tunnel tube only the tube's own walls count -- the houses and the river above it are 20 m overhead.
  function collide() {
    const inTube = view.tunnels.inTube(P.x, P.z, P.y);
    if (!inTube) pushOutOfRings(P, view.buildingsNear(P.x, P.z, NEAR_RINGS).map((building) => building.ring), body.collision, body.mass);
    if (!inTube) pushOutOfRings(P, view.fountainRingsNear(P.x, P.z, NEAR_RINGS), body.collision, body.mass);   // #2681
    pushOutOfRings(P, bridges.wallsNear(P.x, P.z, NEAR_RINGS, P.y), body.collision, body.mass);
    if (inTube || onDeckOrRoad()) return;
    pushOutOfRings(P, view.waterRingsNear(P.x, P.z, NEAR_RINGS), body.collision, body.mass);
  }

  return {
    P,
    step(input) {
      stepDrive(P, input, env, BULLDOG.drive, STEP);
      collide();
      keepInBox(P, view.box);
    },
    setPose({ x, z, th }) {
      Object.assign(P, { x, z, th, y: bridges.groundAt(x, z, Infinity), vx: 0, vz: 0, vy: 0 });
    }
  };
}
