# Zürich roof colours from the SWISSIMAGE aerial photo (#1630)

> **Superseded 2026-12-22** for data access, sampling and the plan by `docs/superpowers/specs/2026-12-22-zuerich-aerial-ground-roofs-design.md` and `docs/superpowers/plans/2026-12-22-zuerich-roof-photo-shared-bake.md` (shared bake with #2439). The page rules of the spec still hold.

## Intent

From the air the Zürich WebGPU PoC (`poc/webgpu-zuerich/`) reads "very Roman and too uniform": every roof colour is a
palette draw (`js/zuerich-roof-colours.js`, by GWR year band, roof shape, building class and an id hash). The maintainer
wants each building's **real** roof colour, taken from the swisstopo SWISSIMAGE orthophoto, with the palette kept as the
fallback for buildings the photo cannot answer.

## Goals

- A pipeline step samples SWISSIMAGE 10 cm inside every building's roof outline and stores one robust colour per
  building (`pc`, `"#rrggbb"`) plus, for roofs the page draws flat, a material class (`pm`: `gravel` / `green` /
  `tiles` / `metal`) in the world data.
- The values reach the page through the tiles (#1551): a building record in a tile JSON is the world.json record, so
  extra keys flow through `cutWorld` unchanged (`js/zuerich-tile-cut.js:393-395` pushes the record itself).
- `roofStyle` uses `pc` / `pm` when present; the palette (and the OSM `rc`) stay the fallback.
- The committed tiles in `poc/webgpu-zuerich/data/tiles/` carry the photo colours after this issue (not only the tool).
- Attribution: SWISSIMAGE © swisstopo in `CREDITS.md` (PoC Zürich line) and in `data/meta.json` `sources`.

## Non-goals

- No orthophoto texture on roofs (no draping), no ground imagery in the PoC.
- No change to the main game, the generated-world service or #1338's planned `pipeline/roof_ortho.py`.
- No change to roof shapes, the landmark models, or the far city's grey boxes.
- The test fixture `tests/fixtures/poc-zuerich/world.json` is **not** re-sampled: the palette tests measure the palette
  mix on it and must keep doing so.

## Anti-goals

- Roofs that come out as tree-green or shadow-black because a tree or a neighbour's shadow covers part of the roof.
- Loud, overexposed colours: the photo is taken in full sun, the scene lights the roof again.
- A build step that needs the 1.9 GB Switzerland extract just to recolour roofs.
- A pipeline run that eats the agent box: memory stays far below 1 GB.

## Constraints found in the repo and the data

- SWISSIMAGE 10 cm is on swisstopo STAC, collection `ch.swisstopo.swissimage-dop10`, one cloud-optimised GeoTIFF per
  1 km LV95 square, several survey years per square (probed 2026-12-11: square 2683-1247 has 2019, 2022 and 2025; the
  2025 0.1 m asset is 67 MB, `accept-ranges` served). The frame `2679000 1243500 2687500 1250000`
  (`poc/webgpu-zuerich/data/meta.json` `bbox.lv95`) touches 9 x 7 = 63 squares: about 4.2 GB to download.
- `pipeline/terrain.py:66` `swiss_tiles(bbox, cache, gsd, collection)` already lists a STAC collection, keeps the newest
  year per square and downloads into a cache, matching the `_<gsd>_` name pattern. The dop10 names fit it
  (`swissimage-dop10_2025_2683-1247_0.1_2056.tif`).
- World coordinates: `x = E - E0`, `z = N0 - N` (`pipeline/geo.py:39-43`); `origin.E` / `origin.N` are stored in both
  `world.json` and `meta.json`, so the tool needs no projection library.
- A building record: `{ id, h, roof, palette, rect, ring, addr, st, rh, hsrc, rc? }`; `roof` is `flat` or a pitched kind;
  `rc` is the OSM roof colour (`pipeline/world_buildings.py:56`).
- `roofStyle(building, row)` (`js/zuerich-roof-colours.js:150-169`) returns `{ kind, tone, base, weather }`; the caller
  `js/zuerich-buildings.js:339` puts it on the roof vertices (`setRoofTint`). Kinds: `clay, eternit, sheet, copper,
  gravel, green, bitumen`.
- The palette is deliberately dark: "the scene's light lifts a roof by about a factor of two"
  (`poc/webgpu-zuerich/README.md:470`). A photo colour, seen in sunlight already, needs the same damping.
- The full-frame `build/world.json` is a build artefact, not committed; the committed per-tile JSONs are the page's data.
- `rasterio`, `numpy`, `shapely` are already pipeline requirements (`pipeline/requirements.txt`).

## Approaches considered

1. **Pipeline sampler that writes into the world data and can also patch the committed tiles (chosen).** A pure sampling
   core plus two CLI modes: `world` (adds `pc`/`pm` to a `world.json`, the issue's "in the world data"; the tiler carries
   them into tiles on the next full build) and `tiles` (adds them to the already-cut `data/tiles/*.json` in place, so this
   issue ships real colours without rebuilding the world from the extract). One sampling rule, two entry points.
2. **A sidecar `roofs.json` joined by the tiler, like `gwr.json`.** Cleaner separation, but adds a required tiler input,
   a new subset per tile and a new page lookup; and the shipped tiles still need a full re-tile from `build/world.json`,
   which is not in the repo.
3. **Client samples WMTS tiles at runtime.** No pipeline work, but the roofs are merged geometry built per tile; every
   tile would need image fetches and canvas reads before its roofs could be coloured, and the PoC would depend on
   `wmts.geo.admin.ch` at runtime. Rejected.

## Design

### A. Sampling core (`pipeline/roof_photo.py`)

Pure functions, numpy in, values out, unit-tested on synthetic arrays:

- `roof_pixels(rgb, transform, ring_lv95)`: the pixels whose centre lies inside the ring shrunk by `EDGE = 0.5` m
  (shapely `buffer(-0.5)`; an empty shrink falls back to the ring itself). Returns an `(n, 3)` uint8 array.
- `masks(pixels)`: `shadow` where Rec. 709 luma < `SHADOW_LUMA = 40`; `vegetation` where excess green
  `2G - R - B > VEG_EXG = 20` and `G > R`.
- `sample_roof(pixels, flat)` -> `{"pc": "#rrggbb", "pm": ...}` or `None`:
  - Drop shadow pixels. Vegetation share `v` = vegetation pixels / remaining.
  - Flat roof with `v >= GREEN_SHARE = 0.4`: a green roof. `pc` = per-channel median of the vegetation pixels, `pm = "green"`.
  - Otherwise drop the vegetation pixels too (trees over the eaves). Fewer than `MIN_PIXELS = 200` left (2 m² at 10 cm)
    -> `None`, the palette stays.
  - `pc` = per-channel median of the kept pixels.
  - Flat roofs only, `pm` from the median colour and the luma spread of the kept pixels: `tiles` if hue is 0-40° and
    HSV saturation >= `TILE_SAT = 0.3`; `metal` if saturation < `GREY_SAT = 0.12` and luma standard deviation <
    `SMOOTH_STD = 12` (sheet metal is smooth); else `gravel`. Pitched roofs get no `pm`.
- `group_by_square(buildings, origin)`: buildings keyed by the 1 km LV95 square that holds their `rect` centre. A building
  across a square edge is sampled from its centre square only (the median of the part inside is enough).

### B. Driver and CLI

- `terrain.swiss_hrefs(bbox, gsd, collection)`: the STAC listing half of `swiss_tiles` split out (newest href per
  square, keyed by square id `"2683-1247"`) and `terrain.swiss_download(href, cache)` (the download half: `.part` file,
  rename, skip when cached) split out of `swiss_tiles`; `swiss_tiles` calls both and keeps its behaviour. This lets the sampler
  download one square at a time instead of all 4.2 GB up front.
- `sample_buildings(buildings, origin, cache, keep=False)`: lists the squares via `terrain.swiss_hrefs(bbox,
  0.1, "ch.swisstopo.swissimage-dop10")` (`bbox` = lon/lat: `world["bbox"]` in world mode, `meta["bbox"]["lonlat"]` in
  tiles mode) and handles them **one square at a time** (download, open with rasterio, a windowed
  read per building over its ring's bounding box, sample, close, delete the file unless `keep`). Writes `pc` (and `pm`) on
  the building dicts in place; returns counts `{sampled, green, no_pixels, no_square}`.
  A failed square (HTTP or raster error) is logged and skipped: its buildings keep the palette.
- `python pipeline/roof_photo.py world --world W --out OUT --cache DIR [--keep]`: loads `world.json`, samples, writes it
  back, appends `"Roof colours: SWISSIMAGE © swisstopo"` to `sources` once.
- `python pipeline/roof_photo.py tiles --tiles DIR --meta META --cache DIR [--keep]`: loads every `DIR/*.json`, samples
  all their buildings in one pass (grouped by square, not by tile), writes each tile JSON back with the same
  `separators` the tiler uses (`JSON.stringify` default, i.e. compact), and appends the same source line to `META`'s
  `sources`.
- Both modes log the counts and the share sampled; peak memory stays one window plus the building list (run under
  `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`).

### C. The page (`js/zuerich-roof-colours.js`)

- `roofStyle` checks, in order: a valid photo colour `pc` (tone `'photo'`), then the OSM `rc` (tone `'osm'`), then the
  palette. The photo wins over OSM because it is measured; `roof:colour` tags are coarse ("red").
- Photo kind: `PHOTO_KIND[pm]` when `pm` is set (`green -> green`, `gravel -> gravel`, `tiles -> clay`, `metal -> sheet`),
  else `osmKind(rgb, pitched)` (renamed in place to `colourKind`, same rule, since both mapped colours use it).
- Photo base: each sRGB channel times `PHOTO_GAIN = 0.5` (the README's "factor of two"), then clamped to 0..1. No hue
  change, no id-hash shift: the variation is real now.
- Photo weather: `WEATHER[kind][0] * 0.5`: the photo already shows soot and moss, the material adds only a little grain.
- A flat roof with `pm = "tiles"` is clay-coloured: the #1785 rule "a roof drawn flat is never tile-coloured" was about
  guessing; here the photo says so.

### D. Data, credits, docs

- Run mode `tiles` on `poc/webgpu-zuerich/data/tiles` with `data/meta.json`; commit the patched tiles and meta.
- `CREDITS.md` line 40 (WebGPU PoC Zürich): add "roof colours sampled from SWISSIMAGE 10 cm © swisstopo".
- `poc/webgpu-zuerich/README.md`: the roof-colours bullet (line 470) gains the photo rule and the two build commands.
- `CHANGELOG.md` `[Unreleased]`: one player-facing line.

## Left to the builder

- The exact `PHOTO_GAIN` after one look from the Vogelschau camera (`V`) over the Altstadt; 0.4-0.6 is the expected range.
  Change the constant and its test together.
- Whether a windowed read uses `rasterio.windows.from_bounds` or a pixel window computed by hand.

## Acceptance criteria

- `pipeline/roof_photo.py`'s sampler returns the median roof colour for a plain roof, ignores shadow and tree pixels
  at the edge, classifies a mostly green flat roof as `green`, a smooth grey flat roof as `metal`, a rough grey one as
  `gravel`, a red-orange flat one as `tiles`, gives pitched roofs no `pm`, and returns `None` under 200 usable pixels.
- `world` mode adds `pc`/`pm` and the source line once; `tiles` mode patches every tile JSON and `meta.json`; a failed
  square leaves its buildings without `pc` and the run completes.
- `roofStyle` uses `pc` before `rc` before the palette; `pm` sets the kind; the base is the photo colour times
  `PHOTO_GAIN`; buildings without `pc` style exactly as before.
- At least 90 % of the buildings in `poc/webgpu-zuerich/data/tiles/*.json` carry a valid `pc`.
- `CREDITS.md` and `data/meta.json` name SWISSIMAGE © swisstopo.
- `node --test tests/*.test.mjs` and `python -m pytest pipeline/tests` pass.
