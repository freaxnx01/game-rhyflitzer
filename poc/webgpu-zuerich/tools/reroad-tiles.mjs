// PoC Zürich (#2808): lays changed roads into the committed tiles without re-tiling the frame, which would drop everything the later
// bakes wrote into the tiles (walks, squares, lamps, roofs, ...).
//
//     node poc/webgpu-zuerich/tools/reroad-tiles.mjs --data poc/webgpu-zuerich/data --before build/world.json --after build/world-cw.json [--dry-run]
//
// `before` is the world the tiles were cut from, `after` the same world with some roads moved or widened (pipeline/carriageways.py
// apply). Every way that differs is cut again as js/zuerich-tile-cut.js cuts it, and replaces its old pieces in `roads` and
// `ground.paving`; the bridge decks are resolved again over the new roads (as tools/rebridge-tiles.mjs does) and those that differ
// are written; map.json and index.json follow. The tool stops when a tile does not hold exactly the pieces `before` gives, so it never
// patches tiles it does not understand. A second run finds the new roads in the tiles and stops the same way.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { polylineLength } from '../../../world.js';
import { heightAt } from '../js/zuerich-geom.js';
import * as bridges from '../js/zuerich-bridges.js';
import { mapRoad } from '../js/zuerich-tile-cut.js';
import { clipPolyline, ringTouches } from '../js/zuerich-slice.js';
import { PAVE_RADIUS } from '../js/zuerich-pavement.js';
import { readTerrain, readTiles, committedDecks, selfCheck, changedDecks, deckKey, homeOf, writeTiles } from './rebridge-tiles.mjs';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const grown = (box, by) => ({ x0: box.x0 - by, x1: box.x1 + by, z0: box.z0 - by, z1: box.z1 + by });

/** The ways of the two worlds that differ: Map(id -> { before: [road], after: [road] }). */
export function changedWays(before, after) {
  const byId = (roads) => {
    const map = new Map();
    for (const road of roads) map.set(road.id, [...(map.get(road.id) ?? []), road]);
    return map;
  };
  const [old, now] = [byId(before), byId(after)];
  const out = new Map();
  for (const id of new Set([...old.keys(), ...now.keys()])) {
    if (!same(old.get(id), now.get(id))) out.set(id, { before: old.get(id) ?? [], after: now.get(id) ?? [] });
  }
  return out;
}

const piecesIn = (roads, box) => roads.filter((road) => ringTouches(road.pts, box))
  .flatMap((road) => clipPolyline(road.pts, box).filter((pts) => polylineLength(pts) > 0).map((pts) => ({ road, pts })));

const groundPieces = (roads, box) => piecesIn(roads.filter((road) => !road.bridge), box)
  .map(({ road, pts }) => ({ ...road, origId: road.id, pts }));

/** `items` with the run `old` replaced by `now` at the place of its first item; throws when `old` is not all there. */
export function swap(items, old, now, what) {
  const left = old.map((item) => JSON.stringify(item));
  let at = -1;
  const kept = [];
  for (const item of items) {
    const k = left.indexOf(JSON.stringify(item));
    if (k < 0) { kept.push(item); continue; }
    left.splice(k, 1);
    if (at < 0) at = kept.length;
  }
  if (left.length) throw new Error(`${what}: the tile does not hold ${left.length} of ${old.length} pieces of the world before`);
  kept.splice(at < 0 ? kept.length : at, 0, ...now);
  return kept;
}

/** One tile's roads and paving with the changed ways cut in again; true when anything changed. */
export function relayTile(json, changes) {
  let touched = false;
  const paveBox = grown(json.box, PAVE_RADIUS);
  for (const [id, { before, after }] of changes) {
    const [old, now] = [groundPieces(before, json.box), groundPieces(after, json.box)];
    if (!same(old, now)) {
      json.roads = swap(json.roads, old, now, `tile ${json.id}, way ${id}`);
      touched = true;
    }
    const paved = (roads) => piecesIn(roads, paveBox).map(({ pts }) => pts);
    const [oldPaving, nowPaving] = [paved(before), paved(after)];
    if (!same(oldPaving, nowPaving)) {
      json.ground.paving = swap(json.ground.paving, oldPaving, nowPaving, `paving of tile ${json.id}, way ${id}`);
      touched = true;
    }
  }
  return touched;
}

/** The bridge roads of the changed ways laid anew; they stay in the tile that holds their deck. Returns the tiles touched. */
function relayBridgeRoads(tiles, changes) {
  const touched = new Set();
  for (const tile of tiles.values()) {
    tile.json.roads.forEach((road, k) => {
      const change = road.bridge ? changes.get(road.origId ?? road.id) : null;
      if (!change) return;
      const at = change.before.findIndex((old) => same(old.pts, road.pts));
      if (at < 0 || change.before.length !== change.after.length) throw new Error(`bridge road ${road.id} of tile ${tile.id} is not in the world before`);
      tile.json.roads[k] = { ...change.after[at], origId: road.origId };
      touched.add(tile.id);
    });
  }
  return touched;
}

/** A deck in its new place: written over the old one, or moved with its road to the tile its middle lies in now. */
function layDeck(piece, from, oldAt, tiles, grid) {
  const home = tiles.get(homeOf(piece, grid));
  if (home === from) {
    from.json.bridges.pieces[oldAt] = piece;
    return [from.id];
  }
  const road = from.json.roads.find((candidate) => candidate.bridge && candidate.id === piece.road.id && same(candidate.pts[0], piece.start));
  if (!road) throw new Error(`no road copy of deck ${deckKey(piece)} in tile ${from.id}`);
  from.json.bridges.pieces[oldAt] = null;
  from.json.roads = from.json.roads.filter((other) => other !== road);
  home.json.bridges.pieces.push(piece);
  home.json.roads.push(road);
  return [from.id, home.id];
}

function relayMap(dir, beforeRoads, afterRoads) {
  const file = path.join(dir, 'map.json');
  const map = JSON.parse(fs.readFileSync(file, 'utf8'));
  const drawn = (roads) => roads.filter((road) => road.pts.length >= 2).map(mapRoad);
  if (!same(map.roads, JSON.parse(JSON.stringify(drawn(beforeRoads))))) {
    throw new Error('map.json does not hold the roads of the world before');
  }
  return () => fs.writeFileSync(file, JSON.stringify({ ...map, roads: drawn(afterRoads) }));
}

function parseArgs(argv) {
  const args = { dry: argv.includes('--dry-run') };
  for (const name of ['data', 'before', 'after']) {
    args[name] = argv[argv.indexOf(`--${name}`) + 1];
    if (!argv.includes(`--${name}`)) throw new Error(`--${name} is required`);
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const [before, after] = [args.before, args.after].map((file) => JSON.parse(fs.readFileSync(file, 'utf8')).roads);
  const changes = changedWays(before, after);
  const index = JSON.parse(fs.readFileSync(path.join(args.data, 'index.json'), 'utf8'));
  const tiles = readTiles(args.data, index);
  const terrain = readTerrain(args.data, index);
  const groundAt = (x, z) => heightAt(terrain, x, z);
  const allRoads = () => [...tiles.values()].flatMap((tile) => tile.json.roads);
  const resolve = () => bridges.bakePieces(bridges.resolveBridges(allRoads(), groundAt)).pieces;

  const oldDecks = resolve();
  const shaky = selfCheck(oldDecks, committedDecks(tiles));
  const writeMap = relayMap(args.data, before, after);
  const touched = relayBridgeRoads(tiles, changes);
  for (const tile of tiles.values()) if (relayTile(tile.json, changes)) touched.add(tile.id);

  // a deck of a changed way has a new first point: it takes the place of the way's old deck, in the order of the way's pieces
  const places = new Map();
  for (const tile of tiles.values()) {
    tile.json.bridges.pieces.forEach((piece, at) => places.set(deckKey(piece), { tile, at }));
  }
  const movedKeys = new Map();
  for (const { before: old, after: now } of changes.values()) {
    old.forEach((road, k) => { if (road.bridge) movedKeys.set(`${road.id}@${now[k].pts[0]}`, `${road.id}@${road.pts[0]}`); });
  }
  const decks = changedDecks(oldDecks, resolve());
  for (const { key, piece } of decks) {
    const place = places.get(movedKeys.get(key) ?? key);
    if (!place) throw new Error(`no old deck for ${key}`);
    for (const id of layDeck(piece, place.tile, place.at, tiles, index.tile)) touched.add(id);
  }
  for (const tile of tiles.values()) tile.json.bridges.pieces = tile.json.bridges.pieces.filter(Boolean);
  const loose = decks.filter(({ key }) => shaky.has(movedKeys.get(key) ?? key)).map(({ key }) => key);
  console.log(`${changes.size} ways changed, ${decks.length} decks resolved again (${loose.length} of them not reproduced before from the tiles' heights: ${loose.join(' ')}), ${touched.size} tiles`);
  if (args.dry) return;
  index.totals.roads = [...tiles.values()].reduce((sum, tile) => sum + tile.json.roads.length, 0);
  writeTiles(args.data, index, tiles, touched);
  writeMap();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
