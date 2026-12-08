/* #1569: Kreis and Quartier of the Zürich jump directory: point lookup in data/districts.json, filter tokens, filtered search. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sliceWorld } from '../poc/webgpu-zuerich/js/zuerich-slice.js';
import {
  prepareDistricts, districtsOfPoints, districtLabel, parseFilter, passes, emptyFilter
} from '../poc/webgpu-zuerich/js/zuerich-districts.js';
import { buildIndex, search, searchWithNumber, searchNumbers } from '../poc/webgpu-zuerich/js/zuerich-jump.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../poc/webgpu-zuerich/data/${name}`, import.meta.url), 'utf8'));
const districts = prepareDistricts(read('districts.json'));
const world = sliceWorld(read('world.json'));
const index = buildIndex(world, read('stations.json').stations, districts);
const at = (x, z) => districtsOfPoints([[x, z]], districts);
const labels = (entries) => entries.map((e) => e.label);

test('prepareDistricts_missingOrEmpty_isNull', () => {
  assert.equal(prepareDistricts(undefined), null);
  assert.equal(prepareDistricts({}), null);
  assert.deepEqual(districtsOfPoints([[0, 0]], null), { kreise: [], quartiere: [] });
});

test('districtsOfPoints_realStations_kreisAndQuartier', () => {
  assert.deepEqual(at(-249.4, -681.6), { kreise: [1], quartiere: ['City'] });      // Zürich HB
  assert.deepEqual(at(-877.5, 874.7), { kreise: [2], quartiere: ['Enge'] });       // Zürich Enge
  assert.deepEqual(at(116.2, -510.8), { kreise: [1], quartiere: ['Rathaus'] });    // Central Polybahn
  assert.deepEqual(at(99999, 99999), { kreise: [], quartiere: [] });
});

test('districtsOfPoints_aStreetSpanningTwoQuartiere_listsBoth', () => {
  const both = districtsOfPoints([[-249.4, -681.6], [116.2, -510.8]], districts);
  assert.deepEqual(both, { kreise: [1], quartiere: ['City', 'Rathaus'] });
});

test('districtLabel_oneAndSeveral_andNone', () => {
  assert.equal(districtLabel({ kreise: [1], quartiere: ['Lindenhof'] }), 'Kreis 1 · Lindenhof');
  assert.equal(districtLabel({ kreise: [1, 4], quartiere: ['Lindenhof', 'Langstrasse'] }), 'Kreis 1, 4 · Lindenhof, Langstrasse');
  assert.equal(districtLabel({ kreise: [], quartiere: [] }), '');
});

test('parseFilter_kreisSpellings_andQuartierWords', () => {
  for (const q of ['k1 bahnhof', 'kreis 1 bahnhof', 'Kreis1 bahnhof', 'KREIS 1 bahnhof']) {
    const parsed = parseFilter(q, districts);
    assert.deepEqual([...parsed.filter.kreise], [1], q);
    assert.equal(parsed.text, 'bahnhof', q);
  }
  const lindenhof = parseFilter('lindenhof gasse', districts);
  assert.deepEqual([...lindenhof.filter.quartiere], ['Lindenhof']);
  assert.equal(lindenhof.text, 'gasse');
  assert.deepEqual([...parseFilter('muehlebach', districts).filter.quartiere], ['Mühlebach']);
  assert.deepEqual([...parseFilter('Mühlebach x', districts).filter.quartiere], ['Mühlebach']);
});

test('parseFilter_unknownKreisOrNoDistricts_staysText', () => {
  assert.equal(parseFilter('k99 gasse', districts).text, 'k99 gasse');
  assert.equal(parseFilter('k1 gasse', null).text, 'k1 gasse');
  assert.equal(parseFilter('kreis', districts).text, 'kreis');
});

test('parseFilter_wholeQueryIsAQuartier_isFlagged', () => {
  assert.equal(parseFilter('rathaus', districts).quartierOnly, true);
  assert.equal(parseFilter('rathaus gasse', districts).quartierOnly, false);
});

test('passes_kreisOrQuartier_andCombined', () => {
  const entry = { kreise: [1, 4], quartiere: ['Lindenhof', 'Langstrasse'] };
  assert.equal(passes(emptyFilter(), entry), true);
  assert.equal(passes({ kreise: new Set([4]), quartiere: new Set() }, entry), true);
  assert.equal(passes({ kreise: new Set([8]), quartiere: new Set() }, entry), false);
  assert.equal(passes({ kreise: new Set([1]), quartiere: new Set(['Werd']) }, entry), false);
});

test('buildIndex_everyKindOfEntryKnowsItsKreis', () => {
  const by = (group, label) => index.entries.find((e) => e.group === group && e.label === label);
  assert.equal(by('Wahrzeichen', 'Grossmünster').where.startsWith('Kreis 1'), true);
  assert.equal(by('Bahnhöfe', 'Zürich Enge').where, 'Kreis 2 · Enge');
  assert.ok(by('Strassen', 'Limmatquai').kreise.includes(1));
  assert.ok(by('Orte', index.entries.find((e) => e.group === 'Orte').label).kreise.length >= 1);
  assert.ok(index.entries.filter((e) => e.group === 'Strassen' && e.kreise.length).length > 100);
});

test('search_filterK1_keepsKreis1OnlyAndHidesKreis4Streets', () => {
  const kreis4Street = index.entries.find((e) => e.group === 'Strassen' && e.kreise.length === 1 && e.kreise[0] === 4);
  assert.ok(kreis4Street, 'the slice has a street in Kreis 4 only');
  const found = search(index, 'k1');
  assert.ok(found.length > 0 && found.every((e) => e.kreise.includes(1)));
  assert.equal(search(index, `k1 ${kreis4Street.label}`).length, 0);
  assert.equal(search(index, `k4 ${kreis4Street.label}`)[0].label, kreis4Street.label);
});

test('search_chipFilter_appliesLikeATypedToken', () => {
  const chips = { kreise: new Set([1]), quartiere: new Set() };
  const found = search(index, '', 50, chips);
  assert.ok(found.length > 0 && found.every((e) => e.kreise.includes(1)));
  assert.equal(search(index, 'enge', 50, chips).some((e) => e.label === 'Zürich Enge'), false);
});

test('search_quartierNameAsFilter_lindenhofPlusWord', () => {
  const lindenhofStreet = index.entries.find((e) => e.group === 'Strassen' && e.quartiere.includes('Lindenhof') && e.label.length > 3);
  assert.ok(lindenhofStreet, 'a street in Lindenhof');
  const first = lindenhofStreet.label.split(/\s+/)[0].slice(0, 3);
  const found = search(index, `lindenhof ${first}`);
  assert.ok(found.length > 0 && found.every((e) => e.quartiere.includes('Lindenhof')));
});

test('search_quartierNameAlone_prefersAPlaceOfThatName_elseListsTheQuartier', () => {
  assert.equal(search(index, 'rathaus')[0].label, 'Rathaus');   // the landmark
  const lindenhof = search(index, 'lindenhof');
  assert.ok(lindenhof.length > 0);
});

test('numberStep_filterAppliesToHouseNumbers', () => {
  const all = searchNumbers(index, 'Limmatquai', '');
  const k1 = searchNumbers(index, 'Limmatquai', 'k1');
  assert.ok(k1.length > 1 && k1.length <= all.length);
  assert.equal(searchNumbers(index, 'Limmatquai', 'k4').length, 1);   // only the street's middle is left outside Kreis 1 houses
  assert.equal(searchNumbers(index, 'Limmatquai', 'k1 76')[0].label, '76');
});

test('searchWithNumber_withKreisToken_keepsTheNumber', () => {
  const { rows, number } = searchWithNumber(index, 'k1 limmatquai 76');
  assert.equal(number, '76');
  assert.equal(rows[0].label, 'Limmatquai');
});
