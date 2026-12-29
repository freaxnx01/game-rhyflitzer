// #1789, one-off: re-bake the bridge decks of the committed tiles whose swissTLM3D profile changed, without rebuilding the frame
// from the OSM extract (which needs the Swiss extract and agent-jobs, and rewrites every tile).
//   T=$(mktemp -d)
//   python pipeline/tiles_tlm.py --tiles poc/webgpu-zuerich/data --out "$T/tlm.json"
//   node poc/webgpu-zuerich/tools/rebridge-tiles.mjs --data poc/webgpu-zuerich/data --tlm "$T/tlm.json" [--before-bridges FILE]
// It reads the tiles back into the inputs resolveBridges takes (the roads of every tile, and the frame's heights assembled from the
// tiles' own .zth), resolves the bridges twice -- once with the committed profiles, once with the new ones -- and writes only the
// baked decks that differ between those two runs, plus their tiles' `content` and index.json's byte counts.
//
// Self-check first: the committed run must reproduce every baked deck of the tiles. The tiles' heights are whole centimetres while
// the tiler resolved the bridges before it quantised the grid, so deck heights may be off by up to HEIGHT_SLACK; the geometry
// (points, runs, walls, piers) must be identical. A deck the check cannot reproduce is never written: the tool stops instead.
//
// --before-bridges names a copy of js/zuerich-bridges.js as the tiles were baked with (kept in js/ for its imports), for a patch
// that also changes how decks resolve: the committed run and the self-check use that copy, the new run the current module.
//
// #1790: --all instead of --tlm re-bakes every bridge road with the profiles the tiles already carry, so the patch is the change to
// js/zuerich-bridges.js alone. It needs --before-bridges to find anything: without it both runs are the current module and nothing
// differs, which is the check that the tool itself changes nothing (`--all --dry-run` on the unchanged module: 0 tiles). Since it
// re-bakes every deck, the decks the self-check cannot reproduce are listed rather than refused (see below).
//   node poc/webgpu-zuerich/tools/rebridge-tiles.mjs --data poc/webgpu-zuerich/data --all [--before-bridges FILE] [--dry-run]
// --dry-run prints what would be written and writes nothing.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { heightAt } from '../js/zuerich-geom.js';
import { parseZth } from '../js/zuerich-zth.js';
import * as bridges from '../js/zuerich-bridges.js';
import { contentOf } from '../js/zuerich-tile-cut.js';
import { tileOf, tileId } from '../js/zuerich-tile-grid.js';
import { cutPolyline, polylineLength } from '../../../world.js';

const HEIGHT_SLACK = 0.01;   // m: the tiles carry whole centimetres, the committed bake was resolved on the raw grid
const GEOMETRY = ['start', 'foot', 'crossing', 'hw', 'pts', 'len', 'runs', 'piers'];

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
export const deckKey = (piece) => `${piece.road.id}@${piece.start[0]},${piece.start[1]}`;
export const roadKey = (road) => `${road.origId ?? road.id}@${Math.round(road.pts[0][0] * 10) / 10},${Math.round(road.pts[0][1] * 10) / 10}`;

const FLAGS = ['all', 'dry-run'];

function parseArgs(argv) {
  const args = {};
  for (let k = 0; k < argv.length; k++) {
    const name = argv[k].startsWith('--') ? argv[k].slice(2) : null;
    if (!name) throw new Error(`unexpected argument ${argv[k]}`);
    if (FLAGS.includes(name)) args[name] = true;
    else if (k + 1 < argv.length) args[name] = argv[++k];
    else throw new Error(`--${name} needs a value`);
  }
  if (!args.data) throw new Error('--data is required');
  if (Boolean(args.tlm) === Boolean(args.all)) throw new Error('exactly one of --tlm and --all is required');
  return args;
}

// ---------------------------------------------------------------- the tiles as resolveBridges' inputs

/** The frame's heights as one grid, every tile's own .zth laid into it (the tiles share their edge lines). */
export function readTerrain(dir, index) {
  const { tile: grid, step } = index;
  const w = (grid.cols * grid.size) / step + 1;
  const h = (grid.rows * grid.size) / step + 1;
  const data = new Float32Array(w * h);
  for (const id of Object.keys(index.tiles)) {
    const { hdr, data: heights } = parseZth(fs.readFileSync(path.join(dir, 'tiles', `${id}.zth`)));
    const i0 = (hdr.x0 - grid.x0) / step;
    const j0 = (hdr.z0 - grid.z0) / step;
    for (let j = 0; j < hdr.h; j++) data.set(heights.subarray(j * hdr.w, (j + 1) * hdr.w), (j0 + j) * w + i0);
  }
  return { hdr: { w, h, step, x0: grid.x0, z0: grid.z0 }, data };
}

export function readTiles(dir, index) {
  const tiles = new Map();
  for (const id of Object.keys(index.tiles)) {
    tiles.set(id, { id, json: readJson(path.join(dir, 'tiles', `${id}.json`)), zth: fs.statSync(path.join(dir, 'tiles', `${id}.zth`)).size });
  }
  return tiles;
}

/** Where each baked deck of the tiles sits: key -> { tile, at } (its index in that tile's `bridges.pieces`). */
export function committedDecks(tiles) {
  const decks = new Map();
  for (const tile of tiles.values()) tile.json.bridges.pieces.forEach((piece, at) => decks.set(deckKey(piece), { tile, at }));
  return decks;
}

// ---------------------------------------------------------------- the self-check

function profileFits(fresh, committed) {
  return fresh.length === committed.length
    && fresh.every(([t, y], k) => t === committed[k][0] && Math.abs(y - committed[k][1]) <= HEIGHT_SLACK);
}

function wallsFit(fresh, committed) {
  return fresh.length === committed.length
    && fresh.every((wall, k) => same(wall.ring, committed[k].ring) && Math.abs(wall.y - committed[k].y) <= HEIGHT_SLACK);
}

/** What a freshly resolved deck has that the committed one has not; [] when the committed bake is reproduced. */
function differences(fresh, committed) {
  const fields = GEOMETRY.filter((field) => !same(fresh[field], committed[field]));
  if (!profileFits(fresh.prof, committed.prof)) fields.push('prof');
  if (!wallsFit(fresh.walls, committed.walls)) fields.push('walls');
  return fields;
}

/** The decks the committed run does not reproduce: key -> the fields that differ. */
export function selfCheck(fresh, decks) {
  const shaky = new Map();
  for (const piece of fresh) {
    const found = decks.get(deckKey(piece));
    if (!found) throw new Error(`no baked deck in the tiles for road ${deckKey(piece)}`);
    const fields = differences(piece, found.tile.json.bridges.pieces[found.at]);
    if (fields.length) shaky.set(deckKey(piece), fields);
  }
  if (fresh.length !== decks.size) throw new Error(`${fresh.length} decks resolved, ${decks.size} baked in the tiles`);
  return shaky;
}

// ---------------------------------------------------------------- the patch

function patchRoads(roads, patch) {
  const used = new Set();
  for (const road of roads) {
    const profile = road.bridge ? patch[roadKey(road)] : null;
    if (!profile) continue;
    used.add(roadKey(road));
    road.tlm = profile.tlm;
    if (profile.tlmUnder?.length) road.tlmUnder = profile.tlmUnder;
    else delete road.tlmUnder;
  }
  const missing = Object.keys(patch).filter((key) => !used.has(key));
  if (missing.length) throw new Error(`no bridge road in the tiles for ${missing.join(', ')}`);
  return used;
}

/** The decks whose bake the new profiles change: [{ key, piece }]. */
export function changedDecks(before, after) {
  const was = new Map(before.map((piece) => [deckKey(piece), piece]));
  return after.filter((piece) => !same(piece, was.get(deckKey(piece)))).map((piece) => ({ key: deckKey(piece), piece }));
}

const midpoint = (pts) => cutPolyline(pts, polylineLength(pts) / 2).at(-1);

/** The tile a deck is homed in, as the cut homes it (zuerich-tile-cut.js homeBridges: by the midpoint of its line). */
export function homeOf(piece, grid) {
  const home = tileOf(...midpoint(piece.pts), grid);
  if (!home) throw new Error(`deck ${deckKey(piece)} is homed outside the grid`);
  return tileId(home.i, home.j);
}

// ---------------------------------------------------------------- writing

export function writeTiles(dir, index, tiles, touched) {
  for (const id of [...touched].sort()) {
    const tile = tiles.get(id);
    tile.json.content = contentOf({ ...tile.json, bridgePieces: tile.json.bridges.pieces });
    const text = JSON.stringify(tile.json);
    fs.writeFileSync(path.join(dir, 'tiles', `${id}.json`), text);
    index.tiles[id].bytes = new TextEncoder().encode(text).length + tile.zth;
    index.tiles[id].roads = tile.json.roads.length;
    index.tiles[id].content = tile.json.content;
  }
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(index));
}

/**
 * A re-baked deck whose midpoint has moved into the neighbouring tile goes there whole, with its road copy, as the cut homes them
 * (homeBridges / homeBridgeRoads). It is appended there rather than placed in the cut's own order; a full rebuild of the frame
 * writes the lists in its order again.
 */
export function rehome(from, to, piece, key) {
  const road = from.json.roads.find((candidate) => candidate.bridge && roadKey(candidate) === key);
  if (!road) throw new Error(`no road copy of deck ${key} in tile ${from.id}`);
  from.json.bridges.pieces = from.json.bridges.pieces.filter((other) => other !== piece);
  from.json.roads = from.json.roads.filter((other) => other !== road);
  to.json.bridges.pieces.push(piece);
  to.json.roads.push(road);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const index = readJson(path.join(args.data, 'index.json'));
  const tiles = readTiles(args.data, index);
  const terrain = readTerrain(args.data, index);
  const groundAt = (x, z) => heightAt(terrain, x, z);
  const roads = [...tiles.values()].flatMap((tile) => tile.json.roads);
  const decks = committedDecks(tiles);

  const committed = args['before-bridges'] ? await import(path.resolve(args['before-bridges'])) : bridges;
  const before = committed.bakePieces(committed.resolveBridges(roads, groundAt)).pieces;
  const shaky = selfCheck(before, decks);
  console.log(`self-check: ${before.length - shaky.size} of ${before.length} baked decks reproduced`);

  const patched = args.all ? new Set() : patchRoads(roads, readJson(args.tlm));
  const after = bridges.bakePieces(bridges.resolveBridges(roads, groundAt)).pieces;
  const changed = changedDecks(before, after);
  const unsafe = changed.filter(({ key }) => shaky.has(key));
  if (unsafe.length && !args.all) {
    throw new Error(`the committed bake is not reproduced for ${unsafe.map(({ key }) => `${key} (${shaky.get(key)})`).join(', ')}`);
  }
  // --all re-bakes every deck, so the decks the self-check cannot reproduce are always among them: holding one back would leave it
  // with the walls of the old bake while the rest of the frame has the new ones. They are re-resolved from the tiles' own heights
  // like every other deck and listed here instead (#1790: 12 of 824, each a run onto the bank that the centimetre-quantised
  // heights end a metre or so earlier or later).
  for (const { key } of unsafe) console.log(`re-resolved, not reproduced from the tiles' heights: ${key} (${shaky.get(key)})`);

  const touched = new Set();
  const moved = [];
  for (const { key, piece } of changed) {
    const { tile, at } = decks.get(key);
    tile.json.bridges.pieces[at] = piece;
    touched.add(tile.id);
    const home = homeOf(piece, index.tile);
    if (home !== tile.id) moved.push({ key, piece, from: tile, to: tiles.get(home) });
  }
  for (const { key, piece, from, to } of moved) {
    rehome(from, to, piece, key);
    touched.add(to.id);
    console.log(`deck ${key} moves from tile ${from.id} to ${to.id} (its midpoint did)`);
  }
  for (const tile of tiles.values()) if (tile.json.roads.some((road) => patched.has(roadKey(road)))) touched.add(tile.id);
  if (args['dry-run']) {
    console.log(`changed ${touched.size} tiles, ${changed.length} pieces: ${changed.map(({ key }) => key).join(', ')}`);
    return;
  }
  writeTiles(args.data, index, tiles, touched);
  console.log(`${patched.size} profiles patched, ${changed.length} decks re-baked, ${touched.size} tiles written: ${[...touched].sort().join(' ')}`);
  console.log(`decks re-baked: ${changed.map(({ key }) => key).join(', ')}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
