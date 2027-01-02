#!/usr/bin/env node
// PoC Zürich (#2876): lays the tubes of data/tunnels.json that run as a gallery beside an open street next to that street (js/zuerich-galleries.js:
// a lane's width per TLM line, moved off the carriageway) and names the street in `streets`. Reads data/tunnels.json and data/tiles/*.json, writes
// data/tunnels.json; TLM's own line and width stay in `tlm`, so a second run changes nothing.
//
//     node poc/webgpu-zuerich/tools/galleries.mjs
//
// Run it after pipeline/tunnels_tlm.py and after a re-tile, before tools/portals.mjs.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { layGalleries } from '../js/zuerich-galleries.js';
import { joinedRoads } from './cuttings.mjs';
import { isDrivable } from '../js/zuerich-patrol-route.js';

const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');

/** data/tunnels.json with its galleries laid. */
export function bakeGalleries(data = DATA) {
  const file = JSON.parse(readFileSync(join(data, 'tunnels.json'), 'utf8'));
  const tiles = readdirSync(join(data, 'tiles')).filter((name) => name.endsWith('.json')).map((name) => JSON.parse(readFileSync(join(data, 'tiles', name), 'utf8')));
  const roads = joinedRoads(tiles).filter((road) => !road.bridge && !road.area && isDrivable(road));
  return { ...file, tunnels: layGalleries(file.tunnels, roads) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const baked = bakeGalleries();
  writeFileSync(join(DATA, 'tunnels.json'), `${JSON.stringify(baked)}\n`);
  for (const { id, name, w, streets } of baked.tunnels) if (streets) console.log(`${id} ${name}: ${w} m beside ${streets.join(', ')}`);
}
