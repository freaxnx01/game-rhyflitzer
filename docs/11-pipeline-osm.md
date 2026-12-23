# Pipeline step 2: OSM world

Replaces the prototype's hand-traced roads, river and houses with real ones from OpenStreetMap, in the same frame as the measured terrain.

## What it does

`pipeline/osm.py` has three commands.

**`cut`** (heavy, one-off) cuts the region plus 2 km padding out of each Geofabrik country extract with `osmium extract -s smart`, then merges the parts with `osmium merge`. It takes every `*.osm.pbf` in `--pbf-dir` (except `*.cut.osm.pbf`), so keep stray files out of that folder. Run it on a node with spare RAM, never on the shared agent box (see the incident in [08](08-pipeline-terrain.md)). The real cut ran in a throwaway LXC on odroid-plus-pve: peak 3.58 GB, 30 s, result 3.7 MB (302,119 nodes, 42,583 ways, 1,308 relations).

**`build`** (light) reads that small `.osm.pbf` and writes one JSON file, `data/world_hochrhein.json` (about 2 MB). Modules in `pipeline/`:

- `geo.py`: the shared frame (LV95 origin, game x = east, z = south), default bbox (`DEFAULT_BBOX`, south to Flugplatz Schupfart since #47) and origin, padding. `CORE_BBOX` keeps the first, smaller region (S 47.532) for the golden tests. `terrain.py` uses it too.
- `mmh.py`: reads `.mmh` heightmaps and samples them (bilinear).
- `osm_read.py`: pyosmium reader into ways, areas, named nodes.
- `world_roads.py`: road pieces, widths, junctions, markings.
- `world_water.py`: water polygons, water levels, the water SDF.
- `world_buildings.py`: building selection, heights, roofs, palettes.
- `world_props.py`: street furniture (lamps, hydrants, benches, bins, bike racks, recycling containers).
- `world_boundaries.py`: Gemeinde boundaries (OSM admin_level 8) as lines.
- `world_parking.py`: car parks (open-air and roadside `amenity=parking`) with painted bay lines.
- `world_forests.py`: woods (`landuse=forest`, `natural=wood`) as merged outlines with the roads and car parks cut out.
- `world_bus.py`: the chosen PostAuto lines (OSM `route=bus` relations) as routes with kerb-side stops.
- `anchors.py` + `anchors.json`: landmarks, start, checkpoints, finish, labels, areas, resolved from OSM ids.

`timetable.py` is not part of `build`: it is its own command, run once per timetable year against a GTFS zip, and it writes `data/timetable_hochrhein.json` (see **Bus routes and timetable** below).

**`world`** (#166, light except the cut) builds *any* rectangle inside Switzerland into a playable region without a hand-written anchors file — see [Any Swiss rectangle](#any-swiss-rectangle-osmpy-world-166). Its own modules:

- `frame.py` + `ch_outline.geojson`: the frame of a generated world — an LV95 rectangle snapped to 250 m, the size limits, the Switzerland check, the world id. `ch_outline.py` regenerates the outline (one-off).
- `osm_cut.py`: the four-step cut that stays under 2 GB and still keeps whole woods and lakes.
- `places.py`: the generated start point, village signs, J list and the world's name, all from OSM.
- `world_stations.py`: the railway stations of a generated world — platforms, canopies, the station building, the name board (#1619).
- `region.py`: the orchestration — cut → terrain → `osm.build_world` → generated content → `world.json` + `terrain.mmh` + `meta.json`.

## Run it

The cut (once; needs osmium-tool and about 4 GB RAM):

```bash
# in a throwaway LXC / VM with spare RAM, country extracts in ~/geodata/geofabrik
cd pipeline
python osm.py cut --pbf-dir ~/geodata/geofabrik --out cache/osm/hochrhein.osm.pbf
python osm.py cut --pbf-dir ~/geodata/geofabrik --out cache/osm/hochrhein.osm.pbf --dry-run   # print the osmium commands only
```

Copy `hochrhein.osm.pbf` back to `pipeline/cache/osm/`. The extracts need `switzerland-latest` and a German file covering Baden-Württemberg's Hochrhein (for example `freiburg-regbez`). On the day of the first run the Geofabrik `-latest` URLs were in a redirect loop, so already cached extracts (2026-09-28) were copied in by hand.

The current extract is the **#47 south cut**: `--bbox 7.905 47.500 8.030 47.572`, cut from the same cached 2026-09-28 country files in a throwaway LXC on odroid-plus-pve on 2026-10-10 (4.8 MB; 407,685 nodes, 55,675 ways, 1,970 relations). The same snapshot keeps the core's objects identical, so the core golden numbers did not move. The pre-#47 extract is kept as `cache/osm/hochrhein-core-2026-10-01.osm.pbf`; only `hochrhein.osm.pbf` is current.

The build (seconds, on any machine):

```bash
cd pipeline
python fields_ch.py fetch --out cache/lwb/hochrhein.geojson   # #506: the cantonal farm parcels (once, ~7 MB)
python osm.py build --pbf cache/osm/hochrhein.osm.pbf \
    --mmh ../data/terrain_hochrhein.mmh --out ../data/world_hochrhein.json \
    --fields cache/lwb/hochrhein.geojson --dsm-heights cache
```

Keep `--dsm-heights` in every rebuild of the committed world: without it the building heights fall back to OSM tags and defaults, and the rebuild silently changes ~2,800 buildings (see *Building heights* below).

Options: `--bbox W S E N`, `--origin LAT LON` (same defaults as `terrain.py`), `--house-dist 30`, `--big-building-area 1000`, `--anchors anchors.json`. Without `--mmh` the water levels fall back to 0.

Tests: `cd pipeline && pytest` runs the pipeline tests only (the golden test needs the cut extract and skips without it). Prototype unit tests: `node --test tests/*.test.mjs` (on Node 24 the folder alone does not work, use the glob). Browser smoke tests (Playwright, headless Chromium with SwiftShader, slow: allow several minutes): one-time setup `cd pipeline && ./.venv/bin/pip install -r requirements-dev.txt && ./.venv/bin/python -m playwright install chromium`, then `cd pipeline && ./.venv/bin/python -m pytest ../tests -q`. They load the page with and without the world file and put the car into the Rhine and under an overpass; the OSM cases skip without `data/world_hochrhein.json`.

Real build, 2026-10-01: 2,616 road pieces, 2,309 junctions (nodes shared by two or more kept roads), 377 water entries, 1,806 buildings, 142 rail pieces, water SDF 1181 × 550.

## The world file (MMW1)

```
{
  "format": "MMW1",
  "origin": { lat, lon, E, N, crs },  "bbox": [W, S, E, N],  "sources": [...],
  "params": { houseDist, bigBuildingArea, built, pbf },
  "roads":     [{ id, n, cls, w, mark, bridge, layer, oneway?, lanes?, pts: [[x, z], ...] }],
  "junctions": [[x, z, r], ...],
  "grades": [{ pts: [[x, z], ...], hw, ctl: [[t, cut], ...] }],
  "water":     [{ kind, level, rings: [[[x, z], ...], ...] }],
  "waterSdf":  { x0, z0, step, w, h, data: "<base64 int8>" },
  "buildings": [{ id, h, roof, palette, rect: [cx, cz, w, d, angle], ring: [[x, z], ...] }],
  "rail":      [[[x, z], ...]],
  "railBridges": [{ layer, pts: [[x, z], ...] }],
  "props":     [{ kind, x, z, rot }],
  "parking":   [{ id, name?, ring: [[x, z], ...], holes?, bays, lines: [[ax, az, bx, bz], ...], sign?: [x, z, rot] }],
  "forests":   [{ ring: [[x, z], ...], holes?: [[[x, z], ...]] }],
  "fields":    [{ kind, ring: [[x, z], ...], holes?, dir, src }],   // #506: kind = cereal|maize|rapeseed|root|fallow|bare|meadow|meadowDry|pasture|orchard|vine, src = lwb|osm
  "boundaries": [{ id, names: [a, b], pts: [[x, z], ...] }],
  "anchors":   { landmarks, cps, labels, areas, start, finish },
  "busRoutes": [{ id, line, name, from, to, pts, len, cut, stops: [{ uic, name, s, x, z, rot }] }]   // #682, only with the `bus` anchors key
  "stations":  [{ n, x, z, platforms: [[[x, z], ...]], roofs: [{ ring, rect: [cx, cz, w, d, angle] }],
                  board: { x, z, rot, w, off }, b? }]                                              // #1619, generated worlds only
}
```

Coordinates are game metres (x east, z south), rounded to 0.1 m; `props[].rot` is rounded to 0.01 rad. `mark` is one of `none`, `centre`, `centre-solid`, `cycle`, `cycle-left`, `cycle-right`, `motorway`. `waterSdf` holds distances to the nearest water on an 8 m grid, quantised to pixel centres. `anchors.landmarks` are `{x, z, kind, h, rot}`; `start` is `[x, z, heading]`.

## Rules

**Roads.** Drivable OSM highways (motorway down to service roads; footways only when they are bridges; tunnels, driveways and parking aisles skipped), split into pieces where tags change. Width from the `width` tag, else a default per class (motorway 14 m, primary 9 m, residential 5.5 m, service 4 m). Junctions come from shared nodes. Bridges carry `bridge: true` and a `layer`. Railway bridges (`railway=rail` with a `bridge` tag) leave `rail` and go to `railBridges` with their `layer` (1 when untagged); pieces that share an endpoint are merged per layer. The prototype lifts them onto rail decks and cuts the road underneath (#76). `rail` also takes `railway=construction` ways tagged `construction=rail` or `usage=main|branch` (the Hochrheinbahn on the German bank while DB electrifies it, #1421); bridges among them behave like any rail bridge.

**oneway and lanes (#679).** Both keys are optional and written only when known. `oneway: true` means the road is one-way and `pts` runs in the travel direction (ways tagged `oneway=-1` are reversed at build). One-way is implicit for `junction=roundabout`/`circular`, `motorway` and `motorway_link`; an explicit other value (`no`, `reversible`, `alternating`) wins, and then no key is written. `lanes` is the OSM `lanes` total (per carriageway on a one-way road), absent when unknown. Trails carry neither key.

**Road height profiles (`zp`, #1152).** Every eligible road carries `zp` right after `pts`: its own smooth height profile, heights in game metres (absolute minus the terrain's base) every **4 m** of arc length along `pts`, the last at the road's full length, rounded to 0.01 m. Before it, the game draped every ribbon on the 16 m terrain mesh, so a road crossing cells diagonally picked up the heights of the embankments and ditches beside it and undulated ("Wellenstrassen"). Eligible: `cls` in `world_roads.DRIVE` or a trail, and not a `bridge` — footways reach the world only as bridges and the game-only cycleway paths stay draped. Source per sample, in this order: the **swissALTI3D 2 m** tiles of the terrain step's cache, **LGL DGM1** only when `--dgm-dir` is given *and* the `.mmh` header lists DGM1, else the `.mmh` itself; a sample more than **5 m** off the `.mmh` (`GUARD`: a cliff or seam artefact) takes the `.mmh`. The axis is sampled every 2 m, extended 3 sigma past both ends, and smoothed with a Gaussian of **15 m** (motorway, trunk), **8 m** (links and other main roads) or **4 m** (the rest and trails). Then junctions are pinned in class-rank order (motorway first, trails last, ties by id): a road takes the finished roads' heights wherever it shares an end, ends on another road's interior or crosses one at the same layer, as a smoothstep correction fading over **30 m** (a linear tent leaves a kink there, which the game's ribbon and its terrain patch cut at different stations). The game lays the ribbon on the profile and fits the terrain beside the road to it, cut or fill (`FIT_CELLS` in `index.html`). A world without `zp` draws and drives exactly as before, and `?noprofile=1` takes that path on purpose for the cost measurement.

Idempotent retrofit, like `cap_ridges.py` (a CI runner has no OSM extract):

```bash
cd pipeline
.venv/bin/python road_profiles.py --world ../data/world_hochrhein.json --mmh ../data/terrain_hochrhein.mmh --cache cache
```

`osm.py build --profiles CACHE [--dgm-dir DIR]` does the same inside a build (it needs `--mmh`: the base and the fallback heights); without `--profiles` the build output is unchanged. `region.build_world` — every editor and API world (#166) — always profiles. Gallery worlds pinned to an older build keep their draped roads until the operator re-queues them (`service/README.md`, "Rebuild gallery worlds after a pipeline fix"); the `PIPELINE_VERSION` is not bumped, so world ids stay. Hochrhein: 3553 roads, 110 229 stations, +0.65 MB; Ehrendingen: 472 roads, 15 261 stations, +0.09 MB. On the German bank beyond the swissALTI3D strip the terrain is the no-data fill, so roads there get profiles as flat as their terrain (adding LGL DGM1 to the Hochrhein terrain is a separate issue).

**Buildings.** Kept if within **30 m** of a drivable street, plus every building of **1,000 m²** or more, wherever it stands, so Sisslerfeld does not go empty. Public buildings (`building=` `train_station`, `church`, `chapel`, `public`, `civic`, `government`, `school`, `kindergarten`, `transportation`) are kept wherever they stand (#761). For hand-made regions (Hochrhein, Ehrendingen), drivable means main roads (trunk, primary, secondary, tertiary and links). For generated worlds (#166), drivable also includes residential, living_street, unclassified and service streets. Dropped: `roof`, `carport`, `construction`, `ruins`, footprints under 20 m², and the footprints listed in `exclude_buildings` in `anchors.json` (the DSM chimney, the DSM water tower and the Plattform Sisslerfeld; a fourth id there, the Holzbrücke, is a `man_made=bridge` and not a building; the Münster's two civic neighbours, the station buildings of Stein and Sisseln (all drawn by hand) and the Reformierte Kirche Stein (a swissBUILDINGS3D landmark, #715)). Height from `height` (80 % is walls), else `building:levels` × 3 m, else a default per type; the pipeline applies no height floor, the prototype clamps flat buildings to at least 3 m. Gable roof if the footprint is under 250 m² and at least 85 % of its rotated rectangle, otherwise flat; for measured buildings the ridge overrides this (see Building heights). Buildings inside DSM-Firmenich get the industrial palette. Real roofs come in step 3.

**Markings** (per way, from OSM tags; checked against the Sisseln Hauptstrasse photo and video):

| OSM tags | `mark` | Drawn |
|---|---|---|
| cycle lanes both sides, `lane_markings=no` | `cycle` | yellow broken line 1.3 m inside each edge, no centre line |
| cycle lane on one side | `cycle-left` / `cycle-right` | yellow broken line on that side, white centre line |
| none of the above, and the way is a main class (trunk, primary, secondary, tertiary and their links; any `lanes` value) or has `lanes` ≥ 2; not `lane_markings=no` | `centre` | white broken centre line |
| passes the `centre` test and `overtaking=no` | `centre-solid` | white solid centre line for the whole way |
| passes the `centre` test without `overtaking=no`, on a bend tighter than 150 m radius | `centre-solid` for that stretch | the way is split there; stretches shorter than 20 m join their neighbour |
| `motorway`, `motorway_link`, `trunk` | `motorway` | white lane dashes, solid edges (checked first, before all other tags) |
| everything else (residential, service, pedestrian, footways, or `lane_markings=no` without cycle lanes) | `none` | nothing |

The cycle-lane tests run before the centre test, so a main road with cycle lanes gets `cycle*`, not `centre`. Dash length and gap are 3 m / 3 m (innerorts), centre line 15 cm, from cantonal guidelines (Luzern vif 653.201, Zürich TBA) that quote VSS SN 640 850. The norm itself was not accessed. The 1.3 m inset and the solid-line width are not from the norm. The pipeline has no inside/outside-town flag, so outside villages the dashes are denser than the 3/6 m rule.

**Props (street furniture).** Point-like OSM objects next to the roads, classified by `world_props.classify` into exactly seven kinds. Nodes carrying the tag, plus areas for `amenity=bicycle_parking` and `amenity=recycling` (taken at their centroid):

| `kind` | OSM selection | In bbox | ≤ 15 m from a road |
|---|---|---|---|
| `lamp` | `highway=street_lamp` | 2,252 | 1,928 |
| `hydrant` | `emergency=fire_hydrant`, **except** `fire_hydrant:type=underground` or `pipe` | 838 (all types) | 769 (all types; about 40 % survive the exclusion) |
| `bench` | `amenity=bench` | 624 | 270 |
| `bin` | `amenity=waste_basket` | 327 | 176 |
| `bike_rack` | `amenity=bicycle_parking` | 41 | 21 |
| `glass_container` | `amenity=recycling` with `recycling:glass_bottles=yes` or `recycling:glass=yes` | 13 | 11 |
| `clothes_container` | the same with `recycling:clothes=yes` (glass wins when both are tagged) | 4 | 3 |

Counts measured on the 2026-10-01 extract while the design was written; the build logs the real ones per run. Underground hydrants (725 of 1,226) are a lid in the ground, not something to drive into, so they are not props — they also explain most of the hydrants that OSM puts on the road surface.

**Reach.** Kept only when the distance to the nearest kept, non-bridge road **edge** (centre line minus `w/2`) is at most **15 m**, so props stay where a car can reach them.

**Edge rule.** A prop inside a road band (closer to the centre line than `w/2 + 0.6` m) is moved perpendicular to exactly `w/2 + 0.6` m, on the side it was already on; a prop sitting exactly on the centre line goes to the right-hand side of the road's direction. It is then re-checked against *every* nearby band: still inside one (junctions, narrow gaps) means it is dropped rather than left in a lane. A prop inside the band of a **bridge** is dropped outright, so no invisible post ends up on a deck. `bench` and `bike_rack` are turned parallel to the nearest road (`rot = atan2(dz, dx)`), every other kind keeps `rot = 0`.

**Collision.** The prototype draws one `InstancedMesh` per kind. `lamp` (0.3 × 0.3 m) and `hydrant` (0.4 × 0.4 m) get a small OBB and stop the car; benches, bins, bike racks and both containers are decoration until the fun-physics follow-up gives them hit behaviour.

**Car parks.** `amenity=parking` areas with `parking=surface`, `street_side` or no `parking` tag become `parking` entries (`lane`, `underground` and `multi-storey` are skipped). Bays, first match wins: mapped `amenity=parking_space` areas inside the lot; else rows of 2.5 × 5 m bays on both sides of every `service=parking_aisle` through the lot; else a rule on the lot's minimum rotated rectangle (narrower than 3.5 m: parallel bays 6 m long; under 7 m: one row across the strip; under 16 m: one row away from the road; wider: two rows). Bays overlapping a house, a road band, an aisle or each other by more than 0.5 m² are dropped (touching a wall is fine); a numeric `capacity` keeps the bays nearest the lot's centre. Each lot exports its outline, the bay count and deduplicated bay edges without the open fronts; named lots get a sign position by the nearest road. Design: `docs/superpowers/specs/2026-10-02-car-parks-design.md`.

**Stations (#1619, generated worlds only).** `world_stations.build`, called from `region._world` after `osm.build_world`, writes the optional top-level `stations` key (Hochrhein, built by `osm.py build`, keeps its hand-made `stationAt` stations and has no key). One entry per station or halt node inside the frame — `stations_osm.classify`, so no subway, tram or bus stop — that has a platform or a station building: `platforms` are the rings of its `railway=platform` ways (a closed way is the polygon, an open way a 3 m strip; underground ones and those under 20 m² dropped, centroid inside the frame), largest first; a platform belongs to the station of its `name` tag, else to the nearest station node within 300 m. `roofs` are the `building=roof` areas within 2 m of a kept platform — the canopies `world_buildings.SKIP` drops elsewhere stay dropped — each with its minimum rotated rectangle. `board` places the blue name board: on both long faces of the station building (`b`, its id in `buildings`), the nearest `building=train_station` within 150 m, which also gets the Hochrhein station colours (`fc #e0d8c8`, `rc #5a4a48`) unless OSM tags gave colours; else free-standing at the centre of the largest platform. A station with neither platform nor station building gets no entry. Nothing the client draws from this is solid. Design: `docs/superpowers/specs/2026-12-09-generated-world-stations-design.md`.

**Game-only roads (#42).** `anchors.json` `roads` lists roads OSM lacks or tags as track/construction/proposed. Each piece is assembled from OSM ways (whole, or a `from`/`to` sub-range) and hand points and becomes ordinary road entries with a negative id; an optional `path` adds a cycleway ribbon at a fixed offset. `replace` removes the OSM ribbons a game road takes over (within 1 m), `trim` removes ways within `hw + 24 m` of a grade. A `grade` exports `grades[]`: the centreline of the graded stretch, a corridor half-width `hw` and controls `[t, cut]` (metres along it, metres below the uncut terrain; first and last cut 0). Rail within `hw + 24 m` of a grade moves to `railBridges` (layer 1), and the prototype cuts the grade into #76's terrain patch. Game roads are added after the OSM roads are built: buildings, props and car parks see only the OSM roads, so they do not change; the forests see the game roads too, so no wood grows over them. The Südspange ESP Sisslerfeld (Kanton Aargau, kNP 2023) is the first one.

**Forests (#13).** `landuse=forest` and `natural=wood` areas are repaired, clipped and merged into one set of outlines. Every exported road — bridges and footways included — cuts a corridor of `w/2 + 5 m` through them, car parks are cut out with 3 m, parts and holes under 500 m² are dropped, and the rings are simplified by 1 m and rounded to 0.1 m. Names and `leaf_type` are not kept (2 of 595 areas are named). The prototype places the trees itself from the outlines (edge row every 6 m, fill 1/600 m², cap 70,000, seeded). Every forest tree is solid at the trunk like a scattered tree (#131, #211), so the car drives into a wood and between its trees, on a slower forest floor, and drives every road through one. Real extract: about 160 parts, 15.7 km², 248 km of edge, ≈ 115 KB. Design: `docs/superpowers/specs/2026-10-03-forests-design.md`.

**Farm fields (#506).** The Kanton Aargau "Landwirtschaftliche Nutzungsflächen" (geodienste.ch WFS, one `fields_ch.py fetch` into `cache/lwb/`, never inside `build_world`) give a crop per parcel (`lnf_code` → `kind`; overlays and 8xx/9xx dropped); OSM `landuse=farmland|meadow|orchard|vineyard` fills only where the cantonal data has nothing (the German bank), `farmland` getting a deterministic crop by `id % 5`. Every parcel keeps `w/2 + 1 m` off roads (bridges included), 3 m off rail and car parks — the #290 guarantee is made here, structurally — and also 3 m off the Crash-Platz (`world_fields.CRASH_YARD`, mirrored from `crashyard.js`; only for the Hochrhein origin), then a 1.5 m grass seam insets each parcel by 0.75 m and parts under 300 m² drop. Rings simplify by 1 m **before** the corridor cut (a simplify afterwards can bulge an edge up to its tolerance back into the 1 m gap; measured 98 violations on the real data, 0 with the right order), and `dir` is the parcel's long side for the furrow direction. Farm identifiers (`identifikator_be`, `nutzungsidentifikator`) are never exported. Real data (2026-10-31): 4730 fetched features, ~3500 parcels, ~2440 ha on the Swiss side, all eleven kinds. Design: `docs/superpowers/specs/2026-10-31-farm-fields-design.md`.

**Building ages (#530).** `era_1952.py` is a retrofit (like `cap_ridges.py`, no rebuild): it reads the GWR extract cached by `gwr_ch.py fetch` (`cache/gwr/`, never inside `build_world`) and flags Swiss buildings newer than 1952 with `modern: true`, sets `world.era = {"year": 1952}` after `sources` and adds the GWR source line. A building is old if a register point inside its footprint (+2 m) has year <= 1952 or no year and period 8011/8012; modern if it has points and none is old or ambiguous (8013 without year). Undecided ones (no match, or only 8013): industrial or unmatched under 60 m2 are modern, otherwise they stay only if every decided neighbour within 30 m is old. German side (centroid outside `ch_outline.geojson`) is never flagged. Idempotent: `python era_1952.py --world ../data/world_hochrhein.json --gwr cache/gwr/hochrhein.json`. It also writes the register's build year onto every Swiss building with a register point inside its footprint (+2 m), for the debug height label (#1970): `gy` (the oldest known year) plus `gyMax` (the newest, only when it differs), or — when no matched point has a year — `gp`, the build period of the oldest known period code as display text (8011 `vor 1919`, 8012 `1919-1945`, 8013 `1946-1960`, 8014 `1961-1970`, 8015 `1971-1980`, 8016 `1981-1985`, 8017 `1986-1990`, 8018 `1991-1995`, 8019 `1996-2000`, 8020 `2001-2005`, 8021 `2006-2010`, 8022 `2011-2015`, 8023 `2016-2020`, 8024 `2021-2025`). Unknown period codes, unmatched and German buildings get no key; every run removes stale keys first. `--years-only` writes these keys alone and leaves the `modern` flags, `world.era` and `sources` untouched — that is how the committed world is refreshed without a fresh register flipping the 1952 verdicts that `era_roads.py` and `era_fields.py` were built on.

**Traced houses (#530).** `era_traced.py` is the retrofit step after `era_1952.py` (order: `era_1952.py` → `era_traced.py` → `era_roads.py` → `era_fields.py`; it needs `world["era"]` and fails with a clear error, writing nothing, without it). Sisseln lost houses that no register lists any more; `era_traced_sisseln.json` holds 28 of them traced by hand (LV95 footprints from the Siegfried map and SWISSIMAGE HIST 1946, tracing references only, no imagery is stored or loaded) and each is kept clear of the 1952 roads and of buildings that stand in 1952. `house` converts one entry to the game frame as a building (`h` 6 m = two storeys, gable roof (the roof shape follows the game's gable default), village palette, `rect` from `world_buildings.roof`); `apply` writes them as the last key of `era` (`era.houses`, replaced on every run, other `era` keys kept, also by a re-run of `era_1952.py`) and adds the source line "Historic houses: traced from the Siegfried map and SWISSIMAGE HIST 1946 © swisstopo". `era_roads.py` counts these houses as old footprints, so their streets stay. Idempotent: `python era_traced.py --world ../data/world_hochrhein.json`.

**Roads of 1952 (#530).** `era_roads.py` is the second retrofit step (run it after `era_1952.py` and `era_traced.py`, it reads the `modern` flag on the buildings and the footprints in `era.houses`): it sets `modern: true` as the last key of every road that did not exist in 1952 and removes it elsewhere. Rules, in this precedence, with the midpoint inside `ch_outline.geojson` (the German side stays as today, except the bridge): every road named `Fridolinsbrücke` on both banks; `motorway*`; non-main roads with at least 50 % of their length inside the Sisslerfeld industrial site (`industrial_sisslerfeld.geojson`, OSM way w1378060195, lon/lat); `residential`, `living_street` and `service` with no old Swiss building footprint (not `modern`, centroid inside the outline) within 25 m. Hidden residential, living_street and service ways that are the only link of a cut-off kept component to the main Swiss network are routable (junctions are shared vertices) and keep only the metres of the shortest route. A kept bridge (e.g. the Holzbrücke) joins every road vertex within 15 m of its ends, so a bridge end without a shared vertex gets its approach back the same way. Kept residential streets with old houses nearby (trim candidates) are then trimmed (`trim`, `TRIM_PAD` = 10 m): each keeps its house stretch (first old footprint minus the pad to the last plus the pad; a footprint counts for its nearest road, plus roads within 1 m of that distance), and, nearest the network first, each stretch is joined to the old network (the largest Swiss connected component of the kept roads that are neither candidates nor routable; every other such component is an island that is joined as well, and a kept interval ending within 15 m of a kept bridge end is extended to the road point nearest that end; a road end within 0.5 m of another road's segment is a junction there even without a shared vertex) by the shortest route through candidate, residential and "empty" roads, so a cut-off island is joined by route metres instead of whole restored roads, and a joined island carries later routes at no cost (Dijkstra over road vertices and stretch cut points, cost = metres not yet kept). `keep1952: [[a, b], ...]` lists the kept intervals in metres along `pts` (only if at least 0.5 m is dropped); a stretch with no route keeps its whole road; a kept residential street with no footprint of its own is treated like an "empty" road (hidden unless a route uses it). Idempotent: `python era_roads.py --world ../data/world_hochrhein.json`. It also sets `modern: true` on the landmark anchor `fridolinsbruecke` when its road is hidden (`era_fields.py` leaves that anchor alone), so the bridge's viewpoints and J entry are not offered in 1952. The Südspange (`-42001`, `-42003`) and its cycle path (`-42002`) are hidden by id as "late" roads on either bank (#1150; built in the 2020s, outside the motorway/industrial rules; precedence bridge > late > motorway > industrial > empty), and the four building-site signs `suedspangeBaustelleOst/West`, `suedspangeFahrverbotOst/West` get `modern` with them (`era_fields.py` leaves those anchors alone too).

**Fields of 1952 (#530).** `era_fields.py` is the third retrofit step (order: `era_1952.py` → `era_traced.py` → `era_roads.py` → `era_fields.py`; it needs `world["era"]` and the road `modern` / `keep1952` flags): the Sisslerfeld industrial site (`industrial_sisslerfeld.geojson`) was farmland in 1952, so it is covered with field strips written to `era.fields` (entries shaped like `fields`, `src: "era"`). `strips` rotates the site so its long axis runs along x (`direction`), cuts it into bands 18 to 40 m across (`STRIP_MIN`, `STRIP_MAX`) and each band into pieces 120 to 260 m long (`CROSS_MIN`, `CROSS_MAX`); a last band or piece under half the minimum merges into the previous one; each strip gets a crop from `ERA_KINDS` (cereal weighted 3 of 7, root, meadow, pasture, bare) from `random.Random(1952)`, so the output is deterministic. `layout` cuts the strips by the keep-out geometry, insets them by half a `SEAM` and drops parts under `MIN_AREA`. `keep_out_of` is what stays visible: non-`modern` roads cut to their `keep1952` intervals (buffer `w / 2` + `FIELD_GAP`), rail (`RAIL_GAP`), streams (`w / 2` + `STREAM_GAP`), forest and water outer rings (2 m), today's `fields` (`SEAM`), and non-`modern` buildings and car parks (`PARKING_GAP`). `flag_site` sets `modern: true` (last key) on the `parking` lots (by ring centroid), `props` (by `x`, `z`) and `anchors.landmarks` entries with `x` / `z` (the DSM chimney and water tower) inside the site, and removes the flag elsewhere; `KEEP_LANDMARKS = ("plattform",)` is never flagged. `flag_village_parking` (#1148) then flags the Swiss lots outside the site as `modern` too, unless the ring overlaps an old (non-`modern`) building by more than 1 m2 (`--outline`, default `ch_outline.geojson`; the German side is untouched). Idempotent (`apply` replaces `era.fields` and the flags): `python era_fields.py --world ../data/world_hochrhein.json`.

**Bus routes and timetable (#682).** The PostAuto lines listed in `anchors.json` as `"bus": { "lines": ["133", "134", "135", "143"] }` (OSM `ref` / GTFS `route_short_name`, never relation or GTFS ids — the GTFS route id carries the timetable year) go into the world as `busRoutes`, one entry per `route=bus` relation. Without the `bus` key the world has no `busRoutes` key at all, so Ehrendingen and generated worlds are unchanged. The relation's member ways with the empty role are chained node by node in relation order: each way is oriented so it starts at the previous way's last node, and a **closed way (roundabout) is ridden in its drawing direction** from the entry node to the first node where the next way attaches — never backwards. A way that attaches nowhere starts a new piece (logged as a gap); of several pieces only the longest is kept. The line is then clipped to the map, the longest remaining part is kept in travel direction, and `cut: [start, end]` says whether the route continues beyond the map at either end (both `false` for 133, whose whole length is inside the map since the #47 south cut; line 143 (#767) leaves the map at the east edge towards Kaisten and Laufenburg, so its routes are `[false, true]` and `[true, false]`). Stops are the relation's `stop*` nodes plus the `platform*` nodes whose `uic_ref` no stop node already covers, deduplicated by `uic_ref` and sorted by `s`; each is projected onto the clipped line (dropped and counted when more than **30 m** off it) and placed at the kerb **on the right-hand side of travel**, `w/2 + 0.5` m from the centre line, `w` being the width of the nearest world road. A stop without `uic_ref` is dropped and counted — it could not be linked to the timetable. A stop whose node lies **beyond the map** is dropped and counted (`stop-outside`; 143's Ritanne, 10.7 m past the east edge). Of several relations of one line with **the same in-map stop sequence** only the lowest relation id is kept (`duplicate-variant`): 143 has two relations per direction (via Kaisten village or direct) that are identical inside the map, and the timetable cut gives all their trips to the first one anyway. The link to GTFS is that UIC number: `ch:1:sloid:<N>` (the quay or its parent station) is `uic_ref` `8500000 + N`. Lines 134 and 135 (#808): 134 lies inside the map; 135 only between Frick Bahnhof and the east edge (cut like 143, six in-map variants). `world_bus.servable`, called from `osm.build_world`, drops a route with fewer than two in-map stops (`too-few-stops`): the timetable needs two in-map calls per trip.

The timetable is a **separate file** (`data/timetable_hochrhein.json`, format `MMT1`): it comes from GTFS, not OSM, and keeping it apart means a world rebuild never needs the 291 MB feed and no file mixes the two licences. Download the newest zip by hand from the [dataset page](https://data.opentransportdata.swiss/en/dataset/timetable-2026-gtfs2020) (~290 MB, no access code) into `pipeline/cache/gtfs/`, then cut it:

```bash
cd pipeline
systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 ./.venv/bin/python timetable.py \
    --gtfs cache/gtfs/gtfs_fp2026_20261104.zip --world ../data/world_hochrhein.json \
    --date 2026-11-10 --out ../data/timetable_hochrhein.json
```

Every table is streamed row by row (`stop_times.txt` alone is 3.7 GB unpacked, 42 M rows), so the step stays under the 2 GB cap; exit 137 means run it on odroid-plus-pve, never raise the cap. Kept are the trips of agency `PostAuto AG` whose `route_short_name` is one of the world's lines and which call **at least twice inside the map** — that last test is what drops the second PostAuto "133" in Neuchâtel. The same rule drops the second PostAuto "143" in Lauterbrunnen. `--date` is one reference **weekday** (a Tuesday outside the holidays; the tool refuses a Saturday or Sunday, because the game always runs the weekday timetable): the services active on it come from `calendar.txt` **and** `calendar_dates.txt` together, since the feed splits most services into single-weekday calendars and the Monday-Friday flags alone miss most trips. Monday to Friday of that week are evaluated too and every line whose trip set differs is logged, without failing. Each trip is assigned to the world route of its line whose stop sequence contains the trip's calls in order; times are integer seconds after midnight of the service day and stay above 86400 after midnight; trips are sorted by their first departure. 135's through trips Aarau - Frick - Laufenburg enter and leave the map twice, match no route and are counted `unmatched`. Refresh it **once per timetable year** — the file carries the feed version and validity so its age is visible; clause 5.2 of the [terms of use](https://opentransportdata.swiss/en/terms-of-use/) asks for the raw data's own frequency (twice a week), and the scheduled CI refresh that satisfies it is the follow-up #684. Source: `opentransportdata.swiss` (clause 5.1 asks the URL to be cited). Design: `docs/superpowers/specs/2026-11-05-bus-routes-timetable-design.md`.

**Water.** Rivers, lakes and riverbanks as polygons, cut into chunks along the river. Each chunk gets a level: the median of the measured terrain inside it, ignoring DEM nodata (exactly 0.0). Chunks with no valid sample inherit their polygon's median, narrow polygons use the terrain at a representative point, and all-nodata means 0.0. The Rhine sits about 5.5 m above the base near Sisseln (the Säckingen power plant reservoir), about -1.5 m downstream, with a step of about 7 m at the Säckingen weir. The base height 284 m is **not** the Sisseln water level.

**Anchors.** `anchors.json` resolves OSM ids to positions: Smile-Kreisel, stations, churches, the two bridges, the DSM chimney (about 140 m) and water tower (about 59 m), Plattform Sisslerfeld (position only, no model), Flugplatz Schupfart (`flugplatzSchupfart`, #47: lon/lat of the aerodrome's centroid, position only, a **J** target), start, checkpoints, finish, minimap labels and areas such as DSM-Firmenich and the Winkelacker quarter. The woods are not an anchor: they come from OSM (see **Forests**). The checkpoints snap to the nearest road in the prototype.

## Second region: Ehrendingen (#127)

A second, separate region (not adjacent to the Hochrhein): Ehrendingen AG, with the Wanderweg and Im
Böndlern. It uses the same two commands with its own constants (`geo.EHRENDINGEN_BBOX`,
`geo.EHRENDINGEN_ORIGIN`, `geo.EHRENDINGEN_BASE = 405`) and its own anchors file
`anchors_ehrendingen.json`. Hochrhein is untouched: no shared file changes.

The cut runs on **odroid-plus-pve**, never on the agent box or a CI runner — `osmium extract -s smart`
peaks at about 3.58 GB because the ID bitmaps span the whole planet ID range, and that peak does not
depend on the bbox size. Print the commands first (cheap, anywhere), using a directory that holds
**only** `switzerland-latest.osm.pbf` (symlink it), so the German file is not cut too:

```bash
cd pipeline
./.venv/bin/python osm.py cut --pbf-dir <dir with only switzerland-latest.osm.pbf> \
    --out cache/osm/ehrendingen.osm.pbf --bbox 8.322 47.476 8.366 47.515 --dry-run
```

Run the printed `osmium extract` and `osmium merge` in a throwaway LXC on odroid-plus-pve and copy the
result (~1–3 MB) back into `pipeline/cache/osm/`. Terrain and world then build on the agent box under the
2 GB cap:

```bash
cd pipeline
systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 ./.venv/bin/python terrain.py \
    --bbox 8.322 47.476 8.366 47.515 --origin 47.4948 8.3419 --step 4 --base 405 \
    --out ../data/terrain_ehrendingen.mmh
systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 ./.venv/bin/python osm.py build \
    --pbf cache/osm/ehrendingen.osm.pbf --mmh ../data/terrain_ehrendingen.mmh \
    --bbox 8.322 47.476 8.366 47.515 --origin 47.4948 8.3419 \
    --anchors anchors_ehrendingen.json --out ../data/world_ehrendingen.json --dsm-heights cache
```

Expect `w 844`, `h 1095` in the `.mmh` header, `min` between −15 and +5 and `max` around +440 (Lägern).
The build log must show `trails` > 0 and no `anchors: … not found`; both files stay under 4 MB. Exit 137
means the 2 GB cap was hit — move that step to the odroid LXC, never raise the cap.

**Trails (`trails`).** The anchors file's `trails` key lists OSM **way ids** that are kept as drivable 3 m
gravel roads although `world_roads.keep()` drops them (`highway=track`, `path`, …). Each listed way gets
`"trail": true`, width 3.0 and no markings; tunnels are still dropped, and a listed way that `keep()`
already accepts stays an ordinary road. The prototype draws them with the gravel texture and light on the
minimap. Ehrendingen lists the eight `highway=track` ways of the Wanderweg (Hofrain, then Steinbuckweg:
`w28183399`, `w685318985`, `w685318986`, `w28183458`, `w702208313`, `w347967817`, `w702208308`,
`w702208309`); the two residential Hofrain ways are ordinary roads already. Hochrhein keeps one trail, the paved
track the Königsweg runs into at the map's south edge (`w56451841`, #388): it is merged into the committed world file
by an idempotent step, like `road_profiles.py` (a CI runner has no OSM extract — the trail comes from the committed
excerpt `pipeline/koenigsweg_trail.osm`):

```bash
cd pipeline
.venv/bin/python world_trails.py --world ../data/world_hochrhein.json --osm koenigsweg_trail.osm --anchors anchors.json
```

**The region in the game.** `regions.js` holds the table (data URLs, the IndexedDB and best-time
keys, villages, Gemeinden, landmarks, tree box and forest line per region). `?region=ehrendingen` or the
Region row on the start screen picks one; a region whose world file is missing falls back to Hochrhein with
a toast. Golden test: `pipeline/tests/test_golden_ehrendingen.py` (skips without the extract); browser test:
`tests/test_region.py` (the data case skips without `data/world_ehrendingen.json`).

## Any Swiss rectangle: `osm.py world` (#166)

`osm.py build` needs a hand-written anchors file per region, so a new region is a day of work. `osm.py world`
builds **any** rectangle inside Switzerland into a playable region with no hand-written JS and no anchors
file — start point, village signs, J list, forests and the region's name all come out of OSM. This is the
pipeline library behind the region editor (phases 2–5); it is usable on its own from the command line.

```bash
cd pipeline
# the frame as an LV95 rectangle, cut out of the Swiss country extract
systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 \
  ./.venv/bin/python osm.py world --lv95 2666500 1257750 2670000 1261750 \
  --extract cache/osm/switzerland-latest.osm.pbf --out /tmp/world-166 --no-dsm
# or a lon/lat box, and an already cut regional extract
./.venv/bin/python osm.py world --bbox 8.3283 47.4850 8.3550 47.5030 \
  --pbf cache/osm/ehrendingen.osm.pbf --out /tmp/world-ehr
```

It prints the three written paths and exits **2** on a refused frame (the reason is on stderr:
`frame refused (outside-ch): …`). `--extract` cuts the frame out of a country extract itself; `--pbf` takes
an extract that is already cut and must cover the frame plus 1 km. `--no-dsm` skips the swissSURFACE3D
building heights (~850 MB of tiles per 15 km²). After every build, tiles over 2 GB in each of
`CACHE/swissalti3d` and `CACHE/swisssurface3d` are pruned oldest-first.

**Measured** (2026-10-10, GitHub Actions `ubuntu-latest`, under a hard `MemoryMax=2G`, `--no-dsm`):
3.5 × 4 km at Ehrendingen from the 523 MB Swiss extract — exit 0, **53 s**, peak RSS **1.92 GB**,
`world.json` 531 kB, `terrain.mmh` 3.6 MB; 471 roads, 217 buildings, **44 of 44 woods** (5.03 km², the
`-s smart` reference is 5.1 km²), 15 J places, 1 village, name `Ehrendingen`, base 387 m. The largest frame,
4 × 4 km, runs in 35 s at peak RSS 1.93 GB (the swissALTI3D tiles were already cached by then). Exit 137 or
a SIGTERM means the cap was hit — report it, never raise the cap.

**The frame (`frame.py`).** An LV95 rectangle `(e0, n0, e1, n1)`. Each edge is rounded to the nearest
**250 m** line, and after snapping every side must be **1–4 km** (`too-small` / `too-big`); a non-rectangle
is `bad-bbox`. The frame must lie **entirely inside Switzerland** or it is refused with `outside-ch` —
checked against `ch_outline.geojson`, the swissBOUNDARIES3D land area simplified to 50 m (~90 kB, committed;
`ch_outline.py` fetches it again from the geo.admin.ch REST API, only needed when the border data changes).
That rejects Büsingen and the other German enclaves, Liechtenstein, and any frame reaching across the Rhine.
`world_id(rect, version)` is the first 12 hex of a SHA-256 over the snapped edges and the pipeline version:
the same frame always yields the same id, and bumping `region.PIPELINE_VERSION` yields a new one.

**The cut (`osm_cut.py`).** Cutting one frame out of the 523 MB Swiss extract must stay under 2 GB, and
`osmium extract -s smart` (the `cut` command above) does not — its ID bitmaps span the planet ID range.
Plain `-s simple` fits in ~1.9 GB but loses every wood or lake whose outline leaves the cut: at Ehrendingen
it kept 1.1 of 5.1 km² of forest, dropping the Lägern wood (relation 4019). So the cut is four steps:

1. `osmium extract -s simple` — the frame plus 1 km.
2. `osmium tags-filter -R` — every `landuse=forest` / `natural=wood,water` / `water=*` **relation**, members
   excluded (~50 MB).
3. `osmium getid -r` — those relations that have a member way in the cut, plus the cut's own closed area ways
   that lost nodes at the cut edge, this time complete (~0.9 GB).
4. `osmium merge` of 1 and 3.

**Generated places (`places.py`).** The **start** is the point nearest the frame centre on a
`primary`/`secondary`/`tertiary` road, heading along that road; a frame with no such road gets no start.
**Village signs** come from `place=city/town/village/hamlet` nodes only, with the prototype's radii
(700/550/450/300 m) — `place=neighbourhood` and `suburb` get none, so Unterehrendingen has no sign. The
**J list**: every village/town centre first (west to east), then by kind in the order station, halt, town hall, church, school, attraction, viewpoint, stadium, square, each kind by name. Every `railway=station` and `railway=halt` is always listed (not tram, bus, subway or funicular stops), so the 15-entry cap (`J_MAX`) only limits the other entries. The same place
is listed once: a church node and its own building (same name, under 150 m apart) collapse to one entry, the
node winning. The **name** is the Gemeinde at the frame centre, found by casting 8 rays against the
`admin_level=8` boundary **lines** and taking the one name all first hits share (a relation in a cut is
incomplete, so there are no polygons to test against). A second Gemeinde holding 3 of 9 sample points makes
the name `A · B`; with no boundary lines at all, `region.fallback_name` takes the nearest village centre,
and failing that the frame's LV95 kilometres (`Region 2667/1259`).

**The automatic race (`race.py`, #179).** Every generated world gets a race: the start, **5 checkpoints** and
a finish on the road graph, each leg **500–1,200 m along the route** (`LEG_MIN`/`LEG_MAX`), no two race points
within **300 m** straight-line (`MIN_GAP`), every point at least **150 m inside the frame** (`EDGE`) — checked
again after snapping, which can move a point by up to `MAX_SNAP` 60 m. The game re-snaps every race point on
load with its own `snapRoad` (`index.html`: nearest road that is neither a bridge nor a motorway,
within 60 m), so a point it would move more than 1 m (`GAME_SNAP_TOL`) — e.g. one on a bridge with a yard road
beside it — is dropped before the search, and no candidate is sampled on a bridge. Candidates are the J list's named places
first (village centres excluded), then a point every **400 m** (`SAMPLE`) along the `primary`/`secondary`/
`tertiary` roads, then along `unclassified`/`residential`, nearest the frame centre first within each group, at
most **60** (`MAX_CANDIDATES`). A bounded depth-first search (`MAX_EXPANSIONS` 20,000) takes the 6-leg chain,
trying named places (+2) and main roads (+1) first. **Par time** is the route length at **45 km/h** (`PAR_KMH`,
rounded up) — an open point of the spec, to be tuned on test worlds once the game shows it (phase 2); the
autopilot's per-class speeds in `route.js` are not a limit for the player. A **checkpoint's name** is the candidate's own name, else the nearest station, church, school or
square within 150 m, else the nearest named street within 30 m, else `Checkpoint n`; a name is never used
twice. The **start heading** is the road's, turned round when it points away from the first checkpoint. All the
constants live in `race.py`, nowhere else. No start point or no chain that fits → no race, and the world is a
free-driving world (`region.race` is `null`, `anchors.cps` empty).

**The legs are measured with the game's own A\*, not a Python port.** "Drivable" has to mean drivable on the
graph *the game* builds — `buildGraph`'s shared-vertex nodes, its `joinTouchingEnds` snapping, its
largest-component-only rule. So `pipeline/route_matrix.mjs` imports `route.js` **unchanged** (no copy,
no `package.json`) and answers snap points and pair distances over stdin/stdout; `race.route_lengths` runs it
with Node. A port would duplicate ~150 lines of that logic and drift. Cost: **Node 22+** on the build host —
the same Node the prototype's `node --test` needs, because `route.js` is an ES module in a `.js` file with no
`package.json`. Without it `race.route_lengths` raises a `RuntimeError` naming Node; it never quietly drops the
race. The tests that need it (`test_race.py`'s bridge test, `test_region.py`'s race fixture,
`test_region_real.py`) skip without it; the other `build_world` tests stub the race out and run anywhere. Measured 2026-10-09: 650 pairs in 0.7 s on the 2,616-road Hochrhein world.

**The three files (`region.py`).** `region.build_world(rect, out_dir, extract=… | pbf=…)` runs
cut → terrain → `osm.build_world` (no anchors file, clipped to the frame) → generated content, and writes:
`house_dist=None` by default, so every building is kept (#1620; `PIPELINE_VERSION` is `"3"` since #2563); the < 20 m² and SKIP (`roof`/`carport`) rules still apply, and `--house-dist` on `osm.py build` keeps the street rule for hand-made regions.

- `world.json` — the ordinary MMW1 world file plus generated `anchors`
  (`landmarks: {}`, `areas: {}`, `labels` = the village signs, `start` when there is one, and from the race
  `cps` = the 5 checkpoints `{n, x, z}` and `finish`; `cps: []` and no `finish` without a race),
  `forests`, `stations` (#1619) and a new `region` block: `{id, name, gemeinden, villages, jlist, treeBox, forestAbove, race}` —
  `race` is `{par, len}` or `null`. Each J entry is `{n, kind, x, z, g}` (`g` = its Gemeinde). Buildings carry
  three optional keys from their OSM tags (#2563): `gy` (int, the year `start_date` names, when it names one),
  `flats` (true for `apartments`/`residential`/`dormitory`) and `farm` (true for farm buildings), each left out
  when OSM does not say it.
- `terrain.mmh` — step 4 m, `base` = the **lowest point of the frame** rounded down to a whole metre, so the
  valley floor sits near 0 (no hand-picked river level per region). Grid cells without swissALTI3D data (the
  grid edge reaching a few metres past the Swiss border) do not count for the lowest point and are set to 0; a
  frame with no terrain data at all is refused.
- `meta.json` — `{format: "MMR1", id, pipelineVersion, name, bbox: {lv95, lonlat}, origin, base, built,
  extract: {file, modified}, race, counts, sources, license, lastPlayed}`. `license` is the full ODbL notice;
  the world is an OSM derivative database.

**Limits.** The game does not read the `region` block until phase 2, and `regions.js` is untouched.
`--extract` needs osmium-tool, so the cut test and a real build skip where it is missing, and the race needs
Node 22+. Complexity limits and a build queue arrive with the API service in phase 3. Tests cover the whole
library without the Swiss extract or any network access (`tests/test_frame.py`, `test_osm_cut.py`,
`test_places.py`, `test_race.py`, `test_region.py`, `test_world_cli.py`, on a synthetic extract from
`tests/synth_osm.py`); `tests/test_region_real.py` re-measures the race on the cached Ehrendingen extract and
skips without it.

## Load it in the prototype

Automatic: the prototype fetches `data/world_hochrhein.json` at startup. If it is there, the whole layout comes from it (roads, Rhine, bridges, houses, landmarks, race points, minimap, markings) and the start screen shows `World: OpenStreetMap · N roads · N buildings` followed by all `sources` of the file joined with ` · ` (`© OpenStreetMap contributors, ODbL`, plus `Water levels: swissALTI3D © swisstopo` when the file was built with an `.mmh`). If it is missing or not valid, the hand-traced layout is used and the line reads `World: traced by hand`. Terrain comes from an `.mmh` the player loaded on the start screen (kept in IndexedDB) or, if there is none, from the published `data/terrain_hochrhein.mmh` ([08](08-pipeline-terrain.md)).

**Building heights (#17).** `osm.py build --dsm-heights [CACHE]` downloads swissSURFACE3D (0.5 m, about 40 tiles, ~500 MB into `CACHE/swisssurface3d`) and measures every footprint against swissALTI3D: eaves `h` = 10th percentile of the roof (a pitched roof's slope continued out to the wall line), ridge `rh` = 95th percentile minus eaves, both over the ground at the centre; marked `hsrc: "dsm"`. A footprint whose 95th percentile is under 2 m above ground (`NOT_BUILT`) was not built yet when the surface was flown (2020): it is counted as `not_built` and keeps its OSM-tag or default height. The roof shape follows the measured ridge (#43): `rh` ≥ 1.5 m on a footprint that fills at least 85 % of its rotated rectangle and is under 1,000 m² sets `roof: "gable"`, `rh` < 0.6 m sets `"flat"`, and between the two the footprint heuristic stands (a shallow roof and a parapet measure alike). The eaves are not touched by this. In the real extract about 170 footprints become gable (the 36 × 13 m Bodenackerstrasse rows 10, 12, 14, 18, 19, 20, 21 among them) and about 132 flat. The prototype draws measured buildings at that eaves height with a gable of `rh` (flat when `rh` < 0.6 m) instead of whole floors and a fixed 0.4 × width ridge. Real extract: 1,686 of 1,885 buildings measured, median eaves 5.1 m; 42 are `not_built`, and the rest (German side, outside the tiles) keep the OSM-tag or default height.

**Ridge cap (#630).** The surface model also measures tree canopy, so a shed under bank trees came out with a 20 m gable. A measured gable whose `rh` exceeds the short side of its rectangle is capped to `0.4 x` short side (the prototype's default rise); the eaves stay as measured and flat roofs are untouched. Buildings tagged church, cathedral, tower, `amenity=place_of_worship` or `man_made` tower/chimney/silo/water_tower keep their ridge; `chapel` is not exempt (the one tall chapel, the St. Wendelins-Kapelle, was canopy). Hochrhein at the time: 73 gables over the line, 72 capped, the Evang. Stadtkirche kept. Without the OSM extract (a CI runner) apply it to a committed world with `python cap_ridges.py --world ../data/world_hochrhein.json --keep-ids 390841597`; a full `osm.py build --dsm-heights` applies it on its own.

**House numbers (#12).** `osm_read` keeps every node with `addr:housenumber` as `AddrNode(id, number, x, z, street)` — the number and the street (public map data), never a personal name. A building gets an optional `addr`: its own `addr:housenumber`, else the numbers of the address nodes inside its footprint or on its outline (≤ 0.2 m; a node touching two footprints goes to the nearest centroid); several numbers become `first–last` (`6a–6d`). Numbered buildings also get an optional `st` (#557): their own `addr:street`, else the most common street of their address nodes (ties: alphabetically first). The game uses it to hang the house-number plate on the wall towards the street the address names. An OSM-referenced landmark gets `addr` the same way from its own tag (the Hallenbad: `2`). Real extract: 1,321 of 1,885 buildings numbered (1,050 own tag, 271 from address nodes; +16 KB).

**Gemeinde boundaries (#48).** `world_boundaries.py` reads the relations `boundary=administrative` + `admin_level=8` that have a `name`, which covers Swiss and German Gemeinden alike (Ortsteile at level 9/10 are left out). It exports their member **ways** as lines, so a border shared by two Gemeinden appears once with both `names` (sorted; one name when the other side is outside the data). Lines, not areas: `osmium extract -s smart` completes only multipolygon relations, so Gemeinden reaching past the padded cut are incomplete. The lines are clipped to the map, parts under 5 m are dropped, and coordinates are rounded to 0.1 m. The national border in the Rhine is included, because it is a Gemeinde border too. Real extract: about 28 lines, roughly 16.5 KB; Sisseln | Eiken is way 123001743 (both pinned in `tests/test_golden.py::test_gemeinde_boundaries`). The prototype draws them only while **G** is on.

## Generated worlds (`?world=<id>`, #167)

A world built with the region editor opens as `?world=<12 hex>` (the id is lowercase hex, anything else is ignored like an unknown `?region=`; `?world=` wins over `?region=`).

- **Host.** `WORLD_HOST` in `worlds.js` (a placeholder until #168 serves it; phase 3 changes it there and nowhere else). The game reads `<host>/worlds/<id>/{world.json,terrain.mmh,meta.json}`, and on a 404/410 asks `<host>/api/worlds/<id>` for `{"status": "expired", "bbox": {"lv95": [...]}}` so the expired-link panel can offer to build the same frame again (`editor.html?bbox=...`). An unreachable host shows the offline text, a damaged world the invalid text. `?worldhost=` overrides the host for tests and playtests on a localhost page, and only to a localhost target.
- **Zip.** **Download world** (only in a generated world) saves `rhyflitzer-<id>.zip` with `world.json`, `terrain.mmh`, `meta.json` and `LICENSE-ODbL.txt`. **Load world file** accepts such a zip (at most 32 MB; allowlisted names, no traversal, duplicates, encryption or zip64; per-entry caps also while inflating; CRC, JSON shape, `MMH1` header and size are checked) and only then stores it and opens the world. A refused file stores nothing and shows a de/en reason. A saved copy wins over the host and works offline; **Remove saved copy** deletes it.
- **Storage keys** derive from the id: saved file `world:<id>` and terrain override `terrain:world:<id>` (IndexedDB), best time `mm.best2.world.<id>` (localStorage).
- **No race.** A world without checkpoints hides the trial and Blitz; the surprise hunt works and the car starts at `anchors.start` (or the frame centre).

## Facade photos from Mapillary (#1367)

`pipeline/facades.py` cuts rectified wall photos (ground to eaves) for the buildings of one street in one Gemeinde from Mapillary street-level images (CC BY-SA 4.0). It is a maintainer step on agent-dev, never CI: it needs the Mapillary access token (Passbolt resource `c97a0094-2a65-404a-b581-1e8cab3f8ced`) in `MAPILLARY_TOKEN`, and the token is never committed or printed.

```bash
cd pipeline
MAPILLARY_TOKEN=... ./.venv/bin/python facades.py --street Hauptstrasse --gemeinde Sisseln
```

- **Buildings.** Those with `st` = the street whose centre lies inside the Gemeinde (polygonised from `boundaries`). The street facade is the footprint edge of at least 4 m that faces a road of that name within 40 m; a building with a postal address but no such edge (the Sisslerfeld industrial site) is `off-street`.
- **Images.** Fetched per bbox tile (< 0.01 deg², a full answer of 2000 is split) and cached with the 2048 px thumbnails under `pipeline/cache/mapillary` (git-ignored). Each image is a level camera (Mapillary's `computed_rotation` tilts about +3 deg up on the 2019 dashcam sequences) 1.4 m over the terrain, with the OpenSfM radial distortion. Per facade the best of all images within 45 m wins by visible share (sight lines against other footprints), view angle, distance and pixels per metre; the pose is then refined by up to 4 m / 1.5 m / 2 deg for the best brightness step across the wall outline (a fit at the edge of that box is dropped).
- **Review.** `pipeline/cache/facades/<gemeinde>-<street>/index.html` shows each source image with the projected outline and the crop. Auto-accepted only at score ≥ 0.45, visible ≥ 0.8, angle ≤ 70 deg, coverage ≥ 0.9 and vegetation (green hues) ≤ 0.25; the rest is reviewed. Decisions live in the committed `pipeline/facades_<gemeinde>.json`, keyed by OSM building id: `status` `accepted` / `rejected`, optional `image` to pin a Mapillary image id, `note`. A re-run keeps them.
- **Output.** Accepted crops `<building id>.jpg` plus `facades.json` with the image id, creator and capture date of each, as input for #1368. Not shipped as such; shipped textures stay CC BY-SA and need attribution in `CREDITS.md` and the start screen.
- **Gables.** Only reported (`gameGableEnd`), not cut: the game's ridge runs along `rect[2]`, which on near-square houses is often turned against the real ridge, so the triangle showed sky.
- **Sisseln, 2026-12-05.** Mapillary has two 2019 dashcam sequences along the Hauptstrasse, looking along the road, so every facade is seen at 35-80 deg. Of 49 addresses 21 are off-street, 2 have no image, 12 are accepted (7 good, 5 usable with a car, fence or steep angle) and 14 rejected (mostly hedges at the east end).

## Known limits

- Water levels ignore the DEM nodata fill, so a water body over unmeasured ground keeps the fallback level `0.0`. The German side has LGL DGM1 heights since #1161; `relevel_water.py` measures every such entry again from the new terrain without a rebuild: `python relevel_water.py --world ../data/world_hochrhein.json --mmh ../data/terrain_hochrhein.mmh`.
- A missing world file is one accepted 404 line in the browser console. Since 2026-10-01 `data/world_hochrhein.json` and `data/terrain_hochrhein.mmh` are committed and served on GitHub Pages (licences in `data/README.md`); the world file is offered under the ODbL. Rebuild and commit both after a pipeline change.
- Ortstafeln are not from OSM yet. Roofs are flat or gable until step 3.
- Generated worlds (`osm.py world`, #166) get OSM-fallback fields only: no `fields_ch.py fetch` step is wired there, and `osm_cut.RELATION_FILTERS` does not complete farmland relations (closed ways still work).
- Props come from OSM positions, which are often a few metres off; the edge rule keeps them out of the lanes, but some end up in a driveway or on a sidewalk. Street furniture that OSM does not map (paper-collection bundles, straw bales) is not there.
- Markings use the innerorts rhythm everywhere, are not interrupted at junction mouths, and bridge decks carry none.
- A world file with the right format tag but missing fields is not caught and breaks the page; delete or rebuild the file.

## Attribution (game credits)

- © OpenStreetMap contributors, [ODbL](https://opendatacommons.org/licenses/odbl/)
- Terrain and water levels: swissALTI3D © swisstopo
- Switzerland outline: swissBOUNDARIES3D © swisstopo
- Heights of buildings (Swiss side) and the DSM landmarks (chimney, water tower): swissSURFACE3D © swisstopo
- Farm fields (Swiss side): Landwirtschaftliche Nutzungsflächen © Kanton Aargau, [geodienste.ch](https://geodienste.ch/services/lwb_nutzungsflaechen) (free use, attribution required)
- Building ages (Swiss side): Gebäude- und Wohnungsregister (GWR) © BFS (free use, attribution required)
