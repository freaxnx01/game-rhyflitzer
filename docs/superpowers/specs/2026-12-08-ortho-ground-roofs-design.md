# Orthophoto ground and roof colour in generated worlds (#1338)

## Intent

A player who generates their own Gemeinde in the region editor drives first to their own house. Shape and roof
already come from swisstopo/OSM (#1316), but the ground around the house is the generic tiled grass and the roof
colour is a palette draw. Real aerial imagery (swisstopo SWISSIMAGE, open data, attribution only) fixes both:

- **Ground near buildings** (main value, seen from the car): driveway, lawn, gravel, pool and garden paths where they
  really are.
- **Roof colour** (secondary, seen from hills, the helicopter and the map): the roof takes its real colour.

Scope: **editor-generated worlds only** (`?world=<id>`). The bundled Hochrhein/Ehrendingen worlds stay unchanged.

## Goals

- In a generated world, the terrain within ~25 m of a building shows the SWISSIMAGE orthophoto (0.25 m/px), fading
  into the normal grass between 12 m and 25 m from the nearest building.
- In a generated world, every building without an OSM roof colour or material gets its roof colour (`rc`) from the
  median SWISSIMAGE colour inside its footprint.
- Attribution "SWISSIMAGE © swisstopo" in the About tab, `CREDITS.md`, and the world's `sources` line (roofs).

## Non-goals

- No orthophoto on roofs (no draping): a sampled colour is enough from below, and draped roofs need UV work per roof
  type for little gain from the car.
- No change to the bundled worlds, the era layer, or the facade textures.
- No orthophoto stored in the world zip (no new file in the `MMR1` world format).
- Germany: SWISSIMAGE covers Switzerland; tiles outside it come back empty/blank and are simply not shown.

## Anti-goals

- A frame-rate drop on weak hardware: the tile count and the GPU memory are capped.
- A broken or slow world when swisstopo is unreachable (offline zip play): the game must look exactly as today then.
- Green summer patches around houses in winter: no orthophoto ground in the winter season.

## Constraints found in the repo

- Generated worlds are built by the service via `pipeline/region.py` `build_world`, which already downloads swisstopo
  STAC raster tiles (`terrain.swiss_tiles`, caches `swissalti3d`, `swisssurface3d`, pruned by `prune_tiles`).
- `swiss_tiles` already handles `ch.swisstopo.swissimage-dop10`: its asset names
  (`swissimage-dop10_2018_2637-1266_2_2056.tif`) match the `_<gsd>_` / `parts[1]` year / `parts[2]` tile-id pattern
  (probed 2026-12-08). The 2 m asset is 500 × 500 px per km: enough for a roof median, small to download.
- The client already draws building roofs from `b.rc` when present (`game.js:1541`, `game.js:1560-1561`, #1316), so a
  roof colour from the pipeline needs no client change.
- A world carries `origin: {E, N}` in LV95 (`pipeline/osm.py:168`); game `x = E - E0`, `z = N0 - N`. So game
  coordinates map **linearly** onto the swisstopo WMTS LV95 tile matrix: no projection code in the client.
- WMTS `https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/2056/{z}/{col}/{row}.jpeg`: top-left
  `(2420000, 1350000)`, 256 px tiles; zoom 27 = 0.25 m/px (64 m tiles), zoom 28 = 0.1 m/px. Answers
  `Access-Control-Allow-Origin: *` (probed 2026-12-08), so the tiles can be WebGL textures. ~7 KB per z27 tile.
- Ground depth order is `SURFACE_DEPTH_OFFSET` in `world.js:1541` (terrain 0, fields -1, roads -2, …).
  Draped meshes keep over the terrain folds with `meshLift` (`world.js:1560`), as the fields do (`game.js:1213ff`).
- `docs/02-data-sources.md:54` says SWISSIMAGE serves "as the visual colour reference only, never as a texture". That
  sentence is about the farm fields of the bundled world; this issue explicitly asks for the texture in generated
  worlds, so the doc gets a clarifying line rather than being contradicted silently.

## Approaches considered

1. **Client streams WMTS tiles at runtime; pipeline samples roof colours (chosen).** Ground: the game fetches z27
   tiles around the player, only for tiles near buildings, and drapes them on the terrain with an alpha fade. Roofs:
   the build service samples the 2 m SWISSIMAGE GeoTIFF and writes `rc`. No world-format change; works for every
   generated world already built; offline worlds degrade to today's look. Costs: a runtime dependency on
   `wmts.geo.admin.ch` (free, no key, CORS open), and the player's browser contacts swisstopo.
2. **Pipeline bakes ground imagery into the world zip.** A per-house image atlas as a new zip member. Works offline,
   but changes the `MMR1` format, the host, zip pack/unpack, the IndexedDB save and the 32 MB zip limit, and makes the
   service redistribute imagery. Much larger change for the same picture.
3. **Client samples roof colour at runtime too.** Avoids a pipeline change, but the roofs are merged geometry built
   once at load; recolouring them after async fetches needs a building→vertex-range map. The pipeline path reuses
   `b.rc` with zero client change and works offline.

## Design

### A. Roof colour (pipeline, `pipeline/roof_ortho.py`)

- `apply(world, frame, rect, cache)` is called from `region._world` after `osm.build_world` (generated worlds only).
- Downloads the SWISSIMAGE 2 m tiles for the frame via `terrain.swiss_tiles(lonlat_bbox(rect), cache/"swissimage",
  gsd=2.0, collection="ch.swisstopo.swissimage-dop10")`; `"swissimage"` joins `region.TILE_CACHES` (pruned like the others).
- Builds one RGB mosaic over the frame (`mosaic`), aligned to the 2 m grid.
- For every building **without `rc`** (an OSM `roof:colour` or `roof:material` keeps winning): the pixels whose centre
  lies inside the footprint ring shrunk by 1 m (`shapely.buffer(-1)`, LV95), at least `MIN_PIXELS = 4`; the per-channel
  median becomes `rc = "#rrggbb"`. Fewer pixels, or all-black/all-white (no data) → no `rc` (palette stays).
- A network or raster failure logs and leaves the world unchanged (roof colour is decoration; the build must not fail).
- On success the world's `sources` gains `"Roof colours: SWISSIMAGE © swisstopo"`.

### B. Ground near buildings (client, `ortho.js` + `game.js`)

Pure module `ortho.js` (no DOM, no THREE):

- `ORTHO` constants: zoom 27, 0.25 m, 64 m tiles, fade `near` 12 m / `far` 25 m, load radius 300 m, drop radius
  450 m, at most 160 live tiles, 6 fetches in flight, 16 × 16 cells per tile mesh.
- `tileUrl(col, row)`, `tileOf(origin, x, z)`, `tileBounds(origin, col, row)` (game box of a tile).
- `yardTiles(origin, buildings)`: the set of tile keys whose square comes within `far` of any building's bounding box.
- `wantedTiles(yard, origin, x, z, radius)`: yard tiles whose centre is within `radius`, nearest first.
- `streamPlan(live, wanted, inflight, origin, x, z)`: which tiles to start loading (budget-limited) and which to drop.
- `yardWeight(d)`: 1 up to `near`, 0 from `far`, smoothstep between. `nearestBuildingDist(x, z, rings)`: 0 inside a
  ring, else the distance to the nearest edge.

`game.js` wiring, active only when `GEN && WORLD.origin && SEASON !== 'winter'`:

- At world build: `ORTHO_YARD = yardTiles(origin, WORLD.buildings)`.
- Per frame (throttled to every 0.5 s): `streamPlan` around the camera; start loads with `THREE.TextureLoader`
  (`crossOrigin = 'anonymous'`), drop tiles past the drop radius (dispose geometry + texture).
- A loaded tile becomes one mesh: a 16 × 16 grid over its 64 m square, heights `terrainH + 0.01` kept over the folds by
  `meshLift`, UVs 0..1 across the tile (v flipped: row 0 is north), vertex alpha = `yardWeight(nearestBuildingDist)`
  against the buildings near that tile. Material: `MeshLambertMaterial({ map, vertexColors: true, transparent: true,
  depthWrite: false })` with `polygonOffset` from a new `SURFACE_DEPTH_OFFSET.ortho = -0.5` (over the grass, under
  fields and roads). A tile whose every vertex weight is 0 gets no mesh.
- A failed fetch marks the tile `failed` (not retried this session): the grass shows, nothing else changes.
- Debug hook `window.__mm.ortho()` → `{ on, yard, live, loading, failed }` for tests.

### C. Attribution and docs

- `strings.js` (en/de) + `about.js`: a credits line "Aerial imagery and roof colours in generated worlds: SWISSIMAGE ©
  swisstopo" / "Luftbild und Dachfarben in generierten Welten: SWISSIMAGE © swisstopo", linked to swisstopo.
- `CREDITS.md`: SWISSIMAGE line. `docs/02-data-sources.md`: the line-54 clarification. `CHANGELOG.md` entry.

## Left to the builder

- The exact throttle of the stream update, as long as no frame does more than one tile mesh build.
- Whether the tile mesh reuses `subdivideTris` or a plain grid (the plan uses a plain grid).

## Acceptance criteria

- In a generated world with buildings, `__mm.ortho()` reports `on: true`, a non-empty yard and live tiles near the
  start after a short drive; every tile request goes to `wmts.geo.admin.ch/.../2056/27/`.
- With the WMTS host blocked (offline), the world loads, plays, and `__mm.ortho().failed > 0` with no console error.
- In the bundled Hochrhein world and in `?season=winter`, `__mm.ortho().on` is `false` and no WMTS request is made.
- `pipeline/roof_ortho.py` gives a building without `rc` the median footprint colour, keeps an existing `rc`, skips
  tiny footprints, and leaves the world untouched when the download fails; `region.build_world` calls it and adds the
  source line.
- About tab and `CREDITS.md` name SWISSIMAGE © swisstopo.
