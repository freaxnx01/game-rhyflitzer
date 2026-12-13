// #1788, one-off: patch the checked-in Zürich tiles so a building under a rail-bridge deck (the Im Viadukt arches, the
// Markthalle) draws flat up to the deck's underside instead of as a gable house the rails run through. cutWorld
// (js/zuerich-tile-cut.js) applies the same rule for a future regeneration; this tool only touches the tiles already checked
// in, since the full world (world.json) is not in this repo.
//   node tools/under-deck-tiles.mjs [dir]   (default: poc/webgpu-zuerich/data)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { heightAt } from '../js/zuerich-geom.js';
import { parseZth } from '../js/zuerich-zth.js';
import { underDeckAll } from '../js/zuerich-under-deck.js';

const DEFAULT_DIR = fileURLToPath(new URL('../data', import.meta.url));

// Whether `after` is the same drawing as `before` (already a deck, at the same height): a second run's underDeck recomputes a
// fresh object with the same values, which this tells apart from a real change.
const sameDeck = (before, after) => before.deck === true && before.roof === 'flat' && before.rh === 0 && before.h === after.h;

/**
 * Patches every tile's `json.buildings` in place for the rule in js/zuerich-under-deck.js: a building needs the bridge tracks
 * of every tile (its home tile often lacks the track over it), gathered once from all of `tiles` before any tile is patched.
 * `tiles` is Map(id -> { json, zth (parsed, see zuerich-zth.js parseZth) }). Returns { changed, dropped } (building ids); a
 * building already drawn as its rule would draw it again (see sameDeck) is left as the same object and not reported.
 */
export function patchTiles(tiles) {
  const tracks = [...tiles.values()].flatMap((tile) => tile.json.rail.tracks);
  const changed = [];
  const dropped = [];
  for (const tile of tiles.values()) {
    const groundAt = (x, z) => heightAt(tile.zth, x, z);
    const before = tile.json.buildings;
    const byId = new Map(before.map((building) => [building.id, building]));
    const result = underDeckAll(before, tracks, groundAt);
    tile.json.buildings = result.buildings.map((building) => {
      const old = byId.get(building.id);
      return old !== building && sameDeck(old, building) ? old : building;
    });
    for (const building of tile.json.buildings) if (building !== byId.get(building.id)) changed.push(building.id);
    dropped.push(...result.dropped);
  }
  return { changed, dropped };
}

function readTiles(dir) {
  const tiles = new Map();
  for (const name of fs.readdirSync(path.join(dir, 'tiles')).filter((n) => n.endsWith('.json'))) {
    const id = name.replace('.json', '');
    const json = JSON.parse(fs.readFileSync(path.join(dir, 'tiles', name), 'utf8'));
    const zth = parseZth(fs.readFileSync(path.join(dir, 'tiles', `${id}.zth`)));
    tiles.set(id, { json, zth });
  }
  return tiles;
}

// A tile whose buildings array came out with a different element somewhere (a real change or a drop), not just a new array.
function tileTouched(tile, originalBuildings) {
  return tile.json.buildings.length !== originalBuildings.length || tile.json.buildings.some((building, i) => building !== originalBuildings[i]);
}

function main() {
  const dir = process.argv[2] ?? DEFAULT_DIR;
  const tiles = readTiles(dir);
  const originals = new Map([...tiles].map(([id, tile]) => [id, tile.json.buildings]));
  const { changed, dropped } = patchTiles(tiles);
  const touched = [...tiles].filter(([id, tile]) => tileTouched(tile, originals.get(id))).map(([id]) => id);
  for (const id of touched) fs.writeFileSync(path.join(dir, 'tiles', `${id}.json`), JSON.stringify(tiles.get(id).json));
  console.log(`changed: ${changed.join(', ') || '(none)'}`);
  console.log(`dropped: ${dropped.join(', ') || '(none)'}`);
  console.log(`tiles written: ${touched.sort().join(', ') || '(none)'}`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
