import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ERAS, BAY_WIDTH, MIN_BAY, eraOf, categoryOf, fitBays, storeys, facadeLookup, facadeSource, photoBand, photoBandAbove,
} from '../poc/webgpu-zuerich/js/zuerich-facade-rules.js';

test('eraOf_boundaries', () => {
  assert.equal(eraOf(1849), 'pre1850');
  assert.equal(eraOf(1850), 'gruenderzeit');
  assert.equal(eraOf(1918), 'gruenderzeit');
  assert.equal(eraOf(1919), 'interwar');
  assert.equal(eraOf(1960), 'interwar');
  assert.equal(eraOf(1961), 'postwar');
  assert.equal(eraOf(1990), 'postwar');
  assert.equal(eraOf(1991), 'modern');
});

test('eraOf_noYear_isUnknown', () => {
  assert.equal(eraOf(null), 'unknown');
  assert.equal(eraOf(undefined), 'unknown');
  assert.equal(eraOf(NaN), 'unknown');
});

test('categoryOf_codes', () => {
  assert.equal(categoryOf(1020, null), 'residential');
  assert.equal(categoryOf(1030, null), 'mixed');
  assert.equal(categoryOf(1040, null), 'mixed');
  assert.equal(categoryOf(1060, 1263), 'public');
  assert.equal(categoryOf(1060, 1274), 'public');
  assert.equal(categoryOf(1060, 1220), 'mixed');
  assert.equal(categoryOf(1010, null), 'other');
  assert.equal(categoryOf(1080, null), 'other');
  assert.equal(categoryOf(null, null), 'unknown');
});

test('fitBays_wholeBays', () => {
  const { bays, bayWidth } = fitBays(10.4, 'pre1850');
  assert.equal(bays, 4);
  assert.ok(Math.abs(bayWidth - 2.6) < 1e-9);
});

test('fitBays_shortWall_hasNoBays', () => {
  assert.deepEqual(fitBays(1.5, 'gruenderzeit'), { bays: 0, bayWidth: 0 });
});

test('fitBays_neverUnderMinBay', () => {
  for (const era of ERAS) {
    for (let i = 5; i <= 400; i++) {
      const { bays, bayWidth } = fitBays(i / 10, era);
      assert.ok(Number.isFinite(bayWidth));
      assert.ok(bays === 0 || bayWidth >= MIN_BAY, `${era} ${i / 10}`);
    }
  }
});

test('bayWidth_coversEveryEra', () => {
  for (const era of ERAS) assert.ok(BAY_WIDTH[era] > 0);
});

test('storeys_atLeastOne', () => {
  assert.equal(storeys(2, 'modern'), 1);
});

test('storeys_floorHeightByEra', () => {
  assert.equal(storeys(17, 'gruenderzeit'), 5);
  assert.equal(storeys(15, 'postwar'), 5);
});

test('facadeLookup_missing_isUnknown', () => {
  assert.deepEqual(facadeLookup({}, 7), { era: 'unknown', category: 'unknown' });
  assert.deepEqual(facadeLookup(null, 7), { era: 'unknown', category: 'unknown' });
});

test('facadeLookup_present_mapsEraAndCategory', () => {
  const gwr = { 7: { year: 1890, gkat: 1030, gklas: 1122 } };
  assert.deepEqual(facadeLookup(gwr, 7), { era: 'gruenderzeit', category: 'mixed' });
  assert.deepEqual(facadeLookup(gwr, '7'), { era: 'gruenderzeit', category: 'mixed' });
});

test('facadeSource_photoMode_withCrop_isPhoto', () => {
  assert.equal(facadeSource('42', { 42: { file: '42.jpg' } }, 'photo'), 'photo');
});

test('facadeSource_rejectedCrop_isProcedural', () => {
  assert.equal(facadeSource('43', { 42: { file: '42.jpg' } }, 'photo'), 'procedural');
  assert.equal(facadeSource('43', null, 'photo'), 'procedural');
});

test('facadeSource_proceduralMode_isProcedural', () => {
  assert.equal(facadeSource('42', { 42: { file: '42.jpg' } }, 'procedural'), 'procedural');
});

test('photoBand_aboveTheGroundStorey_startsAtOneStoreyAndTheMatchingTextureFraction', () => {
  // 13.6 m of pre-1850 wall: 4 storeys of 3.4 m, the photo covers the upper three
  const band = photoBand(13.6, 'pre1850');
  assert.ok(Math.abs(band.offset - 3.4) < 1e-9);
  assert.ok(Math.abs(band.v0 - 0.25) < 1e-9);
  // the upper floors keep their scale: texture share equals wall share
  assert.ok(Math.abs((13.6 - band.offset) / 13.6 - (1 - band.v0)) < 1e-9);
});

test('photoBand_withOneStoreyOnly_hasNoUpperFloorsToShow', () => {
  assert.equal(photoBand(3.2, 'pre1850'), null);
  assert.equal(photoBand(2.4, 'modern'), null);
});

test('photoBandAbove_rowsStartAtTheGround_bandUnchanged', () => {
  const band = photoBand(13.6, 'pre1850');
  assert.equal(photoBandAbove(band, 0, 13.6), band);
  assert.equal(photoBandAbove(band, band.offset, 13.6), band);
  assert.equal(photoBandAbove(null, 3, 13.6), null);
});

test('photoBandAbove_rowsTwoStoreysUp_bandStartsThere_textureCutToMatch', () => {
  // #1543: 4 storeys of 3.4 m; the crop maps v0 0.25 at 3.4 m to 1 at 13.6 m, so 6.8 m is v 0.5
  const above = photoBandAbove(photoBand(13.6, 'pre1850'), 6.8, 13.6);
  assert.ok(Math.abs(above.offset - 6.8) < 1e-9 && Math.abs(above.v0 - 0.5) < 1e-9, JSON.stringify(above));
  assert.equal(photoBandAbove(photoBand(13.6, 'pre1850'), 13.6, 13.6), null);
});
