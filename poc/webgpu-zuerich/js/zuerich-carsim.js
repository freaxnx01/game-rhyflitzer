// PoC Zürich: the car's simulation without the mesh -- the game's drive step (zuerich-drive.js) against the world's ground
// (bridge decks or terrain) and walls (building footprints, parapets, water), all asked of a WorldView (zuerich-worldview.js).
// Pure: no three.js, no DOM, so node --test can drive a car across a bridge with exactly what the page drives.
import { BULLDOG } from '../../../bulldog.js';
import { stepDrive, pushOutOfRings } from './zuerich-drive.js';
import { capsuleOffsets, capsuleCircles, deepestHit } from '../../../bus.js';
import { ringPush } from '../../../world.js';
import { keepInBox } from './zuerich-driveworld.js';

export const STEP = 1 / 60;   // fixed simulation step, s
const STANDING = 0.3;   // m/s: below this the player's car stands (#2787)
const TRAM_HIT_GAP = 2;   // s without contact before the next one counts as a new hit (#2685)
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
  let clock = 0;   // simulated seconds, the sum of STEP
  let lastContact = -Infinity;
  let tramHits = 0;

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

  // #2685: trams are kinematic walls -- the car is pushed out and bounces, the tram is never touched. A push that moved the
  // car is a contact; a contact more than TRAM_HIT_GAP after the last one is a new hit, every contact renews the time.
  function pushOutOfTrams() {
    const { x, z } = P;
    pushOutOfRings(P, view.tramRingsNear(P.x, P.z, NEAR_RINGS, P.y), body.collision, body.mass);
    if (P.x === x && P.z === z) return;
    if (clock - lastContact > TRAM_HIT_GAP) tramHits += 1;
    lastContact = clock;
  }

  // #2787: the traffic cars are kinematic walls as well: they brake for the player and are never pushed. A car that stands (below
  // STANDING m/s) is not pushed out of a car that drives into it -- the pushing force never acts on a standing player; the car
  // brakes for it and the contact ends by itself. A player who drives into a car is pushed out and bounces off it.
  function pushOutOfCars() {
    if (Math.hypot(P.vx, P.vz) < STANDING) return;
    pushOutOfRings(P, view.carRingsNear?.(P.x, P.z, NEAR_RINGS, P.y) ?? [], body.collision, body.mass);
  }

  // #2780: lamp posts, tree trunks, signal masts and pier columns on the car's level. A prop the car is inside when it is put
  // down (setPose: a beam, a reset, the start) lets it drive out of it, and is solid again once the car has left it: nobody is
  // placed inside an obstacle for good, and nobody is thrown out of one either.
  const exempt = new Set();
  const touching = (ring) => deepestHit(ring, capsuleCircles(P.x, P.z, P.th, offsets), body.collision.r, ringPush) !== null;
  const propRings = () => {
    const rings = view.propRingsNear?.(P.x, P.z, NEAR_RINGS, P.y) ?? [];
    if (exempt.size === 0) return rings;
    return rings.filter((ring) => {
      if (!exempt.has(ring)) return true;
      if (touching(ring)) return false;
      exempt.delete(ring);
      return true;
    });
  };

  // Walls: building and fountain footprints always, the parapets of the deck the car is on, water unless the car is on a deck or a road.
  // #1590: inside a tunnel tube only the tube's own walls count -- the houses and the river above it are 20 m overhead.
  function collide() {
    const inTube = view.tunnels.inTube(P.x, P.z, P.y);
    pushOutOfCars();   // #2787: cars drive in tunnels and underpasses too
    if (!inTube) pushOutOfTrams();   // #2685
    if (!inTube) pushOutOfRings(P, view.buildingsNear(P.x, P.z, NEAR_RINGS).map((building) => building.ring), body.collision, body.mass);
    if (!inTube) pushOutOfRings(P, view.fountainRingsNear(P.x, P.z, NEAR_RINGS), body.collision, body.mass);   // #2681
    if (!inTube) pushOutOfRings(P, propRings(), body.collision, body.mass);   // #2780
    pushOutOfRings(P, bridges.wallsNear(P.x, P.z, NEAR_RINGS, P.y), body.collision, body.mass);
    if (inTube || onDeckOrRoad()) return;
    pushOutOfRings(P, view.waterRingsNear(P.x, P.z, NEAR_RINGS), body.collision, body.mass);
  }

  return {
    P,
    get tramHits() { return tramHits; },
    resetTramHits() { tramHits = 0; lastContact = -Infinity; },
    step(input) {
      clock += STEP;
      stepDrive(P, input, env, BULLDOG.drive, STEP);
      collide();
      keepInBox(P, view.box);
    },
    // #2794: a pose without a heading ({ x, z } alone, as the patrol's start gives it) keeps the car's heading; an undefined th made
    // P and the chase camera NaN for good and every picture of the session black.
    setPose({ x, z, th }) {
      Object.assign(P, { x, z, th: Number.isFinite(th) ? th : P.th, y: bridges.groundAt(x, z, Infinity), vx: 0, vz: 0, vy: 0 });
      exempt.clear();
      for (const ring of view.propRingsNear?.(P.x, P.z, NEAR_RINGS, P.y) ?? []) if (touching(ring)) exempt.add(ring);
    }
  };
}
