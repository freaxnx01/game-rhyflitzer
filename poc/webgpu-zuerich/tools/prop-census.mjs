#!/usr/bin/env node
// #2780: counts the solid props of the whole Zürich frame -- lamp posts and masts, forest, park and street trees, signal masts,
// bridge piers -- and how many stand on a carriageway (propOnRoad, where the car does not collide with them), from the committed
// tiles, with the very functions the tile stages draw them with. A tile's props are gathered with the stages' own lists
// (lamps: realLampSpots + lampProps; trees: treeSpots, streetTreeRows, dedupeParkTrees + treeProps; signals: the tile's traffic
// bucket + signalProps; piers: bridgeBuffers + pierProps), the ground is the terrain.
//
//     node poc/webgpu-zuerich/tools/prop-census.mjs [--data poc/webgpu-zuerich/data] [--list 20]
//
// Memory: the whole frame's tiles are loaded (about 1.5 GB); run it under a cap, e.g. `systemd-run --user --scope -q -p MemoryMax=4G -p MemorySwapMax=0`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTiledWorld } from '../js/zuerich-tiled-world.js';
import { parseTraffic, bucketTraffic } from '../js/zuerich-traffic.js';
import { tileId } from '../js/zuerich-tile-grid.js';
import { realLampSpots, lampProps } from '../js/zuerich-roads.js';
import { treeSpots, treeProps } from '../js/zuerich-trees.js';
import { streetTreeRows, dedupeParkTrees } from '../js/zuerich-street-trees.js';
import { signalProps } from '../js/zuerich-signal-mesh.js';
import { bridgeBuffers, pierProps } from '../js/zuerich-bridge-mesh.js';
import { bridgesFromPieces } from '../js/zuerich-bridges.js';
import { propOnRoad } from '../js/zuerich-props.js';

function parseArgs(argv) {
  const args = { data: path.join(path.dirname(fileURLToPath(import.meta.url)), '../data'), list: '12' };
  for (let k = 0; k < argv.length; k += 2) args[argv[k].replace(/^--/, '')] = argv[k + 1];
  return args;
}

const args = parseArgs(process.argv.slice(2));
const readJson = (name) => JSON.parse(fs.readFileSync(path.join(args.data, name)));
const index = readJson('index.json');
const grid = index.tile;
const traffic = bucketTraffic(parseTraffic(readJson('traffic.json')), grid);
const world = createTiledWorld({
  index, coarse: fs.readFileSync(path.join(args.data, 'coarse.zth')).buffer.slice(0), global: readJson('global.json'), grid, traffic
});
for (const id of Object.keys(index.tiles)) {
  const base = path.join(args.data, 'tiles', id);
  if (!fs.existsSync(`${base}.json`)) continue;
  const zth = fs.readFileSync(`${base}.zth`);
  const trees = fs.existsSync(path.join(args.data, 'trees', `${id}.json`)) ? readJson(`trees/${id}.json`).trees : [];
  world.addTile(id, { json: fs.readFileSync(`${base}.json`, 'utf8'), zth: zth.buffer.slice(zth.byteOffset, zth.byteOffset + zth.byteLength), trees });
}

// the deck areas' undersides are triangulated by three's ShapeUtils, which node has not: the piers do not need them
const noTriangles = { THREE: { Vector2: class { constructor(x, y) { this.x = x; this.y = y; } }, ShapeUtils: { triangulateShape: () => [] } } };
const tally = new Map();
const onRoadList = [];
function count(kind, props) {
  const row = tally.get(kind) ?? { total: 0, onRoad: 0, roadClasses: new Map() };
  tally.set(kind, row);
  for (const prop of props) {
    row.total++;
    const road = propOnRoad(prop, world.roadsNear(prop.x, prop.z, 12));
    if (!road) continue;
    row.onRoad++;
    onRoadList.push({ kind, x: Math.round(prop.x), z: Math.round(prop.z) });
  }
}

const heightAt = world.heightAt;
for (const id of world.loadedIds()) {
  const tile = world.tile(id);
  const lamps = realLampSpots(tile.data.lamps ?? []).map((spot) => ({ ...spot, ground: heightAt(spot.x, spot.z) }));
  const fromLamps = lampProps(lamps, heightAt);
  count('lamp post', fromLamps.filter((p) => p.kind === 'lamp'));
  count('lamp mast (span wire)', fromLamps.filter((p) => p.kind === 'mast'));
  const rows = streetTreeRows(tile);
  const parkSpots = dedupeParkTrees(tile.data.parkTrees ?? [], rows);
  const fromTrees = treeProps(treeSpots(tile), rows, parkSpots, heightAt);
  for (const [kind, label] of [['forestTree', 'forest tree'], ['parkTree', 'park tree'], ['streetTree', 'street tree']]) count(label, fromTrees.filter((p) => p.kind === kind));
  const heads = tile.data.traffic.heads;
  const masts = signalProps(heads, heads.map((head) => heightAt(head.x, head.z)));
  count('signal mast', masts.filter((p) => p.kind === 'signalMast'));
  count('pedestrian signal mast', masts.filter((p) => p.kind === 'pedMast'));
  const { pieces, areas } = bridgesFromPieces(tile.data.bridges, heightAt);
  count('bridge pier', pierProps(bridgeBuffers(pieces, areas, heightAt, noTriangles).piers));
}

const pad = (v, n) => String(v).padStart(n);
console.log(`${'prop'.padEnd(26)}${pad('total', 8)}${pad('on road', 9)}${pad('solid', 8)}${pad('on road %', 11)}`);
let total = 0, onRoad = 0;
for (const [kind, row] of tally) {
  console.log(`${kind.padEnd(26)}${pad(row.total, 8)}${pad(row.onRoad, 9)}${pad(row.total - row.onRoad, 8)}${pad((100 * row.onRoad / Math.max(1, row.total)).toFixed(1), 11)}`);
  total += row.total;
  onRoad += row.onRoad;
}
console.log(`${'all'.padEnd(26)}${pad(total, 8)}${pad(onRoad, 9)}${pad(total - onRoad, 8)}`);
console.log(`tiles: ${world.loadedIds().length}`);
if (Number(args.list) > 0) {
  console.log(`first ${args.list} props on a carriageway (kind x z):`);
  for (const item of onRoadList.filter((p) => !p.kind.includes('tree')).slice(0, Number(args.list))) console.log(`  ${item.kind} ${item.x} ${item.z}`);
}
