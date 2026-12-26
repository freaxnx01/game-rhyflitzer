#!/usr/bin/env node
// #1719: patches the committed Zürich tiles with their squares and pedestrian areas (pipeline/squares_osm.py's
// build/squares.json) in place, like tile-walks.mjs does for the AV sidewalks -- there is no committed
// build/world.json to re-tile from a full cutWorld run (poc/webgpu-zuerich/README.md, Tiles section). Safe to run
// again: a tile without squares after the clip loses the keys it may have carried from an earlier run.
//
//     node poc/webgpu-zuerich/tools/tile-squares.mjs --squares build/squares.json --tiles data/tiles
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSquares, cutSquares, hiddenRoads } from '../js/zuerich-squares.js';

// m: a square just outside a tile's own box can still reach a road near its edge whose ribbon it should hide.
const NEAR = 50;

function parseArgs(argv) {
  const args = {};
  for (let k = 0; k < argv.length; k++) {
    const flag = argv[k];
    if (!flag.startsWith('--')) throw new Error(`unexpected argument ${flag}`);
    const name = flag.slice(2);
    if (k + 1 < argv.length) args[name] = argv[++k];
    else throw new Error(`--${name} needs a value`);
  }
  const missing = ['squares', 'tiles'].filter((name) => !args[name]);
  if (missing.length) throw new Error(`missing: ${missing.map((name) => `--${name}`).join(' ')}`);
  return args;
}

function ringBox(ring) {
  const xs = ring.map((p) => p[0]);
  const zs = ring.map((p) => p[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
}

function boxesMeet(a, b) {
  return a.x0 <= b.x1 && a.x1 >= b.x0 && a.z0 <= b.z1 && a.z1 >= b.z0;
}

function grown(box, margin) {
  return { x0: box.x0 - margin, x1: box.x1 + margin, z0: box.z0 - margin, z1: box.z1 + margin };
}

/**
 * Patches every tile JSON in `dir` with its clipped share of `doc` (a squares_osm.py document, `parseSquares`'s
 * input), minus the squares a tile already draws as a non-paved park: a tile the clip reaches gets `squares` set to the clipped records, any other tile loses the key.
 * `squareRoads` comes from `hiddenRoads` judged against the **unclipped** squares whose box meets the tile's box
 * grown by NEAR metres, so a square just outside a tile's own box still hides a road near its edge; empty removes
 * the key. Returns `{ tiles, squares, hiddenRoads }` (tile count carrying squares, total square records, total
 * hidden road ids across the tiles).
 */
/** The ids of every park the tiles in `dir` draw on non-paved ground (grass, gravel, ...). */
function unpavedParkIds(dir, names) {
  const ids = new Set();
  for (const name of names) {
    const tile = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
    for (const park of tile.parks ?? []) if (park.ground !== 'paved') ids.add(park.id);
  }
  return ids;
}

export function patchTiles(dir, doc) {
  const names = fs.readdirSync(dir).filter((entry) => entry.endsWith('.json'));
  // a square whose way is already a grass or gravel park stays that park's ground (PR#2675: Blatterwiese)
  const parkIds = unpavedParkIds(dir, names);
  const squares = parseSquares(doc).squares.filter((square) => !square.ways.some((way) => parkIds.has(way)));
  const boxed = squares.map((square) => ({ square, box: ringBox(square.ring) }));
  let tiles = 0;
  let squareTotal = 0;
  let hiddenTotal = 0;
  for (const name of names) {
    const file = path.join(dir, name);
    const tile = JSON.parse(fs.readFileSync(file, 'utf8'));
    const cut = cutSquares(squares, tile.box);
    if (cut.length > 0) {
      tile.squares = cut;
      tiles++;
      squareTotal += cut.length;
    } else {
      delete tile.squares;
    }
    const near = grown(tile.box, NEAR);
    const nearSquares = boxed.filter(({ box }) => boxesMeet(near, box)).map(({ square }) => square);
    const hidden = hiddenRoads(tile.roads ?? [], nearSquares);
    if (hidden.length > 0) {
      tile.squareRoads = hidden;
      hiddenTotal += hidden.length;
    } else {
      delete tile.squareRoads;
    }
    fs.writeFileSync(file, JSON.stringify(tile));
  }
  return { tiles, squares: squareTotal, hiddenRoads: hiddenTotal };
}

export async function run(argv) {
  const args = parseArgs(argv);
  const doc = JSON.parse(fs.readFileSync(args.squares, 'utf8'));
  const result = patchTiles(args.tiles, doc);
  console.log(`${result.tiles} tiles patched, ${result.squares} squares, ${result.hiddenRoads} roads hidden`);
  return result;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await run(process.argv.slice(2));
}
