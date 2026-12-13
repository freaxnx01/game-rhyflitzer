# Zürich PoC map: pan by left-drag, sharp at every zoom — Implementation Plan (#1987)

**Goal:** On the Zürich PoC's big map (M / Tab), a left-drag pans the zoomed map, and the map is repainted at the canvas's
own resolution so it stays sharp at every zoom.

**Architecture:** Pure helpers in `zuerich-map-math.js` (drag threshold, pan, sharp-layer cover and staleness, beam guard),
a `paintSharpView` paint function in `zuerich-map.js` that reuses the existing paint functions for a world box at any
pixels-per-metre, and wiring in `createMaps`: pointer handlers for the drag, a cached sharp layer blitted when it fits,
the coarse whole-frame layer as fallback while a debounced repaint is pending.

**Tech stack:** vanilla ES modules, 2D canvas, `node --test` for the pure parts, pytest + Playwright for the page.

**Spec:** `docs/superpowers/specs/2026-12-13-zuerich-map-drag-sharp-design.md`

## Global constraints

- Buildless; no new dependencies. Touch only the files named in each task's **Files:** line.
- `paintMapRoads` with its default argument must draw exactly as before (the coarse layer is unchanged).
- Run `node --test tests/poc-zuerich-map-math.test.mjs tests/poc-zuerich-map-green.test.mjs` after every task.
- Never change a test to make it pass.

---

### Task 1: Drag and pan math

**Files:** `poc/webgpu-zuerich/js/zuerich-map-math.js`, `tests/poc-zuerich-map-math.test.mjs`

- [ ] **Step 1: Write the failing tests** — append to `tests/poc-zuerich-map-math.test.mjs`:

```js
// #1987: a left-drag pans the big map; a short press stays a click; a double-click after a drag does not beam
import { DRAG_THRESHOLD_PX, isDrag, panBox, beamAllowed } from '../poc/webgpu-zuerich/js/zuerich-map-math.js';

test('isDrag_belowTheThreshold_isAClick', () => {
  assert.equal(DRAG_THRESHOLD_PX, 4);
  assert.equal(isDrag(3, 0), false);
  assert.equal(isDrag(2, 2), false);
  assert.equal(isDrag(0, 4), true);
  assert.equal(isDrag(-3, -3), true);
});

const PAN_FRAME = { x0: -4000, x1: 4500, z0: -3000, z1: 3500 };
const PAN_START = { x0: 0, x1: 1000, z0: 0, z1: 1000 * 6500 / 8500 };

test('panBox_dragRightAndDown_showsWhatLiesWestAndNorth', () => {
  const box = panBox(PAN_START, PAN_FRAME, 100, 50, 1000, 765);
  near(box.x0, PAN_START.x0 - 100);   // 100 px of a 1000 px map over 1000 m
  near(box.z0, PAN_START.z0 - 50 / 765 * (PAN_START.z1 - PAN_START.z0));
  near(box.x1 - box.x0, PAN_START.x1 - PAN_START.x0);
  near(box.z1 - box.z0, PAN_START.z1 - PAN_START.z0);
});

test('panBox_dragPastTheEdge_staysInsideTheFrame', () => {
  const box = panBox(PAN_START, PAN_FRAME, 100000, -100000, 1000, 765);
  near(box.x0, PAN_FRAME.x0);
  near(box.z1, PAN_FRAME.z1);
  near(box.x1 - box.x0, 1000);
});

test('panBox_wholeFrame_doesNotMove', () => {
  assert.deepEqual(panBox(PAN_FRAME, PAN_FRAME, 300, 200, 1000, 765), PAN_FRAME);
});

test('beamAllowed_onlyWhenNeitherPressOfTheDoubleClickDragged', () => {
  assert.equal(beamAllowed([]), true);
  assert.equal(beamAllowed([false]), true);
  assert.equal(beamAllowed([false, false]), true);
  assert.equal(beamAllowed([true, false]), false);
  assert.equal(beamAllowed([false, true]), false);
  assert.equal(beamAllowed([true, false, false]), true);   // only the last two presses count
});
```

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-map-math.test.mjs` — expect the new tests to fail (missing exports).

- [ ] **Step 3: Implement** — append to `poc/webgpu-zuerich/js/zuerich-map-math.js`:

```js
/** #1987: a press of the big map that moves less than this many CSS px is a click, not a drag. */
export const DRAG_THRESHOLD_PX = 4;

/** #1987: whether a press that has moved (dx, dy) CSS px since it went down is a drag. */
export const isDrag = (dx, dy) => Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX;

/**
 * #1987: the box `start` moved so the map follows a pointer dragged (dx, dy) CSS px over a map of mapW x mapH CSS px
 * (dragging right shows what lies further west). Keeps the size and stays inside `frame`.
 */
export function panBox(start, frame, dx, dy, mapW, mapH) {
  const width = start.x1 - start.x0;
  const height = start.z1 - start.z0;
  const x0 = Math.max(frame.x0, Math.min(frame.x1 - width, start.x0 - dx / mapW * width));
  const z0 = Math.max(frame.z0, Math.min(frame.z1 - height, start.z0 - dy / mapH * height));
  return { x0, x1: x0 + width, z0, z1: z0 + height };
}

/** #1987: a double-click beams only when neither of its two presses was a drag; `presses` says per press whether it dragged, newest last. */
export const beamAllowed = (presses) => presses.slice(-2).every((dragged) => !dragged);
```

- [ ] **Step 4: Run** the unit tests — all pass.

- [ ] **Step 5: Commit** `feat(poc): drag and pan math for the Zürich map (#1987)`

---

### Task 2: Sharp layer cover and staleness

**Files:** `poc/webgpu-zuerich/js/zuerich-map-math.js`, `tests/poc-zuerich-map-math.test.mjs`

- [ ] **Step 1: Write the failing tests** — append:

```js
// #1987: the big map's sharp layer covers the shown part plus a margin, at the map's own pixels per metre
import { sharpCover, needsSharpRepaint, SHARP_OVERSCAN, SHARP_MAX_PX } from '../poc/webgpu-zuerich/js/zuerich-map-math.js';

const inside = (inner, outer) => inner.x0 >= outer.x0 - 1e-9 && inner.x1 <= outer.x1 + 1e-9 && inner.z0 >= outer.z0 - 1e-9 && inner.z1 <= outer.z1 + 1e-9;

test('sharpCover_zoomedInMidFrame_growsByTheOverscanOnEachSide', () => {
  const shown = { x0: 0, x1: 1000, z0: 0, z1: 800 };
  const cover = sharpCover(shown, PAN_FRAME, 1);
  near(cover.x0, -1000 * SHARP_OVERSCAN);
  near(cover.x1, 1000 + 1000 * SHARP_OVERSCAN);
  near(cover.z0, -800 * SHARP_OVERSCAN);
  near(cover.z1, 800 + 800 * SHARP_OVERSCAN);
});

test('sharpCover_nearTheEdge_staysInsideTheFrame', () => {
  const shown = { x0: PAN_FRAME.x0, x1: PAN_FRAME.x0 + 1000, z0: PAN_FRAME.z1 - 800, z1: PAN_FRAME.z1 };
  const cover = sharpCover(shown, PAN_FRAME, 1);
  assert.ok(inside(cover, PAN_FRAME));
  assert.ok(inside(shown, cover));
});

test('sharpCover_manyPixelsPerMetre_isCappedButStillCoversTheShownPart', () => {
  const shown = { x0: 0, x1: 1000, z0: 0, z1: 800 };
  const cover = sharpCover(shown, PAN_FRAME, 3);   // 3000 px for the shown part alone
  assert.ok((cover.x1 - cover.x0) * 3 <= SHARP_MAX_PX + 1e-6);
  assert.ok(inside(shown, cover));
  const huge = sharpCover(shown, PAN_FRAME, 10);   // the shown part alone is wider than the cap
  assert.deepEqual(huge, shown);
});

test('needsSharpRepaint_noLayerYet_isTrue', () => {
  assert.equal(needsSharpRepaint(null, PAN_START, 1), true);
});

test('needsSharpRepaint_shownInsideAtTheSameScale_isFalse', () => {
  const cache = { box: { x0: -500, x1: 1500, z0: -500, z1: 1500 }, pxPerMetre: 1.5 };
  assert.equal(needsSharpRepaint(cache, PAN_START, 1.5), false);
  assert.equal(needsSharpRepaint(cache, PAN_START, 1.5 * 1.004), false);   // rounding of the layer's size
});

test('needsSharpRepaint_zoomedOrPannedOut_isTrue', () => {
  const cache = { box: { x0: -500, x1: 1500, z0: -500, z1: 1500 }, pxPerMetre: 1.5 };
  assert.equal(needsSharpRepaint(cache, PAN_START, 2), true);
  assert.equal(needsSharpRepaint(cache, { ...PAN_START, x0: 600, x1: 1600 }, 1.5), true);
});
```

- [ ] **Step 2: Run** — the new tests fail.

- [ ] **Step 3: Implement** — append to `zuerich-map-math.js`:

```js
/** #1987: the sharp layer covers the shown part plus this share of its size on each side, so most drags need no repaint. */
export const SHARP_OVERSCAN = 0.5;
/** #1987: ...but no more than this many canvas px across (never less than the shown part). */
export const SHARP_MAX_PX = 4096;

function grownSpan(lo, hi, frameLo, frameHi, pxPerMetre) {
  const size = hi - lo;
  const wanted = Math.max(size, Math.min(size * (1 + 2 * SHARP_OVERSCAN), SHARP_MAX_PX / pxPerMetre));
  const extra = (wanted - size) / 2;
  return [Math.max(frameLo, lo - extra), Math.min(frameHi, hi + extra)];
}

/** #1987: the world box the big map's sharp layer paints for `shown` at `pxPerMetre`: shown plus the overscan, inside `frame`. */
export function sharpCover(shown, frame, pxPerMetre) {
  const [x0, x1] = grownSpan(shown.x0, shown.x1, frame.x0, frame.x1, pxPerMetre);
  const [z0, z1] = grownSpan(shown.z0, shown.z1, frame.z0, frame.z1, pxPerMetre);
  return { x0, x1, z0, z1 };
}

const SCALE_TOLERANCE = 0.005;   // the layer's size is rounded to whole pixels

/** #1987: whether the sharp layer `cache` ({ box, pxPerMetre } or null) has to be painted again to show `shown` at `pxPerMetre`. */
export function needsSharpRepaint(cache, shown, pxPerMetre) {
  if (!cache) return true;
  if (Math.abs(cache.pxPerMetre - pxPerMetre) > pxPerMetre * SCALE_TOLERANCE) return true;
  const { box } = cache;
  const slack = 1e-6;
  return shown.x0 < box.x0 - slack || shown.x1 > box.x1 + slack || shown.z0 < box.z0 - slack || shown.z1 > box.z1 + slack;
}
```

Also update the comment above `MAP_ZOOM_MAX` (it says the picture is soft past it): `/** #1797: the big map zooms in up to this factor over the whole frame. */`

- [ ] **Step 4: Run** the unit tests — all pass.

- [ ] **Step 5: Commit** `feat(poc): sharp-layer cover for the Zürich map (#1987)`

---

### Task 3: `paintSharpView` — paint any part of the frame at any scale

**Files:** `poc/webgpu-zuerich/js/zuerich-map.js`, `tests/poc-zuerich-map-math.test.mjs`

- [ ] **Step 1: Write the failing test** — append (after the existing `fakeCtx` definition in the file):

```js
// #1987: the sharp view paints only what lies near its box, with roads as wide as the scale says
import { paintSharpView } from '../poc/webgpu-zuerich/js/zuerich-map.js';

const widthsCtx = () => {
  const widths = [];
  let lineWidth = 1;
  const noop = () => {};
  return new Proxy({}, {
    get: (target, name) => (name === 'widths' ? widths : name === 'stroke' ? () => widths.push(lineWidth) : noop),
    set: (target, name, value) => { if (name === 'lineWidth') lineWidth = value; return true; }
  });
};

test('paintSharpView_roadsFarOutsideTheBox_areNotStroked', () => {
  const ctx = widthsCtx();
  const box = { x0: 0, x1: 1000, z0: 0, z1: 800 };
  const map = { roads: [{ w: 8, p: [100, 100, 200, 200] }, { w: 8, p: [5000, 5000, 5100, 5100] }] };
  const layout = paintSharpView({ ctx, box, w: 2000, h: 1600, view: { water: [] }, far: {}, map, green: {}, tunnels: [] });
  assert.deepEqual(ctx.widths, [8 * 2 * 1.6]);   // one road, 8 m at 2 px/m, the big map's 1.6 widening
  assert.deepEqual(layout, { box, w: 2000, h: 1600 });
});

test('paintSharpView_farBoxesOutsideTheBox_areSkipped', () => {
  const ctx = fakeCtx();
  const box = { x0: 0, x1: 1000, z0: 0, z1: 800 };
  const far = { a: [[500, 400, 10, 10, 0, 0, 5], [9000, 9000, 10, 10, 0, 0, 5]] };
  paintSharpView({ ctx, box, w: 1000, h: 800, view: { water: [] }, far, map: { roads: [] }, green: {}, tunnels: [] });
  assert.equal(ctx.calls.fillRect, 1 + 1);   // the ground, then the one far box inside
});
```

- [ ] **Step 2: Run** — fails (no `paintSharpView`).

- [ ] **Step 3: Implement** in `poc/webgpu-zuerich/js/zuerich-map.js`:

1. Give `paintMapRoads` the layer's scale, default unchanged:

```js
function paintMapRoads(ctx, roads, layout, pxPerMetre = BIG_PX_PER_M) {
  ...
    strokeRoad(ctx, Math.max(1, (road.w || 4) * pxPerMetre * 1.6), (road.w || 4) >= 6);
  ...
}
```

2. Add, below `createBigMapLayer`:

```js
const SHARP_MARGIN = 100;   // m: roads and far boxes this close to the sharp layer's box are still drawn

const grownBox = (box, by) => ({ x0: box.x0 - by, x1: box.x1 + by, z0: box.z0 - by, z1: box.z1 + by });
const holds = (box, x, z) => x >= box.x0 && x <= box.x1 && z >= box.z0 && z <= box.z1;

/** Whether any point of map.json's `road` (flat [x0, z0, x1, z1, ...]) lies in `box`, or its run crosses it. */
function roadTouches(road, box) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < road.p.length; i += 2) {
    x0 = Math.min(x0, road.p[i]); x1 = Math.max(x1, road.p[i]);
    z0 = Math.min(z0, road.p[i + 1]); z1 = Math.max(z1, road.p[i + 1]);
  }
  return x0 <= box.x1 && x1 >= box.x0 && z0 <= box.z1 && z1 >= box.z0;
}

const farIn = (far, box) => ({ near: Object.values(far).flat().filter(([cx, cz]) => holds(box, cx, cz)) });

/**
 * #1987: the big map's sharp layer: the world `box` painted into `ctx` at w x h px, in the coarse layer's order (water, far
 * boxes, green, water again, roads, tunnels), with only the roads and far boxes near the box. `green` is map.json's green,
 * unpacked once by the caller. Returns the layout.
 */
export function paintSharpView({ ctx, box, w, h, view, far, map, green, tunnels = [] }) {
  const layout = { box, w, h };
  const pxPerMetre = w / (box.x1 - box.x0);
  const near = grownBox(box, SHARP_MARGIN);
  const water = view.water.flatMap((body) => body.rings);
  clearLayer(ctx, w, h);
  paintWater(ctx, water, layout);
  paintFarBoxes(ctx, farIn(far, near), layout);
  [...paintGreenSteps(ctx, green, layout)];
  paintWater(ctx, water, layout);
  paintMapRoads(ctx, map.roads.filter((road) => roadTouches(road, near)), layout, pxPerMetre);
  paintTunnels(ctx, tunnels, layout, pxPerMetre);
  return layout;
}
```

- [ ] **Step 4: Run** the unit tests (both files) — all pass, including the existing `createBigMapLayer` tests.

- [ ] **Step 5: Commit** `feat(poc): paint any part of the Zürich map at full resolution (#1987)`

---

### Task 4: Wire drag and sharp layer into `createMaps`

**Files:** `poc/webgpu-zuerich/js/zuerich-map.js`, `poc/webgpu-zuerich/js/main.js`, `poc/webgpu-zuerich/css/style.css`

- [ ] **Step 1: Imports** — extend the import from `./zuerich-map-math.js` with
  `isDrag, panBox, beamAllowed, sharpCover, needsSharpRepaint`.

- [ ] **Step 2: State and sharp layer** — in `createMaps`, next to `let bigPaint = null;`:

```js
  let mapData = null;       // #1987: map.json once it arrived, with its green unpacked once
  let sharp = null;         // #1987: the sharp layer: { layer, ctx, layout, box, pxPerMetre }
  let sharpTimer = 0;
  const SHARP_SETTLE_MS = 120;   // the sharp layer is painted this long after the last wheel or drag move
```

  In `ensureBigLayer`, on arrival also keep the data and redraw:

```js
    fetchMap().then((map) => {
      bigPaint.addRoads(map);
      mapData = { map, green: unpackGreen(map.green) };
      if (mode === 'big' || full) drawBig(lastCar);
    }, (error) => console.warn('map.json did not load, the big map has no roads', error));
```

  Add the sharp-layer functions:

```js
  // #1987: the big map's sharp layer, painted for the shown part (plus a margin) at the map's own pixels per metre
  function paintSharp(pxPerMetre) {
    const box = sharpCover(shown, frame, pxPerMetre);
    const w = Math.max(1, Math.round((box.x1 - box.x0) * pxPerMetre));
    const h = Math.max(1, Math.round((box.z1 - box.z0) * pxPerMetre));
    const target = sharp ?? newLayer(w, h);
    target.layer.width = w;
    target.layer.height = h;
    const layout = paintSharpView({ ctx: target.ctx, box, w, h, view, far, map: mapData.map, green: mapData.green, tunnels });
    sharp = { layer: target.layer, ctx: target.ctx, layout, box, pxPerMetre: w / (box.x1 - box.x0) };
  }

  const bigOpen = () => mode === 'big' || full;
  const bigPxPerMetre = () => {
    const placed = currentLayout();
    return Math.round(placed.mapW * Math.min(window.devicePixelRatio || 1, 2)) / (shown.x1 - shown.x0);
  };

  function paintSharpNow() {
    sharpTimer = 0;
    if (!mapData || !bigOpen()) return;
    paintSharp(bigPxPerMetre());
    drawBig(lastCar);
  }

  // a wheel or drag move: the sharp layer waits until the map has been still for SHARP_SETTLE_MS
  function restartSharpTimer() {
    clearTimeout(sharpTimer);
    sharpTimer = setTimeout(paintSharpNow, SHARP_SETTLE_MS);
  }

  // drawBig fell back to the coarse layer: a repaint is coming, unless one is already pending
  function ensureSharpTimer() {
    if (!sharpTimer) sharpTimer = setTimeout(paintSharpNow, SHARP_SETTLE_MS);
  }
```

  `bigPxPerMetre` must equal `mapW / (shown.x1 - shown.x0)` as computed in `drawBig` (same `fitCanvas` ratio rule:
  `Math.min(devicePixelRatio, 2)`).

- [ ] **Step 3: `drawBig` blits the sharp layer when it fits** — replace

```js
    const src = blitRect(shown, bigPaint.layout);
    bigCtx.drawImage(bigPaint.layer, src.sx, src.sy, src.sw, src.sh, ox, oy, mapW, mapH);
```

  with

```js
    const sharpFits = mapData && !needsSharpRepaint(sharp, shown, mapW / (shown.x1 - shown.x0));
    const source = sharpFits ? sharp : bigPaint;   // #1987: the coarse layer only until the sharp one is painted
    const src = blitRect(shown, source.layout);
    bigCtx.drawImage(source.layer, src.sx, src.sy, src.sw, src.sh, ox, oy, mapW, mapH);
    if (mapData && !sharpFits) ensureSharpTimer();
```

  and the hint text with `'Mausrad: zoomen · Ziehen: verschieben · Doppelklick: hinbeamen'`.

- [ ] **Step 4: Wheel restarts the timer** — in the `wheel` listener, after `shown = zoomBoxAt(...)`, call
  `restartSharpTimer();` before `drawBig(lastCar);`.

- [ ] **Step 5: Drag** — add after the wheel listener:

```js
  // #1987: a left-drag pans the big map; a press that moves less than DRAG_THRESHOLD_PX stays a click
  let press = null;          // { id, x, y, start, dragging }
  const presses = [];        // whether each press dragged, newest last (a double-click looks at the last two)

  big.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    press = { id: event.pointerId, x: event.clientX, y: event.clientY, start: shown, dragging: false };
    big.setPointerCapture(event.pointerId);
  });

  big.addEventListener('pointermove', (event) => {
    if (!press || event.pointerId !== press.id) return;
    const dx = event.clientX - press.x;
    const dy = event.clientY - press.y;
    if (!press.dragging && !isDrag(dx, dy)) return;
    press.dragging = true;
    big.classList.add('dragging');
    const placed = currentLayout();
    shown = panBox(press.start, frame, dx, dy, placed.mapW, placed.mapH);
    restartSharpTimer();
    drawBig(lastCar);
  });

  function endPress(event) {
    if (!press || event.pointerId !== press.id) return;
    presses.push(press.dragging);
    if (presses.length > 2) presses.shift();
    big.classList.remove('dragging');
    press = null;
  }
  big.addEventListener('pointerup', endPress);
  big.addEventListener('pointercancel', endPress);
```

  In the `dblclick` listener on `big`, return early first: `if (!beamAllowed(presses)) return;`.

- [ ] **Step 6: Closing the overlay** — in `showOverlay`, when `!open`: also `clearTimeout(sharpTimer); sharpTimer = 0;`.

- [ ] **Step 7: Expose for tests** — in the object `createMaps` returns, next to `get shown()`:

```js
    /** #1987: the sharp layer's world box and pixels per metre, or null before it was first painted. */
    get sharp() {
      return sharp && { box: sharp.box, pxPerMetre: sharp.pxPerMetre };
    },
```

  In `poc/webgpu-zuerich/js/main.js`, in the debug hook's `state()` (next to `mapShown: maps.shown,`), add
  `mapSharp: maps.sharp,`.

- [ ] **Step 8: Cursor** — in `poc/webgpu-zuerich/css/style.css`, inside the `.map-big { ... }` rule add
  `cursor: grab; touch-action: none;`, and below it:

```css
/* #1987: dragging pans the zoomed map */
.map-big.dragging { cursor: grabbing; }
```

- [ ] **Step 9: Run** the unit tests — all pass. Commit `feat(poc): pan the Zürich map by left-drag and keep it sharp (#1987)`.

---

### Task 5: Playwright test for drag and sharp repaint

**Files:** `tests/test_poc_webgpu_zuerich.py`

- [ ] **Step 1: Add the test** after `test_big_map_zooms_with_the_wheel_and_resets_when_closed`:

```python
def test_big_map_pans_by_left_drag_and_is_repainted_sharp(poc_page):
    """#1987: zoomed in, a left-drag pans the M map, a short press does not, and the map is repainted at screen resolution."""
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    poc_page.keyboard.press("KeyM")
    poc_page.wait_for_function("() => document.getElementById('map-big').offsetWidth > 0", timeout=60000)
    shown = "() => window.__poc.state().mapShown"
    whole = poc_page.evaluate(shown)
    whole_w = whole["x1"] - whole["x0"]
    box = poc_page.eval_on_selector("#map-big", "e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }")
    centre = (box[0] + box[2] / 2, box[1] + box[3] / 2)
    poc_page.mouse.move(*centre)
    poc_page.mouse.wheel(0, -400)
    poc_page.wait_for_function(f"(w) => {{ const s = ({shown})(); return s.x1 - s.x0 < w * 0.7; }}", arg=whole_w, timeout=60000)
    before = poc_page.evaluate(shown)

    poc_page.mouse.down()
    poc_page.mouse.move(centre[0] + 2, centre[1] + 1)
    poc_page.mouse.up()
    assert poc_page.evaluate(shown) == before   # under the threshold: a click, not a drag

    poc_page.mouse.move(*centre)
    poc_page.mouse.down()
    poc_page.mouse.move(centre[0] + 120, centre[1] + 60, steps=6)
    poc_page.mouse.up()
    after = poc_page.evaluate(shown)
    assert after["x0"] < before["x0"] and after["z0"] < before["z0"]   # dragged right and down: west and north come in
    assert abs((after["x1"] - after["x0"]) - (before["x1"] - before["x0"])) < 1e-6

    sharp_fits = """() => {
      const st = window.__poc.state(), s = st.mapShown, sh = st.mapSharp, c = document.getElementById('map-big');
      return !!sh && sh.box.x0 <= s.x0 + 1e-6 && sh.box.x1 >= s.x1 - 1e-6 && sh.box.z0 <= s.z0 + 1e-6 && sh.box.z1 >= s.z1 - 1e-6
        && Math.abs(sh.pxPerMetre - c.width / (s.x1 - s.x0)) < 0.01 * sh.pxPerMetre;
    }"""
    poc_page.wait_for_function(sharp_fits, timeout=120000)
    assert errors == []
```

  (In M mode the map fills the canvas, `ox = 0`, so `canvas.width / shownWidth` is the map's pixels per metre.)

- [ ] **Step 2: Run** `pytest tests/test_poc_webgpu_zuerich.py -k "big_map" -x` in the foreground (generous timeout);
  the new test and the existing big-map tests (`test_map_key_toggles_big_map`, `test_held_tab_shows_the_full_screen_map`,
  the double-click beam test, `test_big_map_zooms_with_the_wheel_and_resets_when_closed`) pass.

- [ ] **Step 3: Commit** `test(poc): Zürich map drag and sharp repaint (#1987)`

---

### Task 6: Changelog

**Files:** `poc/webgpu-zuerich/CHANGELOG.md`

- [ ] **Step 1:** Under `## [Unreleased]` → `### Added`, newest first, with the time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `YYYY-MM-DD HH:MM` Die grosse **Karte** (<kbd>M</kbd>, <kbd>Tab</kbd>) lässt sich mit gedrückter **linker Maustaste verschieben**, und sie bleibt beim **Zoomen scharf**: Strassen, Wasser und Grün werden in Bildschirmauflösung neu gezeichnet statt vergrössert.
  - en: Drag the big **map** (<kbd>M</kbd>, <kbd>Tab</kbd>) with the **left mouse button** to move it, and it stays **sharp when zoomed**: roads, water and green are redrawn at screen resolution instead of enlarged.
```

- [ ] **Step 2: Commit** `docs(poc): changelog for the Zürich map drag and sharp zoom (#1987)`

---

### Task 7: Final check

**Files:** none (verification only)

- [ ] Run `node --test tests/poc-zuerich-map-math.test.mjs tests/poc-zuerich-map-green.test.mjs` and the big-map
  Playwright tests from Task 5 — all green, no console errors.
- [ ] Manually (or by screenshot): zoom to 8× on the M map — road edges are crisp after the short settle; dragging moves
  the map smoothly; a double-click on a street still beams.
