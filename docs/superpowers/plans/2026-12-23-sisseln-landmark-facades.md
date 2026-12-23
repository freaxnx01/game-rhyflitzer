# Sisseln Landmark Facades Implementation Plan (#2558)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The five Sisseln landmarks show windows, a door and, on two of them, vertical wood battens.

**Architecture:** A pure module `landmarkfacade.js` reads the wall planes from a landmark's triangles and places whole windows and one door on them. The landmark loader in `game.js` draws them as one child mesh per landmark from one shared atlas. The style per building stands in `landmarks.yaml` and reaches the game through `assets/landmarks/index.json`.

**Tech Stack:** vanilla ES modules, three.js (already loaded), canvas textures, `node --test`, pytest with Playwright, Python 3.

**Spec:** `docs/superpowers/specs/2026-12-23-sisseln-landmark-facades-design.md`

## Global Constraints

- No photos, no new package, no change to the GLB files, `landmarks.lock.json`, `version.js` or `.github/workflows/`.
- One 512x256 atlas and one 128x128 batten texture, shared by all five buildings.
- Never call `rr()` or `rnd()` for the new textures: they are seeded and would shift later colours.
- The other three landmarks (`fridolinskapelle-sisseln`, `kirche-bruder-klaus-stein`, `reformierte-kirche-stein`) stay as they are.
- `door.at` is LV95 `[E, N]`. A landmark's geometry is in the landmark frame: world = geometry + `lm.offset`.
- Pipeline agents write the browser test but do not run it (AGENT-NOTES.md, "No SwiftShader"). Say so in the PR body.
- `fetch_landmarks.py` cannot run in the pipeline. Task 2 edits `index.json` with a small script instead.
- The placement code in Task 1 was run against the five real models when this plan was written. The painting code, the tests and the `game.js` edits were not run.
- PR body: `Closes #2558`, plus the "After merge" list at the end of this plan.

## Review Focus

- A window must never be cut by a gable, an eave, the ground or an annex, and never be buried in a wall. Pinned in Task 1.
- `landmarks.yaml` and `index.json` must say the same. Pinned in Task 2.
- The battens must run on across the triangles of one wall, and the roofs must stay plain. Pinned in Task 1.
- Only five new world fingerprint entries may appear; a changed old entry is a bug. Pinned in Task 5.

### Task 1: Pure module for walls, panels and battens

**Files:** `landmarkfacade.js`, `tests/landmarkfacade.test.mjs`

**Interfaces:**
- Consumes: `FACADE.minFace` and `fitTiles(len, tileW)` from `world.js`.
- Produces: `wallPlanes(pos)`, `onWall(wall, s, y)`, `wallPoint(wall, s, y, off)`, `facadePanels(pos, facade, groundAt)` → `[{ kind, wall, s0, s1, y0, y1 }]` with the door first (`[]` when the door finds no wall), `panelGeometry(panels)` → `{ position, normal, uv }`, `battenUv(pos)` → `Float32Array`, `drawFacadeAtlas(g)`, `drawBattens(g, w, h)`, `ATLAS`, `BATTEN_TILE`, `PLAIN_UV`, `PANEL_OFF`. In `facadePanels` the door is `{ kind, w, h, at: [x, z] }` in the geometry's own frame.

- [ ] **Step 1: Write the failing test** `tests/landmarkfacade.test.mjs`:

```js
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
```

- [ ] **Step 2:** Run `node --test tests/landmarkfacade.test.mjs`. Expected: FAIL, `landmarkfacade.js` not found.
- [ ] **Step 3: Create `landmarkfacade.js`:**

```js
// #2558: windows, doors and wood battens for the swissBUILDINGS3D landmarks (chlandmarks.js), which come as bare walls.
// Pure: no three.js, no DOM. Works in one frame, x east, y up, z south, metres. The style of each landmark stands in
// landmarks.yaml (facade:), the export writes it to assets/landmarks/index.json.
import { FACADE, fitTiles } from './world.js';

export const PLANE_TOL = 0.1;      // m a wall triangle's corner may lie off its wall's plane (the models carry slivers)
export const BATTEN_TILE = 1.6;    // m of wall one batten texture covers: 8 battens of 0.2 m
export const PLAIN_UV = [0.0625, 0.5];   // the middle of a batten: what is no wall (the roof) shows no joints
export const PANEL_OFF = 0.05;     // m a panel hangs in front of its wall
const EDGE = 0.25;                 // m of bare wall kept around every window
const CLEAR = 0.3;                 // m between a door and the next window

// the atlas cells of the panel kinds as [x, y, w, h] in pixels, y from the top
export const ATLAS = { w: 512, h: 256, cells: {
  sash: [4, 4, 120, 168], square: [132, 4, 160, 160], band: [4, 180, 288, 72], glassdoor: [300, 4, 96, 168], niche: [404, 4, 104, 168] } };

const AIR = 12;                    // m of open air a window needs in front of it

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

// the upright walls of a triangle soup (9 numbers per triangle): [{ n: [nx, nz], u: [ux, uz], d, tris: [[[s, y] x 3]], at: [offset of each triangle in pos], s0, s1 }].
// s runs along the wall, seen from outside from left to right. Largest triangles first, so slivers join a wall and never found one.
export function wallPlanes(pos) {
  const tris = [];
  for (let i = 0; i + 8 < pos.length; i += 9) {
    const p = [0, 3, 6].map((k) => [pos[i + k], pos[i + k + 1], pos[i + k + 2]]), a = sub(p[1], p[0]), b = sub(p[2], p[0]);
    const c = cross(a, b), len = Math.hypot(...c);
    if (len < 0.02 || Math.abs(c[1] / len) > 0.1) continue;
    const flat = Math.hypot(c[0], c[2]);
    tris.push({ p, i, area: len / 2, n: [c[0] / flat, c[2] / flat] });
  }
  tris.sort((a, b) => b.area - a.area);
  const walls = [];
  for (const t of tris) {
    let w = walls.find((q) => q.n[0] * t.n[0] + q.n[1] * t.n[1] > 0.95 && t.p.every((v) => Math.abs(v[0] * q.n[0] + v[2] * q.n[1] - q.d) <= PLANE_TOL));
    if (!w) walls.push(w = { n: t.n, u: [t.n[1], -t.n[0]], d: t.p[0][0] * t.n[0] + t.p[0][2] * t.n[1], tris: [], at: [], s0: Infinity, s1: -Infinity });
    const flat = t.p.map((v) => [v[0] * w.u[0] + v[2] * w.u[1], v[1]]);
    w.tris.push(flat); w.at.push(t.i);
    for (const [s] of flat) { w.s0 = Math.min(w.s0, s); w.s1 = Math.max(w.s1, s); }
  }
  return walls.filter((w) => w.s1 - w.s0 >= FACADE.minFace);
}

// is the point (s, y) of a wall on one of its triangles
export function onWall(wall, s, y) {
  return wall.tris.some(([a, b, c]) => {
    const e = (p, q) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (s - p[0]), x = e(a, b), v = e(b, c), w = e(c, a);
    return (x >= -1e-6 && v >= -1e-6 && w >= -1e-6) || (x <= 1e-6 && v <= 1e-6 && w <= 1e-6);
  });
}

// the world point of (s, y) on a wall, off metres in front of it
export function wallPoint(wall, s, y, off = 0) {
  const d = wall.d + off;
  return [wall.n[0] * d + wall.u[0] * s, y, wall.n[1] * d + wall.u[1] * s];
}

const rectOnWall = (wall, r) => [r.s0 - EDGE, (r.s0 + r.s1) / 2, r.s1 + EDGE].every((s) => [r.y0, (r.y0 + r.y1) / 2, r.y1 + EDGE].every((y) => onWall(wall, s, y)));
const overlaps = (a, b) => a.s0 < b.s1 + CLEAR && a.s1 > b.s0 - CLEAR && a.y0 < b.y1 + CLEAR && a.y1 > b.y0 - CLEAR;

// does the ray from p along the unit direction dir hit a triangle of the soup nearer than reach (Moeller-Trumbore)
function rayHits(pos, p, dir, reach) {
  for (let i = 0; i + 8 < pos.length; i += 9) {
    const a = [pos[i], pos[i + 1], pos[i + 2]], e1 = sub([pos[i + 3], pos[i + 4], pos[i + 5]], a), e2 = sub([pos[i + 6], pos[i + 7], pos[i + 8]], a);
    const h = cross(dir, e2), det = dot(e1, h); if (Math.abs(det) < 1e-9) continue;
    const s = sub(p, a), u = dot(s, h) / det; if (u < 0 || u > 1) continue;
    const q = cross(s, e1), v = dot(dir, q) / det; if (v < 0 || u + v > 1) continue;
    const t = dot(e2, q) / det; if (t > 0 && t < reach) return true;
  }
  return false;
}

// a window needs open air in front: none behind an annex or in a wall the next roof covers
function inOpenAir(pos, r) {
  return [r.s0, r.s1].every((s) => [r.y0, r.y1].every((y) => !rayHits(pos, wallPoint(r.wall, s, y, PANEL_OFF), [r.wall.n[0], 0, r.wall.n[1]], AIR)));
}

// the door of a landmark on the wall nearest to door.at ([x, z]), standing on the ground there
function doorPanel(walls, door, groundAt) {
  const [x, z] = door.at, hit = walls.map((wall) => ({ wall, s: x * wall.u[0] + z * wall.u[1], off: Math.abs(x * wall.n[0] + z * wall.n[1] - wall.d) }))
    .filter(({ wall, s }) => s - door.w / 2 >= wall.s0 && s + door.w / 2 <= wall.s1).sort((a, b) => a.off - b.off)[0];
  if (!hit || hit.off > 2) return null;
  const y0 = groundAt(...wallPoint(hit.wall, hit.s, 0, 0.3).filter((_, i) => i !== 1));
  return { kind: door.kind, wall: hit.wall, s0: hit.s - door.w / 2, s1: hit.s + door.w / 2, y0, y1: y0 + door.h };
}

// every panel of a landmark: the door first, then the windows, storey by storey. A window the ground, a gable, an eave or
// the door would cut is left out, never cut.
export function facadePanels(pos, facade, groundAt) {
  const walls = wallPlanes(pos), door = doorPanel(walls, facade.door, groundAt);
  if (!door) return [];
  const panels = [door];
  for (const wall of walls) for (const win of facade.windows) {
    const { n, tw } = fitTiles(wall.s1 - wall.s0, win.every);
    for (let k = 0; k < win.rows; k++) for (let i = 0; i < n; i++) {
      const mid = wall.s0 + (i + 0.5) * tw, y0 = door.y0 + k * facade.storey + win.sill;
      const r = { kind: win.kind, wall, s0: mid - win.w / 2, s1: mid + win.w / 2, y0, y1: y0 + win.h };
      const ground = Math.max(...[r.s0, r.s1].map((s) => { const [x, , z] = wallPoint(wall, s, 0, 0.3); return groundAt(x, z); }));
      if (y0 < ground + 0.2 || !rectOnWall(wall, r) || (wall === door.wall && overlaps(r, door)) || !inOpenAir(pos, r)) continue;
      panels.push(r);
    }
  }
  return panels;
}

// two triangles per panel: { position, normal, uv }, ready for a BufferGeometry
export function panelGeometry(panels) {
  const position = [], normal = [], uv = [];
  for (const p of panels) {
    const [cx, cy, cw, ch] = ATLAS.cells[p.kind], u0 = cx / ATLAS.w, u1 = (cx + cw) / ATLAS.w, v1 = 1 - cy / ATLAS.h, v0 = 1 - (cy + ch) / ATLAS.h;
    const q = [[p.s0, p.y0, u0, v0], [p.s1, p.y0, u1, v0], [p.s1, p.y1, u1, v1], [p.s0, p.y1, u0, v1]];
    for (const k of [0, 1, 2, 0, 2, 3]) { const [s, y, u, v] = q[k]; position.push(...wallPoint(p.wall, s, y, PANEL_OFF)); normal.push(p.wall.n[0], 0, p.wall.n[1]); uv.push(u, v); }
  }
  return { position, normal, uv };
}

// the texture coordinates of a batten-clad model, 2 per vertex. Along a wall they come from the wall's own plane, so the
// battens run on over every triangle of it; the roof and loose slivers keep PLAIN_UV.
export function battenUv(pos) {
  const uv = new Float32Array(pos.length / 3 * 2);
  for (let v = 0; v < uv.length; v += 2) { uv[v] = PLAIN_UV[0]; uv[v + 1] = PLAIN_UV[1]; }
  for (const wall of wallPlanes(pos)) wall.tris.forEach((tri, t) => tri.forEach(([s, y], k) => {
    const v = (wall.at[t] / 3 + k) * 2;
    uv[v] = (s - wall.s0) / BATTEN_TILE; uv[v + 1] = y / BATTEN_TILE;
  }));
  return uv;
}

const fill = (g, color, x, y, w, h) => { g.fillStyle = color; g.fillRect(x, y, w, h); };
// one pane: dark glass with a lighter patch of sky at the top
function pane(g, x, y, w, h) { fill(g, '#2b3844', x, y, w, h); fill(g, '#61798c', x, y, w, Math.round(h * 0.35)); }

const PAINT = {
  sash(g, x, y, w, h) {
    fill(g, '#f3f2ec', x, y, w, h);
    const half = (w - 24) / 2;
    for (const px of [x + 8, x + 16 + half]) { pane(g, px, y + 8, half, h - 30); fill(g, '#f3f2ec', px, y + 52, half, 5); }
    fill(g, '#b9b7b0', x, y + h - 12, w, 12);
  },
  square(g, x, y, w, h) { fill(g, '#3f4347', x, y, w, h); pane(g, x + 9, y + 9, w * 0.62, h - 18); pane(g, x + 17 + w * 0.62, y + 9, w * 0.38 - 26, h - 18); },
  band(g, x, y, w, h) { fill(g, '#565c61', x, y, w, h); for (let i = 0; i < 4; i++) pane(g, x + 5 + i * (w - 5) / 4, y + 5, (w - 5) / 4 - 5, h - 10); },
  glassdoor(g, x, y, w, h) {
    fill(g, '#4a4f54', x, y, w, h);
    for (const px of [x + 7, x + w / 2 + 3]) pane(g, px, y + 7, w / 2 - 10, h - 17);
    fill(g, '#d5d8da', x + w / 2 - 9, y + 80, 3, 34); fill(g, '#d5d8da', x + w / 2 + 6, y + 80, 3, 34);
  },
  niche(g, x, y, w, h) {   // the recess, painted flat: orange sides, a shaded ceiling, the glass door at the back
    fill(g, '#e5822a', x, y, w, h); fill(g, '#a9591a', x, y, w, 20); fill(g, '#c76c1f', x, y + 20, 16, h - 20);
    fill(g, '#8e8c87', x, y + h - 10, w, 10);
    PAINT.glassdoor(g, x + 26, y + 26, w - 40, h - 36);
  },
};

// the shared atlas of all panel kinds, on a canvas of ATLAS.w x ATLAS.h
export function drawFacadeAtlas(g) {
  fill(g, '#7d8082', 0, 0, ATLAS.w, ATLAS.h);
  for (const [kind, cell] of Object.entries(ATLAS.cells)) PAINT[kind](g, ...cell);
}

// eight upright battens with a shadow joint and a lit edge, near white: the wall colour tints them. Own random numbers,
// never the world's rr(), which would shift every later colour.
export function drawBattens(g, w, h) {
  let seed = 2558;
  const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const step = w / 8;
  for (let i = 0; i < 8; i++) {
    const v = i === 0 ? 250 : Math.round(225 + next() * 30);
    fill(g, `rgb(${v},${v},${v})`, i * step, 0, step, h);
    fill(g, '#ffffff', i * step + 3, 0, 1, h);
    fill(g, '#55524d', i * step, 0, 3, h);
  }
}
```

- [ ] **Step 4:** Run `node --test tests/landmarkfacade.test.mjs`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(world): place whole windows and doors on landmark walls`.

### Task 2: Facade style in landmarks.yaml, the export script and index.json

**Files:** `landmarks.yaml`, `assets/landmarks/index.json`, `chlandmarks.js`, `tests/chlandmarks.test.mjs`, `.claude/skills/ch-landmarks/scripts/fetch_landmarks.py`, `.claude/skills/ch-landmarks/SKILL.md`

**Interfaces:**
- Consumes: the panel kinds in `ATLAS.cells` (Task 1).
- Produces: every entry of `chLandmarksFor(...)` whose index entry has a `facade` carries it as `facade`, with `facade.door.at` converted from LV95 `[E, N]` to the landmark frame `[x, z]`.

- [ ] **Step 1: Write the failing tests** at the end of `tests/chlandmarks.test.mjs`:

```js
import { readFileSync } from 'node:fs';
import { ATLAS } from '../landmarkfacade.js';

const SCHOOL_IDS = ['gemeindehaus-sisseln', 'schulhaus-sisseln', 'neues-schulhaus-sisseln', 'turnhalle-sisseln', 'kindergarten-sisseln'];
const SHIPPED = JSON.parse(readFileSync(new URL('../assets/landmarks/index.json', import.meta.url)));

test('chLandmarksFor_facade_isPassedOnWithTheDoorInTheLandmarkFrame', () => {
  const facade = { storey: 3, windows: [], door: { kind: 'niche', w: 2, h: 2, at: [2641487.5, 1267149] } };
  const idx = { origin: LM, landmarks: { 'kindergarten-sisseln': { ...INDEX.landmarks['fridolinskapelle-sisseln'], facade }, 'schulhaus-sisseln': INDEX.landmarks['fridolinskapelle-sisseln'] } };
  const [kindergarten, school] = chLandmarksFor(idx, 'hochrhein', WORLD, 284);
  assert.deepEqual(kindergarten.facade.door.at, [1487.5, -149]);
  assert.equal(kindergarten.facade.storey, 3);
  assert.deepEqual(facade.door.at, [2641487.5, 1267149], 'the index entry itself is not changed');
  assert.equal('facade' in school, false);
});

test('facades_shippedIndex_onlyTheSchoolQuarterAndTheWoodOnTwo', () => {
  const withFacade = Object.entries(SHIPPED.landmarks).filter(([, lm]) => lm.facade);
  assert.deepEqual(withFacade.map(([id]) => id).sort(), [...SCHOOL_IDS].sort());
  assert.deepEqual(withFacade.filter(([, lm]) => lm.facade.siding === 'battens').map(([id]) => id).sort(), ['kindergarten-sisseln', 'neues-schulhaus-sisseln']);
  for (const [id, { facade }] of withFacade) for (const p of [...facade.windows, facade.door]) assert.ok(ATLAS.cells[p.kind], `${id}: ${p.kind}`);
});

test('facades_landmarksYamlAndIndex_sayTheSame', () => {
  const yaml = readFileSync(new URL('../landmarks.yaml', import.meta.url), 'utf8');
  for (const id of SCHOOL_IDS) {
    const entry = yaml.split(/\n {2}- id: /).find((block) => block.startsWith(`${id}\n`)), line = entry.match(/\n {4}facade: (\{.*\})/);
    assert.ok(line, `${id} has no facade line`);
    assert.deepEqual(JSON.parse(line[1]), SHIPPED.landmarks[id].facade, id);
  }
});
```

- [ ] **Step 2:** Run `node --test tests/chlandmarks.test.mjs`. Expected: the three new tests FAIL, the old ones PASS.
- [ ] **Step 3: Add one `facade:` line per building to `landmarks.yaml`**, directly under its `roof:` line, indented by four spaces. Each is one line of JSON.

```yaml
    # gemeindehaus-sisseln
    facade: {"storey": 3, "windows": [{"kind": "sash", "w": 1.2, "h": 1.5, "sill": 0.9, "every": 2.6, "rows": 3}], "door": {"kind": "glassdoor", "w": 1.8, "h": 2.4, "at": [2641487.35, 1267206.08]}}
    # schulhaus-sisseln
    facade: {"storey": 3, "windows": [{"kind": "sash", "w": 1.2, "h": 1.5, "sill": 0.9, "every": 2.4, "rows": 3}], "door": {"kind": "glassdoor", "w": 1.8, "h": 2.4, "at": [2641428.55, 1267197.08]}}
    # neues-schulhaus-sisseln
    facade: {"storey": 3.3, "siding": "battens", "windows": [{"kind": "square", "w": 2, "h": 2, "sill": 0.7, "every": 3.4, "rows": 2}], "door": {"kind": "glassdoor", "w": 2, "h": 2.4, "at": [2641429.35, 1267165.58]}}
    # turnhalle-sisseln
    facade: {"storey": 3, "windows": [{"kind": "band", "w": 3.6, "h": 1, "sill": 5.2, "every": 4, "rows": 1}, {"kind": "band", "w": 2.8, "h": 0.8, "sill": 1.7, "every": 4, "rows": 1}], "door": {"kind": "glassdoor", "w": 2, "h": 2.4, "at": [2641457.85, 1267174.08]}}
    # kindergarten-sisseln
    facade: {"storey": 3.3, "siding": "battens", "windows": [{"kind": "square", "w": 2.2, "h": 2.2, "sill": 0.5, "every": 6.5, "rows": 1}], "door": {"kind": "niche", "w": 2.6, "h": 2.6, "at": [2641487.55, 1267149.08]}}
```

The `# <id>` lines above only say where each line goes; do not copy them.

- [ ] **Step 4: Let the export script carry the key.** In `fetch_landmarks.py`, add after `colors_of`:

```python
PANEL_KINDS = {"sash", "square", "band", "glassdoor", "niche"}   # die Zellen von ATLAS in landmarkfacade.js


def facade_of(lm: dict) -> dict:
    """#2558: optional facade style of a landmark, checked and passed on as it stands."""
    if "facade" not in lm:
        return {}
    f = lm["facade"]
    try:
        ok = f["storey"] > 0 and f.get("siding", "battens") == "battens" and len(f["door"]["at"]) == 2
        ok = ok and all(p["kind"] in PANEL_KINDS and p["w"] > 0 and p["h"] > 0 for p in [*f["windows"], f["door"]])
        ok = ok and all(w["every"] >= w["w"] and w["rows"] >= 1 and w["sill"] >= 0 for w in f["windows"])
    except (KeyError, TypeError):
        ok = False
    if not ok:
        die(f"{lm['id']}: facade ist unvollständig oder hat falsche Werte.")
    return {"facade": f}
```

and in the `index["landmarks"][lm["id"]] = {` block, below `**colors_of(lm),`, add `**facade_of(lm),`. Run `python3 -m py_compile .claude/skills/ch-landmarks/scripts/fetch_landmarks.py`. Expected: no output.

- [ ] **Step 5: Bring the five facades into `index.json`** without an export, in the format the script writes:

```bash
python3 - <<'PY'
import json, re
from pathlib import Path
index_path = Path("assets/landmarks/index.json")
index = json.loads(index_path.read_text(encoding="utf-8"))
for block in Path("landmarks.yaml").read_text(encoding="utf-8").split("\n  - id: ")[1:]:
    line = re.search(r"\n {4}facade: (\{.*\})", block)
    if line:
        index["landmarks"][block.split("\n")[0].strip()]["facade"] = json.loads(line[1])
index_path.write_text(json.dumps(index, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
PY
git diff --stat assets/landmarks/index.json
```

Expected: only added lines, apart from the comma after each `roof` value.

- [ ] **Step 6: Pass it on in `chlandmarks.js`.** Add above `chLandmarksFor`:

```js
// #2558: a landmark's facade style (landmarkfacade.js) with its door moved from LV95 [E, N] into the landmark frame [x, z]
function facadeIn(origin, facade) {
  const [e, n] = facade.door.at;
  return { ...facade, door: { ...facade.door, at: [e - origin.e, -(n - origin.n)] } };
}
```

and in the object `chLandmarksFor` returns, after the `roof` spread, add `...(lm.facade ? { facade: facadeIn(index.origin, lm.facade) } : {})`.

- [ ] **Step 7: Document it in `SKILL.md`**, as a new entry in the same list as "Normalen:":

```markdown
- **Fassade (#2558):** Fenster, Tür und Holzlattung stehen pro Landmark als `facade:` in `landmarks.yaml`, eine Zeile JSON (Schlüssel: Spec `2026-12-23-sisseln-landmark-facades-design.md`). `door.at` ist LV95. Wer nur den Stil ändert, muss nicht neu exportieren: dieselbe Zeile in `assets/landmarks/index.json` nachtragen; `tests/chlandmarks.test.mjs` vergleicht beide.
```

- [ ] **Step 8:** Run `node --test tests/chlandmarks.test.mjs`. Expected: PASS. Commit `feat(world): facade style per landmark in landmarks.yaml`.

### Task 3: Draw the facades in the game

**Files:** `game.js`

**Interfaces:**
- Consumes: Task 1's functions; `lm.facade` from Task 2; `makeTex`, `WV.heightAt`, `compileLooks` of `game.js`.
- Produces: `window.__mm.landmarkFacade(id)` → `null`, or `{ siding, kinds: { <kind>: count }, door: { x, y, z, nx, nz } }` in world coordinates. One mesh named `facade` under each group with panels.

- [ ] **Step 1: Import**, below the `chlandmarks.js` import (`game.js:38`):

```js
import { ATLAS, battenUv, drawBattens, drawFacadeAtlas, facadePanels, panelGeometry, wallPoint } from './landmarkfacade.js';   // #2558
```

- [ ] **Step 2: Add the helpers** directly above the comment `// #649: the swissBUILDINGS3D landmarks, untextured` (about `game.js:3406`):

```js
// #2558: windows, doors and wood battens on the landmarks that carry a facade style. Two small textures shared by all of
// them, painted on first use; the panels are one child mesh of the model, so 1952 and the fog treat them alike.
const LM_FACADE = { atlas: null, battens: null, material: null, built: new Map() };
function landmarkBattens() {
  LM_FACADE.battens ||= makeTex(128, 128, drawBattens);
  return LM_FACADE.battens;
}
function landmarkPanelMaterial() {
  LM_FACADE.atlas ||= makeTex(ATLAS.w, ATLAS.h, drawFacadeAtlas, { alpha: true });   // alpha: clamped, the atlas does not repeat
  return LM_FACADE.material ||= new THREE.MeshLambertMaterial({ map: LM_FACADE.atlas });
}
function addLandmarkFacade(lm, group, positions) {
  const { x, y, z } = lm.offset, panels = facadePanels(positions, lm.facade, (px, pz) => WV.heightAt(px + x, pz + z) - y);
  if (!panels.length) { console.warn(`landmark ${lm.id}: no wall found for its door, so it gets no facade`); return; }
  const data = panelGeometry(panels), g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(data.position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(data.normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(data.uv, 2));
  const mesh = new THREE.Mesh(g, landmarkPanelMaterial()); mesh.name = 'facade'; mesh.receiveShadow = true; group.add(mesh);
  const door = panels[0], at = wallPoint(door.wall, (door.s0 + door.s1) / 2, door.y0), kinds = {};
  for (const p of panels) kinds[p.kind] = (kinds[p.kind] || 0) + 1;
  LM_FACADE.built.set(lm.id, { siding: lm.facade.siding || null, kinds, door: { x: at[0] + x, y: at[1] + y, z: at[2] + z, nx: door.wall.n[0], nz: door.wall.n[1] } });
}
```

- [ ] **Step 3: Use them in the loader.** In the `for (const lm of CH_LM)` loop:
  - Before `gltf.scene.traverse(o => {` add `const positions = [], battens = lm.facade?.siding === 'battens';`
  - Replace the line that sets `o.material` with:

```js
        const map = battens ? landmarkBattens() : null;   // #2558: the wood walls; the roof keeps a plain spot of the texture
        if (battens) g.setAttribute('uv', new THREE.BufferAttribute(battenUv(g.attributes.position.array), 2));
        if (lm.facade) for (const v of g.attributes.position.array) positions.push(v);
        o.material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, map }); o.castShadow = o.receiveShadow = true;
```

  - After the traverse call's closing `});` add `if (lm.facade) addLandmarkFacade(lm, gltf.scene, positions);`
  - After the line that adds `gltf.scene` to the scene, add `if (lm.facade) compileLooks(gltf.scene);   // #2558: a textured material is its own program, so it compiles here and not at first sight`
  - `compileLooks` reads `LOOKS_READY`, declared below the loader (`game.js:4249`). That is safe: the loader awaits its imports first and no top-level `await` stands between the two.

- [ ] **Step 4: Add the hook** below `window.__mm.landmarkBox` (about `game.js:6658`):

```js
window.__mm.landmarkFacade = (id) => LM_FACADE.built.get(id) || null;   // #2558: what the facade of a landmark was built from
```

- [ ] **Step 5:** Run `node --check game.js` and `node --test tests/*.test.mjs`. Expected: no syntax error, all PASS (`tests/worldaccess.test.mjs` included: the new code asks `WV`, not `terrainH`). Commit `feat(world): windows, doors and wood battens on the Sisseln landmarks`.

### Task 4: Browser test on the real models

**Files:** `tests/test_ch_landmarks.py`

**Interfaces:** Consumes: `__mm.landmarkFacade(id)` (Task 3), `SCHOOL` and `open_world` of the file.

- [ ] **Step 1: Add the test** below `test_school_quarter_models_stand_on_their_footprints_and_terrain`:

```python
FACADES = {   # #2558: id -> (siding, window kind, fewest and most windows, door kind, the door wall's outward normal roughly)
    "schulhaus-sisseln": (None, "sash", 80, 100, "glassdoor", (1, 0)),
    "neues-schulhaus-sisseln": ("battens", "square", 45, 62, "glassdoor", (0, -1)),
    "kindergarten-sisseln": ("battens", "square", 8, 13, "niche", (-1, 0)),
    "turnhalle-sisseln": (None, "band", 38, 56, "glassdoor", (-1, 0)),
    "gemeindehaus-sisseln": (None, "sash", 70, 95, "glassdoor", (0, 1))}


@needs_world
def test_school_quarter_has_windows_doors_and_wood_battens(server):
    """#2558: each building of the school quarter has its kind of windows and one door that stands on the ground on the right wall; the chapel and the churches stay bare."""
    with sync_playwright() as p:
        b, page = open_world(p, server)
        try:
            page.wait_for_function(f"() => {list(FACADES)}.every(id => (window.__mm.counts.chLandmarks?.placed || []).includes(id))", timeout=120000)
            built = {lm: page.evaluate(f"() => window.__mm.landmarkFacade('{lm}')") for lm in [*FACADES, CHAPEL]}
            ground = {lm: page.evaluate(f"() => window.__mm.ground({built[lm]['door']['x']}, {built[lm]['door']['z']})") for lm in FACADES if built[lm]}
        finally:
            b.close()
    assert built.pop(CHAPEL) is None
    for lm, (siding, window, fewest, most, door, (nx, nz)) in FACADES.items():
        f = built[lm]
        assert f, f"{lm} has no facade"
        assert f["siding"] == siding, (lm, f)
        assert set(f["kinds"]) == {window, door} and f["kinds"][door] == 1, (lm, f)
        assert fewest <= f["kinds"][window] <= most, (lm, f)
        assert f["door"]["nx"] * nx + f["door"]["nz"] * nz > 0.9, (lm, f)
        assert abs(f["door"]["y"] - ground[lm]) < 0.5, (lm, f, ground[lm])
```

- [ ] **Step 2:** Do not run it in the pipeline. Run `python3 -m py_compile tests/test_ch_landmarks.py` (expected: no output). The PR's `Tests` workflow runs it on the GPU runners.
- [ ] **Step 3:** Commit `test(world): browser test for the Sisseln landmark facades`.

### Task 5: Changelog and world fingerprint

**Files:** `CHANGELOG.md`, `tests/world_fingerprint/hochrhein.json`, `tests/world_fingerprint/hochrhein-era.json`, `tests/world_fingerprint/hochrhein-future.json`

- [ ] **Step 1: Changelog.** Add as the first entry under `## [Unreleased]` / `### Added`, with the output of `TZ=Europe/Zurich date '+%F %H:%M'` as the time:

```markdown
- `<time>` Das **Schulhaus**, die Primarschule, die Turnhalle, der Kindergarten und das Gemeindehaus in Sisseln haben jetzt **Fenster und Türen**; Primarschule und Kindergarten zeigen ihre senkrechte **Holzlattung**.
  - en: The **school**, the primary school, the gym, the kindergarten and the municipal building in Sisseln now have **windows and doors**; the primary school and the kindergarten show their vertical **wood battens**.
```

- [ ] **Step 2: Commit, push and open the draft PR.** `tests/test_world_fingerprint.py` is red on the first CI run by design: five meshes are new.
- [ ] **Step 3: Record the five new entries.** With a GPU browser, run the two recording passes from the test's docstring. In the pipeline, take the values from the failing shard's log. It prints `geo/Group:<id>/Mesh:facade#0: got [...] want "<missing>"` for each of the five buildings. Add these five lines with the `got` values to the `values` of all three files, each after that building's existing `geo/Group:<id>/Mesh:ID_...` line.
- [ ] **Step 4: Check.** The log must name no other key than those five. An existing key that changed, above all a `geo/Group:<id>/Mesh:ID_...` one, is a bug in Task 3: fix it there and never record it. Expected on the next CI run: PASS.
- [ ] **Step 5:** Commit `test(world): fingerprint entries for the Sisseln landmark facades`.

## After merge (maintainer)

These need the GPU browser or the maintainer's photos. List them as open in the PR body.

- Look at each building from the school yard and compare it with the photos: window count and size, batten width, and the door side, above all at the Kindergarten. Each correction is one line in `landmarks.yaml` and the same line in `index.json`.
- Render video 1 of #2554 after this merge, so it shows the new facades.
