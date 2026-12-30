#!/usr/bin/env node
// PoC Zürich (#1877): bakes data/road-bed.json (format RDB1) -- the grid points moved so the drawn ground lies level across
// every street's carriageway (see js/zuerich-road-bed.js for the rule and why it is baked). Reads data/index.json,
// data/tiles/*, data/global.json (the water), data/tunnels.json, data/portals.json, data/cuttings.json,
// data/underpasses.json (#2773) and data/rail-bed.json only; it takes ten minutes or more and regenerates no tiles.
// Of the cuttings it reads the runs and floors, not the tops: those are baked again on this file's ground (#2834).
//
//     node poc/webgpu-zuerich/tools/road-bed.mjs
//
// Run it after a re-tile, after tools/portals.mjs, tools/underpasses.mjs and tools/rail-bed.mjs: tests/poc-zuerich-road-bed-data.test.mjs
// turns red when the file is stale. Then run tools/cuttings.mjs once more.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { roadBedPoints, roadBedSkipped } from '../js/zuerich-road-bed.js';
import { bakeHeightAt, joinedRoads } from './cuttings.mjs';
import { gradedHeightAt } from '../js/zuerich-portal-batter.js';
import { createTunnelIndex } from '../js/zuerich-tunnels.js';

const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');

export const FORMAT = 'RDB1';

/** What data/road-bed.json holds, built from the committed frame under `data`. */
export function bakeRoadBed(data = DATA) {
  const index = JSON.parse(readFileSync(join(data, 'index.json'), 'utf8'));
  const lattice = { x0: index.tile.x0, z0: index.tile.z0, step: index.step };
  const tiles = [];
  for (const id of Object.keys(index.tiles)) {
    const file = join(data, 'tiles', `${id}.json`);
    if (!existsSync(file)) continue;
    tiles.push(JSON.parse(readFileSync(file, 'utf8')));
  }
  const under = JSON.parse(readFileSync(join(data, 'underpasses.json'), 'utf8'));
  const tunnels = [...JSON.parse(readFileSync(join(data, 'tunnels.json'), 'utf8')).tunnels, ...under.tunnels];
  const portals = [...JSON.parse(readFileSync(join(data, 'portals.json'), 'utf8')).portals, ...under.portals];
  const cuttings = [...JSON.parse(readFileSync(join(data, 'cuttings.json'), 'utf8')).cuttings, ...under.cuttings];
  const railBed = JSON.parse(readFileSync(join(data, 'rail-bed.json'), 'utf8')).points;
  const water = JSON.parse(readFileSync(join(data, 'global.json'), 'utf8')).water ?? [];
  // the ground as the page loads it: the tiles' heights with the portals' batter and the rail bed written in, so what the
  // bake measures is what the page draws (bakeHeightAt reads no road bed, so this bake cannot depend on itself)
  // #2773: the level ground around an underpass's ramps is written in like a batter and stays as it is
  const owned = under.portals.flatMap((portal) => portal.batter);
  const heightAt = gradedHeightAt(bakeHeightAt(data), lattice, [...owned, ...railBed]);
  const points = roadBedPoints(joinedRoads(tiles), heightAt, lattice, {
    cuttingRoads: new Set(cuttings.flatMap((cutting) => cutting.roads ?? [cutting.road])),
    cuttings,
    tunnels: createTunnelIndex(tunnels, portals),
    railBed,
    owned,
    water,
    decks: tiles.flatMap((tile) => tile.bridges?.pieces ?? [])   // #2656: the baked decks' ground stays theirs
  });
  return { format: FORMAT, points };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const baked = bakeRoadBed();
  writeFileSync(join(DATA, 'road-bed.json'), `${JSON.stringify(baked)}\n`);
  const skipped = [...roadBedSkipped];
  console.log(`${baked.points.length} grid points moved, ${skipped.length} roads skipped`
    + (skipped.length > 0 ? ` (${skipped.slice(0, 10).join(', ')}${skipped.length > 10 ? ', …' : ''})` : ''));
}
