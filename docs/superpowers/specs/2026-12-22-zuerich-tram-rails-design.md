# Zürich tram rails set into the pavement (#2412) — design

Date: 2026-12-22. Split from #2378 (bike lanes, PR#2414). Related: #1902 (zebra crossings), #2419 (anomaly report, edits `main.js`).

## What exists

- Tram is drawn nowhere. `js/zuerich-rail.js` + `pipeline/world_rail.py:is_track` take `railway=rail` only; `pipeline/stations_osm.py:18` drops tram stops. The tiles carry no tram ways.
- The `markings` stage (`js/zuerich-tile-mesh.js:91`) runs after `roads` and gets `context.ribbon`. `addBarOnRibbon` (`js/zuerich-crossing-mesh.js:174`) cuts a quad to the ribbon triangles a street reaches and lays it on their planes, 0.04 m up; bike lanes reuse it.
- Sidecars are loaded once in `main.js:95-109` (`loadOptionalJson`, missing file = empty), handed to `createTiledWorld`, and exposed as a `view.<name>` index with `inBox(box)` (`js/zuerich-crossing-marks.js:createCrossingIndex`).

## Data finding (measured, not assumed)

Regional cut `osm-1902/cut.osm.pbf` (8.6 MB): **683 `railway=tram` ways, 116 km**. In the Zürich frame: 94.4 km of main track, 16.1 km `service=yard|siding` (depots), 2.7 km on bridges, 0 tunnels. **682 of 683 carry `gauge=1000`: Zürich trams are metre gauge, not 1435 mm** (the brief's standard-gauge guess is wrong). One OSM way = one track (`tracks=1`), so a double track is two ways. Distance of the main track to the drawn road edge (tile roads, local projection, about 1 m accuracy): 19.5 km inside the ribbon, 14.7 km within 3 m, 15.2 km at 3-8 m, 44.9 km beyond 8 m. So less than a quarter of the track lies on the ribbon; the rest runs on its own right of way (Rasengleis, stops, Tramhof approaches) or on ways the road layer simplifies away.

## Design

1. **Bake (no re-tile, no Weltbau).** `pipeline/tram_osm.py` (like `crossings_osm.py`) reads the cut and writes `data/tram.json` `{"format":"TRM1","ways":[[[x,z],...],...]}`: world metres (0.1 m), ways with `railway=tram`, no `bridge`/`tunnel`, no `service`, at least one point in the frame. Run by a human with the cut; the JS loads it optionally, so the code merges and runs without the file.
2. **Pure `js/zuerich-tram-marks.js`.** `TRAM = { halfGauge: 0.535, railWidth: 0.12, lift: 0.06 }` (1000 mm between the heads plus half a head, centre to centre). `tramRailStrips(way)` returns up-wound quads, two rails per way, offsets from `ribbonNormals` (mitred, so neighbouring quads share corners). `createTramIndex(ways)` has `inBox(box)` returning each way clipped to the half-open box as polylines (a tile draws only its own part; two tiles never draw the same metre).
3. **`js/zuerich-tram-mesh.js`** `tramTileSteps(pieces, groundAt, materials, cell, lib, ribbon)`: each quad through `addBarOnRibbon` (clipped to the road, never on an overhead deck). Where no ribbon triangle contains the quad centre, the quad lies on the ground (`groundAt + ROAD_LIFT + lift`), the same fallback as `addStripe`. One `tram` group, one `tram-rails` mesh, one dark steel material.
4. `addBarOnRibbon`/`addPiece` get a trailing `lift = MARK_LIFT` parameter (callers unchanged) and a small export `ribbonHasTriangleAt`. Rails lie 0.06 m, 2 cm over the paint, so a rail crossing a zebra never z-fights with it.
5. Wiring: `STAGES.markings` adds the tram group after the bike lane (`view.tram.inBox(tile.box)`); `createTiledWorld` takes `tram` and exposes `view.tram`; `main.js` loads `tram.json`.

## Out of scope (follow-ups)

Overhead wires and masts, stop platforms and islands, rails on bridges (2.7 km) and in depots (16 km), sleepers/ballast and grass-track look off the street, the Rillenschiene groove look (two layers) until the look check says a single strip is too plain, tram signals, the tram car itself (#1902 family).

## Risks

- `main.js` is also edited by #2419: two hunks (the `Promise.all` list and the `createTiledWorld` call). Textual conflict possible, trivial to resolve; whichever lands second rebases.
- Terrain off the street is a 4 m grid: a 0.12 m strip at ground + 0.11 m can dip under a convex bump. The look check decides if it needs a larger lift there.
- Clipping at tile edges mitres each piece on its own: a tiny kink possible at a tile join on a curve.
