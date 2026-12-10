/* #1783: the debug window's place lines (street, Kreis, PLZ), the landmark labels and the frame area. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { streetAt, placeLines, frameAreaLine, nearbyLandmarks, landmarkAnchors } from '../poc/webgpu-zuerich/js/zuerich-debug-place.js';
import { prepareDistricts } from '../poc/webgpu-zuerich/js/zuerich-districts.js';

const road = (n, pts, w = 8) => ({ n, pts, w });

test('streetAt_nearestNamedRoad_wins', () => {
  const roads = [road('Limmatquai', [[0, 0], [100, 0]]), road('Rathausbrücke', [[0, 30], [100, 30]])];
  assert.deepEqual(streetAt(roads, 50, 5), { name: 'Limmatquai', gap: 5 });
  assert.equal(streetAt(roads, 50, 20).name, 'Rathausbrücke');
});

test('streetAt_unnamedRoadsAreSkipped', () => {
  const roads = [road(null, [[0, 0], [100, 0]]), road('Quaibrücke', [[0, 20], [100, 20]])];
  assert.equal(streetAt(roads, 50, 1).name, 'Quaibrücke');
});

test('streetAt_nothingWithinReach_isNull', () => {
  assert.equal(streetAt([road('Weit', [[0, 500], [100, 500]])], 50, 0, 40), null);
  assert.equal(streetAt([], 0, 0), null);
});

test('streetAt_pastTheEndOfASegment_measuresToTheEndPoint', () => {
  assert.equal(streetAt([road('Kurz', [[0, 0], [10, 0]])], 13, 4).gap, 5);
});

const districts = prepareDistricts({
  kreise: [{ kreis: 1, name: 'Kreis 1', polys: [[[[0, 0], [100, 0], [100, 100], [0, 100]]]] }],
  quartiere: [{ name: 'Rathaus', kreis: 1, polys: [[[[0, 0], [100, 0], [100, 100], [0, 100]]]] }]
});

test('placeLines_streetAndKreis_andPlzSaysThereIsNoData', () => {
  const lines = placeLines({ street: { name: 'Limmatquai', gap: 3 }, x: 50, z: 50, districts });
  assert.deepEqual(lines, ['Strasse: Limmatquai', 'Kreis 1 · Rathaus', 'PLZ: nicht in den Daten']);
});

test('placeLines_noStreetNoDistrict_saysSo', () => {
  assert.deepEqual(placeLines({ street: null, x: 500, z: 500, districts }), ['Strasse: -', 'Kreis: ausserhalb', 'PLZ: nicht in den Daten']);
});

test('placeLines_districtsNotLoadedYet_saysLoading', () => {
  assert.equal(placeLines({ street: null, x: 0, z: 0, districts: null })[1], 'Kreis: lädt …');
});

test('frameAreaLine_theFrame_isWidthTimesHeightInKm2', () => {
  assert.equal(frameAreaLine({ x0: -4376, x1: 4124, z0: -2628, z1: 3872 }), 'Fläche 8.5 × 6.5 km = 55.25 km²');
});

test('frameAreaLine_biggerFrame_follows', () => {
  assert.equal(frameAreaLine({ x0: 0, x1: 10000, z0: 0, z1: 7000 }), 'Fläche 10.0 × 7.0 km = 70.00 km²');
});

const landmarks = [
  { name: 'Rathaus', x: 0, y: 40, z: 30 },
  { name: 'Grossmünster', x: 80, y: 90, z: 200 },
  { name: 'Prime Tower', x: -1900, y: 150, z: -1500 }
];

test('nearbyLandmarks_withinRange_nearestFirst', () => {
  const near = nearbyLandmarks(landmarks, 0, 0, 300);
  assert.deepEqual(near.map((l) => l.name), ['Rathaus', 'Grossmünster']);
  assert.ok(near[0].distance < near[1].distance);
});

test('nearbyLandmarks_limit_keepsTheNearest', () => {
  assert.deepEqual(nearbyLandmarks(landmarks, 0, 0, 5000, 1).map((l) => l.name), ['Rathaus']);
});

test('landmarkAnchors_boundsOfTheIndex_labelStandsOverTheCentreAndTop', () => {
  const index = { landmarks: { rathaus: { name: 'Rathaus', bounds: { min: [-2, 5, 26], max: [24, 30, 68] } } } };
  assert.deepEqual(landmarkAnchors(index, 3), [{ name: 'Rathaus', x: 11, y: 36, z: 47 }]);
});

test('landmarkAnchors_noIndex_isEmpty', () => {
  assert.deepEqual(landmarkAnchors(undefined, 0), []);
});
