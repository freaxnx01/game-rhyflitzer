# Zürich Terrain over Rail Implementation Plan (#2503)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The patrol reports rail tracks the ground stands over, and the ground beside those tracks is lowered so 79 findings drop to 9.

**Architecture:** A pure module says how far the ground stands over a track's seat and which 4 m grid points to lower. A node tool bakes those points into `data/rail-bed.json`; `gradeTile` writes them into a tile's heights when the page loads it, after the portals' batter.

**Tech Stack:** Vanilla ES modules, `node --test`. No packages.

**Spec:** `docs/superpowers/specs/2026-12-23-zuerich-terrain-over-rail-design.md`

## Global Constraints

- Only `poc/webgpu-zuerich/` and `tests/` change. `data/portals.json`, `data/cuttings.json` and `data/tiles/` stay as they are.
- `data/rail-bed.json` is written by the tool only, never by hand.
- Check limits: 0.3 m at the centre line, 0.5 m at a sleeper end, runs of 2 samples. The residue test allows 9 findings; do not raise it.
- Pipeline agents never start a browser (AGENT-NOTES.md, "No SwiftShader"). Run every test in the foreground.
- The code blocks come from a prototype that passed all these tests. Use them as they stand.
- PR body: `Closes #2503`.

## Review Focus

- A street, or a higher track, beside a lowered track loses its ground: `railBed_everyStreet_keepsItsGround` (Task 3), `railBedPoints_higherTrackBeside_keepsItsSupport` (Task 2).
- The patrol reports a track against the 20 m coarse ground of an unloaded neighbour: the check reads `view.detailAt`, `raisedHiddenOrUnloadedSamples` (Task 1).
- `portals.json` is baked again (PR#2506) and the rail bed goes stale: `railBedJson_isTheRebuildFromTheCommittedTiles` (Task 3).
- The hill behind a tunnel mouth sinks so far that the terrain cut opens a hole: `railBedPoints_hillOverARailTube_staysHighEnoughToBeDrawn` (Task 2).
- The page never passes the new file on, so only the tests are fixed: Task 3 names all four places in `main.js`.

---

### Task 1: The patrol check

**Files:** `poc/webgpu-zuerich/js/zuerich-rail-bed.js`, `poc/webgpu-zuerich/js/zuerich-patrol-checks.js`, `tests/poc-zuerich-rail-bed.test.mjs`, `tests/poc-zuerich-patrol-checks.test.mjs`, `tests/test_poc_webgpu_zuerich.py`

**Interfaces:**
- Produces: `groundOverSeat(track, i, ground) -> { centre, sleeper } | null` and `RAIL_BED` in `zuerich-rail-bed.js`; `checkTerrainOverRail(track, ground) -> finding | null` in `zuerich-patrol-checks.js`.

- [ ] **Step 1: Write the failing tests.** Create `tests/poc-zuerich-rail-bed.test.mjs`:

```js
// PoC Zürich (#2503): the rule that lowers the ground beside a rail track (zuerich-rail-bed.js), over a hand-made hillside.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groundOverSeat } from '../poc/webgpu-zuerich/js/zuerich-rail-bed.js';

// a track along x at z = 20 with its seat at 10; the ground climbs 1.2 m per m on the +z side from 1 m beside the centre line
const track = (over = {}) => {
  const pts = Array.from({ length: 21 }, (_, i) => [i * 2, over.z ?? 20]);
  return { index: 7, pts, ys: pts.map(() => 10), raised: pts.map(() => false), hidden: pts.map(() => false), ...over };
};
const hillside = (x, z) => 10 + Math.max(0, z - 21) * 1.2 + (z > 20 ? 0.5 : 0);

test('groundOverSeat_bankOnOneSide_givesTheHigherSleeperEnd', () => {
  const over = groundOverSeat(track(), 5, hillside);
  assert.equal(over.centre, 0);
  assert.ok(Math.abs(over.sleeper - 0.86) < 1e-9, JSON.stringify(over));
});

test('groundOverSeat_unknownGround_isNull', () => {
  assert.equal(groundOverSeat(track(), 5, () => null), null);
  assert.equal(groundOverSeat(track(), 5, () => NaN), null);
});
```

Change `tests/poc-zuerich-patrol-checks.test.mjs`:

```diff
@@ -18,3 +18,3 @@ import {
   carChecksApply, checkPier, checkWaterOverRail, checkWaterTriangles, triangleCentroidsOutside, checkLandmark, checkLamp,
-  checkHouseInTube, checkCuttingEnd
+  checkHouseInTube, checkCuttingEnd, checkTerrainOverRail
 } from '../poc/webgpu-zuerich/js/zuerich-patrol-checks.js';
@@ -810,2 +810,49 @@ test('thresholds_waterOverRail_namesTheIssue', () => {
 
+// #2503: the drawn ground over a track (raw 4 m heights climbing beside it, at tunnel mouths and on hillsides)
+const longTrack = (over = {}) => {
+  const pts = Array.from({ length: 6 }, (_, i) => [i * 2, 0]);
+  return { index: 3, pts, ys: pts.map(() => 5), raised: pts.map(() => false), hidden: pts.map(() => false), ...over };
+};
+const flags = (...on) => Array.from({ length: 6 }, (_, i) => on.includes(i));
+
+test('checkTerrainOverRail_groundOverTheCentreLine_fires', () => {
+  const finding = checkTerrainOverRail(longTrack(), (x) => (x >= 4 ? 5.4 + x / 100 : 5));
+  assert.equal(finding.kind, 'terrainOverRail');
+  assert.equal(finding.id, 'rail:3:0,0');
+  assert.deepEqual([finding.x, finding.z], [10, 0], 'at the worst sample');
+  assert.ok(Math.abs(finding.value - 0.5) < 1e-9, JSON.stringify(finding));
+  assert.match(finding.text, /Gelände 0\.5 m über dem Gleis/);
+});
+
+test('checkTerrainOverRail_bankAtTheSleeperEnd_firesOverHalfAMetre', () => {
+  const bank = (rise) => (x, z) => (z > 1 ? 5 + rise : 5);
+  assert.ok(Math.abs(checkTerrainOverRail(longTrack(), bank(0.6)).value - 0.6) < 1e-9);
+  assert.equal(checkTerrainOverRail(longTrack(), bank(0.45)), null);
+});
+
+test('checkTerrainOverRail_oneSampleAlone_isSilent', () => {
+  assert.equal(checkTerrainOverRail(longTrack(), (x) => (x === 4 ? 7 : 5)), null);
+});
+
+test('checkTerrainOverRail_raisedHiddenOrUnloadedSamples_areSkipped', () => {
+  const over = () => 7;
+  assert.equal(checkTerrainOverRail(longTrack({ raised: flags(0, 1, 2, 3, 4, 5) }), over), null);
+  assert.equal(checkTerrainOverRail(longTrack({ hidden: flags(0, 1, 2, 3, 4, 5) }), over), null);
+  assert.equal(checkTerrainOverRail(longTrack({ raised: flags(1, 3), hidden: flags(5) }), over), null, 'no two in a row are left');
+  assert.equal(checkTerrainOverRail(longTrack(), () => null), null, 'no fine ground loaded');
+});
+
+test('thresholds_terrainOverRail_namesTheIssue', () => {
+  assert.equal(THRESHOLDS.terrainOverRail, 0.3);
+  assert.equal(THRESHOLDS.terrainOverSleeper, 0.5);
+  assert.equal(KIND_LABELS.terrainOverRail, 'Gelände über Gleis');
+});
+
+test('scanEntriesForTile_buriedTrack_isReported', () => {
+  const tile = { box: { x0: -10, x1: 20, z0: -10, z1: 10 }, data: { buildings: [], roads: [], rail: { tracks: [{ kind: 'ground', ...longTrack() }] } } };
+  const view = { ...handMadeView([]), heightAt: () => 6, detailAt: () => 6 };
+  const kinds = scanEntriesForTile(tile, view, []).flatMap((entry) => entry.check()).filter(Boolean).map((finding) => finding.kind);
+  assert.deepEqual(kinds, ['terrainOverRail']);
+});
+
 // #1941: water triangles outside their own ring (#1940, blue slivers on dry ground near the Ulmbergtunnel)
```

In `tests/test_poc_webgpu_zuerich.py` add `"terrainOverRail"` to `REGRESSION_KINDS` (the panel shows its counter). It is a browser test: do not run it here.

- [ ] **Step 2: Run them.** `node --test tests/poc-zuerich-rail-bed.test.mjs tests/poc-zuerich-patrol-checks.test.mjs`. Expected: FAIL, the module and the export do not exist.

- [ ] **Step 3: Create `poc/webgpu-zuerich/js/zuerich-rail-bed.js`:**

```js
// PoC Zürich (#2503): the ground under the rail tracks. A track's seat is the raw terrain smoothed along the track, so where the 4 m
// height grid climbs beside it (a hillside, a cutting the grid is too coarse for, a tunnel mouth) the drawn ground stands over the
// sleepers and rails. Here the grid points beside such a stretch are lowered to a level strip at the seat with a bank rising from its
// edges: baked into data/rail-bed.json by tools/rail-bed.mjs and written into a tile's heights when it is loaded (gradeTile), after
// the portals' batter, so the drawn ground, the ballast and the patrol read the same heights. Baked, not computed at runtime: a grid
// point on a tile edge answers to the tracks of both tiles, and the neighbour may not be loaded. Pure: no three.js, no DOM.
import { TRACK } from './zuerich-rail.js';

export const RAIL_BED = Object.freeze({
  half: 3,           // m either side of a centre line the ground is held at the seat
  slope: 1,          // m per m the bank rises beyond that
  reach: 11,         // m from a centre line the ground is lowered at most
  sink: 0.05,        // m under the seat the strip lies
  hotCentre: 0.1,    // m of ground over the seat at the centre line from which a stretch is treated
  hotSleeper: 0.2,   // m of it at a sleeper end
  pad: 8,            // m along the track before and after such a sample the treatment runs on
  support: 2,        // m under the seat of any track the ground within supportHalf of it is never lowered past
  supportHalf: 3,    // m
  tubeSide: 6,       // m beside a tube's edge a grid point still belongs to a triangle over it (a 4 m cell's diagonal)
  roadStep: 2,       // m between the samples along a street whose grid cells are left alone
  least: 0.02        // m: a point lowered by less is left out
});

const SLEEPER_HALF = TRACK.sleeper.length / 2;
const NOT_A_STREET = new Set(['footway', 'steps', 'path', 'cycleway']);
const round2 = (value) => Math.round(value * 100) / 100 + 0;

/**
 * How far `ground(x, z)` stands over the seat of a track's sample `i`: `{ centre, sleeper }` in m, at the centre line and at the
 * higher of the two sleeper ends. Null where the ground is not known (`ground` gives null or NaN).
 */
export function groundOverSeat(track, i, ground) {
  const [x, z] = track.pts[i];
  const [ax, az] = track.pts[Math.max(0, i - 1)];
  const [bx, bz] = track.pts[Math.min(track.pts.length - 1, i + 1)];
  const length = Math.hypot(bx - ax, bz - az) || 1;
  const nx = (-(bz - az) / length) * SLEEPER_HALF;
  const nz = ((bx - ax) / length) * SLEEPER_HALF;
  const heights = [ground(x, z), ground(x + nx, z + nz), ground(x - nx, z - nz)];
  if (!heights.every(Number.isFinite)) return null;
  return { centre: heights[0] - track.ys[i], sleeper: Math.max(heights[1], heights[2]) - track.ys[i] };
}
```

- [ ] **Step 4: Change `poc/webgpu-zuerich/js/zuerich-patrol-checks.js`.** The new kind goes after `waterOverRail`; a test holds `cuttingEnd` last.

```diff
@@ -18,2 +18,3 @@ import { tubeTopAt, tubeTopUnder } from './zuerich-over-tube.js';
 import { CUTTING, wallPoint } from './zuerich-cuttings.js';
+import { groundOverSeat } from './zuerich-rail-bed.js';
 
@@ -36,2 +37,3 @@ export const KIND_LABELS = {
   waterOverRail: 'Wasser über Gleis',
+  terrainOverRail: 'Gelände über Gleis',
   waterSliver: 'Wasser auf trockenem Boden',
@@ -60,2 +62,4 @@ export const THRESHOLDS = {
   waterOverRail: 0.05, // m the water level may stand over a ground track's seat (#1589 / PR#1886, #1941)
+  terrainOverRail: 0.3,   // m the drawn ground may stand over a ground track's seat at its centre line (#2503)
+  terrainOverSleeper: 0.5, // m it may at a sleeper end, 1.3 m beside it (#2503)
   landmarkFloat: 0.5,  // m a landmark's foot may stand over the lowest drawn ground under it (PR#1938, #1941)
@@ -85,2 +89,3 @@ const TUBE_WINDOW = 10;          // m of the line around a sample whose share in
 const TUBE_SHARE = 0.5;          // of that window in the tube: the line runs in it (zuerich-rail.js TUNNEL_SHARE)
+const RAIL_RUN = 2;              // samples in a row the ground must stand over a track before it is a finding (#2503)
 const CUTTING_END_WINDOW = 12;   // m from a cutting's end the patrol measures the bench's rise over (#2404)
@@ -522,2 +527,29 @@ export function checkWaterOverRail(track, water) {
 
+/**
+ * #2503: a ground track the drawn ground stands over -- RAIL_RUN samples in a row or more where it rises over the seat by more than
+ * THRESHOLDS.terrainOverRail at the centre line or THRESHOLDS.terrainOverSleeper at a sleeper end. `raised` samples (a slab carries
+ * them), `hidden` ones (inside a house) and those where `ground(x, z)` is null (no fine ground loaded) end a run. One finding per
+ * track, at the sample furthest over its threshold; `value` is the rise there.
+ */
+export function checkTerrainOverRail(track, ground) {
+  let worst = null;
+  let run = [];
+  const endRun = () => {
+    if (run.length >= RAIL_RUN) worst = [worst, ...run].filter(Boolean).reduce((a, b) => (b.excess > a.excess ? b : a));
+    run = [];
+  };
+  for (let i = 0; i < track.pts.length; i++) {
+    const over = track.raised[i] || track.hidden[i] ? null : groundOverSeat(track, i, ground);
+    const atCentre = over ? over.centre - THRESHOLDS.terrainOverRail : -Infinity;
+    const atSleeper = over ? over.sleeper - THRESHOLDS.terrainOverSleeper : -Infinity;
+    const excess = Math.max(atCentre, atSleeper);
+    if (excess > 0) run.push({ excess, value: atCentre >= atSleeper ? over.centre : over.sleeper, x: track.pts[i][0], z: track.pts[i][1] });
+    else endRun();
+  }
+  endRun();
+  if (!worst) return null;
+  const { x, z, value } = worst;
+  return { kind: 'terrainOverRail', id: `rail:${track.index}:${cellId(x, z)}`, x, z, value, text: `Gelände ${m1(value)} m über dem Gleis` };
+}
+
 /**
@@ -848,3 +880,4 @@ export function* scanEntriesSteps(tile, view, houses = [], facadeMode = () => 'p
     const [x, z] = halfway(track.pts);
-    entries.push({ x, z, check: () => [checkTunnelRoad(track.pts, view.tunnels, mouths), checkWaterOverRail(track, view.water)] });
+    entries.push({ x, z, check: () => [checkTunnelRoad(track.pts, view.tunnels, mouths), checkWaterOverRail(track, view.water),
+      checkTerrainOverRail(track, view.detailAt)] });
     if (count()) yield flush('rail');
```

- [ ] **Step 5: Run the command of step 2.** Expected: PASS.

- [ ] **Step 6: Commit.** `git commit -m "feat(poc): Zürich patrol flags ground standing over rail tracks (#2503)"` and push.

### Task 2: The rule that lowers the ground

**Files:** `poc/webgpu-zuerich/js/zuerich-rail-bed.js`, `poc/webgpu-zuerich/js/zuerich-portal-batter.js`, `tests/poc-zuerich-rail-bed.test.mjs`

**Interfaces:**
- Consumes: `groundOverSeat`, `RAIL_BED` (Task 1).
- Produces: `railBedPoints(tracks, roads, heightAt, lattice, tunnels = []) -> [[x, z, y], ...]`; `gradeTile(heights, portals, railBed = [])`.

- [ ] **Step 1: Write the failing tests.** In `tests/poc-zuerich-rail-bed.test.mjs` import `RAIL_BED` and `railBedPoints` too, `gradeTile` from `../poc/webgpu-zuerich/js/zuerich-portal-batter.js` and `KEEP` from `../poc/webgpu-zuerich/js/zuerich-tunnels.js`. Add under the imports:

```js
const LATTICE = { x0: 0, z0: 0, step: 4 };
const flat = () => 10;
const heightOf = (points, x, z) => points.find((p) => p[0] === x && p[1] === z)?.[2] ?? null;
```

and at the end:

```js
test('railBedPoints_flatGround_lowersNothing', () => {
  assert.deepEqual(railBedPoints([track()], [], flat, LATTICE), []);
});

test('railBedPoints_hillside_lowersToALevelStripAndABank', () => {
  const points = railBedPoints([track()], [], hillside, LATTICE);
  // z = 24 is 4 m beside the centre line: 1 m past the strip, so 1 m of bank over the sunk seat; z = 28 is 5 m past it
  assert.equal(heightOf(points, 20, 24), 10 - RAIL_BED.sink + 1);
  assert.equal(heightOf(points, 20, 28), 10 - RAIL_BED.sink + 5);
  assert.equal(heightOf(points, 20, 16), null, 'the valley side is not touched');
  assert.ok(points.every(([x, z, y]) => y < hillside(x, z)), 'only ever lowered');
});

test('railBedPoints_hiddenTrack_lowersNothing', () => {
  assert.deepEqual(railBedPoints([track({ hidden: Array(21).fill(true) })], [], hillside, LATTICE), []);
});

test('railBedPoints_raisedTrackBesideABank_isTreatedToo', () => {
  // a slab over a dip can still run into the bank beside it (the left track at the Hirschengrabentunnel)
  const points = railBedPoints([track({ raised: Array(21).fill(true) })], [], hillside, LATTICE);
  assert.equal(heightOf(points, 20, 24), 10 - RAIL_BED.sink + 1);
});

test('railBedPoints_streetOnTheBank_keepsItsGround', () => {
  const street = { cls: 'residential', w: 4, pts: [[0, 26], [40, 26]] };
  const points = railBedPoints([track()], [street], hillside, LATTICE);
  assert.equal(heightOf(points, 20, 24), null);
  assert.equal(heightOf(points, 20, 28), null);
  const path = { ...street, cls: 'footway' };
  assert.notEqual(heightOf(railBedPoints([track()], [path], hillside, LATTICE), 20, 24), null, 'a footway does not hold the bank');
});

test('railBedPoints_higherTrackBeside_keepsItsSupport', () => {
  const upper = track({ index: 8, z: 24, ys: Array(21).fill(15) });
  const points = railBedPoints([track(), upper], [], (x, z) => (z > 21 ? 15 : 10.5), LATTICE);
  assert.equal(heightOf(points, 20, 24), 15 - RAIL_BED.support);
});

test('railBedPoints_hillOverARailTube_staysHighEnoughToBeDrawn', () => {
  // the page cuts the ground away where it lies less than KEEP.rail over a rail tube's floor: a hill it draws must not sink under that
  const tunnel = { kind: 'rail', w: 5, portals: [true, true], pts: [[20, 20, 10], [80, 20, 10]] };
  const hill = (x) => (x > 20 ? 30 : 10);
  assert.ok(heightOf(railBedPoints([track()], [], hill, LATTICE), 32, 20) < 10, 'without the tunnel the hill is dug away');
  const points = railBedPoints([track()], [], hill, LATTICE, [tunnel]);
  assert.equal(heightOf(points, 32, 20), 10 + KEEP.rail + RAIL_BED.sink);
});

test('gradeTile_railBed_winsOverTheBatter', () => {
  const heights = { hdr: { x0: 0, z0: 0, step: 4, w: 2, h: 2 }, data: new Float32Array([1, 1, 1, 1]) };
  gradeTile(heights, [{ batter: [[0, 0, 5], [4, 0, 6]] }], [[4, 0, 2], [40, 40, 9]]);
  assert.deepEqual([...heights.data], [5, 2, 1, 1]);
});
```

- [ ] **Step 2: Run it.** `node --test tests/poc-zuerich-rail-bed.test.mjs`. Expected: FAIL, no export `railBedPoints`.

- [ ] **Step 3: Extend `poc/webgpu-zuerich/js/zuerich-rail-bed.js`.** Add `import { KEEP, prepareTube } from './zuerich-tunnels.js';` under the first import and append:

```js
// Per segment (i - 1, i) of the track, whether it lies within RAIL_BED.pad of a sample the ground stands over.
function treatedSegments(track, ground) {
  const arcs = [0];
  for (let i = 1; i < track.pts.length; i++) {
    arcs.push(arcs[i - 1] + Math.hypot(track.pts[i][0] - track.pts[i - 1][0], track.pts[i][1] - track.pts[i - 1][1]));
  }
  const hot = arcs.filter((_, i) => {
    const over = track.hidden[i] ? null : groundOverSeat(track, i, ground);
    return over !== null && (over.centre > RAIL_BED.hotCentre || over.sleeper > RAIL_BED.hotSleeper);
  });
  return arcs.map((arc, i) => i > 0 && hot.some((at) => at >= arcs[i - 1] - RAIL_BED.pad && at <= arc + RAIL_BED.pad));
}

// Calls visit(i, j, distance, y) for every lattice point within `reach` of the segment (k - 1, k) of `line` (a track or a tube,
// { pts, ys }): `y` is the line's height at its nearest point.
function eachPointNear(line, k, reach, lattice, visit) {
  const [ax, az] = line.pts[k - 1];
  const [bx, bz] = line.pts[k];
  const [dx, dz] = [bx - ax, bz - az];
  const span = dx * dx + dz * dz;
  const first = (lo, origin) => Math.ceil((lo - reach - origin) / lattice.step);
  const last = (hi, origin) => Math.floor((hi + reach - origin) / lattice.step);
  for (let j = first(Math.min(az, bz), lattice.z0); j <= last(Math.max(az, bz), lattice.z0); j++) {
    for (let i = first(Math.min(ax, bx), lattice.x0); i <= last(Math.max(ax, bx), lattice.x0); i++) {
      const [px, pz] = [lattice.x0 + i * lattice.step - ax, lattice.z0 + j * lattice.step - az];
      const u = span === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + pz * dz) / span));
      const distance = Math.hypot(px - dx * u, pz - dz * u);
      if (distance <= reach) visit(i, j, distance, line.ys[k - 1] + (line.ys[k] - line.ys[k - 1]) * u);
    }
  }
}

// Per lattice point (as `i,j`) over a rail tube, the height under which the page cuts the ground away there (KEEP.rail over the floor).
function hillLimits(tunnels, lattice) {
  const limits = new Map();
  for (const tunnel of tunnels) {
    if (tunnel.kind !== 'rail' || !tunnel.pts || tunnel.pts.length < 2) continue;
    const tube = prepareTube(tunnel);
    for (let k = 1; k < tube.line.length; k++) {
      eachPointNear({ pts: tube.line, ys: tube.ys }, k, tube.hw + RAIL_BED.tubeSide, lattice, (i, j, _, floor) => {
        const key = `${i},${j}`;
        limits.set(key, Math.max(limits.get(key) ?? -Infinity, floor + KEEP.rail));
      });
    }
  }
  return limits;
}

// The lattice points (as `i,j`) of every cell a street's ribbon touches: lowering one would dent the street.
function streetPoints(roads, lattice) {
  const points = new Set();
  const addCell = (x, z) => {
    const i = Math.floor((x - lattice.x0) / lattice.step);
    const j = Math.floor((z - lattice.z0) / lattice.step);
    for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) points.add(`${i + di},${j + dj}`);
  };
  for (const road of roads) {
    if (road.bridge || NOT_A_STREET.has(road.cls)) continue;
    const half = (road.w || 4) / 2;
    for (let k = 1; k < road.pts.length; k++) {
      const [ax, az] = road.pts[k - 1];
      const [dx, dz] = [road.pts[k][0] - ax, road.pts[k][1] - az];
      const length = Math.hypot(dx, dz) || 1;
      const parts = Math.max(1, Math.ceil(length / RAIL_BED.roadStep));
      for (let p = 0; p <= parts; p++) {
        for (const side of [-half, 0, half]) {
          addCell(ax + (dx * p) / parts - (dz / length) * side, az + (dz * p) / parts + (dx / length) * side);
        }
      }
    }
  }
  return points;
}

/**
 * The grid points of the `lattice` ({ x0, z0, step }) the rail bed lowers, as `[x, z, y]`, sorted by z, then x. `tracks` are the
 * tiles' ground tracks ({ pts, ys, raised, hidden }), `roads` the tiles' roads, `heightAt` the ground as the page loads it, the
 * portals' batter included. Only stretches the ground stands over are treated (raised ones too: a slab can still run into a bank).
 * A point under a street stays, and none is lowered more than RAIL_BED.support under the seat of a track beside it. The hill the page
 * draws over one of the rail `tunnels` (data/tunnels.json) stays high enough to be drawn: lowered further, the terrain cut would open
 * a hole behind the mouth.
 */
export function railBedPoints(tracks, roads, heightAt, lattice, tunnels = []) {
  const ceilings = new Map();   // `i,j` -> the highest the ground may stand there
  const supports = new Map();   // `i,j` -> the lowest it may be lowered to
  for (const track of tracks) {
    const treated = treatedSegments(track, heightAt);
    for (let k = 1; k < track.pts.length; k++) {
      if (track.hidden[k - 1] || track.hidden[k]) continue;
      eachPointNear(track, k, RAIL_BED.supportHalf, lattice, (i, j, _, seat) => {
        const key = `${i},${j}`;
        supports.set(key, Math.max(supports.get(key) ?? -Infinity, seat - RAIL_BED.support));
      });
      if (!treated[k]) continue;
      eachPointNear(track, k, RAIL_BED.reach, lattice, (i, j, distance, seat) => {
        const key = `${i},${j}`;
        const ceiling = seat - RAIL_BED.sink + RAIL_BED.slope * Math.max(0, distance - RAIL_BED.half);
        ceilings.set(key, Math.min(ceilings.get(key) ?? Infinity, ceiling));
      });
    }
  }
  const streets = streetPoints(roads, lattice);
  const hills = hillLimits(tunnels, lattice);
  const points = [];
  for (const [key, ceiling] of ceilings) {
    if (streets.has(key)) continue;
    const [i, j] = key.split(',').map(Number);
    const [x, z] = [lattice.x0 + i * lattice.step, lattice.z0 + j * lattice.step];
    const ground = heightAt(x, z);
    const hill = hills.get(key) ?? Infinity;
    const y = Math.max(ceiling, supports.get(key) ?? -Infinity, ground >= hill ? hill + RAIL_BED.sink : -Infinity);
    if (ground > y + RAIL_BED.least) points.push([x, z, round2(y)]);
  }
  return points.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}
```

- [ ] **Step 4: Change `gradeTile` in `poc/webgpu-zuerich/js/zuerich-portal-batter.js`:**

```diff
@@ -162,13 +162,19 @@ export function gradedHeightAt(heightAt, lattice, batter) {
 
-/** Writes the batter of every portal into a tile's parsed heights ({ hdr, data }, zuerich-zth.js) where its grid points fall. */
-export function gradeTile(heights, portals) {
-  const { hdr, data } = heights;
-  for (const portal of portals) {
-    for (const [x, z, y] of portal.batter ?? []) {
-      const i = Math.round((x - hdr.x0) / hdr.step);
-      const j = Math.round((z - hdr.z0) / hdr.step);
-      if (i < 0 || j < 0 || i >= hdr.w || j >= hdr.h || hdr.x0 + i * hdr.step !== x || hdr.z0 + j * hdr.step !== z) continue;
-      data[j * hdr.w + i] = y;
-    }
+// Writes the grid points `points` ([x, z, y]) into a tile's parsed heights where they fall into it.
+function writePoints({ hdr, data }, points) {
+  for (const [x, z, y] of points) {
+    const i = Math.round((x - hdr.x0) / hdr.step);
+    const j = Math.round((z - hdr.z0) / hdr.step);
+    if (i < 0 || j < 0 || i >= hdr.w || j >= hdr.h || hdr.x0 + i * hdr.step !== x || hdr.z0 + j * hdr.step !== z) continue;
+    data[j * hdr.w + i] = y;
   }
 }
+
+/**
+ * Writes the batter of every portal into a tile's parsed heights ({ hdr, data }, zuerich-zth.js) where its grid points fall, then
+ * the points lowered beside the rail tracks (#2503, `railBed`: data/rail-bed.json's points, baked over the batter, so they win).
+ */
+export function gradeTile(heights, portals, railBed = []) {
+  for (const portal of portals) writePoints(heights, portal.batter ?? []);
+  writePoints(heights, railBed);
+}
```

- [ ] **Step 5: Run.** `node --test tests/poc-zuerich-rail-bed.test.mjs tests/poc-zuerich-portals.test.mjs tests/poc-zuerich-portals-data.test.mjs`. Expected: PASS.

- [ ] **Step 6: Commit.** `git commit -m "feat(poc): Zürich rule that lowers the ground beside buried rail tracks (#2503)"` and push.

### Task 3: Bake it and load it

**Files:** `poc/webgpu-zuerich/tools/rail-bed.mjs`, `poc/webgpu-zuerich/data/rail-bed.json`, `poc/webgpu-zuerich/js/zuerich-tiled-world.js`, `poc/webgpu-zuerich/js/main.js`, `tests/poc-zuerich-rail-bed-data.test.mjs`

**Interfaces:**
- Consumes: `railBedPoints`, `gradeTile` (Task 2), `checkTerrainOverRail` (Task 1), `bakeHeightAt(data)` from `tools/cuttings.mjs`.
- Produces: `bakeRailBed(data) -> { format: 'RBD1', points }`; `createTiledWorld({ ..., railBed = [] })`.

- [ ] **Step 1: Write the failing test.** Create `tests/poc-zuerich-rail-bed-data.test.mjs`:

```js
// PoC Zürich (#2503): data/rail-bed.json is what tools/rail-bed.mjs bakes from the committed frame, and with it the ground stands
// over the rails only in the places listed here. A re-tile or a new data/portals.json moves the ground: bake the file again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { bakeRailBed, FORMAT } from '../poc/webgpu-zuerich/tools/rail-bed.mjs';
import { createTiledWorld } from '../poc/webgpu-zuerich/js/zuerich-tiled-world.js';
import { toLocal } from '../poc/webgpu-zuerich/js/zuerich-portals.js';
import { groundOverSeat } from '../poc/webgpu-zuerich/js/zuerich-rail-bed.js';
import { checkTerrainOverRail } from '../poc/webgpu-zuerich/js/zuerich-patrol-checks.js';

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const readJson = (name) => JSON.parse(readFileSync(new URL(name, DATA), 'utf8'));
const frame = readJson('index.json');
const { portals } = readJson('portals.json');
const committed = readJson('rail-bed.json');

// The whole frame loaded as the page loads it, with the rail bed or without.
function frameWith(railBed) {
  const view = createTiledWorld({ index: frame, coarse: readFileSync(new URL('coarse.zth', DATA)), global: readJson('global.json'), portals, railBed });
  for (const id of Object.keys(frame.tiles)) {
    if (!existsSync(new URL(`tiles/${id}.json`, DATA))) continue;
    view.addTile(id, { json: readJson(`tiles/${id}.json`), zth: readFileSync(new URL(`tiles/${id}.zth`, DATA)) });
  }
  return view;
}

const before = frameWith([]);
const after = frameWith(committed.points);
const tilesOf = (view) => view.loadedIds().map((id) => view.tile(id).data);
const findingsIn = (view) => tilesOf(view).flatMap((data) => (data.rail?.tracks ?? []).filter((track) => track.kind === 'ground'))
  .map((track) => checkTerrainOverRail(track, view.detailAt)).filter(Boolean);

test('railBedJson_isTheRebuildFromTheCommittedTiles', () => {
  assert.equal(committed.format, FORMAT);
  assert.deepEqual(committed, bakeRailBed(), 'data/rail-bed.json is stale: run node poc/webgpu-zuerich/tools/rail-bed.mjs');
});

test('patrol_withoutTheRailBed_listsTheBuriedTracks', () => {
  const found = findingsIn(before);
  assert.ok(found.length >= 70, `${found.length} findings`);   // 79 measured on 2026-12-23
});

test('patrol_withTheRailBed_leavesTheStatedResidue', () => {
  const found = findingsIn(after);
  assert.ok(found.length <= 9, found.map((f) => `${f.id} ${f.value.toFixed(2)}`).join(', '));   // 9 measured on 2026-12-23
});

// #2503 names portals 4 and 19: every sample up to the mouth within 40 m, not only runs of two. Behind the mouth line the hill stays.
test('railBed_atPortals4And19_noGroundOverTheRails', () => {
  for (const id of [4, 19]) {
    const portal = portals.find((entry) => entry.id === id);
    const [px, pz] = portal.origin;
    let measured = 0;
    for (const track of tilesOf(after).flatMap((data) => data.rail?.tracks ?? []).filter((t) => t.kind === 'ground')) {
      track.pts.forEach(([x, z], i) => {
        if (track.hidden[i] || Math.hypot(x - px, z - pz) > 40 || toLocal(portal, x, z).d > 0) return;
        const over = groundOverSeat(track, i, after.detailAt);
        if (!over) return;
        measured++;
        assert.ok(over.centre <= 0.1 && over.sleeper <= 0.5, `portal ${id}, track ${track.index} at ${x}, ${z}: ${JSON.stringify(over)}`);
      });
    }
    assert.ok(measured > 20, `portal ${id}: ${measured} samples`);
  }
});

test('railBed_everyStreet_keepsItsGround', () => {
  for (const data of tilesOf(after)) {
    for (const road of data.roads) {
      if (road.bridge || ['footway', 'steps', 'path', 'cycleway'].includes(road.cls)) continue;
      for (const [x, z] of road.pts) assert.equal(after.heightAt(x, z), before.heightAt(x, z), `road ${road.id} at ${x}, ${z}`);
    }
  }
});
```

- [ ] **Step 2: Run it.** `node --test tests/poc-zuerich-rail-bed-data.test.mjs`. Expected: FAIL, the tool does not exist.

- [ ] **Step 3: Create `poc/webgpu-zuerich/tools/rail-bed.mjs`:**

```js
#!/usr/bin/env node
// PoC Zürich (#2503): bakes data/rail-bed.json (format RBD1) -- the grid points lowered beside the rail tracks the ground stands
// over (see js/zuerich-rail-bed.js for the rule and why it is baked). Reads data/index.json, data/tiles/*, data/portals.json
// and data/tunnels.json only; it runs in seconds on any machine and regenerates no tiles.
//
//     node poc/webgpu-zuerich/tools/rail-bed.mjs
//
// Run it after a re-tile and after tools/portals.mjs: tests/poc-zuerich-rail-bed-data.test.mjs turns red when the file is stale.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { railBedPoints } from '../js/zuerich-rail-bed.js';
import { bakeHeightAt } from './cuttings.mjs';

const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');

export const FORMAT = 'RBD1';

/** What data/rail-bed.json holds, built from the committed frame under `data`. */
export function bakeRailBed(data = DATA) {
  const index = JSON.parse(readFileSync(join(data, 'index.json'), 'utf8'));
  const lattice = { x0: index.tile.x0, z0: index.tile.z0, step: index.step };
  const tracks = [];
  const roads = [];
  for (const id of Object.keys(index.tiles)) {
    const file = join(data, 'tiles', `${id}.json`);
    if (!existsSync(file)) continue;
    const tile = JSON.parse(readFileSync(file, 'utf8'));
    tracks.push(...(tile.rail?.tracks ?? []).filter((track) => track.kind === 'ground'));
    roads.push(...tile.roads);
  }
  const tunnels = JSON.parse(readFileSync(join(data, 'tunnels.json'), 'utf8')).tunnels;
  return { format: FORMAT, points: railBedPoints(tracks, roads, bakeHeightAt(data), lattice, tunnels) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const baked = bakeRailBed();
  writeFileSync(join(DATA, 'rail-bed.json'), `${JSON.stringify(baked)}\n`);
  console.log(`${baked.points.length} grid points lowered`);
}
```

- [ ] **Step 4: Bake.** `node poc/webgpu-zuerich/tools/rail-bed.mjs`. Expected: `3916 grid points lowered`, or `3905` when PR#2506's `portals.json` is on `main`. Any other number: check whether the tiles or the portals changed.

- [ ] **Step 5: Pass it on in `poc/webgpu-zuerich/js/zuerich-tiled-world.js`:**

```diff
@@ -28,3 +28,3 @@ const WATER_CELL = 64;
  * @property {object} data  the tile JSON
- * @property {{hdr: object, data: Float32Array}} heights  the parsed ZTH1, the hill portals' batter written in (#2073)
+ * @property {{hdr: object, data: Float32Array}} heights  the parsed ZTH1, the portals' batter (#2073) and the rail bed (#2503) written in
  */
@@ -62,3 +62,3 @@ const meets = (box, x0, z0, x1, z1) => box.x0 <= x1 && box.x1 >= x0 && box.z0 <=
 // the densest tiles, and they were one step.
-function* buildTileSteps(id, { json, zth }, grid, terrainAt, portals) {
+function* buildTileSteps(id, { json, zth }, grid, terrainAt, portals, railBed) {
   const data = typeof json === 'string' ? JSON.parse(json) : json;
@@ -66,3 +66,3 @@ function* buildTileSteps(id, { json, zth }, grid, terrainAt, portals) {
   const heights = parseZth(zth);
-  gradeTile(heights, portals);
+  gradeTile(heights, portals, railBed);
   yield;
@@ -104,5 +104,5 @@ function finish(steps) {
  * tram ways (#2412, data/tram.json) -- global like the water, answered by the view's `tunnels`, `cuttings`,
- * `crossings` and `tram` indexes.
+ * `crossings` and `tram` indexes. `railBed` is the baked grid points lowered beside the rail tracks (#2503, data/rail-bed.json).
  */
-export function createTiledWorld({ index, coarse, global, grid = index.tile, tunnels = [], portals = [], cuttings = [], crossings = [], tram = [] }) {
+export function createTiledWorld({ index, coarse, global, grid = index.tile, tunnels = [], portals = [], cuttings = [], crossings = [], tram = [], railBed = [] }) {
   const field = createTerrainField(parseZth(coarse), grid);
@@ -135,3 +135,3 @@ export function createTiledWorld({ index, coarse, global, grid = index.tile, tun
     if (tiles.has(id)) removeTile(id);
-    const tile = yield* buildTileSteps(id, files, grid, field.heightAt, portals);
+    const tile = yield* buildTileSteps(id, files, grid, field.heightAt, portals, railBed);
     tiles.set(id, tile);
```

- [ ] **Step 6: Load it in `poc/webgpu-zuerich/js/main.js`** (the load, the returned field, the boot function's destructuring, the world):

```diff
@@ -96,3 +96,3 @@ async function loadFrame(setStatus) {
   setStatus('Karte und Gelände werden geladen …');
-  const [index, coarse, global, far, tunnels, portals, cuttings, crossings, tram, meta, photos, landmarkIndex, landmarkReplaces, landmarkRemainders, landmarkFarSlots] = await Promise.all([
+  const [index, coarse, global, far, tunnels, portals, cuttings, crossings, tram, railBed, meta, photos, landmarkIndex, landmarkReplaces, landmarkRemainders, landmarkFarSlots] = await Promise.all([
     fetchOk(`${DATA_URL}index.json`).then((response) => response.json()),
@@ -103,2 +103,3 @@ async function loadFrame(setStatus) {
     loadOptionalJson(`${DATA_URL}cuttings.json`), loadOptionalJson(`${DATA_URL}crossings.json`), loadOptionalJson(`${DATA_URL}tram.json`),
+    loadOptionalJson(`${DATA_URL}rail-bed.json`),
     loadOptionalJson(`${DATA_URL}meta.json`), loadOptionalJson(PHOTOS_URL),
@@ -110,3 +111,3 @@ async function loadFrame(setStatus) {
     tunnels: tunnels.tunnels ?? [], portals: portals.portals ?? [], cuttings: cuttings.cuttings ?? [],
-    crossings: crossings.crossings ?? [], tram: tram.ways ?? [],
+    crossings: crossings.crossings ?? [], tram: tram.ways ?? [], railBed: railBed.points ?? [],
     landmarkIndex, landmarkReplaces, landmarkRemainders, landmarkFarSlots
@@ -243,3 +244,3 @@ async function initApp() {
 
-  const { index, coarse, global, far, meta, photos, facadeParams, tunnels, portals, cuttings, crossings, tram, landmarkIndex, landmarkReplaces, landmarkRemainders, landmarkFarSlots } = await loadFrame(setStatus);
+  const { index, coarse, global, far, meta, photos, facadeParams, tunnels, portals, cuttings, crossings, tram, railBed, landmarkIndex, landmarkReplaces, landmarkRemainders, landmarkFarSlots } = await loadFrame(setStatus);
   const grid = index.tile;
@@ -261,3 +262,3 @@ async function initApp() {
   await breathe();
-  const world = createTiledWorld({ index, coarse, global, tunnels, portals, cuttings, crossings, tram });
+  const world = createTiledWorld({ index, coarse, global, tunnels, portals, cuttings, crossings, tram, railBed });
   const view = world;
```

- [ ] **Step 7: Run.** `node --check poc/webgpu-zuerich/js/main.js && node --test tests/poc-zuerich-rail-bed-data.test.mjs tests/poc-zuerich-tiled-world.test.mjs`. Expected: PASS.

- [ ] **Step 8: Commit.** `git commit -m "fix(poc): Zürich ground no longer stands over the rail tracks (#2503)"` and push.

### Task 4: README and changelog

**Files:** `poc/webgpu-zuerich/README.md`, `poc/webgpu-zuerich/CHANGELOG.md`

- [ ] **Step 1: README, patrol table.** Add a row before "Auto stürzt":

```markdown
| Gelände über Gleis | the drawn ground over a ground track's seat, two samples in a row or more (#2503; raised and hidden samples left out) | 0.3 m at the centre line, 0.5 m at a sleeper end |
```

- [ ] **Step 2: README, new section** before "## Zebra crossings (#1902)":

```markdown
## Ground beside the rail tracks

A track's seat is the raw terrain smoothed along the track, so where the 4 m grid climbs beside it the ground stood over the rails
(#2503, `js/zuerich-rail-bed.js`). There the grid points are **lowered**: a strip 3 m either side of the centre line at the seat, then
a 1:1 bank. Streets keep their ground, and so does a higher track beside a lower one. The hill over a rail
tunnel stays high enough to be drawn. Nine places are left where a street or a higher track holds the ground; the patrol lists them as *Gelände über Gleis*.

**`data/rail-bed.json` is baked** for the same reason as the portals: `node poc/webgpu-zuerich/tools/rail-bed.mjs` after every re-tile
and after re-baking the portals. `tests/poc-zuerich-rail-bed-data.test.mjs` turns red when it is stale. Without the file the ground stays
as it was.
```

- [ ] **Step 3: Changelog.** First entry under `[Unreleased]` / `### Fixed`, with the time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<date time>` Die **Gleise** liegen jetzt frei: an **Tunnelportalen** und an Hängen deckt das Gelände Schwellen und Schienen nicht mehr zu. Die **Patrouille** meldet Stellen, an denen der Boden noch über dem Gleis steht.
  - en: The **rail tracks** now lie clear: at **tunnel portals** and on hillsides the ground no longer covers sleepers and rails. The **patrol** reports places where the ground still stands over a track.
```

- [ ] **Step 4: Commit.** `git commit -m "docs(poc): Zürich rail bed and patrol check (#2503)"` and push.

### Task 5: Full node run and hand-over

**Files:** none (verification only)

- [ ] **Step 1: Run** `node --test tests/poc-zuerich*.test.mjs` in the foreground with a timeout of 600 s. Expected: 0 failures.
- [ ] **Step 2: PR body.** Give the findings before and after (79, 9), the residue table of the spec, and this look check for a person on the GPU browser: portals 4 (x -1429, z -1038) and 19 (x 398, z 481), tracks visible up to the mouth, no gap behind the closing walls (also portals 9, 22, 23); the ballast banks of tracks whose ground was lowered (x -1428, z -1028 and x -797, z -847); houses beside lowered ground; the residue at track 663 (x -1818, z -404). Say that nothing was rendered in the pipeline.
