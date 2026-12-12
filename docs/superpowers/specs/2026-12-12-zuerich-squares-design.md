# Zürich squares as paved areas — design (#1719)

## Intent

In the Zürich WebGPU PoC (`poc/webgpu-zuerich/`) squares and pedestrian zones (Helvetiaplatz, Hechtplatz, Weinplatz,
Bahnhofstrasse, Kalanderplatz …) do not read as squares. The maintainer wants them drawn as **paved areas**: a paving
surface over the whole area, a kerb line where the area meets a street, per tile (#1551), sharing the area idea of the
sidewalks (#1634). Street furniture comes later.

Success: flying over Kreis 4 or the Altstadt, the squares show as grey paved surfaces with clear edges; driving past one,
its outline is no longer an asphalt ribbon running round it, and the streets crossing it stay asphalt.

## Today (what this touches, measured 2026-12-12)

- **Pedestrian areas are drawn as outline ribbons.** The tile roads (`data/tiles/*.json`, `roads[]`:
  `{ id, origId, n, cls, w, mark, bridge, layer, pts, … }`) hold 106 closed `pedestrian` rings on land (plus 12 `service`,
  3 others). `js/zuerich-roads.js:52-62` (`addRoad`) draws every road as a ribbon of `max(w, 2.5)` m along `pts`, so an
  OSM `highway=pedestrian` + `area=yes` way becomes a 5 m asphalt band round its outline. Only a square over the water
  (the Rathausbrücke, `bridges.areaFor`) is capped (#1545).
- **`place=square` is ground colour only.** `pipeline/parks_osm.py:40-50` (#1555) keeps `place=square` as a park of
  `kind: 'square'`, `ground: 'paved'|'gravel'|'grass'`; the tiles carry them in `parks` (49 squares, 45 paved). They tint the
  4 m terrain grid's vertex colours (`js/zuerich-ground.js:100`), the same grey as the 25 m pavement rule
  (`js/zuerich-pavement.js`), so the edge is a 4 m blur and the square looks like any ground near a house.
- **No `area:highway` and no pedestrian multipolygons** reach the tiles at all.
- Roads lie at `groundAt + ROAD_LIFT` (`0.06`, `js/zuerich-roads.js:15`, not exported yet), one `roadSurface` material.
  Tile stages `DETAIL_STAGES = ['terrain', 'roads', 'rail', 'bridges', 'trees']` (`js/zuerich-tile-mesh.js:19`), materials
  from the cache `materials.get(key, 'detail', make)`; build work bounded with `spend('sample', n)`. Caps triangulate with
  `capSurface` (`js/zuerich-surface.js:38`, earcut, no holes). Rings are clipped with `clipRing` / `ringTouches`
  (`js/zuerich-slice.js:22,91`), points tested with `pointInRing` (`js/zuerich-geom.js:164`).
- World coordinates: `x = E − origin.E`, `z = origin.N − N` (`pipeline/geo.py` `Frame.to_game`, origin in
  `data/meta.json`). Tile boxes are multiples of 4 m (x0 −4376, z0 −2628), as the terrain grid.
- The full OSM world build (`build/world.json`, `cut.osm.pbf`) exists only on agent-jobs, not in CI.

**OSM in the frame (Overpass probe, frame bbox `8.483936,47.336555,8.597661,47.396086`):** `highway=pedestrian` +
`area=yes` 130 ways + 9 relations (17 more pedestrian relations); `place=square` 51 ways + 6 relations; `area:highway`
84 `traffic_island`, 78 `yes`, 38 `footway`, 12 `primary`, 8 `steps`, 7 `cycleway`, 2 `pedestrian`, a few road classes.
Surfaces of the non-`area:highway` set: none 60, asphalt 50, sett 44, paving_stones 14, concrete 9, gravel kinds 22.
Not verified: whether Kreuzplatz, Bellevue and Paradeplatz have an area at all (the second probe was rate-limited);
they may be only a junction of roads plus a `place=square` node.

## Goals / non-goals / anti-goals

- **Goals:** every paved square / pedestrian area of the frame drawn as one paving surface per tile (one draw call), with
  holes (buildings, fountains, planted beds mapped as inner rings); its outline ribbon gone; pedestrian ribbons running
  inside it gone; drivable streets across it still drawn; a light kerb-stone band along the stretches of outline that run
  beside a drivable street; the data step reproducible from a public API, no world rebuild.
- **Non-goals:** street furniture (benches, fountains, lamps), steps drawn from `area:highway=steps`, raising squares to
  sidewalk height and the car stepping onto them (follow-up once #1634 lands, see Assumptions), traffic islands
  (#1634 has them from the AV survey), carriageway `area:highway` (primary, residential …), the minimap, the main game and
  its generated worlds (#1488), `CHANGELOG.md` (PoC changes do not touch the game changelog).
- **Anti-goals:** the paving z-fighting with or covering the asphalt of a street that crosses the square; paving drawn on
  the river or a bridge deck; floating or sunken paving on a slope; a tile file that changes when it has no square.

## Approaches

1. **Python fetch from Overpass → build sidecar → JS tool patches the committed tiles (chosen).** `pipeline/squares_osm.py`
   fetches the three OSM sets with one Overpass query, assembles polygons with shapely (multipolygons, holes), dissolves
   overlaps, subtracts water, writes `build/squares.json`. `poc/webgpu-zuerich/tools/tile-squares.mjs` clips them per
   tile and writes `squares` and `squareRoads` into each tile JSON. Runs in CI and on agent-dev in seconds; same shape as
   the parking (`apply` onto committed tiles, #1718) and sidewalk (`tile-walks.mjs`, #1634) steps.
2. **Extend `parks_osm.py` to read pedestrian areas from the cut.** Reuses an existing reader, but needs the
   Switzerland `.osm.pbf` and the world build that only exist on agent-jobs, so the implementing run could not produce
   the data; it would also mix paving into the park trees' logic.
3. **Infer areas from the closed pedestrian rings already in the tiles.** No fetch, but a closed `highway=pedestrian`
   way without `area=yes` is a loop path, the tile roads do not carry `area`, and `area:highway`, multipolygons and holes
   would all be missing. Rejected.

For drawing, the surface is cut into the 4 m lattice cells it covers so every vertex lies on the terrain (as #1634
chose for its slabs); a plain cap over the outline's own vertices floats or sinks on a sloping square.

## Design

### A. Data: `pipeline/squares_osm.py` (pure core, pytest-tested on a stored Overpass JSON snippet)

- `QUERY` for the frame's lon/lat bbox (`meta.bbox.lonlat`): ways and relations with `place=square`;
  `highway=pedestrian` ways with `area=yes` and `highway=pedestrian` multipolygon relations; ways and relations with
  `area:highway` in `{pedestrian, footway}`; `out geom;`.
- `classify(tags) -> (source, tone) | None`: `source` `'area_highway' | 'pedestrian' | 'square'`; skipped when
  `bridge` is set (not `no`), `layer` is not `0`/absent, `tunnel`/`covered`/`indoor` is `yes`, or a `place=square` has a
  gravel or grass `surface` (the park ground already draws those, `parks_osm.GRAVEL` / `GRASS`). `tone` from `surface`:
  `sett`, `unhewn_cobblestone`, `cobblestone` → `'sett'`; `asphalt` → `'asphalt'`; anything else or none → `'slabs'`.
- `polygons(element)`: a way → one polygon from its `geometry`; a relation → `shapely.ops.polygonize` of its `outer`
  member geometries minus those of its `inner` members; invalid → `make_valid`, non-polygon parts dropped.
- `to_world(geom, frame)`: lon/lat → world x/z with `geo.Frame(origin.lat, origin.lon).to_game`, rounded to 0.01 m.
- `dissolve(items)`: priority `area_highway` > `pedestrian` > `square`; each item minus the union of the higher-priority
  items, then unions per (tone) — no two output polygons overlap.
- `minus_water(geom, water_rings)`: minus the union of `data/global.json` `water[].rings` (paving over the Limmat,
  Sihl and lake are bridge decks the PoC draws itself).
- Output records `{ "id": "<w|r><osmId>[#k]", "ways": [<osm way ids whose own closed way is the outline>], "tone",
  "ring": [[x, z], …], "holes": [[[x, z], …], …] }`, multipolygons split into one record per part, parts under
  `MIN_AREA = 4` m² dropped. `ways` lists the OSM way ids of the source areas that ended up in the part (so the tool can
  hide their outline ribbons).
- CLI: `python pipeline/squares_osm.py --meta poc/webgpu-zuerich/data/meta.json --global
  poc/webgpu-zuerich/data/global.json --out build/squares.json [--cache build/squares-overpass.json]`. Fetches with
  `requests` (POST to `https://overpass-api.de/api/interpreter`, timeout 180 s, three tries 30 s apart, a generic
  User-Agent), or reads `--cache` when it exists; writes `{ "version": 1, "source": "OpenStreetMap (Overpass)",
  "fetched": <UTC date>, "counts": {by source and tone}, "squares": [...] }` compactly and logs the counts.

### B. Tiles: `js/zuerich-squares.js` (pure) and `tools/tile-squares.mjs`

- `parseSquares(doc)`: version 1, each record with a tone in `SQUARE_TONES = ['slabs', 'sett', 'asphalt']`, a ring of
  ≥ 3 finite points, holes an array of such rings; a bad record is dropped, a bad doc throws.
- `cutSquares(squares, box)`: like `cutParks` (`js/zuerich-tile-cut.js:204-214`): `ringTouches`, `clipRing` for the ring
  and the touching holes, parts under 3 points dropped; keeps `id`, `tone`, `ways`.
- `hiddenRoads(roads, squares)`: the `origId`s of the tile roads to stop drawing — a road whose `origId` is in some
  square's `ways` (its outline ribbon), and a road of class `pedestrian`, `footway` or `path` (not bridge) whose every
  point lies inside a square's ring and outside its holes. Uses the **unclipped** squares, so a road near a tile edge is
  judged against the whole area.
- `tools/tile-squares.mjs --squares build/squares.json --tiles poc/webgpu-zuerich/data/tiles`: for every tile JSON sets
  `squares` from `cutSquares(…, tile.box)` and `squareRoads` from `hiddenRoads(tile.roads, squares near the tile)`; both
  keys removed when empty; written back with `JSON.stringify` (no spaces, as the tiler). Idempotent: a second run gives
  byte-identical files. Logs tiles touched, squares written, roads hidden. Must be re-run after every `tile-world.mjs`
  run (README).

### C. Drawing: `js/zuerich-square-mesh.js`, `js/zuerich-materials.js`, `js/zuerich-tile-mesh.js`, `js/zuerich-roads.js`

- `zuerich-roads.js` exports `ROAD_LIFT`; `roadTileSteps` / `roadSurfaceSteps` take an optional `hidden` set of
  `origId`s and skip those roads (ribbon and lamps). The roads stage passes `new Set(tile.data.squareRoads ?? [])`.
- `SQUARE_LIFT = 0.04` (under the road ribbons at 0.06, over the terrain), in `zuerich-squares.js`.
- `latticePieces(square, cell = 4)` (pure): the ring clipped to each 4 m cell (world-aligned, multiples of 4) its box
  touches, with the holes clipped the same way; a cell whose centre lies inside a hole and whose piece is empty is
  skipped. Returns `[{ ring, holes }]`.
- `squareSurface(square, groundAt, triangulate)` (pure): every piece triangulated by the injected
  `triangulate(contour, holes)` (the page passes three's `ShapeUtils.triangulateShape`, tests a fake), vertices at
  `groundAt(x, z) + SQUARE_LIFT`, triangles facing up, uvs `(x, −z)`, a `color` per vertex from `SQUARE_COLOURS`.
- `kerbBand(square, groundAt, nearDrivable)` (pure): for each outline edge of the ring (not the holes), subdivided to ≤ 2 m,
  the stretches whose midpoint `nearDrivable(x, z)` says lies within `w / 2 + 1` m of a drivable road's centreline get a
  flat 0.15 m band just inside the outline at `groundAt + SQUARE_LIFT + 0.005`, colour `KERB_STONE`. Drivable = not
  `pedestrian`, `footway`, `path`, `steps`, `cycleway`, `track`, `bridleway`, `corridor`, `platform`.
- `SQUARE_COLOURS` (sRGB hex, start values): `slabs 0xa7a39b`, `sett 0x8a857c`, `asphalt 0x5a5c60`; `KERB_STONE 0xcfcbc2`
  (the game's kerb, `game.js:1887`, as #1634 uses).
- `squareTileSteps(squares, groundAt, nearDrivable, materials, cell, lib)`: one merged surface per tile (all squares and
  bands) via `surfaceGeometrySteps` with the `color` attribute, material `squareSurface` (layer `detail`) from the cache;
  `spend('sample', vertices)` per square. Returns the mesh (named `squares`) or `null` when the tile has none.
- `createSquareSurfaceMaterial()` in `zuerich-materials.js`: `MeshStandardNodeMaterial`, vertex colour times a faint
  joint pattern from world x/z (0.6 m slabs; finer 0.15 m for the sett tone is left to the builder), roughness 0.85,
  darker when wet with the road's `cityUniforms.uRoadWetness` (`mix(1, 0.75, smoothstep(0.2, 0.8, w))`), `polygonOffset`
  factor −1 units −1. Not a shadow caster.
- `STAGES.squares` after `terrain`: `DETAIL_STAGES = ['terrain', 'squares', 'roads', 'rail', 'bridges', 'trees']`.
  `nearDrivable` is built from the tile's own roads (`view.roadsNear` would also do; the tile's roads are enough for a
  band check). `group.userData.squares = { count, area }` and `__poc.tiles.squares(id)` returns it (null when the tile is
  not loaded).

### D. Data, credits, docs

- Run `squares_osm.py` (seconds; well under 1 GB) then `tile-squares.mjs`; commit the patched tiles, not
  `build/squares.json`.
- README: a "Squares (#1719)" bullet under what it draws (sources, counts, which named squares have an area, the lift and
  the hidden ribbons), the two commands in the build-commands block with "after every tile-world run". `data/meta.json`
  `sources` already has "© OpenStreetMap contributors, ODbL"; `CREDITS.md` needs no new line.

## Left to the builder

- Colour and joint tuning in the four light moods (keep constants and tests together).
- How fakes for `triangulate` and the material cache are built in node tests (follow `tests/poc-zuerich-tile-mesh.test.mjs`).
- Whether `nearDrivable` uses a simple per-tile segment grid or a linear scan (a tile holds ≤ ~300 roads).

## Assumptions (quick mode)

See the issue body's Assumptions block. The [low] items: squares are flush with the roads (no raised slab, no car physics
change) and the Overpass fetch as the source path.
