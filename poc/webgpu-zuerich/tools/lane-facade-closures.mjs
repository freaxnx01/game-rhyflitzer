// #2803: the ground lanes and junction curves of the baked lane network that run inside a building's footprint (the car's radius or deeper),
// as closures for parseLanes -- data/lane-facade-closures.json. The lane bake (pipeline/lanes_osm.py) has no footprints, so a few lanes clip a
// house corner and a few turning curves swing through one; their cars would drive through the wall.
//   node poc/webgpu-zuerich/tools/lane-facade-closures.mjs           # print the closures
//   node poc/webgpu-zuerich/tools/lane-facade-closures.mjs --write   # write data/lane-facade-closures.json
// The closures of data/lane-closures.json are applied first (already closed lanes are left out). Re-run after a lane or tile bake.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { parseLanes } from '../js/zuerich-lanes.js';
import { facadeClosures } from '../js/zuerich-road-facade.js';

const DATA = new URL('../data/', import.meta.url);
const read = (name) => JSON.parse(readFileSync(new URL(name, DATA), 'utf8'));
const net = parseLanes(read('lanes.json'), read('lane-closures.json').closures);
const tiles = new URL('tiles/', DATA);
const buildings = readdirSync(tiles).filter((name) => /^\d+_\d+\.json$/.test(name))
  .flatMap((name) => JSON.parse(readFileSync(new URL(name, tiles), 'utf8')).buildings.map(({ id, ring }) => ({ id, ring })));
const closures = facadeClosures(net, buildings);
console.log(`${closures.length} closures (${closures.filter((c) => c.movements).length} of them junction curves) of ${net.laneCount} lanes and ${net.movementCount} movements`);
if (process.argv.includes('--write')) {
  writeFileSync(new URL('lane-facade-closures.json', DATA), `${JSON.stringify({ closures }, null, 1)}\n`);
  console.log('written data/lane-facade-closures.json');
} else console.log(JSON.stringify(closures, null, 1));
