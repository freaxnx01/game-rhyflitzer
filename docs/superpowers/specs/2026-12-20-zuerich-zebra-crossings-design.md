# Zürich zebra crossings (#1902, first slice) — design

Date: 2026-12-20. Scope: **zebra crossings only** (OSM `highway=crossing` nodes with `crossing=zebra|marked`), drawn as flat white
stripes over the road ribbon, per tile. Bike lanes and tram rails in the pavement are the follow-up issue (linked from #1902).

## What exists

- Roads are one asphalt ribbon per way (`js/zuerich-roads.js` `roadRibbon`, `js/zuerich-geom.js:102`); the material is driven by
  world position, there is no per-road texture (`js/zuerich-materials.js:131`). So stripes need their own mesh.
- Tile JSON carries no crossing nodes; `pipeline/osm_read.py` keeps only named and prop nodes, `highway=crossing` is excluded
  (`pipeline/tests/test_osm_read.py:47`). Tile roads already carry `mark` (`cycle-left|right`, `centre`) from `pipeline/world_roads.py:52`;
  that is for the bike-lane follow-up, not this slice.
- Global baked sidecars loaded with `loadOptionalJson` and answered by the tiled world are the house pattern
  (`js/main.js:94-107`, `data/cuttings.json`, `data/portals.json`).
- A tile's meshes are built stage by stage (`js/zuerich-tile-mesh.js:21`, `STAGES`).

## Design

1. **Data (Weltbau, not a re-tile).** New `pipeline/crossings_osm.py` reads the cut extract (`build/cut.osm.pbf`, like `parks_osm.py`) and
   `build/meta.json`, takes every node tagged `highway=crossing` with `crossing=zebra|marked` (or `crossing:markings=zebra|yes`) that lies on a
   way the game draws as a road (`world_roads.keep`, not bridge, not tunnel), and writes `data/crossings.json` (format `CRX1`):
   `{ format, crossings: [[x, z, deg, width, kind], ...] }` with x/z in world metres (0.1 m), `deg` the road axis 0..179, `width` the road width
   (`world_roads.width`), `kind` 0 zebra / 1 marked. No tile file changes.
2. **Runtime, pure.** `js/zuerich-crossing-marks.js`: `createCrossingIndex(list)` with `inBox(box)` (a crossing belongs to the tile
   holding its centre, so a crossing on a tile edge is drawn once) and `crossingStripes(crossing)`: stripes 0.5 m wide, 0.5 m gap, 3.0 m long
   along the road, spread across `width - 0.6` m, centred on the node.
3. **Runtime, mesh.** `js/zuerich-crossing-mesh.js` `crossingTileSteps(index, box, groundAt, materials, cell, lib)` builds one `crossings` mesh
   per tile on the same `groundAt` as the roads stage, 0.04 m over the ribbon (ribbon lift is 0.06), material `roadMarking` (off-white, rough,
   polygon offset against z-fighting). New stage `markings` after `roads`. `createTiledWorld({ crossings })` exposes `view.crossings`.
4. **Missing file = nothing drawn.** `loadOptionalJson` returns an empty list, so the code can merge before the Weltbau.

## Out of scope

Bike lanes, tram rails (new follow-up issue); `crossing=traffic_signals` without markings tag; `footway=crossing` ways; Stadt Zürich
Fuss- und Velowegnetz; stripes on bridge decks; stop lines, arrows, parking (#1718), junction layout (#1578).

## Risks

A node's OSM position can sit up to about 1 m beside the simplified tile polyline (the tiler simplifies ways), so the stripes follow the node and
its baked axis, not the tile polyline. Dense city centres may hold a few thousand crossings: draw cost is one mesh per tile with a few hundred
quads; the data file is budgeted at 150 kB.
