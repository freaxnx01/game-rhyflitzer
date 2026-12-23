#!/usr/bin/env node
// PoC Zürich (#2503): bakes data/rail-bed.json (format RBD1) -- the grid points lowered beside the rail tracks the ground stands
// over (see js/zuerich-rail-bed.js for the rule and why it is baked). Reads data/index.json, data/tiles/*, data/portals.json
// and data/tunnels.json only; it runs in seconds on any machine and regenerates no tiles.
//
//     node poc/webgpu-zuerich/tools/rail-bed.mjs
//
// Run it after a re-tile and after tools/portals.mjs: tests/poc-zuerich-rail-bed-data.test.mjs turns red when the file is stale.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { railBedPoints } from '../js/zuerich-rail-bed.js';
import { bakeHeightAt } from './cuttings.mjs';

const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');

export const FORMAT = 'RBD1';

/** What data/rail-bed.json holds, built from the committed frame under `data`. */
export function bakeRailBed(data = DATA) {
  const index = JSON.parse(readFileSync(join(data, 'index.json'), 'utf8'));
  const lattice = { x0: index.tile.x0, z0: index.tile.z0, step: index.step };
  const tracks = [];
  const roads = [];
  for (const id of Object.keys(index.tiles)) {
    const file = join(data, 'tiles', `${id}.json`);
    if (!existsSync(file)) continue;
    const tile = JSON.parse(readFileSync(file, 'utf8'));
    tracks.push(...(tile.rail?.tracks ?? []).filter((track) => track.kind === 'ground'));
    roads.push(...tile.roads);
  }
  const tunnels = JSON.parse(readFileSync(join(data, 'tunnels.json'), 'utf8')).tunnels;
  return { format: FORMAT, points: railBedPoints(tracks, roads, bakeHeightAt(data), lattice, tunnels) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const baked = bakeRailBed();
  writeFileSync(join(DATA, 'rail-bed.json'), `${JSON.stringify(baked)}\n`);
  console.log(`${baked.points.length} grid points lowered`);
}