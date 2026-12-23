#!/usr/bin/env node
// #2404: picks representative cutting ends from the committed bake for the look gate (tools/cutting_ends_shots.py):
// 3 free ends beside a house, 3 beside a lamp post, 3 beside another road, 2 near a tunnel, plus both ends of
// 4687956:1:0 (the road end the issue's probe found wedged) and of 25956729:-1:0 (the listed Wasserwerkstrasse cutting).
// Each spot { id, end, x, z, th, kind } with the car pose at the end sample looking along the cutting. Prints JSON.
//
//     node poc/webgpu-zuerich/tools/cutting-end-spots.mjs
//
// Reads data/index.json, data/tiles/*.json, data/tunnels.json, data/portals.json and data/cuttings.json only.
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lampRoads, lampSpots, LAMP_SPACING } from '../js/zuerich-geom.js';
import { tileId } from '../js/zuerich-tile-grid.js';

const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');
const HOUSE_GAP = 15;    // m from the end sample to a building footprint
const LAMP_GAP = 6;       // m to a lamp spot
const ROAD_GAP = 8;       // m to another road's centre line
const TUNNEL_GAP = 30;    // m to a tunnel tube
const NEEDED = { house: 3, lamp: 3, road: 3, tunnel: 2 };
const NAMED = ['4687956:1:0', '25956729:-1:0'];

const readJson = (name) => JSON.parse(readFileSync(join(DATA, name), 'utf8'));
const index = readJson('index.json');
const cuttings = readJson('cuttings.json').cuttings;
const tunnels = readJson('tunnels.json').tunnels;
const tiles = [];
for (let j = 0; j < index.tile.rows; j++) {
  for (let i = 0; i < index.tile.cols; i++) {
    const file = join(DATA, 'tiles', `${tileId(i, j)}.json`);
    if (existsSync(file)) tiles.push(JSON.parse(readFileSync(file, 'utf8')));
  }
}
const roads = tiles.flatMap((tile) => tile.roads);
const buildings = tiles.flatMap((tile) => tile.buildings);
// a bridge road carries no cutting (isDrivable drops it), so no deck piece substitutes a lamp road here
const lamps = lampSpots(lampRoads(roads, { pieces: [], pieceFor: () => null, areaFor: () => null }), LAMP_SPACING);

// The distance from (x, z) to a polyline or ring's outline.
function gapTo(pts, x, z) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1];
    const [bx, bz] = pts[i];
    const ex = bx - ax;
    const ez = bz - az;
    const span = ex * ex + ez * ez;
    const u = span === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / span));
    best = Math.min(best, Math.hypot(x - (ax + ex * u), z - (az + ez * u)));
  }
  return best;
}

const nearest = (gap, list) => list.reduce((best, item) => Math.min(best, gap(item)), Infinity);

// Which category an end belongs to, in the pick order of the look gate.
function kindsOf(cutting, end) {
  const k = end === 0 ? 0 : cutting.pts.length - 1;
  const [x, z] = cutting.pts[k];
  const out = [];
  if (nearest((ring) => gapTo(ring, x, z), buildings.map((b) => b.ring)) <= HOUSE_GAP) out.push('house');
  if (nearest((spot) => Math.hypot(spot.x - x, spot.z - z), lamps) <= LAMP_GAP) out.push('lamp');
  if (nearest((pts) => gapTo(pts, x, z), roads.filter((r) => r.id !== cutting.road).map((r) => r.pts)) <= ROAD_GAP) {
    out.push('road');
  }
  if (nearest((pts) => gapTo(pts, x, z), tunnels.map((t) => t.pts)) <= TUNNEL_GAP) out.push('tunnel');
  return out;
}

const spotOf = (cutting, end, kind) => {
  const k = end === 0 ? 0 : cutting.pts.length - 1;
  const inward = end === 0 ? 1 : cutting.pts.length - 2;
  const [x, z] = cutting.pts[k];
  return {
    id: cutting.id, end, x, z, kind,
    th: Math.atan2(cutting.pts[inward][1] - z, cutting.pts[inward][0] - x)
  };
};

const picked = [];
const taken = new Set();
const byId = new Map(cuttings.map((c) => [c.id, c]));

for (const [kind, want] of Object.entries(NEEDED)) {
  let got = 0;
  for (const cutting of cuttings) {
    if (got >= want) break;
    for (const end of [0, 1]) {
      if (got >= want) break;
      const key = `${cutting.id}:${end}`;
      if (taken.has(key) || !kindsOf(cutting, end).includes(kind)) continue;
      picked.push(spotOf(cutting, end, kind));
      taken.add(key);
      got++;
    }
  }
}
for (const id of NAMED) {
  const cutting = byId.get(id);
  if (!cutting) continue;
  for (const end of [0, 1]) {
    const key = `${cutting.id}:${end}`;
    if (taken.has(key)) continue;
    picked.push(spotOf(cutting, end, 'named'));
    taken.add(key);
  }
}

process.stdout.write(`${JSON.stringify(picked, null, 1)}\n`);