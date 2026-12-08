/* #1538: the Zürich jump directory (J): index of spots, landmarks, streets and addresses; search; the pose in front of a house. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sliceWorld } from '../poc/webgpu-zuerich/js/zuerich-slice.js';
import {
  LANDMARKS, foldText, expandHouseNumbers, buildIndex, search, poseFor, GROUP_ORDER
} from '../poc/webgpu-zuerich/js/zuerich-jump.js';

const world = sliceWorld(JSON.parse(readFileSync(new URL('../poc/webgpu-zuerich/data/world.json', import.meta.url), 'utf8')));
const index = buildIndex(world);
const labels = (entries) => entries.map((e) => e.label);

test('foldText_umlautsAndCase', () => {
  assert.equal(foldText('Grossmünster', 'ae'), 'grossmuenster');
  assert.equal(foldText('Grossmünster', 'plain'), 'grossmunster');
  assert.equal(foldText('Bärenstraße É', 'ae'), 'baerenstrasse e');
});

test('expandHouseNumbers_singleListRangeAndLetters', () => {
  assert.deepEqual(expandHouseNumbers('34'), ['34']);
  assert.deepEqual(expandHouseNumbers('34,36'), ['34', '36']);
  assert.deepEqual(expandHouseNumbers('3–5'), ['3', '4', '5']);
  assert.deepEqual(expandHouseNumbers('6a-6d'), ['6a', '6b', '6c', '6d']);
  assert.deepEqual(expandHouseNumbers('14–14a'), ['14', '14a']);
  assert.deepEqual(expandHouseNumbers('65/1'), ['65/1']);
  assert.deepEqual(expandHouseNumbers(''), []);
});

test('expandHouseNumbers_aHugeRange_keepsOnlyItsEnds', () => {
  assert.deepEqual(expandHouseNumbers('1–900'), ['1', '900']);
});

test('LANDMARKS_everyOneIsABuildingOfTheSliceWithItsAddress', () => {
  const byId = new Map(world.buildings.map((b) => [b.id, b]));
  for (const landmark of LANDMARKS) {
    const building = byId.get(landmark.id);
    assert.ok(building, `${landmark.name}: building ${landmark.id} is in the slice`);
    assert.equal(`${building.st} ${building.addr}`, landmark.address, landmark.name);
  }
  assert.deepEqual(index.missing, []);
  assert.deepEqual(LANDMARKS.map((l) => l.name), [
    'Hauptbahnhof', 'Landesmuseum', 'Grossmünster', 'Fraumünster', 'St. Peter', 'ETH Hauptgebäude', 'Universität', 'Rathaus', 'Opernhaus'
  ]);
});

test('buildIndex_withoutStations_hasTheOtherFourGroupsInOrder', () => {
  const groups = [...new Set(index.entries.map((e) => e.group))];
  assert.deepEqual(groups, GROUP_ORDER.filter((g) => g !== 'Bahnhöfe'));
  assert.equal(index.entries.filter((e) => e.group === 'Orte').length, 4);
  assert.equal(index.entries.filter((e) => e.group === 'Wahrzeichen').length, LANDMARKS.length);
});

test('buildIndex_streetsAreNamedRoadsDeduplicatedAndSorted', () => {
  const streets = labels(index.entries.filter((e) => e.group === 'Strassen'));
  const names = new Set(world.roads.filter((r) => r.n).map((r) => r.n));
  assert.equal(streets.length, names.size);
  assert.equal(new Set(streets).size, streets.length);
  assert.deepEqual(streets, [...streets].sort((a, b) => a.localeCompare(b, 'de')));
  assert.ok(streets.includes('Limmatquai') && streets.includes('Bahnhofstrasse'));
});

test('buildIndex_addressesAreUniquePerStreetAndNumber', () => {
  const addresses = labels(index.entries.filter((e) => e.group === 'Adressen'));
  assert.equal(new Set(addresses).size, addresses.length);
  for (const label of ['Limmatquai 55', 'Limmatquai 76', 'Rotwandstrasse 34']) assert.ok(addresses.includes(label), label);
});

test('search_limmatquai76_listsItFirst', () => {
  const found = search(index, 'limmatquai 76');
  assert.equal(found[0].label, 'Limmatquai 76');
  assert.equal(found[0].group, 'Adressen');
});

test('search_wordStartsAndCase_limAnd76', () => {
  const found = search(index, 'LIM 76');
  assert.equal(found[0].label, 'Limmatquai 76');
  assert.ok(found.every((e) => /^Limmatquai 76/.test(e.label) || /76/.test(e.label)));
});

test('search_umlautInsensitive_bothSpellings', () => {
  for (const q of ['grossmuenster', 'grossmunster', 'GROSSMÜNSTER']) {
    assert.equal(search(index, q)[0].label, 'Grossmünster', q);
  }
});

test('search_streetBeforeItsAddresses_andSpotBeforeStreet', () => {
  const found = search(index, 'limmatquai');
  assert.deepEqual(found.slice(0, 2).map((e) => e.group), ['Orte', 'Strassen']);
});

test('search_emptyQuery_listsSpotsThenLandmarksCappedAt50', () => {
  const found = search(index, '');
  assert.equal(found.length, 50);
  assert.deepEqual(found.slice(0, 4).map((e) => e.group), ['Orte', 'Orte', 'Orte', 'Orte']);
  assert.equal(found[4].label, 'Hauptbahnhof');
});

test('search_noMatch_isEmpty', () => {
  assert.deepEqual(search(index, 'zzzzqx'), []);
});

test('search_everyTokenMustMatch', () => {
  assert.equal(search(index, 'limmatquai zzz').length, 0);
});

test('poseFor_landmark_isOnADrivableRoadNearItsBuilding_headingAlongTheRoad', () => {
  for (const landmark of LANDMARKS) {
    const entry = index.entries.find((e) => e.label === landmark.name);
    const pose = poseFor(entry, world);
    assert.ok(Number.isFinite(pose.x) && Number.isFinite(pose.z) && Number.isFinite(pose.th), landmark.name);
    const building = world.buildings.find((b) => b.id === landmark.id);
    assert.ok(pose.distance < 80, `${landmark.name}: ${pose.distance.toFixed(0)} m from its building`);
    assert.ok(building.ring.length >= 3);
  }
});

test('poseFor_address_facesTheHouse', () => {
  const entry = search(index, 'limmatquai 55')[0];
  const pose = poseFor(entry, world);
  const building = world.buildings.find((b) => b.id === entry.ref.id);
  const cx = building.ring.reduce((s, p) => s + p[0], 0) / building.ring.length;
  const cz = building.ring.reduce((s, p) => s + p[1], 0) / building.ring.length;
  const ahead = Math.cos(pose.th) * (cx - pose.x) + Math.sin(pose.th) * (cz - pose.z);
  assert.ok(ahead >= 0, 'the heading points towards the house, not away from it');
  assert.ok(pose.distance < 40);
});

test('poseFor_street_isOnThatStreet', () => {
  const entry = search(index, 'bahnhofstrasse')[0];
  const pose = poseFor(entry, world);
  assert.ok(Number.isFinite(pose.x));
  const pieces = world.roads.filter((r) => r.n === 'Bahnhofstrasse');
  const nearest = Math.min(...pieces.flatMap((r) => r.pts.map(([x, z]) => Math.hypot(x - pose.x, z - pose.z))));
  assert.ok(nearest < 120);
});

// #1568: the Bahnhöfe group, from data/stations.json (optional)
const stationsFile = JSON.parse(readFileSync(new URL('../poc/webgpu-zuerich/data/stations.json', import.meta.url), 'utf8'));
const stationIndex = buildIndex(world, stationsFile.stations);
const station = (name) => stationIndex.entries.find((e) => e.group === 'Bahnhöfe' && e.label === name);

test('GROUP_ORDER_bahnhoefeComeAfterWahrzeichen', () => {
  assert.deepEqual(GROUP_ORDER, ['Orte', 'Wahrzeichen', 'Bahnhöfe', 'Strassen', 'Adressen']);
});

test('buildIndex_stationsMissing_hasNoBahnhoefeGroup', () => {
  assert.equal(index.entries.filter((e) => e.group === 'Bahnhöfe').length, 0);
  assert.equal(buildIndex(world, undefined).entries.filter((e) => e.group === 'Bahnhöfe').length, 0);
});

test('buildIndex_stations_oneEntryPerStationWithItsKind', () => {
  const entries = stationIndex.entries.filter((e) => e.group === 'Bahnhöfe');
  assert.equal(entries.length, stationsFile.stations.length);
  for (const name of ['Zürich Hauptbahnhof', 'Zürich Stadelhofen', 'Zürich Selnau', 'Zürich Enge', 'Central Polybahn', 'Polyterrasse ETH']) {
    assert.ok(station(name), name);
  }
  assert.equal(station('Central Polybahn').sub, 'Standseilbahn');
  assert.equal(station('Zürich Enge').sub, 'Bahnhof');
});

test('search_stadel_findsStadelhofen_withAndWithoutTheCityPrefix', () => {
  assert.equal(search(stationIndex, 'stadel')[0].label, 'Zürich Stadelhofen');
  const ranked = search(stationIndex, 'stadelhofen');
  assert.equal(ranked[0].label, 'Zürich Stadelhofen');
  assert.equal(ranked[0].group, 'Bahnhöfe');
  assert.equal(search(stationIndex, 'zuerich stadelhofen')[0].label, 'Zürich Stadelhofen');
  assert.equal(search(stationIndex, 'zürich enge')[0].label, 'Zürich Enge');
});

test('search_stationWithoutPrefix_rankedBeforeStreetsWithTheSameWord', () => {
  const found = search(stationIndex, 'selnau');
  assert.equal(found[0].label, 'Zürich Selnau');
});

test('search_hauptbahnhof_landmarkBeforeStation', () => {
  const found = search(stationIndex, 'hauptbahnhof');
  assert.deepEqual(found.slice(0, 2).map((e) => `${e.group}:${e.label}`), ['Wahrzeichen:Hauptbahnhof', 'Bahnhöfe:Zürich Hauptbahnhof']);
});

test('poseFor_station_isTheNearestDrivableRoadPointHeadingTowardsIt', () => {
  for (const s of stationsFile.stations) {
    const pose = poseFor(station(s.name), world);
    assert.ok(Number.isFinite(pose.x) && Number.isFinite(pose.z) && Number.isFinite(pose.th), s.name);
    assert.ok(pose.distance < 150, `${s.name}: ${pose.distance.toFixed(0)} m from the road`);
    const ahead = Math.cos(pose.th) * (s.x - pose.x) + Math.sin(pose.th) * (s.z - pose.z);
    assert.ok(ahead >= 0, `${s.name}: heading towards the station`);
  }
});
