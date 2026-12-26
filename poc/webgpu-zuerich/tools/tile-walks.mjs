#!/usr/bin/env node
// #1634: patches the committed Zürich tiles with the AV sidewalks and traffic islands (pipeline/av_walks.py's
// walks.json) in place -- there is no committed build/world.json to re-tile from a full cutWorld run
// (poc/webgpu-zuerich/README.md, Tiles section). Safe to run again: a tile without walks after the clip loses the
// key it may have carried from an earlier run, and the source line is added to data/meta.json only once.
//
//     node poc/webgpu-zuerich/tools/tile-walks.mjs --walks build/walks.json --tiles data/tiles --meta data/meta.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseWalks, cutWalks } from '../js/zuerich-walks.js';

export const SOURCE_LINE = 'Sidewalks and traffic islands: Amtliche Vermessung © Kanton Zürich';

function parseArgs(argv) {
  const args = {};
  for (let k = 0; k < argv.length; k++) {
    const flag = argv[k];
    if (!flag.startsWith('--')) throw new Error(`unexpected argument ${flag}`);
    const name = flag.slice(2);
    if (k + 1 < argv.length) args[name] = argv[++k];
    else throw new Error(`--${name} needs a value`);
  }
  const missing = ['walks', 'tiles', 'meta'].filter((name) => !args[name]);
  if (missing.length) throw new Error(`missing: ${missing.map((name) => `--${name}`).join(' ')}`);
  return args;
}

function addSourceLine(metaFile) {
  const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  const sources = Array.isArray(meta.sources) ? meta.sources : [];
  if (!sources.includes(SOURCE_LINE)) sources.push(SOURCE_LINE);
  fs.writeFileSync(metaFile, JSON.stringify({ ...meta, sources }));   // compact, as the pipeline writes it
}

/**
 * Patches every tile JSON in `dir` with its clipped share of `doc` (an AV walks document, `parseWalks`'s input): a
 * tile the clip reaches gets `walks` set to the clipped records, any other tile loses the key (so re-running after a
 * frame change never leaves a stale walk behind). Adds `SOURCE_LINE` to `metaFile`'s `sources` once. Returns
 * `{ tiles, walks }`: the tile count carrying walks after the patch, and the total walk record count across them.
 */
export function patchTiles(dir, doc, metaFile) {
  const { walks } = parseWalks(doc);
  let tiles = 0;
  let total = 0;
  for (const name of fs.readdirSync(dir).filter((entry) => entry.endsWith('.json'))) {
    const file = path.join(dir, name);
    const tile = JSON.parse(fs.readFileSync(file, 'utf8'));
    const cut = cutWalks(walks, tile.box);
    if (cut.length > 0) {
      tile.walks = cut;
      tiles++;
      total += cut.length;
    } else {
      delete tile.walks;
    }
    fs.writeFileSync(file, JSON.stringify(tile));
  }
  if (metaFile) addSourceLine(metaFile);
  return { tiles, walks: total };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = parseArgs(process.argv.slice(2));
  const doc = JSON.parse(fs.readFileSync(args.walks, 'utf8'));
  const { tiles, walks } = patchTiles(args.tiles, doc, args.meta);
  console.log(`${tiles} tiles patched, ${walks} walks`);
}
