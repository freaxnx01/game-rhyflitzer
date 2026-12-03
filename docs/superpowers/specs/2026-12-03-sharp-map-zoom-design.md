# Sharp map at every zoom (#1063) - design

## Problem

`mapStatic` is baked once at 800 x 400 px (`index.html:8952`, `paintMapStatic` `:8955`, terrain in 8 px blocks) and
`drawMap()` (`:9076`) crops and scales it with `drawImage`; `mapBounds` (`:8958`) and `mapBorders` (`:8961`) are baked the
same way. The Tab map is shown up to ~1760 css px wide (`#br.full #map`, `:166`) and zooms to 8x (`ZOOMS`, `:8964`), so one
baked pixel becomes ~17 screen px. The minimap's +/- zoom (`MAP.zoom`, `mapView()` `:8965`) crops the same canvas and blurs
the same way (tester, 2026-12-03). Related, different: #802 (relief), #843 (big-map zoom, `mapzoom.js`).

## Measured cost (from `data/world_hochrhein.json` and the code)

- Scene: 3673 roads / 17299 vertices, 262 streams / 2660 vertices, 176 water polygons, 186 rail + 37 rail bridges, ~3000
  `OBB` solids (`:2320`), 41 boundary lines / 1900 vertices, the national border, ~40 labels.
- `drawMap()` runs **every frame** (`:9277`), `paintMapStatic()` only at load and on era/hide changes (`:8956`, `:9109`).
- Redrawing the whole scene as vectors every frame is ~20k path vertices + 3k rects: too much for weak GPUs/CPUs (#807).
  Baking tiles per zoom level needs 4 zoom levels x the whole map at display resolution (3520 x 1760 x 4 = 25 MB of
  canvas at 2x DPR) and still shows seams and blur between levels.

## Chosen approach: a vector base layer at display resolution, rebuilt only when the view changes

- **Logical vs backing size.** Logical map space stays 800 x 400 (`MW`, `MH`); every read of `mapC.width/height` in map
  logic (`:8951-8955`, `:8965`, `:8968`, `:8972`, `:8975`, `:8980`, `:8984`, `:9031`, `:9053`, `:9069`, `:9076`) switches
  to `MW`/`MH`. `mapC.width/height` become the backing size `round(800k) x round(400k)`, `k = backingScale(...)`:
  device px = css px x min(devicePixelRatio, 2), scaled down so the canvas stays <= 2.4 Mpx, never below k = 1. A
  `ResizeObserver` on `#map` (plus the DPR) stores the wanted k; `drawMap` applies it (a size change clears the canvas).
  Overlays (marks, route, car arrow) keep their logical pixel sizes via `mg.setTransform(k,0,0,k,0,0)` and become crisp too.
- **Base layer cache** `mapBase` (offscreen canvas): the vector scene (water, streams, `OBB`, roads, bridges, rail, labels,
  and bounds/borders while their toggles are on) painted at backing resolution for the current view. `drawMap` blits the
  matching rectangle 1:1 (`blitSrc`, rounded to whole px) then draws the overlays. Rebuilt only when `needsRebuild`:
  zoom, k, toggle flags or scene version changed, or the view left the cached rectangle. The big map caches exactly its
  view (centre only moves on a wheel step); the minimap caches 1.5x the view so following the car rebuilds rarely
  (at 2x about every 1 km of driving, at 1x never: its centre is clamped).
- **Scene painter** `paintScene(g, cv)` is `paintMapStatic`'s drawing ported to cache px (`cp(MX(x), MZ(z))`): widths use
  screen px (`max(2, w*MS*z)`, bridges `max(3, ...)`, rail 1.5 dashed 4/3, borders 2 dashed 6/4, labels 15 px) so lines do
  not balloon at 8x and text stays crisp. Polylines and `OBB` outside the cache rectangle are skipped (`bboxOverlap`),
  so a zoomed rebuild touches only what is visible.
- **Terrain shading** stays a raster, `mapShade`, but sampled in 4 px cells (20k `terrainH` samples once, was 5k) and drawn
  with `imageSmoothingEnabled` so relief tints blend instead of showing 140 px blocks at 8x. It is repainted where
  `paintMapStatic` is today (era/hide) and bumps the scene version.
- **Hooks keep their meaning.** `__mm.mapPixel(x, z)` and `__mm.mapBorderPixels()` paint the scene / borders on demand into
  an 800 x 400 scratch canvas at z = 1 and read it, so `tests/test_minimap_a3.py`, `tests/test_hideout.py` and
  `tests/test_national_borders.py` stay as they are. New `__mm.mapCrisp()` returns `{ k, w, h, rebuilds }`.

## Out of scope

Panning by drag, relief layer (#802), changing marks/overlays, the editor map, other canvases.

## Assumptions

- **A1** [high] Vector redraw on view change, not per-zoom tiles. Rejected: tiles (25 MB canvas at 2x, seams) and full
  vector redraw per frame (~20k vertices + 3k rects at 60 fps, `:9277`, #807 shows weak GPUs break on much less).
- **A2** [high] Logical 800 x 400 space stays; only the backing size changes. Rejected: re-deriving `MX/MZ`, `mapPt`,
  `mapToWorld`, `zoomAt` in device px; `mapzoom.js` and its tests (`tests/mapzoom.test.mjs`) stay untouched.
- **A3** [med] DPR capped at 2 and the canvas at 2.4 Mpx; on a 1760 css px map at DPR 2 the canvas is ~2190 px wide and the
  compositor upscales ~1.6x (still much sharper than 17x). Rejected: uncapped 3520 x 1760 (6.2 Mpx per frame blit).
- **A4** [med] Line widths and labels are constant in screen px while zooming (roads keep their true width once wider
  than 2 px). Today they scale with the zoom (labels 120 px tall at 8x). Visible change, but it is the point of the issue.
- **A5** [med] Terrain shading 4 px cells with smoothing, not vectors/contours.
- **A6** [high] Minimap rebuild overscan 1.5x; big map exactly 1x (no pan exists, `:8975`).
- **A7** [med] `mapStatic`, `mapBounds`, `mapBorders` are removed; the test hooks rebuild on demand (`:6330`, `:6483`).

## Consequences

- First open of Tab (and each wheel step) costs one scene rebuild (est. 10-30 ms at 2.4 Mpx with 20k vertices), no
  longer one blit of a pre-baked canvas; steady frames cost one backing-size blit plus overlays.
- Memory: base cache canvas = canvas size (x2.25 for the minimap's overscan, small canvas): ~10 MB at most.
- At DPR 2 the minimap canvas is 800 x 400 instead of 800 x 400 css-downscaled: no change in cost at DPR 1, 4x pixels
  only if the minimap css width exceeds 400 (never).
- Labels no longer grow with the zoom, so at 8x names look smaller relative to the roads than before.
- Terrain tint edges are smoother, slightly blurrier than the old hard blocks at 1x.
