#!/usr/bin/env node
// #1720: fetches the Stadt Zürich "Brunnen" WFS (CC0, wvz_brunnen) into a committed list and applies it onto the
// tiles (a `fountains` key per tile, like tile-squares.mjs for the squares). Safe to run `apply` again: a tile the
// clip no longer reaches loses the key it may have carried from an earlier run.
//
//     node poc/webgpu-zuerich/tools/fountains.mjs fetch --meta poc/webgpu-zuerich/data/meta.json --out poc/webgpu-zuerich/data/fountains.json
//     node poc/webgpu-zuerich/tools/fountains.mjs apply --fountains poc/webgpu-zuerich/data/fountains.json --data poc/webgpu-zuerich/data
//     node poc/webgpu-zuerich/tools/fountains.mjs index --fountains poc/webgpu-zuerich/data/fountains.json --data poc/webgpu-zuerich/data --out poc/webgpu-zuerich/data/fountain-index.json
//
// #2686: `index` must run after every `apply` -- it bakes the Brunnen-Sammler's lookup (`fountain-index.json`) from
// the same placement `apply` just wrote into the tiles, keyed by the city's own fountain number.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TILE } from '../js/zuerich-tile-grid.js';
import { fountainsInFrame, fountainsForTiles, fountainIndex } from '../js/zuerich-fountains.js';
import { districtsOfPoints } from '../js/zuerich-districts.js';

const WFS_URL = 'https://www.ogd.stadt-zuerich.ch/wfs/geoportal/Brunnen?SERVICE=WFS&REQUEST=GetFeature&VERSION=1.1.0&TYPENAME=wvz_brunnen&outputFormat=GeoJSON&srsName=EPSG:2056';

function parseArgs(argv) {
  const args = {};
  for (let k = 0; k < argv.length; k++) {
    const flag = argv[k];
    if (!flag.startsWith('--')) throw new Error(`unexpected argument ${flag}`);
    const name = flag.slice(2);
    if (k + 1 < argv.length) args[name] = argv[++k];
    else throw new Error(`--${name} needs a value`);
  }
  return args;
}

function requireArgs(args, names) {
  const missing = names.filter((name) => !args[name]);
  if (missing.length) throw new Error(`missing: ${missing.map((name) => `--${name}`).join(' ')}`);
}

/** The frame's box in world metres from a tile grid (TILE by default): what `fountainsInFrame` clips against. */
function frameOf(grid) {
  return { x0: grid.x0, x1: grid.x0 + grid.cols * grid.size, z0: grid.z0, z1: grid.z0 + grid.rows * grid.size };
}

/** How many kept (non-emergency, in-frame) fountains carry each `art` value (öffentlich, privat, ...). */
function tallyByArt(geojson, origin, frame) {
  const tally = {};
  for (const feature of geojson.features ?? []) {
    const props = feature.properties ?? {};
    if (props.art === 'Notwasserbrunnen') continue;
    const [E, N] = feature.geometry.coordinates;
    const x = E - origin.E;
    const z = -(N - origin.N);
    if (x < frame.x0 || x > frame.x1 || z < frame.z0 || z > frame.z1) continue;
    const art = props.art ?? 'unknown';
    tally[art] = (tally[art] ?? 0) + 1;
  }
  return tally;
}

export async function runFetch(args) {
  requireArgs(args, ['meta', 'out']);
  const meta = JSON.parse(fs.readFileSync(args.meta, 'utf8'));
  const response = await fetch(WFS_URL);
  if (!response.ok) throw new Error(`WFS request failed: ${response.status} ${response.statusText}`);
  const geojson = await response.json();
  const frame = frameOf(TILE);
  const { fountains, dropped } = fountainsInFrame(geojson, meta.origin, frame);
  const byArt = tallyByArt(geojson, meta.origin, frame);
  const doc = {
    source: WFS_URL,
    licence: 'CC0',
    fetched: new Date().toISOString(),
    counts: { inFrame: fountains.length, byArt, dropped },
    fountains
  };
  fs.writeFileSync(args.out, JSON.stringify(doc));
  console.log(`${fountains.length} fountains in frame ${JSON.stringify(byArt)}, ${dropped.emergency} emergency dropped, ${dropped.outside} outside the frame`);
  return doc;
}

/**
 * Patches every tile JSON in `dataDir/tiles` with its share of `doc.fountains` (`fountainsForTiles`, grid from
 * `dataDir/index.json`): a tile a placed fountain lands in gets `fountains` set, any other tile loses the key.
 * Returns `{ tiles, kept, dropped }` (tiles carrying fountains, fountains kept, dropped as standing inside a
 * building).
 */
export function patchTiles(dataDir, doc) {
  const tilesDir = path.join(dataDir, 'tiles');
  const names = fs.readdirSync(tilesDir).filter((entry) => entry.endsWith('.json'));
  const index = JSON.parse(fs.readFileSync(path.join(dataDir, 'index.json'), 'utf8'));
  const grid = index.tile;

  const tilesById = new Map();
  for (const name of names) {
    const tile = JSON.parse(fs.readFileSync(path.join(tilesDir, name), 'utf8'));
    tilesById.set(name.replace(/\.json$/, ''), { roads: tile.roads ?? [], buildings: tile.buildings ?? [] });
  }

  const { byTile, dropped } = fountainsForTiles(doc.fountains, tilesById, grid);
  let kept = 0;
  let tiles = 0;
  for (const name of names) {
    const id = name.replace(/\.json$/, '');
    const file = path.join(tilesDir, name);
    const tile = JSON.parse(fs.readFileSync(file, 'utf8'));
    const rows = byTile.get(id);
    if (rows && rows.length > 0) {
      tile.fountains = rows;
      kept += rows.length;
      tiles++;
    } else {
      delete tile.fountains;
    }
    fs.writeFileSync(file, JSON.stringify(tile));
  }
  return { tiles, kept, dropped: dropped.inBuilding };
}

export function runApply(args) {
  requireArgs(args, ['fountains', 'data']);
  const doc = JSON.parse(fs.readFileSync(args.fountains, 'utf8'));
  const result = patchTiles(args.data, doc);
  console.log(`${result.tiles} tiles patched, ${result.kept} fountains kept, ${result.dropped} dropped (inBuilding)`);
  return result;
}

/**
 * #2686: bakes `fountain-index.json` (`{ format: 'FTI1', fountains }`) from `doc.fountains`, the tiles and
 * `data/jump.json`'s already-prepared districts -- `fountainIndex` places each fountain on its own, so its city
 * number survives, and `kreisOf` reads the Kreis off that placed point (0 when it is in none).
 */
export function runIndex(args) {
  requireArgs(args, ['fountains', 'data', 'out']);
  const doc = JSON.parse(fs.readFileSync(args.fountains, 'utf8'));
  const tilesDir = path.join(args.data, 'tiles');
  const names = fs.readdirSync(tilesDir).filter((entry) => entry.endsWith('.json'));
  const index = JSON.parse(fs.readFileSync(path.join(args.data, 'index.json'), 'utf8'));
  const grid = index.tile;
  const jump = JSON.parse(fs.readFileSync(path.join(args.data, 'jump.json'), 'utf8'));

  const tilesById = new Map();
  for (const name of names) {
    const tile = JSON.parse(fs.readFileSync(path.join(tilesDir, name), 'utf8'));
    tilesById.set(name.replace(/\.json$/, ''), { roads: tile.roads ?? [], buildings: tile.buildings ?? [] });
  }
  const kreisOf = (x, z) => districtsOfPoints([[x, z]], jump.districts).kreise[0] ?? 0;

  const fountains = fountainIndex(doc.fountains, tilesById, grid, kreisOf);
  const result = { format: 'FTI1', fountains };
  fs.writeFileSync(args.out, JSON.stringify(result));
  const figures = fountains.filter((row) => row[3] === 2).length;
  const noKreis = fountains.filter((row) => row[6] === 0).length;
  console.log(`${fountains.length} fountains indexed, ${figures} figures, ${noKreis} with no Kreis`);
  return result;
}

export async function run(argv) {
  const [command, ...rest] = argv;
  const args = parseArgs(rest);
  if (command === 'fetch') return runFetch(args);
  if (command === 'apply') return runApply(args);
  if (command === 'index') return runIndex(args);
  throw new Error(`unknown command: ${command} (expected fetch, apply or index)`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await run(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
