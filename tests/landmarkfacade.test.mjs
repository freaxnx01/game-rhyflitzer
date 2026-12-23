import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { outerWalls, topAt, compassOf } from '../landmarkwalls.js';
import { windowCentres, layoutWall, resolveSpec, peaksOf, buildFacade, hexToRgb } from '../landmarkfacade.js';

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
