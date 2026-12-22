# Zürich PoC: ground surfaces and roof colours from one aerial-photo bake (#2439, #1630)

Supersedes the data-access and sampling parts of `2026-12-11-zuerich-roof-photo-colours-design.md` (#1630); its page
rules (`pc`/`pm`, `PHOTO_GAIN`, `roofStyle` order) stay as written there.

## Intent

The Zürich PoC's ground is procedural: one asphalt shader for every road and footway
(`poc/webgpu-zuerich/js/zuerich-materials.js:136`), and terrain vertex colours on a 4 m grid that are grey within 25 m of
a building or road and green elsewhere (`js/zuerich-ground.js:101-134`, `js/zuerich-pavement.js:7`). Roofs come from a
palette. The maintainer decided on 2026-12-22:

- **Hybrid ground**: a material map and a low-resolution colour/wear map per tile from the SWISSIMAGE aerial photo, with
  cars, crowns, shadows and markings filtered out; tileable CC0 PBR textures up close, blended into the aerial colour
  with distance. Not the raw photo on the ground.
- **One shared aerial-photo bake** per tile feeds the ground maps (#2439) and the roof colours (#1630).

## Anti-goals

- Burnt-in cars, shadows, zebras or lane lines on the ground (zebras would double, shadows contradict the game sun).
- A second download and a second masking code path for roofs.
- A bake that needs the 1.9 GB Switzerland extract, or more than 2 GB of memory.
- New packages, a bundler, or a runtime dependency on a swisstopo service.
- A material per tile (the PoC shares one material per key, `js/zuerich-material-cache.js:1-3`).

## Evidence (measured 2026-12-22, samples only)

**Source.** swisstopo STAC `ch.swisstopo.swissimage-dop10`: the frame (`meta.json` `bbox.lv95` 2679000 1243500 2687500
1250000) touches 9 x 7 = 63 squares of 1 km (the tile grid adds slivers of 1-3 m of 17 more at the west and north edge);
every one of the 80 has the years **2019, 2022 and 2025**. A 0.1 m asset is 66-70 MB
(4 probed), the 2 m asset 150-205 kB. The files are **cloud-optimised GeoTIFFs** (JPEG YCbCr q95, 256 px blocks,
overviews 2/4/8/16/32) served with range requests: a 500 m window read over HTTP takes 9.8 s at 0.1 m, **1.4 s at 0.2 m**,
0.4 s at 0.4 m. So the bake reads overview levels and never downloads a whole file: about 17 MB per square and year at
0.2 m, **about 3.2 GB for 63 squares x 3 years** (estimated from the file size / 4), against 12.7 GB for the full files.

**Licence.** swisstopo free geodata (OGD): use, processing and redistribution allowed, a source line is mandatory
("© swisstopo"). The City of Zürich publishes no recent orthophoto of its own (it points at the canton's). The canton's
orthophoto (5 cm, summer 2024/25, leaf-on; spring 2021/22 leaf-off) is "OGD, freie Nutzung und Weitergabe", served as WMS
`wms.zh.ch/OrthoZHWMS` and as GeoTIFF orders of at most 4 km2: finer, but no bulk access and no stated attribution text.
**swisstopo stays the source.**

**The three years differ, and that is the filter.** Looking at the same 120 m crop: 2019 and 2025 are leaf-off flights with
long shadows in different directions, 2022 is leaf-on with short shadows. Cars stand elsewhere each year. Roofs lean
differently per year (not a true orthophoto), the ground does not. Measured on one 500 m window in the old town (the worst
case: narrow lanes, 46 % building footprint), Otsu shadow threshold on the road pixels:

| | 2019 | 2022 | 2025 | usable in at least one year |
|---|---|---|---|---|
| carriageway in shadow | 44 % | 31 % | 29 % | **88 %** |
| footway in shadow | 71 % | 52 % | 75 % | 65 % |

Lit asphalt has luma 127-139, shaded 32-43 (a factor of about 3.3). A per-pixel median over the usable years gives a clean
carriageway on the wide streets; markings stay burnt in and are removed as outliers (14 % of road pixels dropped by a
"more than 22 luma off the 3.6 m median" rule).

**OSM knows the surface better than the photo.** Overpass, all `highway` ways in the frame: 45,369 ways, **74 % carry
`surface`**; residential 98 %, tertiary/secondary/primary 100 %, pedestrian 95 %, footway 76 %, service 53 %. Values:
asphalt 23,678, paving_stones 2,463, sett 1,546, concrete 1,315, compacted 1,141, gravel 703, fine_gravel 699, ground 602.
A first-guess colour rule on the photo calls 76 % of road-ribbon pixels asphalt and 70 % of OSM grass parks grass; sett
cannot be told from asphalt at 0.2 m. So: **OSM `surface` decides on ways and tagged areas, the photo decides where OSM is
silent** (41 % of the sample window is neither building nor way), and the agreement between the two is the quality number.

**Sizes.** One 512 x 512 colour map as WebP q80: 36 kB (JPEG 60 kB, PNG 300 kB); the unfiltered material PNG 40 kB.
221 tiles: about 8 MB colour plus at most 9 MB material (the tiles are 44 MB today). Unoptimised numpy bake of one tile at
0.4 m: 20 s.

**Page.** No texture is used on the ground today. three 0.187 comes from jsdelivr (`index.html:14-17`); `vendor/` has no
KTX2 or basis files, the CDN path has `KTX2Loader.js` and the 527 kB transcoder. three 0.187 has
`userData(name, 'texture')` (`UserDataNode` over `ReferenceNode`, read in the source): a per-object texture on a shared
material. Tiles in reach: up to 45 at the default 1500 m, 24 at 1000 m (`README.md:483-491`). The roads carry `cls`, `w`,
`mark`, `origId`, no surface (`js/zuerich-tile-cut.js:154`).

## Design

### A. OSM surfaces (`pipeline/surface_osm.py`)

A sidecar in the house pattern (`--pbf cut --meta`): reads `surface` from `highway` ways and from closed ways / areas
that carry `surface` (`highway=pedestrian`, `place=square`, `amenity=parking`, `leisure=pitch|playground`,
`landuse`). Material ids, shared by pipeline and page:

| id | material | OSM `surface` |
|---|---|---|
| 0 | asphalt | asphalt, paved, chipseal |
| 1 | sett | sett, cobblestone, unhewn_cobblestone |
| 2 | paving | paving_stones, concrete, concrete:plates, concrete:lanes, stone |
| 3 | gravel | fine_gravel, gravel, compacted, pebblestone |
| 4 | grass | grass, grass_paver |
| 5 | soil | ground, dirt, earth, unpaved, mud, sand, woodchips |

Other values (wood, metal) give no id. Outputs: `sf` (the id) on the tile road records, **written only when not 0** (absent
means asphalt), patched in place by `origId`; and `poc/webgpu-zuerich/data/surfaces.json` (`SFC1`: the area rings in world
metres with their id) for the bake, not loaded by the page.

### B. Shared aerial reader (`pipeline/aerial.py`)

`read_years(box_lv95, res)` returns `{year: uint8 (3, H, W)}` for every survey year of the squares under the box, read
from the COG overviews through `/vsicurl/` and mosaicked (a tile box is not aligned to the km squares: the grid starts at
E 2678999.01, N 1250003.0). `masks(rgb)` gives shadow (luma under the Otsu threshold of the ground pixels, clamped to
60-100) and vegetation (ExG = 2G - R - B over 20). Both consumers use only this module to touch SWISSIMAGE.

### C. Ground maps (`pipeline/ground_photo.py`), per tile

Worked at 0.4 m over the tile box plus an 8 m margin.

1. **Composite**: per pixel the median of the years that are neither shadow nor vegetation there. A pixel with no usable
   year takes the brightest year times the tile's lit/shadow gain and counts a quarter in the filter below.
2. **Outliers** (cars, markings, people): more than 22 luma off the 3.6 m median, or yellow paint (hue 40-65 degrees,
   saturation over 0.35), are dropped.
3. **Colour map**: a normalised 2 m box filter over the kept ground pixels; building footprints (grown 1 m) are filled from
   the nearest ground so a wall edge does not bleed black. Resampled to **512 x 512, texel centres on the box edges**
   (pitch 500 / 511 m), so neighbouring tiles share their edge texels. Written as `tiles/<id>.gc.webp` (RGB, q80).
4. **Material map**: the OSM prior first (road ribbons by `sf` and width, surface areas, park ground, forest = soil), the
   photo rule elsewhere: green in at least two years = grass; warm, saturation over 0.12, luma over 110 = gravel; luma over
   150 and saturation under 0.10 = paving; else asphalt. A 1.4 m majority filter; buildings and water = 255. Written as
   `tiles/<id>.gm.png` (8-bit, the id per pixel).
5. **Coarse map**: every tile's colour map shrunk to 64 px and stitched: `data/ground-coarse.webp` (1088 x 832, 8 m).
6. **Report** `build/ground-report.json`: per tile the share of ground pixels with a usable year, and the confusion matrix
   of the photo rule against the OSM prior. `index.json` gets `ground: { px: 512, classes: [...] }` and `gnd: 1` per tile.

### D. Driver (`pipeline/aerial_bake.py`)

`tiles --tiles DIR --meta META --surfaces FILE --cache DIR [--only ground|roofs] [--ids ...]`: per tile one
`read_years` at 0.2 m, then the ground maps (from the 2x reduced stack) and, once #1630's sampler is in, the roof colours
of the tile's buildings from the same arrays. Tiles whose outputs exist are skipped (a stopped run resumes). The real run
is a post-merge step on `agent-jobs` under `MemoryMax=2G`: about 3.2 GB of range reads and 40-90 minutes.

### E. Roofs (#1630)

`roof_photo.sample_roof` as designed on 2026-12-11, fed per year from the shared stack at 0.2 m (`MIN_PIXELS` 50 = 2 m2).
New against the 2026-12-11 design, answering the maintainer's note of 2026-12-14 (roofs turning green, grey tiles):

- The colour comes from the first year that yields one, **least green year first** (leaf-off: bare crowns do not hide the
  roof).
- `pm = green` needs green in two years; a pitched roof whose median is green (hue 70-170 degrees, saturation over 0.2)
  yields nothing and keeps the palette.
- A weathered grey tile roof stays grey: that is what the roof looks like from above.

`pc`/`pm` are written by the driver onto the tile building records (and by a `world` mode onto a `world.json`).

### F. Page: aerial colour on the ground (part 4)

- `fetchTile` also loads the two maps when `index.tiles[id].gnd`; a failed map leaves the tile as today.
- Terrain and road meshes get `userData.groundColour` / `groundMaterial` (textures, disposed with the tile); the shared
  `terrain` and `roadSurface` materials read them with `userData(..., 'texture')` and map
  `uv = fract((positionWorld.xz - grid origin) / 500)` onto the texel centres. Fallback if that does not hold on both
  backends: one material per tile from the cache (as the photo facades do, `js/zuerich-material-cache.js:29`).
- The aerial colour, damped by `AERIAL_GAIN` (start 0.5, as `PHOTO_GAIN`), replaces the vertex colour tone of the
  terrain and tints the asphalt; wetness, puddles and the canyon bounce stay. The coarse ground reads the coarse map.
- **Coexistence**: only `colorNode` / `roughnessNode` / `normalNode` change. The metre grid (PR#2420) lives in
  `emissiveNode` and stays untouched; zebras, bike lanes and tram rails (PR#2432) are their own meshes 0.04 m above the
  ribbon with a polygon offset (`zuerich-materials.js:224-229`) and stay on top. The bake removes the photo's own markings.

### G. Page: PBR detail up close (part 5)

Six CC0 materials as two `DataArrayTexture`s of 512 x 512 layers (albedo; normal + roughness): about 17 MB of GPU memory
and 2 sampler bindings instead of 12. Terrain takes the id from the material map (nearest, the lookup warped by noise so
1 m steps do not show), a ribbon from a per-vertex `sf` attribute. Detail = albedo divided by its mean, times the aerial
colour; it fades out by pixel footprint as today's grit does (`fadedDetail`). Candidate set (ambientCG, existence checked):
Asphalt004, PavingStones070 (sett), Concrete034 or Poly Haven `concrete_pavement` (paving), Gravel023, Grass004; soil open.
No KTX2 in this step. Credits: CC0, a line in `CREDITS.md` and the PoC's LICENSE notes.

## Budgets

| | value |
|---|---|
| Repo data | at most 20 MB for 442 map files plus the coarse map |
| GPU, tile maps | 1.66 MB per tile (RGBA8 512 with mips + R8 512): 75 MB at 45 tiles, 40 MB at 24 |
| GPU, detail set | 17 MB |
| Tile build | map decode off the main thread (`createImageBitmap`); no build step over the 25 ms limit |
| Frame time | no more than 1 ms over main on the GPU browser at the Limmatquai, both backends |

## Split

#2439 is too large for one run (bake, data, two shader steps). Parts, each its own issue, in this order:

1. **OSM surfaces** (#2442, A): `plans/2026-12-22-zuerich-osm-surfaces.md`.
2. **Shared reader** (#2443, B): `plans/2026-12-22-zuerich-aerial-reader.md`.
3. **Ground maps and driver** (#2444, C, D): `plans/2026-12-22-zuerich-aerial-ground-bake.md`. After 1 and 2.
4. **Aerial colour on the page** (#2445, F). After 3 has run on the real data.
5. **PBR detail** (#2446, G). After 4.

#1630 (roofs, E): `plans/2026-12-22-zuerich-roof-photo-shared-bake.md`, after 3. Parts 4 and 5 get their plans once the
maps exist and PR#2420 / PR#2432 have landed: both PRs edit `zuerich-materials.js`, and the shader constants need real
maps to look at.

## Testing

Pure cores on synthetic rasters (pytest) and node tests for the page's pure modules; the real run reports coverage and
agreement; the page parts are checked in the GPU browser on WebGPU and `?webgl=1`.
