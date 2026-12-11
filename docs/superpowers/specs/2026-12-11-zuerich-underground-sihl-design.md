# Zürich PoC: no water over the HB track field (the Sihl runs underground there) — design

Issues: #1589 (Sihl in pits between the HB tracks), #1787 (water across the track field towards Platzspitz). Not #1865 (Limmat shore, separate cause).

## Reproduction (2026-12-11, GPU browser, live data built 2026-12-09)

- Frame: origin LV95 E 2683375.01 / N 1247375.00, `x = E - E0`, `z = -(N - N0)`. #1589's camera (2683095/1248066) is x -280 z -691, #1787's (2683137/1248064) is x -238 z -689, both on the track field just west of the HB hall, looking west.
- `data/global.json` water body 38 (`name: "Sihl"`, level 21.065, box x -451..-318, z -851..-638) lies across the track field.
- `__poc.waterAt` on a 4 m grid of 48 x 48 m around (-380, -740): 168 of 169 points report water at 21.07 m over ground 15.06..16.34 m. The track field was carved 5-6 m down to a river bed and a river surface drawn at deck height; a fly shot from (-200, 70, -640) shows a blue river band across all tracks (#1787) and, between the ballast beds, pits (#1589).
- OSM (Overpass, 2026-12-11): that body is way **182078377**, `natural=water water=river tunnel=yes location=underground layer=-2`, the Sihl's culvert under the station. Its bbox in the frame (x -451.3..-317.9, z -850.9..-638.2) matches body 38 exactly. It is the **only** water area in the whole Zürich frame with a `tunnel`, `covered` or `location` tag.
- `pipeline/world_water.py` `polygons()` keeps every `natural=water` / `water=*` / `waterway=riverbank` area; it skips piped centre lines (`_lines`: `tunnel` must be `no`) but never piped areas.

## Second effect: the culvert chains the Sihl into one level

`zuerich-water.js` `levelWaterBodies` gives all *touching* pieces of one named water their median level (#1511, built for the flat Limmat). The culvert piece touches the open Sihl south of the HB and north of it (Platzspitz), so all 18 Sihl pieces get one level (live: 21.065 = 413 m a.s.l.), metres above the open Sihl at Platzspitz. Fixture probe (`levelWaterBodies` on `tests/fixtures/poc-zuerich/world.json`): with the culvert all 8 Sihl pieces get 5.515; without it the north pieces (raw 3.35, 4.08) get 3.715 and the south ones 5.9.

## Design

1. **Pipeline:** `world_water.polygons()` skips area water that is underground: `tunnel` set and not `no`, `covered=yes`, or `location` in `underground`/`indoor`. `layer` alone is not used (mappers put `layer=-1` on open rivers under bridges). Every downstream consumer (levels, `waterSdf`, `streams()`'s area mask, the game worlds) then sees no water there.
2. **Fixture:** `tests/fixtures/poc-zuerich/world.json` is pipeline output; drop the culvert body (index 8, the Sihl piece containing (-384, -744)) as the fixed pipeline would, so node tests run on the corrected data. `waterSdf` in the fixture is left (the PoC does not read it).
3. **Regression tests** (node, real slice): no water body over the track field; the terrain there is not carved; the Sihl north of the HB keeps a level at or below its own pieces' raw levels.
4. **Live tiles:** the terrain carve is baked into `data/tiles/*.zth` by the tiler, so the live page changes only after a maintainer rebuilds `build/world.json` with the fixed `osm.py` and re-tiles on `agent-jobs` (same pattern as #1590's maintainer re-tile). The pipeline cannot run it (no OSM extract, no swissALTI3D cache).

## Out of scope

- Brown ground between widely spaced tracks (the ballast bed reaches 2.4 m from a centre line, `zuerich-rail.js` `TRACK.bedHalf`): follow-up if it remains after the re-tile.
- The south Sihl still shares one median level from Sihlcity to the HB (a steep river levelled flat); a separate issue.
- #1865 (terrain 0.5 m over the Limmat at x 30 z 216): a shore/grid effect next to the Münsterbrücke abutment, its own plan.

## Acceptance

See the issue body.
