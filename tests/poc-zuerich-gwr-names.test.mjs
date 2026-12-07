import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ERAS } from '../poc/webgpu-zuerich/js/zuerich-facade-rules.js';
import { ERA_NAMES, CATEGORY_NAMES, gwrLine } from '../poc/webgpu-zuerich/js/zuerich-gwr-names.js';

test('ERA_NAMES_everyEra_hasAGermanName', () => {
  assert.deepEqual(Object.keys(ERA_NAMES).sort(), [...ERAS].sort());
  assert.deepEqual(ERA_NAMES, {
    pre1850: 'vor 1850', gruenderzeit: 'Gründerzeit', interwar: 'Zwischenkriegszeit',
    postwar: 'Nachkriegszeit', modern: 'nach 1990 / modern', unknown: 'unbekannt'
  });
});

test('CATEGORY_NAMES_everyCategory_hasAGermanName', () => {
  assert.deepEqual(CATEGORY_NAMES, {
    residential: 'Wohnhaus', mixed: 'Wohn-/Geschäftshaus', public: 'öffentliches Gebäude', other: 'anderes', unknown: 'unbekannt'
  });
});

test('gwrLine_matched_namesYearEraAndCategory', () => {
  assert.equal(gwrLine({ year: 1924, era: 'interwar', category: 'mixed' }), 'Baujahr 1924 · Zwischenkriegszeit · Wohn-/Geschäftshaus (GWR)');
});

test('gwrLine_noMatch_saysUnknownWithoutGwr', () => {
  assert.equal(gwrLine({ year: null, era: 'unknown', category: 'unknown' }), 'Baujahr unbekannt (kein GWR)');
});

test('gwrLine_rowWithoutYear_keepsTheCategory', () => {
  assert.equal(gwrLine({ year: null, era: 'unknown', category: 'residential' }), 'Baujahr unbekannt · Wohnhaus (GWR)');
});
