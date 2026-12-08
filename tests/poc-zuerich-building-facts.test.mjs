/* #1493: what the Zürich PoC's debug panel says about the building under or next to the car -- the numbers the
   building meshes are made from (zuerich-buildings.js uses the same functions). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MIN_HEIGHT, MAX_RIDGE_RISE, ridgeRise, drawnHeight, isGableDrawn, ringCentre, groundRange, footprintSamples, plinthBase, PLINTH_MARGIN,
  buildingFacts, nearestBuilding, buildingLines
} from '../poc/webgpu-zuerich/js/zuerich-building-facts.js';

const square = [[0, 0], [10, 0], [10, 10], [0, 10]];
const gable = { id: 7, h: 9, rh: 12.5, roof: 'gable', hsrc: 'dsm', ring: square, rect: [5, 5, 10, 8, 0] };
const flat = { id: 8, h: 1, roof: 'flat', ring: [[20, 0], [30, 0], [30, 10], [20, 10]] };

test('drawnHeight_underTheMinimum_isTheMinimum', () => {
  assert.equal(drawnHeight(flat), MIN_HEIGHT);
  assert.equal(drawnHeight({}), MIN_HEIGHT);
  assert.equal(drawnHeight(gable), 9);
});

test('ridgeRise_followsHalfTheShortSideCappedAtTheMaximum', () => {
  assert.ok(Math.abs(ridgeRise(8) - 4 * Math.tan((38 * Math.PI) / 180)) < 1e-9);
  assert.equal(ridgeRise(100), MAX_RIDGE_RISE);
});

test('isGableDrawn_needsTheTagAndAFittedRect', () => {
  assert.equal(isGableDrawn(gable), true);
  assert.equal(isGableDrawn({ ...gable, rect: undefined }), false);
  assert.equal(isGableDrawn(flat), false);
});

test('ringCentre_isTheMeanOfTheVertices', () => {
  assert.deepEqual(ringCentre(square), [5, 5]);
});

test('groundRange_lowestAndHighestTerrainUnderTheVertices', () => {
  assert.deepEqual(groundRange(square, (x, z) => x + z), { lo: 0, hi: 20 });
});

test('footprintSamples_longEdge_hasPointsAboutEveryStep', () => {
  const samples = footprintSamples([[0, 0], [40, 0], [40, 2], [0, 2]], 4);
  assert.ok(samples.some(([x, z]) => x === 20 && z === 0), 'a midpoint of the long edge');
  assert.ok(samples.length >= 4 + 2 * 9);
});

test('groundRange_bumpBetweenVertices_isSeenAlongTheEdge', () => {
  const dip = (x) => (x > 15 && x < 25 ? -5 : 0);
  assert.deepEqual(groundRange([[0, 0], [40, 0], [40, 2], [0, 2]], (x) => dip(x)), { lo: -5, hi: 0 });
});

test('plinthBase_slopeAcrossFootprint_reachesTheLowestGroundMinusMargin', () => {
  const facts = { base: 49.6, ground: { lo: 43.2, hi: 50.6 } };
  assert.equal(plinthBase(facts), 43.2 - PLINTH_MARGIN);
});

test('plinthBase_flatGround_isTheOldBuriedDepth', () => {
  assert.equal(plinthBase({ base: 400, ground: { lo: 400, hi: 400 } }), 400 - 1.5);
  assert.ok(plinthBase({ base: 400, ground: { lo: 400.2, hi: 400.3 } }) <= 400 - 1.5 + 1e-9);
});

test('buildingFacts_gableOnSlope_eavesRidgeAndGwr', () => {
  const gwr = { buildings: { 7: { year: 1894, gkat: 1020, gklas: 1110 } } };
  const facts = buildingFacts(gable, 400, { gwr, ground: () => 400 });
  assert.equal(facts.base, 400);
  assert.equal(facts.eaves, 409);
  assert.ok(Math.abs(facts.rise - ridgeRise(8)) < 1e-9);
  assert.ok(Math.abs(facts.ridge - (409 + ridgeRise(8))) < 1e-9);
  assert.deepEqual([facts.year, facts.era, facts.category], [1894, 'gruenderzeit', 'residential']);
});

test('buildingFacts_flatRoofWithoutGwr_noRiseAndUnknownEra', () => {
  const facts = buildingFacts(flat, 400, { gwr: {}, ground: () => 400 });
  assert.equal(facts.rise, 0);
  assert.equal(facts.eaves, 400 + MIN_HEIGHT);
  assert.equal(facts.year, null);
  assert.equal(facts.era, 'unknown');
});

test('nearestBuilding_insideAFootprint_isThatOneAtDistanceZero', () => {
  const hit = nearestBuilding([flat, gable], 5, 5);
  assert.equal(hit.building.id, 7);
  assert.equal(hit.inside, true);
  assert.equal(hit.distance, 0);
});

test('nearestBuilding_outside_isTheClosestWallDistance', () => {
  const hit = nearestBuilding([flat, gable], 14, 5);
  assert.equal(hit.building.id, 7);
  assert.equal(hit.inside, false);
  assert.equal(hit.distance, 4);
});

test('nearestBuilding_noBuildings_isNull', () => {
  assert.equal(nearestBuilding([], 0, 0), null);
});

test('buildingLines_gable_showsTheDrawnNumbers', () => {
  const facts = buildingFacts(gable, 400, { gwr: {}, ground: (x, z) => 400 + x * 0.1 });
  const lines = buildingLines({ building: gable, inside: false, distance: 4.04 }, facts);
  const text = lines.join('\n');
  assert.match(text, /bldg 7 · 4\.0 m/);
  assert.match(text, /9\.0 m \+12\.5 dsm/);
  assert.match(text, /roof gable/);
  assert.match(text, /Traufe 409\.0/);
  assert.match(text, /First \+\d\.\d m → 41\d\.\d/);
  assert.equal(lines[0], 'Baujahr unbekannt (kein GWR)');
  assert.match(text, /Boden 400\.0 m \(Mitte\) · Fuss 400\.0…401\.0/);
});

test('buildingLines_insideFlatWithGwr_saysInsideAndFlat', () => {
  const gwr = { buildings: { 8: { year: 1975, gkat: 1060, gklas: 1263 } } };
  const facts = buildingFacts(flat, 400, { gwr, ground: () => 400 });
  const text = buildingLines({ building: flat, inside: true, distance: 0 }, facts).join('\n');
  assert.match(text, /bldg 8 · innen/);
  assert.match(text, /Flachdach/);
  const lines = buildingLines({ building: flat, inside: true, distance: 0 }, facts);
  assert.equal(lines[0], 'Baujahr 1975 · Nachkriegszeit · öffentliches Gebäude (GWR)');
});

test('buildingLines_gwrMatch_isTheFirstLineInGerman', () => {
  const gwr = { buildings: { 7: { year: 1924, gkat: 1040, gklas: 1130 } } };
  const facts = buildingFacts(gable, 400, { gwr, ground: () => 400 });
  const lines = buildingLines({ building: gable, inside: false, distance: 4.04 }, facts);
  assert.equal(lines[0], 'Baujahr 1924 · Zwischenkriegszeit · Wohn-/Geschäftshaus (GWR)');
  assert.match(lines[1], /^bldg 7/);
});

test('buildingLines_none_isOneLine', () => {
  assert.deepEqual(buildingLines(null, null), ['bldg —']);
});
