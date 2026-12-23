import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseMmh } from '../worlds.js';
import { cutPolyline } from '../world.js';
import { sliceWorld } from '../poc/webgpu-zuerich/js/zuerich-slice.js';
import { heightAt, pointInRing } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import { markWaterCrossings } from '../poc/webgpu-zuerich/js/zuerich-crossings.js';
import { parseZth } from '../poc/webgpu-zuerich/js/zuerich-zth.js';
import { bridgeEnds, checkBridgeEnd } from '../poc/webgpu-zuerich/js/zuerich-patrol-checks.js';
import { FIXTURE_GRID, tileOf, tileId } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';
import {
  isFootbridge, bridgePieces, createDeckIndex, parapetLines, parapetWalls, pierStations, profileAlong, createBridges,
  resolveBridges, bakePieces, bridgesFromPieces, createWallIndex, isStairLike, pierColumns, PIER_COLUMN
} from '../poc/webgpu-zuerich/js/zuerich-bridges.js';

const flat = (h) => () => h;
const road = (over = {}) => ({
  n: 'Testbrücke', cls: 'secondary', w: 8, bridge: true,
  pts: [[0, 0], [40, 0]], tlm: [[0, 10], [20, 12], [40, 10]], ...over
});

test('profileAlong_betweenSamples_isInterpolated', () => {
  const [piece] = bridgePieces([road()], flat(5));
  assert.equal(profileAlong(piece, 10), 11);
  assert.equal(profileAlong(piece, 20), 12);
  assert.equal(profileAlong(piece, 30), 11);
});

test('bridgePieces_withoutProfile_runsBetweenTheTerrainAtItsEnds', () => {
  const terrainAt = (x) => 5 + x / 10;
  const [piece] = bridgePieces([road({ tlm: undefined })], terrainAt);
  assert.equal(profileAlong(piece, 0), 5);
  assert.equal(profileAlong(piece, 40), 9);
  assert.equal(profileAlong(piece, 20), 7);
});

test('bridgePieces_noProfileNextToAProfiledPiece_takesTheJointHeight', () => {
  const a = road({ tlm: [[0, 10], [40, 11]] });
  const b = road({ pts: [[40, 0], [80, 0]], tlm: undefined });
  const pieces = bridgePieces([a, b], flat(3));
  assert.equal(profileAlong(pieces[1], 0), 11);
  assert.equal(profileAlong(pieces[1], 40), 3);
});

// #2055: a deck end that no swissTLM3D axis measures (the tlm's first/last sample stops short of the end) joins the measured
// height of the piece it meets instead of keeping its flat extrapolated height.
test('bridgePieces_unmeasuredEnd_atAMeasuredJoint_takesTheNeighboursHeight', () => {
  const a = road({ pts: [[0, 0], [100, 0]], tlm: [[0, 20], [100, 20]] });
  const b = road({ pts: [[100, 0], [300, 0]], tlm: [[60, 18], [200, 24]] });
  const [, pb] = bridgePieces([a, b], () => 0);
  assert.equal(profileAlong(pb, 0), 20);
  assert.ok(Math.abs(profileAlong(pb, 30) - 19) < 0.01, 'ramps linearly to the first measured sample');
  assert.equal(profileAlong(pb, 60), 18);
});

test('bridgePieces_unmeasuredEnd_tooSteep_isNotPinned', () => {
  // the neighbour is 80 m higher than a 60 m stretch could climb: keeps the measured height
  const a = road({ pts: [[0, 0], [100, 0]], tlm: [[0, 100], [100, 100]] });
  const b = road({ pts: [[100, 0], [300, 0]], tlm: [[60, 18], [200, 24]] });
  const [, pb] = bridgePieces([a, b], () => 0);
  assert.equal(profileAlong(pb, 0), 18);
});

test('bridgePieces_measuredEnd_isUnchanged', () => {
  const a = road({ pts: [[0, 0], [100, 0]], tlm: [[0, 20], [100, 20]] });
  const b = road({ pts: [[100, 0], [300, 0]], tlm: [[0, 19], [200, 24]] });
  const [, pb] = bridgePieces([a, b], () => 0);
  assert.equal(profileAlong(pb, 0), 19);
});

test('bridgePieces_ignoresRoadsThatAreNotBridges', () => {
  assert.equal(bridgePieces([road({ bridge: false })], flat(5)).length, 0);
});

test('isFootbridge_footwayAndPath_areLight_roadsAreNot', () => {
  assert.equal(isFootbridge({ cls: 'footway' }), true);
  assert.equal(isFootbridge({ cls: 'path' }), true);
  assert.equal(isFootbridge({ cls: 'secondary' }), false);
});

test('deckSurfaceAt_onThePiece_isTheDeckHeight', () => {
  const index = createDeckIndex(bridgePieces([road()], flat(5)));
  assert.equal(index.surfaceAt(20, 1), 12);
  assert.equal(index.surfaceAt(10, -3.9), 11);
});

test('deckSurfaceAt_offThePiece_isNull', () => {
  const index = createDeckIndex(bridgePieces([road()], flat(5)));
  assert.equal(index.surfaceAt(20, 9), null);
  assert.equal(index.surfaceAt(60, 0), null);
});

test('deckSurfaceAt_carUnderTheDeck_isNull_carOnItIsNot', () => {
  const index = createDeckIndex(bridgePieces([road()], flat(5)));
  assert.equal(index.surfaceAt(20, 0, 6), null);
  assert.equal(index.surfaceAt(20, 0, 11.5), 12);
});

test('parapetLines_standHalfTheWidthFromTheCentreLine', () => {
  const [piece] = bridgePieces([road({ w: 8 })], flat(5));
  const { left, right } = parapetLines(piece);
  assert.ok(left.every((p) => Math.abs(Math.abs(p[1]) - 4) < 1e-9));
  assert.ok(right.every((p) => Math.abs(Math.abs(p[1]) - 4) < 1e-9));
  assert.ok(left[0][1] * right[0][1] < 0);
});

test('parapetWalls_overTheWater_standOnBothSides', () => {
  const [piece] = bridgePieces([road()], flat(5));
  const walls = parapetWalls(piece, () => -Infinity);
  assert.ok(walls.length >= 20);
  assert.ok(walls.some((w) => w.ring.every((p) => p[1] > 3.9)));
  assert.ok(walls.some((w) => w.ring.every((p) => p[1] < -3.9)));
  assert.ok(walls.every((w) => w.y >= 10 && w.y <= 12));
});

test('parapetWalls_whereARoadMeetsTheDeck_areDropped', () => {
  const [piece] = bridgePieces([road()], flat(5));
  const roadY = (x) => (x < 4 ? 10 : -Infinity);
  const walls = parapetWalls(piece, roadY);
  assert.ok(walls.every((w) => w.ring.some((p) => p[0] >= 4)));
  assert.ok(walls.length > 0);
});

// #1790: the road parapet used to stand inside the sidewalk piece beside it, 0.2 to 1.0 m from its axis, next to the sidewalk's
// own railing -- the "overlapping parapets" of the Europabrücke. The sidewalk's outer railing is the edge instead.
test('resolveBridges_roadParapetBesideASidewalk_isOpen', () => {
  const deck = road({ pts: [[0, 0], [100, 0]], tlm: [[0, 10], [100, 10]] });
  const walk = road({ cls: 'footway', w: 3, tlm: undefined, pts: [[0, 5], [100, 5]] });
  const { pieces } = resolveBridges([deck, walk], flat(5));
  assert.ok(pieces[0].walls.length > 0);
  assert.ok(pieces[0].walls.every((w) => w.ring.every((p) => p[1] < 0)), 'none on the +z sidewalk side');
});

test('parapetWalls_carrySideAndStretch', () => {
  const [piece] = bridgePieces([road()], flat(5));
  const walls = parapetWalls(piece, () => -Infinity);
  assert.ok(walls.length > 0);
  for (const w of walls) {
    assert.ok(w.side === 1 || w.side === -1, `side ${w.side}`);
    assert.ok(w.t[0] < w.t[1] && w.t[1] <= piece.len + 0.01, `t ${w.t}`);
    assert.ok(w.ring.every((p) => (w.side === 1 ? p[1] > 0 : p[1] < 0)), `side ${w.side} ring ${JSON.stringify(w.ring)}`);
  }
  assert.deepEqual(walls.filter((w) => w.side === 1).map((w) => w.t[0]), walls.filter((w) => w.side === -1).map((w) => w.t[0]));
});

test('pierStations_longBridge_getsInteriorPiers_shortOneNone', () => {
  const [long] = bridgePieces([road({ pts: [[0, 0], [60, 0]], tlm: [[0, 10], [60, 10]] })], flat(5));
  const [short] = bridgePieces([road({ pts: [[0, 0], [12, 0]], tlm: [[0, 10], [12, 10]] })], flat(5));
  const stations = pierStations(long);
  assert.ok(stations.length >= 2);
  assert.ok(stations.every((t) => t > 5 && t < 55));
  assert.equal(pierStations(short).length, 0);
});

test('pierStations_footbridge_hasNone', () => {
  const [piece] = bridgePieces([road({ cls: 'footway', w: 3, pts: [[0, 0], [60, 0]], tlm: [[0, 10], [60, 10]] })], flat(5));
  assert.equal(pierStations(piece).length, 0);
});

// #1791: the stair stubs at the Hardbrücke (a 4 to 6 m footway from the deck down to its bank) are too steep for a slab: OSM
// draws the stairs as a plain footway, so the deck piece is a 60 to 70 degree ramp that reads as a tilted wall slab.
const hardbrueckeDeck = road({ n: 'Hardbrücke', cls: 'primary', w: 9, tlm: [[0, 22.9], [40, 22.9]] });
const stairStub = { n: '', cls: 'footway', w: 3, bridge: true, pts: [[20, 5], [20, 11]] };

test('isStairLike_shortFootwayDropping9m_isTrue', () => {
  const pieces = bridgePieces([hardbrueckeDeck, stairStub], flat(13.3));
  const stub = pieces.find((piece) => piece.road === stairStub);
  assert.ok(Math.abs(profileAlong(stub, 0) - 22.9) < 0.05, profileAlong(stub, 0));
  assert.ok(Math.abs(profileAlong(stub, stub.len) - 13.3) < 0.05, profileAlong(stub, stub.len));
  assert.equal(isStairLike(stub), true);
});

test('isStairLike_longFootbridgeAndFlatSteps_isFalse', () => {
  const footbridge = { n: '', cls: 'footway', w: 3, bridge: true, pts: [[0, 80], [60, 80]], tlm: [[0, 10], [60, 10.4]] };
  const steps = { n: '', cls: 'steps', w: 3, bridge: true, pts: [[0, 50], [14, 50]], tlm: [[0, 12.5], [14, 10]] };
  const steepDeck = road({ pts: [[0, 120], [40, 120]], tlm: [[0, 40], [40, 10]] });
  const pieces = bridgePieces([footbridge, steps, steepDeck], flat(5));
  const pieceOf = (osmRoad) => pieces.find((piece) => piece.road === osmRoad);
  assert.equal(isStairLike(pieceOf(footbridge)), false);
  assert.equal(isStairLike(pieceOf(steps)), false, 'a flight of steps is drawn flat: it is a deck, not a ramp');
  assert.equal(isStairLike(pieceOf(steepDeck)), false, 'a carriageway keeps its slab however steep it runs');
});

test('isStairLike_dataHardbruecke_flagsTheStubsOnly', () => {
  const tile = JSON.parse(fs.readFileSync(new URL('../poc/webgpu-zuerich/data/tiles/10_4.json', import.meta.url)));
  const { pieces } = bridgesFromPieces(tile.bridges, flat(0));
  const flagged = (id) => {
    const piece = pieces.find((p) => p.road.id === id);
    assert.ok(piece, `piece ${id}`);
    return isStairLike(piece);
  };
  for (const id of [292828485, 292828491, 292828678, 715720639, 1245020620]) assert.equal(flagged(id), true, `stub ${id}`);
  for (const id of [365613462, 5880361]) assert.equal(flagged(id), false, `deck ${id}`);
});

const deckOfWidth = (w) => bridgePieces([road({ w, pts: [[0, 0], [60, 0]], tlm: [[0, 10], [60, 10]] })], flat(0))[0];

test('pierColumns_wideDeck_isARowOfUprightSquareColumns', () => {
  for (const [w, count] of [[9, 2], [12, 2], [20, 4]]) {
    const piece = deckOfWidth(w);
    const t = pierStations(piece)[0];
    const columns = pierColumns(piece, t);
    assert.equal(columns.length, count, `${w} m deck`);
    assert.ok(columns.every((column) => column.side === PIER_COLUMN.side && column.side === 1.4), 'square columns of 1.4 m');
    // the deck runs along x, so the row stands on the lateral line through the station and every column faces along it
    assert.ok(columns.every((column) => Math.abs(column.x - t) < 1e-9 && column.ux === 1 && column.uz === 0), `${w} m deck: the row at ${t}`);
    assert.ok(columns.every((column) => Math.abs(column.z) <= piece.hw - 0.6 + 1e-9), `${w} m deck: inside the deck`);
    const gaps = columns.slice(1).map((column, k) => column.z - columns[k].z);
    assert.ok(gaps.every((gap) => Math.abs(gap - gaps[0]) < 1e-9 && gap > 0), `${w} m deck: evenly spaced (${gaps})`);
  }
});

test('pierColumns_narrowDeck_hasAtLeastTwoColumns', () => {
  const piece = deckOfWidth(6);
  assert.equal(pierColumns(piece, pierStations(piece)[0]).length, 2);
});

test('createBridges_groundAt_isTheDeckOnABridgeAndTheTerrainOffIt', () => {
  const hdr = { x0: -100, z0: -100, step: 4, w: 61, h: 51 };
  const terrain = { hdr, data: new Float32Array(hdr.w * hdr.h).fill(5) };
  const bridges = createBridges([road()], terrain);
  assert.equal(bridges.groundAt(20, 0, 11.9), 12);
  assert.equal(bridges.groundAt(20, 30, 5), 5);
  assert.equal(bridges.groundAt(20, 0, 5), 5);
});

test('createBridges_wallsNear_carOnTheDeckSeesThem_carUnderItDoesNot', () => {
  const hdr = { x0: -100, z0: -100, step: 4, w: 61, h: 51 };
  const terrain = { hdr, data: new Float32Array(hdr.w * hdr.h).fill(5) };
  const bridges = createBridges([road()], terrain);
  assert.ok(bridges.wallsNear(20, 3, 6, 12).length > 0);
  assert.equal(bridges.wallsNear(20, 3, 6, 5).length, 0);
});

// #1511 follow-up: the game pins a deck end to the bank its road climbs to (seatGenericEnds / seatEnd) instead of lifting the bank.
// the river beyond the deck end (x > 0); at the end the bank climbs from 6.9 m to its top, 8.3 m, 4 m on (Rudolf-Brun-Brücke east end)
const dip = (x) => (x > 0 ? 5 : x <= -4 ? 8.3 : 6.9 + (-x / 4) * 1.4);
const bankRoad = { n: 'Quai', cls: 'tertiary', w: 8, pts: [[0, 0], [-30, 0]] };

test('bridgePieces_openEndInAQuayDip_isPinnedToTheBankTopAndRunsOnToIt', () => {
  const [piece] = bridgePieces([road({ tlm: [[0, 8.5], [40, 8.5]] }), bankRoad], dip);
  const index = createDeckIndex([piece]);
  assert.ok(Math.abs(index.surfaceAt(-2, 0) - 8.3) < 0.05, index.surfaceAt(-2, 0));
  assert.ok(Math.abs(index.surfaceAt(0.5, 0) - 8.3) < 0.1, index.surfaceAt(0.5, 0));
  assert.ok(Math.abs(index.surfaceAt(20, 0) - 8.5) < 1e-9);
  assert.equal(index.surfaceAt(-12, 0), null);
});

// #1790: the Altstetten station ramp. The OSM bridge way stops 34 m before the swissTLM3D structure does, so its measured end
// hangs over the service road that goes on from it; neither a seat nor a reach finds that road, which stays below the deck.
test('bridgePieces_endAboveItsGroundRoad_runsDownToTheTerrain', () => {
  const deck = road({ pts: [[0, 0], [40, 0]], tlm: [[0, 8], [40, 10]] });
  const lane = { n: '', cls: 'service', w: 4, pts: [[0, 0], [-60, 0]] };
  const [piece] = bridgePieces([deck, lane], flat(5));
  assert.equal(piece.runs[0], 30);                     // 3 m gap at 10 %
  assert.equal(profileAlong(piece, 0), 5);
  assert.equal(profileAlong(piece, 30), 8);
});

test('bridgePieces_endWellAboveItsGroundRoad_keepsItsHeight', () => {
  const deck = road({ pts: [[0, 0], [40, 0]], tlm: [[0, 11], [40, 12]] });
  const lane = { n: '', cls: 'service', w: 4, pts: [[0, 0], [-60, 0]] };
  const [piece] = bridgePieces([deck, lane], flat(5));
  assert.equal(piece.runs[0], 0);
  assert.equal(profileAlong(piece, 0), 11);
});

test('bridgePieces_endAboveNoRoadAtAll_keepsItsHeight', () => {
  const [piece] = bridgePieces([road({ pts: [[0, 0], [40, 0]], tlm: [[0, 8], [40, 10]] })], flat(5));
  assert.equal(piece.runs[0], 0);
  assert.equal(profileAlong(piece, 0), 8);
});

// #1790: OSM draws the Europabrücke sidewalks as footway pieces of their own, without a profile. Linear between its ends, such a
// piece sinks under the carriageway it belongs to (601078970 runs 3.3 to 6.7 m under 27292996 for 200 m): it follows its surface.
test('bridgePieces_sidewalkBesideAProfiledDeck_followsItsSurface', () => {
  const deck = road({ pts: [[0, 0], [100, 0]], tlm: [[0, 10], [50, 14], [100, 10]] });
  const walk = road({ cls: 'footway', w: 3, tlm: undefined, pts: [[0, 4.5], [100, 4.5]] });
  const [, side] = bridgePieces([deck, walk], flat(5));
  assert.ok(Math.abs(profileAlong(side, 50) - 14) < 0.3, profileAlong(side, 50));
});

test('bridgePieces_footbridgeAcrossADeck_doesNotTakeItsHeight', () => {
  const deck = road({ pts: [[0, 0], [100, 0]], tlm: [[0, 10], [100, 10]] });
  const cross = road({ cls: 'footway', w: 3, tlm: undefined, pts: [[50, -30], [50, 30]] });
  const [, foot] = bridgePieces([deck, cross], flat(5));
  assert.ok(Math.abs(profileAlong(foot, 30) - 5) < 0.01, profileAlong(foot, 30));
});

test('bridgePieces_sidewalkBesideARoadDeck_liesAtTheRoadDeckHeight', () => {
  const deck = road({ tlm: [[0, 9], [40, 9.4]] });
  const walk = { n: '', cls: 'footway', w: 3, bridge: true, pts: [[40.5, 6], [0.5, 6]] };
  const pieces = bridgePieces([deck, walk], flat(5));
  const side = pieces.find((p) => p.road === walk);
  assert.ok(Math.abs(profileAlong(side, 0) - 9.4) < 0.05, profileAlong(side, 0));
  assert.ok(Math.abs(profileAlong(side, side.len) - 9) < 0.05, profileAlong(side, side.len));
});

test('createBridges_leavesTheTerrainUnchanged', () => {
  const hdr = { x0: -100, z0: -100, step: 4, w: 61, h: 51 };
  const terrain = { hdr, data: new Float32Array(hdr.w * hdr.h).fill(5) };
  createBridges([road({ tlm: [[0, 10], [40, 10]] })], terrain);
  assert.ok(terrain.data.every((v) => v === 5));
});

test('parapetWalls_onTheRunOntoTheBank_areLeftOut', () => {
  const [piece] = bridgePieces([road({ tlm: [[0, 8.5], [40, 8.5]] }), bankRoad], dip);
  const walls = parapetWalls(piece, () => -Infinity);
  assert.ok(walls.every((w) => w.ring.every((p) => p[0] >= -0.01)), 'no wall west of the deck end');
});

// #1544: a measured deck end seats on the bank its road climbs to even when that climb is over the game's 3 m (an end without a
// measured height keeps the 3 m). As the Lindenhofstrasse end: the street leaves it at 20.5 m and its bank top stands 3.4 m up, 5 m on.
const bankClimb = (x) => (x < 40 ? 17 : Math.min(23.9, 20.5 + (x - 40) * 0.67));
const climbRoad = { n: 'Lindenhofstrasse', cls: 'residential', w: 5.5, pts: [[40, 0], [80, 0]] };

test('bridgePieces_measuredEndOverABankClimbing3_4m_seatsOnTheBankTop', () => {
  const [piece] = bridgePieces([road({ tlm: [[0, 24.6], [40, 24.6]] }), climbRoad], bankClimb);
  const index = createDeckIndex([piece]);
  assert.ok(Math.abs(index.surfaceAt(45, 0) - bankClimb(45)) < 0.05, index.surfaceAt(45, 0));
  assert.ok(piece.runs[1] < piece.len - 4, `runs on ${piece.len - piece.runs[1]} m onto the bank`);
});

test('bridgePieces_unmeasuredEndOverABankClimbing3_4m_keepsTheGameLimit', () => {
  const [piece] = bridgePieces([road({ tlm: undefined }), climbRoad], bankClimb);
  assert.equal(piece.runs[1], piece.len);
  assert.ok(Math.abs(profileAlong(piece, piece.len) - 20.5) < 0.05, profileAlong(piece, piece.len));
});

// The ends of one committed tile's road decks, from its own roads and heights (as the patrol sees them on the page).
function tileBridgeEnds(id) {
  const tile = JSON.parse(fs.readFileSync(new URL(`../poc/webgpu-zuerich/data/tiles/${id}.json`, import.meta.url)));
  const terrain = parseZth(fs.readFileSync(new URL(`../poc/webgpu-zuerich/data/tiles/${id}.zth`, import.meta.url)));
  const at = (x, z) => heightAt(terrain, x, z);
  return bridgeEnds(resolveBridges(tile.roads, at).pieces, tile.roads, at);
}

const endOfRoad = (ends, roadId, index) => ends.find((end) => end.piece.road.id === roadId && end.index === index);

test('checkBridgeEnd_lindenhofstrasseOverTheStreet_isNoStep', () => {
  const end = endOfRoad(tileBridgeEnds('14_6'), 24978194, 1);
  assert.ok(end, 'the Lindenhofstrasse deck end meets a street');
  const flag = checkBridgeEnd(end);
  assert.equal(flag, null, flag && flag.text);
});

test('checkBridgeEnd_kalkbreitestrasseOverTheStreet_isNoStep', () => {
  const end = endOfRoad(tileBridgeEnds('11_6'), 5944797, 1);
  assert.ok(end, 'the Kalkbreitestrasse deck end meets a street');
  const flag = checkBridgeEnd(end);
  assert.equal(flag, null, flag && flag.text);
});

// #1551: the tiler resolves the bridges once over the whole frame and bakes the pieces to JSON; the page rebuilds the same API.
const fixtureWorld = JSON.parse(fs.readFileSync(new URL('./fixtures/poc-zuerich/world.json', import.meta.url)));
const fixtureTerrain = parseMmh(fs.readFileSync(new URL('./fixtures/poc-zuerich/terrain.mmh', import.meta.url)));
const fixtureAt = (x, z) => heightAt(fixtureTerrain, x, z);
const fixtureSlice = sliceWorld(fixtureWorld);
// as the page and the tiler do: the untagged water crossings marked (#1583), so the Rathausbrücke square is a deck area
const fixtureRoads = markWaterCrossings(fixtureSlice.roads, fixtureSlice.water, fixtureAt);
const RATHAUSBRUECKE = 8147286;
const throughJson = (value) => JSON.parse(JSON.stringify(value));
const ringKey = (ring) => JSON.stringify(ring);

// `count` points along every piece: on the centre line and off it to either side, each with the deck height and no height.
function pointsAlong(pieces, count) {
  const points = [];
  for (const piece of pieces) {
    for (let k = 0; k < count; k++) {
      const t = (piece.len * (k + 0.5)) / count;
      const [x, z] = cutPolyline(piece.pts, t).at(-1);
      const side = ((k % 5) - 2) * piece.hw * 0.6;
      const y = k % 2 ? undefined : profileAlong(piece, t) + 0.3;
      points.push({ x: x + side * 0.7, z: z + side * 0.7, y });
    }
  }
  return points;
}

// `step` m apart over every deck area: inside its outline and just past it (where the parapet stands), with and without a height.
function pointsOnAreas(areas, step) {
  const points = [];
  for (const area of areas) {
    const xs = area.ring.map((p) => p[0]);
    const zs = area.ring.map((p) => p[1]);
    for (let x = Math.min(...xs) - 1; x <= Math.max(...xs) + 1; x += step) {
      for (let z = Math.min(...zs) - 1; z <= Math.max(...zs) + 1; z += step) {
        const k = points.length;
        points.push({ x, z, y: k % 2 ? undefined : area.heightAt(x, z) + 0.3 });
      }
    }
  }
  return points;
}

function assertSameBridges(actual, expected, points, label) {
  for (const { x, z, y } of points) {
    const a = actual.surfaceAt(x, z, y);
    const e = expected.surfaceAt(x, z, y);
    assert.ok(a === e || (a !== null && e !== null && Math.abs(a - e) <= 1e-9), `${label} surfaceAt(${x}, ${z}, ${y}): ${a} vs ${e}`);
    const wa = new Set(actual.wallsNear(x, z, 6, y ?? e ?? 0).map(ringKey));
    const we = new Set(expected.wallsNear(x, z, 6, y ?? e ?? 0).map(ringKey));
    assert.deepEqual(wa, we, `${label} wallsNear(${x}, ${z})`);
  }
}

test('bakedBridges_sameSurface', () => {
  const live = createBridges(fixtureRoads, fixtureTerrain);
  const baked = bridgesFromPieces(throughJson(bakePieces(resolveBridges(fixtureRoads, fixtureAt))), fixtureAt);
  assert.ok(live.pieces.length > 100, live.pieces.length);
  assert.equal(baked.pieces.length, live.pieces.length);
  assertSameBridges(baked, live, pointsAlong(live.pieces, 2000), 'baked');
  assert.deepEqual(baked.pieces.map((p) => p.crossing), live.pieces.map((p) => p.crossing));
  for (const road of fixtureRoads.filter((r) => r.bridge)) {
    assert.deepEqual(baked.pieceFor(road)?.pts ?? null, live.pieceFor(road)?.pts ?? null, `pieceFor ${road.id}`);
  }
  // #1583: the deck areas bake too (the Rathausbrücke): the same deck, parapet walls and drawn parapets from the baked data
  assert.deepEqual(live.areas.map((area) => area.road.id), [RATHAUSBRUECKE]);
  assert.equal(baked.areas.length, live.areas.length);
  const onAreas = pointsOnAreas(live.areas, 0.5);
  assert.ok(onAreas.filter(({ x, z }) => live.areas.some((area) => pointInRing(x, z, area.ring))).length > 1000, onAreas.length);
  assertSameBridges(baked, live, onAreas, 'baked area');
  assert.ok(live.areas[0].walls.length > 0, 'the Rathausbrücke has parapet walls');
  for (const road of fixtureRoads.filter((r) => r.area)) {
    const [mine, theirs] = [baked.areaFor(road), live.areaFor(road)];
    assert.ok(mine && theirs, `areaFor ${road.id}`);
    assert.deepEqual(mine.ring, theirs.ring);
    assert.deepEqual(mine.parapets, theirs.parapets);
    for (const { x, z } of onAreas) assert.ok(Math.abs(mine.heightAt(x, z) - theirs.heightAt(x, z)) <= 1e-9);
  }
});

test('bakedBridges_subset_sameSurfaceOnItsPieces', () => {
  const resolved = resolveBridges(fixtureRoads, fixtureAt);
  const home = (piece) => {
    const [x, z] = cutPolyline(piece.pts, piece.len / 2).at(-1);
    const tile = tileOf(x, z, FIXTURE_GRID);
    return tile && tileId(tile.i, tile.j);
  };
  const counts = new Map();
  for (const piece of resolved.pieces) counts.set(home(piece), (counts.get(home(piece)) || 0) + 1);
  const [busiest] = [...counts].sort((a, b) => b[1] - a[1])[0];
  const mine = resolved.pieces.filter((piece) => home(piece) === busiest);
  assert.ok(mine.length >= 10 && mine.length < resolved.pieces.length, `${busiest}: ${mine.length}`);
  const loaded = bridgesFromPieces(throughJson(bakePieces({ pieces: mine })), fixtureAt);
  // the same pieces out of the whole frame's resolve: their decks and their walls, openings included
  const expected = {
    surfaceAt: createDeckIndex(mine).surfaceAt,
    wallsNear: createWallIndex(mine.flatMap((piece) => piece.walls)).near
  };
  assert.ok(mine.some((piece) => piece.walls.length < parapetWalls(piece, () => -Infinity).length), 'some parapet is opened');
  assertSameBridges(loaded, expected, pointsAlong(mine, 2000), busiest);
});
