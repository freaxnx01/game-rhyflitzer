import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ATLAS, BATTEN_TILE, PANEL_OFF, PLAIN_UV, battenUv, facadePanels, onWall, panelGeometry, wallPlanes } from '../landmarkfacade.js';

// a wall from a to b ([x, z]), seen from outside from left to right, from the ground up to h
const wall = ([ax, az], [bx, bz], h) => [ax, 0, az, bx, 0, bz, bx, h, bz, ax, 0, az, bx, h, bz, ax, h, az];
// the four walls of a house over x0..x1 / z0..z1
const house = (x0, x1, z0, z1, h) => [
  ...wall([x0, z1], [x1, z1], h), ...wall([x1, z1], [x1, z0], h), ...wall([x1, z0], [x0, z0], h), ...wall([x0, z0], [x0, z1], h)];
const HOUSE = house(0, 12, 0, 8, 6);
const STYLE = { storey: 3, windows: [{ kind: 'sash', w: 1.2, h: 1.5, sill: 0.9, every: 2.4, rows: 2 }], door: { kind: 'glassdoor', w: 1.8, h: 2.4, at: [6, 8] } };
const flat = () => 0;
const facing = (panels, nx, nz) => panels.filter((p) => p.wall.n[0] * nx + p.wall.n[1] * nz > 0.9);

test('wallPlanes_boxHouse_findsFourWallsFacingOut', () => {
  const walls = wallPlanes(HOUSE);
  assert.equal(walls.length, 4);
  assert.deepEqual(walls.map((w) => w.n.map(Math.round).map((v) => v + 0).join()).sort(), ['-1,0', '0,-1', '0,1', '1,0']);
});

test('wallPlanes_sliverJustOffAWall_joinsIt', () => {
  const sliver = [3, 0, 8.05, 9, 0, 8.05, 9, 0.02, 8.05];
  assert.equal(wallPlanes([...HOUSE, ...sliver]).length, 4);
});

test('facadePanels_boxHouse_doorFirstAndNoWindowOverIt', () => {
  const panels = facadePanels(HOUSE, STYLE, flat), door = panels[0];
  assert.equal(door.kind, 'glassdoor');
  assert.ok(door.wall.n[1] > 0.9, 'the door is on the south wall');
  assert.equal(door.y0, 0);
  assert.equal(facing(panels, 0, 1).length, 1 + 4 + 5);   // five columns, the middle one of the ground floor is the door
  assert.equal(facing(panels, 0, -1).length, 10);
  assert.equal(facing(panels, 1, 0).length, 6);
});

test('facadePanels_gable_keepsOnlyWholeWindows', () => {
  const gable = [12, 6, 8, 12, 6, 0, 12, 12, 4];
  const panels = facadePanels([...HOUSE, ...gable], { ...STYLE, windows: [{ ...STYLE.windows[0], rows: 3 }] }, flat);
  const attic = facing(panels, 1, 0).filter((p) => p.y0 > 6);
  assert.equal(attic.length, 1, 'one window fits under the ridge');
  for (const p of panels) for (const s of [p.s0, p.s1]) for (const y of [p.y0, p.y1]) assert.ok(onWall(p.wall, s, y), `${p.kind} at ${s}/${y} leaves its wall`);
});

test('facadePanels_annexInFront_hidesTheWindowsBehindIt', () => {
  const annex = house(0, 6, 8, 12, 4);
  const panels = facadePanels([...HOUSE, ...annex], { ...STYLE, door: { ...STYLE.door, at: [10.8, 8] } }, flat);
  const main = facing(panels, 0, 1).filter((p) => Math.abs(p.wall.d - 8) < 0.1);
  assert.ok(main.length > 1, 'the free part keeps its windows');
  assert.ok(main.every((p) => p.s0 >= 6), 'none behind the annex');
});

test('facadePanels_groundOverTheSill_leavesTheRowOut', () => {
  const slope = (x) => (x > 6 ? 2 : 0);
  const panels = facadePanels(HOUSE, { ...STYLE, door: { ...STYLE.door, at: [3, 8] } }, slope);
  assert.equal(panels[0].y0, 0);
  assert.equal(facing(panels, 1, 0).filter((p) => p.y0 < 3).length, 0, 'the east wall is dug in');
  assert.ok(facing(panels, 1, 0).length > 0, 'its upper row stays');
});

test('facadePanels_doorFarFromEveryWall_givesNothing', () => {
  assert.deepEqual(facadePanels(HOUSE, { ...STYLE, door: { ...STYLE.door, at: [50, 50] } }, flat), []);
});

test('panelGeometry_onePanel_hangsInFrontOfTheWallAndFacesOut', () => {
  const [door] = facadePanels(HOUSE, STYLE, flat), g = panelGeometry([door]);
  assert.equal(g.position.length, 18); assert.equal(g.normal.length, 18); assert.equal(g.uv.length, 12);
  for (let i = 2; i < 18; i += 3) assert.ok(Math.abs(g.position[i] - (8 + PANEL_OFF)) < 1e-6);
  const [a, b, c] = [0, 3, 6].map((k) => g.position.slice(k, k + 3));
  assert.ok((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0, 'counter-clockwise seen from the south');
  assert.ok(g.uv.every((v) => v >= 0 && v <= 1));
});

test('atlas_cells_stayInsideAndApart', () => {
  const cells = Object.values(ATLAS.cells);
  for (const [x, y, w, h] of cells) assert.ok(x >= 0 && y >= 0 && x + w <= ATLAS.w && y + h <= ATLAS.h);
  cells.forEach((a, i) => cells.slice(i + 1).forEach((b) => assert.ok(a[0] + a[2] <= b[0] || b[0] + b[2] <= a[0] || a[1] + a[3] <= b[1] || b[1] + b[3] <= a[1])));
});

test('battenUv_wallsRunOn_roofStaysPlain', () => {
  const roof = [0, 6, 0, 12, 6, 8, 12, 6, 0], uv = battenUv([...HOUSE, ...roof]);
  assert.equal(uv.length, (HOUSE.length + roof.length) / 3 * 2);
  const south = [0, 1, 2, 3, 4, 5].map((v) => [HOUSE[v * 3], uv[v * 2]]);   // the first wall: x and u of its six corners
  for (const [x, u] of south) assert.ok(Math.abs(u - x / BATTEN_TILE) < 1e-4, `${x} -> ${u}`);
  for (let v = HOUSE.length / 3; v < uv.length / 2; v++) assert.deepEqual([uv[v * 2], uv[v * 2 + 1]], PLAIN_UV);
});
