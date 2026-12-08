import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isFootbridge, bridgePieces, createDeckIndex, parapetLines, parapetWalls, raiseApproaches, pierStations, profileAlong, createBridges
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

test('raiseApproaches_endOnTheBankBelowTheDeck_isRampedUp', () => {
  const hdr = { x0: -40, z0: -40, step: 4, w: 31, h: 21 };
  const data = new Float32Array(hdr.w * hdr.h).fill(6);
  const terrain = { hdr, data };
  const pieces = bridgePieces([road({ tlm: [[0, 10], [40, 10]] })], flat(6));
  raiseApproaches(terrain, pieces);
  const at = (x, z) => data[Math.round((z - hdr.z0) / 4) * hdr.w + Math.round((x - hdr.x0) / 4)];
  assert.equal(at(-4, 0), 10 - 4 / 16 * 4);
  assert.ok(at(-8, 0) < at(-4, 0));
  assert.equal(at(-40, 0), 6);
  assert.equal(at(-8, 36), 6);
});

test('raiseApproaches_endAlreadyLevel_changesNothing', () => {
  const hdr = { x0: -40, z0: -40, step: 4, w: 31, h: 21 };
  const data = new Float32Array(hdr.w * hdr.h).fill(10);
  raiseApproaches({ hdr, data }, bridgePieces([road({ tlm: [[0, 10], [40, 10]] })], flat(10)));
  assert.ok(data.every((v) => v === 10));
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
