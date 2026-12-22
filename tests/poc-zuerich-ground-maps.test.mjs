// PoC Zürich (#2444): the ground maps `pipeline/aerial_bake.py` bakes from the SWISSIMAGE years. A tile that says
// `gnd` in index.json must ship both of its maps, every map is 512 x 512, and the whole set stays inside the 20 MB
// the spec budgets for it. This passes before the real run (no map is committed yet) and guards the data after it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const TILES = new URL('tiles/', DATA);
const readJson = (name) => JSON.parse(fs.readFileSync(new URL(name, DATA), 'utf8'));
const SOURCE_LINE = 'Ground colours: SWISSIMAGE © swisstopo';
const BUDGET = 20 * 1024 * 1024;

const index = readJson('index.json');
const meta = readJson('meta.json');
const mapped = Object.keys(index.tiles).filter((id) => index.tiles[id].gnd);
const mapFiles = fs.readdirSync(TILES).filter((file) => file.endsWith('.gc.webp') || file.endsWith('.gm.png'));

/** The pixel size a PNG's IHDR declares. */
function pngSize(buffer) {
  assert.equal(buffer.toString('ascii', 1, 4), 'PNG');
  assert.equal(buffer.toString('ascii', 12, 16), 'IHDR');
  return [buffer.readUInt32BE(16), buffer.readUInt32BE(20)];
}

/** The pixel size a lossy WebP's key-frame header declares (the bake writes VP8, quality 80). */
function webpSize(buffer) {
  assert.equal(buffer.toString('ascii', 0, 4), 'RIFF');
  assert.equal(buffer.toString('ascii', 8, 12), 'WEBP');
  assert.equal(buffer.toString('ascii', 12, 16), 'VP8 ');
  return [buffer.readUInt16LE(26) & 0x3fff, buffer.readUInt16LE(28) & 0x3fff];
}

test('groundMaps_untilTheBakeHasRun_noTileClaimsOne', () => {
  if (index.ground) return;   // the bake has run: the tests below guard the data it wrote
  assert.deepEqual(mapped, [], 'a tile carries gnd without index.ground');
  assert.deepEqual(mapFiles, [], 'map files are committed without index.ground');
  assert.equal(meta.sources.includes(SOURCE_LINE), false, 'the SWISSIMAGE line stands in meta.json without any map');
});

test('groundMaps_everyTileThatClaimsOne_shipsBothAtFiveTwelvePx', () => {
  if (!index.ground) return;
  assert.ok(mapped.length > 0, 'index.ground is set but no tile carries gnd');
  for (const id of mapped) {
    const colour = new URL(`${id}.gc.webp`, TILES);
    const material = new URL(`${id}.gm.png`, TILES);
    assert.ok(fs.existsSync(colour), `${id}: the colour map is missing`);
    assert.ok(fs.existsSync(material), `${id}: the material map is missing`);
    assert.deepEqual(webpSize(fs.readFileSync(colour)), [index.ground.px, index.ground.px], `${id} colour`);
    assert.deepEqual(pngSize(fs.readFileSync(material)), [index.ground.px, index.ground.px], `${id} material`);
  }
  // no orphan: a map file whose tile does not claim it would be shipped and never read
  assert.equal(mapFiles.length, mapped.length * 2, 'a map file belongs to no tile with gnd');
});

test('groundMaps_theWholeSet_staysUnderTwentyMegabytes', () => {
  if (!index.ground) return;
  const coarse = new URL('ground-coarse.webp', DATA);
  assert.ok(fs.existsSync(coarse), 'the frame has no coarse colour map');
  const bytes = mapFiles.reduce((sum, file) => sum + fs.statSync(new URL(file, TILES)).size,
    fs.statSync(coarse).size);
  assert.ok(bytes <= BUDGET, `the ground maps take ${(bytes / 1024 / 1024).toFixed(1)} MB of the 20 MB budget`);
});

test('groundMaps_theIndexAndMeta_declareThemOnce', () => {
  if (!index.ground) return;
  assert.equal(index.ground.px, 512);
  assert.deepEqual(index.ground.materials, readJson('surfaces.json').materials);
  assert.equal(meta.sources.filter((line) => line === SOURCE_LINE).length, 1);
});
