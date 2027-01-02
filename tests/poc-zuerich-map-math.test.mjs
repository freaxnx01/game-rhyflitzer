/* #1493: the Zürich PoC's world -> map transform. North is up; world z grows to the south, so z maps to canvas y. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { worldToMap, mapToWorld, miniView, blitRect, arrowPoints, bearingDeg, mapLayout, canvasToWorld, rollingLayer } from '../poc/webgpu-zuerich/js/zuerich-map-math.js';

const SLICE = { x0: -1125, x1: 1125, z0: -1125, z1: 1125 };
const square = (size) => ({ box: SLICE, w: size, h: size });
const FRAME = { x0: -4376, x1: 4124, z0: -2628, z1: 3872 };
const frameLayout = { box: FRAME, w: 2125, h: 1625 };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('worldToMap_cornersOfTheSlice_mapToCanvasCorners', () => {
  const nw = worldToMap(-1125, -1125, square(900));
  near(nw.x, 0); near(nw.y, 0);
  const se = worldToMap(1125, 1125, square(900));
  near(se.x, 900); near(se.y, 900);
});

test('worldToMap_northIsUp_smallerZIsHigherOnTheCanvas', () => {
  const north = worldToMap(0, -500, square(900));
  const south = worldToMap(0, 500, square(900));
  assert.ok(north.y < south.y);
});

test('worldToMap_eastIsRight', () => {
  assert.ok(worldToMap(500, 0, square(900)).x > worldToMap(-500, 0, square(900)).x);
});

test('mapToWorld_inverseOfWorldToMap', () => {
  const p = worldToMap(123.4, -567.8, square(1800));
  const w = mapToWorld(p.x, p.y, square(1800));
  near(w.x, 123.4); near(w.z, -567.8);
});

test('miniView_isASquareWindowAroundTheCar', () => {
  const v = miniView({ x: 100, z: -50 }, 400);
  assert.deepEqual(v, { x0: -100, x1: 300, z0: -250, z1: 150 });
});

test('blitRect_sourceRectInTheStaticLayerForTheWindow', () => {
  // the static layer covers the slice at 0.5 px per metre (1125 px): the 400 m window is 200 px there
  const r = blitRect(miniView({ x: 0, z: 0 }, 400), square(1125));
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
  assert.deepEqual(mapLayout('big', 1920, 1080, 1), { width: 864, height: 864, mapW: 864, mapH: 864, ox: 0, oy: 0 });
});

test('mapLayout_heldMap_fillsTheViewportAndFitsTheSliceCentred', () => {
  assert.deepEqual(mapLayout('full', 1920, 1080, 1), { width: 1920, height: 1080, mapW: 1080, mapH: 1080, ox: 420, oy: 0 });
});

test('mapLayout_heldMapOnAPortraitViewport_fitsTheWidth', () => {
  assert.deepEqual(mapLayout('full', 600, 900, 1), { width: 600, height: 900, mapW: 600, mapH: 600, ox: 0, oy: 150 });
});

test('mapLayout_smallViewport_neverCollapses', () => {
  const layout = mapLayout('full', 0, 0, 1);
  assert.ok(layout.width >= 1 && layout.height >= 1 && layout.mapW >= 1 && layout.mapH >= 1);
});

test('canvasToWorld_roundTripsWithWorldToMapInTheFittedSlice', () => {
  const layout = mapLayout('full', 1920, 1080, 1);
  for (const [x, z] of [[0, 0], [-1125, 1125], [300.5, -777.25]]) {
    const p = worldToMap(x, z, { box: SLICE, w: layout.mapW, h: layout.mapH });
    const back = canvasToWorld(p.x + layout.ox, p.y + layout.oy, layout, square(0));
    near(back.x, x);
    near(back.z, z);
  }
});

test('canvasToWorld_outsideTheFittedSlice_isNull', () => {
  const layout = mapLayout('full', 1920, 1080, 1);
  assert.equal(canvasToWorld(10, 500, layout, square(0)), null);   // in the side strip left of the slice
  assert.equal(canvasToWorld(960, -5, layout, square(0)), null);
});

test('worldToMap_nonSquareFrame_cornersAt025PxPerMetre', () => {
  const nw = worldToMap(FRAME.x0, FRAME.z0, frameLayout);
  near(nw.x, 0); near(nw.y, 0);
  const se = worldToMap(FRAME.x1, FRAME.z1, frameLayout);
  near(se.x, 2125); near(se.y, 1625);
});

test('mapToWorld_roundTrip_withinHalfAMetre', () => {
  for (const [x, z] of [[0, 0], [-4376, 3872], [1234.5, -2000.25]]) {
    const p = worldToMap(x, z, frameLayout);
    const back = mapToWorld(p.x, p.y, frameLayout);
    assert.ok(Math.abs(back.x - x) < 0.5 && Math.abs(back.z - z) < 0.5);
  }
});

test('mapLayout_nonSquareFrame_heldMapIsLetterboxedByAspect', () => {
  const aspect = 8500 / 6500;
  const layout = mapLayout('full', 1920, 1080, aspect);
  assert.equal(layout.mapH, 1080);
  assert.equal(layout.mapW, Math.round(1080 * aspect));
  assert.equal(layout.ox, Math.round((1920 - layout.mapW) / 2));
  assert.equal(layout.oy, 0);
  const narrow = mapLayout('full', 800, 1080, aspect);   // too narrow for the height: fitted to the width
  assert.equal(narrow.mapW, 800);
  assert.equal(narrow.mapH, Math.round(800 / aspect));
  assert.equal(narrow.ox, 0);
});

test('canvasToWorld_nonSquare_letterboxed', () => {
  const layout = mapLayout('full', 1920, 1080, 8500 / 6500);
  assert.equal(canvasToWorld(layout.ox - 5, 500, layout, frameLayout), null);   // the side strip
  const corner = canvasToWorld(layout.ox, 0, layout, frameLayout);
  near(corner.x, FRAME.x0); near(corner.z, FRAME.z0);
  const centre = canvasToWorld(layout.ox + layout.mapW / 2, layout.mapH / 2, layout, frameLayout);
  near(centre.x, (FRAME.x0 + FRAME.x1) / 2); near(centre.z, (FRAME.z0 + FRAME.z1) / 2);
});

test('rollingLayer_recentresAfter300m', () => {
  const layer = rollingLayer({ span: 1200, recentre: 300 });
  assert.equal(layer.needsRecentre({ x: 0, z: 0 }), true);   // nothing painted yet
  layer.recentre({ x: 100, z: 50 });
  assert.deepEqual(layer.box, { x0: -500, x1: 700, z0: -550, z1: 650 });
  assert.equal(layer.needsRecentre({ x: 399, z: 50 }), false);
  assert.equal(layer.needsRecentre({ x: 100, z: 349 }), false);
  assert.equal(layer.needsRecentre({ x: 400, z: 50 }), true);
  assert.equal(layer.needsRecentre({ x: 100 + 250, z: 50 + 250 }), true);   // 354 m away diagonally
});

// #1551 fix round 1: the minimap's layer is painted in bounded steps, the big map's layers once
import { rollingPaintSteps, createBigMapLayer } from '../poc/webgpu-zuerich/js/zuerich-map.js';

const fakeCtx = () => {
  const calls = { fillRect: 0, fill: 0, stroke: 0 };
  const noop = () => {};
  const ctx = new Proxy({}, {
    get: (target, name) => (name === 'calls' ? calls : name in calls ? () => { calls[name]++; } : noop),
    set: () => true
  });
  return ctx;
};

test('rollingPaintSteps_manyItems_everyStepIsBoundedByTheChunk', () => {
  const ring = [[0, 0], [1, 0], [1, 1]];
  const view = {
    waterRingsNear: () => [ring, ring],
    roadsNear: () => Array.from({ length: 1000 }, () => ({ pts: ring, w: 7 })),
    buildingsNear: () => Array.from({ length: 2500 }, () => ({ ring }))
  };
  const job = rollingPaintSteps({ ctx: fakeCtx(), view, centre: { x: 0, z: 0 }, chunk: 100 });
  const counts = [];
  let step = job.next();
  while (!step.done) { counts.push(step.value); step = job.next(); }
  assert.ok(counts.every((n) => n <= 100 || n === 2), counts.join());   // 2 = the water rings of the first step
  assert.equal(counts.reduce((sum, n) => sum + n, 0), 2 + 1000 + 2500);   // all work done, once
  assert.ok(counts.length >= 10 + 25);
  assert.equal(step.value.w, 1200);
});

test('createBigMapLayer_roadsArriveLater_staticLayersPaintedOnce', () => {
  const ctx = fakeCtx();
  const far = { '0_0': [[0, 0, 10, 10, 0, 0, 5], [20, 0, 10, 10, 0, 0, 5]], '1_0': [[40, 0, 10, 10, 0, 0, 5]] };
  const frame = { x0: -4376, x1: 4124, z0: -2628, z1: 3872 };
  const view = { water: [{ rings: [[[0, 0], [1, 0], [1, 1]]] }] };
  const layer = createBigMapLayer({ frame, view, far, makeLayer: () => ({ layer: {}, ctx }) });
  layer.paintStatic();
  const farBoxes = ctx.calls.fillRect;
  assert.equal(farBoxes, 3);
  layer.addRoads({ roads: [{ w: 8, p: [0, 0, 10, 10] }] });
  assert.equal(ctx.calls.fillRect, farBoxes);   // the far boxes were not drawn again
  assert.deepEqual(layer.paints, { static: 1, roads: 1 });
  assert.equal(layer.layout.w, 2125);
  assert.equal(layer.layout.h, 1625);
});

// #1797: the big map zooms with the mouse wheel
import { zoomBoxAt, MAP_ZOOM_MAX, wheelZoomFactor } from '../poc/webgpu-zuerich/js/zuerich-map-math.js';

const ZOOM_FRAME = { x0: -4000, x1: 4500, z0: -3000, z1: 3500 };
const widthOf = (b) => b.x1 - b.x0;

test('zoomBoxAt_zoomInOnTheCentre_halvesTheBoxAroundIt', () => {
  const box = zoomBoxAt(ZOOM_FRAME, ZOOM_FRAME, { x: 250, z: 250 }, 2);
  assert.equal(widthOf(box), widthOf(ZOOM_FRAME) / 2);
  assert.equal((box.x0 + box.x1) / 2, 250);
  assert.equal((box.z0 + box.z1) / 2, 250);
});

test('zoomBoxAt_zoomInOnAPoint_keepsThePointUnderThePointer', () => {
  const anchor = { x: 3000, z: -2000 };
  const fx = (anchor.x - ZOOM_FRAME.x0) / widthOf(ZOOM_FRAME);
  const box = zoomBoxAt(ZOOM_FRAME, ZOOM_FRAME, anchor, 2);
  assert.ok(Math.abs((anchor.x - box.x0) / widthOf(box) - fx) < 1e-9);
});

test('zoomBoxAt_keepsTheFrameAspect', () => {
  const box = zoomBoxAt(ZOOM_FRAME, ZOOM_FRAME, { x: 0, z: 0 }, 3);
  assert.ok(Math.abs(widthOf(box) / (box.z1 - box.z0) - widthOf(ZOOM_FRAME) / (ZOOM_FRAME.z1 - ZOOM_FRAME.z0)) < 1e-9);
});

test('zoomBoxAt_zoomOutPastTheFrame_isTheFrame', () => {
  const inner = zoomBoxAt(ZOOM_FRAME, ZOOM_FRAME, { x: 0, z: 0 }, 4);
  assert.deepEqual(zoomBoxAt(inner, ZOOM_FRAME, { x: 0, z: 0 }, 1 / 100), ZOOM_FRAME);
});

test('zoomBoxAt_zoomInPastTheMax_stopsAtTheMax', () => {
  let box = ZOOM_FRAME;
  for (let i = 0; i < 50; i++) box = zoomBoxAt(box, ZOOM_FRAME, { x: 0, z: 0 }, 2);
  assert.ok(Math.abs(widthOf(ZOOM_FRAME) / widthOf(box) - MAP_ZOOM_MAX) < 1e-9);
});

test('zoomBoxAt_nearTheEdge_staysInsideTheFrame', () => {
  const box = zoomBoxAt(ZOOM_FRAME, ZOOM_FRAME, { x: ZOOM_FRAME.x1, z: ZOOM_FRAME.z1 }, 8);
  assert.ok(box.x1 <= ZOOM_FRAME.x1 && box.z1 <= ZOOM_FRAME.z1 && box.x0 >= ZOOM_FRAME.x0 && box.z0 >= ZOOM_FRAME.z0);
  const other = zoomBoxAt(ZOOM_FRAME, ZOOM_FRAME, { x: ZOOM_FRAME.x0, z: ZOOM_FRAME.z0 }, 8);
  assert.ok(other.x0 >= ZOOM_FRAME.x0 && other.z0 >= ZOOM_FRAME.z0);
});

test('wheelZoomFactor_wheelUp_zoomsInAndDownZoomsOut', () => {
  assert.ok(wheelZoomFactor(-100) > 1);
  assert.ok(wheelZoomFactor(100) < 1);
  assert.equal(wheelZoomFactor(0), 1);
  assert.ok(Math.abs(wheelZoomFactor(-100) * wheelZoomFactor(100) - 1) < 1e-9);
});

// #1590: the tunnels of the frame on both maps -- dashed under the roads' colours, the rail tubes darker than the road tubes
import { tunnelDash, rollingPaintSteps as rollingPaint } from '../poc/webgpu-zuerich/js/zuerich-map.js';

const TUNNELS = [
  { kind: 'road', w: 11, pts: [[0, 0, -10], [200, 0, -10]], portals: [true, true] },
  { kind: 'rail', w: 5, pts: [[0, 50, -20], [200, 50, -20]], portals: [true, true] }
];

// A canvas context that logs every call and every style it is set to, in order.
const logCtx = () => {
  const log = [];
  return new Proxy({ log }, {
    get: (target, name) => (name === 'log' ? log : (...args) => { log.push([name, ...args]); }),
    set: (target, name, value) => { log.push(['=', name, value]); return true; }
  });
};

test('tunnelDash_road_isDashed', () => {
  assert.deepEqual(tunnelDash('road').dash, [6, 4]);
  assert.deepEqual(tunnelDash('rail').dash, [6, 4]);
  assert.notEqual(tunnelDash('rail').colour, tunnelDash('road').colour);
  assert.equal(tunnelDash('what').colour, tunnelDash('road').colour, 'an unknown kind reads as a road tube');
});

test('rollingPaintSteps_tunnelsAreDashedAfterTheRoads', () => {
  const ring = [[0, 0], [1, 0], [1, 1]];
  const view = { waterRingsNear: () => [ring], roadsNear: () => [{ pts: ring, w: 7 }], buildingsNear: () => [] };
  const ctx = logCtx();
  [...rollingPaint({ ctx, view, centre: { x: 0, z: 0 }, tunnels: TUNNELS })];
  const dashes = ctx.log.filter(([name]) => name === 'setLineDash');
  assert.equal(dashes.length, TUNNELS.length + 1, 'one dash per tunnel, and the dash cleared at the end');
  assert.deepEqual(dashes[0], ['setLineDash', [6, 4]]);
  assert.deepEqual(dashes.at(-1), ['setLineDash', []]);
  const colours = ctx.log.filter(([mark, name]) => mark === '=' && name === 'strokeStyle').map(([, , value]) => value);
  assert.deepEqual(colours.slice(-2), [tunnelDash('road').colour, tunnelDash('rail').colour]);
  const at = (name) => ctx.log.findIndex(([entry]) => entry === name);
  assert.ok(at('setLineDash') > at('stroke'), 'the tunnels are painted over the roads');
});

test('rollingPaintSteps_withoutTunnels_paintsNoDash', () => {
  const view = { waterRingsNear: () => [], roadsNear: () => [], buildingsNear: () => [] };
  const ctx = logCtx();
  [...rollingPaint({ ctx, view, centre: { x: 0, z: 0 } })];
  assert.equal(ctx.log.filter(([name]) => name === 'setLineDash').length, 0);
});

// #1987: a left-drag pans the big map; a short press stays a click; a double-click after a drag does not beam
import { DRAG_THRESHOLD_PX, isDrag, panBox, beamAllowed } from '../poc/webgpu-zuerich/js/zuerich-map-math.js';

test('isDrag_belowTheThreshold_isAClick', () => {
  assert.equal(DRAG_THRESHOLD_PX, 4);
  assert.equal(isDrag(3, 0), false);
  assert.equal(isDrag(2, 2), false);
  assert.equal(isDrag(0, 4), true);
  assert.equal(isDrag(-3, -3), true);
});

const PAN_FRAME = { x0: -4000, x1: 4500, z0: -3000, z1: 3500 };
const PAN_START = { x0: 0, x1: 1000, z0: 0, z1: 1000 * 6500 / 8500 };

test('panBox_dragRightAndDown_showsWhatLiesWestAndNorth', () => {
  const box = panBox(PAN_START, PAN_FRAME, 100, 50, 1000, 765);
  near(box.x0, PAN_START.x0 - 100);   // 100 px of a 1000 px map over 1000 m
  near(box.z0, PAN_START.z0 - 50 / 765 * (PAN_START.z1 - PAN_START.z0));
  near(box.x1 - box.x0, PAN_START.x1 - PAN_START.x0);
  near(box.z1 - box.z0, PAN_START.z1 - PAN_START.z0);
});

test('panBox_dragPastTheEdge_staysInsideTheFrame', () => {
  const box = panBox(PAN_START, PAN_FRAME, 100000, -100000, 1000, 765);
  near(box.x0, PAN_FRAME.x0);
  near(box.z1, PAN_FRAME.z1);
  near(box.x1 - box.x0, 1000);
});

test('panBox_wholeFrame_doesNotMove', () => {
  assert.deepEqual(panBox(PAN_FRAME, PAN_FRAME, 300, 200, 1000, 765), PAN_FRAME);
});

test('beamAllowed_onlyWhenNeitherPressOfTheDoubleClickDragged', () => {
  assert.equal(beamAllowed([]), true);
  assert.equal(beamAllowed([false]), true);
  assert.equal(beamAllowed([false, false]), true);
  assert.equal(beamAllowed([true, false]), false);
  assert.equal(beamAllowed([false, true]), false);
  assert.equal(beamAllowed([true, false, false]), true);   // only the last two presses count
});

// #1987: the big map's sharp layer covers the shown part plus a margin, at the map's own pixels per metre
import { sharpCover, needsSharpRepaint, SHARP_OVERSCAN, SHARP_MAX_PX } from '../poc/webgpu-zuerich/js/zuerich-map-math.js';

const inside = (inner, outer) => inner.x0 >= outer.x0 - 1e-9 && inner.x1 <= outer.x1 + 1e-9 && inner.z0 >= outer.z0 - 1e-9 && inner.z1 <= outer.z1 + 1e-9;

test('sharpCover_zoomedInMidFrame_growsByTheOverscanOnEachSide', () => {
  const shown = { x0: 0, x1: 1000, z0: 0, z1: 800 };
  const cover = sharpCover(shown, PAN_FRAME, 1);
  near(cover.x0, -1000 * SHARP_OVERSCAN);
  near(cover.x1, 1000 + 1000 * SHARP_OVERSCAN);
  near(cover.z0, -800 * SHARP_OVERSCAN);
  near(cover.z1, 800 + 800 * SHARP_OVERSCAN);
});

test('sharpCover_nearTheEdge_staysInsideTheFrame', () => {
  const shown = { x0: PAN_FRAME.x0, x1: PAN_FRAME.x0 + 1000, z0: PAN_FRAME.z1 - 800, z1: PAN_FRAME.z1 };
  const cover = sharpCover(shown, PAN_FRAME, 1);
  assert.ok(inside(cover, PAN_FRAME));
  assert.ok(inside(shown, cover));
});

test('sharpCover_manyPixelsPerMetre_isCappedButStillCoversTheShownPart', () => {
  const shown = { x0: 0, x1: 1000, z0: 0, z1: 800 };
  const cover = sharpCover(shown, PAN_FRAME, 3);   // 3000 px for the shown part alone
  assert.ok((cover.x1 - cover.x0) * 3 <= SHARP_MAX_PX + 1e-6);
  assert.ok(inside(shown, cover));
  const huge = sharpCover(shown, PAN_FRAME, 10);   // the shown part alone is wider than the cap
  assert.deepEqual(huge, shown);
});

test('needsSharpRepaint_noLayerYet_isTrue', () => {
  assert.equal(needsSharpRepaint(null, PAN_START, 1), true);
});

test('needsSharpRepaint_shownInsideAtTheSameScale_isFalse', () => {
  const cache = { box: { x0: -500, x1: 1500, z0: -500, z1: 1500 }, pxPerMetre: 1.5 };
  assert.equal(needsSharpRepaint(cache, PAN_START, 1.5), false);
  assert.equal(needsSharpRepaint(cache, PAN_START, 1.5 * 1.004), false);   // rounding of the layer's size
});

test('needsSharpRepaint_zoomedOrPannedOut_isTrue', () => {
  const cache = { box: { x0: -500, x1: 1500, z0: -500, z1: 1500 }, pxPerMetre: 1.5 };
  assert.equal(needsSharpRepaint(cache, PAN_START, 2), true);
  assert.equal(needsSharpRepaint(cache, { ...PAN_START, x0: 600, x1: 1600 }, 1.5), true);
});

// #1987: the sharp view paints only what lies near its box, with roads as wide as the scale says
import { paintSharpView } from '../poc/webgpu-zuerich/js/zuerich-map.js';

const widthsCtx = () => {
  const widths = [];
  let lineWidth = 1;
  const noop = () => {};
  return new Proxy({}, {
    get: (target, name) => (name === 'widths' ? widths : name === 'stroke' ? () => widths.push(lineWidth) : noop),
    set: (target, name, value) => { if (name === 'lineWidth') lineWidth = value; return true; }
  });
};

test('paintSharpView_roadsFarOutsideTheBox_areNotStroked', () => {
  const ctx = widthsCtx();
  const box = { x0: 0, x1: 1000, z0: 0, z1: 800 };
  const map = { roads: [{ w: 8, p: [100, 100, 200, 200] }, { w: 8, p: [5000, 5000, 5100, 5100] }] };
  const layout = paintSharpView({ ctx, box, w: 2000, h: 1600, view: { water: [] }, far: {}, map, green: {}, tunnels: [] });
  assert.deepEqual(ctx.widths, [8 * 2 * 1.6]);   // one road, 8 m at 2 px/m, the big map's 1.6 widening
  assert.deepEqual(layout, { box, w: 2000, h: 1600 });
});

test('paintSharpView_farBoxesOutsideTheBox_areSkipped', () => {
  const ctx = fakeCtx();
  const box = { x0: 0, x1: 1000, z0: 0, z1: 800 };
  const far = { a: [[500, 400, 10, 10, 0, 0, 5], [9000, 9000, 10, 10, 0, 0, 5]] };
  paintSharpView({ ctx, box, w: 1000, h: 800, view: { water: [] }, far, map: { roads: [] }, green: {}, tunnels: [] });
  assert.equal(ctx.calls.fillRect, 1 + 1);   // the ground, then the one far box inside
});

// #2686: undiscovered fountains are grey dots on the minimap, found ones coloured by kind, figures a gold star
import { paintFountainDots, paintChurchCrosses } from '../poc/webgpu-zuerich/js/zuerich-map.js';

test('paintFountainDots_ColourByKind_FigureLargerAndFoundOnTop', () => {
  const drawn = [];
  const ctx = {
    beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, stroke() {},
    arc(x, y, r) { drawn.push({ x, r }); }, fill() { drawn.push(this.fillStyle); }
  };
  paintFountainDots(ctx, [{ x: 1, y: 1, kind: 0, found: true }, { x: 2, y: 2, kind: 1, found: true }, { x: 3, y: 3, kind: 2, found: false }], 200);
  assert.deepEqual(drawn.filter((entry) => typeof entry === 'string'), ['#c3c8cf', '#4da3ff', '#35d0c0']);
  const star = [];
  paintFountainDots({ ...ctx, lineTo: (x, y) => star.push([x, y]), fill() { star.push(this.fillStyle); } }, [{ x: 50, y: 50, kind: 2, found: true }], 200);
  assert.equal(star.at(-1), '#ffd34d');
  assert.equal(star.length, 10);   // nine lineTo of a five-pointed star, then the fill
});

test('paintFountainDots_foundWall_hasAColourOfItsOwn', () => {
  const fills = [];
  const ctx = { beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, stroke() {}, arc() {}, fill() { fills.push(this.fillStyle); } };
  paintFountainDots(ctx, [0, 1, 3].map((kind) => ({ x: 1, y: 1, kind, found: true })), 200);
  assert.equal(fills.length, 3);
  assert.ok(fills.every((colour) => /^#[0-9a-f]{6}$/.test(colour)), String(fills));
  assert.equal(new Set(fills).size, 3);
});

// #2763: churches are crosses on the minimap -- grey while undiscovered, violet once found, found on top
test('paintChurchCrosses_GreyThenVioletOnTop', () => {
  const strokes = [];
  const ctx = { beginPath() {}, moveTo() {}, lineTo() {}, stroke() { strokes.push(this.strokeStyle); } };
  paintChurchCrosses(ctx, [{ x: 10, y: 10, found: true }, { x: 20, y: 20, found: false }], 200);
  assert.deepEqual(strokes.filter((colour) => colour !== '#0b0d12'), ['#c3c8cf', '#a56bff']);
  assert.equal(strokes.length, 4);   // a dark edge under each of the two
});
