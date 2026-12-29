// #1551: the tile cut -- one world (world.json, its terrain and sidecars) cut into the files the tiled PoC loads: per tile a
// JSON and a ZTH1 height file, and the global index, coarse heights, global features, far city, big map and jump directory.
// The order is fixed: mark the untagged water crossings, level the water, carve its beds into the global grid, resolve the
// bridges and seat the rail on that carved grid, cut the rail, measure the far city, quantise the grid to cm, then cut everything
// into tiles. Pure: no three.js, no DOM, no fs (tools/tile-world.mjs writes the files).
import { cutPolyline, dropRepeats, polylineLength } from '../../../world.js';
import { heightAt } from './zuerich-geom.js';
import { tileId, tileBox, tileOf, boxDistance } from './zuerich-tile-grid.js';
import { encodeZth, parseZth } from './zuerich-zth.js';
import { cutTerrain, skirtDepth } from './zuerich-terrain-field.js';
import { levelWaterBodies, carveWaterBeds, createKeepIndex } from './zuerich-water.js';
import { resolveBridges, bakePieces } from './zuerich-bridges.js';
import { markWaterCrossings } from './zuerich-crossings.js';
import { prepareRail, cutRail, TRACK } from './zuerich-rail.js';
import { buildIndex, jumpData, FRAME_LANDMARKS } from './zuerich-jump.js';
import { viewFromSlice } from './zuerich-worldview.js';
import { parseParks, parksInBox } from './zuerich-parks.js';
import { parseWalks, cutWalks } from './zuerich-walks.js';
import { GREEN_TONES, greenAreas } from './zuerich-map-green.js';
import { clipPolyline, clipRing, ringTouches } from './zuerich-slice.js';
import { drawnHeight, drawnRise, ringCentre } from './zuerich-building-facts.js';
import { underDeckAll } from './zuerich-under-deck.js';
import { derivedSelection, streetPiecesOf } from './zuerich-building-plan.js';
import { parseFacadeParams } from './zuerich-facade-params.js';
import { facadeSource } from './zuerich-facade-rules.js';
import { prepareDistricts } from './zuerich-districts.js';
import { startPose } from './zuerich-start.js';
import { SPOTS } from './zuerich-spots.js';
import { isDrivable } from './zuerich-patrol-route.js';
import { PAVE_RADIUS } from './zuerich-pavement.js';

export const FORMAT_VERSION = 1;
export const COARSE_STEP = 20;        // m between the samples of coarse.zth
export const BRIDGE_REACH = 700;      // m: a bridge piece may reach this far outside its home tile
const FAR_BELOW = 2;                  // m: a far-city box starts this far under the ground at the building's centre
const MAP_TOLERANCE = 1;              // m: Douglas-Peucker tolerance of the big map's roads (then rounded to 1 m)
// m: the forest, field and park rings of a tile's `ground` reach this far past its box, so a vertex on the tile edge lies inside
// the clip on both sides and gets the same colour from either tile (any margin > 0 does; one 4 m sample is plenty)
export const GROUND_MARGIN = 4;
// m (#1786): a forest tile also gets the outlines of the houses of other tiles that come this close to its box, so its trees keep
// clear of them (zuerich-trees.js): the widest crown (5.8 m) plus its gap to the wall, rounded up
export const TREE_KEEP_OUT_REACH = 7;

const list = (value) => (Array.isArray(value) ? value : []);
const round = (value, unit) => Math.round(value / unit) * unit;
const tenth = (value) => Math.round(value * 10) / 10;

// ---------------------------------------------------------------- checks (fail fast, before the heavy work)

function checkGrid(terrain, grid) {
  const { hdr } = terrain;
  if ((grid.x0 - hdr.x0) % hdr.step !== 0 || (grid.z0 - hdr.z0) % hdr.step !== 0 || grid.size % hdr.step !== 0) {
    throw new Error(`tile grid not aligned with the terrain (grid ${grid.x0}/${grid.z0}/${grid.size}, terrain ${hdr.x0}/${hdr.z0} step ${hdr.step})`);
  }
  if (COARSE_STEP % hdr.step !== 0 || grid.size % COARSE_STEP !== 0) throw new Error(`coarse step ${COARSE_STEP} m not aligned with the terrain`);
  const x1 = hdr.x0 + (hdr.w - 1) * hdr.step;
  const z1 = hdr.z0 + (hdr.h - 1) * hdr.step;
  const gx1 = grid.x0 + grid.cols * grid.size;
  const gz1 = grid.z0 + grid.rows * grid.size;
  if (grid.x0 < hdr.x0 || grid.z0 < hdr.z0 || gx1 > x1 || gz1 > z1) {
    throw new Error(`terrain (${hdr.x0}..${x1}, ${hdr.z0}..${z1}) does not cover every tile box (${grid.x0}..${gx1}, ${grid.z0}..${gz1})`);
  }
}

function checkDirectory(world, landmarks, places) {
  const ids = new Set(list(world.buildings).map((building) => building.id));
  const missing = [
    ...landmarks.filter((landmark) => !ids.has(landmark.id)).map((landmark) => `landmark ${landmark.name} (${landmark.id})`),
    ...places.filter((place) => !Number.isFinite(place.x) || !Number.isFinite(place.z)).map((place) => `place ${place.name} (${place.osm})`)
  ];
  if (missing.length) throw new Error(`missing from the world: ${missing.join(', ')}`);
}

// ---------------------------------------------------------------- homes

/** The tile a point is homed in: its own tile, else (a point on or past the grid's edge) the nearest one. */
function homeOf(x, z, grid) {
  const own = tileOf(x, z, grid);
  if (own) return own;
  const clamp = (value, n) => Math.min(Math.max(value, 0), n - 1);
  return { i: clamp(Math.floor((x - grid.x0) / grid.size), grid.cols), j: clamp(Math.floor((z - grid.z0) / grid.size), grid.rows) };
}

const midpoint = (pts) => cutPolyline(pts, polylineLength(pts) / 2).at(-1);

function makeTiles(grid) {
  const tiles = new Map();
  for (let j = 0; j < grid.rows; j++) {
    for (let i = 0; i < grid.cols; i++) {
      tiles.set(tileId(i, j), {
        id: tileId(i, j), box: tileBox(i, j, grid), buildings: [], roads: [], bridgePieces: [], bridgeAreas: [], forests: [], fields: [], parks: [],
        parkTrees: [], models: [], railDrawn: 0
      });
    }
  }
  return tiles;
}

const tileAt = (tiles, x, z, grid) => {
  const { i, j } = homeOf(x, z, grid);
  return tiles.get(tileId(i, j));
};

// ---------------------------------------------------------------- the global grid

function copyTerrain(terrain) {
  return { hdr: terrain.hdr, data: new Float32Array(terrain.data) };
}

function quantise(terrain) {
  for (let k = 0; k < terrain.data.length; k++) terrain.data[k] = Math.round(terrain.data[k] * 100) / 100;
}

/** Every COARSE_STEP / step-th sample of the grid over the tile frame. */
function coarseOf(terrain, grid) {
  const { hdr, data } = terrain;
  const every = COARSE_STEP / hdr.step;
  const w = (grid.cols * grid.size) / COARSE_STEP + 1;
  const h = (grid.rows * grid.size) / COARSE_STEP + 1;
  const i0 = (grid.x0 - hdr.x0) / hdr.step;
  const j0 = (grid.z0 - hdr.z0) / hdr.step;
  const out = new Float32Array(w * h);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) out[j * w + i] = data[(j0 + j * every) * hdr.w + i0 + i * every];
  }
  return { hdr: { w, h, step: COARSE_STEP, x0: grid.x0, z0: grid.z0 }, data: out };
}

// ---------------------------------------------------------------- bridges

// The tile a bridge deck (its points `pts`, homed at (mx, mz)) goes to whole; throws when it reaches too far outside it.
function bridgeHome(road, pts, [mx, mz], grid, tiles) {
  const tile = tileAt(tiles, mx, mz, grid);
  const outside = Math.max(...pts.map(([x, z]) => boxDistance(tile.box, x, z)));
  if (outside > BRIDGE_REACH) {
    throw new Error(`bridge piece of road ${road.id} reaches ${Math.round(outside)} m outside its home tile ${tile.id} (> ${BRIDGE_REACH} m)`);
  }
  return tile;
}

// Pieces by the midpoint of their line, deck areas (#1583: squares over the water) by the centre of their outline.
function homeBridges({ pieces, areas }, grid, tiles) {
  for (const piece of pieces) bridgeHome(piece.road, piece.pts, midpoint(piece.pts), grid, tiles).bridgePieces.push(piece);
  for (const area of areas) bridgeHome(area.road, area.ring, ringCentre(area.ring), grid, tiles).bridgeAreas.push(area);
}

// A bridge road goes to its tile whole (the baked piece or area is found again by id and first point): the tile of its deck.
function homeBridgeRoads(roads, grid, tiles) {
  const homeOfPiece = new Map();
  for (const tile of tiles.values()) for (const deck of [...tile.bridgePieces, ...tile.bridgeAreas]) homeOfPiece.set(deck.road, tile);
  for (const road of roads) {
    if (!road.bridge) continue;
    const pts = dropRepeats(road.pts);
    const tile = homeOfPiece.get(road) ?? tileAt(tiles, ...(pts.length >= 2 ? midpoint(pts) : pts[0]), grid);
    tile.roads.push({ ...road, origId: road.id });
  }
}

// ---------------------------------------------------------------- rail

function homeRail(prepared, cut, grid, tiles) {
  for (const track of prepared.tracks) {
    if (track.kind !== 'ground') continue;
    tileAt(tiles, ...midpoint(track.pts), grid).railDrawn++;
  }
  for (const [id, part] of cut) tiles.get(id).rail = part;
}

// ---------------------------------------------------------------- far city

/** [cx, cz, w, d, angle, y0, y1]: the building's OSM rect from the ground at its centre to its drawn top (ridge included). */
export function farBox(building, groundAt) {
  const ground = groundAt(...ringCentre(building.ring));
  const top = ground + drawnHeight(building) + drawnRise(building);
  const [cx, cz, w, d, angle] = Array.isArray(building.rect) && building.rect.length >= 5 ? building.rect : boundsRect(building.ring);
  return [tenth(cx), tenth(cz), tenth(w), tenth(d), Math.round(angle * 1000) / 1000, tenth(ground - FAR_BELOW), tenth(top)];
}

function boundsRect(ring) {
  const b = boundsOf([ring]);
  return [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, b.x1 - b.x0, b.z1 - b.z0, 0];
}

// ---------------------------------------------------------------- per tile features

function cutGroundRoads(roads, tile) {
  for (const road of roads) {
    if (road.bridge || !ringTouches(road.pts, tile.box)) continue;
    for (const pts of clipPolyline(road.pts, tile.box)) {
      if (polylineLength(pts) > 0) tile.roads.push({ ...road, origId: road.id, pts });
    }
  }
}

function cutRings(items, box) {
  const out = [];
  for (const item of items) {
    if (!ringTouches(item.ring, box)) continue;
    const ring = clipRing(item.ring, box);
    if (ring.length >= 3) out.push({ ...item, ring });
  }
  return out;
}

function cutParks(parks, box) {
  const out = [];
  for (const park of parksInBox({ parks, trees: [] }, box).parks) {
    const ring = clipRing(park.ring, box);
    if (ring.length < 3) continue;
    const holes = park.holes.filter((hole) => ringTouches(hole, box)).map((hole) => clipRing(hole, box)).filter((hole) => hole.length >= 3);
    out.push({ ...park, ring, holes });
  }
  return out;
}

const grown = (box, margin) => ({ x0: box.x0 - margin, x1: box.x1 + margin, z0: box.z0 - margin, z1: box.z1 + margin });

/**
 * What colours a tile's ground, so that a tile's colours depend on its own file alone and match its neighbours' on the shared
 * edge (#1551): `paving`, the polylines that pave (zuerich-pavement.js) within PAVE_RADIUS of the box and are not already whole
 * in the tile -- every road and rail line, and the other tiles' building outlines (closed) -- clipped to the box grown by
 * PAVE_RADIUS; and the forest, field and park rings clipped to the box grown by GROUND_MARGIN. For colouring only: nothing here
 * is drawn or scattered.
 */
function groundOf(tile, sources) {
  const paveBox = grown(tile.box, PAVE_RADIUS);
  const own = new Set(tile.buildings);
  const outlines = sources.buildings.filter((building) => !own.has(building)).map((building) => [...building.ring, building.ring[0]]);
  const lines = [...sources.roads.map((road) => road.pts), ...sources.railLines.map((line) => line.pts), ...outlines];
  const paving = lines
    .filter((pts) => ringTouches(pts, paveBox))
    .flatMap((pts) => clipPolyline(pts, paveBox))
    .filter((pts) => polylineLength(pts) > 0);
  const ringBox = grown(tile.box, GROUND_MARGIN);
  return { paving, forests: cutRings(sources.forests, ringBox), fields: cutRings(sources.fields, ringBox), parks: cutParks(sources.parks, ringBox) };
}

/** #1786: the outlines of the houses homed in other tiles that reach within TREE_KEEP_OUT_REACH of a forest tile's box ([] else). */
function treeKeepOutOf(tile, buildings) {
  if (tile.forests.length === 0) return [];
  const own = new Set(tile.buildings);
  const reach = grown(tile.box, TREE_KEEP_OUT_REACH);
  return buildings.filter((building) => !own.has(building) && ringTouches(building.ring, reach)).map((building) => building.ring);
}

function boundsOf(lines, pad = 0, bounds = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity }) {
  for (const pts of lines) {
    for (const [x, z] of pts) {
      bounds.x0 = Math.min(bounds.x0, x - pad);
      bounds.x1 = Math.max(bounds.x1, x + pad);
      bounds.z0 = Math.min(bounds.z0, z - pad);
      bounds.z1 = Math.max(bounds.z1, z + pad);
    }
  }
  return bounds;
}

const modelPoint = (model) => (Number.isFinite(model.x) && Number.isFinite(model.z) ? [model.x, model.z] : ringCentre(model.ring));

/** The tile box grown by everything homed in it (a building or a bridge can stick out of its tile), outward to 0.1 m. */
export function contentOf(tile) {
  const b = { ...tile.box };
  boundsOf(tile.buildings.map((building) => building.ring), 0, b);
  boundsOf(tile.roads.map((road) => road.pts), 0, b);
  for (const piece of tile.bridgePieces) {
    boundsOf([piece.pts], piece.hw + 1, b);
    boundsOf(piece.walls.map((wall) => wall.ring), 0, b);
  }
  boundsOf(list(tile.rail?.tracks).map((track) => track.pts), TRACK.bedHalf, b);
  boundsOf(tile.models.map((model) => (Array.isArray(model.ring) ? model.ring : [modelPoint(model)])), 0, b);
  return { x0: Math.floor(b.x0 * 10) / 10, x1: Math.ceil(b.x1 * 10) / 10, z0: Math.floor(b.z0 * 10) / 10, z1: Math.ceil(b.z1 * 10) / 10 };
}

function gwrSubset(gwr, buildings) {
  const rows = gwr?.buildings ?? gwr ?? {};
  const out = {};
  for (const building of buildings) if (rows[building.id]) out[building.id] = rows[building.id];
  return out;
}

// ---------------------------------------------------------------- map

function segmentGap([px, pz], [ax, az], [bx, bz]) {
  const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
  const u = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / len2));
  return Math.hypot(px - (ax + dx * u), pz - (az + dz * u));
}

/** Douglas-Peucker: the polyline without the points that lie within `tolerance` of the simplified line. */
export function simplifyLine(pts, tolerance) {
  if (pts.length <= 2) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let worst = -1, at = -1;
    for (let k = a + 1; k < b; k++) {
      const gap = segmentGap(pts[k], pts[a], pts[b]);
      if (gap > worst) { worst = gap; at = k; }
    }
    if (worst > tolerance) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return pts.filter((_, k) => keep[k]);
}

/** A world road as map.json holds it. */
export function mapRoad(road) {
  const flat = simplifyLine(dropRepeats(road.pts), MAP_TOLERANCE).flatMap(([x, z]) => [Math.round(x), Math.round(z)]);
  return { c: road.cls, n: road.n || null, w: road.w, d: isDrivable(road) ? 1 : 0, p: flat };
}

/**
 * #1778: map.json's `green`, { tone: [[flat ring, ...hole rings], ...] } with a ring as [x0, z0, x1, z1, ...] in whole metres, simplified
 * like the roads: the parks (grass only), woods and meadow fields of the world. Areas that shrink to nothing are dropped.
 */
export function mapGreen({ parks, forests, fields }) {
  const flat = (ring) => simplifyLine(dropRepeats(ring), MAP_TOLERANCE).flatMap(([x, z]) => [Math.round(x), Math.round(z)]);
  const areas = greenAreas({ parks, forests, fields });
  return Object.fromEntries(GREEN_TONES.map((tone) => [tone, areas[tone]
    .map((area) => area.rings.map(flat).filter((ring) => ring.length >= 6))
    .filter((rings) => rings.length > 0)]));
}

// ---------------------------------------------------------------- facade counts

function derivedIds(world, facadeDoc) {
  const rawIds = Object.keys(facadeDoc?.buildings ?? {});
  const { derived } = derivedSelection({ rawIds, facadeParams: parseFacadeParams(facadeDoc), buildings: list(world.buildings), streetPieces: streetPiecesOf({ roads: list(world.roads) }) });
  return new Set(derived);
}

// ---------------------------------------------------------------- the cut

function tileJson(tile, skirt) {
  return {
    id: tile.id, box: tile.box, content: tile.content, buildings: tile.buildings, roads: tile.roads,
    rail: { tracks: list(tile.rail?.tracks), lines: list(tile.rail?.lines) },
    bridges: bakePieces({ pieces: tile.bridgePieces, areas: tile.bridgeAreas }), forests: tile.forests, fields: tile.fields, parks: tile.parks,
    parkTrees: tile.parkTrees, gwr: tile.gwr, models: tile.models, skirt, ground: tile.ground,
    ...(tile.treeKeepOut.length > 0 ? { treeKeepOut: tile.treeKeepOut } : {}),
    ...(tile.walks.length > 0 ? { walks: tile.walks } : {})
  };
}

function tileStats(tile, bytes, derived, photos) {
  return {
    bytes, buildings: tile.buildings.length, roads: tile.roads.length, parks: tile.parks.length, parkTrees: tile.parkTrees.length,
    walks: tile.walks.length, railDrawn: tile.railDrawn, railBridges: tile.rail?.stats?.bridges ?? 0,
    derived: tile.buildings.filter((building) => derived.has(building.id)).length,
    photos: tile.buildings.filter((building) => facadeSource(building.id, photos, 'photo') === 'photo').length,
    content: tile.content
  };
}

const sumOf = (rows, key) => rows.reduce((total, row) => total + row[key], 0);

/**
 * The world cut into tiles over `grid`. Inputs are the parsed files: `terrain` a parsed MMH1 ({hdr, data}, left untouched), the
 * others JSON documents (`stations` {stations} or an array, `places` {places} or an array, `tunnels` data/tunnels.json's list
 * (#1590), `photos` optional). Options:
 * `landmarks` (default FRAME_LANDMARKS) and `frame` (default the grid's box).
 * Returns { index, coarse (ZTH1 ArrayBuffer), global, far, tiles: Map(id -> {json, zth: ArrayBuffer}), jump, map }; every JSON
 * part is plain JSON already (the tile JSON went through JSON.stringify once, so ±Infinity is null as in the file).
 * Throws on a grid not aligned with the terrain, terrain not covering every tile box, a bridge piece more than BRIDGE_REACH
 * outside its home tile, and a landmark id or place missing.
 */
export function cutWorld(inputs, grid, { landmarks = FRAME_LANDMARKS, frame = null } = {}) {
  const { world, gwr = {}, districts = null, facadeParams = {}, meta = {}, photos = {}, tunnels = [] } = inputs;
  const stations = list(inputs.stations?.stations ?? inputs.stations);
  const places = list(inputs.places?.places ?? inputs.places);
  checkGrid(inputs.terrain, grid);
  checkDirectory(world, landmarks, places);

  let buildings = list(world.buildings);
  const terrain = copyTerrain(inputs.terrain);
  const groundAt = (x, z) => heightAt(terrain, x, z);
  const tiles = makeTiles(grid);
  // 0. the untagged water crossings made bridges and deck areas (#1583), their banks read before the beds are carved
  const roads = markWaterCrossings(list(world.roads), list(world.water), groundAt);

  // 1. the water: one level per named water, its beds carved into the global grid
  const water = levelWaterBodies(list(world.water));
  carveWaterBeds(terrain, water, createKeepIndex(roads, buildings));
  // 2. the bridges, resolved over all roads on the carved grid, homed whole: pieces by midpoint, deck areas by their centre
  homeBridges(resolveBridges(roads, groundAt), grid, tiles);
  homeBridgeRoads(roads, grid, tiles);
  // 3. the rail, seated on the carved grid, then cut (#1590: the tracks in a TLM tunnel are left out)
  const rail = prepareRail(world, { water }, terrain, tunnels);
  homeRail(rail, cutRail(rail, grid), grid, tiles);
  // 3b. buildings under a rail deck (#1788)
  buildings = underDeckAll(buildings, rail.tracks, groundAt).buildings;
  // 4. the far city and the buildings' homes
  const far = {};
  for (const tile of tiles.values()) far[tile.id] = [];
  for (const building of buildings) {
    const tile = tileAt(tiles, ...ringCentre(building.ring), grid);
    tile.buildings.push(building);
    far[tile.id].push(farBox(building, groundAt));
  }
  // 5. quantise once, so every tile and the coarse grid carry the same centimetres
  quantise(terrain);
  const coarse = coarseOf(terrain, grid);
  const coarseFile = encodeZth(coarse.hdr, coarse.data);
  const coarseParsed = parseZth(coarseFile);

  // 6. the cut
  const parks = parseParks(inputs.parks);
  const walks = inputs.walks ? parseWalks(inputs.walks).walks : [];
  for (const tree of parks.trees) tileAt(tiles, tree.x, tree.z, grid).parkTrees.push(tree);
  for (const model of list(world.models)) tileAt(tiles, ...modelPoint(model), grid).models.push(model);
  const derived = derivedIds(world, facadeParams);
  const out = new Map();
  const stats = {};
  const groundSources = {
    buildings, roads, railLines: list(rail.lines), forests: list(world.forests), fields: list(world.fields), parks: parks.parks
  };
  for (const tile of tiles.values()) {
    cutGroundRoads(roads, tile);
    tile.forests = cutRings(list(world.forests), tile.box);
    tile.fields = cutRings(list(world.fields), tile.box);
    tile.parks = cutParks(parks.parks, tile.box);
    tile.walks = cutWalks(walks, tile.box);
    tile.ground = groundOf(tile, groundSources);
    tile.treeKeepOut = treeKeepOutOf(tile, buildings);
    tile.gwr = gwrSubset(gwr, tile.buildings);
    tile.content = contentOf(tile);
    const heights = cutTerrain(terrain, tile.box);
    const zth = encodeZth(heights.hdr, heights.data);
    const skirt = Math.ceil(skirtDepth(parseZth(zth), coarseParsed, tile.box) * 100) / 100;
    const text = JSON.stringify(tileJson(tile, skirt));
    out.set(tile.id, { json: JSON.parse(text), zth });
    stats[tile.id] = tileStats(tile, new TextEncoder().encode(text).length + zth.byteLength, derived, photos);
  }

  const box = frame ?? { x0: grid.x0, x1: grid.x0 + grid.cols * grid.size, z0: grid.z0, z1: grid.z0 + grid.rows * grid.size };
  const spots = Object.fromEntries(SPOTS.map((spot) => [spot.street, startPose(roads, spot.street)]));
  const rows = Object.values(stats);
  const index = {
    version: FORMAT_VERSION, origin: meta.origin ?? world.origin ?? null, base: meta.base ?? null, built: meta.built ?? null,
    frame: box, tile: { ...grid }, step: terrain.hdr.step, sources: meta.sources ?? world.sources ?? [], license: meta.license ?? null,
    spots, start: spots[SPOTS[0].street],
    totals: Object.fromEntries(['buildings', 'roads', 'parks', 'parkTrees', 'walks', 'railDrawn', 'railBridges', 'derived', 'photos'].map((key) => [key, sumOf(rows, key)])),
    tiles: stats
  };

  const directory = buildIndex({ roads, buildings }, stations, prepareDistricts(districts), { landmarks, places });
  if (directory.missing.length) throw new Error(`missing from the world: ${directory.missing.join(', ')}`);
  const view = viewFromSlice({ roads, buildings, water }, terrain);

  return {
    index,
    coarse: coarseFile,
    global: { water, streams: list(world.streams), forests: list(world.forests), fields: list(world.fields), facadeParams },
    far,
    tiles: out,
    jump: JSON.parse(JSON.stringify(jumpData(directory, { roads, buildings }, view))),
    map: { version: FORMAT_VERSION, frame: box, roads: roads.filter((road) => road.pts.length >= 2).map(mapRoad), green: mapGreen({ parks: parks.parks, forests: list(world.forests), fields: list(world.fields) }) }
  };
}
