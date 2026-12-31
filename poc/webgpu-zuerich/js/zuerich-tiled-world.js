// #1551: the WorldView over loaded tiles instead of one slice. Each tile brings its own grids (buildings, roads, bridges) and
// heights; a query asks the loaded tiles whose content box meets it and takes the union, the heights come from the terrain
// field (a tile's 4 m grid, else the coarse 20 m one). Water is global. Pure: no three.js, no DOM, no fetch -- the loader adds
// the tiles it fetched, ensureLoaded only waits for them.
import { ringIndex, roadIndex } from './zuerich-worldview.js';
import { fountainFootprint } from './zuerich-fountains.js';
import { createPropIndex } from './zuerich-props.js';
import { buildRoadGrid, nearestRoad, REACH as ROAD_REACH, CELL as ROAD_CELL, FAR } from './zuerich-driveworld.js';
import { bridgesFromPieces } from './zuerich-bridges.js';
import { createTerrainField } from './zuerich-terrain-field.js';
import { createTunnelIndex } from './zuerich-tunnels.js';
import { CUTTING, createCuttingIndex } from './zuerich-cuttings.js';
import { createCrossingIndex } from './zuerich-crossing-marks.js';
import { createTramIndex } from './zuerich-tram-marks.js';
import { walkIndex, WALK_TOP } from './zuerich-walks.js';
import { parseZth } from './zuerich-zth.js';
import { EMPTY_BUCKET } from './zuerich-traffic.js';
import { gradeTile, indexBed } from './zuerich-portal-batter.js';
import { clearRoadsSteps } from './zuerich-road-facade.js';
import { greenAreas, mergeGreen } from './zuerich-map-green.js';
import { parseTileId, tileBox, tileCell, tileId, boxDistance, tileOf } from './zuerich-tile-grid.js';

const BUILDING_CELL = 32;
const FOUNTAIN_CELL = 32;
const WATER_CELL = 64;

/**
 * @typedef {object} TileRecord
 * @property {string} id
 * @property {number} i
 * @property {number} j
 * @property {number} cell  tileCell(i, j)
 * @property {{x0: number, x1: number, z0: number, z1: number}} box
 * @property {object} data  the tile JSON
 * @property {{hdr: object, data: Float32Array}} heights  the parsed ZTH1, the portals' batter (#2073) and the rail bed (#2503) and the road bed (#1877) written in
 * @property {?ImageBitmap} ground  the tile's decoded ground colour map (#2445), or null without one
 * @property {?Uint8Array} material  the tile's material map bytes (#2446), or null without one
 */

function grow(box, pts) {
  for (const [x, z] of pts) {
    box.x0 = Math.min(box.x0, x);
    box.x1 = Math.max(box.x1, x);
    box.z0 = Math.min(box.z0, z);
    box.z1 = Math.max(box.z1, z);
  }
  return box;
}

// The tile's content box, grown by its deck areas and their walls (the tiler's content box holds the pieces, not the areas).
function reachOf(data) {
  const box = { ...data.content };
  for (const area of data.bridges.areas || []) {
    grow(box, area.ring);
    for (const wall of area.walls || []) grow(box, wall.ring);
  }
  return box;
}

// The road grid's cells as a box of cell indices: a tile answers nearestRoad for a cell only if it has a segment there.
function cellRange(grid) {
  const range = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
  for (const key of grid.m.keys()) grow(range, [key.split(',').map(Number)]);
  return range;
}

const meets = (box, x0, z0, x1, z1) => box.x0 <= x1 && box.x1 >= x0 && box.z0 <= z1 && box.z1 >= z0;

// #1551 Task 20b: a tile's indexes, one per step (the streamer may stop between them): together up to 2 ms in the browser for
// the densest tiles, and they were one step.
// #1900: `trees` (fetchTile's third file) is the tile's street-tree sidecar rows; they ride on record.data.streetTrees.
// #2445: `ground` is the tile's decoded ground colour map bitmap; the record takes it over here, before the streamer's
// detailJob clears layer.files -- the build reads it from the record.
function* buildTileSteps(id, { json, zth, trees, ground = null, material = null }, grid, terrainAt, portals, railBed, roadBed, traffic) {
  const data = typeof json === 'string' ? JSON.parse(json) : json;
  data.streetTrees = Array.isArray(trees) ? trees : [];
  data.traffic = traffic.get(id) ?? EMPTY_BUCKET;   // #1578: the tile's signals, stop lines and junction discs
  const { i, j } = parseTileId(id);
  const heights = parseZth(zth);
  gradeTile(heights, portals, railBed, roadBed);
  yield;
  data.roads = yield* clearRoadsSteps(data.roads, data.buildings);   // #2803: no road runs inside a house the car cannot drive through; in steps of its own
  yield;
  const roadGrid = buildRoadGrid(data.roads);
  const roadCells = cellRange(roadGrid);
  yield;
  const buildingsNear = ringIndex(data.buildings, (building) => building.ring, BUILDING_CELL);
  yield;
  const roadsNear = roadIndex(data.roads);
  yield;
  const fountainRingsNear = ringIndex((data.fountains ?? []).map(fountainFootprint), (ring) => ring, FOUNTAIN_CELL);
  const inWalk = walkIndex(data.walks ?? []);
  yield;
  const green = greenAreas(data);
  return {
    record: { id, i, j, cell: tileCell(i, j, grid), box: tileBox(i, j, grid), data, heights, ground, material },
    reach: reachOf(data),
    roadGrid,
    roadCells,
    buildingsNear,
    fountainRingsNear,
    roadsNear,
    inWalk,
    green,
    bridges: bridgesFromPieces(data.bridges, terrainAt)
  };
}

const GROUND_PROBES = [[0, 0], [3, 3], [-3, 3], [3, -3], [-3, -3]];

function finish(steps) {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/**
 * The WorldView of the loaded tiles (see zuerich-worldview.js), plus the tile set: addTile(id, {json, zth, trees}) / removeTile(id),
 * addTileSteps(id, files) (addTile as a generator: the tile's indexes are built over a few steps and it joins the world at the end),
 * loadedIds(), tile(id), detailAt(x, z), wanted(x, z, r) (the grid's tiles within r, nearest first), ensureLoaded(x, z, r)
 * and onChange(fn) (called with {added, removed}; returns the unsubscribe). `coarse` is the coarse.zth ArrayBuffer,
 * `global` the global JSON (water), `index` the tile index (its frame is the view's box), `tunnels` the frame's tunnels
 * (#1590, data/tunnels.json), `portals` their baked portals (#1940, data/portals.json), `cuttings` the baked street cuttings
 * (#1989, data/cuttings.json), `crossings` the baked zebra crossings (#1902, data/crossings.json) and `tram` the baked
 * tram ways (#2412, data/tram.json) -- global like the water, answered by the view's `tunnels`, `cuttings`,
 * `crossings` and `tram` indexes. `railBed` is the baked grid points lowered beside the rail tracks (#2503, data/rail-bed.json),
 * `roadBed` the baked grid points moved onto the streets' seats (#1877, data/road-bed.json). `traffic` is the traffic lights'
 * data cut by tile (#1578, bucketTraffic of data/traffic.json): each tile record carries its bucket as `data.traffic`.
 */
export function createTiledWorld({ index, coarse, global, grid = index.tile, tunnels = [], portals = [], cuttings = [], crossings = [], tram = [], railBed = [], roadBed = [], traffic = new Map() }) {
  const field = createTerrainField(parseZth(coarse), grid);
  const tunnelIndex = createTunnelIndex(tunnels, portals);
  const cuttingIndex = createCuttingIndex(cuttings, { endClear: CUTTING.endClear });
  const crossingIndex = createCrossingIndex(crossings);
  const tramIndex = createTramIndex(tram);
  indexBed(railBed);
  indexBed(roadBed);
  const tiles = new Map();
  const listeners = new Set();
  let waiters = [];

  const water = global.water || [];
  const waterRingsNear = ringIndex(water.flatMap((body) => body.rings), (ring) => ring, WATER_CELL);

  const tilesMeeting = (x, z, r) => [...tiles.values()].filter((tile) => meets(tile.reach, x - r, z - r, x + r, z + r));
  const roadsNear = (x, z, r) => tilesMeeting(x, z, r).flatMap((tile) => tile.roadsNear(x, z, r));

  function emit(change) {
    for (const fn of listeners) fn(change);
  }

  function settleWaiters() {
    waiters = waiters.filter(({ ids, resolve }) => {
      if (!ids.every((id) => tiles.has(id))) return true;
      resolve();
      return false;
    });
  }

  function* addTileSteps(id, files) {
    if (tiles.has(id)) removeTile(id);
    const tile = yield* buildTileSteps(id, files, grid, field.heightAt, portals, railBed, roadBed, traffic);
    tiles.set(id, tile);
    field.addTile(id, tile.record.heights);
    emit({ added: [id], removed: [] });
    settleWaiters();
  }

  function nearestRoadAt(x, z) {
    // the cells nearestRoad reads in a tile's road grid; only tiles with a segment there can answer
    const ci0 = Math.floor((x - ROAD_REACH) / ROAD_CELL), ci1 = Math.floor((x + ROAD_REACH) / ROAD_CELL);
    const cj0 = Math.floor((z - ROAD_REACH) / ROAD_CELL), cj1 = Math.floor((z + ROAD_REACH) / ROAD_CELL);
    let best = { gap: FAR, bridge: false };
    for (const tile of tiles.values()) {
      if (!meets(tile.roadCells, ci0, cj0, ci1, cj1)) continue;
      const found = nearestRoad(tile.roadGrid, x, z);
      if (found.gap < best.gap) best = found;
    }
    return best;
  }

  // #1634: whether (x, z) stands on a sidewalk or traffic island -- raises groundAt by WALK_TOP where it does, a deck
  // over it (surfaceAt) always winning first.
  const walkAt = (x, z) => tilesMeeting(x, z, 0).some((tile) => tile.inWalk(x, z));
  const onWalk = (x, z, ground) => (ground == null ? ground : ground + (walkAt(x, z) && !cuttingIndex.inRamp(x, z) ? WALK_TOP : 0));

  function surfaceAt(x, z, y) {
    let best = null;
    for (const tile of tilesMeeting(x, z, 0)) {
      const surface = tile.bridges.surfaceAt(x, z, y);
      if (surface !== null && (best === null || surface > best)) best = surface;
    }
    return best;
  }

  const firstOf = (lookup) => (road) => {
    for (const tile of tiles.values()) {
      const deck = tile.bridges[lookup](road);
      if (deck) return deck;
    }
    return null;
  };

  // #1590: inside a road tube the car's ground is the tunnel floor and the tube's walls come with the bridges' ones. A pose with
  // y = Infinity (setPose) is above every tube window, so it still lands on the hill over the tunnel.
  // #1940: in the cutting in front of a hill portal the ground is the tunnel floor too -- the car drives in level, not up the face.
  // #1989: in a street cutting it is the cutting floor, on the bench behind a wall the top, and a wall is a collision ring, so the
  // car cannot climb the bank. The decks come before it: a car on a bridge over a cutting stays on the deck.
  const bridges = {
    surfaceAt,
    wallsNear: (x, z, r, y) => [...tilesMeeting(x, z, r).flatMap((tile) => tile.bridges.wallsNear(x, z, r, y)),
      ...tunnelIndex.wallsNear(x, z, r, y), ...cuttingIndex.wallsNear(x, z, r)],
    // #1634: a sidewalk is raised WALK_TOP over whatever ground the road has there -- terrain, a street cutting's floor
    // or a portal's apron -- as the tile's walks stage draws its slab on the road's ground
    // #2821: before an open portal it is the forecourt, not the edge of the hill the grid smears over the road
    groundAt: (x, z, y) => tunnelIndex.forecourtFloorAt(x, z, y, field.heightAt) ?? tunnelIndex.floorAt(x, z, y) ?? onWalk(x, z, tunnelIndex.cuttingFloorAt(x, z)) ?? surfaceAt(x, z, y)
      ?? onWalk(x, z, cuttingIndex.mouthFloorAt(x, z, y) ?? cuttingIndex.groundAt(x, z, field.heightAt) ?? field.heightAt(x, z)),
    pieceFor: firstOf('pieceFor'),
    areaFor: firstOf('areaFor'),
    get pieces() { return [...tiles.values()].flatMap((tile) => tile.bridges.pieces); },
    get areas() { return [...tiles.values()].flatMap((tile) => tile.bridges.areas); }
  };

  function removeTile(id) {
    if (!tiles.delete(id)) return;
    field.removeTile(id);
    emit({ added: [], removed: [id] });
  }

  function wanted(x, z, r) {
    const out = [];
    for (let j = 0; j < grid.rows; j++) {
      for (let i = 0; i < grid.cols; i++) {
        const distance = boxDistance(tileBox(i, j, grid), x, z);
        if (distance <= r) out.push({ id: tileId(i, j), distance });
      }
    }
    return out.sort((a, b) => a.distance - b.distance).map((tile) => tile.id);
  }

  return {
    box: index.frame,
    heightAt: field.heightAt,
    buildingsNear: (x, z, r) => tilesMeeting(x, z, r).flatMap((tile) => tile.buildingsNear(x, z, r)),
    tramRingsNear: () => [],   // #2685: the page replaces it with the drawn trams' boxes
    carRingsNear: () => [],   // #2787: the page replaces it with the traffic cars' boxes
    // #2787: true where the tiles under a point and 3 m round it are loaded: only then the drawn ground (and its decks, tunnel floors
    // and cuttings) answers `bridges.groundAt` as it will for good. A car on unloaded ground is hidden, it would float or sink.
    groundReady(x, z) {
      for (const [dx, dz] of GROUND_PROBES) {
        const cell = tileOf(x + dx, z + dz, grid);
        if (cell && !tiles.has(tileId(cell.i, cell.j))) return false;
      }
      return true;
    },
    fountainRingsNear: (x, z, r) => tilesMeeting(x, z, r).flatMap((tile) => tile.fountainRingsNear(x, z, r)),
    // #2780: the solid props (lamp posts and masts, tree trunks, signal masts, pier columns) of the loaded tiles on the car's level y
    propRingsNear(x, z, r, y) {
      const rings = [];
      for (const tile of tiles.values()) {
        if (tile.props && meets(tile.props.box, x - r, z - r, x + r, z + r)) rings.push(...tile.props.near(x, z, r, y, roadsNear));
      }
      return rings;
    },
    // #2780: the tile's props, as its stages drew them (buildTile's group.userData.props), indexed with the tile and gone with it
    setTileProps(id, props) {
      const tile = tiles.get(id);
      if (tile) tile.props = createPropIndex(props);
    },
    roadsNear,
    // #1778: the parks, woods and meadows of the loaded tiles meeting the circle (their whole tile pieces: the map clips them)
    greenNear: (x, z, r) => mergeGreen(tilesMeeting(x, z, r).map((tile) => tile.green)),
    nearestRoad: nearestRoadAt,
    walkAt,
    waterRingsNear,
    water,
    bridges,
    tunnels: tunnelIndex,
    cuttings: cuttingIndex,
    crossings: crossingIndex,
    tram: tramIndex,
    addTile(id, files) {
      finish(addTileSteps(id, files));
    },
    addTileSteps,
    removeTile,
    loadedIds: () => [...tiles.keys()],
    tile: (id) => tiles.get(id)?.record ?? null,
    detailAt: field.detailAt,
    wanted,
    ensureLoaded(x, z, r) {
      const ids = wanted(x, z, r);
      if (ids.every((id) => tiles.has(id))) return Promise.resolve();
      return new Promise((resolve) => waiters.push({ ids, resolve }));
    },
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }
  };
}
