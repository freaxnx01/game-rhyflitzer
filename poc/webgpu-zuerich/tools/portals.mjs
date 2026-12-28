#!/usr/bin/env node
// PoC Zürich (#1940): bakes data/portals.json (format PRT1) -- the frame's tunnel portals, grouped and classified over the
// committed 4 m tile heights (see js/zuerich-portals.js for what a portal is and why it is baked rather than computed at runtime).
// Reads data/index.json, data/tiles/* and data/tunnels.json only; it runs in seconds on any machine and regenerates no tiles.
//
//     node poc/webgpu-zuerich/tools/portals.mjs
//
// Run it after a re-tile: tests/poc-zuerich-portals-data.test.mjs rebuilds the file and turns red when it is stale.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPortals } from '../js/zuerich-portals.js';
import { withJoins } from '../js/zuerich-tunnels.js';
import { tileHeightAt } from '../js/zuerich-portal-heights.js';
import { isDrivable } from '../js/zuerich-patrol-route.js';
import { joinedRoads } from './cuttings.mjs';

const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');

export const FORMAT = 'PRT1';

/** The portals of the committed frame under `data`: what the JSON holds, built from index.json, tiles/* and tunnels.json. */
export function bakePortals(data = DATA) {
  const index = JSON.parse(readFileSync(join(data, 'index.json'), 'utf8'));
  const tunnels = JSON.parse(readFileSync(join(data, 'tunnels.json'), 'utf8')).tunnels;
  const readTile = (id) => {
    const file = join(data, 'tiles', `${id}.zth`);
    return existsSync(file) ? readFileSync(file) : null;
  };
  // #1984: the joins the index recognises are not mouths, so they get no portal either
  // #2073: the batter beside the hill portals' wings is baked on the frame's 4 m grid, the one the tiles' heights lie on
  const lattice = { x0: index.tile.x0, z0: index.tile.z0, step: index.step };
  // #2762: the streets that run along the hill beside a portal, which its wings keep clear of
  const tiles = Object.keys(index.tiles).map((id) => join(data, 'tiles', `${id}.json`)).filter(existsSync).map((file) => JSON.parse(readFileSync(file, 'utf8')));
  const roads = joinedRoads(tiles).filter((road) => !road.bridge && !road.area && isDrivable(road));
  return { format: FORMAT, portals: buildPortals(withJoins(tunnels), tileHeightAt(index, readTile), lattice, roads) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const baked = bakePortals();
  writeFileSync(join(DATA, 'portals.json'), `${JSON.stringify(baked)}\n`);
  const counts = {};
  for (const portal of baked.portals) {
    const key = `${portal.kind} ${portal.cls}`;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  console.log(`${baked.portals.length} portals: ${Object.entries(counts).map(([k, n]) => `${n} ${k}`).join(', ')}`);
}
