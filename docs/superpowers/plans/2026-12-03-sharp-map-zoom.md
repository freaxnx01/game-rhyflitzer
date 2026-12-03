# Sharp map at every zoom (#1063) Implementation Plan

**Goal:** roads, labels, borders stay sharp on the Tab map (1-8x) and the minimap, DPR aware, cheap per frame.
Spec: `docs/superpowers/specs/2026-12-03-sharp-map-zoom-design.md`.

**Architecture:** pure helpers in `mapcrisp.js`; `index.html` section `// ---------- HUD & map ----------` (~`:8949-9076`):
logical 800x400 space kept, backing size from DPR, vector base layer cached, rebuilt only on view change.

**Global Constraints:**

- Use Test-Driven Development for every task: failing test, see it red, implement, green. No test edited to go green.
- Buildless, no dependencies, `const`/`let` only, no new globals besides `__mm` hooks.
- `mapzoom.js` and its test stay untouched; overlays keep logical px sizes.
- Browser: only `pytest tests/test_map_sharp.py
  tests/test_full_map.py tests/test_minimap.py tests/test_minimap_a3.py tests/test_national_borders.py`, in the
  foreground, never the full suite; push before running.

### Task 1: pure helpers (mapcrisp.js)

**Files:** create `mapcrisp.js`, `tests/mapcrisp.test.mjs`

- [ ] **Step 1: failing test**

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backingScale, needsRebuild, blitSrc, bboxOverlap } from '../mapcrisp.js';

test('backingScale_Minimap_IsOneToOne', () => {
  assert.deepEqual(backingScale(400, 200, 2, 800, 400, 2.4e6), { k: 1, w: 800, h: 400 });
  assert.equal(backingScale(140, 70, 1, 800, 400, 2.4e6).k, 1);
});
test('backingScale_BigMapAtDpr2_IsCappedByPixels', () => {
  const b = backingScale(1760, 880, 2, 800, 400, 2.4e6);
  assert.ok(b.k > 2.5 && b.k < 2.9 && b.w * b.h <= 2.4e6 * 1.01);
});
test('backingScale_BigMapAtDpr1_FollowsCssWidth', () => {
  assert.equal(backingScale(1177, 589, 1, 800, 400, 2.4e6).w, 1177);
  assert.equal(backingScale(1177, 589, 3, 800, 400, 2.4e6).w, backingScale(1177, 589, 2, 800, 400, 2.4e6).w);
});
const base = { z: 2, cx: 400, cy: 200, over: 1.5, k: 1, flags: '00', ver: 0 };
test('needsRebuild_SameViewInsideCache_IsFalse', () => {
  assert.equal(needsRebuild(base, { z: 2, ox: 430, oy: 200 }, 1, '00', 0, 800, 400), false);
});
test('needsRebuild_ViewLeavesTheCache_IsTrue', () => {
  assert.equal(needsRebuild(base, { z: 2, ox: 520, oy: 200 }, 1, '00', 0, 800, 400), true);
});
test('needsRebuild_ZoomKFlagsOrVersionChanged_IsTrue', () => {
  const v = { z: 2, ox: 400, oy: 200 };
  assert.equal(needsRebuild(base, { ...v, z: 4 }, 1, '00', 0, 800, 400), true);
  assert.equal(needsRebuild(base, v, 1.5, '00', 0, 800, 400), true);
  assert.equal(needsRebuild(base, v, 1, '10', 0, 800, 400), true);
  assert.equal(needsRebuild(base, v, 1, '00', 1, 800, 400), true);
  assert.equal(needsRebuild(null, v, 1, '00', 0, 800, 400), true);
});
test('blitSrc_CentredView_TakesTheMiddleOfTheCache', () => {
  assert.deepEqual(blitSrc({ z: 2, ox: 400, oy: 200 }, base, 800, 400, 1), { sx: 200, sy: 100, sw: 800, sh: 400 });
});
test('blitSrc_ShiftedView_MovesBackingPixels', () => {
  assert.equal(blitSrc({ z: 2, ox: 410, oy: 200 }, base, 800, 400, 1.5).sx, Math.round(1.5 * (200 + 20)));
});
test('bboxOverlap_TouchingAndApart', () => {
  assert.equal(bboxOverlap([0, 0, 10, 10], [10, 5, 20, 20]), true);
  assert.equal(bboxOverlap([0, 0, 10, 10], [11, 0, 20, 20]), false);
});
```

- [ ] **Step 2:** `node --test tests/mapcrisp.test.mjs` fails (module missing).
- [ ] **Step 3: implement** `mapcrisp.js`

```js
// mapcrisp.js (#1063): pure sizing and cache rules for the sharp map. No DOM; index.html applies them.
export function backingScale(cssW, cssH, dpr, lw, lh, maxPx) {
  const d = Math.max(1, Math.min(dpr, 2)), area = cssW * d * cssH * d;
  const fit = area > maxPx ? Math.sqrt(maxPx / area) : 1, k = Math.max(1, cssW * d * fit / lw);
  return { k, w: Math.round(lw * k), h: Math.round(lh * k) };
}
export function needsRebuild(c, v, k, flags, ver, w, h) {
  if (!c || c.z !== v.z || c.k !== k || c.flags !== flags || c.ver !== ver) return true;
  return Math.abs(v.ox - c.cx) + w / 2 / v.z > c.over * w / 2 / v.z + 1e-6
      || Math.abs(v.oy - c.cy) + h / 2 / v.z > c.over * h / 2 / v.z + 1e-6;
}
export function blitSrc(v, c, w, h, k) {
  return { sx: Math.round(k * (c.over * w / 2 + (v.ox - c.cx) * v.z - w / 2)), sy: Math.round(k * (c.over * h / 2 + (v.oy - c.cy) * v.z - h / 2)), sw: Math.round(w * k), sh: Math.round(h * k) };
}
export const bboxOverlap = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
```

- [ ] **Step 4:** green; commit -m "feat(map): sizing and cache rules for the sharp map (#1063)"`.

### Task 2: backing size, logical space (index.html)

**Files:** `index.html` (`:8949-8984`, `:9031`, `:9053`, `:9069`), `tests/test_map_sharp.py`

- [ ] **Step 1: failing pytest** `tests/test_map_sharp.py`. Copy the helpers `open_hand`, `hold_tab`, `release_tab`, `wait_frames` from `tests/test_full_map.py` . Tests: (a) at DPR 1, viewport 1280x720, after `hold_tab`
  the `#map` canvas `width` is within 1 px of its css box width (`bounding_box`); (b) with `new_page(viewport=..., device_scale_factor=2)`
  the minimap canvas `width == 800` and the big map `width * height <= 2.45e6` and `width > 1.5 * css width`... use
  `__mm.mapCrisp()`; (c) `__mm.map()` `cx/cz` and `mapToWorld` at the canvas centre are identical before and after
  Tab (logical space unchanged).
  Red: `__mm.mapCrisp` is undefined.
- [ ] **Step 2:** replace logical reads of `mapC.width/height` by new consts `MW = 800, MH = 400` (declared before `MB`,
  `:8950`); pointer conversions use `* MW / r.width`. Add `let mapK = 1`, `ResizeObserver` on `mapC` storing wanted
  `backingScale(cssW, cssH, devicePixelRatio, MW, MH, 2.4e6)` (ignore 0 sizes); re-read the DPR in the callback and on `window` `resize`. `drawMap` start: if backing differs, set
  `mapC.width/height`, then `mg.setTransform(mapK,0,0,mapK,0,0)`. Add `window.__mm.mapCrisp = () => ({ k: mapK, w: mapC.width, h: mapC.height, rebuilds: MAPBASE.rebuilds })`
  (`MAPBASE = { rebuilds: 0 }` for now). Import `backingScale` in the module imports (`:1085` style, own line).
- [ ] **Step 3:** run the new test plus `tests/test_full_map.py tests/test_minimap.py`; commit `feat(map): map canvas follows css size and DPR (#1063)`.

### Task 3: vector base layer with cache (index.html)

**Files:** `index.html` (`:8952-8962`, `:9076`, `:9109`, `:6330`, `:6483`), `tests/test_map_sharp.py`

- [ ] **Step 1: failing pytest** (add to `tests/test_map_sharp.py`): idle frames do not rebuild (`rebuilds` unchanged over
  `wait_frames(page, 30)` at minimap 1x and with Tab held); one wheel notch in the big map adds exactly 1 rebuild; at big
  map 8x (3 notches) a road is crisp: read `#map` pixels along a horizontal line across the road at `UPHILL` and assert the
  transition from background to road colour spans <= 3 px (a blown-up 17 px block fails); toggling `G` (bounds) adds 1 rebuild.
- [ ] **Step 2:** implement in this order, keeping the old code until the swap works:
  1. `paintMapStatic` becomes `paintMapShade()`: 4 px cells, canvas `mapShade` (800x400), same `terrainH`/`roofedAt` rule
     (`:8955`); call sites `:8956`, `:9109` also do `MAPBASE.ver++`.
  2. `paintScene(g, cv)` with `cv = { z, cx, cy, ow, oh, k }` and `cp = (bx, by) => [(bx - cv.cx) * cv.z + cv.ow / 2, (by - cv.cy) * cv.z + cv.oh / 2]`
     (`ow = MW * over`): first `g.drawImage(mapShade, ...)` with `imageSmoothingEnabled = true`, then the rest of the old
     `paintMapStatic` drawing (water, streams, `OBB`, roads, bridges, rail, labels, the hand-layout fallbacks) with every
     `MX(x), MZ(z)` pair through `cp(MX(x), MZ(z))`, widths `Math.max(2, r.w * MS * cv.z)`, `Math.max(3, b.hw * 2 * MS * cv.z + 1)`,
     streams `Math.max(1.5, st.w * MS * cv.z)`, `RIVER` `RIVER.hw * 2 * MS * cv.z`, rect `OBB` via translate/rotate with sizes `* MS * cv.z`,
     fonts 15 px unscaled. Cull each road/stream/water/boundary with a per-feature bbox (computed once into a `WeakMap`)
     against `[-8, -8, ow + 8, oh + 8]` using `bboxOverlap`. `paintBorders(g, cv)` and `paintBounds(g, cv)` are the old
     `mapBorders` / `mapBounds` drawings in the same way (line 2, dash 6/4, colours unchanged).
  3. `drawMap`: `const flags = (HUD.bounds ? '1' : '0') + (HUD.borders ? '1' : '0')`; if `needsRebuild(MAPBASE.c, v, mapK, flags, MAPBASE.ver, MW, MH)`
     resize `MAPBASE.cv` canvas to `round(MW * over * mapK)` x `round(MH * over * mapK)` (`over = MAP.full ? 1 : 1.5`),
     `setTransform(mapK,0,0,mapK,0,0)`, fill `#1f2a22`, `paintScene`, and the two overlays per flag, store `MAPBASE.c = { z, cx: v.ox, cy: v.oy, over, k: mapK, flags, ver }`,
     `rebuilds++`. Then `mg.setTransform(1,0,0,1,0,0); mg.drawImage(MAPBASE.cv, sx, sy, sw, sh, 0, 0, mapC.width, mapC.height)` from `blitSrc`,
     `mg.setTransform(mapK,0,0,mapK,0,0)`; the three `mapStatic/mapBounds/mapBorders` blits go away, overlays unchanged.
  4. Delete `mapStatic`, `mapBounds`, `mapBorders` canvases. `__mm.mapPixel(x, z)`: paint `paintScene` into a scratch
     800x400 canvas with `cv = { z: 1, cx: 400, cy: 200, ow: 800, oh: 400, k: 1 }` and read the pixel at `MX(x), MZ(z)`;
     `__mm.mapBorderPixels()` does the same with `paintBorders`.
- [ ] **Step 3:** run `pytest tests/test_map_sharp.py tests/test_full_map.py tests/test_minimap.py tests/test_minimap_a3.py tests/test_national_borders.py`
 ; fix, never loosen. Commit `fix(map): redraw the map as vectors at display resolution (#1063)`.

### Task 4: changelog

**Files:** `CHANGELOG.md`

- [ ] **Step 1:** `TZ=Europe/Zurich date '+%F %H:%M'`; under `## [Unreleased]` → `### Fixed`, newest first, add:
  `` - `<timestamp>` Die **Karte** bleibt beim **Hineinzoomen** scharf: Strassen, **Beschriftungen** und Grenzen werden auf der grossen Karte (<kbd>Tab</kbd>) und der Minikarte (<kbd>+</kbd> / <kbd>-</kbd>) in Bildschirmauflösung gezeichnet statt vergrössert. ``
- [ ] **Step 2:** `node --test tests/*.test.mjs` green; commit `docs(changelog): sharp map at every zoom (#1063)`.
