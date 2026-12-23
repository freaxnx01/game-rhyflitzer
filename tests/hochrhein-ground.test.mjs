// #1811: the Hochrhein's ground (#1802) -- what an object at (x, z, y) stands on, over the terrain, the road ribbons,
// the river bed, the bridge decks, the roundabout aprons, the hideout's lid and the Sprungschanze, plus the levels the
// ring and the rooms register their own ground on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGround } from '../hochrhein-ground.js';
import { bridgeSurfaceAt, makeGrid, gridAdd, gridQuery } from '../world.js';
import { bedDepth } from '../underwater.js';
import { levelY } from '../rooms.js';

const dry = () => -Infinity;
// the deps as plain objects: every query the ground asks of the terrain, the surfaces, the water and the bridges
const fakes = (over = {}) => ({
  terrain: { terrainH: () => 0, meshH: () => 0, ...over.terrain },
  surfaces: { kreisel: [], roadDriveH: dry, discSurfH: dry, ...over.surfaces },
  water: { riverDist: () => 100, index: { levelAt: () => 0 }, openWaterAt: () => null, ...over.water },
  bridges: { onBridge: () => null, bridgeProfile: () => 0, ...over.bridges },
  hasRealLayout: true,
  surfaceColliders: over.surfaceColliders ?? { cells: new Map() },
  hideout: over.hideout ?? (() => null),
  ramp: over.ramp ?? (() => null),
});

// an OSM deck 10 m up, flat: bridgeSurfaceAt reads h0/h1 and adds the 0.3 m surface offset
const DECK = { len: 100, h0: 10, h1: 10, r: { pts: [[0, 0], [100, 0]] } };

test('createGround: on a deck the ground is the deck surface', () => {
  const ground = createGround(fakes({ bridges: { onBridge: () => ({ b: DECK, t: 50, osm: true }) } }));
  assert.equal(ground.groundH(50, 0, 10), bridgeSurfaceAt(DECK, 50));
});

test('createGround: on an abutment the ground is the higher of fill and road', () => {
  const fill = { ...DECK, h0: 3, h1: 3, approach: true };
  const overRoad = createGround(fakes({ bridges: { onBridge: () => ({ b: fill, t: 50, osm: true }) }, surfaces: { roadDriveH: () => 5 } }));
  assert.equal(overRoad.groundH(50, 0, 5), 5);   // the road ribbon already draped there is higher than the fill
  const overFill = createGround(fakes({ bridges: { onBridge: () => ({ b: fill, t: 50, osm: true }) }, surfaces: { roadDriveH: () => 1 } }));
  assert.equal(overFill.groundH(50, 0, 5), bridgeSurfaceAt(fill, 50));
});

test('createGround: in the river the ground is the level minus the bed depth', () => {
  const ground = createGround(fakes({ water: { riverDist: () => -20, index: { levelAt: () => 2 } } }));
  assert.equal(ground.groundH(0, 0, 1e4), 2 - bedDepth(-20));
});

test('createGround: on the roundabout apron the ground is its base plus 0.375', () => {
  const ground = createGround(fakes({ surfaces: { kreisel: [{ x: 0, z: 0, apron: 11.6, b: 4 }] } }));
  assert.equal(ground.groundH(5, 0, 1e4), 4.375);
  assert.equal(ground.groundH(20, 0, 1e4), 0);   // 20 m out: off the apron, the bare terrain again
});

test('createGround: on the ramp the ground climbs linearly, live', () => {
  let ramp = null;
  const ground = createGround(fakes({ ramp: () => ramp }));
  assert.equal(ground.groundH(5, 0, 1e4), 0);   // #127: a region without a Sprungschanze anchor has no ramp
  ramp = { x0: 0, x1: 20, z0: -4.5, z1: 4.5, h: 3.4 };
  assert.equal(ground.groundH(5, 0, 1e4), 0.85);
  assert.equal(ground.groundH(20, 0, 1e4), 3.4);
  assert.equal(ground.groundH(5, 9, 1e4), 0);    // beside the deck
});

test('createGround: below the surface groundH asks the active level', () => {
  const ground = createGround(fakes({ water: { riverDist: () => -20, index: { levelAt: () => 2 }, openWaterAt: () => 2 } }));
  ground.levels.register('ring', { groundAt: () => -50, colliders: { cells: new Map() } });
  assert.equal(ground.groundH(0, 0, 1e4), 2 - bedDepth(-20));
  assert.equal(ground.waterLevelAt(0, 0, 1e4), 2);
  ground.levels.set('ring');
  assert.equal(ground.groundH(0, 0, 1e4), -50);
  assert.equal(ground.waterLevelAt(0, 0, 1e4), null);   // #277: no Rhine 600 m below it
});

test('createGround: heli ground below the surface is the level\'s floor', () => {
  const ground = createGround(fakes({ terrain: { terrainH: () => 7, meshH: () => 7 } }));
  assert.equal(ground.heliGround(0, 0), 7);
  ground.levels.register('ring', { groundAt: () => -50, colliders: { cells: new Map() } });
  ground.levels.set('ring');
  assert.equal(ground.heliGround(0, 0), levelY('ring'));
});

test('createGround: without a hideout nothing is roofed and nothing is under the hill', () => {
  const ground = createGround(fakes({ terrain: { terrainH: () => 20, meshH: () => 20 } }));
  assert.equal(ground.roofedAt(0, 0), false);
  assert.equal(ground.underLid(0, 0), false);
  assert.equal(ground.lidH(0, 0), null);
  assert.equal(ground.ceilingH(0, 0), null);
  assert.equal(ground.underHill(0, 0, 0), false);
  assert.equal(ground.lidGround(0, 0), 20);   // the bare terrain, not the hill over a cavern
  assert.equal(ground.skyGroundH(0, 0), 20);
});

test('createGround: the surface level is registered on the collider grid it was given', () => {
  const surfaceColliders = { cells: new Map() };
  const ground = createGround(fakes({ surfaceColliders }));
  assert.equal(ground.levels.id, 'surface');
  assert.equal(ground.levels.colliders, surfaceColliders);
});

/* #1812: WV.collidersNear reads `levels.colliders` on every query -- that is what replaced the OBB_GRID the level
   switch used to swap, so a room's colliders must answer in place of the surface's the moment the level changes. */
test('createGround: collidersNear follows the active level', () => {
  const surfaceColliders = makeGrid(32), ringColliders = makeGrid(32);
  const a = { x: 0, z: 0 }, b = { x: 0, z: 0 };
  gridAdd(surfaceColliders, -1, -1, 1, 1, a);
  gridAdd(ringColliders, -1, -1, 1, 1, b);
  const ground = createGround(fakes({ surfaceColliders }));
  const collidersNear = (x, z, r) => gridQuery(ground.levels.colliders, x, z, r);
  ground.levels.register('ring', { groundAt: () => -600, colliders: ringColliders });
  assert.deepEqual([...collidersNear(0, 0, 1)], [a]);
  ground.levels.set('ring');
  assert.deepEqual([...collidersNear(0, 0, 1)], [b]);
});
