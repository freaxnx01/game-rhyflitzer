# Vehicle gallery: pre-rendered thumbnails (#794) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "Choose car → All" shows every tile's picture from committed WebP files instead of loading 21 glTF models (12.4 MB) and taking a live GPU photo of each.

**Architecture:** A pure helper in `carselect.js` maps (vehicle, paint) to `./assets/thumbs/<id>[-<paint>].webp`. A Playwright script (`scripts/thumbs.py`) photographs every vehicle × paint with the game's own `photoVehicle` and writes those files. The gallery sets `<img src>` straight away; the live photo stays only as a per-tile fallback when a file is missing.

**Tech Stack:** Vanilla JS ES modules, three.js (vendored via importmap), `node --test`, Python Playwright (pytest, `tests/conftest.py` `server` fixture).

**Spec:** `docs/superpowers/specs/2026-12-08-gallery-prerendered-thumbs-design.md`

## Global Constraints

- Game code lives in `game.js` (not `index.html`), see `AGENT-NOTES.md`.
- No new dependencies, no `package.json` changes, no build step.
- File names: `assets/thumbs/<id>.webp` (not paintable), `assets/thumbs/<id>-<paint>.webp` (paintable) — same split as `thumbKey` (`carselect.js`).
- Framing unchanged: `THUMB = { w: 320, h: 200, fov: 30, yaw: 0.75, pitch: 0.28, margin: 1.08 }`, `thumbView`, the studio scene at `game.js:6857-6858`.
- WebP quality 0.85; average file ≤ 10 KB (builder may lower quality to hit it).
- Paint a tile shows: `galleryPaint(id)` (`game.js:6860`), unchanged.
- Playwright tests run in the **foreground**; commit and push before long verification.
- CHANGELOG: one hand-written entry under `[Unreleased]` with `TZ=Europe/Zurich date '+%F %H:%M'` timestamp, 1–3 bold keywords.

## Review Focus

1. **A car added later without a regenerated thumbnail** → its tile still gets a (live) picture, the others stay instant. Pinned in Task 3 (`test_a_missing_thumbnail_falls_back_to_a_live_photo`) and the guard in Task 2.
2. **A paint the player picked** (e.g. `plum` on a paintable car) → the tile shows that paint's file, not the default. Pinned in Task 3 (`test_tiles_follow_the_chosen_paint`).
3. **Switching type chips / language re-renders the grid** → tiles keep their images, no live photo starts. Covered by Task 3's `live == 0` assertion after a chip click.
4. **Opening the gallery fetches no `.glb`** (a regression would silently restore the 12.4 MB). Pinned in Task 3 (`test_gallery_opens_from_files_without_models`).
5. **Picking a tile still loads and shows that car** (models now load only on pick). Existing `test_a_tile_picks_the_vehicle_and_returns_to_the_turntable` stays green.

---

### Task 1: `thumbUrl` and `thumbFiles` in carselect.js

**Files:**
- Modify: `carselect.js` (next to `thumbKey`, the `#626` block)
- Test: `tests/carselect.test.mjs`

**Interfaces:**
- Produces: `export const THUMB_DIR = './assets/thumbs/'`; `export function thumbName(id: string, paint: string, canPaint: boolean): string` → `'<id>.webp'` or `'<id>-<paint>.webp'`; `export function thumbUrl(id, paint, canPaint): string` → `THUMB_DIR + thumbName(...)`; `export function thumbFiles(defs: Record<string, def>): string[]` → sorted names for every `selectableIds(Object.keys(defs))` vehicle, one per `PAINTS` id when `paintable(def)`, else one.

- [ ] **Step 1: Write the failing tests** (add the four names to the import line)

```js
test('thumbName / thumbUrl: a paintable car has a file per paint, a car in its own colours one file', () => {
  assert.equal(thumbName('estate', 'silver', true), 'estate-silver.webp');
  assert.equal(thumbName('bus', 'silver', false), 'bus.webp');
  assert.equal(thumbUrl('bus', 'navy', false), './assets/thumbs/bus.webp');
  assert.equal(THUMB_DIR, './assets/thumbs/');
});

test('thumbFiles: every selectable vehicle, thirteen files for a paintable one, none for the stand-in', () => {
  const defs = { compact: { model: 'compact' }, bus: { model: 'gltf', paint: false }, estate: { model: 'gltf', paint: true } };
  const files = thumbFiles(defs);
  assert.ok(files.includes('bus.webp') && !files.some(f => f.startsWith('compact')));
  assert.equal(files.filter(f => f.startsWith('estate-')).length, PAINTS.length);
  assert.equal(files.length, 1 + PAINTS.length);
  assert.deepEqual(files, [...files].sort());
});
```

- [ ] **Step 2: Run** `node --test tests/carselect.test.mjs` — Expected: FAIL (`thumbName` is not exported).
- [ ] **Step 3: Implement** the four exports in `carselect.js` (reuse `selectableIds`, `paintable`, `PAINTS`).
- [ ] **Step 4: Run** `node --test tests/carselect.test.mjs` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(carselect): name the gallery's pre-rendered thumbnails (#794)`

---

### Task 2: Generator script, debug hooks, committed thumbnails, guard test

**Files:**
- Modify: `game.js:6873-6884` (`photoVehicle`), the `window.__mm` hooks near `game.js:6901`
- Create: `scripts/thumbs.py`
- Create: `assets/thumbs/*.webp` (generated, ~129 files)
- Test: `tests/test_car_gallery.py`

**Interfaces:**
- Consumes: Task 1's `thumbName`, `thumbFiles`.
- Produces: `photoVehicle(id: string, paint: string, type = 'image/jpeg', quality = 0.85): string` (data URL) — callers pass `galleryPaint(id)`; `window.__mm.thumbShot(id, paint): Promise<string>` — awaits `loadVehicleModel(id)`, then returns `photoVehicle(id, paint, 'image/webp', 0.85)`; `window.__mm.thumbFiles(): string[]` — `thumbFiles(VEHICLES)`.

- [ ] **Step 1: Write the failing guard test**

```python
THUMBS = ROOT / "assets" / "thumbs"   # ROOT = Path(__file__).resolve().parents[1]

def test_every_vehicle_and_paint_has_a_thumbnail(server):
    """#794: the gallery shows committed pictures; a new car or paint without `python scripts/thumbs.py` fails here."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        expected = page.evaluate("() => window.__mm.thumbFiles()")
        b.close()
    present = sorted(f.name for f in THUMBS.glob("*.webp"))
    assert sorted(set(expected) - set(present)) == [], "missing -- run python scripts/thumbs.py"
    assert sorted(set(present) - set(expected)) == [], "stray thumbnails"
    assert sum(f.stat().st_size for f in THUMBS.glob("*.webp")) / len(present) <= 10 * 1024
    assert not errors, errors
```

- [ ] **Step 2: Run** `python -m pytest tests/test_car_gallery.py::test_every_vehicle_and_paint_has_a_thumbnail -x` — Expected: FAIL (`thumbFiles` hook missing).
- [ ] **Step 3: Parametrize `photoVehicle`** with `paint`, `type`, `quality` as in Interfaces; `stepGallery` passes `galleryPaint(id)`. Add the two `__mm` hooks.
- [ ] **Step 4: Write `scripts/thumbs.py`** — docstring and browser selection like `scripts/shots.py` (`PW_CDP_ENDPOINT` → GPU browser via `tests/gpu_browser.py`, else SwiftShader with the `ARGS` of `tests/test_carselect.py`); serves the repo with `http.server` on a free port; opens the game, waits for the start car (`SETTLED` from `tests/test_carselect.py`), opens Choose car (`#carbtn`) so the stage car is the showroom; for each name in `__mm.thumbFiles()` calls `__mm.thumbShot(id, paint)` and writes the base64 payload to `assets/thumbs/<name>`. Option `--only <id>` (repeatable). Exits non-zero on any console error.
- [ ] **Step 5: Generate** `python scripts/thumbs.py` (foreground, generous timeout; under SwiftShader expect minutes) and eyeball 3 files (`hatchback-swiss.webp`, `bus.webp`, `estate-silver.webp`) — car centred, studio grey background, same framing as today's tiles.
- [ ] **Step 6: Run** the guard test — Expected: PASS.
- [ ] **Step 7: Commit** `feat(carselect): pre-render the gallery thumbnails (#794)` (script, hooks, `assets/thumbs/`, test) and push.

---

### Task 3: Gallery shows the files; live photo only as fallback

**Files:**
- Modify: `game.js:6886-6901` (`stepGallery`, `photoAttr`, `renderGallery`, `updateTile`, `openGallery`, `loadGalleryModels`, `carGallery` hook)
- Modify: `CHANGELOG.md` (`[Unreleased]`)
- Test: `tests/test_car_gallery.py`

**Interfaces:**
- Consumes: Task 1's `thumbUrl`; Task 2's `photoVehicle(id, paint, type, quality)`.
- Produces: `CAR_GALLERY.missing: Set<string>` (ids whose file failed to load), `CAR_GALLERY.live: number`; `window.__mm.carGallery()` gains `live`, and each tile's `photo` becomes `img.complete && img.naturalWidth > 0`.

Behaviour:
- `renderGallery` gives each `<img>` `src` = the live photo from `CAR_GALLERY.photos` if one exists, else `thumbUrl(id, galleryPaint(id), paintable(VEHICLES[id]))`, plus `decoding="async"`.
- `openGallery` no longer calls `loadGalleryModels`; delete `loadGalleryModels`.
- One capturing `error` listener on `#csgallery` (`addEventListener('error', fn, true)`; `error` does not bubble): for an `img` inside a `[data-id]` tile whose `src` is a thumbnail URL, add the id to `CAR_GALLERY.missing`, `loadVehicleModel(id).then(() => updateTile(id))`.
- `stepGallery` photographs only ids in `CAR_GALLERY.missing` (`nextThumb(pickableIds().filter(id => CAR_GALLERY.missing.has(id)), …)`), increments `CAR_GALLERY.live`.
- `.failed` on a tile only when the id is in `missing` and its model failed (`photoFailed`).

- [ ] **Step 1: Write the failing tests**

```python
NO_GLB = "() => performance.getEntriesByType('resource').filter(r => r.name.endsWith('.glb') && r.startTime > window.__t0).map(r => r.name)"

def test_gallery_opens_from_files_without_models(server):
    """#794: every tile has its picture within 1 s of the click, no model is fetched and no live photo is taken."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        wait_for_the_start_car(page)
        open_carsel(page)
        page.evaluate("() => { window.__t0 = performance.now(); }")
        page.click("#csgallerybtn")
        page.wait_for_function(ALL_PHOTOS, timeout=T)
        took = page.evaluate("() => performance.now() - window.__t0")
        page.click("#csgallery [data-type=sport]"); page.click("#csgallery [data-type=all]")
        g, glb = page.evaluate(GALLERY_JS), page.evaluate(NO_GLB)
        srcs = page.evaluate("() => [...document.querySelectorAll('#csgallery [data-id] img')].map(i => i.getAttribute('src'))")
        b.close()
    assert took < 1000, took
    assert glb == [] and g["live"] == 0, (glb, g)
    assert all(s.startswith("./assets/thumbs/") and s.endswith(".webp") for s in srcs), srcs
    assert not errors, errors


def test_tiles_follow_the_chosen_paint(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server, stored='{"id":"estate","paint":"plum","paintChosen":true}')
        open_gallery(page)
        src = page.get_attribute("#csgallery [data-id=estate] img", "src")
        bus = page.get_attribute("#csgallery [data-id=bus] img", "src")
        b.close()
    assert src == "./assets/thumbs/estate-plum.webp" and bus == "./assets/thumbs/bus.webp", (src, bus)
    assert not errors, errors


def test_a_missing_thumbnail_falls_back_to_a_live_photo(server):
    with sync_playwright() as p:
        b, page, errors = open_page(p, server, before=lambda pg: pg.route("**/assets/thumbs/bus.webp", lambda r: r.fulfill(status=404)))
        open_gallery(page)
        page.wait_for_function(ALL_PHOTOS, timeout=240000)
        g = page.evaluate(GALLERY_JS)
        bus = page.get_attribute("#csgallery [data-id=bus] img", "src")
        b.close()
    assert g["live"] == 1 and bus.startswith("data:image/jpeg"), (g, bus[:30])
    errors = [e for e in errors if "bus.webp" not in e and "404" not in e]   # the browser logs the failed image request
    assert not errors, errors
```

Check `open_page`'s `stored` key name and the `errors` collector in `tests/test_carselect.py` before relying on them; adjust the filter, not the assertion. Also update `test_gallery_shows_every_vehicle_with_a_photo_name_and_class`: it keeps its assertions (all tiles have a picture, none failed, spread > 12, stage car unchanged) — they must still pass against the files.

- [ ] **Step 2: Run** `python -m pytest tests/test_car_gallery.py -x -k "files_without_models or chosen_paint or missing_thumbnail"` — Expected: FAIL (`live` missing / `.glb` fetched).
- [ ] **Step 3: Implement** the behaviour above in `game.js`.
- [ ] **Step 4: Run** `python -m pytest tests/test_car_gallery.py tests/test_carselect.py` and `node --test tests/carselect.test.mjs` — Expected: all PASS.
- [ ] **Step 5: Phone check (proxy)** — one-off, not committed: phone viewport, CDP `Emulation.setCPUThrottlingRate {rate: 4}` and `Network.emulateNetworkConditions` (latency 150 ms, 1.6 Mbit/s down), cold cache: all tiles' pictures within **2 s** of the click; warm (second open after reload) within **1 s**. Record the numbers in the PR body.
- [ ] **Step 6: CHANGELOG** under `[Unreleased]` (`### Changed`): e.g. `` `YYYY-MM-DD HH:MM` **All vehicles** in Choose car shows its **pictures** at once instead of loading every car first. `` (+ German not needed: the changelog is English).
- [ ] **Step 7: Commit** `perf(carselect): gallery shows pre-rendered pictures, no model loads (#794)` and push.
