# Gemeindehaus Glass Storey Implementation Plan (#2570)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The annex of the Gemeindehaus Sisseln shows a glass top storey on all sides and a round coat-of-arms relief.

**Architecture:** Two optional keys in the landmark's `facade:` block, `glassBand` and `relief`. `landmarkfacade.js` (pure) turns them into quads in the existing `frame` and `glass` buffers and a new `relief` buffer. `game.js` adds one mesh for the relief.

**Tech Stack:** vanilla ES modules, three.js, canvas textures, `node --test`, pytest with Playwright.

**Spec:** `docs/superpowers/specs/2026-12-23-gemeindehaus-glass-storey-design.md`

## Global Constraints

- No change to the GLB files, `landmarks.lock.json`, `landmarkwalls.js`, colliders, `version.js` or `.github/workflows/`. No photos, no new package.
- `docs/superpowers/plans/2026-12-23-sisseln-landmark-facades.md` describes code that was replaced by PR#2560. Do not use its names.
- Never call `rr()` or `rnd()` for the new texture: they are seeded and would shift the world.
- `landmarks.yaml` and `assets/landmarks/index.json` carry the same `facade` block. `fetch_landmarks.py` cannot run in the pipeline; edit both by hand.
- Do not fix the sloping wall edges at the joint or loosen `TOL.stand`: that would move other landmarks' windows.
- Pipeline agents write the browser test but do not run it (AGENT-NOTES.md, "No SwiftShader"). Say so in the PR body.
- The code below was not run when the plan was written; only the wall measurements and window counts were.

## Review Focus

- Windows go only where the band or the relief covers them. The old part of `n0` keeps its windows.
- The other landmarks' facades stay the same, vertex for vertex.

### Task 1: Glass band and relief in the pure module

**Files:** `landmarkfacade.js`, `tests/landmarkfacade.test.mjs`

**Interfaces:**
- Consumes: `topAt`, `resolveSpec`, `layoutWall`, `frameOf`, `flatRect`, `hexToRgb`, `ATLAS_CELLS`, `LAYOUT` (all existing).
- Produces: `glassBands(walls, cfg)` -> `[{ wall, u0, u1, y0, y1 }]`, `paneCount(band, pitch)` -> number. `buildFacade` also returns `glassPanes` (number) and `bufs.relief`.

- [ ] **Step 1: Write the failing tests.** Add `glassBands` and `paneCount` to the import from `../landmarkfacade.js` and append:

```js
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
```

- [ ] **Step 2:** Run `node --test tests/landmarkfacade.test.mjs`. Expected: FAIL, `glassBands` is not exported.
- [ ] **Step 3: Implement.** Extend the data comment at the top of `landmarkfacade.js`, after the `walls {` line:

```js
//   glassBand { drop, h, pitch, frame, spans { s0: [from, to] }, back { from [wall, u], to [wall, u], h } }  (#2570: a glazed storey hung from the roof edge)
//   relief { wall, u, y, d }  (#2570: a round coat of arms, u and y of its centre in metres, y above the ground)
```

Add before the comment of `buildFacade`:

```js
// ---- #2570: a glazed top storey and a round relief

const wallName = (wall) => wall.compass + wall.idx;

function wallNamed(walls, name) {
  const wall = walls.find(w => wallName(w) === name);
  if (!wall) throw new Error(`facade names wall ${name}, the model has ${walls.map(wallName).join(' ')}`);
  return wall;
}

// the roof edge over u0..u1: the highest point, because an edge read off the model slopes down towards a lower neighbour
function roofEdge(wall, u0, u1) {
  return Math.max(topAt(wall, u0), topAt(wall, u1), ...wall.edge.filter(([u]) => u >= u0 && u <= u1).map(([, y]) => y));
}

function pointOn(wall, u) { return [wall.a[0] + wall.t[0] * u, wall.a[1] + wall.t[1] * u]; }

// the side of the glazed block that outerWalls leaves out because a neighbour stands against it: from corner to corner,
// left to right seen from outside
function backBand(walls, { back, drop }) {
  const [fromName, fromU] = back.from, [toName, toU] = back.to, first = wallNamed(walls, fromName);
  const a = pointOn(first, fromU), b = pointOn(wallNamed(walls, toName), toU), len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const t = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], y1 = roofEdge(first, 0, fromU) - drop;
  return { wall: { a, b, t, n: [-t[1], t[0]], len }, u0: 0, u1: len, y0: y1 - back.h, y1 };
}

// the stretches of glass of a facade.glassBand: [{ wall, u0, u1, y0, y1 }]
export function glassBands(walls, cfg) {
  if (!cfg) return [];
  const bands = Object.entries(cfg.spans).map(([name, [u0, u1]]) => {
    const wall = wallNamed(walls, name), y1 = roofEdge(wall, u0, u1) - cfg.drop;
    return { wall, u0, u1, y0: y1 - cfg.h, y1 };
  });
  return cfg.back ? [...bands, backBand(walls, cfg)] : bands;
}

export function paneCount(band, pitch) { return Math.max(1, Math.round((band.u1 - band.u0) / pitch)); }

// one stretch of glass: panes side by side, a rail above and below, a slim post at every joint
export function bandQuads(band, cfg, bufs) {
  const f = frameOf(band.wall), { u0, u1, y0, y1 } = band, rail = 0.14, half = 0.035, n = paneCount(band, cfg.pitch), step = (u1 - u0) / n;
  const glass = LAYOUT.lift + 0.02, front = glass + 0.03, fc = hexToRgb(cfg.frame), cw = 1 / ATLAS_CELLS.count, cell = ATLAS_CELLS[1];
  for (let i = 0; i < n; i++) flatRect(f, bufs.glass, u0 + i * step, u0 + (i + 1) * step, y0 + rail, y1 - rail, glass, [cell * cw, 0, (cell + 1) * cw, 1], [1, 1, 1]);
  for (const [b0, b1] of [[y0, y0 + rail], [y1 - rail, y1]]) flatRect(f, bufs.frame, u0, u1, b0, b1, front, [0, 0, 1, 1], fc);
  for (let i = 0; i <= n; i++) {
    const u = Math.min(u1 - half, Math.max(u0 + half, u0 + i * step));
    flatRect(f, bufs.frame, u - half, u + half, y0 + rail, y1 - rail, front, [0, 0, 1, 1], fc);
  }
}

function reliefRect(relief, floor0) {
  const r = relief.d / 2;
  return { u0: relief.u - r, u1: relief.u + r, y0: floor0 + relief.y - r, y1: floor0 + relief.y + r };
}

const covers = (area, win) => win.u0 < area.u1 && win.u1 > area.u0 && win.y0 < area.y1 && win.y1 > area.y0;
```

Then replace `buildFacade` with:

```js
export function buildFacade(walls, facade, wallRgb, groundAt) {
  const bufs = { clad: newBuf(), frame: newBuf(), glass: newBuf(), sign: newBuf(), relief: newBuf() }, windows = [], doors = [];
  const bands = glassBands(walls, facade.glassBand), reliefWall = facade.relief ? wallNamed(walls, facade.relief.wall) : null;
  for (const wall of walls) {
    const spec = resolveSpec(facade, wall.compass, wall.idx), g = [0, 0.5, 1].map(s => groundAt(wall.a[0] + wall.t[0] * wall.len * s, wall.a[1] + wall.t[1] * wall.len * s));
    const floor0 = Math.max(...g), covered = bands.filter(b => b.wall === wall);
    if (spec.style === 'battens') cladWall(wall, bufs.clad, wallRgb.map(c => Math.min(1, c * LAYOUT.cladLift)), Math.min(...g) - 0.2);
    if (wall === reliefWall) {
      const r = reliefRect(facade.relief, floor0);
      covered.push(r);
      flatRect(frameOf(wall), bufs.relief, r.u0, r.u1, r.y0, r.y1, LAYOUT.lift + 0.05, [0, 0, 1, 1], [1, 1, 1]);
    }
    const laid = layoutWall(wall, spec, floor0), ds = laid.doors, ws = laid.windows.filter(win => !covered.some(area => covers(area, win)));
    ws.forEach(win => { windowQuads(wall, win, spec, bufs); if (spec.shutters && (win.col + win.row) % 3 === 0) shutterQuad(wall, win, spec.shutters, bufs); });
    ds.forEach(door => { doorQuads(wall, door, bufs); if (door.sign) signQuad(wall, door, bufs); });
    windows.push(...ws.map(win => ({ ...win, compass: wall.compass }))); doors.push(...ds.map(door => ({ ...door, compass: wall.compass })));
  }
  for (const band of bands) bandQuads(band, facade.glassBand, bufs);
  return { bufs, windows, doors, glassPanes: bands.reduce((sum, b) => sum + paneCount(b, facade.glassBand.pitch), 0) };
}
```

Update the comment above it: the buffers are now `clad, frame, glass, sign, relief`.

- [ ] **Step 4:** Run `node --test tests/landmarkfacade.test.mjs`. Expected: PASS, old tests included.
- [ ] **Step 5:** Commit `feat(world): glass band and round relief for landmark facades`.

### Task 2: Relief texture and mesh

**Files:** `infoboardart.js`, `landmarkfacadetex.js`, `game.js`, `tests/landmarkfacade.test.mjs`

**Interfaces:**
- Consumes: `bufs.relief` and `glassPanes` from Task 1.
- Produces: `drawArms(g, x, y, w, h)` exported from `infoboardart.js`; `RELIEF_SIZE` and `drawRelief(g, w, h)` from `landmarkfacadetex.js`; mesh `<id>-relief`; `window.__mm.landmarkFacade(id).glassPanes`.

- [ ] **Step 1: Write the failing test** in `tests/landmarkfacade.test.mjs`, with `import { drawRelief, RELIEF_SIZE } from '../landmarkfacadetex.js';` at the top:

```js
test('drawRelief_fillsADiscAndTheGreenShield', () => {
  const fills = [], g = new Proxy({}, { get: (o, k) => k in o ? o[k] : k === 'fill' ? () => fills.push(o.fillStyle) : () => {}, set: (o, k, v) => { o[k] = v; return true; } });
  drawRelief(g, ...RELIEF_SIZE);
  assert.equal(fills[0], '#cbc7bf', 'the stone disc first');
  assert.ok(fills.includes('#0f9a47'), 'the green of the Sisseln arms');
});
```

- [ ] **Step 2:** Run `node --test tests/landmarkfacade.test.mjs`. Expected: FAIL, `drawRelief` is not exported.
- [ ] **Step 3: Implement.** In `infoboardart.js` change `function drawArms(` to `export function drawArms(`. In `landmarkfacadetex.js` add `import { drawArms } from './infoboardart.js';` and at the end:

```js
// #2570: the round coat of arms on a wall: a stone disc with a shaded rim and the Sisseln arms, transparent outside the disc
export const RELIEF_SIZE = [256, 256];
export function drawRelief(g, w, h) {
  const r = w / 2;
  g.clearRect(0, 0, w, h);
  g.beginPath(); g.arc(r, h / 2, r - 2, 0, Math.PI * 2); g.fillStyle = '#cbc7bf'; g.fill();
  g.beginPath(); g.arc(r, h / 2, r - 9, 0, Math.PI * 2); g.strokeStyle = '#8f8b84'; g.lineWidth = 6; g.stroke();
  drawArms(g, w * 0.27, h * 0.24, w * 0.46, h * 0.52);
}
```

In `game.js` add `RELIEF_SIZE` and `drawRelief` to the import from `./landmarkfacadetex.js`. After `signMat` add:

```js
function reliefMat(lm) {   // #2570: the round coat of arms
  return lm.facade.relief ? new THREE.MeshLambertMaterial({ map: makeTex(RELIEF_SIZE[0], RELIEF_SIZE[1], drawRelief, { alpha: true }), alphaTest: 0.5, vertexColors: true }) : null;
}
```

In `landmarkFacade` change the three places: `const { bufs, windows, doors, glassPanes } = buildFacade(`, add `, ['relief', reliefMat(lm)]` after `['sign', signMat(lm)]`, and `group.userData = { windows: windows.length, doors: doors.length, walls: walls.length, glassPanes, doorList: doors };`.

- [ ] **Step 4:** Run `node --test tests/*.test.mjs`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(world): coat-of-arms relief mesh on landmark facades`.

### Task 3: The Gemeindehaus data, its checks and the changelog

**Files:** `landmarks.yaml`, `assets/landmarks/index.json`, `.claude/skills/ch-landmarks/scripts/fetch_landmarks.py`, `tests/test_landmark_facade_data.py`, `tests/test_ch_landmarks.py`, `docs/07-brands-and-permissions.md`, `CHANGELOG.md`

**Interfaces:**
- Consumes: the `glassBand` and `relief` keys (Task 1), `glassPanes` and the `-relief` mesh (Task 2).

- [ ] **Step 1: Write the failing test** `tests/test_landmark_facade_data.py`:

```python
"""#2570: the facade blocks of landmarks.yaml and the shipped index.json say the same (index.json is edited by hand when no export runs)."""
import json
from pathlib import Path

import pytest

yaml = pytest.importorskip("yaml")
ROOT = Path(__file__).parents[1]


def _facades():
    config = yaml.safe_load((ROOT / "landmarks.yaml").read_text(encoding="utf-8"))["landmarks"]
    index = json.loads((ROOT / "assets" / "landmarks" / "index.json").read_text(encoding="utf-8"))["landmarks"]
    return {lm["id"]: lm.get("facade") for lm in config if lm["id"] in index}, {key: lm.get("facade") for key, lm in index.items()}


def test_facades_yaml_and_index_are_equal():
    config, index = _facades()
    assert config == {key: index[key] for key in config}


def test_gemeindehaus_has_a_glass_storey_and_a_relief():
    facade = _facades()[1]["gemeindehaus-sisseln"]
    assert set(facade["glassBand"]["spans"]) == {"s0", "w0", "n0"} and "back" in facade["glassBand"]
    assert facade["relief"]["d"] > 0
```

- [ ] **Step 2:** Run `python -m pytest tests/test_landmark_facade_data.py -q`. Expected: the second test FAILS with `KeyError: 'glassBand'`. (Skipped when PyYAML is missing.)
- [ ] **Step 3: Add the data.** In `landmarks.yaml`, `gemeindehaus-sisseln`, after the `w: {bay: 3.0}` line, at the indent of `walls:`:

```yaml
      glassBand:        # #2570: the glazed top storey of the 2018 annex (the west block); spans in m from the wall's left end, measured on the model
        drop: 0.45
        h: 2.4
        pitch: 1.5
        frame: "#3c4044"
        spans: {s0: [0, 17.7], w0: [0, 9.37], n0: [15.42, 33.16]}
        back: {from: [s0, 17.7], to: [n0, 15.42], h: 1.3}   # the east face, above the old building's eave
      relief: {wall: s0, u: 14.9, y: 4.7, d: 1.2}   # the round coat of arms
```

In `assets/landmarks/index.json`, in the same landmark's `facade`, after the closing brace of `walls` (add the comma), in the file's own `indent=2` format, one array element per line:

```json
{
  "glassBand": {
    "drop": 0.45, "h": 2.4, "pitch": 1.5, "frame": "#3c4044",
    "spans": { "s0": [0, 17.7], "w0": [0, 9.37], "n0": [15.42, 33.16] },
    "back": { "from": ["s0", 17.7], "to": ["n0", 15.42], "h": 1.3 }
  },
  "relief": { "wall": "s0", "u": 14.9, "y": 4.7, "d": 1.2 }
}
```

If the issue body's answers give another relief position, use those numbers in both files.

- [ ] **Step 4: Check the keys on export.** In `fetch_landmarks.py`, `facade_of`, before `return {"facade": fac}`:

```python
    for key, needed in (("glassBand", {"drop", "h", "pitch", "frame", "spans"}), ("relief", {"wall", "u", "y", "d"})):   # #2570
        if key in fac and not needed <= set(fac[key]):
            die(f"{lm['id']}: facade.{key} braucht {sorted(needed)}.")
```

Run `python3 -m py_compile .claude/skills/ch-landmarks/scripts/fetch_landmarks.py`. Expected: no output.

- [ ] **Step 5: Extend the browser test.** In `tests/test_ch_landmarks.py`, at the end of `test_school_quarter_facades_have_windows_doors_and_cladding`, outside the loop:

```python
    hall = out["gemeindehaus-sisseln"]   # #2570: the annex's glass storey (12 + 6 + 12 + 6 panes) and the coat of arms
    assert hall["glassPanes"] == 36, hall
    assert "gemeindehaus-sisseln-relief" in hall["meshes"], hall["meshes"]
```

- [ ] **Step 6: Permissions and changelog.** In `docs/07-brands-and-permissions.md`, row "Gemeindewappen Sisseln", replace `Not used yet` with `Info steles (#2126), relief on the Gemeindehaus (#2570), redrawn from the blazon`. In `CHANGELOG.md`, first entry under `## [Unreleased]` / `### Added`, time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<time>` Das **Gemeindehaus** in Sisseln hat jetzt sein **verglastes Obergeschoss** rund um den Neubau und das runde **Wappen** an der Fassade.
  - en: The **municipal building** in Sisseln now has its **glass top storey** all round the new part and the round **coat of arms** on the facade.
```

- [ ] **Step 7:** Run `python -m pytest tests/test_landmark_facade_data.py -q` and `node --test tests/*.test.mjs`. Expected: PASS.
- [ ] **Step 8:** Commit `feat(world): glass top storey and coat of arms on the Gemeindehaus Sisseln` and push.

### Task 4: World fingerprint

**Files:** `tests/world_fingerprint/hochrhein.json`, `tests/world_fingerprint/hochrhein-era.json`, `tests/world_fingerprint/hochrhein-future.json`

- [ ] **Step 1:** Open the draft PR. `tests/test_world_fingerprint.py` is red on the first CI run by design.
- [ ] **Step 2:** With a GPU browser, run the two recording passes from the test's docstring. In the pipeline, take the `got` values from the failing shard's log. In all three files, update `geo/Group:gemeindehaus-sisseln-facade/Mesh:gemeindehaus-sisseln-frame#0` and `...-glass#0`, and add `...-relief#0` after `...-glass#0`.
- [ ] **Step 3: Check.** No other key may differ. If one does, above all another landmark's facade, it is a bug in Task 1: fix it there, never record it.
- [ ] **Step 4:** Commit `test(world): fingerprint of the Gemeindehaus glass storey`.

## After merge (maintainer)

List these as open in the PR body.

- Compare the annex with the photos on the GPU browser: pane width, frame colour, band height, relief. Each correction is a number in `landmarks.yaml` and the same one in `index.json`.
- Render video 1 of #2554 again.
