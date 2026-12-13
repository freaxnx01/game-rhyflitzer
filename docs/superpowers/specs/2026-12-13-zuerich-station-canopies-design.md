# Zürich station platforms and canopies — design (#1905)

## Intent

Split from #1720 (Zürich realism ideas). The PoC (`poc/webgpu-zuerich/`) draws the tracks of Zürich HB, Stadelhofen and the
other stations as bare ballast on the ground: no platforms, no roofs. A station is one of the most recognisable places from
the air and from the street, and HB's track field with its long platform roofs is the first thing one sees flying in from
the west. Success: at HB, Stadelhofen, Enge, Wiedikon, Hardbrücke, Altstetten, Wollishofen and the other
surface stations in the frame, the train platforms stand as raised slabs beside the tracks and the roofs over them stand on
columns at their real outlines; tram stops and underground platforms are untouched; frame rate and tile build budget do not
move noticeably.

## The data (measured 2026-12-13)

**OpenStreetMap via Overpass** (`https://overpass-api.de/api/interpreter`, ODbL; the PoC's world data is already OSM and
`CREDITS.md` already credits it). Query over the frame's WGS84 bbox `(47.348,8.484,47.405,8.597)`:
`way|relation["railway"="platform"]` and `way|relation["building"="roof"]`, `out geom;` (relations need `out geom`, not
`out tags geom`, or their member geometry is missing).

- `railway=platform`: 412 elements. 341 are open lines (tram and bus stop edges, a few train stops drawn as lines), 22 are
  areas tagged `tram=yes` or `bus=yes`, 8 are underground (`location=underground`, `tunnel=yes`, `indoor=yes`, `layer <= -2`,
  or `layer < 0` with `covered=yes`: HB Löwenstrasse 31–34 and Museumstrasse 41–44, HB 21/22, Tierspital, Stettbach …).
  **Kept: 41 platform rings, 71,178 m²**, centroids in 20 tiles (most in `7_3`: HB platforms 3–18, nine rings of 2,000–4,100 m²).
  HB 4–18 are multipolygon relations: their outer member ways must be joined into rings.
- `building=roof`: 1,572 elements (shelters, carports, petrol stations, bicycle racks …). **Kept: the 27 roof rings that
  overlap a kept platform, 61,865 m²**. The largest is HB's track-field roof (44,121 m², `height=6`, `layer=1`, centroid
  `(-324, -732)` in tile `8_3`, spanning x −528…−199, so it crosses the tile edge at x = −376); Stadelhofen's canopy
  (1,128 m², `(464, 584)`, tile `9_6`); Enge (2,065 + 1,441 m²); Hardbrücke (2,059 + 1,812 m², `layer=4`; 332 + 328 m²
  `layer=3`); Wiedikon (four, 668–821 m²); Altstetten (1,086 + 1,063 m²). Only HB's carries a `height`.
- The tiler (`tools/tile-world.mjs`) reads neither tag: `building=roof` is not in the tile buildings (no 44,121 m² building
  in `8_3`), and there is no platform data in any tile.

Not used: swissBUILDINGS3D for the canopy shapes (the issue's other candidate). It would give real roof shapes (Stadelhofen's
curved Calatrava roof), but it needs the landmark GLB pipeline, a large download and agent-jobs; a flat slab at the OSM
outline reads right from the driving and flying distances the PoC is about.

## Today (what this touches)

- `buildTile` (`poc/webgpu-zuerich/js/zuerich-tile-mesh.js:93`) runs `DETAIL_STAGES = ['terrain', 'roads', 'rail', 'bridges',
  'tunnels', 'trees']` (`:20`); each stage is a generator in `STAGES` that adds meshes to the tile's group and yields between
  bounded steps. `tests/poc-zuerich-tile-mesh.test.mjs:226` pins the list, `:634` pins `'trees'` last.
- Materials come from the shared cache (`materials.get(key, layer, make)`); `plainMaterial(lib, hex, roughness, metalness)`
  (`js/zuerich-rail-mesh.js:81`) makes a plain standard material. `capGeometry(ring, y, lib)` (`js/zuerich-mesh.js:13`)
  triangulates a flat cap; `mergeGeometries` merges.
- Committed tile files `data/tiles/<i>_<j>.json` (compact JSON, world x/z). The tiler needs inputs that only exist on
  agent-jobs, so — like #1720 fountains and #1903 street lamps — the data step works on the committed tiles.
- `editor/geo.js:8` has `wgsToLv95(lat, lon)` (swisstopo's approximate formulas); the frame is `x = E − origin.E`,
  `z = −(N − origin.N)` (`data/index.json` / `data/meta.json`).
- The node test fixture tiles (`tests/fixtures/poc-zuerich/`) carry no station data.

## Goals / non-goals / anti-goals

- Goals: train platforms as raised slabs (0.55 m, Swiss standard height) following the ground; canopies as flat 0.35 m slabs at
  their OSM outline and height; columns under each canopy on the platforms it covers; three draws per tile at most
  (platforms, canopies, columns); a reproducible data step that runs without agent-jobs; tiles without the key draw nothing new.
- Non-goals: tram and bus stops, underground platforms, stairs and underpasses, station buildings (HB's is a landmark already),
  curved or pitched canopy shapes, collision (the car drives through a platform as it drives through a ballast bed today), the
  2-D map, the Hochrhein world and the game, `CHANGELOG.md`.
- Anti-goals: a column standing on a track; a platform slab floating or buried by more than its height; a roof over a tram
  stop; a draw call per platform; a step needing agent-jobs or more than 2 GB.

## Approaches

1. **Committed station list + `apply` onto the committed tiles (chosen).** Same shape as #1720/#1903:
   `tools/station-canopies.mjs fetch` writes a compact committed `data/stations.json` (already filtered, in frame
   coordinates); `apply` places the columns and writes a `stations` key into each tile. Heights are taken at build time from
   `view.heightAt`, so the data carries no ground heights that a terrain rebuild could invalidate.
2. Teach `tools/tile-world.mjs` to emit platforms and roofs. Rejected: its inputs exist only on agent-jobs, so neither the
   pipeline nor agent-dev could run it.
3. swissBUILDINGS3D canopies via the landmark pipeline. Rejected above (download size, agent-jobs, one GLB per station).

## Design

### Pure module `js/zuerich-stations.js` (no three.js; node-tested)

- `ringsOf(element)` → rings `[[lat, lon], …]`: a closed `way`'s geometry; for a `relation`, its `outer` members' geometries
  joined end to end into closed rings (a member may run either way); an unclosable remainder and every `inner` are dropped.
  An open way gives `[]`.
- `isSurfacePlatform(tags)`: `railway=platform`, not `tram=yes`, not `bus=yes`, not `location=underground`, not `tunnel=yes`,
  not `indoor=yes`, `layer > -2`, and not (`layer < 0` and `covered=yes`). `layer` is the first number of the tag, 0 when
  missing or unparsable.
- `isCanopy(tags)`: `building=roof`, `0 <= layer <= 1` (Hardbrücke's `layer 3/4` roofs belong to the bridge level; a roof at
  ground + 6 m would cut the road deck there).
- `stationsFromOverpass(elements, project)` → `{ platforms: [{ id, ring }], canopies: [{ id, h, ring }], dropped }`:
  `project(lat, lon) → [x, z]`; rings in x/z rounded to 0.1 m, closing point removed; `id` = `w<osm id>` / `r<osm id>`, with
  `#k` appended for the k-th ring (k ≥ 1) of one element; `h` = the `height` tag's number, `null` when missing; a canopy is
  kept only when its ring overlaps a kept platform ring (a vertex of either inside the other — `pointInRing`,
  `js/zuerich-geom.js:164`). Both lists sorted by id. `dropped = { lines, tramBus, underground, roofsAway, roofsLayer }`.
- `columnsUnder(platformRing, canopyRing, spacing = 12)` → `[[x, z], …]`: the platform's long axis is the principal axis of
  its vertices (the eigenvector of the larger eigenvalue of their 2 × 2 covariance); stations every `spacing` metres along it
  through the vertex centroid, from the projection minimum to the maximum, starting half a spacing in; a station is kept when
  it lies inside the platform ring and the canopy ring and at least 1.0 m from every platform edge. Rounded to 0.1 m.
- `stationsForTiles(stations, grid)` → `Map<tileId, { platforms, canopies, columns }>`: platforms and canopies go to the tile of
  their vertex centroid (`tileId` of `js/zuerich-tile-grid.js`); each canopy's columns (over every platform it overlaps,
  de-duplicated within 0.5 m) go with the canopy, so the roof and what holds it appear together, as rows `[x, z, k]` with `k`
  the canopy's index in that tile's `canopies`. Rows keep the stations order.

### Tile data

`stations: { platforms: [{ id, ring }], canopies: [{ id, h, ring }], columns: [[x, z, k], …] }` appended to a tile's JSON when at
least one list is non-empty; no key otherwise. A whole canopy lives in one tile even where its outline crosses the edge
(HB's track-field roof, centroid tile `8_3`).

### Tool `tools/station-canopies.mjs`

- `fetch --meta data/meta.json --out data/stations.json`: POSTs the Overpass query (Node 22 `fetch`; up to 4 tries with
  15/30/60 s back-off on a non-JSON answer, `overpass-api.de` only), projects with `wgsToLv95` (`editor/geo.js`) minus the
  origin, `z` negated, and writes `{ source, licence: "ODbL", fetched, counts, platforms, canopies }` as compact JSON.
- `apply --stations data/stations.json --data data`: reads `index.json` for the grid, removes every tile's `stations` key,
  writes the new ones (key appended last, compact JSON exactly as the tiles are written now), prints platforms / canopies /
  columns / tiles. Re-running is byte-identical.

### Drawing — new module `js/zuerich-station-mesh.js` and a `stations` stage

`stationTileSteps(stations, heightAt, materials, cell, lib = threeLib)` → a `THREE.Group` named `stations` (yields between
platforms, canopies and columns; returns an empty group when `stations` is null):

- `station-platforms`: per platform a top (`capGeometry` at 0, then every vertex's y set to `heightAt(x, z) + 0.55`) and a side
  wall per edge from `heightAt − 0.3` to the top; merged into one mesh. Material `station/platform` (light concrete, `0xb9b5ac`,
  roughness 0.9), layer `detail`.
- `station-canopies`: per canopy, `top = max(heightAt over its ring vertices) + (h ?? 6)`; a top cap at `top`, a downward cap at
  `top − 0.35`, edge walls between; merged. Material `station/canopy` (`0x5d6166`, roughness 0.6, metalness 0.3).
- `station-columns`: one instanced box (0.4 × 1 × 0.4, base at y = 0) per column, scaled in y from `heightAt(x, z) + 0.55` to the
  underside of canopy `k`; material `station/column` (`0x3d4045`).
- Every geometry carries the tile's cell as the other tile meshes do (`addTileCell` pattern of `zuerich-roads.js`). A list
  that is empty builds no mesh.
- `STAGES.stations` (after `tunnels`, before `trees`): `yield`, then `group.add(yield* stationTileSteps(tile.data.stations ??
  null, view.heightAt, …))`; `context.stations = { platforms, canopies, columns }` counts → `group.userData.stations`.
  `DETAIL_STAGES` becomes `['terrain', 'roads', 'rail', 'bridges', 'tunnels', 'stations', 'trees']`.
- `__poc.tiles.stations(id)` returns that `userData.stations` (null when the tile is not loaded).

### Docs

README "Station platforms and canopies (#1905)" section: source and filters, the measured numbers, the two commands, that
`apply` must follow every `tile-world.mjs` run; the `apply` line in the build-commands block; `stations(id)` in the
`__poc.tiles` list. `CREDITS.md` needs nothing (the Zürich PoC line already credits OSM, ODbL).

## Left to the builder

- How the node tests build fake Overpass elements and fake rings.
- Exact colours against the day and night looks.

## Assumptions and calls made without the maintainer (quick mode)

See the issue body's Assumptions block.
