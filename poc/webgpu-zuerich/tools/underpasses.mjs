#!/usr/bin/env node
// PoC Zürich (#2773): bakes data/underpasses.json (format UPS1) -- the street underpasses the page draws and drives, with their
// portals and the walls of their ramps, and the ones left out with the reason (see js/zuerich-underpasses.js). Reads
// data/underpass-axes.json (pipeline/tunnels_tlm.py --underpasses), data/index.json, data/tiles/*, data/tunnels.json,
// data/portals.json and data/cuttings.json only; it runs in seconds and regenerates no tiles.
//
//     node poc/webgpu-zuerich/tools/underpasses.mjs [--list]
//
// Run it after tools/portals.mjs and tools/cuttings.mjs and before tools/road-bed.mjs: tests/poc-zuerich-underpasses-data.test.mjs
// rebuilds the file and turns red when it is stale.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildUnderpasses } from '../js/zuerich-underpasses.js';
import { bakeHeightAt, joinedRoads } from './cuttings.mjs';

const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');

export const FORMAT = 'UPS1';

const after = (rows) => rows.reduce((most, row) => Math.max(most, row.id), -1) + 1;

/** What data/underpasses.json holds, built from the committed frame under `data`. */
export function bakeUnderpasses(data = DATA) {
  const read = (name) => JSON.parse(readFileSync(join(data, name), 'utf8'));
  const index = read('index.json');
  const tiles = Object.keys(index.tiles).map((id) => join('tiles', `${id}.json`))
    .filter((file) => existsSync(join(data, file))).map(read);
  const buildings = new Map(tiles.flatMap((tile) => tile.buildings).map((building) => [building.id, building]));
  return { format: FORMAT, ...buildUnderpasses({
    axes: read('underpass-axes.json').underpasses,
    roads: joinedRoads(tiles),
    buildings: [...buildings.values()],
    heightAt: bakeHeightAt(data),
    lattice: { x0: index.tile.x0, z0: index.tile.z0, step: index.step },
    cuttings: read('cuttings.json').cuttings,
    firstTunnel: after(read('tunnels.json').tunnels),
    firstPortal: after(read('portals.json').portals)
  }) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const baked = bakeUnderpasses();
  writeFileSync(join(DATA, 'underpasses.json'), `${JSON.stringify(baked)}\n`);
  if (process.argv.includes('--list')) {
    for (const { id, name, pts } of baked.tunnels) console.log(`${id} ${name || '(unnamed)'} ${pts[0]} -> ${pts[pts.length - 1]}`);
    for (const { axis, name, at, reason } of baked.left) console.log(`left out: axis ${axis} ${name || '(unnamed)'} at ${at}: ${reason}`);
  }
  console.log(`${baked.tunnels.length} underpasses, ${baked.portals.length} portals, ${baked.cuttings.length} ramp walls, ${baked.left.length} left out`);
}
