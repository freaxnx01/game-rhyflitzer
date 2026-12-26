// #1551: the tiler CLI. Reads the world and its sidecars, cuts them with cutWorld and writes the tile files.
// node tile-world.mjs --world W --terrain T --gwr G --parks P --stations S --districts D --places PL
//   --facade-params F --meta M --tunnels TU --out DIR [--photos PH] [--walks WK] [--fixture-grid]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { parseMmh } from '../../../worlds.js';
import { TILE, FIXTURE_GRID } from '../js/zuerich-tile-grid.js';
import { LANDMARKS, FRAME_LANDMARKS } from '../js/zuerich-jump.js';
import { cutWorld } from '../js/zuerich-tile-cut.js';

const REQUIRED = ['world', 'terrain', 'gwr', 'parks', 'stations', 'districts', 'places', 'facade-params', 'meta', 'tunnels', 'out'];
const DEFAULT_PHOTOS = fileURLToPath(new URL('../facades/photos.json', import.meta.url));

function parseArgs(argv) {
  const args = {};
  for (let k = 0; k < argv.length; k++) {
    const flag = argv[k];
    if (!flag.startsWith('--')) throw new Error(`unexpected argument ${flag}`);
    const name = flag.slice(2);
    if (name === 'fixture-grid') args[name] = true;
    else if (k + 1 < argv.length) args[name] = argv[++k];
    else throw new Error(`--${name} needs a value`);
  }
  const missing = REQUIRED.filter((name) => !args[name]);
  if (missing.length) throw new Error(`missing: ${missing.map((name) => `--${name}`).join(' ')}`);
  return args;
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const gzipSize = (data) => zlib.gzipSync(data, { level: 9 }).length;

function writeFile(dir, name, data, sizes) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, data);
  sizes.raw += data.byteLength;
  sizes.gzip += gzipSize(data);
}

function writeGlobals(dir, out, meta, sizes) {
  writeFile(dir, 'coarse.zth', new Uint8Array(out.coarse), sizes);
  for (const [name, value] of [['index', out.index], ['global', out.global], ['far', out.far], ['jump', out.jump], ['map', out.map], ['meta', meta]]) {
    writeFile(dir, `${name}.json`, Buffer.from(JSON.stringify(value)), sizes);
  }
}

// Tiles are written one by one and dropped from the map, so their buffers can be collected while the rest is written.
function writeTiles(dir, tiles, sizes) {
  fs.mkdirSync(path.join(dir, 'tiles'), { recursive: true });
  for (const id of [...tiles.keys()]) {
    const tile = tiles.get(id);
    writeFile(dir, `tiles/${id}.json`, Buffer.from(JSON.stringify(tile.json)), sizes);
    writeFile(dir, `tiles/${id}.zth`, new Uint8Array(tile.zth), sizes);
    tiles.delete(id);
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const photosFile = args.photos ?? (fs.existsSync(DEFAULT_PHOTOS) ? DEFAULT_PHOTOS : null);
  const meta = readJson(args.meta);
  const inputs = {
    world: readJson(args.world), terrain: parseMmh(fs.readFileSync(args.terrain)), gwr: readJson(args.gwr), parks: readJson(args.parks),
    stations: readJson(args.stations), districts: readJson(args.districts), places: readJson(args.places),
    facadeParams: readJson(args['facade-params']), meta, tunnels: readJson(args.tunnels).tunnels,
    photos: photosFile ? readJson(photosFile) : {}, walks: args.walks ? readJson(args.walks) : null
  };
  const grid = args['fixture-grid'] ? FIXTURE_GRID : TILE;
  const out = cutWorld(inputs, grid, { landmarks: args['fixture-grid'] ? LANDMARKS : FRAME_LANDMARKS });
  fs.mkdirSync(args.out, { recursive: true });
  const sizes = { raw: 0, gzip: 0 };
  const tileCount = out.tiles.size;
  writeGlobals(args.out, out, meta, sizes);
  writeTiles(args.out, out.tiles, sizes);
  const mb = (n) => `${(n / 1048576).toFixed(2)} MB`;
  console.log(`tiles ${tileCount}, buildings ${out.index.totals.buildings}, raw ${sizes.raw} bytes (${mb(sizes.raw)}), gzip ${sizes.gzip} bytes (${mb(sizes.gzip)})`);
  console.log(`peak rss ${mb(process.memoryUsage().rss)}`);
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
