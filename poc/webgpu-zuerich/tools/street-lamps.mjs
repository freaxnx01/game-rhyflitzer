#!/usr/bin/env node
// #1903: fetches the Stadt Zürich street-light points (CC0, ewz_brennstelle_p) into a committed list, and applies
// them onto the committed tiles as each tile's `lamps` key -- like tile-squares.mjs does for the squares. Safe to
// run `apply` again: a tile without real lamps after the cut loses the key it may have carried from an earlier run.
//
//     node poc/webgpu-zuerich/tools/street-lamps.mjs fetch --meta data/meta.json --out data/street-lamps.json
//     node poc/webgpu-zuerich/tools/street-lamps.mjs apply --lamps data/street-lamps.json --data data
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lampsInFrame, lampsForTiles, outsideRoadTunnels } from '../js/zuerich-street-lamps.js';

export const SOURCE = 'https://www.ogd.stadt-zuerich.ch/wfs/geoportal/Oeffentliche_Beleuchtung_der_Stadt_Zuerich?SERVICE=WFS&REQUEST=GetFeature&VERSION=1.1.0&TYPENAME=ewz_brennstelle_p&outputFormat=GeoJSON&srsName=EPSG:2056';

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const args = {};
  for (let k = 0; k < rest.length; k++) {
    const flag = rest[k];
    if (!flag.startsWith('--')) throw new Error(`unexpected argument ${flag}`);
    const name = flag.slice(2);
    if (k + 1 < rest.length) args[name] = rest[++k];
    else throw new Error(`--${name} needs a value`);
  }
  return { command, args };
}

function requireArgs(args, names) {
  const missing = names.filter((name) => !args[name]);
  if (missing.length) throw new Error(`missing: ${missing.map((name) => `--${name}`).join(' ')}`);
}

/** Fetches the WFS GeoJSON, keeps the points inside `meta`'s frame, writes `out`. Returns the written document. */
/** The frame box (world metres) of the data directory `metaFile` lies in: index.json's `frame`, beside meta.json. */
export function frameNextTo(metaFile) {
  const index = JSON.parse(fs.readFileSync(path.join(path.dirname(metaFile), 'index.json'), 'utf8'));
  if (!index.frame) throw new Error(`no frame in ${path.join(path.dirname(metaFile), 'index.json')}`);
  return index.frame;
}

export async function fetchLamps({ meta, out }) {
  const metaDoc = JSON.parse(fs.readFileSync(meta, 'utf8'));
  const frame = frameNextTo(meta);
  const response = await fetch(SOURCE);
  if (!response.ok) throw new Error(`WFS request failed: ${response.status} ${response.statusText}`);
  const geojson = await response.json();
  const total = geojson.features.length;
  const { lamps, dropped } = lampsInFrame(geojson, metaDoc.origin, frame);
  const doc = { source: SOURCE, licence: 'CC0', fetched: new Date().toISOString(), counts: { total, inFrame: lamps.length }, lamps };
  fs.writeFileSync(out, JSON.stringify(doc));
  console.log(`${total} total, ${lamps.length} in frame, ${dropped.outside} outside`);
  return doc;
}

/**
 * Patches every tile JSON in `dataDir`/tiles with its real street lamps, classified against the 3 x 3
 * neighbourhood of committed roads and buildings: a tile the cut reaches gets `lamps` set to its rows, any other
 * tile loses the key. Returns `{ kept, ..., posts, hanging, facadeEnds, mastEnds, noPlaceEnds, roadsidePosts,
 * bareLamps, merged, thinned, tiles }`. #2725: `facadeEnds`/`mastEnds` count the wire ends of the written rows (a
 * mast end is what draws a mast); `noPlaceEnds` (at placement, before thinning) the mast ends still on a road or in
 * a building after searching LAMP_SEARCH; `roadsidePosts` the lamps with no facade either side made kind 0 posts,
 * `bareLamps` those with no place for one (hanging, no wire). #2734: `merged`/`thinned` points (thinLamps).
 */
export function applyLamps({ lampsFile, dataDir }) {
  const doc = JSON.parse(fs.readFileSync(lampsFile, 'utf8'));
  const index = JSON.parse(fs.readFileSync(path.join(dataDir, 'index.json'), 'utf8'));
  const tilesDir = path.join(dataDir, 'tiles');
  const names = fs.readdirSync(tilesDir).filter((name) => name.endsWith('.json'));
  const tilesById = new Map(names.map((name) => [name.slice(0, -'.json'.length), JSON.parse(fs.readFileSync(path.join(tilesDir, name), 'utf8'))]));
  // PR#2677: a lamp in a road tunnel would stand on the hill over the tube
  const tunnelsFile = path.join(dataDir, 'tunnels.json');
  const tunnels = fs.existsSync(tunnelsFile) ? JSON.parse(fs.readFileSync(tunnelsFile, 'utf8')).tunnels : [];
  const lamps = outsideRoadTunnels(doc.lamps, tunnels);
  const { byTile, dropped, ends, thin } = lampsForTiles(lamps, tilesById, index.tile);
  let posts = 0;
  let hanging = 0;
  let facadeEnds = 0;
  let mastEnds = 0;
  let bareLamps = 0;
  for (const [id, tile] of tilesById) {
    const rows = byTile.get(id);
    if (rows && rows.length > 0) {
      tile.lamps = rows;
      for (const row of rows) {
        if (row[2] !== 1) { posts++; continue; }
        hanging++;
        if (row[6] === 0 && row[8] === 0) { bareLamps++; continue; }   // e0 = e1 = 0: hangs with no wire
        for (const [e, h] of [[row[6], row[7]], [row[8], row[9]]]) {
          if (h === 1) facadeEnds++;
          else if (e !== 0) mastEnds++;
        }
      }
    } else {
      delete tile.lamps;
    }
    fs.writeFileSync(path.join(tilesDir, `${id}.json`), JSON.stringify(tile));
  }
  const result = {
    kept: lamps.length - dropped.inBuilding - dropped.onRoad, droppedInBuilding: dropped.inBuilding, droppedOnRoad: dropped.onRoad,
    droppedInTunnel: doc.lamps.length - lamps.length, posts, hanging,
    facadeEnds, mastEnds, noPlaceEnds: ends.noPlace, roadsidePosts: ends.toPost, bareLamps, merged: thin.merged, thinned: thin.thinned, tiles: byTile.size
  };
  console.log(`${result.kept} kept, ${result.droppedInBuilding} dropped inBuilding, ${result.droppedOnRoad} posts on a road, ${result.droppedInTunnel} in a road tunnel, ${result.posts} posts, ${result.hanging} hanging, ${result.facadeEnds} facade ends, ${result.mastEnds} mast ends, ${result.noPlaceEnds} mast ends without a place (at placement), ${result.roadsidePosts} lamps made roadside posts, ${result.bareLamps} lamps hanging bare, ${result.merged} points merged, ${result.thinned} posts thinned, ${result.tiles} tiles`);
  return result;
}

export async function run(argv) {
  const { command, args } = parseArgs(argv);
  if (command === 'fetch') {
    requireArgs(args, ['meta', 'out']);
    return fetchLamps({ meta: args.meta, out: args.out });
  }
  if (command === 'apply') {
    requireArgs(args, ['lamps', 'data']);
    return applyLamps({ lampsFile: args.lamps, dataDir: args.data });
  }
  throw new Error(`unknown command ${command}: expected 'fetch' or 'apply'`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await run(process.argv.slice(2));
}
