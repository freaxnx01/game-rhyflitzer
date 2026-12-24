import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { outerWalls, topAt, compassOf } from '../landmarkwalls.js';
import { windowCentres, layoutWall, resolveSpec, peaksOf, buildFacade, hexToRgb, glassBands, paneCount, LAYOUT } from '../landmarkfacade.js';
import { drawRelief, RELIEF_SIZE } from '../landmarkfacadetex.js';

// a box 10 x 6 (x east, z south) 6 m high from y 0, as the export writes it: floor, vertical wall quads, flat roof
function box(x0, z0, x1, z1, h) {
  const t = [];
  const quad = (a, b, c, d) => t.push(...a, ...b, ...c, ...a, ...c, ...d);
  quad([x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1]);
  quad([x0, h, z0], [x1, h, z0], [x1, h, z1], [x0, h, z1]);
  quad([x0, 0, z1], [x1, 0, z1], [x1, h, z1], [x0, h, z1]);   // south
  quad([x1, 0, z1], [x1, 0, z0], [x1, h, z0], [x1, h, z1]);   // east
  quad([x1, 0, z0], [x0, 0, z0], [x0, h, z0], [x1, h, z0]);   // north
  quad([x0, 0, z0], [x0, 0, z1], [x0, h, z1], [x0, h, z0]);   // west
  return t;
}

test('outerWalls_box_returnsFourWallsFacingOutward', () => {
  const walls = outerWalls(box(0, 0, 10, 6, 6));
  assert.deepEqual(walls.map(w => w.compass).sort(), ['e', 'n', 's', 'w']);
  const south = walls.find(w => w.compass === 's');
  assert.ok(Math.abs(south.len - 10) < 0.01);
  assert.deepEqual(south.n.map(v => Math.round(v) + 0), [0, 1]);
  assert.ok(south.t[0] > 0.99, 'seen from outside, a south wall runs west to east');
  assert.ok(Math.abs(south.a[0]) < 0.01, 'a is the left (west) end');
});

test('outerWalls_twoTouchingBoxes_dropsThePartyWall', () => {
  const walls = outerWalls([...box(0, 0, 10, 6, 6), ...box(10, 0, 16, 6, 6)]);
  assert.equal(walls.filter(w => w.compass === 'e').length, 1);
  assert.equal(walls.filter(w => w.compass === 'w').length, 1);
  assert.equal(walls.find(w => w.compass === 's').len, 16);
});

test('outerWalls_kindergartenExport_findsItsFourSides', () => {
  const tris = JSON.parse(readFileSync(new URL('./fixtures/landmark-kindergarten-tris.json', import.meta.url))).kindergarten;
  const walls = outerWalls(tris);
  assert.deepEqual(walls.map(w => w.compass), ['e', 'n', 's', 'w']);
  assert.ok(walls.every(w => w.len > 17 && w.len < 21.5), walls.map(w => w.len));
});

test('compassOf_normals_pickTheDominantAxis', () => {
  assert.equal(compassOf(0, -1), 'n'); assert.equal(compassOf(0.2, 1), 's'); assert.equal(compassOf(1, 0.3), 'e'); assert.equal(compassOf(-1, 0), 'w');
});

test('topAt_sawtooth_interpolatesBetweenCorners', () => {
  const wall = { edge: [[0, 5], [4, 7], [8, 5]] };
  assert.equal(topAt(wall, 2), 6); assert.equal(topAt(wall, -1), 5); assert.equal(topAt(wall, 99), 5);
});

test('windowCentres_tenMetres_evenSlotsInsideTheMargins', () => {
  const c = windowCentres(10, 3, 1.2);
  assert.equal(c.length, 2);
  assert.ok(Math.abs(c[0] - 0.9 - 2.05) < 1e-9 || c[0] > 0.9);
  assert.ok(c[1] - c[0] > 3 && c[0] - 0.6 >= 0.9 - 1e-9);
  assert.deepEqual(windowCentres(2, 3, 1.2), []);
});

const SOUTH = { len: 20, edge: [[0, 9], [20, 9]] };

test('layoutWall_noOpeningsSpec_returnsNothing', () => {
  assert.deepEqual(layoutWall(SOUTH, resolveSpec({ floors: 2 }, 's'), 0), { windows: [], doors: [] });
});

test('layoutWall_twoFloors_putsWholeWindowsBelowTheEave', () => {
  const spec = resolveSpec({ floors: 2, floorH: 3.2, size: [1.2, 1.5, 0.9], walls: { s: { bay: 3 } } }, 's');
  const { windows } = layoutWall(SOUTH, spec, 0);
  assert.equal(windows.length, 12);
  assert.ok(windows.every(w => w.y1 <= 9 - 0.3 && w.u0 >= 0.9 - 1e-9 && w.u1 <= 19.1 + 1e-9));
});

test('layoutWall_door_removesTheGroundWindowsBesideItButKeepsTheFloorsAbove', () => {
  const spec = resolveSpec({ floors: 2, floorH: 3.2, size: [1.2, 1.5, 0.9], walls: { s: { bay: 3, door: { u: 0.5, w: 2, h: 2.4 } } } }, 's');
  const { windows, doors } = layoutWall(SOUTH, spec, 0);
  assert.equal(doors.length, 1); assert.equal(doors[0].u0, 9);
  assert.ok(windows.filter(w => w.row === 0).every(w => w.u1 <= 8.6 || w.u0 >= 11.4));
  assert.equal(windows.filter(w => w.row === 1).length, 6);   // the upper floor keeps its windows above the door
});

test('layoutWall_lowEave_dropsTheRowThatDoesNotFit', () => {
  const low = { len: 20, edge: [[0, 3.4], [20, 3.4]] };
  const spec = resolveSpec({ floors: 2, floorH: 3.2, size: [1.2, 1.5, 0.9], walls: { s: { bay: 3 } } }, 's');
  assert.ok(layoutWall(low, spec, 0).windows.every(w => w.row === 0));
});

test('resolveSpec_numberedWall_overridesItsSide', () => {
  const f = { walls: { s: { bay: 3 }, s1: { bay: 5 } } };
  assert.equal(resolveSpec(f, 's', 0).bay, 3); assert.equal(resolveSpec(f, 's', 1).bay, 5); assert.equal(resolveSpec(f, 'n', 0).hasOpenings, false);
});

test('peaksOf_sawtooth_findsTheApexesOnly', () => {
  assert.deepEqual(peaksOf({ edge: [[0, 29], [2.7, 30.7], [4.5, 29], [7.1, 30.7], [9, 29]] }), [2.7, 7.1]);
});

test('layoutWall_peaks_addsOneWindowUnderEachApex', () => {
  const wall = { len: 9, edge: [[0, 29], [2.7, 30.7], [4.5, 29], [7.1, 30.7], [9, 29]] };
  const { windows } = layoutWall(wall, resolveSpec({ walls: { e: { bay: 0, peaks: { size: [1, 1.2] } } } }, 'e'), 19);
  assert.equal(windows.length, 2);
  assert.ok(windows.every(w => w.y1 < 30.7 && w.row === -1));
});

test('buildFacade_battensBox_clads_everyWallAndFillsTheBuffers', () => {
  const walls = outerWalls(box(0, 0, 10, 6, 6));
  const r = buildFacade(walls, { style: 'battens', floors: 1, floorH: 3, size: [1, 1, 1], depth: 0.3, walls: { s: { bay: 3, door: { u: 0.5, w: 1.6, h: 2.2 } } } }, hexToRgb('#aaa392'), () => 0);
  assert.equal(r.bufs.clad.idx.length / 6, 4);
  assert.equal(r.doors.length, 1); assert.ok(r.windows.length >= 1);
  for (const b of Object.values(r.bufs)) { assert.equal(b.pos.length / 3, b.nrm.length / 3); assert.equal(b.pos.length / 3, b.col.length / 3); assert.equal(b.pos.length / 3, b.uv.length / 2); assert.ok(b.idx.every(i => i < b.pos.length / 3)); }
});

test('buildFacade_overlay_standsOutsideTheWallPlane', () => {
  const walls = outerWalls(box(0, 0, 10, 6, 6));
  const r = buildFacade(walls, { style: 'battens', floors: 1, size: [1, 1, 1], walls: { s: { bay: 3 } } }, [1, 1, 1], () => 0);
  const zs = r.bufs.clad.pos.filter((_, i) => i % 3 === 2);
  assert.ok(zs.every(z => z >= -0.05 && z <= 6.05));   // no quad inside the box; the south cladding is 3 cm out
  assert.ok(Math.max(...zs) > 6.02 && Math.max(...zs) < 6.05);
});

// #2570: a glass band under the roof edge and a round relief
const BAND = { drop: 0.5, h: 2, pitch: 1, frame: '#3c4044', spans: { s0: [0, 4] } };
const PLAIN = { floors: 2, floorH: 3, size: [1, 1, 1], walls: { s: { bay: 3 } } };   // rows at 1-2 m and 4-5 m, columns at u 2.95 and 7.05

test('glassBands_span_hangsFromTheRoofEdge', () => {
  const [band] = glassBands(outerWalls(box(0, 0, 10, 6, 6)), BAND);
  assert.deepEqual([band.u0, band.u1, band.y0, band.y1], [0, 4, 3.5, 5.5]);
  assert.equal(paneCount(band, 1), 4);
  assert.equal(paneCount(band, 9), 1);
});

test('glassBands_noConfig_givesNothing', () => {
  assert.deepEqual(glassBands(outerWalls(box(0, 0, 10, 6, 6)), undefined), []);
});

test('glassBands_unknownWall_throwsItsName', () => {
  assert.throws(() => glassBands(outerWalls(box(0, 0, 10, 6, 6)), { ...BAND, spans: { s7: [0, 4] } }), /s7/);
});

test('glassBands_back_facesAwayFromTheSpanBetweenTheTwoCorners', () => {
  const walls = outerWalls(box(0, 0, 10, 6, 6));
  const back = glassBands(walls, { ...BAND, back: { from: ['s0', 4], to: ['n0', 6], h: 1 } })[1];
  assert.ok(Math.abs(back.wall.len - 6) < 0.01);
  assert.ok(back.wall.n[0] > 0.99, 'faces east');
  assert.ok(Math.abs(back.wall.a[0] - 4) < 0.01 && Math.abs(back.wall.a[1] - 6) < 0.01, 'starts at the south corner');
  assert.ok(Math.abs(back.y1 - 5.5) < 1e-9 && Math.abs(back.y0 - 4.5) < 1e-9);
});

test('buildFacade_glassBand_replacesOnlyTheWindowsItCovers', () => {
  const walls = outerWalls(box(0, 0, 10, 6, 6)), ground = () => 0;
  const before = buildFacade(walls, PLAIN, [1, 1, 1], ground), after = buildFacade(walls, { ...PLAIN, glassBand: BAND }, [1, 1, 1], ground);
  assert.equal(before.windows.length, 4); assert.equal(before.glassPanes, 0);
  assert.equal(after.windows.length, 3); assert.equal(after.glassPanes, 4);
  assert.ok(!after.windows.some(w => w.row === 1 && w.u0 < 4));
  assert.equal(after.bufs.glass.idx.length / 6, 3 + 4);
});

test('buildFacade_relief_oneQuadInFrontOfTheWallAndNoWindowBehindIt', () => {
  const walls = outerWalls(box(0, 0, 10, 6, 6));
  const r = buildFacade(walls, { ...PLAIN, relief: { wall: 's0', u: 2.95, y: 4.5, d: 1.2 } }, [1, 1, 1], () => 0);
  assert.equal(r.bufs.relief.idx.length / 6, 1);
  assert.equal(r.windows.length, 3);
  const zs = r.bufs.relief.pos.filter((_, i) => i % 3 === 2), ys = r.bufs.relief.pos.filter((_, i) => i % 3 === 1);
  assert.ok(zs.every(z => z > 6.05 && z < 6.15));
  assert.ok(Math.abs(Math.min(...ys) - 3.9) < 1e-6 && Math.abs(Math.max(...ys) - 5.1) < 1e-6);
});

test('buildFacade_reliefOnUnknownWall_throwsItsName', () => {
  assert.throws(() => buildFacade(outerWalls(box(0, 0, 10, 6, 6)), { ...PLAIN, relief: { wall: 'e9', u: 1, y: 1, d: 1 } }, [1, 1, 1], () => 0), /e9/);
});

test('drawRelief_stoneDiscThenTheArmsWithTheColourTakenOut', () => {
  const fills = [], modes = [], g = new Proxy({}, { get: (o, k) => k in o ? o[k] : k === 'fill' ? () => fills.push(o.fillStyle) : () => {}, set: (o, k, v) => { if (k === 'globalCompositeOperation') modes.push(v); o[k] = v; return true; } });
  drawRelief(g, ...RELIEF_SIZE);
  assert.equal(fills[0], '#cbc7bf', 'the stone disc first');
  assert.ok(modes.includes('saturation'), 'colour taken out');
  assert.equal(modes[modes.length - 1], 'source-over');
});

test('buildFacade_standoff_movesTheOpeningsOutOfTheFittedLine', () => {
  const walls = outerWalls(box(0, 0, 10, 6, 6)), ground = () => 0;
  const z = (r) => Math.max(...r.bufs.glass.pos.filter((_, i) => i % 3 === 2));
  const flat = buildFacade(walls, PLAIN, [1, 1, 1], ground);
  const out = buildFacade(walls, { ...PLAIN, walls: { s: { bay: 3, standoff: 0.25 } } }, [1, 1, 1], ground);
  assert.ok(Math.abs(z(out) - z(flat) - 0.25) < 1e-6);
});

test('layoutWall_doorWithCanopy_hangsAFlatSlabOverTheDoorAndPastItsSides', () => {
  const spec = resolveSpec({ walls: { s: { bay: 3, door: { u: 0.5, w: 2, h: 2.4, canopy: { d: 1.2 } } } } }, 's');
  const { doors } = layoutWall(SOUTH, spec, 0), c = doors[0].canopy;
  assert.equal(c.depth, 1.2);
  assert.ok(c.u0 < doors[0].u0 && c.u1 > doors[0].u1, 'slightly wider than the door');
  assert.ok(c.y0 > doors[0].y1 && Math.abs(c.y1 - c.y0 - LAYOUT.canopy.thick) < 1e-9 && c.y1 <= 9, 'above the door, under the eave');
});

test('layoutWall_doorWithoutCanopy_hasNone', () => {
  const { doors } = layoutWall(SOUTH, resolveSpec({ walls: { s: { door: { u: 0.5 } } } }, 's'), 0);
  assert.equal(doors[0].canopy, undefined);
});

test('buildFacade_canopy_addsFiveClosedFacesStandingOutOfTheWall', () => {
  const walls = outerWalls(box(0, 0, 10, 6, 6)), facade = { floors: 1, floorH: 3, size: [1, 1, 1], walls: { s: { bay: 0, door: { u: 0.5, w: 1.6, h: 2.2 } } } };
  const plain = buildFacade(walls, facade, hexToRgb('#aaa392'), () => 0);
  facade.walls.s.door.canopy = { d: 1.5 };
  const withCanopy = buildFacade(walls, facade, hexToRgb('#aaa392'), () => 0);
  assert.equal(withCanopy.bufs.frame.idx.length - plain.bufs.frame.idx.length, 5 * 6);
  const outZ = withCanopy.bufs.frame.pos.filter((_, i) => i % 3 === 2);   // the south wall is z = 6, out = +z
  assert.ok(Math.max(...outZ) > 6 + 1.4 && Math.max(...outZ) < 6 + 1.6);
});
