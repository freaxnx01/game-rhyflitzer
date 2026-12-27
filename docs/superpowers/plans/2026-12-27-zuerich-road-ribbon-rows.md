# Zürich Road Ribbon Rows Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Zürich's ground roads follow the terrain across their width, so no ground shows through the middle of the carriageway.

**Architecture:** `roadRibbon` learns an optional number of strips across; without it, it returns what it returns today. The roads stage asks for a row at least every 3 m on ground roads and lifts the ribbon in chunks, so a long wide road still fits the build-step budget. Markings and rails are cut to the ribbon's triangles and need no change.

**Tech Stack:** Vanilla ES modules, `node --test`. three.js is not installed in node.

**Spec:** `docs/superpowers/specs/2026-12-27-zuerich-road-ribbon-rows-design.md`

## Global Constraints

- Only `poc/webgpu-zuerich/` and its tests change. No new dependency, no data re-bake.
- Rows at least every **3 m** across, evenly spaced: `ceil(width / 3)` strips, at least 1.
- Ground roads only. Bridge ribbons and paved bridge areas stay as they are.
- `roadRibbon(pts, width)` without a third argument returns exactly today's arrays: the streams, `zuerich-patrol-checks.js` and `zuerich-road-gap.js` read six position values per cross-section.
- The ribbon's edges and `ROAD_LIFT` (0.06 m) do not change.
- One `spend('sample', n)` report is at most one step (1500 samples).
- Do not touch `zuerich-tile-mesh.js`: PR#2738 changes `roadGroundOf` there, and this work runs with either version.
- Never edit an existing test to make it pass.
- No browser runs in the pipeline (`AGENT-NOTES.md`, "No SwiftShader"). The node tests are the gate here; the PR's `Tests` workflow runs the browser tests.

## Review Focus

- A road of exactly 3, 6 or 9 m must not get an extra row from float rounding (Task 1).
- A repeated point or a single-point road must still give an empty or clean ribbon with strips (Task 1).
- Two tiles' ribbons must meet at the cut in every row, not only at the edges (Task 2).
- A long wide road must not fill more than one build step in one go (Task 2).
- A bridge deck must not get rows it does not need (Task 2).

---

### Task 1: Rows across in `roadRibbon`

**Files:** `poc/webgpu-zuerich/js/zuerich-geom.js`, `tests/poc-zuerich-road-ribbon.test.mjs`

**Interfaces:**
- Produces: `ribbonStrips(width: number) -> number` and `roadRibbon(pts, width, strips = 1) -> { positions, uvs, indices }`, both exported from `zuerich-geom.js`. Each cross-section has `strips + 1` vertices, from the `+normal` edge to the `-normal` edge.

- [ ] **Step 1: Write the failing tests**

Create `tests/poc-zuerich-road-ribbon.test.mjs`:

```js
// #2741: a road ribbon with vertices only at its edges is a chord across the road, so crowned ground shows through its middle.
// Rows of vertices at least every 3 m across keep it on the ground.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roadRibbon, ribbonStrips } from '../poc/webgpu-zuerich/js/zuerich-geom.js';

test('ribbonStrips_width_isARowAtLeastEvery3m', () => {
  const widths = [2.5, 3, 4, 5.5, 6, 7, 9, 11.1, 14];
  assert.deepEqual(widths.map(ribbonStrips), [1, 1, 2, 2, 2, 3, 3, 4, 5]);
});

test('roadRibbon_withStrips_spacesTheRowsEvenlyAcross', () => {
  const { positions, uvs, indices } = roadRibbon([[0, 0], [2, 0]], 9, 3);
  const z = Array.from({ length: 8 }, (_, v) => positions[v * 3 + 2]);
  assert.deepEqual(z, [4.5, 1.5, -1.5, -4.5, 4.5, 1.5, -1.5, -4.5]);
  const u = Array.from({ length: 8 }, (_, v) => uvs[v * 2]);
  u.forEach((value, v) => assert.ok(Math.abs(value - (v % 4) / 3) < 1e-6, `u ${value} at vertex ${v}`));
  assert.equal(indices.length, 3 * 6);
});

test('roadRibbon_withStrips_everyTriangleFacesUpAndTheAreaIsTheRoads', () => {
  const { positions: p, indices } = roadRibbon([[0, 0], [10, 0], [20, 0]], 11, 4);
  let area = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => indices[t + k] * 3);
    const up = (p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2]);
    assert.ok(up > 0, `triangle ${t / 3} faces down`);
    area += up / 2;
  }
  assert.ok(Math.abs(area - 220) < 1e-3, `area ${area}`);
});

test('roadRibbon_withoutStrips_isTheTwoRowRibbon', () => {
  const pts = [[0, 0], [5, 1], [9, 4]];
  assert.deepEqual(roadRibbon(pts, 11), roadRibbon(pts, 11, 1));
  assert.equal(roadRibbon([[0, 0], [2, 0]], 11).positions.length, 4 * 3);
});

test('roadRibbon_withStrips_degenerateLines_stayClean', () => {
  assert.equal(roadRibbon([[0, 0]], 11, 4).positions.length, 0);
  const repeated = roadRibbon([[0, 0], [0, 0], [2, 0]], 11, 4);
  assert.equal(repeated.positions.length, 2 * 5 * 3);
  assert.ok(repeated.positions.every(Number.isFinite));
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/poc-zuerich-road-ribbon.test.mjs`
Expected: FAIL, `zuerich-geom.js` has no export `ribbonStrips`.

- [ ] **Step 3: Implement in `zuerich-geom.js`**

`const RIBBON_STRIP = 3` with a comment naming #2741; `ribbonStrips(width)` is `Math.max(1, Math.ceil(width / RIBBON_STRIP - 1e-9))`.

`roadRibbon(pts, width, strips = 1)`: vertex `k` (0 … `strips`) of a cross-section lies at `width / 2 - (width * k) / strips` along the normal, with `u = k / strips`. Between rows `i` and `i + 1`, with `a = i * (strips + 1) + k` and `b = a + strips + 1`, the triangles are `[a, b, a + 1]` and `[a + 1, b, b + 1]`: for one strip that is today's index order. Update the doc comment.

- [ ] **Step 4: Run the ribbon's own and existing tests**

Run: `node --test tests/poc-zuerich-road-ribbon.test.mjs tests/poc-zuerich-terrain.test.mjs tests/poc-zuerich-road-gap.test.mjs tests/poc-zuerich-patrol-checks.test.mjs`
Expected: PASS, no existing test edited.

- [ ] **Step 5: Commit**

```bash
git add poc/webgpu-zuerich/js/zuerich-geom.js tests/poc-zuerich-road-ribbon.test.mjs
git commit -m "feat(poc): road ribbons can carry rows of vertices across (#2741)"
```

### Task 2: Ground roads use the rows

**Files:** `poc/webgpu-zuerich/js/zuerich-roads.js`, `tests/poc-zuerich-road-ribbon.test.mjs`, `poc/webgpu-zuerich/README.md`, `poc/webgpu-zuerich/CHANGELOG.md`

**Interfaces:**
- Consumes: `ribbonStrips(width)` and `roadRibbon(pts, width, strips)` from Task 1.
- Produces: `roadSurface` and `roadSurfaceSteps` keep their signatures.

- [ ] **Step 1: Write the failing tests**

Append to `tests/poc-zuerich-road-ribbon.test.mjs` (move the imports to the top of the file):

```js
import { readFileSync } from 'node:fs';
import { heightAt } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import { roadSurface, roadSurfaceSteps } from '../poc/webgpu-zuerich/js/zuerich-roads.js';
import { STEP_WORK, stepTally, resetStepTally, startStep } from '../poc/webgpu-zuerich/js/zuerich-step-work.js';
import { createTiledWorld } from '../poc/webgpu-zuerich/js/zuerich-tiled-world.js';

const NO_BRIDGES = { areaFor: () => null, pieceFor: () => null };

// Points spread over every triangle of a plain surface, [x, y, z] each.
function* surfacePoints({ positions: p, indices }, n = 6) {
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => indices[t + k] * 3);
    for (let i = 0; i < n; i++) {
      for (let j = 0; i + j < n; j++) {
        const [u, v] = [(i + 1 / 3) / n, (j + 1 / 3) / n];
        yield [0, 1, 2].map((k) => p[a + k] * (1 - u - v) + p[b + k] * u + p[c + k] * v);
      }
    }
  }
}

test('roadSurface_wideRoadOverCrownedGround_noGroundShows', () => {
  // a crown along z = 0, falling 5 cm per metre to both sides, on the 4 m grid
  const hdr = { x0: -8, z0: -20, step: 4, w: 16, h: 11 };
  const data = Float32Array.from({ length: hdr.w * hdr.h }, (_, k) => 10 - 0.05 * Math.abs(hdr.z0 + Math.floor(k / hdr.w) * 4));
  const ground = (x, z) => heightAt({ hdr, data }, x, z);
  const surface = roadSurface([{ id: 1, w: 11, pts: [[0, 0], [40, 0]] }], ground, NO_BRIDGES);
  for (const [x, y, z] of surfacePoints(surface)) {
    assert.ok(ground(x, z) < y, `ground ${ground(x, z)} over the road ${y} at ${x}, ${z}`);
  }
});

test('roadSurface_twoPartsOfOneRoad_meetInEveryRow', () => {
  const ground = (x, z) => 0.02 * x * z;
  const ends = (pts) => {
    const { positions: p } = roadSurface([{ id: 1, w: 11, pts }], ground, NO_BRIDGES);
    return Array.from({ length: p.length / 3 }, (_, v) => p.slice(v * 3, v * 3 + 3)).filter(([x]) => x === 20);
  };
  const west = ends([[0, 0], [20, 0]]);
  assert.equal(west.length, 5);
  assert.deepEqual(west, ends([[20, 0], [40, 0]]));
});

test('roadSurface_bridge_keepsTwoRows', () => {
  const pts = [[0, 0], [2, 0]];
  const piece = { pts, prof: [[0, 5], [2, 5]] };   // the profile's form as profileY (world.js) reads it
  const { positions } = roadSurface([{ id: 1, w: 11, pts, bridge: true }], () => 0, { areaFor: () => null, pieceFor: () => piece });
  assert.equal(positions.length, 4 * 3);
});

test('roadSurfaceSteps_longWideRoad_staysInTheStepBudget', () => {
  let samples = 0;
  const steps = roadSurfaceSteps([{ id: 1, w: 14, pts: [[0, 0], [1200, 0]] }], () => { samples++; return 0; }, NO_BRIDGES);
  startStep();
  for (let done = false; !done;) {
    samples = 0;
    resetStepTally();
    done = steps.next().done;
    assert.ok(stepTally.largest <= 1, `one report of ${stepTally.largest} steps`);
    assert.ok(samples <= 2 * STEP_WORK.sample, `${samples} ground samples in one step`);
  }
});

// The reported spot on the committed data: the Stampfenbachstrasse (11.1 m) at the Wasserwerkstrasse. Measured on 2026-12-27:
// ground over 20.3 % of the ribbon with two rows (9.5 % with PR#2738's road bed), 1.3 % (0 %) with a row every 3 m.
test('roadSurface_stampfenbachstrasse_groundNoLongerShowsThrough', () => {
  const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
  const json = (name) => JSON.parse(readFileSync(new URL(name, DATA), 'utf8'));
  const view = createTiledWorld({
    index: json('index.json'), coarse: readFileSync(new URL('coarse.zth', DATA)), global: json('global.json'),
    tunnels: json('tunnels.json').tunnels, portals: json('portals.json').portals, cuttings: json('cuttings.json').cuttings,
    railBed: json('rail-bed.json').points, roadBed: json('road-bed.json').points
  });
  view.addTile('14_4', { json: json('tiles/14_4.json'), zth: readFileSync(new URL('tiles/14_4.zth', DATA)) });
  const roads = view.tile('14_4').data.roads.filter((road) => road.id === 529381446);
  const floorAt = (x, z) => view.cuttings.groundAt(x, z, view.heightAt);
  const ground = (x, z) => view.tunnels.roadFloorAt(x, z, floorAt(x, z) ?? view.heightAt(x, z));
  let [count, over] = [0, 0];
  for (const [x, y, z] of surfacePoints(roadSurface(roads, ground, NO_BRIDGES))) {
    // the tile's own ground beside the junction; a cutting's corridor has its terrain cut away
    if (Math.hypot(x + 75, z + 1136) > 60 || view.detailAt(x, z) === null || floorAt(x, z) !== null) continue;
    count++;
    if (view.heightAt(x, z) > y) over++;
  }
  assert.ok(count > 500, `${count} samples`);
  assert.ok(over / count <= 0.02, `ground shows through ${((100 * over) / count).toFixed(1)} % of the road`);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/poc-zuerich-road-ribbon.test.mjs`
Expected: `wideRoadOverCrownedGround`, `twoPartsOfOneRoad_meetInEveryRow` (2 rows, not 5) and `stampfenbachstrasse` FAIL. The bridge and the budget test pass already; they guard Step 3.

- [ ] **Step 3: Implement in `zuerich-roads.js`**

- `addRoad` becomes a generator, `addRoadSteps(surface, road, groundAt, bridges, lib)`, run with `yield*` from `roadSurfaceSteps`. The width stays `Math.max(road.w || 4, 2.5)`; strips are `1` for a bridge piece, else `ribbonStrips(width)`.
- `liftRibbon` becomes `liftRibbonSteps(ribbon, piece, groundAt)`: it lifts at most `LIFT_CHUNK = 500` vertices, reports them with `spend('sample', n)` and yields when that says so. It replaces the per-road `spend` in `roadSurfaceSteps`; a paved area still reports its vertices once.
- A half-lifted road is never in `surface`: append the ribbon after its lift.
- Update the comments that say a road is one unit of work.

- [ ] **Step 4: Run all node tests**

Run: `node --test tests/*.test.mjs`
Expected: PASS, no existing test edited. `buildTile_stepsAreShort` and `buildTile_roadRibbonEndsMeetAtEdge` are the ones to watch.

- [ ] **Step 5: README and changelog**

In `poc/webgpu-zuerich/README.md`:

- Checks paragraph: "road ribbons get a vertex every 2 m so they follow it" becomes "road ribbons get a cross-section every 2 m along and, on the ground, a row at least every 3 m across (#2741), so they follow it".
- Crossings paragraph: "The ribbon is a plane over each cross-section's edge samples, so over a dip it lies a chord above the ground (0.17 m at 269.4/445.0)" becomes "The ribbon is flat between its vertices (2 m along, at most 3 m across, #2741), so over a dip it can still lie a little above the ground".
- "Planned kinds" table, new last row: `| Boden durch Fahrbahn (`groundThroughRibbon`, proposed) | the drawn ground over the drawn road ribbon, sampled inside its triangles, cutting corridors and tubes left out | over 0.02 m in three sections in a row | #2741 (ribbons had vertices at their edges only: ground showed through the Stampfenbachstrasse) |`

In `poc/webgpu-zuerich/CHANGELOG.md`, first entry under `[Unreleased]` / `### Fixed`, with the time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<time>` Auf breiten **Strassen** schaut in der Mitte kaum noch **Boden** durch den Asphalt, zum Beispiel in der **Stampfenbachstrasse**: die Fahrbahn folgt dem Gelände jetzt auch quer.
  - en: On wide **streets** hardly any **ground** shows through the middle of the asphalt any more, for example in the **Stampfenbachstrasse**: the road now follows the terrain across its width too.
```

- [ ] **Step 6: Commit**

```bash
git add poc/webgpu-zuerich/js/zuerich-roads.js tests/poc-zuerich-road-ribbon.test.mjs poc/webgpu-zuerich/README.md poc/webgpu-zuerich/CHANGELOG.md
git commit -m "fix(poc): no ground shows through the middle of Zürich roads (#2741)"
```
