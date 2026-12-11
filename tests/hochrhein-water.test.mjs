// #1809: the Hochrhein's water (#1802) -- the distance to the water edge and the open water surface, from the
// layout's water distance field and polygons or, without a layout, from the hand-traced river polyline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWater } from '../hochrhein-water.js';

// a one-cell distance field reading -10 m at (0, 0) -- 10 m inside the water; 0xf6 is -10 as a signed byte
const SDF_INSIDE = { x0: 0, z0: 0, step: 8, w: 1, h: 1, data: '9g==' };
// a 100 x 100 m water polygon around the origin, the shape waterIndex reads
const RING = [{ rings: [[[-50, -50], [50, -50], [50, 50], [-50, 50]]], level: 2.5, name: 'Rhein' }];
const dry = () => -Infinity;

test('createWater: riverDist uses the SDF when there is a layout', () => {
  const water = createWater({ layout: { sdf: SDF_INSIDE, water: [] }, real: null, river: null, isSurface: () => true, streamH: dry, roadSurfH: dry });
  assert.equal(water.riverDist(0, 0), -10);
});

test('createWater: riverDist falls back to the hand river polyline minus its half width', () => {
  const water = createWater({ layout: null, real: null, river: { hw: 5, pts: [[0, 0], [100, 0]] }, isSurface: () => true, streamH: dry, roadSurfH: dry });
  assert.equal(water.riverDist(50, 8), 3);
  assert.equal(water.riverDist(50, 0), -5);
});

test('createWater: open water is the polygon level inside the river', () => {
  const water = createWater({ layout: { sdf: SDF_INSIDE, water: RING }, real: { hdr: {}, data: [] }, river: null, isSurface: () => true, streamH: dry, roadSurfH: dry });
  assert.equal(water.openWaterAt(0, 0), 2.5);
  assert.equal(water.index.nameAt(0, 0), 'Rhein');
});

test('createWater: open water is null below the surface level, live', () => {
  let surface = true;
  const water = createWater({ layout: { sdf: SDF_INSIDE, water: RING }, real: { hdr: {}, data: [] }, river: null, isSurface: () => surface, streamH: dry, roadSurfH: dry });
  assert.equal(water.openWaterAt(0, 0), 2.5);
  surface = false;
  assert.equal(water.openWaterAt(0, 0), null);
});

test('createWater: a stream counts as water only off the roads', () => {
  // (100, 0) is off the one-cell field, where it reads 127 m from the water: no open water, so the stream decides
  const onRoad = createWater({ layout: { sdf: SDF_INSIDE, water: [] }, real: null, river: null, isSurface: () => true, streamH: () => 1, roadSurfH: () => 2 });
  assert.equal(onRoad.openWaterAt(100, 0), null);
  const offRoad = createWater({ layout: { sdf: SDF_INSIDE, water: [] }, real: null, river: null, isSurface: () => true, streamH: () => 1, roadSurfH: dry });
  assert.equal(offRoad.openWaterAt(100, 0), 1);
});

test('createWater: without a layout there is no distance field and no water index', () => {
  const water = createWater({ layout: null, real: null, river: { hw: 5, pts: [[0, 0], [100, 0]] }, isSurface: () => true, streamH: () => 1, roadSurfH: dry });
  assert.equal(water.sdf, null);
  assert.equal(water.index, null);
  assert.equal(water.openWaterAt(50, 50), null);   // 45 m from the hand river's edge: dry, and a stream needs a layout
});
