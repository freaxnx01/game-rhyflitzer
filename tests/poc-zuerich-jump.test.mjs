/* #1538: the Zürich jump directory (J): index of spots, landmarks, streets and addresses; search; the pose in front of a house. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { viewFromSlice } from '../poc/webgpu-zuerich/js/zuerich-worldview.js';
import { prepareDistricts } from '../poc/webgpu-zuerich/js/zuerich-districts.js';
import { sliceWorld } from '../poc/webgpu-zuerich/js/zuerich-slice.js';
import {
  LANDMARKS, foldText, expandHouseNumbers, buildIndex, FRAME_LANDMARKS, FRAME_PLACES, jumpData, indexFromJumpData, search, searchWithNumber, searchNumbers, findNumber, poseFor, GROUP_ORDER, MIDDLE_LABEL
} from '../poc/webgpu-zuerich/js/zuerich-jump.js';

const world = sliceWorld(JSON.parse(readFileSync(new URL('./fixtures/poc-zuerich/world.json', import.meta.url), 'utf8')));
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

test('buildIndex_withoutStationsOrTunnels_hasTheOtherThreeGroupsInOrder', () => {
  const groups = [...new Set(index.entries.map((e) => e.group))];
  assert.deepEqual(groups, GROUP_ORDER.filter((g) => g !== 'Bahnhöfe' && g !== 'Tunnels'));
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

test('buildIndex_hasNoAddressEntries_justStreets', () => {
  assert.equal(index.entries.filter((e) => e.group === 'Adressen').length, 0);
  assert.ok(index.entries.length < 1500, `${index.entries.length} entries`);
});

test('numbersFor_street_middleFirstThenNaturallySorted', () => {
  const numbers = index.numbersFor('Limmatquai');
  assert.equal(numbers[0].label, MIDDLE_LABEL);
  const labels = numbers.slice(1).map((e) => e.label);
  assert.ok(labels.includes('55') && labels.includes('76'));
  assert.equal(new Set(labels).size, labels.length);
  assert.deepEqual(labels, [...labels].sort((a, b) => a.localeCompare(b, 'de', { numeric: true })));
  assert.equal(numbers.find((e) => e.label === '76').title, 'Limmatquai 76');
  assert.ok(index.numbersFor('Rotwandstrasse').some((e) => e.label === '34'));
  assert.deepEqual(index.numbersFor('Gibtsnicht').map((e) => e.label), [MIDDLE_LABEL]);
});

test('numbersFor_naturalOrder_2_2a_4_10', () => {
  const tiny = buildIndex({ roads: [], buildings: [
    { id: 1, st: 'Testgasse', addr: '10', ring: [[0, 0], [1, 0], [1, 1]] },
    { id: 2, st: 'Testgasse', addr: '2a', ring: [[0, 0], [1, 0], [1, 1]] },
    { id: 3, st: 'Testgasse', addr: '4', ring: [[0, 0], [1, 0], [1, 1]] },
    { id: 4, st: 'Testgasse', addr: '2', ring: [[0, 0], [1, 0], [1, 1]] }
  ] });
  assert.deepEqual(tiny.numbersFor('Testgasse').slice(1).map((e) => e.label), ['2', '2a', '4', '10']);
});

test('searchNumbers_typedTextFiltersByNumberStart', () => {
  assert.deepEqual(searchNumbers(index, 'Limmatquai', '76').map((e) => e.label), ['76']);
  const sevens = searchNumbers(index, 'Limmatquai', '7').map((e) => e.label);
  assert.ok(sevens.length > 1 && sevens.every((l) => l.startsWith('7')));
  assert.equal(findNumber(index, 'Limmatquai', '76').title, 'Limmatquai 76');
  assert.equal(findNumber(index, 'Limmatquai', '9999'), null);
});

test('search_limmatquai_listsOnlyTheStreet', () => {
  const found = search(index, 'limmatquai');
  assert.ok(found.every((e) => e.group !== 'Hausnummern'));
  assert.deepEqual(found.map((e) => e.group), ['Orte', 'Strassen']);
});

test('searchWithNumber_limmatquai76_listsTheStreetAndRemembersTheNumber', () => {
  const { rows, number } = searchWithNumber(index, 'limmatquai 76');
  assert.equal(number, '76');
  assert.ok(rows.length >= 1 && rows.every((e) => e.group === 'Strassen' || e.group === 'Orte'));
  assert.ok(rows.some((e) => e.label === 'Limmatquai'));
  assert.equal(searchWithNumber(index, 'limmatquai').number, null);
});

test('searchWithNumber_wordStarts_limAnd76', () => {
  const { rows, number } = searchWithNumber(index, 'LIM 76');
  assert.equal(number, '76');
  assert.equal(rows[0].label, 'Limmatquai');
});

test('search_umlautInsensitive_bothSpellings', () => {
  for (const q of ['grossmuenster', 'grossmunster', 'GROSSMÜNSTER']) {
    assert.equal(search(index, q)[0].label, 'Grossmünster', q);
  }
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

test('poseFor_houseNumber_facesTheHouse', () => {
  const entry = findNumber(index, 'Limmatquai', '55');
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
const stationsFile = JSON.parse(readFileSync(new URL('./fixtures/poc-zuerich/stations.json', import.meta.url), 'utf8'));
const stationIndex = buildIndex(world, stationsFile.stations);
const station = (name) => stationIndex.entries.find((e) => e.group === 'Bahnhöfe' && e.label === name);

test('GROUP_ORDER_bahnhoefeComeAfterWahrzeichen_noAddresses', () => {
  assert.deepEqual(GROUP_ORDER, ['Orte', 'Wahrzeichen', 'Bahnhöfe', 'Tunnels', 'Strassen']);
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

// #1551: the directory of the whole frame, from jump.json
const view = viewFromSlice(world);

test('FRAME_LANDMARKS_andPlaces_listTheFrameSpots', () => {
  assert.deepEqual(FRAME_LANDMARKS.slice(LANDMARKS.length).map((l) => l.name), ['Prime Tower', 'Mobimo Tower', 'Sihlcity', 'Masoala Regenwald',
    'Kunsthaus', 'Kunsthaus Erweiterungsbau', 'Sternwarte Urania', 'Wasserkirche', 'Helmhaus', 'Kongresshaus und Tonhalle', 'Schauspielhaus Pfauen', 'Kirche Enge', 'Liebfrauenkirche']);
  assert.deepEqual(FRAME_PLACES.map((p) => p.name), ['Zoo Zürich', 'Hardbrücke', 'Stadion Letzigrund', 'Zürichhorn']);
});

test('buildIndex_frameLandmarks_missingListed', () => {
  const framed = buildIndex(world, [], null, { landmarks: FRAME_LANDMARKS });
  assert.deepEqual(framed.missing, ['Prime Tower', 'Mobimo Tower', 'Sihlcity', 'Masoala Regenwald']);
});

test('buildIndex_places_inOrte', () => {
  const road = world.roads.find((r) => r.n === 'Limmatquai');
  const [x, z] = road.pts[0];
  const placed = buildIndex(world, [], null, { places: [{ osm: 'n1', name: 'Testplatz', x: x + 3, z: z + 3 }] });
  const entry = placed.entries.find((e) => e.label === 'Testplatz');
  assert.equal(entry.group, 'Orte');
  const pose = poseFor(entry, world);
  assert.ok(view.nearestRoad(pose.x, pose.z).gap < 0);
});

test('jumpData_roundTrip_sameSearch', () => {
  const districts = prepareDistricts(JSON.parse(readFileSync(new URL('./fixtures/poc-zuerich/districts.json', import.meta.url), 'utf8')));
  const original = buildIndex(world, stationsFile.stations, districts);
  const copy = indexFromJumpData(JSON.parse(JSON.stringify(jumpData(original, world, view))));
  const brief = (e) => `${e.group}:${e.label}:${e.where}`;
  for (const q of ['limmatquai 76', 'stadelhofen', 'k1 bahnhof']) {
    assert.deepEqual(searchWithNumber(copy, q).rows.map(brief), searchWithNumber(original, q).rows.map(brief), q);
    assert.equal(searchWithNumber(copy, q).number, searchWithNumber(original, q).number, q);
  }
  const rows = (idx) => idx.numbersFor('Limmatquai').map((e) => [e.label, e.title, e.kreise, e.quartiere]);
  assert.deepEqual(rows(copy), rows(original));
  assert.equal(findNumber(copy, 'Limmatquai', '76').ref.id, findNumber(original, 'Limmatquai', '76').ref.id);
  assert.ok(Number.isFinite(poseFor(search(copy, 'stadelhofen')[0], null).x));
});

test('jumpData_numbersHaveNoPose', () => {
  const data = jumpData(index, world, view);
  const row = data.numbers.Limmatquai.find((r) => r[0] === '76');
  assert.equal(row.length, 4);
  assert.equal(typeof row[1], 'number');
  assert.ok(Number.isFinite(row[2]) && Number.isFinite(row[3]));
  assert.ok(Object.values(data.numbers).flat().every((r) => r.length === 4));
});

// #1551 Task 23: the committed jump.json (the page fetches it on the first J) reaches the whole frame.
const POC = new URL('../poc/webgpu-zuerich/', import.meta.url);
const readData = (path) => JSON.parse(readFileSync(new URL(path, POC), 'utf8'));
const frameJump = indexFromJumpData(readData('data/jump.json'));
const frameBox = readData('data/index.json').frame;
const insideFrame = (pose) => pose && pose.x >= frameBox.x0 && pose.x <= frameBox.x1 && pose.z >= frameBox.z0 && pose.z <= frameBox.z1;

test('jump_hasNewLandmarks', () => {
  for (const label of ['Prime Tower', 'Mobimo Tower', 'Sihlcity', 'Masoala Regenwald', 'Zoo Zürich', 'Hardbrücke', 'Stadion Letzigrund', 'Zürichhorn']) {
    const entry = frameJump.entries.find((e) => e.label === label && e.group !== 'Strassen');
    assert.ok(entry, `${label} is in jump.json`);
    assert.ok(insideFrame(entry.pose), `${label}: pose ${JSON.stringify(entry.pose)} lies inside the frame`);
  }
});

test('jump_primeTowerPose_within80mOfBuilding', () => {
  const prime = frameJump.entries.find((e) => e.label === 'Prime Tower');
  const far = readData('data/far.json');
  let centroid = null;
  for (const id of Object.keys(far)) {
    const k = readData(`data/tiles/${id}.json`).buildings.findIndex((b) => b.id === prime.ref.id);
    if (k >= 0) centroid = far[id][k];
  }
  assert.ok(centroid, 'building 47122541 has a box in far.json');
  assert.ok(Math.hypot(prime.pose.x - centroid[0], prime.pose.z - centroid[1]) <= 80, 'the pose is within 80 m of the tower');
});

test('search_altstetten_findsStation', () => {
  const rows = search(frameJump, 'altstetten').filter((e) => e.group === 'Bahnhöfe' && e.label === 'Zürich Altstetten');
  assert.equal(rows.length, 1);
  assert.ok(insideFrame(rows[0].pose));
});

test('jump_numbersForLimmatquai_include76', () => {
  assert.ok(frameJump.numbersFor('Limmatquai').some((e) => e.label === '76'));
});

// #1782: every landmark the page draws as a model (assets/landmarks/index.json, buildings by replaces.json) and every station of the
// frame is in the shipped directory data/jump.json
const DATA = new URL('../poc/webgpu-zuerich/', import.meta.url);
const readShipped = (name) => JSON.parse(readFileSync(new URL(name, DATA), 'utf8'));

test('jumpJson_everyModelLandmarkIsAWahrzeichen', () => {
  const replaces = readShipped('assets/landmarks/replaces.json');
  const names = readShipped('assets/landmarks/index.json').landmarks;
  const listed = new Set(readShipped('data/jump.json').entries.filter((e) => e.group === 'Wahrzeichen').map((e) => e.ref.id));
  const absent = Object.keys(names).filter((key) => !listed.has(replaces[key][0]));
  assert.deepEqual(absent, [], `landmarks the page draws but J does not list: ${absent.join(', ')}`);
});

test('jumpJson_everyWahrzeichenHasAPoseAndADistrict', () => {
  for (const entry of readShipped('data/jump.json').entries.filter((e) => e.group === 'Wahrzeichen')) {
    assert.ok(entry.pose && Number.isFinite(entry.pose.x) && Number.isFinite(entry.pose.z), entry.label);
    assert.ok(entry.kreise.length > 0, `${entry.label} has no Kreis`);
  }
});

test('jumpJson_everyStationAndLandmarkLiesInsideTheFrame', () => {
  const { frame } = readShipped('data/index.json');
  const inFrame = (x, z) => x >= frame.x0 && x <= frame.x1 && z >= frame.z0 && z <= frame.z1;
  for (const entry of readShipped('data/jump.json').entries.filter((e) => e.group === 'Bahnhöfe' || e.group === 'Wahrzeichen')) {
    assert.ok(inFrame(entry.pose.x, entry.pose.z), `${entry.label} lies outside the frame`);
  }
});
