/* #1493: the Zürich PoC's world -> map transform. North is up; world z grows to the south, so z maps to canvas y. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { worldToMap, mapToWorld, miniView, blitRect, arrowPoints, bearingDeg, mapLayout, canvasToWorld } from '../poc/webgpu-zuerich/js/zuerich-map-math.js';

const SLICE = { x0: -1125, x1: 1125, z0: -1125, z1: 1125 };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('worldToMap_cornersOfTheSlice_mapToCanvasCorners', () => {
  const nw = worldToMap(-1125, -1125, SLICE, 900);
  near(nw.x, 0); near(nw.y, 0);
  const se = worldToMap(1125, 1125, SLICE, 900);
  near(se.x, 900); near(se.y, 900);
});

test('worldToMap_northIsUp_smallerZIsHigherOnTheCanvas', () => {
  const north = worldToMap(0, -500, SLICE, 900);
  const south = worldToMap(0, 500, SLICE, 900);
  assert.ok(north.y < south.y);
});

test('worldToMap_eastIsRight', () => {
  assert.ok(worldToMap(500, 0, SLICE, 900).x > worldToMap(-500, 0, SLICE, 900).x);
});

test('mapToWorld_inverseOfWorldToMap', () => {
  const p = worldToMap(123.4, -567.8, SLICE, 1800);
  const w = mapToWorld(p.x, p.y, SLICE, 1800);
  near(w.x, 123.4); near(w.z, -567.8);
});

test('miniView_isASquareWindowAroundTheCar', () => {
  const v = miniView({ x: 100, z: -50 }, 400);
  assert.deepEqual(v, { x0: -100, x1: 300, z0: -250, z1: 150 });
});

test('blitRect_sourceRectInTheStaticLayerForTheWindow', () => {
  // the static layer covers the slice at 0.5 px per metre (1125 px): the 400 m window is 200 px there
  const r = blitRect(miniView({ x: 0, z: 0 }, 400), SLICE, 1125);
  near(r.sx, (0 - 200 + 1125) / 2250 * 1125); near(r.sy, r.sx);
  near(r.sw, 200); near(r.sh, 200);
});

test('arrowPoints_headingEastPointsRight_headingNorthPointsUp', () => {
  // th: forward = (cos th, sin th) on (x, z); th = 0 is east, th = -pi/2 is north (-z)
  const east = arrowPoints(10, 10, 0, 5);
  assert.ok(east[0].x > 10 && Math.abs(east[0].y - 10) < 1e-9);
  const north = arrowPoints(10, 10, -Math.PI / 2, 5);
  assert.ok(north[0].y < 10 && Math.abs(north[0].x - 10) < 1e-9);
});

test('bearingDeg_northEastSouthWest', () => {
  near(bearingDeg(-Math.PI / 2), 0);
  near(bearingDeg(0), 90);
  near(bearingDeg(Math.PI / 2), 180);
  near(bearingDeg(Math.PI), 270);
});

test('mapLayout_bigMap_isASquareOf80PercentOfTheViewportHeight', () => {
  assert.deepEqual(mapLayout('big', 1920, 1080), { width: 864, height: 864, side: 864, ox: 0, oy: 0 });
});

test('mapLayout_heldMap_fillsTheViewportAndFitsTheSliceCentred', () => {
  assert.deepEqual(mapLayout('full', 1920, 1080), { width: 1920, height: 1080, side: 1080, ox: 420, oy: 0 });
});

test('mapLayout_heldMapOnAPortraitViewport_fitsTheWidth', () => {
  assert.deepEqual(mapLayout('full', 600, 900), { width: 600, height: 900, side: 600, ox: 0, oy: 150 });
});

test('mapLayout_smallViewport_neverCollapses', () => {
  const layout = mapLayout('full', 0, 0);
  assert.ok(layout.width >= 1 && layout.height >= 1 && layout.side >= 1);
});

test('canvasToWorld_roundTripsWithWorldToMapInTheFittedSlice', () => {
  const layout = mapLayout('full', 1920, 1080);
  for (const [x, z] of [[0, 0], [-1125, 1125], [300.5, -777.25]]) {
    const p = worldToMap(x, z, SLICE, layout.side);
    const back = canvasToWorld(p.x + layout.ox, p.y + layout.oy, layout, SLICE);
    near(back.x, x);
    near(back.z, z);
  }
});

test('canvasToWorld_outsideTheFittedSlice_isNull', () => {
  const layout = mapLayout('full', 1920, 1080);
  assert.equal(canvasToWorld(10, 500, layout, SLICE), null);   // in the side strip left of the slice
  assert.equal(canvasToWorld(960, -5, layout, SLICE), null);
});
