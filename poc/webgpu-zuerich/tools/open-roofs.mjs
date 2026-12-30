#!/usr/bin/env node
// #2853: the free-standing roofs of the frame (OSM building=roof: the Bellevue rotunda, tram shelters, petrol station
// canopies, platform and bicycle roofs) placed against the committed tiles and written as their own data file, sorted by
// tile -- the tiles themselves are not touched. The raw list comes from pipeline/roofs_osm.py (it needs the OSM extract and
// the surface rasters); this step can be run again on its own after the tiles, the cuttings or the tram ways changed.
//
//     node poc/webgpu-zuerich/tools/open-roofs.mjs --roofs build/open-roofs-osm.json --data poc/webgpu-zuerich/data
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeGrid, gridAdd, gridItems } from '../../../world.js';
import { LOOK, placeRoofs, roofsByTile } from '../js/zuerich-open-roofs.js';

export const OUT_NAME = 'open-roofs.json';
const CELL = 64;

// The roofs with a named look: the four of the Bellevue tram stop (the 1938 rotunda and service building by Hermann Herter,
// and the two waiting halls of 2015 built after them).
export const LOOKS = Object.freeze({ r3082962: LOOK.herter, r3082963: LOOK.herter, w503589441: LOOK.herter, w503589442: LOOK.herter });

function parseArgs(argv) {
  const args = {};
  for (let k = 0; k < argv.length; k++) {
    const flag = argv[k];
    if (!flag.startsWith('--')) throw new Error(`unexpected argument ${flag}`);
    if (k + 1 >= argv.length) throw new Error(`${flag} needs a value`);
    args[flag.slice(2)] = argv[++k];
  }
  const missing = ['roofs', 'data'].filter((name) => !args[name]);
  if (missing.length) throw new Error(`missing: ${missing.map((name) => `--${name}`).join(' ')}`);
  return args;
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const readOptional = (file) => (fs.existsSync(file) ? readJson(file) : {});

// A grid of items found by the box of their points, answering `(x, z, r)` with each item once.
function indexOf(items, pointsOf, pad = () => 0) {
  const grid = makeGrid(CELL);
  for (const item of items) {
    const pts = pointsOf(item);
    const xs = pts.map((p) => p[0]);
    const zs = pts.map((p) => p[1]);
    const by = pad(item);
    gridAdd(grid, Math.min(...xs) - by, Math.min(...zs) - by, Math.max(...xs) + by, Math.max(...zs) + by, item);
  }
  return (x, z, r) => [...new Set(gridItems(grid, x, z, r))];
}

/** What the roofs are placed against, read from the data directory: every tile's buildings, roads, bridge pieces and ground-level railway tracks, the street cuttings and underpass ramps, the tram ways. */
export function worldOf(dataDir) {
  const tilesDir = path.join(dataDir, 'tiles');
  const buildings = [];
  const roads = [];
  const bridges = [];
  const rail = [];
  for (const name of fs.readdirSync(tilesDir).filter((file) => file.endsWith('.json'))) {
    const tile = readJson(path.join(tilesDir, name));
    buildings.push(...tile.buildings ?? []);
    roads.push(...tile.roads ?? []);
    bridges.push(...tile.bridges?.pieces ?? []);
    rail.push(...(tile.rail?.tracks ?? []).filter((track) => track.kind === 'ground').map((track) => track.pts));
  }
  const cuttings = [...readOptional(path.join(dataDir, 'cuttings.json')).cuttings ?? [], ...readOptional(path.join(dataDir, 'underpasses.json')).cuttings ?? []];
  const tram = readOptional(path.join(dataDir, 'tram.json')).ways ?? [];
  return {
    buildingsNear: indexOf(buildings, (building) => building.ring),
    roadsNear: indexOf(roads, (road) => road.pts, (road) => road.w / 2),
    bridgesNear: indexOf(bridges, (piece) => piece.pts, (piece) => piece.hw),
    cuttingsNear: indexOf(cuttings, (cutting) => cutting.pts, (cutting) => cutting.hw),
    tramNear: indexOf(tram, (way) => way),
    railNear: indexOf(rail, (track) => track),
    looks: LOOKS
  };
}

/** Places the raw roofs of `roofsFile` against the tiles of `dataDir` and writes `dataDir`/open-roofs.json. Returns the written document. */
export function bakeRoofs({ roofsFile, dataDir }) {
  const raw = readJson(roofsFile).roofs;
  const index = readJson(path.join(dataDir, 'index.json'));
  const { roofs, dropped } = placeRoofs(raw, worldOf(dataDir));
  const { tiles, outside } = roofsByTile(roofs, index.tile);
  const byKind = [0, 0, 0, 0, 0];
  for (const roof of roofs) byKind[roof.k]++;
  const doc = {
    format: 'ORF1', source: '© OpenStreetMap contributors, ODbL; heights: swissSURFACE3D, swissALTI3D © swisstopo',
    counts: { raw: raw.length, drawn: roofs.length - outside, byKind, posts: roofs.reduce((sum, roof) => sum + roof.posts.length, 0), dropped: { ...dropped, ...(outside ? { outside } : {}) } },
    tiles: Object.fromEntries(Object.keys(tiles).sort().map((id) => [id, tiles[id]]))
  };
  const out = path.join(dataDir, OUT_NAME);
  fs.writeFileSync(out, `${JSON.stringify(doc)}\n`);
  console.log(`${raw.length} raw roofs, ${doc.counts.drawn} drawn in ${Object.keys(tiles).length} tiles (plain, stop, fuel, platform, bike: ${byKind.join(', ')}), ${doc.counts.posts} posts, dropped ${JSON.stringify(doc.counts.dropped)} -> ${out} (${fs.statSync(out).size} bytes)`);
  return doc;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = parseArgs(process.argv.slice(2));
  bakeRoofs({ roofsFile: args.roofs, dataDir: args.data });
}
