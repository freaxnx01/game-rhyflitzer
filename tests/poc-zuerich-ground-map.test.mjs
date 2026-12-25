// #2445 Task 2: the ground colour map's coordinates and weights, as pure functions the shader re-encodes in TSL.
// The bake's 512-px texel centres sit on the tile box edges (the last texel's centre is the box corner), so the UV
// maps the clamped position to the texel centres, not to [0, 1] of the texture. A road may run past its own tile's
// box (131 of the 39,525 road points, by up to 202 m): the position clamps to the tile's edge and the weight fades
// the colour back to today's procedural one over 4 m outside.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TILE } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';
import { tileUv, boxWeight, coarseUv, coarseWeight, EDGE_FADE_M, MAP_PX, ASPHALT_DARK, ASPHALT_LIGHT, ROAD_WARMTH, warmRoadColour } from '../poc/webgpu-zuerich/js/zuerich-ground-map.js';

const origin = { x: TILE.x0 + 14 * TILE.size, z: TILE.z0 + 7 * TILE.size };   // the start tile 14_7

test('tileUv_boxEdges_mapToTheTexelCentres', () => {
  const uv = tileUv(origin.x, origin.z, origin);
  assert.ok(Math.abs(uv.u - 0.5 / MAP_PX) < 1e-12);
  assert.ok(Math.abs(uv.v - 0.5 / MAP_PX) < 1e-12);
  const far = tileUv(origin.x + TILE.size, origin.z + TILE.size, origin);
  assert.ok(Math.abs(far.u - (MAP_PX - 0.5) / MAP_PX) < 1e-12);
  assert.ok(Math.abs(far.v - (MAP_PX - 0.5) / MAP_PX) < 1e-12);
});

test('tileUv_vGrowsWithZ', () => {
  assert.ok(tileUv(origin.x, origin.z + 10, origin).v > tileUv(origin.x, origin.z, origin).v);
  assert.ok(tileUv(origin.x + 10, origin.z, origin).u > tileUv(origin.x, origin.z, origin).u);
});

test('tileUv_neighboursSharedEdge_theSameBakedTexel', () => {
  const east = { x: origin.x + TILE.size, z: origin.z };
  const onEdge = origin.x + TILE.size;
  // the bake's last texel centre and the neighbour's first sit on the same world line
  assert.ok(Math.abs(tileUv(onEdge, origin.z, origin).u - (MAP_PX - 0.5) / MAP_PX) < 1e-12);
  assert.ok(Math.abs(tileUv(onEdge, origin.z, east).u - 0.5 / MAP_PX) < 1e-12);
});

test('tileUv_202mOutside_clampsToTheEdge', () => {
  const uv = tileUv(origin.x - 202, origin.z + 900, origin);
  assert.ok(Math.abs(uv.u - 0.5 / MAP_PX) < 1e-12);
  assert.ok(Math.abs(uv.v - (MAP_PX - 0.5) / MAP_PX) < 1e-12);
});

test('boxWeight_inside_isOne_atBoxEdgesToo', () => {
  assert.equal(boxWeight(origin.x + 250, origin.z + 250, origin), 1);
  assert.equal(boxWeight(origin.x, origin.z, origin), 1);
  assert.equal(boxWeight(origin.x + TILE.size, origin.z + TILE.size, origin), 1);
});

test('boxWeight_fadesToZeroOver4mOutside', () => {
  assert.equal(EDGE_FADE_M, 4);
  assert.equal(boxWeight(origin.x - 2, origin.z, origin), 0.5);
  assert.equal(boxWeight(origin.x, origin.z + TILE.size + 1, origin), 0.75);
  assert.equal(boxWeight(origin.x - 4, origin.z, origin), 0);
  assert.equal(boxWeight(origin.x - 202, origin.z + 900, origin), 0);
  assert.equal(boxWeight(origin.x - 2, origin.z - 2, origin), 0.5, 'a 2 m corner is 2 m out on both axes');
  assert.equal(boxWeight(origin.x - 2, origin.z - 8, origin), 0, 'the corner takes the larger outside distance');
});

test('coarseUv_frame23x15_noHalfTexel', () => {
  const frame = { x0: TILE.x0, x1: TILE.x0 + 23 * TILE.size, z0: TILE.z0, z1: TILE.z0 + 15 * TILE.size };
  const uv = coarseUv(frame.x0, frame.z0, frame);
  assert.deepEqual(uv, { u: 0, v: 0 });
  const far = coarseUv(frame.x1, frame.z1, frame);
  assert.ok(Math.abs(far.u - 1) < 1e-12 && Math.abs(far.v - 1) < 1e-12);
  const middle = coarseUv(frame.x0 + 23 * TILE.size / 2, frame.z0, frame);
  assert.ok(Math.abs(middle.u - 0.5) < 1e-12);
});

test('coarseWeight_withAndWithoutGnd', () => {
  assert.equal(coarseWeight({ gnd: 1 }), 1);
  assert.equal(coarseWeight({}), 0);
  assert.equal(coarseWeight(null), 0);
  assert.equal(coarseWeight(undefined), 0);
});

// #2445: the aerial photo's road colour is near-neutral (Niederdorfstrasse: sRGB 135/132/129, linear b/r 0.90); the
// asphalt pair it replaces is deliberately warm (#1577, linear b/r 0.77), because a road in a canyon's shade is lit by
// the blue sky alone. warmRoadColour caps green and blue at the asphalt's own share of red, so the photo keeps its
// brightness and any warmer colour, and a grey or blue-cast texel is pulled to the asphalt's hue.
const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const channels = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map((c) => srgbToLinear(c / 255));

test('roadWarmth_isTheAsphaltPairsLinearMeanRatio', () => {
  const [dark, light] = [channels(ASPHALT_DARK), channels(ASPHALT_LIGHT)];
  const mean = dark.map((c, k) => (c + light[k]) / 2);
  assert.ok(Math.abs(ROAD_WARMTH.g - mean[1] / mean[0]) < 1e-12);
  assert.ok(Math.abs(ROAD_WARMTH.b - mean[2] / mean[0]) < 1e-12);
  assert.ok(ROAD_WARMTH.b < ROAD_WARMTH.g && ROAD_WARMTH.g < 1, 'warm: r > g > b');
});

test('warmRoadColour_neutralGrey_takesTheAsphaltHue_keepsRed', () => {
  const warm = warmRoadColour({ r: 0.24, g: 0.24, b: 0.24 });
  assert.equal(warm.r, 0.24);
  assert.ok(Math.abs(warm.g - 0.24 * ROAD_WARMTH.g) < 1e-12);
  assert.ok(Math.abs(warm.b - 0.24 * ROAD_WARMTH.b) < 1e-12);
});

test('warmRoadColour_warmerThanAsphalt_staysAsItIs', () => {
  const ochre = { r: 0.5, g: 0.3, b: 0.1 };
  assert.deepEqual(warmRoadColour(ochre), ochre);
});

test('warmRoadColour_neverBluerThanTheAsphalt', () => {
  for (const colour of [{ r: 0.1, g: 0.2, b: 0.4 }, { r: 0.24, g: 0.23, b: 0.22 }, { r: 0, g: 0.1, b: 0.1 }]) {
    const warm = warmRoadColour(colour);
    assert.ok(warm.b <= warm.r * ROAD_WARMTH.b + 1e-12 && warm.g <= warm.r * ROAD_WARMTH.g + 1e-12, JSON.stringify(warm));
    assert.ok(warm.g <= colour.g && warm.b <= colour.b, 'only ever lowers green and blue');
  }
});
