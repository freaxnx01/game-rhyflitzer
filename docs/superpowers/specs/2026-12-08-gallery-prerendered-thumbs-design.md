# Vehicle gallery: pre-rendered thumbnails (#794) — design

## Why

Maintainer feedback (2026-11-09): "Die Fahrzeuge laden langsam in Alle/Galerie." Opening **Choose car → All**
takes a long time until every tile has its picture, and the game stalls meanwhile.

## What the gallery does today (measured 2026-12-08, headless Chromium + SwiftShader, local server)

`openGallery()` (`game.js:6895`) renders 21 empty tiles and calls `loadGalleryModels()` (`game.js:6897`), which
`await`s `loadVehicleModel(id)` for **every glTF vehicle, one after another** in `Object.keys(VEHICLES)` order (not
the tile order). The loop's `stepGallery()` (`game.js:6886`) then takes **one live photo per frame**:
`photoVehicle()` (`game.js:6873`) rebuilds the stage car as that vehicle, renders it into a corner of the WebGL
canvas, `drawImage`s that corner into a 2D canvas and calls `toDataURL('image/jpeg')`.

| Measure | Value |
|---|---|
| glTF files fetched on open | 21 files, **12.4 MB** (`assets/*.glb`, 187–953 KB each) |
| Network time for all 21 (local server, warm) | ≈ 1 s — not the bottleneck locally |
| Click → first photo | 167 s (SwiftShader) |
| Click → all 21 photos | 221 s (SwiftShader) |
| Longest main-thread task | **159 s**, starting at the click |
| CPU profile, 305 s in `photoVehicle` | **`toDataURL` 255 s** (synchronous GPU readback forced by copying the WebGL canvas), `getProgramInfoLog` 34 s (first use of every car's shader programs under the studio lights), `texSubImage2D` 14 s (first texture upload) |
| Model loads | Interleaved with the photos: `rally` waited 62 s behind photo work |

SwiftShader inflates GPU work by orders of magnitude, so the absolute seconds do not transfer to a real device. The
**attribution** does: the cost is the live photo pipeline (GPU readback + shader compile + texture upload per car,
on the main thread), plus 12.4 MB of downloads on a cold cache — on a phone over mobile data that alone is several
seconds before the last picture can appear. A phone could not be measured from here (no GPU, no device).

## Goals

- "All" shows every tile with a picture within about 1 s on desktop, warm cache.
- No main-thread stall over 100 ms while the gallery fills.
- The tiles look as they do today: same framing (`THUMB`, `thumbView`), same studio, same paint rule (a paintable car
  shows in the paint a pick would give it, `galleryPaint`, `game.js:6860`).

## Non-goals

- Changing the gallery's layout, chips, order or the turntable.
- Changing how the picked car's model loads (`selectVehicle` → `wantVehicleModel`, `game.js:6823`).

## Anti-goals

- A gallery that is fast but shows a different-looking car than the one the player will drive (wrong paint).
- Downloading every model "in the background" anyway — that keeps the 12.4 MB cost, just hidden.

## Approaches

1. **Pre-rendered thumbnails committed under `assets/thumbs/` (chosen).** A script drives the real game and saves
   each vehicle's gallery photo as WebP, once per paint for paintable cars. The gallery sets `<img src>` straight
   away; no model, no WebGL work. ~21 small image requests (~5–10 KB each) instead of 12.4 MB and a GPU readback per
   tile. Cost: ~129 files in the repo (≈ 1 MB) that must be regenerated when a car model, paint or `THUMB` changes —
   enforced by a node test that every expected file exists.
2. **Keep live photos, make them cheaper**: load in tile order, `Promise.all` the fetches, render into a
   `WebGLRenderTarget` + `readPixels` async (PBO), cache in IndexedDB. Removes some stall, but the first open still
   downloads 12.4 MB and compiles 21 cars' shaders; IndexedDB only helps the second session. Cannot meet the phone
   case. Rejected.
3. **Lazy live photos in view order with a placeholder silhouette.** Better perceived speed, same total cost and the
   same stall per photo. Rejected.

## Design

- **File layout.** `assets/thumbs/<id>.webp` for a car that is not paintable, `assets/thumbs/<id>-<paint>.webp` for a
  paintable one — the same split as `thumbKey` (`carselect.js`). New pure helper in `carselect.js`:
  `thumbUrl(id, paint, canPaint)` → `./assets/thumbs/<id>.webp` / `./assets/thumbs/<id>-<paint>.webp`, plus
  `thumbFiles(defs)` listing every expected file name (selectable vehicles × paints for paintable ones).
- **Gallery.** `renderGallery()` puts `src="${thumbUrl(...)}"` and `loading="eager"` `decoding="async"` on each
  tile's `<img>`. `openGallery()` no longer calls `loadGalleryModels()`; that function goes.
- **Fallback.** A tile whose image fails to load (a new car without a regenerated thumbnail) falls back to today's
  live photo for that one car: its `img` `error` event loads that car's model (`loadVehicleModel`) and queues it
  for `stepGallery()`, which only photographs cars on that queue. So the live path stays, but only runs for a missing
  file — normally never.
- **Generator.** `scripts/thumbs.py` (Playwright, same browser selection as `scripts/shots.py`): opens the game,
  for each selectable vehicle loads its model and, per paint for paintable ones, calls a new debug hook
  `window.__mm.thumbShot(id, paint)` that returns `photoVehicle`'s output encoded as `image/webp` (quality 0.85),
  and writes the bytes to `assets/thumbs/`. `photoVehicle` takes the paint and the MIME type as arguments instead of
  reading `galleryPaint` and hard-coding JPEG.
- **Guard.** A Playwright test in `tests/test_car_gallery.py` reads `window.__mm.thumbFiles()` (the game's
  `thumbFiles(VEHICLES)`; `VEHICLES` is assembled in `game.js`, so a node test cannot see it) and compares it with
  the directory listing of `assets/thumbs/`: no missing file, no stray file. Adding a car or paint without running
  the script fails CI with the missing names.
- **Debug hook.** `window.__mm.carGallery()` gains `live` — how many live photos this session took — so a test can
  assert the gallery opened without one; a tile's `photo` flag now means its image has loaded
  (`img.complete && img.naturalWidth > 0`), not merely that `src` is set.

## Phone target

Set from the measurements, not measured on a device: with ~21 images of ≤ 10 KB, a phone on a cold cache shows every
picture within **2 s**, warm within **1 s**. Verified headless with 4× CPU throttling and a "fast 3G"-class network
profile as a proxy.

## Left to the builder

- WebP quality (0.85 suggested) as long as the average file stays ≤ 10 KB.
- Whether `thumbs.py` takes `--only <id>` (handy, not required).
