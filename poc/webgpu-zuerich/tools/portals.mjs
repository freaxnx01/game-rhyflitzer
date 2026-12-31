#!/usr/bin/env node
// PoC Zürich (#1940): bakes data/portals.json (format PRT1) -- the frame's tunnel portals, grouped and classified over the
// committed 4 m tile heights (see js/zuerich-portals.js for what a portal is and why it is baked rather than computed at runtime).
// Reads data/index.json, data/tiles/* and data/tunnels.json only; it runs in seconds on any machine and regenerates no tiles.
//
//     node poc/webgpu-zuerich/tools/portals.mjs
//
// Run it after a re-tile, and once more after the last bake of the cuttings (#2858: the walls' tops lie on the ground the beds leave): tests/poc-zuerich-portals-data.test.mjs rebuilds the file and turns red when it is stale.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPortals } from '../js/zuerich-portals.js';
import { pointInRing } from '../js/zuerich-geom.js';
import { ON_THE_HILL, axisGap, lineSamples, withJoins } from '../js/zuerich-tunnels.js';
import { tileHeightAt } from '../js/zuerich-portal-heights.js';
import { isDrivable } from '../js/zuerich-patrol-route.js';
import { finishPortals } from '../js/zuerich-portal-rim.js';
import { gradedHeightAt } from '../js/zuerich-portal-batter.js';
import { beddedGround, joinedRoads } from './cuttings.mjs';

const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');

export const FORMAT = 'PRT1';

// Per portal, whether a point lies within `reach` m of the carriageway of one of `roads` that runs on the hill over it: more than ON_THE_HILL over its
// floor there, and never through its cutting (a road into the tunnel has the bank's ground there, and the hill's where its line runs on behind the face).
const NEAR = 60;   // m from a portal's mouth its streets are looked for
function streetsOverOf(roads, heightAt, reach) {
  return ({ origin, ring, floor }) => {
    const near = ({ x, z }) => Math.hypot(x - origin[0], z - origin[1]) < NEAR;
    const samples = roads.filter(({ pts }) => axisGap(pts, ...origin) < NEAR).flatMap((road) => {
      const own = lineSamples(road.pts, 1).filter(near);
      return own.some(({ x, z }) => pointInRing(x, z, ring)) ? [] : own.map(({ x, z }) => ({ x, z, hw: (road.w || 4) / 2 + reach }));
    }).filter(({ x, z }) => heightAt(x, z) > floor + ON_THE_HILL);
    return (x, z) => samples.some((at) => Math.hypot(at.x - x, at.z - z) < at.hw);
  };
}

/** The portals of the committed frame under `data`: what the JSON holds, built from index.json, tiles/* and tunnels.json, and finished on the ground the
 * beds leave (#2858); `{ finished: false }` leaves that out: the portals on the raw ground with their batter, as the beds are baked on. */
export function bakePortals(data = DATA, { finished = true } = {}) {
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
  const portals = buildPortals(withJoins(tunnels), tileHeightAt(index, readTile), lattice, roads);
  if (!finished) return { format: FORMAT, portals };
  // #2858: finished on the ground with every bed in it, as far as they are baked
  const { footAt } = beddedGround(data, gradedHeightAt(tileHeightAt(index, readTile), lattice, portals.flatMap((portal) => portal.batter ?? [])), lattice);
  const file = join(data, 'cuttings.json');
  const cuttings = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).cuttings : [];
  return { format: FORMAT, portals: finishPortals(portals, footAt, lattice, cuttings, streetsOverOf(roads, footAt, lattice.step), (points) => gradedHeightAt(footAt, lattice, points)) };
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
