# Map Relief Layer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A toggleable relief layer on the minimap and the full map: hillshade plus 20 m and 100 m contour lines. It is cached and costs nothing per frame (#802).

**Architecture:** A new pure module `relief.js` turns a sampled height grid into a hillshade RGBA image and contour segments (marching squares). `game.js` builds both lazily from `meshH` the first time the relief is on. It paints them inside `paintScene` (the cached base layer), and the map's cache `flags` gets a relief bit.

**Tech Stack:** Vanilla ES modules, Canvas 2D, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-08-map-relief-layer-design.md`

## Global Constraints

- Buildless: no new dependency, no `package.json` change. `relief.js` is an ES module at the repo root, with no DOM.
- Constants: `cell: 10` m, `minor: 20` m, `major: 100` m, `sunAz: 315`, `sunAlt: 45` (degrees), `maxAlpha: 0.45`.
- The storage key is `'mm.mapRelief'`. It is off by default and on only when the stored value is `'1'`.
- Contour levels are metres above sea level: grid height plus `REAL.hdr.base`, or plus 0 without measured terrain.
- The relief is painted under water, buildings, roads and labels: straight after the `mapShade` blit in `paintScene`.
- Never compute the relief in `drawMap()` per frame. Only `paintScene`, which runs on a cache rebuild, draws it.
- Every UI string exists in `en` and `de` in `strings.js`. The German uses real umlauts.
- Game code lives in `game.js`, not `index.html` (AGENT-NOTES.md, #631).

## Review Focus

- **Flat region (no relief at all):** `contourSegments` returns no segments, and `reliefPixels` is fully transparent. Pinned in Task 1.
- **A level exactly at a grid height (ties):** a corner equal to the level counts as "not below", so no zero-length duplicate segments. Pinned in Task 1 (plane at an exact level).
- **Saddle cell:** it yields exactly 2 segments, not 1 or 3. Pinned in Task 1.
- **No measured terrain (`REAL` null, made-up world):** the relief still builds with base 0 and does not throw. Pinned by the debug hook check in Task 2.
- **Toggling while the full map is open:** the cache rebuilds once (the `flags` change), then stops rebuilding. Checked in Task 2 via `__mm.mapCrisp().rebuilds`.

---

### Task 1: `relief.js`, the pure relief math

**Files:**
- Create: `relief.js`
- Test: `tests/relief.test.mjs`

**Interfaces:**
- Produces:
  - `RELIEF`: a frozen object `{ cell: 10, minor: 20, major: 100, sunAz: 315, sunAlt: 45, maxAlpha: 0.45 }`
  - `RELIEF_STORE = 'mm.mapRelief'`
  - `reliefOnFrom(stored: string|null) -> boolean`: true only for `'1'`
  - `sampleGrid(heightAt: (x,z)=>number, x0, z0, x1, z1, cell) -> { x0, z0, cell, nx, nz, h: Float32Array }`. Row-major, `h[j*nx+i] = heightAt(x0+i*cell, z0+j*cell)`, with `nx = max(2, floor((x1-x0)/cell)+1)` and the same for `nz`.
  - `hillshade(grid, sunAz = RELIEF.sunAz, sunAlt = RELIEF.sunAlt) -> Float32Array` (length nx*nz, values in [−1, 1])
  - `reliefPixels(shade: Float32Array, maxAlpha = RELIEF.maxAlpha) -> Uint8ClampedArray` (RGBA, length 4·shade.length)
  - `contourLevels(min, max, step) -> number[]`: the multiples of `step` within [min, max], ascending
  - `contourSegments(grid, levels: number[], base = 0, major = RELIEF.major) -> Array<{ level, major: boolean, segs: Float32Array }>`. `segs` holds 4 floats per segment (x1, z1, x2, z2), in world metres. Levels with no segment are left out.

- [ ] **Step 1: Write the failing tests** in `tests/relief.test.mjs` (header comment `// #802: the map's relief layer. node --test tests/relief.test.mjs`)

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RELIEF, reliefOnFrom, sampleGrid, hillshade, reliefPixels, contourLevels, contourSegments } from '../relief.js';

const grid = (fn, n = 21, cell = 1) => sampleGrid(fn, 0, 0, (n - 1) * cell, (n - 1) * cell, cell);
const mid = (g) => Math.floor(g.nz / 2) * g.nx + Math.floor(g.nx / 2);

test('reliefOnFrom_OnlyStoredOne_IsOn', () => {
  assert.equal(reliefOnFrom('1'), true);
  for (const s of [null, '', '0', 'true', '2']) assert.equal(reliefOnFrom(s), false);
});
test('sampleGrid_Ramp_RowMajorAtCellSpacing', () => {
  const g = sampleGrid((x, z) => x + 100 * z, 0, 0, 20, 10, 10);
  assert.deepEqual([g.nx, g.nz], [3, 2]);
  assert.deepEqual(Array.from(g.h), [0, 10, 20, 1000, 1010, 1020]);
});
test('hillshade_FlatGround_Zero', () => {
  assert.ok(hillshade(grid(() => 5)).every(v => Math.abs(v) < 1e-6));
});
test('hillshade_SlopeFacingNorthWest_Lit', () => {   // the ground rises towards +x and +z, so it faces the NW sun
  assert.ok(hillshade(grid((x, z) => 0.5 * (x + z)))[mid(grid(() => 0))] > 0.1);
});
test('hillshade_SlopeFacingSouthEast_InShadow', () => {
  assert.ok(hillshade(grid((x, z) => -0.5 * (x + z)))[mid(grid(() => 0))] < -0.1);
});
test('hillshade_SteepSlope_StaysInRange', () => {
  assert.ok(hillshade(grid((x) => -50 * x)).every(v => v >= -1 && v <= 1));
});
test('reliefPixels_FlatTransparent_ShadowDark_LitWhite', () => {
  const p = reliefPixels(Float32Array.from([0, -1, 1]), 0.45);
  assert.equal(p[3], 0);
  assert.deepEqual(Array.from(p.slice(4, 8)), [0, 0, 0, Math.round(0.45 * 255)]);
  assert.deepEqual(Array.from(p.slice(8, 12)), [255, 255, 255, Math.round(0.45 / 2 * 255)]);
});
test('contourLevels_MultiplesOfStepWithinRange', () => {
  assert.deepEqual(contourLevels(283.4, 361, 20), [300, 320, 340, 360]);
  assert.deepEqual(contourLevels(301, 319, 20), []);
});
test('contourSegments_FlatGrid_None', () => {
  assert.deepEqual(contourSegments(grid(() => 290), [280, 300]), []);
});
test('contourSegments_Cone_LevelLiesOnItsCircle', () => {
  const g = sampleGrid((x, z) => 100 - Math.hypot(x - 50, z - 50), 0, 0, 100, 100, 1);
  const [c] = contourSegments(g, [80]);
  assert.equal(c.level, 80); assert.equal(c.major, false); assert.ok(c.segs.length >= 4 * 40);
  for (let k = 0; k < c.segs.length; k += 2) assert.ok(Math.abs(Math.hypot(c.segs[k] - 50, c.segs[k + 1] - 50) - 20) < 0.5);
});
test('contourSegments_Base_ShiftsToMetresAboveSea', () => {
  const g = sampleGrid((x, z) => 100 - Math.hypot(x - 50, z - 50), 0, 0, 100, 100, 1);
  const [c] = contourSegments(g, [400], 320);   // 400 m a.s.l. = game y 80: the same r = 20 circle, now a major (100 m) line
  assert.equal(c.level, 400); assert.equal(c.major, true);
  for (let k = 0; k < c.segs.length; k += 2) assert.ok(Math.abs(Math.hypot(c.segs[k] - 50, c.segs[k + 1] - 50) - 20) < 0.5);
});
test('contourSegments_LevelOnGridHeight_NoZeroLengthSegments', () => {
  const g = grid((x) => x * 10);   // columns land exactly on 0, 10, 20 ... 200
  for (const { segs } of contourSegments(g, [100])) for (let k = 0; k < segs.length; k += 4) assert.ok(Math.hypot(segs[k + 2] - segs[k], segs[k + 3] - segs[k + 1]) > 1e-9);
});
test('contourSegments_SaddleCell_TwoSegments', () => {
  const g = { x0: 0, z0: 0, cell: 1, nx: 2, nz: 2, h: Float32Array.from([10, 0, 0, 10]) };
  assert.equal(contourSegments(g, [5])[0].segs.length, 8);
});
test('RELIEF_Constants_MatchSpec', () => assert.deepEqual({ ...RELIEF }, { cell: 10, minor: 20, major: 100, sunAz: 315, sunAlt: 45, maxAlpha: 0.45 }));
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --test tests/relief.test.mjs`
Expected: FAIL, `Cannot find module '../relief.js'`

- [ ] **Step 3: Implement `relief.js`**

Header comment: `// relief.js — #802: the map's relief layer (hillshade + contours). Pure module: no DOM, so node --test can import it.`

`hillshade` has to match the game's axes. North is −z, and the azimuth runs clockwise from north. The two things the tests
cannot settle are the sun vector and the normalisation:

```js
const a = sunAz * Math.PI / 180, e = sunAlt * Math.PI / 180;
const sx = Math.sin(a) * Math.cos(e), sy = Math.sin(e), sz = -Math.cos(a) * Math.cos(e);   // 315° → towards −x (west), −z (north)
// per sample: central differences with clamped neighbours, gx = dh/dx, gz = dh/dz (divide by the real index distance × cell)
// n = (−gx, 1, −gz) / |…|;  d = n·s;  v = d >= sy ? (d − sy) / (1 − sy) : (d − sy) / sy;  clamp v to [−1, 1]
```

`contourSegments` uses marching squares per level over `h + base`. A corner is "below" when `value < level`. The edges are
e0 a→b (top), e1 b→c (right), e2 c→d (bottom), e3 d→a (left), with a=(i,j), b=(i+1,j), c=(i+1,j+1), d=(i,j+1). An edge
crosses when its two corners differ in "below". The crossing point is the linear interpolation `t = (level − ha) / (hb − ha)`.
Two crossings make one segment. Four crossings (a saddle): let `m` be the mean of the 4 corners. If `(m < level) === (ha < level)`,
pair (e0,e1) and (e2,e3); otherwise pair (e3,e0) and (e1,e2). Skip any segment shorter than 1e-9. `major` is `level % major === 0`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test tests/relief.test.mjs`
Expected: all tests PASS

- [ ] **Step 5: Commit**

```bash
git add relief.js tests/relief.test.mjs
git commit -m "feat(map): add relief.js hillshade and contour math (#802)"
```

---

### Task 2: Wire the relief into the map, with a toggle, strings and a changelog entry

**Files:**
- Modify: `game.js`: the imports (top), the map section near `MAPBASE` (`game.js:8694`), `paintScene` (`game.js:8710-8713`), `drawMap` `flags` (`game.js:8851`), `HELP_ACTIONS` (`game.js:8420`) and the `window.__mm` hooks
- Modify: `index.html`: `#br .bar` (`index.html:715`), the help rows after the `KeyY` row (`index.html:644`)
- Modify: `strings.js`: en next to `boundsOff` (~`:417`) and `keyBounds` (~`:473`); de next to `:1406` and `:1461`
- Modify: `CHANGELOG.md`: `[Unreleased]` → `### Added`
- Test: `tests/relief-wiring.test.mjs`

**Interfaces:**
- Consumes (from Task 1): `RELIEF`, `RELIEF_STORE`, `reliefOnFrom`, `sampleGrid`, `hillshade`, `reliefPixels`, `contourLevels`, `contourSegments`
- Produces:
  - `MAPRELIEF = { on: boolean, built: null | { cv: HTMLCanvasElement, grid, contours }, ms: number }`
  - `buildRelief() -> void`, `paintRelief(g, cv) -> void`, `toggleRelief() -> void`, `renderReliefBtn() -> void`
  - `window.__mm.relief() -> { on, built: boolean, levels: number, segments: number, ms: number }`
  - Strings: `reliefOn`, `reliefOff`, `reliefTitle`, `keyRelief`

- [ ] **Step 1: Write the failing wiring test** in `tests/relief-wiring.test.mjs`. It reads the source the way other wiring tests do (`tests/source.mjs` `PAGE_SOURCE`, plus `index.html` for the markup):

```js
// #802: the relief layer is wired into the cached base layer, toggleable, and translated. node --test tests/relief-wiring.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PAGE_SOURCE } from './source.mjs';
import { translate } from '../strings.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('paintScene_PaintsReliefRightAfterTheShade', () => assert.match(PAGE_SOURCE, /drawImage\(mapShade[^;]*;\s*\}\s*paintRelief\(g, cv\);/));
test('drawMap_CacheFlagsCarryTheReliefBit', () => assert.match(PAGE_SOURCE, /flags = [^;]*MAPRELIEF\.on/));
test('drawMap_NeverBuildsReliefPerFrame', () => assert.doesNotMatch(PAGE_SOURCE.slice(PAGE_SOURCE.indexOf('function drawMap()'), PAGE_SOURCE.indexOf('function drawMap()') + 4000), /buildRelief\(/));
test('mapBar_HasTheReliefButton', () => assert.match(html, /<button id="reliefbtn"[^>]*aria-pressed="false"[^>]*data-i18n-title="reliefTitle"/));
test('help_HasTheReliefActionRow', () => assert.match(html, /data-cmd="action:relief"[^\n]*data-i18n="keyRelief"/));
test('helpActions_RunToggleRelief', () => assert.match(PAGE_SOURCE, /HELP_ACTIONS = \{[^}]*relief: \(\) => toggleRelief\(\)/));
test('strings_ReliefKeys_InBothLanguages', () => {
  for (const k of ['reliefOn', 'reliefOff', 'reliefTitle', 'keyRelief']) for (const l of ['en', 'de']) assert.notEqual(translate(l, k), k, `${l}.${k}`);
});
```

`tests/source.mjs` exports `PAGE_SOURCE` (index.html + game.js); `strings.js` exports `translate(lang, key, ...args)`.

- [ ] **Step 2: Run it to verify it fails**

Run: `node --test tests/relief-wiring.test.mjs`
Expected: FAIL (no `paintRelief`, no `#reliefbtn`, no strings)

- [ ] **Step 3: Implement the wiring in `game.js`**

- Import the Task 1 names from `./relief.js`.
- Next to `MAPBASE`, add `const MAPRELIEF = { on: (() => { try { return reliefOnFrom(localStorage.getItem(RELIEF_STORE)); } catch (e) { return false; } })(), built: null, ms: 0 };`
- `buildRelief()`: time it with `performance.now()` into `MAPRELIEF.ms`. Sample with `sampleGrid(meshH, MB.x0, MB.z0, MB.x1, MB.z1, RELIEF.cell)`. Make a canvas of `nx × nz`, then `putImageData(new ImageData(reliefPixels(hillshade(grid)), nx, nz), 0, 0)`. Get min/max from `grid.h`, set `base = REAL ? REAL.hdr.base : 0`, and compute `contours = contourSegments(grid, contourLevels(min + base, max + base, RELIEF.minor), base)`.
- `paintRelief(g, cv)`: return if `!MAPRELIEF.on`. Call `buildRelief()` if `!MAPRELIEF.built`. With `cp = mapCp(cv)`, `[dx, dy] = cp(MX(grid.x0), MZ(grid.z0))`, and the size `(nx - 1) * cell * MS * cv.z` by `(nz - 1) * cell * MS * cv.z`, draw the shade canvas. Then stroke the contours: one path for the minor levels (`'rgba(70,48,24,.45)'`, `lineWidth 0.8`) and one for the major levels (`'rgba(70,48,24,.7)'`, `lineWidth 1.6`). Each segment is `moveTo(cp(MX(x1), MZ(z1)))` then `lineTo(cp(MX(x2), MZ(z2)))`.
- In `paintScene`, call `paintRelief(g, cv);` straight after the `mapShade` blit block.
- In `drawMap`, use `flags = ... + (MAPRELIEF.on ? '1' : '0')`.
- `toggleRelief()`: flip `MAPRELIEF.on`. Persist with `localStorage.setItem(RELIEF_STORE, on ? '1' : '0')` inside a try. Call `renderReliefBtn()` and `toast(tr(on ? 'reliefOn' : 'reliefOff'))`.
- `renderReliefBtn()`: set `$('reliefbtn').setAttribute('aria-pressed', String(MAPRELIEF.on))`. Call it once at startup.
- Add a click listener on `#reliefbtn`: `toggleRelief(); e.currentTarget.blur();`. The blur stops a later Enter or Space from re-pressing the button.
- Add `relief: () => toggleRelief()` to `HELP_ACTIONS`.
- Add `window.__mm.relief = () => ({ on: MAPRELIEF.on, built: !!MAPRELIEF.built, levels: MAPRELIEF.built?.contours.length ?? 0, segments: (MAPRELIEF.built?.contours ?? []).reduce((n, c) => n + c.segs.length / 4, 0), ms: MAPRELIEF.ms });   // #802`

- [ ] **Step 4: Markup, strings and changelog**

- `index.html:715`: after `<span id="mapzoom">1×</span>`, add
  `<button id="reliefbtn" type="button" aria-pressed="false" data-i18n-title="reliefTitle" title="Relief on the map">⛰</button>`.
  Style it in the `#br .bar` CSS block (`index.html:162`): `background:none;border:none;padding:0 0 0 6px;font:inherit;color:var(--steel-l);cursor:pointer`, plus `#reliefbtn[aria-pressed="true"]{color:var(--sun)}`.
- `index.html`, after the `KeyY` help row: `<kbd data-cmd="action:relief">⛰</kbd><span data-i18n="keyRelief">show / hide the relief on the map: hillshade and contour lines every 20 m</span>`
- `strings.js` en: `reliefOn: 'Relief on the map on'`, `reliefOff: 'Relief on the map off'`, `reliefTitle: 'Relief on the map (hillshade and contour lines)'`, `keyRelief: 'show / hide the relief on the map: hillshade and contour lines every 20 m'`
- `strings.js` de: `reliefOn: 'Relief auf der Karte an'`, `reliefOff: 'Relief auf der Karte aus'`, `reliefTitle: 'Relief auf der Karte (Schattierung und Höhenlinien)'`, `keyRelief: 'Relief auf der Karte ein- / ausblenden: Schattierung und Höhenlinien alle 20 m'`
- `CHANGELOG.md` `[Unreleased]` → `### Added`, newest first, timestamped with `TZ=Europe/Zurich date '+%F %H:%M'`:
  ``- `<timestamp>` The map can show the **relief**: press **⛰** in the map bar for **hillshade** and **contour lines** every 20 m (bold every 100 m), so hills like the **Chriesiberg** stand out.``

- [ ] **Step 5: Run the wiring test and the full suite**

Run: `node --test tests/relief-wiring.test.mjs && node --test tests/*.test.mjs`
Expected: all PASS, and no existing test breaks. A test that pins `paintScene` or the `flags` text exactly may need its
pattern widened. Fix the implementation first, and only widen a pattern that pins text this change had to alter.

- [ ] **Step 6: Commit and push the branch, then verify in a real browser (foreground, never backgrounded)**

```bash
git add game.js index.html strings.js CHANGELOG.md tests/relief-wiring.test.mjs
git commit -m "feat(map): relief layer with hillshade and contour lines (#802)"
git push -u origin HEAD
```

Then, with `python3 -m http.server 8000` and a Playwright script (Chromium, headless):
- Load the page and start a drive. `__mm.relief()` reports `{ on: false, built: false }`, and the console has no errors.
- Click `#reliefbtn`. `__mm.relief().built` is `true`, `segments > 0` and `ms` is logged (expected well under 1 s).
- Hold Tab for the full map and record `__mm.mapCrisp().rebuilds`. Wait 2 s without input: the count does not change, so the relief adds no per-frame rebuild.
- Take a screenshot of the full map with the relief on. The hills south of Stein and Sisseln and towards Obermumpf (Chriesiberg, Sonnenberg) show as shaded slopes with contour rings, and roads and names stay readable on top.
- Reload: the relief is still on (`localStorage['mm.mapRelief'] === '1'`).
- Without measured terrain (if the region list has a made-up world, or run `__mm.relief()` after a world without `REAL`): it builds without throwing.
