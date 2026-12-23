# House Numbers Off Windows Implementation Plan (#2349)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every house-number plate with a computed spot covers no window, shutter, door or garage door; a building with no known wall grid or no free spot keeps today's place.

**Architecture:** A new pure module `houseplate.js` rebuilds the drawn wall's window grid from the helpers `game.js` draws with, and searches a free spot. `addrLabels` (`world.js`) takes it as an optional `place` callback; without a result the old spot stays. `game.js` passes the callback and uses the returned height and scale.

**Tech Stack:** Vanilla ES modules, three.js (CDN), `node --test`, pytest + Playwright on the GPU runners.

**Spec:** `docs/superpowers/specs/2026-12-23-house-plate-off-windows-design.md`

## Global Constraints

- No `rr()` / `rnd()` call anywhere in the change: the seeded world colours must not shift.
- The wall that carries the plate stays the one from #557, 0.06 m off the footprint edge. Do not change any existing assertion in `tests/world.test.mjs`, `tests/facadetiles.test.mjs` or `tests/test_street_labels.py`. In particular `FACADE_TILES` stays exactly `{ farm: { variants: 1, door: false } }`.
- No new package, no change to world data or textures.
- Never re-record `tests/world_fingerprint/`. The digest reads geometry attributes, not positions of meshes, so moved plates do not change it. A red fingerprint is a bug in the change.
- Pipeline agents do not run Playwright (AGENT-NOTES.md, "No SwiftShader"). The PR's `Tests` run is the evidence for the browser test.
- The code below ran against main `547cc90d`: its 13 node tests passed, as did the full node suite. Take it over as it is.

## Review Focus

- Long numbers (`12a–12f`, 2.25 m wide) must still find a place: pinned in Task 1.
- A wall narrower than its plate keeps the plate in the middle: pinned in Task 1.
- Steep ground must not swallow the plate: pinned in Task 1.
- A future photo tile without its row in `WALL_WINDOWS`: pinned in Task 1.
- A change to the wall drawing that `houseplate.js` does not follow: pinned by the browser test in Task 2.

---

### Task 1: Find the free spot

**Files:** `houseplate.js`, `tests/houseplate.test.mjs`, `world.js`, `facadetiles.js`, `myhouse.js`
- Create: `houseplate.js`
- Modify: `world.js`, `facadetiles.js`, `myhouse.js`
- Test: `tests/houseplate.test.mjs`

**Interfaces:**
- Produces, in `houseplate.js`: `PLATE_H = 0.5`; `plateWidth(text): number`; `drawnWall(b, edge, deps)` returning `{ len, tw, sh, floor0, k0, floors, top, windows, door, garage, face: { a, b }, openings }` or `null`; `plateSpot(b, target, deps)` returning `{ x, z, y, rotY, k }` or `null`; `deps = { groundAt(x, z), nearestRoad(x, z, street, reach) }`.
- Produces, in `world.js`: `plateEdge(ring, cx, cz, target)`, exported `PLATE_OFF` and `PLATE_IN`, `addrLabels(buildings, landmarks, roadAt, place = () => null)` with `place(b, road)`.
- Produces, in `facadetiles.js`: `WALL_WINDOWS`, `tileWindows(tile)`. In `myhouse.js`: `GARAGE`.

- [ ] **Step 1: Write the failing test** `tests/houseplate.test.mjs`

```js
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
```

- [ ] **Step 2: Run it**

Run: `node --test tests/houseplate.test.mjs`
Expected: FAIL, `Cannot find module '.../houseplate.js'`.

- [ ] **Step 3: Extend the three existing modules** (apply this diff)

```diff
diff --git a/facadetiles.js b/facadetiles.js
index 24047c2f..7cf82465 100644
--- a/facadetiles.js
+++ b/facadetiles.js
@@ -10,6 +10,23 @@ export const FACADE_TILES = {
   farm: { variants: 1, door: false },
 };
 
+// #2349: the openings painted in one tile of each wall role (TEX.* in game.js; fac_<type> = the photo tile), frame, sill and
+// shutters included, as [x0, x1, y0, y1] shares of the tile, y from its bottom. houseplate.js keeps the house number off
+// them: whoever changes the windows of a texture, or adds a photo tile, changes its row here too.
+export const WALL_WINDOWS = {
+  wall: [[32 / 256, 112 / 256, 38 / 192, 148 / 192], [142 / 256, 222 / 256, 38 / 192, 148 / 192]],
+  ownWall: [[20 / 256, 124 / 256, 38 / 192, 148 / 192], [130 / 256, 234 / 256, 38 / 192, 148 / 192]],
+  rowHouse: [[96 / 256, 214 / 256, 12 / 128, 106 / 128]],
+  hall: [[20 / 256, 236 / 256, 190 / 256, 216 / 256]],
+  hallBand: [12, 54, 96, 138, 180, 222].map((x) => [x / 256, (x + 26) / 256, 126 / 256, 196 / 256]),
+  fac_farm: [[0.01, 0.495, 0.17, 0.86], [0.51, 0.995, 0.17, 0.86]],
+};
+
+// a photo tile without a row counts as window from side to side
+export function tileWindows(tile) {
+  return WALL_WINDOWS[`fac_${tile.type}`] || [[0, 1, 0.1, 0.9]];
+}
+
 // the types, in classifier order (first match wins)
 export const FACADE_TYPES = ['public', 'industrial', 'farm', 'house', 'block', 'low'];
 
diff --git a/myhouse.js b/myhouse.js
index 810c7331..123a4f91 100644
--- a/myhouse.js
+++ b/myhouse.js
@@ -63,6 +63,7 @@ export function applyMyHouse(buildings, house) {
   return b;
 }
 
+export const GARAGE = { w: 2.4, h: 2.1 };   // m, the garage door game.js draws; #2349: houseplate.js keeps the number off it
 // the window column the garage door goes in: right of the front door, else left of it, else none (a face with one column)
 export function garageColumn(columns, doorColumn) {
   if (doorColumn + 1 < columns) return doorColumn + 1;
diff --git a/world.js b/world.js
index 0820803e..6664954c 100644
--- a/world.js
+++ b/world.js
@@ -1159,15 +1159,16 @@ export function rowHouseTile(b) { const w = Math.max(b.rect[2], b.rect[3]), h =
 // (wallPlate), a box (landmark, degenerate ring) the façade of the drawn box that faces it. roadAt(x, z, st) gives the nearest
 // point of the street named st -- the address's own street, when the data has it -- or of any road, as [x, z] or null (then the
 // +z side). foot = the ring the base height comes from (null for a landmark, which stands on the terrain at its centre).
-export function addrLabels(buildings, landmarks = {}, roadAt = () => null) {
-  const plate = (t, x, z, w, d, rot, foot, st, ring, modern) => {
+// #2349: place(b, road) puts a building's plate clear of its windows as { x, z, y, rotY, k } (houseplate.js), or null for the spot above.
+export function addrLabels(buildings, landmarks = {}, roadAt = () => null, place = () => null) {
+  const plate = (t, x, z, w, d, rot, foot, st, ring, modern, b = null) => {
     const road = roadAt(x, z, st);
-    return { t, ...(wallPlate(ring, x, z, road) || facingFacade(x, z, rot, w, d, road)), foot, ...(modern ? { modern: true } : {}) };   // #530: modern = newer than 1952
+    return { t, ...((b && place(b, road)) || wallPlate(ring, x, z, road) || facingFacade(x, z, rot, w, d, road)), foot, ...(modern ? { modern: true } : {}) };   // #530: modern = newer than 1952
   };
-  return [...buildings.filter(b => b.addr).map(b => plate(b.addr, ...b.rect, b.ring, b.st, b.ring, b.modern)),
+  return [...buildings.filter(b => b.addr).map(b => plate(b.addr, ...b.rect, b.ring, b.st, b.ring, b.modern, b)),
           ...Object.values(landmarks).filter(l => l.addr).map(l => plate(l.addr, l.x, l.z, ...l.size, l.rot || 0, null, undefined, null))];
 }
-const PLATE_OFF = 0.06, PLATE_IN = 1;   // m off the wall (clear of z-fighting); m in from the façade's right corner
+export const PLATE_OFF = 0.06, PLATE_IN = 1;   // m off the wall (clear of z-fighting); m in from the façade's right corner
 // as in Switzerland: near the right edge of the façade as seen from outside, not in its middle; the face itself is #901's facingFace
 function facingFacade(x, z, rot, w, d, road) {
   const faces = facadeLabels(x, z, rot, w, d, PLATE_OFF), lengths = [w, d, w, d];
@@ -1176,9 +1177,9 @@ function facingFacade(x, z, rot, w, d, road) {
   return { x: f.x + nz * shift, z: f.z - nx * shift, rotY: f.rotY };
 }
 const MIN_WALL = 3;   // m: shorter ring edges (stair notches, porch sides) are not walls for a plate unless nothing else faces the street
-// #557: a plate on the real footprint: the ring edge facing `target` (nearest, outward normal towards it, >= MIN_WALL), PLATE_OFF off
-// the wall, PLATE_IN in from the edge's right end as seen from outside (middle on a short edge). null target = the +z side.
-export function wallPlate(ring, cx, cz, target) {
+// #557: the wall a plate goes on: the ring edge facing `target` (nearest, outward normal towards it, >= MIN_WALL) as { ax, az, dx, dz,
+// len, ox, oz }, (ox, oz) the outward normal. null target = the +z side; null on a degenerate ring.
+export function plateEdge(ring, cx, cz, target) {
   if (!ring || ring.length < 3) return null;
   const n = ring.length; let area = 0;
   for (let i = 0; i < n; i++) { const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % n]; area += ax * bz - bx * az; }
@@ -1194,7 +1195,13 @@ export function wallPlate(ring, cx, cz, target) {
   if (!pool.length) pool = edges.filter(e => facing(e) > 0);
   if (!pool.length) pool = edges;
   if (!pool.length) return null;
-  const e = pool.reduce((a, b) => (dist(b) < dist(a) - 1e-9 ? b : a));
+  return pool.reduce((a, b) => (dist(b) < dist(a) - 1e-9 ? b : a));
+}
+// #557: a plate on the real footprint: PLATE_OFF off plateEdge's wall, PLATE_IN in from its right end as seen from outside (middle on
+// a short edge). #2349: only where houseplate.js knows no window grid or finds no free spot.
+export function wallPlate(ring, cx, cz, target) {
+  const e = plateEdge(ring, cx, cz, target);
+  if (!e) return null;
   const rightIsB = e.dx * e.oz - e.dz * e.ox >= 0, inset = Math.min(PLATE_IN, e.len / 2), s = rightIsB ? e.len - inset : inset;
   return { x: e.ax + e.dx / e.len * s + e.ox * PLATE_OFF, z: e.az + e.dz / e.len * s + e.oz * PLATE_OFF, rotY: Math.atan2(e.ox, e.oz) };
 }
```

- [ ] **Step 4: Create `houseplate.js`**

```js
// #2349: where a house-number plate hangs on a drawn facade, so that it never covers a window or a door. Pure (no
// three.js, no DOM). plateSpot() rebuilds the wall grid osmBuildingDraw (game.js) draws from the same helpers it uses,
// lists the openings of that wall and takes the free spot at eye level nearest the front door (or, on a wall without one,
// nearest the right corner). Where nothing is free down there it goes up to the plaster above the ground-floor windows.
import { FACADE, PITCHED, edgeHigh, facadeColumns, facadeLabels, facadeRows, facingFace, fitTiles, flatRoofLevels, isRowHouse, plateEdge, PLATE_IN, PLATE_OFF, rowHouseTile, wallRowStart } from './world.js';
import { flatWallRole, flatWallTile, tileFor, tileWindows, WALL_WINDOWS } from './facadetiles.js';
import { GARAGE, garageColumn } from './myhouse.js';
import { isBodenacker6 } from './bodenacker6.js';
import { isWinkelacker10 } from './winkelacker10.js';

export const PLATE_H = 0.5;                                              // m, the plate's height at scale 1
export const plateWidth = (text) => PLATE_H * (2 + [...text].length) / 2;   // m: game.js draws 96 px of edge + 48 px per character on 96 px
const EYE = 1.8, GAP = 0.03, PARALLEL = 0.9;   // m over the ground (plate centre); m kept free around the plate; cos of ring edge vs drawn wall
const LOWEST = 0.6;   // m over the ground: how far the plate centre may drop under the eave of a wall the ground covers
const EYE_SCALES = [1, 0.8], RAISED_SCALES = [1, 0.8, 0.6];

// the openings of one wall as { u0, u1, y0, y1 }: u in m from the wall's left end seen from outside, y a world height
export function wallOpenings({ len, tw, sh, floor0, k0, floors, windows, door, garage }) {
  const out = [];
  for (let k = k0; k < floors; k++) for (let i = 0; i * tw < len - 1e-6; i++) for (const [x0, x1, y0, y1] of windows) {
    const u0 = (i + x0) * tw, u1 = Math.min(len, (i + x1) * tw);
    if (u0 >= len || (door && k === 0 && u0 >= door.c0 - 1e-6 && u1 <= door.c1 + 1e-6)) continue;   // the door's column draws no ground-floor window
    out.push({ u0, u1, y0: floor0 + (k + y0) * sh, y1: floor0 + (k + y1) * sh });
  }
  if (door) out.push({ u0: door.u - FACADE.door.w / 2, u1: door.u + FACADE.door.w / 2, y0: floor0, y1: floor0 + FACADE.door.h });
  if (garage) out.push({ u0: garage.u - GARAGE.w / 2, u1: garage.u + GARAGE.w / 2, y0: floor0, y1: floor0 + GARAGE.h });
  return out;
}

// the centre u nearest `want` for a w x h plate at height y inside [from, to], clear of every opening; null = no room
export function freeAt(openings, from, to, y, w, h, want) {
  const blocked = openings.filter((o) => o.y0 < y + h / 2 + GAP && o.y1 > y - h / 2 - GAP).sort((a, b) => a.u0 - b.u0);
  let best = null, left = from;
  const offer = (a, b) => {
    const lo = a + w / 2, hi = b - w / 2;
    if (lo > hi + 1e-9) return;
    const u = Math.min(Math.max(want, lo), hi);
    if (best === null || Math.abs(u - want) <= Math.abs(best - want) + 1e-9) best = u;   // a tie goes to the right
  };
  for (const o of blocked) { offer(left, Math.min(to, o.u0 - GAP)); left = Math.max(left, o.u1 + GAP); }
  offer(left, to);
  return best;
}

// { u, y, k } for a w x PLATE_H plate: eye level first (under the eave on a low wall), then just above each opening from the bottom up; k = the scale
export function freeSpot(wall, w, eye, want) {
  const { from, to, top, openings } = wall;
  const at = (y, k) => { const u = y + PLATE_H * k / 2 > top + 1e-9 ? null : freeAt(openings, from, to, y, w * k, PLATE_H * k, want); return u === null ? null : { u, y, k }; };
  for (const k of EYE_SCALES) { const y = Math.min(eye, top - PLATE_H * k / 2), spot = y < eye - EYE + LOWEST ? null : at(y, k); if (spot) return spot; }
  for (const k of RAISED_SCALES) {
    const ys = [...new Set(openings.map((o) => o.y1 + GAP + 1e-6 + PLATE_H * k / 2))].filter((y) => y > eye).sort((a, b) => a - b);
    for (const y of ys) { const spot = at(y, k); if (spot) return spot; }
  }
  return null;
}

const ringBase = (b, groundAt) => Math.min(...b.ring.map(([x, z]) => groundAt(x, z)));

// the four walls of the drawn box in facadeLabels order (+z, +x, -z, -x), corners left to right seen from outside
function boxFaces([cx, cz, w, d, rot]) {
  const c = Math.cos(rot), s = Math.sin(rot), world = (x, z) => [cx + x * c - z * s, cz + x * s + z * c];
  return [[-w / 2, d / 2, w / 2, d / 2], [w / 2, d / 2, w / 2, -d / 2], [w / 2, -d / 2, -w / 2, -d / 2], [-w / 2, -d / 2, -w / 2, d / 2]]
    .map(([ax, az, bx, bz]) => ({ a: world(ax, az), b: world(bx, bz) }));
}

// gableHouseWalls: the storeys stand on the door's ground, the door in the middle column of the face towards the road
function gableWall(b, k, face, len, base, deps) {
  const [cx, cz, w, d, rot] = b.rect, h = b.hsrc === 'dsm' ? b.h : Math.max(1, Math.round(b.h / 3)) * 3 + 0.4;
  const doorFace = facingFace(cx, cz, rot, w, d, deps.nearestRoad(cx, cz, b.st, FACADE.reach));
  const df = boxFaces(b.rect)[doorFace], dl = Math.hypot(df.b[0] - df.a[0], df.b[1] - df.a[1]), { n: dn, cw: dw } = facadeColumns(dl);
  const j = Math.floor((dn - 1) / 2), t = dn ? (j + 0.5) * dw : dl / 2;
  const rows = facadeRows(base, h, deps.groundAt(df.a[0] + (df.b[0] - df.a[0]) * t / dl, df.a[1] + (df.b[1] - df.a[1]) * t / dl));
  const { n, cw } = facadeColumns(len), tile = tileFor(b, { pitched: PITCHED, isRowHouse, isBodenacker6 });
  const column = b.own && b.own.garage && dn ? garageColumn(dn, j) : null;
  return {
    len, tw: 2 * cw, sh: rows.sh, floor0: rows.floor0, floors: n ? rows.floors : 0, top: base + h,
    k0: wallRowStart(rows, edgeHigh(face.a, face.b, deps.groundAt)),
    windows: tile ? tileWindows(tile) : WALL_WINDOWS[b.own ? 'ownWall' : 'wall'],
    door: k === doorFace ? { u: t, c0: dn ? j * dw : 0, c1: dn ? (j + 1) * dw : dl } : null,
    garage: k === doorFace && column !== null ? { u: (column + 0.5) * dw } : null,
  };
}

// flatFacadeWalls / fittedHallWalls / the row houses' extrudeFootprint: one grid per ring edge, no door
function flatWall(b, face, len, base, deps) {
  if (tileFor(b, { pitched: PITCHED, isRowHouse, isBodenacker6 })) return null;   // a photo tile runs around the ring; none ships for a flat roof
  const top = flatRoofLevels(b.ring, Math.max(b.h, 3), deps.groundAt).top, wallH = top - base;
  if (isRowHouse(b)) { const [tw, sh] = rowHouseTile(b); return { len, tw, sh, floor0: base, k0: 0, floors: Math.ceil(wallH / sh), top, windows: WALL_WINDOWS.rowHouse }; }
  const role = flatWallRole(b);
  if (role === 'wall') {
    const rows = facadeRows(base, wallH, base), { n, cw } = facadeColumns(len);
    return { len, tw: 2 * cw, sh: rows.sh, floor0: rows.floor0, k0: wallRowStart(rows, edgeHigh(face.a, face.b, deps.groundAt)), floors: n ? rows.floors : 0, top, windows: WALL_WINDOWS[b.own ? 'ownWall' : 'wall'] };
  }
  const [tw, sh] = flatWallTile(role, wallH), fit = fitTiles(len, tw);
  return { len, tw: fit.n ? fit.tw : tw, sh, floor0: base, k0: 0, floors: Math.ceil(wallH / sh - 1e-9), top, windows: WALL_WINDOWS[role] };
}

function rowBoxWall(b, len, base) {   // the row houses' box starts 3 m under the ring's lowest ground, and so does its tile
  const h = b.hsrc === 'dsm' ? b.h : Math.max(1, Math.round(b.h / 3)) * 3 + 0.4, [tw, sh] = rowHouseTile(b);
  return { len, tw, sh, floor0: base - 3, k0: 0, floors: Math.ceil((h + 3) / sh), top: base + h, windows: WALL_WINDOWS.rowHouse };
}

// the wall drawn behind the ring edge e, with its openings; null for a building with its own model
export function drawnWall(b, e, deps) {
  if (isBodenacker6(b) || isWinkelacker10(b)) return null;
  const base = ringBase(b, deps.groundAt), pitched = PITCHED.has(b.roof) && !(b.hsrc === 'dsm' && b.rh < 0.6);
  let face, k = -1;
  if (pitched) {
    const normals = facadeLabels(...b.rect.slice(0, 2), b.rect[4], b.rect[2], b.rect[3]).map((f) => Math.sin(f.rotY) * e.ox + Math.cos(f.rotY) * e.oz);
    k = normals.indexOf(Math.max(...normals));
    if (normals[k] < PARALLEL) return null;
    face = boxFaces(b.rect)[k];
  } else {
    const p = [e.ax, e.az], q = [e.ax + e.dx, e.az + e.dz];
    face = e.dx * e.oz - e.dz * e.ox >= 0 ? { a: p, b: q } : { a: q, b: p };
  }
  const len = Math.hypot(face.b[0] - face.a[0], face.b[1] - face.a[1]);
  const wall = !pitched ? flatWall(b, face, len, base, deps) : isRowHouse(b) ? rowBoxWall(b, len, base) : gableWall(b, k, face, len, base, deps);
  return wall && { ...wall, face, openings: wallOpenings(wall) };
}

// the plate of building b as { x, z, y, rotY, k }, on the ring edge wallPlate picks (#557); null = no grid or no free spot,
// and the caller keeps the old spot. deps: groundAt(x, z), nearestRoad(x, z, street, reach)
export function plateSpot(b, target, deps) {
  const [cx, cz] = b.rect, e = plateEdge(b.ring, cx, cz, target), wall = e && drawnWall(b, e, deps);
  if (!wall) return null;
  const { face, len } = wall, tx = (face.b[0] - face.a[0]) / len, tz = (face.b[1] - face.a[1]) / len, w = plateWidth(b.addr);
  const uAt = (x, z) => (x - face.a[0]) * tx + (z - face.a[1]) * tz, ua = uAt(e.ax, e.az), ub = uAt(e.ax + e.dx, e.az + e.dz);
  const lo = Math.min(ua, ub), hi = Math.max(ua, ub), mid = (lo + hi) / 2, half = Math.max(hi - lo, w + 0.01) / 2;   // a wall narrower than its plate: centred, as before
  const point = (u) => { const s = (u - ua) / (ub - ua); return [e.ax + e.dx * s, e.az + e.dz * s]; };
  const want = wall.door ? Math.min(Math.max(wall.door.u, lo), hi) : Math.max(mid, hi - PLATE_IN);
  const spot = freeSpot({ ...wall, from: mid - half, to: mid + half }, w, deps.groundAt(...point(want)) + EYE, want);
  if (!spot) return null;
  const [x, z] = point(spot.u);
  return { x: x + e.ox * PLATE_OFF, z: z + e.oz * PLATE_OFF, y: spot.y, rotY: Math.atan2(e.ox, e.oz), k: spot.k };
}
```

- [ ] **Step 5: Run the node tests**

Run: `node --test tests/houseplate.test.mjs`, then `node --test tests/*.test.mjs`
Expected: 13 tests pass in the first, no failure in the second.

- [ ] **Step 6: Commit**

```bash
git add houseplate.js tests/houseplate.test.mjs world.js facadetiles.js myhouse.js
git commit -m "feat(world): find a free wall spot for house numbers (#2349)"
```

---

### Task 2: Hang the plates there

**Files:** `game.js`, `tests/test_street_labels.py`, `CHANGELOG.md`
- Modify: `game.js`, `CHANGELOG.md`
- Test: `tests/test_street_labels.py`

**Interfaces:**
- Consumes: everything Task 1 produces.
- Produces: `__mm.plateSpots(t)` entries gain `y` and `k`; new hook `__mm.plateWall(id)` returns `drawnWall`'s result.

- [ ] **Step 1: Write the browser test** at the end of `tests/test_street_labels.py`

```python
@needs_world
def test_house_numbers_keep_off_windows_and_doors(server):
    """#2349: the wall grid houseplate.js places by is the one the game drew, and the reported number 11 covers no opening."""
    w = json.loads(WORLD.read_text(encoding="utf-8"))
    b = next(x for x in w["buildings"] if x["id"] == 171822842)        # Hauptstrasse 11, Stein: the tester's screenshot
    with sync_playwright() as p:
        br, page = open_page(p, server)
        drift = page.evaluate("""() => {
          const same = (a, b) => Math.abs(a - b) < 1e-3, out = { checked: 0, bad: [] };
          for (const id of window.__mm.facadeLayoutIds()) {
            const wall = window.__mm.plateWall(id);
            if (!wall || !wall.floors) continue;                       // no number, or a sliver wall without windows
            out.checked++;
            const grid = window.__mm.facadeLayout(id).some(e => same(e.len, wall.len) && same(2 * e.cw, wall.tw) && same(e.floor0, wall.floor0)
              && same(e.sh, wall.sh) && e.floors === wall.floors && e.k0 === wall.k0 && same(e.top, wall.top));
            let door = true;
            if (wall.door) {
              const d = window.__mm.houseDoor(id), { a, b } = wall.face, t = wall.door.u / wall.len;
              door = !!d && same(d.x, a[0] + (b[0] - a[0]) * t) && same(d.z, a[1] + (b[1] - a[1]) * t);
            }
            if (!grid || !door) out.bad.push({ id, grid, door });
          }
          return out;
        }""")
        spots = page.evaluate("() => window.__mm.plateSpots('11')")
        wall = page.evaluate("() => window.__mm.plateWall(171822842)")
        br.close()
    assert drift["checked"] > 1000 and not drift["bad"], (drift["checked"], len(drift["bad"]), drift["bad"][:10])
    spot = min(spots, key=lambda s: math.dist((s["x"], s["z"]), b["rect"][:2]))
    (ax, az), (bx, bz) = wall["face"]["a"], wall["face"]["b"]
    u = ((spot["x"] - ax) * (bx - ax) + (spot["z"] - az) * (bz - az)) / wall["len"]
    half_w, half_h = 0.5 * spot["k"], 0.25 * spot["k"]                 # "11" is 1.0 x 0.5 m at scale 1
    hit = [o for o in wall["openings"] if o["u0"] < u + half_w and o["u1"] > u - half_w and o["y0"] < spot["y"] + half_h and o["y1"] > spot["y"] - half_h]
    assert not hit, (spot, u, hit)
    assert abs(u - wall["door"]["u"]) < 1.5, (u, wall["door"])          # by the front door
```

- [ ] **Step 2: Wire `game.js`.** Search each quoted text; each occurs once.

1. World import (line 6): `addrLabels, pickLabels,` becomes `addrLabels, plateEdge, pickLabels,`.
2. Directly above the `./chlandmarks.js` import add:
   ```js
   import { drawnWall, plateSpot, plateWidth, PLATE_H } from './houseplate.js';   // #2349: the house number's free spot on the drawn wall
   ```
3. The `./myhouse.js` import also takes `GARAGE`; delete the line `const GARAGE = { w: 2.4, h: 2.1 };`.
4. In `const PLATE = { h: 0.5, px: 96,` replace `0.5` with `PLATE_H`.
5. Directly above `if (L) for (const it of addrLabels(` add:
   ```js
   // #2349: plateSpot hangs it clear of windows and doors, at its own height and scale; a building it knows no wall grid for keeps the old spot
   const PLATE_DEPS = { groundAt: terrainH, nearestRoad: nearestRoadPoint };
   ```
   In that `addrLabels(…)` call add a fourth argument after the `roadAt` arrow function: `(b, road) => plateSpot(b, road, PLATE_DEPS)`. In the same line `it.y = Math.max(base + PLATE.door,` becomes `it.y ??= Math.max(base + PLATE.door,`.
6. In `labelMat`, `m.userData.w = PLATE.h * cw / PLATE.px;` becomes `m.userData.w = plateWidth(t);`.
7. In `updateLabels`, `s.scale.set(s.material.userData.w, PLATE.h, 1);` becomes `const k = it.k ?? 1; s.scale.set(s.material.userData.w * k, PLATE.h * k, 1);`.
8. In `__mm.plateSpots`, the mapped object becomes `{ x: l.x, z: l.z, rotY: l.rotY, y: l.y, k: l.k ?? 1 }`. Add below it:
   ```js
   window.__mm.plateWall = (id) => { const b = L && L.buildings.find(o => o.id === id), e = b && b.addr && plateEdge(b.ring, b.rect[0], b.rect[1], nearestRoadPoint(b.rect[0], b.rect[1], b.st, PLATE.reach)); return e ? drawnWall(b, e, PLATE_DEPS) : null; };   // #2349: the wall grid the plate was placed on
   ```

- [ ] **Step 3: Check**

Run: `node --check game.js`, `python3 -m py_compile tests/test_street_labels.py`, `node --test tests/*.test.mjs`
Expected: no output from the first two, no failure in the third.

- [ ] **Step 4: Changelog.** Under `## [Unreleased]`, at the top of `### Fixed` (add that heading after the `### Changed` list if the section has none), with the time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `YYYY-MM-DD HH:MM` Die blauen **Hausnummern** hängen nicht mehr über Fenstern: Sie sitzen neben oder über der **Haustür** oder auf einem freien Stück Wand.
  - en: The blue **house numbers** no longer hang over windows: they sit beside or above the **front door** or on a free piece of wall.
```

- [ ] **Step 5: Commit**

```bash
git add game.js tests/test_street_labels.py CHANGELOG.md
git commit -m "fix(world): keep house numbers off windows and doors (#2349)"
```

The browser test has not been run yet: it was written without a GPU browser. If it reports drift, make `houseplate.js` follow the drawing in `game.js`; do not loosen the comparison. The PR's `Tests` run must show `tests/test_street_labels.py` green on the GPU runners.
