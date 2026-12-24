#!/usr/bin/env node
// PoC Zürich (#1989): bakes data/cuttings.json (format CUT1) -- the street cuttings, the runs of a road side that lie well below
// the ground beside them, found over the committed 4 m tile heights (see js/zuerich-cuttings.js for the rule and why the runs are
// baked rather than found at runtime). Reads data/index.json, data/tiles/*.json, data/tiles/*.zth, data/tunnels.json and
// data/portals.json only; it runs in seconds on any machine and regenerates no tiles.
//
//     node poc/webgpu-zuerich/tools/cuttings.mjs
//
// Run it after a re-tile: tests/poc-zuerich-cuttings-data.test.mjs rebuilds the file and turns red when it is stale.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCuttings } from '../js/zuerich-cuttings.js';
import { createTunnelIndex } from '../js/zuerich-tunnels.js';
import { tileHeightAt } from '../js/zuerich-portal-heights.js';
import { gradedHeightAt } from '../js/zuerich-portal-batter.js';
import { tileId } from '../js/zuerich-tile-grid.js';

const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');

export const FORMAT = 'CUT1';

const samePoint = (one, other) => one[0] === other[0] && one[1] === other[1];

/**
 * The pieces of one road joined back into the polylines they were cut from: the tiler files a way that crosses a tile edge as a
 * piece per tile, each ending exactly where the next one starts. A way that leaves the frame and comes back has pieces that
 * cannot be joined; they stay separate chains, and the detection then runs along each of them on its own.
 */
function chained(pieces) {
  const rest = pieces.slice(1);
  const chains = [pieces[0].slice()];
  for (;;) {
    const chain = chains[chains.length - 1];
    const next = rest.findIndex((piece) => samePoint(piece[0], chain[chain.length - 1]) || samePoint(piece[piece.length - 1], chain[0]));
    if (next < 0) {
      if (rest.length === 0) return chains;
      chains.push(rest.shift().slice());
      continue;
    }
    const piece = rest.splice(next, 1)[0];
    if (samePoint(piece[0], chain[chain.length - 1])) chain.push(...piece.slice(1));
    else chain.unshift(...piece.slice(0, -1));
  }
}

/** The tiles' roads as whole ways: one entry per chain of pieces, keeping the first piece's own fields. #1877: exported for
 * the road bed bake. */
export function joinedRoads(tiles) {
  const byId = new Map();
  for (const tile of tiles) {
    for (const road of tile.roads) {
      const found = byId.get(road.id);
      if (found) found.pieces.push(road.pts);
      else byId.set(road.id, { road, pieces: [road.pts] });
    }
  }
  return [...byId.values()].flatMap(({ road, pieces }) => chained(pieces).map((pts) => ({ ...road, pts })));
}

/** The tiles' buildings, each once (a footprint on a tile edge is filed in both tiles). */
function joinedBuildings(tiles) {
  const byId = new Map();
  for (const tile of tiles) {
    for (const building of tile.buildings) byId.set(building.id, building);
  }
  return [...byId.values()];
}

/**
 * The ground the bake reads under `data`: the committed 4 m tile heights with #2073's batter beside the hill portals' wings
 * written in (gradeTile does the same to a tile when the page loads it), so what the bake measures is what the page draws.
 * NaN outside the frame.
 */
export function bakeHeightAt(data = DATA) {
  const index = JSON.parse(readFileSync(join(data, 'index.json'), 'utf8'));
  const portals = JSON.parse(readFileSync(join(data, 'portals.json'), 'utf8')).portals;
  const readTile = (id) => {
    const file = join(data, 'tiles', `${id}.zth`);
    return existsSync(file) ? readFileSync(file) : null;
  };
  const lattice = { x0: index.tile.x0, z0: index.tile.z0, step: index.step };
  return gradedHeightAt(tileHeightAt(index, readTile), lattice, portals.flatMap((portal) => portal.batter ?? []));
}

/** The cuttings of the committed frame under `data`: what the JSON holds, built from index.json, tiles/* and tunnels.json.
 * `options` reaches buildCuttings (runInCuttings, runInSkip) for tests that bake against other lists. */
export function rebuildCuttings(data = DATA, options = {}) {
  const index = JSON.parse(readFileSync(join(data, 'index.json'), 'utf8'));
  const tunnels = JSON.parse(readFileSync(join(data, 'tunnels.json'), 'utf8')).tunnels;
  const portals = JSON.parse(readFileSync(join(data, 'portals.json'), 'utf8')).portals;
  const tiles = [];
  for (let j = 0; j < index.tile.rows; j++) {
    for (let i = 0; i < index.tile.cols; i++) {
      const file = join(data, 'tiles', `${tileId(i, j)}.json`);
      if (existsSync(file)) tiles.push(JSON.parse(readFileSync(file, 'utf8')));
    }
  }
  return {
    format: FORMAT,
    cuttings: buildCuttings({
      roads: joinedRoads(tiles),
      buildings: joinedBuildings(tiles),
      heightAt: bakeHeightAt(data),
      tunnels: createTunnelIndex(tunnels, portals),
      ...options
    })
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const baked = rebuildCuttings();
  writeFileSync(join(DATA, 'cuttings.json'), `${JSON.stringify(baked)}\n`);
  const metres = baked.cuttings.reduce((sum, cutting) => sum + cutting.pts.slice(1)
    .reduce((run, _, k) => run + Math.hypot(cutting.pts[k + 1][0] - cutting.pts[k][0], cutting.pts[k + 1][1] - cutting.pts[k][1]), 0), 0);
  console.log(`${baked.cuttings.length} cuttings, ${Math.round(metres)} m of wall`);
}
