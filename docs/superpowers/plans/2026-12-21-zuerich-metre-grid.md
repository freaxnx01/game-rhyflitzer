# Zürich debug metre grid Implementation Plan (#2418)

**Goal:** a debug metre grid on terrain, road ribbons and bridge decks, toggled by K and by a switch in the debug window, default off.

**Spec:** `docs/superpowers/specs/2026-12-21-zuerich-metre-grid-design.md`

**Global constraints:** buildless, no new packages; run only the affected node tests plus one Playwright file; do not touch `js/zuerich-crossing-mesh.js` or the tile-mesh markings stage (bike-lane PR#2414); the page test uses the GPU browser (`PW_CDP_ENDPOINT`), never SwiftShader for the look gate; do not dispatch from here.

### Task 1: Pure helpers

**Files:** `poc/webgpu-zuerich/js/zuerich-metre-grid.js`, `tests/poc-zuerich-metre-grid.test.mjs`

Write the failing tests first, then the module (no three, no DOM):

```js
// tests/poc-zuerich-metre-grid.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GRID_KEY, GRID_PERIODS, isGridKey, gridStrings } from '../poc/webgpu-zuerich/js/zuerich-metre-grid.js';

test('isGridKey_plainK_true', () => assert.equal(isGridKey({ code: 'KeyK' }), true));
test('isGridKey_modifiersOrRepeat_false', () => {
  for (const mod of ['ctrlKey', 'metaKey', 'altKey', 'repeat']) assert.equal(isGridKey({ code: 'KeyK', [mod]: true }), false);
});
test('isGridKey_otherKey_false', () => assert.equal(isGridKey({ code: 'KeyJ' }), false));
test('gridStrings_deAndEn_haveAllKeys', () => {
  for (const lang of ['de', 'en']) {
    const s = gridStrings(lang);
    for (const key of ['hint', 'label', 'on', 'off']) assert.ok(s[key], `${lang}.${key}`);
  }
});
test('gridStrings_unknownLang_en', () => assert.deepEqual(gridStrings('fr'), gridStrings('en')));
test('GRID_PERIODS_thinThenStrong', () => assert.deepEqual(GRID_PERIODS, [1, 10]));
```

Module: `GRID_KEY = 'KeyK'`, `GRID_PERIODS = [1, 10]`, `isGridKey(event)` (code match, no ctrl/meta/alt, not repeat), `gridStrings(lang)` returning `{ hint, label, on, off }` (de: `Raster`, `Raster 1 m / 10 m (K)`, `Raster an`, `Raster aus`; en: `Grid`, `Grid 1 m / 10 m (K)`, `Grid on`, `Grid off`; anything but `de` gives en).

Verify: `node --test tests/poc-zuerich-metre-grid.test.mjs` passes.

### Task 2: Grid in the ground materials

**Files:** `poc/webgpu-zuerich/js/zuerich-materials.js`

In `zuerich-materials.js` only (leave `createCrossingMaterial` / `createRoadMarkingMaterial` untouched):

1. Add `uMetreGrid: uniform(0)` to `cityUniforms` (line 49).
2. Add `metreGridEmissive()` above `createRoadSurfaceMaterial`: for each period `P` in 1, 10 compute `cell = positionWorld.xz.div(P)`, `g = abs(fract(cell.sub(0.5)).sub(0.5)).div(fwidth(cell))`, `line = float(1).sub(min(min(g.x, g.y), 1))`; fade `thin` with `smoothstep(0.5, 0.25, pixel)` and `strong` with `smoothstep(5, 2.5, pixel)` where `pixel = length(fwidth(positionWorld.xz))`; return `max(thinColour * thin, strongColour * strong)` (cyan 0x00e5ff x 0.9, amber 0xffb000 x 1.6). Compute all `fwidth` values outside the `If`; the returned node is `If(cityUniforms.uMetreGrid.greaterThan(0.5), ...)` writing a `vec3().toVar()` that defaults to 0.
3. Road surface: `mat.emissiveNode` (line 207) returns its current sum `.add(metreGridEmissive())`.
4. Terrain: set `mat.emissiveNode = metreGridEmissive()` in `createTerrainMaterial` (line 413).

No unit test (TSL needs a GPU): Task 4 checks it in the browser. Verify: `node --check poc/webgpu-zuerich/js/zuerich-materials.js` and the existing `node --test tests/poc-zuerich-*.test.mjs` files that import the materials, if any, still pass.

### Task 3: Key, switch, strings

**Files:** `poc/webgpu-zuerich/js/main.js`, `poc/webgpu-zuerich/js/zuerich-debug.js`, `poc/webgpu-zuerich/index.html`, `poc/webgpu-zuerich/css/style.css`, `poc/webgpu-zuerich/CHANGELOG.md`

1. `index.html`: in `#debug` (line 115) add before `#debugnote` `<label class="debug-grid"><input type="checkbox" id="debug-grid"> <span id="debug-grid-label"></span></label>`; in `#poc-hint` (line 99-103) add `<span class="hint" id="hint-grid"><kbd>K</kbd> <span></span></span> ·` before the `H` hint.
2. `zuerich-debug.js`: `createDebugPanel` takes `onGrid(on)` (default no-op) and returns `setGrid(on)` that sets the checkbox; the checkbox `change` calls `onGrid(checkbox.checked)`; stop click propagation on the label so the panel does not copy.
3. `main.js`: `setMetreGrid(on)` sets `cityUniforms.uMetreGrid.value`, the debug checkbox (`debug.setGrid`) and `showSpotLabel(gridStrings(currentLang())[on ? 'on' : 'off'])`; `applyGridStrings()` fills hint and label and runs on load and on `gg-langchange` (as `applyStreetViewStrings`, line 534); in the second `keydown` handler (line 608) add `else if (isGridKey(event)) return setMetreGrid(!gridOn);` after the `KeyJ` branch; export `__poc.grid` (getter/setter via `setMetreGrid`); `resetCar` / `__poc.reset` leave the grid alone. Import from `./zuerich-metre-grid.js`.
4. `css/style.css`: a one-rule style for `.debug-grid` (cursor default, display block, margin-top 6px).
5. `CHANGELOG.md` `[Unreleased]` `### Added`, newest first, German with an indented `- en:` line, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`: the **Raster** key `<kbd>K</kbd>` and the debug-window switch.

Verify: `node --check` on both js files; `node --test tests/poc-zuerich-metre-grid.test.mjs tests/poc-zuerich-look.test.mjs`.

### Task 4: Browser check on the GPU browser

**Files:** `tests/test_zuerich_metre_grid.py`

Model it on `tests/test_zuerich_streetview.py` (module-scoped page, `poc_backends.page_url`, GPU browser through conftest, `rt=1000&rb=1000` for a small slice). Tests:

- `test_grid_defaultOff_keyToggles`: `__poc.grid` is false after ready; `page.keyboard.press('KeyK')` makes it true, again false.
- `test_grid_debugSwitch_followsKey`: open F3, `#debug-grid` is unchecked; K checks it; clicking the checkbox turns the grid off and the panel's copy note does not fire.
- `test_grid_jumpField_ignoresK`: with the J field focused, typing `k` leaves the grid off.
- `test_grid_changesPixels`: stand on a road (spot 1), screenshot grid off and grid on (clip to the canvas), assert the two PNG byte strings differ and the "on" one has more distinct amber/cyan pixels; save the "on" shot to `$TMPDIR` of the run.
- Run once with `webgl` (`poc_backends.page_url("webgl", ...)`) and once with the WebGPU backend the file's fixtures offer.

Look gate (a person looks, not a test): run with `PW_CDP_ENDPOINT` set (GPU browser), screenshot at 1920x1080, three views with the grid on: a road with a crest, the Rudolf-Brun-Brücke deck, a tile seam on open terrain. The 1 m lines must be visible near the car and calm at a distance, the 10 m lines clearly stronger, no shimmer. Tune the two colours and widths in `metreGridEmissive` if not.

Run only this file in the foreground: `direnv exec ... pytest tests/test_zuerich_metre_grid.py -q` with a generous timeout. Do not run the full suite.
