// #1368: the facade tile classifier and manifest -- every OSM building gets one of six types, and a tile
// role only when the manifest lists that type. Pure module, no imports from index.html.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { FACADE_TYPES, FACADE_TILES, facadeType, facadeVariant, tileFor } from '../facadetiles.js';

const H = { pitched: new Set(['gable', 'hipped']), isRowHouse: () => false, isBodenacker6: () => false };
const B = (o) => ({ id: 1, palette: 'village', roof: 'gable', h: 6, ...o });

test('facadeType_eachRule_matchesSpecTable', () => {
  assert.equal(facadeType(B({ use: 'school', palette: 'industrial' }), H), 'public');   // use beats industrial
  assert.equal(facadeType(B({ palette: 'industrial', roof: 'flat' }), H), 'industrial');
  assert.equal(facadeType(B({}), H), 'farm');                    // no modern flag: 1952 houses too
  assert.equal(facadeType(B({ roof: 'hipped', modern: true }), H), 'house');
  assert.equal(facadeType(B({ roof: 'flat', h: 8.5 }), H), 'block');
  assert.equal(facadeType(B({ roof: 'flat', h: 8 }), H), 'low');
});

test('facadeType_excluded_returnsNull', () => {
  assert.equal(facadeType(B({ fc: '#a0522d' }), H), null);
  assert.equal(facadeType(B({}), { ...H, isRowHouse: () => true }), null);
  assert.equal(facadeType(B({}), { ...H, isBodenacker6: () => true }), null);
});

test('facadeVariant_anyId_stableAndInRange', () => {
  for (const id of [0, 1, 171822842, -5, 2 ** 53 - 1, 'w123']) {
    const v = facadeVariant(id, 3); assert.ok(Number.isInteger(v) && v >= 0 && v < 3); assert.equal(facadeVariant(id, 3), v);
  }
  assert.equal(facadeVariant(42, 1), 0);
});

test('tileFor_emptyManifest_null', () => assert.equal(tileFor(B({}), H, {}), null));

test('tileFor_listedType_variantAndDoor', () =>
  assert.deepEqual(tileFor(B({ id: 7, modern: true }), H, { house: { variants: 1, door: true } }), { type: 'house', n: 1, door: true }));

test('FACADE_TYPES_shipped_isTheSixTypes', () =>
  assert.deepEqual(FACADE_TYPES, ['public', 'industrial', 'farm', 'house', 'block', 'low']));

test('FACADE_TILES_shipped_isFarmOnly', () => assert.deepEqual(FACADE_TILES, { farm: { variants: 1, door: false } }));

test('FACADE_TILES_shipped_everyTileFileExists', () => {
  for (const [type, entry] of Object.entries(FACADE_TILES)) for (let n = 1; n <= entry.variants; n++) {
    const names = [`${type}_${n}`, ...(entry.door ? [`${type}_${n}_door`] : [])];
    for (const name of names) for (const suffix of ['', '@2x'])
      assert.ok(existsSync(new URL(`../textures/facades/${name}${suffix}.png`, import.meta.url)), `${name}${suffix}.png`);
  }
});
