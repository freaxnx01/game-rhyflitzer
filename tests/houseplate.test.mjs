// #2349: the house number keeps off windows and doors
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { drawnWall, freeAt, freeSpot, plateSpot, plateWidth, PLATE_H, wallOpenings } from '../houseplate.js';
import { FACADE_TILES, WALL_WINDOWS, tileWindows } from '../facadetiles.js';
import { plateEdge } from '../world.js';

const near = (a, b) => Math.abs(a - b) < 1e-6;
const flat = { groundAt: () => 100, nearestRoad: () => [0, 50] };   // the road lies on +z
const rect = (w, d) => [[-w / 2, d / 2], [w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2]];
const house = (over = {}) => ({ id: 1, addr: '7', h: 6, rh: 3, hsrc: 'dsm', roof: 'gable', modern: true, rect: [0, 0, 10, 8, 0], ring: rect(10, 8), ...over });
// what plate p (scale p.k) of building b overlaps on the drawn wall
function covered(b, p, target, deps) {
  const { face, len, openings } = drawnWall(b, plateEdge(b.ring, b.rect[0], b.rect[1], target), deps);
  const u = ((p.x - face.a[0]) * (face.b[0] - face.a[0]) + (p.z - face.a[1]) * (face.b[1] - face.a[1])) / len;
  const w = plateWidth(b.addr) * p.k / 2, h = PLATE_H * p.k / 2;
  return openings.filter((o) => o.u0 < u + w && o.u1 > u - w && o.y0 < p.y + h && o.y1 > p.y - h);
}

test('freeAt_oneWindow_takesTheNearestGap', () => {
  const o = [{ u0: 4, u1: 6, y0: 0, y1: 3 }];
  assert.ok(near(freeAt(o, 0, 10, 1.5, 1, 0.5, 5), 6.53), 'a tie goes to the right');
  assert.ok(near(freeAt(o, 0, 10, 1.5, 1, 0.5, 4), 3.47));
  assert.equal(freeAt(o, 0, 10, 3.5, 1, 0.5, 5), 5, 'above the window the wall is free');
  assert.equal(freeAt(o, 3.5, 6.5, 1.5, 1, 0.5, 5), null);
});

test('freeSpot_noGapAtEyeLevel_goesAboveTheWindow', () => {
  const wall = { from: 0, to: 6, top: 5, openings: [{ u0: 0, u1: 6, y0: 0.6, y1: 2.3 }] };
  const s = freeSpot(wall, 1, 1.8, 3);
  assert.ok(s.u === 3 && s.k === 1 && s.y - PLATE_H / 2 > 2.3 && s.y < 2.6, JSON.stringify(s));
  assert.equal(freeSpot({ ...wall, top: 2.4 }, 1, 1.8, 3), null, 'no wall left above it');
});

test('wallOpenings_doorColumn_hasTheDoorInsteadOfAWindow', () => {
  const o = wallOpenings({ len: 6, tw: 4, sh: 3, floor0: 0, k0: 0, floors: 2, windows: WALL_WINDOWS.wall, door: { u: 3, c0: 2, c1: 4 }, garage: null });
  assert.equal(o.filter((r) => near(r.y0, 3 * 38 / 192)).length, 2, 'ground floor: three columns, one is the door');
  assert.equal(o.filter((r) => r.y0 > 3).length, 3, 'the upper floor keeps all three');
  assert.ok(o.some((r) => near(r.u0, 2.5) && near(r.u1, 3.5) && r.y0 === 0 && near(r.y1, 2.1)));
});

test('plateSpot_gableHouse_hangsBesideTheDoorAtEyeLevel', () => {
  const b = house(), p = plateSpot(b, [0, 50], flat);
  assert.ok(near(p.z, 4.06) && near(p.rotY, 0), 'on the street wall');
  assert.ok(near(p.y, 101.8), `eye level, not ${p.y}`);
  assert.ok(Math.abs(p.x) < 1.5, 'the door is in the middle column (x = 0)');
  assert.deepEqual(covered(b, p, [0, 50], flat), []);
});

test('plateSpot_farmTile_hangsAboveTheDoor', () => {   // the photo tile's shutters leave no pier (the reported Hauptstrasse 11)
  const b = house({ modern: false, addr: '11' }), p = plateSpot(b, [0, 50], flat);
  assert.ok(Math.abs(p.x) < 0.6 && p.y > 102.1 + PLATE_H / 2 && p.y < 103, JSON.stringify(p));
  assert.deepEqual(covered(b, p, [0, 50], flat), []);
});

test('plateSpot_flatHouse_keepsToTheRightCornerPier', () => {
  const b = house({ roof: 'flat', rh: 0 }), p = plateSpot(b, [0, 50], flat);
  assert.ok(p.x > 1 && p.x < 5 && near(p.y, 101.8), JSON.stringify(p));
  assert.deepEqual(covered(b, p, [0, 50], flat), []);
});

test('plateSpot_modernBlock_coversNoWindow (#2563)', () => {
  const b = house({ roof: 'flat', rh: 2.1, h: 23, flats: true, gy: 2007, rect: [0, 0, 27, 12, 0], ring: rect(27, 12) });
  const p = plateSpot(b, [0, 50], flat), wall = drawnWall(b, plateEdge(b.ring, 0, 0, [0, 50]), flat);
  assert.equal(wall.windows, WALL_WINDOWS.modernWall);
  assert.ok(wall.floors >= 7 && wall.sh < 3.5, JSON.stringify([wall.floors, wall.sh]));
  assert.deepEqual(covered(b, p, [0, 50], flat), []);
});

test('drawnWall_ownFlatInAModernBlock_keepsTheOwnWall (#2563)', () => {
  const b = house({ roof: 'flat', rh: 0, h: 23, flats: true, gy: 2007, own: { garage: null }, rect: [0, 0, 27, 12, 0], ring: rect(27, 12) });
  assert.equal(drawnWall(b, plateEdge(b.ring, 0, 0, [0, 50]), flat).windows, WALL_WINDOWS.ownWall);
});

test('plateSpot_garageOfTheOwnHouse_staysFree', () => {
  const b = house({ own: { garage: '#888888' }, rect: [0, 0, 14, 8, 0], ring: rect(14, 8) }), p = plateSpot(b, [0, 50], flat);
  assert.deepEqual(covered(b, p, [0, 50], flat), []);
});

test('plateSpot_longNumber_coversNothing', () => {
  const b = house({ addr: '12a–12f' }), p = plateSpot(b, [0, 50], flat);
  assert.ok(p, 'a 2.25 m plate still finds a place');
  assert.deepEqual(covered(b, p, [0, 50], flat), []);
});

test('plateSpot_wallNarrowerThanThePlate_hangsInItsMiddle', () => {
  const b = house({ roof: 'flat', rh: 0, addr: '12a–12f', rect: [0, 0, 1.5, 8, 0], ring: rect(1.5, 8) }), p = plateSpot(b, [0, 50], flat);
  assert.ok(near(p.x, 0), JSON.stringify(p));   // under 1.6 m a wall is plain plaster
});

test('plateSpot_steepGround_neverSinksIntoTheHill', () => {
  for (const slope of [0.1, 0.3, 0.6]) {
    const deps = { ...flat, groundAt: (x, z) => 100 + slope * z }, b = house({ h: 2.6 }), p = plateSpot(b, [0, 50], deps);
    if (p) assert.ok(p.y - deps.groundAt(p.x, p.z) > 0.5, `slope ${slope}: ${JSON.stringify(p)}`);
  }
});

test('plateSpot_noWallGrid_isNull', () => {
  assert.equal(plateSpot(house({ id: 171822634 }), [0, 50], flat), null, 'Bodenackerstrasse 6 has its own model');
  assert.equal(plateSpot(house({ ring: [[0, 0]] }), [0, 50], flat), null, 'a degenerate ring');
});

test('tileWindows_everyShippedPhotoTile_hasItsOwnRow', () => {
  for (const type of Object.keys(FACADE_TILES)) assert.ok(WALL_WINDOWS[`fac_${type}`], `${type}: add its windows to WALL_WINDOWS`);
  assert.deepEqual(tileWindows({ type: 'unknown' }), [[0, 1, 0.1, 0.9]]);
});

test('plateSpot_everyNumberedBuilding_coversNoOpening', () => {
  for (const [file, min] of [['world_hochrhein.json', 2000], ['world_ehrendingen.json', 200]]) {
    const url = new URL(`../data/${file}`, import.meta.url);
    if (!existsSync(url)) continue;
    let placed = 0, none = 0;
    for (const b of JSON.parse(readFileSync(url, 'utf8')).buildings.filter((o) => o.addr)) {
      const road = [b.rect[0] + 30, b.rect[1]], deps = { groundAt: () => 100, nearestRoad: () => road }, p = plateSpot(b, road, deps);
      if (!p) { none++; continue; }
      placed++;
      assert.deepEqual(covered(b, p, road, deps), [], `${file} building ${b.id} (${b.addr})`);
    }
    assert.ok(placed > min, `${file}: ${placed} plates, cannot pass vacuously`);
    assert.ok(none <= 0.01 * placed, `${file}: ${none} plates found no free spot`);
  }
});
