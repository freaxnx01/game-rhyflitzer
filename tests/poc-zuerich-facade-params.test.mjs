import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  hexToLinear, parseFacadeParams, fitBaysTo, streetBays, MIN_DERIVED_BAY, nextFacadeMode, usableFacadeMode, SHAPE_CODE, GROUND_CODE
} from '../poc/webgpu-zuerich/js/zuerich-facade-params.js';

const entry = (over = {}) => ({
  plaster: '#ffffff', frame: '#000000', shutters: null, bays: 4,
  window: { w: 0.4, h: 0.5, shape: 'rect' }, cornice: false, balcony: false, ground: 'shop', ...over
});

test('hexToLinear_whiteAndBlack', () => {
  assert.deepEqual(hexToLinear('#ffffff'), [1, 1, 1]);
  assert.deepEqual(hexToLinear('#000000'), [0, 0, 0]);
});

test('hexToLinear_midGrey_isGammaDecoded', () => {
  const [r] = hexToLinear('#808080');
  assert.ok(Math.abs(r - 0.2158) < 1e-3, String(r));
});

test('hexToLinear_badInput_isNull', () => {
  for (const bad of ['', 'red', '#12345', '#gggggg', null, undefined, 7]) assert.equal(hexToLinear(bad), null, String(bad));
});

test('parseFacadeParams_validEntry_isKept', () => {
  const parsed = parseFacadeParams({ buildings: { 42: entry({ shutters: '#ff0000', cornice: true, balcony: true, ground: 'arcade' }) } });
  const look = parsed.get('42');
  assert.deepEqual(look.plaster, [1, 1, 1]);
  assert.deepEqual(look.shutters, [1, 0, 0]);
  assert.equal(look.bays, 4);
  assert.equal(look.cornice, true);
  assert.equal(look.balcony, true);
  assert.equal(look.ground, 'arcade');
  assert.equal(look.shape, 'rect');
});

test('parseFacadeParams_nullShutters_staysNull', () => {
  assert.equal(parseFacadeParams({ buildings: { 1: entry() } }).get('1').shutters, null);
});

test('parseFacadeParams_clampsFractions', () => {
  const look = parseFacadeParams({ buildings: { 1: entry({ window: { w: 3, h: -1, shape: 'rect' } }) } }).get('1');
  assert.ok(look.w <= 0.95 && look.w >= 0.15, String(look.w));
  assert.ok(look.h <= 0.8 && look.h >= 0.15, String(look.h));
});

test('parseFacadeParams_unknownShape_isRect', () => {
  assert.equal(parseFacadeParams({ buildings: { 1: entry({ window: { w: 0.4, h: 0.5, shape: 'round' } }) } }).get('1').shape, 'rect');
  assert.equal(parseFacadeParams({ buildings: { 1: entry({ window: { w: 0.4, h: 0.5, shape: 'arch' } }) } }).get('1').shape, 'arch');
  assert.equal(parseFacadeParams({ buildings: { 1: entry({ window: { w: 0.4, h: 0.5, shape: 'band' } }) } }).get('1').shape, 'band');
});

test('parseFacadeParams_badEntry_isIgnored', () => {
  const parsed = parseFacadeParams({ buildings: {
    1: entry({ plaster: 'nope' }), 2: entry({ frame: null }), 3: entry({ bays: 0 }), 4: entry({ bays: 'x' }),
    5: null, 6: 'text', 7: entry({ window: null }), 8: entry({ ground: 'cellar' }), 9: entry()
  } });
  assert.deepEqual([...parsed.keys()], ['9']);
});

test('parseFacadeParams_missingFile_isEmpty', () => {
  for (const input of [{}, null, undefined, [], { buildings: null }, { buildings: [] }, 'x']) {
    assert.equal(parseFacadeParams(input).size, 0);
  }
});

test('parseFacadeParams_badShutterColour_isIgnoredEntry', () => {
  assert.equal(parseFacadeParams({ buildings: { 1: entry({ shutters: 'green' }) } }).size, 0);
});

test('codes_areDistinct', () => {
  assert.equal(new Set(Object.values(SHAPE_CODE)).size, 3);
  assert.equal(new Set(Object.values(GROUND_CODE)).size, 3);
});

test('fitBaysTo_wholeBaysOfTheStreetWidth', () => {
  const { bays, bayWidth } = fitBaysTo(10.4, 2.6);
  assert.equal(bays, 4);
  assert.ok(Math.abs(bayWidth - 2.6) < 1e-9);
  const odd = fitBaysTo(11, 2.6);
  assert.equal(odd.bays, 4);
  assert.ok(Math.abs(odd.bayWidth * odd.bays - 11) < 1e-9);
});

test('fitBaysTo_shortWall_isPlain', () => {
  assert.deepEqual(fitBaysTo(1.0, 3), { bays: 0, bayWidth: 0 });
  assert.deepEqual(fitBaysTo(0, 3), { bays: 0, bayWidth: 0 });
  assert.deepEqual(fitBaysTo(5, 0), { bays: 0, bayWidth: 0 });
});

test('shippedFile_everyEntryParses', () => {
  const json = JSON.parse(readFileSync(new URL('../poc/webgpu-zuerich/data/facade-params.json', import.meta.url), 'utf8'));
  const parsed = parseFacadeParams(json);
  assert.equal(parsed.size, Object.keys(json.buildings).length);
  const photos = JSON.parse(readFileSync(new URL('../poc/webgpu-zuerich/facades/photos.json', import.meta.url), 'utf8'));
  for (const id of parsed.keys()) assert.ok(Object.hasOwn(photos, id), id);
});

test('nextFacadeMode_cyclesPhotoDerivedProcedural', () => {
  const all = { photo: 21, derived: 21 };
  assert.equal(nextFacadeMode('photo', all), 'derived');
  assert.equal(nextFacadeMode('derived', all), 'procedural');
  assert.equal(nextFacadeMode('procedural', all), 'photo');
});

test('nextFacadeMode_skipsModesWithoutHouses', () => {
  assert.equal(nextFacadeMode('procedural', { photo: 0, derived: 3 }), 'derived');
  assert.equal(nextFacadeMode('derived', { photo: 0, derived: 3 }), 'procedural');
  assert.equal(nextFacadeMode('procedural', { photo: 0, derived: 0 }), 'procedural');
});

test('usableFacadeMode_fallsBackToProcedural', () => {
  assert.equal(usableFacadeMode('derived', { photo: 5, derived: 0 }), 'procedural');
  assert.equal(usableFacadeMode('photo', { photo: 5, derived: 0 }), 'photo');
  assert.equal(usableFacadeMode('nonsense', { photo: 5, derived: 5 }), 'procedural');
});

// #1572: the photo's bay count is for the whole house front; the footprint's street edge can be a short piece of it
test('streetBays_282514039_eightBaysReadOffThePhoto_onAWallOf4m40_areTwo', () => {
  assert.equal(streetBays(8, 4.4), 2);
  assert.ok(4.4 / streetBays(8, 4.4) >= MIN_DERIVED_BAY);
});

test('streetBays_wallWideEnough_keepsThePhotosCount_andNeverUnderOne', () => {
  assert.equal(streetBays(6, 10.3), 6);
  assert.equal(streetBays(8, 36.7), 8);
  assert.equal(streetBays(4, 1.0), 1);
});
