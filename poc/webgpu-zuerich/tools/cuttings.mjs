#!/usr/bin/env node
// PoC Zürich (#1989): bakes data/cuttings.json (format CUT1) -- the street cuttings of the frame, grouped and found over
// the committed 4 m tile heights (see js/zuerich-cuttings.js for the rules and why they are baked rather than computed at
// load). Reads data/index.json, data/tiles/*.json and *.zth, data/tunnels.json and data/portals.json only; it runs in
// seconds on any machine and regenerates no tiles.
//
//     node poc/webgpu-zuerich/tools/cuttings.mjs
//
// Run it after a re-tile: tests/poc-zuerich-cuttings-data.test.mjs rebuilds the file and turns red when it is stale.
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dropRepeats } from '../../../world.js';
import { buildCuttings } from '../js/zuerich-cuttings.js';
import { createTunnelIndex } from '../js/zuerich-tunnels.js';
import { tileHeightAt } from '../js/zuerich-portal-heights.js';

const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');

export const FORMAT = 'CUT1';

// The frame's roads as the tiler cut them, joined back into ways: a way crossing a tile edge is a piece in both tiles
// (the same OSM id), so the pieces of one way are chained by their shared endpoints, in the order they were drawn. Bridge
// and area pieces are left out -- a deck is not ground -- and a way that will not chain whole (a piece set apart, say by
// a bridge) keeps its leftover pieces as ways of their own.
export function joinedRoads(data) {
  const names = readdirSync(join(data, 'tiles')).filter((file) => file.endsWith('.json')).sort();
  const groups = new Map();
  for (const name of names) {
    const tile = JSON.parse(readFileSync(join(data, 'tiles', name), 'utf8'));
    for (const piece of tile.roads) {
      const id = piece.origId ?? piece.id;
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(piece);
    }
  }
  const roads = [];
  for (const [id, pieces] of groups) {
    const grounds = pieces.filter((piece) => !piece.bridge && !piece.area);
    for (const piece of grounds) roads.push(joinPieces(id, piece, grounds));
  }
  return roads;
}

// `piece` and every piece that chains onto it, as one road of way `id`; the chained pieces are moved out of the list.
function joinPieces(id, piece, grounds) {
  const pts = [...piece.pts];
  const rest = grounds.filter((other) => other !== piece);
  const end = () => pts[pts.length - 1];
  const start = () => pts[0];
  for (let grew = true; grew;) {
    grew = false;
    for (let k = 0; k < rest.length; k++) {
      const other = rest[k];
      const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6;
      if (near(other.pts[0], end()) || near(other.pts[other.pts.length - 1], end())) {
        pts.push(...other.pts);
        rest.splice(k, 1);
        grounds.splice(grounds.indexOf(other), 1);
        grew = true;
        break;
      }
      if (near(other.pts[other.pts.length - 1], start()) || near(other.pts[0], start())) {
        pts.unshift(...other.pts);
        rest.splice(k, 1);
        grounds.splice(grounds.indexOf(other), 1);
        grew = true;
        break;
      }
    }
  }
  return { id, cls: piece.cls, w: piece.w, pts: dropRepeats(pts) };
}

/** The cuttings of the committed frame under `data`: what the JSON holds, built from index.json, the tiles and the tunnels. */
export function rebuildCuttings(data = DATA) {
  const index = JSON.parse(readFileSync(join(data, 'index.json'), 'utf8'));
  const tunnels = JSON.parse(readFileSync(join(data, 'tunnels.json'), 'utf8')).tunnels;
  const portals = JSON.parse(readFileSync(join(data, 'portals.json'), 'utf8')).portals;
  const readTile = (id) => {
    const file = join(data, 'tiles', `${id}.zth`);
    return existsSync(file) ? readFileSync(file) : null;
  };
  const buildings = [];
  for (const file of readdirSync(join(data, 'tiles')).filter((name) => name.endsWith('.json')).sort()) {
    buildings.push(...JSON.parse(readFileSync(join(data, 'tiles', file), 'utf8')).buildings);
  }
  return {
    format: FORMAT,
    cuttings: buildCuttings({
      roads: joinedRoads(data),
      buildings,
      heightAt: tileHeightAt(index, readTile),
      tunnels: createTunnelIndex(tunnels, portals)
    })
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const baked = rebuildCuttings();
  writeFileSync(join(DATA, 'cuttings.json'), `${JSON.stringify(baked)}\n`);
  const ways = new Set(baked.cuttings.map((cutting) => cutting.road));
  let wall = 0;
  for (const cutting of baked.cuttings) {
    for (let k = 0; k + 1 < cutting.pts.length; k++) {
      const [ax, az] = cutting.pts[k];
      const [bx, bz] = cutting.pts[k + 1];
      wall += Math.hypot(bx - ax, bz - az);
    }
  }
  console.log(`${baked.cuttings.length} cuttings of ${ways.size} ways, ${(wall / 1000).toFixed(1)} km of wall`);
}