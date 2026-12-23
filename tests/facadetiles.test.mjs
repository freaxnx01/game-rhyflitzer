// #1368: the facade tile classifier and manifest -- every OSM building gets one of six types, and a tile
// role only when the manifest lists that type. Pure module, no imports from index.html.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { FACADE_TYPES, FACADE_TILES, HALL_IDS, facadeType, facadeVariant, flatWallRole, flatWallTile, markGenerated, tileFor } from '../facadetiles.js';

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

// #1969: outside Sisseln every building is flagged so 1952 hides it -- that flag says nothing about the building's age,
// so today's farmhouse keeps its farm facade
test('facadeType_hiddenOutsideTheVillage_stillTypedByItsAge', () => {
  assert.equal(facadeType(B({ modern: true, eraOut: true }), H), 'farm');
  assert.equal(facadeType(B({ modern: true }), H), 'house');
});

test('facadeType_excluded_returnsNull', () => {
  assert.equal(facadeType(B({ fc: '#a0522d' }), H), null);
  assert.equal(facadeType(B({}), { ...H, isRowHouse: () => true }), null);
  assert.equal(facadeType(B({}), { ...H, isBodenacker6: () => true }), null);
});

// #1340: the player's own house is painted with its own canvas texture (shutters, frames), so it leaves the photo path
// even when only shutters or frames are set and there is no facade colour
test('facadeType_ownHouse_null (#1340)', () => {
  assert.equal(facadeType(B({ own: { shutters: '#5a6b4a', frames: null, garage: null } }), H), null);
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

// #1629: the flat branch's wall role and tile, so the Schupfart hangar row can be a hall under 8 m
test('flatWallRole_industrialTallOrHallId_hallBandHallElseWall', () => {
  assert.equal(flatWallRole(B({ palette: 'industrial', roof: 'flat', h: 5 })), 'hallBand');
  assert.equal(flatWallRole(B({ roof: 'flat', h: 9 })), 'hall');
  assert.equal(flatWallRole(B({ roof: 'flat', h: 5.1 })), 'wall');
  assert.equal(flatWallRole(B({ id: 57688327, roof: 'flat', h: 5.1 })), 'hall');
  assert.equal(flatWallRole(B({ roof: 'flat', h: 2 })), 'wall');   // the 3 m floor keeps today's h logic
});

test('flatWallTile_hall_spansTheWholeWallHeight', () => {
  assert.deepEqual(flatWallTile('hall', 6.2), [8, 6.2]);
  assert.deepEqual(flatWallTile('wall', 6.2), [4, 3]);
  assert.deepEqual(flatWallTile('hallBand', 6.2), [4, 3]);
});

test('HALL_IDS_shipped_isTheSchupfartHangarRow', () => {
  assert.ok(HALL_IDS.has(57688327));
  assert.equal(HALL_IDS.size, 1);
});

// #2563: a generated world knows no register ages, so only what OSM calls a farm building is a farm there
test('facadeType_generatedWorld_farmOnlyWhenTagged', () => {
  const [house, farm, flat] = [B({}), B({ farm: true }), B({ roof: 'flat', h: 23 })];
  assert.equal(markGenerated([house, farm, flat]), 3);
  assert.equal(facadeType(house, H), 'house');
  assert.equal(tileFor(house, H), null);          // no photo tile: the canvas wall
  assert.equal(facadeType(farm, H), 'farm');
  assert.equal(facadeType(flat, H), 'block');
  assert.equal(facadeType(B({}), H), 'farm');     // a hand-made region: as before
});

test('flatWallRole_flats_neverAHall', () => {
  const block = (o) => flatWallRole(B({ roof: 'flat', h: 23, flats: true, ...o }));
  assert.equal(block({ gy: 2007 }), 'modernWall');
  assert.equal(block({ gy: 1990 }), 'modernWall');
  assert.equal(block({ gy: 1989 }), 'wall');
  assert.equal(block({}), 'wall');
  assert.equal(block({ gy: 2007, h: 6 }), 'modernWall');
  assert.equal(block({ gy: 2007, palette: 'industrial' }), 'hallBand');
  assert.equal(flatWallRole(B({ roof: 'flat', h: 23, gy: 2007 })), 'hall');   // not residential: as before
});
