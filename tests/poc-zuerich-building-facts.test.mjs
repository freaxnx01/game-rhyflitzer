/* #1493: what the Zürich PoC's debug panel says about the building under or next to the car -- the numbers the
   building meshes are made from (zuerich-buildings.js uses the same functions). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseMmh } from '../worlds.js';
import { sliceWorld } from '../poc/webgpu-zuerich/js/zuerich-slice.js';
import { heightAt } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import {
  MIN_HEIGHT, MAX_RIDGE_RISE, ridgeRise, drawnHeight, drawnRise, isGableDrawn, ringCentre, groundRange, footprintSamples, plinthBase, PLINTH_MARGIN,
  buildingFacts, nearestBuilding, buildingLines, streetEdge, streetDatum
} from '../poc/webgpu-zuerich/js/zuerich-building-facts.js';

const square = [[0, 0], [10, 0], [10, 10], [0, 10]];
const RING = [[10, 20], [18, 20], [18, 32], [10, 32]];                      // 8 x 12 m
const HIP = { n: [40, 40, 30, 40, 80, 30], t: [0, 1, 4, 1, 2, 5, 1, 5, 4, 2, 3, 5, 3, 0, 4, 3, 4, 5] };   // ridge (14,24)-(14,28), 3 m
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

test('drawnRise_MeshTakesRr_GableTheRectRule_FlatZero', () => {
  assert.equal(drawnRise({ roof: 'hipped', rr: 3.4, rm: HIP, ring: RING }), 3.4);
  assert.equal(drawnRise({ roof: 'gable', rect: [0, 0, 12, 8, 0] }), ridgeRise(8));
  assert.equal(drawnRise({ roof: 'hipped', rr: 3.4, ring: RING }), 0);        // no mesh: drawn flat, as today
});

test('buildingFacts_MeshedRoof_RidgeIsEavesPlusRr', () => {
  const meshed = { id: 9, h: 9, roof: 'hipped', rr: 3.4, rm: HIP, ring: RING };
  const facts = buildingFacts(meshed, 400, { gwr: {}, ground: () => 400 });
  assert.equal(facts.rise, 3.4);
  assert.equal(facts.ridge, 412.4);
  assert.equal(facts.gable, true);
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

// #1576: the datum the storey grid is counted up from -- the lowest ground along the street-facing wall.
const SLOPE_RING = [[0, 0], [10, 0], [10, 10], [0, 10]];
const slopeGround = (x, z) => 10 - z * 0.3;                       // centre (5, 5) is 8.5, the north wall (z = 10) is 7.0
const slopeBase = slopeGround(5, 5);

test('streetDatum_streetWallLowerThanCentre_isTheLowestGroundAlongThatWall', () => {
  const north = [[-20, 15], [20, 15]];                            // a street along z = 15, in front of the north wall
  const datum = streetDatum({ ring: SLOPE_RING, base: slopeBase, streetPieces: [north], ground: slopeGround });
  assert.ok(Math.abs(datum - 7.0) < 1e-9, datum);
});

test('streetDatum_streetWallHigherThanCentre_isTheCentreHeight', () => {
  const south = [[-20, -5], [20, -5]];                           // the street at the high side: its wall stands at 10.0
  const datum = streetDatum({ ring: SLOPE_RING, base: slopeBase, streetPieces: [south], ground: slopeGround });
  assert.ok(Math.abs(datum - slopeBase) < 1e-9, datum);
});

test('streetDatum_noStreetPieces_isTheCentreHeight', () => {
  assert.equal(streetDatum({ ring: SLOPE_RING, base: slopeBase, streetPieces: [], ground: slopeGround }), slopeBase);
});

test('streetDatum_neverBelowTheLowestGroundUnderTheFootprint', () => {
  // a house whose centre sits in a hole (bad data): min(base, wall) would follow the centre down, the clamp holds the
  // datum at the lowest ground under the footprint
  const holed = (x, z) => (x === 5 && z === 5 ? -50 : slopeGround(x, z));
  const north = [[-20, 15], [20, 15]];
  const datum = streetDatum({ ring: SLOPE_RING, base: holed(5, 5), streetPieces: [north], ground: holed });
  assert.ok(Math.abs(datum - groundRange(SLOPE_RING, slopeGround).lo) < 1e-9, datum);
});

test('streetEdge_nearestWallMiddle_andShortWallsSkipped', () => {
  const ring = [[0, 0], [2, 0], [10, 0], [10, 10], [0, 10]];      // edge 0 is 2 m, too short to hang a street wall on
  const south = [[-10, -10], [20, -10]];
  assert.equal(streetEdge(ring, [south]), 1);                     // edge 0 is nearer, but under 3 m: edge 1 wins
  const besideTheShortEdge = [[3, -5], [3, 2]];                   // a street that only reaches the short edge
  assert.equal(streetEdge(ring, [besideTheShortEdge]), 1);
  assert.equal(streetEdge(ring, []), -1);
});

// #1576: the two Limmatquai houses of the issue, against the real slice -- the datum street pieces are every road of
// the slice that is neither a bridge nor on another layer, loaded the way tests/poc-zuerich-patrol-checks.test.mjs loads them.
let worldSlice = null;
const zurich = () => {
  if (!worldSlice) {
    const world = JSON.parse(fs.readFileSync(new URL('./fixtures/poc-zuerich/world.json', import.meta.url)));
    const terrain = parseMmh(fs.readFileSync(new URL('./fixtures/poc-zuerich/terrain.mmh', import.meta.url)));
    const slice = sliceWorld(world);
    worldSlice = {
      buildings: slice.buildings,
      ground: (x, z) => heightAt(terrain, x, z),
      datumPieces: slice.roads.filter((road) => !road.bridge && road.layer === 0).map((road) => road.pts)
    };
  }
  return worldSlice;
};
const datumOf = (id) => {
  const z = zurich();
  const building = z.buildings.find((b) => b.id === id);
  const [cx, cz] = ringCentre(building.ring);
  const base = z.ground(cx, cz);
  return { base, datum: streetDatum({ ring: building.ring, base, streetPieces: z.datumPieces, ground: z.ground }) };
};

test('streetDatum_75732015_lowerThanCentreBy1_8m', () => {
  const { base, datum } = datumOf(75732015);
  assert.ok(Math.abs(base - datum - 1.8) <= 0.3, `the street wall stands ${base - datum} m below the centre`);
});

test('streetDatum_282514039_grossmuensterplatzNearerThanTheLimmatquai_staysAtTheCentreHeight', () => {
  // The plan expected this house's datum about 4.2 m below the centre (its Limmatquai wall stands there), with the
  // instruction to record the measured value if it differs by more than the tolerance. Measured, the datum street
  // pieces include the Grossmünsterplatz (a pedestrian road, layer 0, not a bridge) whose polyline runs along the
  // house's east wall -- that wall wins streetEdge and stands ABOVE the centre, so the datum stays at the centre
  // height and the house keeps today's grid. See the PR description.
  const { base, datum } = datumOf(282514039);
  assert.ok(Math.abs(base - datum) < 1e-9, `the drop measured ${(base - datum).toFixed(2)} m`);
});
