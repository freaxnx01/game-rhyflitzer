// #1661 part 3, one-off: bake the roof records of part 1 (pipeline/roof_shapes.py, pipeline/roof_shapes_zuerich.json)
// into the checked-in Zürich tiles as roof meshes (`rm`, tools/roof-mesh.mjs) -- the roof name, the rise `rr`, the
// source marker `rs` and the mesh on every listed building, the far box tops following the drawn rise, index.json byte
// counts and the swisstopo source line. A building under a rail-bridge deck (js/zuerich-under-deck.js, #1788) keeps its
// flat roof up to the deck; a building whose flat-ness changes loses `pm` and its tile the `roofs` flag, so #1630's
// aerial bake samples it again. The run is idempotent: a second run changes no file.
//   node tools/roof-shapes-tiles.mjs --records pipeline/roof_shapes_zuerich.json --skeleton <path> [--dir data]
// The skeleton package (npm `straight-skeleton` 3.0.0, CGAL as Wasm) is installed outside the repo, as tools/landmark-replaces.mjs
// takes draco, and passed by path -- nothing of it ships with the game:
//   npm i --prefix <scratch> straight-skeleton@3.0.0
//   node tools/roof-shapes-tiles.mjs --records <sidecar> --skeleton <scratch>/node_modules/straight-skeleton/dist/index.js
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { bakedRoof, loadSkeleton } from './roof-mesh.mjs';
import { drawnRise } from '../js/zuerich-building-facts.js';

const DEFAULT_DIR = fileURLToPath(new URL('../data', import.meta.url));
const SOURCE_LINE = 'Roof shapes: swissBUILDINGS3D © swisstopo';
const ROOF_BUDGETS = { msPerRoof: 20, bytesPerRoof: 300, tilesGrowth: 8 * 1024 * 1024 };

/**
 * Patches the tiles in place. `tiles` is a Map(id -> { json, zth (the .zth file's byte count), text (its .json file
 * text, for change detection; the stringified json when absent) }), `far` and `index` the parsed files. Per listed
 * building without a deck: `roof`, `rs: 'sb3d'` and `rr` + `rm` from its record (or both deleted when it comes out
 * flat); the far box top moves by the change of the drawn rise (one decimal); a building with `rs` that is no longer
 * listed loses `rm`, `rr`, `rs`; `index.tiles[id].bytes` follows the tile and the source line is added once. Returns
 * { meshed, flat, fallback: { hip, flat }, changedTiles, msPerRoof, bytesPerRoof, growth, names }.
 */
export function patchTiles({ tiles, far, index }, roofs, skeleton) {
  const fallback = { hip: 0, flat: 0 };
  const names = {};
  let meshed = 0;
  let flat = 0;
  let bakedCount = 0;
  let ms = 0;
  let rmBytes = 0;
  const changedTiles = [];
  let growth = 0;
  for (const [id, tile] of tiles) {
    const before = tile.text ?? JSON.stringify(tile.json);
    const boxes = far[id];
    const buildings = tile.json.buildings ?? [];
    for (let k = 0; k < buildings.length; k++) {
      const building = buildings[k];
      if (building.deck) continue;
      const record = roofs?.[building.id];
      const snapshot = JSON.stringify(building);
      const riseBefore = drawnRise(building);
      const flatBefore = building.roof === 'flat';
      if (!record) {
        if (building.rs !== 'sb3d') continue;                    // unlisted and never baked: as it looks today
        delete building.rm;
        delete building.rr;
        delete building.rs;
      } else if (record[0] === 'flat') {
        flat++;
        if (building.roof !== 'flat' || building.rs === 'sb3d') {
          building.roof = 'flat';
          delete building.rm;
          delete building.rr;
          delete building.rs;
        }
      } else {
        const t0 = performance.now();
        const baked = bakedRoof(building.ring, record, skeleton);
        ms += performance.now() - t0;
        bakedCount++;
        if (baked.rm) {
          meshed++;
          rmBytes += JSON.stringify(baked.rm).length;
          names[baked.roof] = (names[baked.roof] ?? 0) + 1;
          building.roof = baked.roof;
          building.rr = baked.rr;
          building.rs = 'sb3d';
          building.rm = baked.rm;
        } else {
          flat++;
          fallback[baked.fallback === 'hip' ? 'hip' : 'flat']++;
          if (building.roof !== 'flat') {
            building.roof = 'flat';
            delete building.rm;
            delete building.rr;
            delete building.rs;
          }
        }
      }
      if (JSON.stringify(building) === snapshot) continue;      // nothing changed: no far box, no flag reset
      const riseAfter = drawnRise(building);
      if (riseAfter !== riseBefore && Array.isArray(boxes?.[k])) {   // far.json lists a tile's boxes in the order of its buildings
        boxes[k][6] = Math.round((boxes[k][6] + riseAfter - riseBefore) * 10) / 10;
      }
      if (building.roof === 'flat' !== flatBefore) {
        delete building.pm;                                      // #1630 samples the colour again
        if (index?.tiles?.[id]) delete index.tiles[id].roofs;
      }
    }
    const after = JSON.stringify(tile.json);
    if (after === before) continue;
    changedTiles.push(id);
    growth += Buffer.byteLength(after) - Buffer.byteLength(before);
    if (index?.tiles?.[id]) index.tiles[id].bytes = Buffer.byteLength(after) + (tile.zth ?? 0);
  }
  if (Array.isArray(index?.sources) && !index.sources.includes(SOURCE_LINE)) index.sources.push(SOURCE_LINE);
  return {
    meshed,
    flat,
    fallback,
    changedTiles,
    msPerRoof: bakedCount ? ms / bakedCount : 0,
    bytesPerRoof: meshed ? rmBytes / meshed : 0,
    growth,
    names
  };
}

function readTiles(dir) {
  const tiles = new Map();
  const tileDir = path.join(dir, 'tiles');
  for (const name of fs.readdirSync(tileDir).filter((file) => file.endsWith('.json')).sort()) {
    const text = fs.readFileSync(path.join(tileDir, name), 'utf8');
    tiles.set(name.replace(/\.json$/, ''), {
      json: JSON.parse(text),
      zth: fs.statSync(path.join(tileDir, name.replace(/\.json$/, '.zth'))).size,
      text
    });
  }
  return tiles;
}

const arg = (argv, name) => {
  const at = argv.indexOf(`--${name}`);
  return at !== -1 ? argv[at + 1] : undefined;
};

async function main() {
  const argv = process.argv.slice(2);
  const recordsPath = arg(argv, 'records');
  const skeletonPath = arg(argv, 'skeleton');
  if (!recordsPath || !skeletonPath) throw new Error('usage: node tools/roof-shapes-tiles.mjs --records <sidecar> --skeleton <path> [--dir data]');
  const dir = arg(argv, 'dir') ?? DEFAULT_DIR;
  const roofs = JSON.parse(fs.readFileSync(recordsPath, 'utf8')).roofs ?? {};
  const skeleton = await loadSkeleton(skeletonPath);
  const input = {
    tiles: readTiles(dir),
    far: JSON.parse(fs.readFileSync(path.join(dir, 'far.json'), 'utf8')),
    index: JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'))
  };
  const farBefore = JSON.stringify(input.far);
  const indexBefore = JSON.stringify(input.index);
  const stats = patchTiles(input, roofs, skeleton);
  for (const id of stats.changedTiles) {
    fs.writeFileSync(path.join(dir, 'tiles', `${id}.json`), JSON.stringify(input.tiles.get(id).json));
  }
  if (JSON.stringify(input.far) !== farBefore) fs.writeFileSync(path.join(dir, 'far.json'), JSON.stringify(input.far));
  if (JSON.stringify(input.index) !== indexBefore) fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(input.index));
  const names = Object.entries(stats.names).map(([name, count]) => `${name} ${count}`).join(', ') || '(none)';
  console.log(`meshed: ${stats.meshed} (${names}), flat: ${stats.flat}`);
  console.log(`fallbacks: hip ${stats.fallback.hip}, flat ${stats.fallback.flat}`);
  console.log(`tiles written: ${stats.changedTiles.length} (${stats.changedTiles.join(', ') || 'none'})`);
  console.log(`skeleton: ${stats.msPerRoof.toFixed(1)} ms/roof (budget ${ROOF_BUDGETS.msPerRoof})`);
  console.log(`rm: ${stats.bytesPerRoof.toFixed(0)} B/roof (budget ${ROOF_BUDGETS.bytesPerRoof})`);
  console.log(`tiles growth: ${(stats.growth / 1024 / 1024).toFixed(2)} MB (budget ${(ROOF_BUDGETS.tilesGrowth / 1024 / 1024).toFixed(0)} MB)`);
  if (stats.msPerRoof > ROOF_BUDGETS.msPerRoof || stats.bytesPerRoof > ROOF_BUDGETS.bytesPerRoof || stats.growth > ROOF_BUDGETS.tilesGrowth) {
    console.error('roof bake over budget');
    process.exit(1);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main();
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
