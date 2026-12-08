# Trams in the Zürich WebGPU PoC (design)

Status: design, 2026-12-08. No code yet. Scope: `poc/webgpu-zuerich/` and the pipeline steps that feed it. The game is
untouched.

## Why

Zürich without trams does not look like Zürich. The Bahnhofstrasse, the Limmatquai, Central, Bellevue and the
Bahnhofquai are tram streets first. Today the PoC draws none of that: the pipeline keeps only `railway=rail`
(`pipeline/world_rail.py`), so the tram tracks are not in `world.json`, and the README lists "no trams or tram tracks"
under *Not in the PoC*. The maintainer wants trams for three reasons at once:

- **scenery:** the streets look right;
- **something to dodge:** trams that drive while you drive;
- **a ride of your own:** driving a tram on a line.

## Decided by the maintainer (2026-12-08)

- **Purpose:** all three: scenery, something to dodge while driving, and driving a tram yourself.
- **Order:** Stage 1 scenery → Stage 2 dodging (trams running to the real timetable, collisions, tram priority at
  signals) → Stage 3 driving a tram on a line.
- **Stage 1 track rendering:** a separate track mesh. The rails are narrow profiles flush with the road, with grooves and
  switches. It reuses the SBB track code (#1560: `poc/webgpu-zuerich/js/zuerich-rail.js`, `zuerich-rail-mesh.js`) without
  ballast and sleepers. Overhead line masts and wire are instances. Stop islands are drawn too. Rejected: painting the
  tracks into the road shader. It is flat close up, switches are hard, and stages 2 and 3 need the line data anyway.
- **Data:** the geometry comes from OSM: `railway=tram` ways, `route=tram` relations with `ref`/`colour`, and
  `public_transport=platform`/`railway=tram_stop`. The timetable comes from GTFS (opentransportdata.swiss, VBZ) for
  stage 2.

Decisions marked **coordinator's call** below were made while writing this document, not by the maintainer. Each one is
the default the builder follows unless the maintainer overrides it.

## Measured numbers (2026-12-08)

These come from the Overpass API, bbox = the current slice (`data/meta.json` lonlat 8.527439, 47.361678 … 8.557645,
47.382198), OSM as of 2026-12-08. They are taken once to size the work, and the build never uses them as constants.

| Quantity | In the slice |
|---|---|
| `railway=tram` ways | **326**, about **40.3 km** of single track. Every way is `oneway=yes` (324) or `no` (2), so a double-track street is two ways. |
| of these on bridges (`bridge=*`, `layer` 1–2) | 33 ways, 1.2 km: the Limmat and Sihl road bridges |
| of these sidings (`service=siding`) | 51 ways, 2.6 km |
| in tunnels | **0** |
| gauge / electrification | `gauge=1000` and `electrified=contact_line` on all 326 |
| `maxspeed` on tram ways | 34 ways, 12–48 km/h; the rest untagged |
| `railway=switch` nodes on tram ways | **197** |
| `railway=tram_level_crossing` nodes (tram × road) | **183** |
| `highway=traffic_signals` nodes on tram ways | 0 (the signals sit on the road ways, see stage 2) |
| `railway=tram_stop` nodes | **105**, all with `uic_ref`, **39** distinct names |
| `public_transport=platform` + `tram=yes` | 59 ways (no nodes) |
| `route=tram` relations touching the slice | **38**, all `operator=VBZ`, PTv2. Lines 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 14, 15, 17, 50, 51 (8, 9 and 10 have four variants each). All carry `colour`. |

The tiled frame (#1551, 55 km²) holds several times this. The tiler counts it at build time.

## Goals

- **Stage 1:** every surface tram track of the frame is drawn in the street. The rails sit flush in the road with their
  grooves, including switches and crossings, with overhead line (masts or wall anchors, span wire, contact wire) and the
  stop islands with a sign. It works on WebGPU and on the WebGL2 path.
- **Stage 2:** trams run along their lines to the real weekday timetable. They stop at the stops, brake and ring for a
  car on the track, push the car away on contact, and get priority at signalled junctions (that last part needs #1578).
- **Stage 3:** the player picks a line, direction and start stop, then drives that trip. The switches follow the line.
  The player controls the speed, stops at the stops and opens the doors. The HUD shows the delay against the timetable.
- Every stage keeps the fps target of the tiles design (comparison spots within 10 % of `main` before the stage).

## Non-goals

- No AI car traffic and no pedestrians. Those are separate topics (`docs/ai-notes/mm-traffic-ai.md`, #1578 stage 3).
- No bus lines in Zürich. The Postauto system (`postauto.js`) stays the game's.
- No real fleet mix (Tram 2000, Cobra, Flexity) in v1. There is one generic articulated tram (see stage 2).
- No underground or tunnel trams. No depots or the inside of depots.
- No live data (real-time GTFS-RT, delays). The timetable is static.
- No change to the game (`game.js`, game worlds, `data/timetable_hochrhein.json`).

## Anti-goals (things that must not happen)

- **No tram painted into the road shader.** The maintainer rejected that approach.
- **No second copy of the rail code.** The tram mesh reuses `zuerich-rail.js` / `zuerich-rail-mesh.js` through
  parameters (gauge, profile, no bed or sleepers), and the SBB look must not change.
- **No game world changes by accident.** The new pipeline output sits behind a flag, so a game world rebuilds
  byte-for-byte as before.
- **No new npm packages, no bundler, no server.** The PoC stays buildless.
- **No third-party branding.** No VBZ logo or wordmark on the tram, the signs or the HUD. Line colours and numbers are
  facts from OSM and stay. (Coordinator's call, matching the rule for third-party models: unbranded and credited.)
- **No tram that can be pushed.** A tram is kinematic, as the Postauto is (spec A0b): the car bounces off it.

## Constraints

- **Runtime:** buildless, three.js 0.187 via the import map, `three/webgpu` with TSL node materials. `?webgl=1` (WebGL2)
  must draw the same.
- **At most 8 vertex buffers per mesh on WebGPU.** WebGPU draws nothing for a mesh over the limit (#1547). Instanced
  attributes count, so per-instance data (line colour, section index) goes into **one interleaved** instanced buffer.
  The node test that guards the wall meshes (`WALL_BUFFERS`) gets a tram counterpart.
- **fps:** today 37–60 fps. Tiles target: comparison spots within 10 % of `main` (GPU browser, 1920 × 1080). Each tram
  stage may cost at most **5 %** at the Bahnhofstrasse and Limmatquai chase views (coordinator's call), measured the way
  the tiles plan measures. Draw calls: at most **4 per tile** for stage 1 (rails, islands, masts, wire) and **one per
  vehicle part** for all trams together in stage 2 (instanced).
- **Tiles (#1551):** tram tracks are cut at tile edges like `rail`, and lines, stops and the timetable are global. The
  tiler's tile keys are an explicit list (plan task 6: `id, box, content, buildings, roads, rail, models, …`), so `tram`
  has to be added to that list. It is not passed through by itself.
- **Memory:** pipeline steps on the Swiss extract or the GTFS zip run on `agent-jobs` or under
  `systemd-run … MemoryMax=2G`. `stop_times.txt` is 3.7 GB unpacked, and `pipeline/timetable.py` already streams it row by
  row.
- **Licences:**
  - **OSM:** © OpenStreetMap contributors, **ODbL 1.0**. This is the same attribution as today (`meta.json`
    `sources`/`license`). The tram keys are a derived database, published in the repo like the rest of the world.
  - **GTFS (opentransportdata.swiss):** the platform's **terms of use**, not a named licence
    (<https://opentransportdata.swiss/en/terms-of-use/>, checked 2026-12-08).
    - Clause 1: the data may be processed, analysed and published.
    - Clause 5.1: the URL *opentransportdata.swiss* must be cited as the source.
    - Clause 5.2: published data must be updated regularly, as often as the raw data is.
    - Clause 5.3: processed data is published under the data user's name.
    - Clause 7: no liability, no guarantee of correctness.

    The file-based GTFS needs no access code. `timetable.py` already writes `source` and `terms` into its output, and the
    README's *Sources and licences* gets both lines.
  - **Timetable year:** the feed the game uses (`gtfs_fp2026_20261104.zip`) is valid until **2026-12-12**. The 2027
    timetable starts on 2026-12-13, so stage 2 uses the **fp2027** feed.

## Approaches considered

### Stage 1: how to draw the track (decided)

| | Track mesh (chosen) | Tracks painted into the road shader (rejected) |
|---|---|---|
| Close up | Real geometry: the rail head, the groove and the joint catch the light and stay sharp at any distance | Flat. It blurs or aliases close up, and there is no groove depth. |
| Switches, crossings | Fall out of the geometry: the polylines overlap where they meet, as the rails do | Need a switch-aware distance field per pixel, which is hard to get right |
| Road shader cost | None. It reuses the chunked, near/far rail mesh from #1560. | Every road pixel pays for a track lookup |
| Stages 2 and 3 | Need the tram polylines anyway, so the same data serves the mesh, the vehicles and the ride | Would still need the line data next to the texture |

### Stage 2: where the trams' times come from

| | GTFS timetable (decided) | Invented headways |
|---|---|---|
| What you see | The real lines at the real times. Line 11 at Bellevue comes when the VBZ timetable says it does. | Every line every *n* minutes, with no link to reality |
| Data | The tooling exists: `pipeline/timetable.py` (#682) cuts the Swiss GTFS to the world's lines and writes `MMT1`, linked by UIC number. The OSM tram stops all carry `uic_ref`. | None |
| Runtime | `postauto.js` already places kinematic vehicles by timetable (`placeTrip`, `syncFleet`, `obstacleGap`) | New, simpler code |
| Cost | The feed download (~290 MB, by hand), a 2 GB-capped streaming cut, and the update duty of clause 5.2 | None |
| Night | Real: almost no trams after about 00:30 | Always busy |

The maintainer's decision names the real timetable and GTFS, so **GTFS is decided**. Invented headways are not built,
not even as a fallback. The empty night is a clock question instead (maintainer question 1).

### Where the tram data enters the pipeline

`osm_read.read` already keeps every way with a `railway` key, so `railway=tram` ways are in `data.ways` today.
`world_rail.build` drops them (`if w.tags.get("railway") != "rail": continue`). Two options:

- **(chosen, coordinator's call)** a new `pipeline/world_tram.py` called from `region.build_world` behind a new
  `osm.py world --tram` flag, like `--all-buildings`. It writes `tram`, `tramLines` and `tramStops` into `world.json`. The
  relations and stop nodes need a second pass over the cut, as `world_bus.read` does for Postauto lines (pyosmium meets a
  relation only after its members). Without the flag the keys are absent, so the game worlds do not change.
- a PoC-only script next to `stations_osm.py` / `parks_osm.py` writing `data/tram.json`. Rejected. The tracks are world
  geometry and have to go through the tiler with `rail` and `roads`, and a side file would need its own cut and its own
  tiler path.

## Data (all stages)

`world.json` (with `--tram`), coordinates in world metres as every other key:

- **`tram`**: one entry per surface `railway=tram` way clipped to the frame (`world_rail._clipped`):
  `{ id, pts, oneway, bridge, layer, service, maxspeed }`. The pipeline drops the ways with `tunnel` set, and unlike rail
  it keeps the bridge ways in the same list with their flag: a tram bridge is a road bridge here, and the tram rides on
  the road deck (see stage 1). `switches`: the `railway=switch` nodes on tram ways as `[x, z]`.
- **`tramStops`**: one entry per `railway=tram_stop` node, `{ node, uic, name, x, z, way }`, where `way` is the tram way
  it lies on. Both directions of a stop share one `uic_ref`, so a stop position is identified by its `node`, and a line
  refers to the nodes it calls at. A second list `tramPlatforms` holds the platform ways, `{ id, name, ring | pts, width }`: closed ways become
  rings, open ways become lines with `width` from the tag, else 2.5 m.
- **`tramLines`**: one entry per `route=tram` relation with a member in the frame:
  `{ id, ref, colour, name, from, to, pts, ways: [[wayId, dir, s0, s1], …], stops: [node, …] }`. These are chained and
  clipped like `world_bus.build`, and a relation that falls apart into pieces inside the frame keeps its longest piece
  (stats count the rest).
  - `pts` is the line's own polyline over the whole frame, simplified to 0.5 m. Stages 2 and 3 move along it. It is
    stored even though the tracks also exist per tile, because the tile `tram` geometry is cut at tile edges and only
    loaded near the focus, while a tram's arc length and timetable position need the whole line. This is about 1 MB raw
    over the frame. (Coordinator's call, from the builder check.)
  - `ways` maps arc-length ranges `s0…s1` to OSM way ids, so "same track" in stage 2 is the same way id.
- **`tramCrossings`**: the `railway=tram_level_crossing` nodes as `[x, z]` (183 in the slice). Stage 2b uses them to tie a
  track to a #1578 junction.
- `meta.json` `counts` gains `tram`, `tramStops` and `tramLines`.

**Tiler (#1551):**

- `tram` is cut at the tile box like `rail` (keeping `id` as `origId`, as roads do).
- `tramStops`, `tramPlatforms`, `tramLines`, `tramCrossings` and `switches` are few, cross tiles and are global, so they
  go into `global.json`.
- The tile JSON gains the `tram` key.

**Timetable (stage 2):** `pipeline/timetable.py` gets the options it needs to cut trams.

- `--agency` exists already. The VBZ agency name in the feed is checked by the builder.
- A new `--lines-key tramLines` reads the line list from the world.
- The route type comes from the feed's `routes.txt`. The Swiss feed uses extended route types, which the builder checks.

`--date` is a Tuesday in the fp2027 period outside the Zürich school holidays, chosen by the builder and recorded in the
file's `day` (coordinator's call). It writes `data/tram-timetable.json` in the existing `MMT1` shape (`stops`, `trips` with `line`, `route`, `to`,
`calls: [uic, arr, dep]`). The file is global and loaded when stage 2 starts. It is estimated at about 3,000 weekday
trips in the slice, under 1 MB raw.

**Node fixtures:** the fixture tests run on today's slice (`tests/fixtures/poc-zuerich/` after #1551). A small
**`tram.json` fixture** cut from the first `--tram` build holds the tram keys for the slice, so the node tests pin real
cases without a world rebuild (coordinator's call).

## Stage 1: scenery

### What is visible

- **Rails in the road.** Each track has two rail heads 1.000 m apart (metre gauge). Each rail is a bright steel strip
  about 6 cm wide with a dark groove about 4 cm wide on its inner side, lying a few millimetres over the road ribbon. Each
  rail also has a thin dark bitumen joint along both edges, as on Zürich streets. The groove is a dark strip with a
  darker inner edge and **no real depth**: geometry below the road surface would be hidden by the opaque road ribbon
  (coordinator's call, from the builder check). The rails are **not metallic**, as in #1560: a metallic pixel costs a
  screen-space reflection ray. Far away (the #1560 far version) the head is a single strip.
- **Switches and crossings** come from overlapping polylines. A diverging track's rails start on the main track's rails,
  so the tongue area reads as a switch. At each of the 197 `railway=switch` nodes a dark point-machine plate (about
  1.2 × 0.4 m) lies between the rails as a cue. No moving blades. (Coordinator's call.)
- **Where a tram leaves the road** (own right of way, e.g. on a square or a short turning loop), a pale concrete
  track slab, 3 m wide, lies under it. That way a track never runs over bare grass or ballast. (Coordinator's call. The
  builder logs how many metres of track lie outside every road ribbon.)
- **Overhead line:**
  - **Contact wire:** one wire per track, 6.0 m over the rail, zig-zagging ±0.2 m.
  - **Span wires:** across the street every ~30 m. Each end goes either to a **mast** on the kerb or, where a building
    wall is within 12 m of the outer track, to a **wall anchor** (rosette) 7 m up the facade, as on the Limmatquai and in
    the Bahnhofstrasse. (Coordinator's call; the 12 m is tuned by eye.)
  - Masts are slim steel poles of about 8 m.
  - All of them are instances: masts, anchors, wire spans as thin boxes or quads (no `THREE.Line`, which is 1 px).
    That is one draw call each per tile.
  - Wall anchors and the spans that hang from them belong to the tile's **buildings layer** and fade with it. Under the
    1.0 km buildings fallback they would otherwise hang from a far-city box or from nothing. Masts and contact wire
    belong to the detail layer. (Coordinator's call.)
- **Stop islands:** each `tramPlatforms` entry is a raised slab 0.22 m high (low-floor kerb height) with a light edge
  line, plus one sign pole per stop name and island with the name in plain text (`zuerich-text.js`, no VBZ logo) and the
  lines that call there in their OSM colours. There is no shelter in v1 (coordinator's call). Islands are **not
  obstacles** in stage 1, just as the SBB tracks are not drivable obstacles.
- **No tram vehicles in stage 1** (coordinator's call). The first tram appears in stage 2, with its timetable.
- **Map and directory:**
  - The big map and the minimap draw the tram tracks as thin lines in a neutral dark grey (coordinator's call: line
    colours only in stage 2's line display).
  - The **J directory** gets a group **Tramhaltestellen**, one row per stop name (39 in the slice). The second line lists
    its lines, e.g. `Tram 4 · 11 · 15`. The jump goes to the nearest drivable road point, facing the island, as for the
    Bahnhöfe (#1568).

### Seat: the height of the rails

The rails follow the road as drawn, not the smoothed terrain envelope the SBB tracks use:

- On the ground, the rail top is `heightAt + ROAD_LIFT + ~5 mm`, sampled every 2 m (`TRACK.step`) as the road ribbons
  are, so rail and road follow the same 4 m terrain triangles.
- On a bridge, the rail top is the road deck (`bridges.surfaceAt(x, z)`) + the same lift. If a tram bridge way finds no
  road deck under it, it is counted in the stats (0 expected in the slice) and drawn on its ground seat.
- The SBB seat (envelope, spans over water, pins at rail bridges) is **not** used for trams.

### Modules

- `js/zuerich-rail.js`: parameterised, with no behaviour change for SBB. `TRACK` becomes the SBB profile. A `TRAM`
  profile adds gauge 1.0, groove and joint widths, no bed and no sleepers. `railStrips`/`railHeads`, `chunkSpots` and
  `chunkInReach` take the profile. `prepareRail` stays SBB-only.
- **New `js/zuerich-tram.js`** (pure): `prepareTram(tram, view)` drops repeats and duplicates, resamples to 2 m, seats
  on the road, marks off-road stretches and lists the switch plates. Also `catenaryPlan(tracks, buildings)`: the track
  pairs (parallel within 5 m), span positions every ~30 m, mast or wall anchor per end, and wire spans. Also
  `islandSlabs(platforms)`.
- **New `js/zuerich-tram-mesh.js`** (three): the meshes per tile, chunked with the near/far versions of #1560. Rails,
  grooves and joints merged into one mesh per chunk. Islands, masts, anchors and wires are instances.
- `js/zuerich-tile-mesh.js` (#1551) calls the tram builder in stage 2 of `buildTile` ("roads, lamp posts and rail").
- `js/zuerich-jump.js`: the Tramhaltestellen group from `global.tramStops`. `js/zuerich-map.js`: the tracks layer.
- Patrol (`js/zuerich-patrol-checks.js`): two new kinds, measured on what is drawn:
  - **Gleis schwebt:** the rail top is more than 5 cm over the road surface under it.
  - **Gleis versinkt:** the road surface is more than 2 cm over the rail top.

  Thresholds are coordinator's calls, tuned once on the first build.

### Tests

- `pipeline/tests/test_world_tram.py`:
  - only `railway=tram` is taken, tunnels are dropped and bridge ways keep their flag;
  - without `--tram` the world has none of the keys (game worlds unchanged);
  - lines are chained in member order with the direction;
  - stops carry `uic_ref`;
  - platforms become rings or lines with a width.
- `tests/poc-zuerich-tram.test.mjs` (node, on the `tram.json` fixture):
  - the seat equals road height + lift on the ground and on the Bahnhofbrücke deck;
  - the gauge is 1.0 m between the rail centres;
  - there is a switch plate at a known switch node;
  - catenary: a wall anchor on the Limmatquai, a mast at a known open street, and no span longer than 30 m + tolerance;
  - island slabs are 0.22 m over the road.
- `tests/poc-zuerich-rail.test.mjs` stays green unchanged, as proof that the SBB look did not move.
- A vertex buffer test: every tram mesh is at most 8 buffers.
- Playwright on the GPU browser (`tests/test_poc_webgpu_zuerich.py`, foreground, targeted with `-k tram`):
  - the page builds tram meshes at the Bahnhofstrasse spot (`__poc.tram.stats()` with tracks, metres, switches, masts,
    anchors and islands all > 0);
  - five sampled rail points are within 2 cm of the drawn road;
  - a look shot at spot 3 (Bahnhofstrasse) and at Central is captured for review;
  - the same on `?webgl=1`.

### Done when

- All surface tram track of the slice (and later the frame) is drawn: about 40 km in the slice. The stats are on
  `__poc.tram.stats()` and in the debug window.
- A patrol at r 400 from Limmatquai shows **no** *Gleis schwebt* / *Gleis versinkt* findings, or only ones explained in
  the PR.
- The fps at the comparison spots is within 5 % of the page without trams (the `?tram=0` switch, coordinator's call: a
  measuring hook).
- The README has a *Trams* section and the licence lines, and *Not in the PoC* is updated.

## Stage 2: dodging

Stage 2 is split in two, so the timetable part does not wait for #1578 (coordinator's call):

- **2a:** trams on the timetable, stops, braking, bell, collisions.
- **2b:** tram priority at signals, after #1578 stage 2 (signal clock) has landed.

### What is visible

- **Trams** drive their lines at the timetable's positions.
  - One generic articulated low-floor tram: about 43 m long and 2.4 m wide, in 7 modules, white with a blue band.
  - The front display shows the line number in its OSM colour and the destination (`ledText`).
  - Bogies follow the track: each module is placed at its own arc length on the line, so the tram bends through curves
    and switches.
  - The model is procedural from a pure dimensions module (`js/zuerich-tram-body.js`, like `bus.js`). Designing it is a
    graphics task, so it goes to the Fable model.
  - It is drawn as instanced parts: one draw call per part type for all trams.
- **At stops** a tram stops at the `tramStops` node its line lists for that direction, opens its doors (a visual hint is enough) and
  departs at the timetable's `dep`.
- **Car on the track:** a tram that sees the car within 40 m ahead and within 1.6 m of its track centre brakes (at most
  2.7 m/s², a tram's emergency brake) and **rings its bell**. The bell is Web Audio, two strikes, synthesised as
  `BUS_HORN` is (coordinator's call). Once the car is clear it departs again.
- **Collision:** the car's capsule against each module's box. The tram is never moved. The car gets the game's wall
  response with an immovable partner (`collide()` port in `js/zuerich-drive.js`), and the HUD shows *Kollision mit Tram*
  for two seconds. A counter is kept on `__poc.tram.collisions`. There is no damage, because the PoC has none.
- **Delays:** a held tram runs behind its timetable. It runs at up to its line's top speed (maxspeed, else 50 km/h) to
  catch up, and stops waiting at stops it reaches early. A tram more than 120 s late and out of view is re-placed at its
  timetable position (the Postauto's resync idea).
- **Tram after tram:** a tram keeps at least 10 m to the tram ahead on the same track (the lines' `ways` chains share way
  ids, so "same track" is the same `wayId`).
- **Only near the focus:** trams within the tile view distance are simulated and drawn, and the rest are placed
  analytically from the timetable when they come into range (`placeTrip`).
- **Map:** trams as small dots in their line colour on the minimap and the big map.
- **2b, tram priority:** a signalled junction (from #1578) that a tram will cross within about 15 s switches to, or holds,
  the phase that gives the tram's approach green. The car's crossing approaches get red. Trams never stop at a red light.
  The link from track to junction is by distance: a `tram_level_crossing` node (183 in the slice) within the junction's
  area. The tram ways and the signal nodes share no node, as measured above.

### Clock

The trams run on `simclock.js` (stepped in tests) over Europe/Zurich wall time, as `postauto.js` does (`zurichSeconds`),
with the weekday timetable every day. `?t=HH:MM` sets the clock for tests and demos. The clock default is maintainer
question 1.

### Modules

- `pipeline/timetable.py`: the tram options above, plus a test in `pipeline/tests/test_timetable.py` with a tiny
  synthetic GTFS.
- **New `js/zuerich-tram-run.js`** (pure, node-tested):
  - the line's polyline from its `pts`, with the `ways` map for track occupancy;
  - stop positions as arc lengths;
  - trip placement and stepping with dwell, catch-up and resync;
  - the gap to the car and to the tram ahead;
  - the bell trigger.

  It reuses `postauto.js`'s pure helpers where they fit (`zurichSeconds`, `tripCalls`, `tripWindow`, `placeTrip`,
  `ledText`) by importing them, not by copying.
- **New `js/zuerich-trams.js`** (three): instanced tram bodies, the LED display texture and the map dots.
- `js/zuerich-carsim.js` / `-driveworld.js`: the tram modules as moving obstacles, queried by position.
- 2b: a priority hook in #1578's signal module (its name comes from #1578's design).

### Tests

- Node, on the fixtures:
  - line 4's chain covers the Limmatquai in the right direction;
  - at 08:00:00 on the fixture day a known trip is at the stop the timetable names;
  - a car posed 25 m ahead on the track makes the tram brake and ring, and it departs once the car is gone;
  - the collision pushes the car and never the tram;
  - two trams on the same way keep 10 m;
  - a tram 130 s late out of view is re-placed;
  - 2b: a junction with a tram 10 s out gives the tram's approach green.
- Playwright on the GPU browser, with `?t=08:00` and a stepped clock:
  - trams are present at Bahnhofstrasse (`__poc.tram.visible > 0`);
  - a car posed on the track stops the approaching tram and logs the bell;
  - driving into a standing tram raises `collisions`;
  - the fps is within budget with trams running.

### Done when

- At 08:00 on a weekday the lines that run through the slice show up at their stops within ±10 s of the timetable, while
  undisturbed.
- Every collision and braking case above passes on the GPU browser.
- The fps is within the 5 % budget at the comparison spots with trams running.
- 2b: with #1578's lights on, a tram never waits at a red light, and the car's approach shows red while a tram crosses.

## Stage 3: driving a tram

### What is visible

- **Getting in:**
  - In the J directory, a **Tram fahren** group with one row per line and direction (e.g. *Tram 4 → Tiefenbrunnen*).
    Enter picks the next departure from the stop nearest to the car and puts you in that trip's tram at that stop.
  - Or `E` near a stop island (coordinator's call: `E` is free in the PoC today; the builder greps every `js/*.js` key
    handler before taking it).
  - The timetabled tram of that trip is replaced by yours.
- **Controls:**
  - `W`/`↑` traction and `S`/`↓` brake, in notches. `Space` is the emergency brake.
  - The tram has no steering: the switches follow the line (`train.js`'s track graph with the route's choice at every
    switch).
  - `G` rings the bell and `O` opens or closes the doors when stopped (coordinator's call, same grep rule).
  - `E` gets out at a stop.
  - Speed comes from `train.js` `speedStep` with a tram config: about 1.2 m/s² up, 1.5 service brake, 2.7 emergency, top
    speed = the way's `maxspeed` or 50 km/h.
- **Stops:** stop within ±3 m of the stop point at 0 km/h, open the doors, wait at least 15 s and until `dep`, then close
  and depart. The HUD shows:
  - the next stop with its distance;
  - the speed and its limit;
  - the delay (`+0:42`, `−0:10`);
  - 2b on: the state of the next signal.
- **Cameras:** `V` cycles cab view, chase view and bird's eye.
- **The end of a run:** at the last stop of the trip inside the frame, or at the frame edge, the run ends with a short
  summary (stops served, total delay, emergency brakes, collisions), and you are back at the car. There is no score in v1
  (coordinator's call; maintainer question 2).
- Other trams and the dodging logic from stage 2 stay on: there can be a tram ahead of you. The car stays parked where it
  was, as in flight (`F`).

### Modules

- **New `js/zuerich-tram-drive.js`** (pure, node-tested): the run state (line, trip, arc length, speed, doors, the next
  stop), the stop and door rules, delay, end of run. It imports `train.js` (`buildTrackGraph`, `speedStep`, `stepTrain`,
  `poseAt`) with a tram config. A tram has no `turnMax`, turntable or chuff.
- **New `js/zuerich-tram-ride.js`** (controller, like `zuerich-flight.js`): keys, cameras, HUD, and switching between
  car, flight and tram.
- `js/zuerich-jump.js`: the Tram fahren group.

### Tests

- Node:
  - a run on line 4 from a fixture stop reaches the next stop and stops within ±3 m;
  - the doors only open at 0 km/h at a stop;
  - the delay is computed against `dep`;
  - the route's switch choices take the line's branch at a known switch (e.g. Central);
  - the run ends at the frame edge with a summary.
- Playwright on the GPU browser:
  - enter line 4 via J, hold `W` until the next stop, brake, `O`, wait, depart;
  - the HUD delay changes;
  - `E` returns to the car.

### Done when

- One full run through the slice (frame) is possible on every line that crosses it, end to end, without a reset.
- The ride keeps the fps budget.
- The README documents the keys.

## Dependencies

- **#1551 tiles first.** Stage 1's runtime builds per tile (`buildTile`, WorldView `heightAt`, bridges `surfaceAt`).
  - The pipeline part (`world_tram.py`, `--tram`) can land earlier. If it lands before the tiles plan's build run (task
    6), the frame build carries `tram`; otherwise task 6 is re-run.
  - The tiler gains `tram` in its tile keys and `tramStops`/`tramPlatforms`/`tramLines`/`switches` in `global.json`.
- **#1553 / PR#1560** (SBB rail meshes) are merged. The tram profile refactor must keep `poc-zuerich-rail.test.mjs` green.
- **#1578 junctions and traffic lights before 2b.** Priority needs its signal clock and its junction model (#1578
  stage 2). Stage 2a does not need #1578.
- **The fp2027 GTFS feed** (from 2026-12-13), downloaded by hand into `pipeline/cache/gtfs/` as for the Postauto.
- **The generic tram model** (Fable) before 2a ends.

## Risks

- **Track pairing for the catenary.** OSM has two separate one-way ways per double-track street, which split and rejoin
  at stops and junctions. If pairing within 5 m is not robust, single-track spans are the fallback (one span per track).
  That looks busier but is not wrong.
- **Rails on 4 m terrain triangles.** Rail strips with samples every 2 m can cut a triangle edge between samples. The 5 mm
  lift may not hide that on a cambered street, so the patrol checks measure it. If needed, the strips get samples on the
  terrain grid's edge crossings, as the road ribbon does.
- **Line relations that leave and re-enter the frame** split into pieces. Only the longest piece is kept, and the stats
  say how much was dropped.
- **Draw calls.** Stage 1 adds up to 4 per tile, about 170 at the 1.5 km ring, about half culled. If that busts the 5 %,
  masts and anchors merge into one instanced mesh per tile, and wires fall back to far-only at more than 300 m.
- **Clause 5.2 (update duty).** A committed timetable cut goes stale. The page shows the feed version (`feed` in `MMT1`),
  and the refresh cadence is maintainer question 5.

## Left to the builder

- The exact rail, groove and joint profile and its colours (by eye against the street photos), and the far version's
  threshold. #1560's 120 m is the starting point.
- The catenary pairing algorithm, span spacing within 25–35 m, mast and anchor look, and wire sag.
- How the line chains are stitched when a relation's member order is broken (log and keep the longest piece).
- Which `postauto.js` helpers fit as they are and which need a tram twin.
- The tram body's detail, built by the Fable model within the dimensions above.
- Instancing layout (which parts share an instanced mesh), within the 8 vertex buffer limit.
- Names of the `__poc.tram` hooks beyond `stats()`, `visible`, `collisions` and `run`.

## Coordinator's calls (summary)

1. Tram data enters `world.json` via a new `world_tram.py` behind `osm.py world --tram`. The keys are absent without the
   flag.
2. Tram lines carry their own simplified `pts` over the whole frame plus a `ways` map. Stops (by node), platforms,
   lines, level crossings and switches are global in the tiler.
3. A `tram.json` node fixture is cut from the first build.
4. Rails sit on the drawn road (+ lift), on bridges on the road deck. There is no SBB envelope seat.
5. Switches are overlapping rails plus a point-machine plate at OSM switch nodes, with no moving blades. The groove is a
   dark strip without depth, and the rails are not metallic.
6. A concrete track slab is drawn where a track leaves the road.
7. Catenary: spans every ~30 m; wall anchors where a wall is within 12 m, else masts; contact wire 6.0 m. Wall anchors
   live in the buildings layer.
8. Islands are 0.22 m slabs with a name sign, no shelter, and are not obstacles in stage 1.
9. There are no tram vehicles in stage 1.
10. Tracks on the maps are neutral grey in stage 1; the J directory gets a Tramhaltestellen group.
11. Patrol kinds *Gleis schwebt* (> 5 cm) and *Gleis versinkt* (> 2 cm).
12. Each stage's fps budget is ≤ 5 % at the comparison spots; `?tram=0` is a measuring hook.
13. Stage 2 is split into 2a (timetable, collisions) and 2b (signal priority after #1578).
14. There is one generic tram, about 43 m and 7 modules, white and blue with no logos, built by the Fable model.
15. Braking 40 m ahead / 1.6 m off the track, a synthesised bell, 10 m between trams, re-place when > 120 s late and out of
    view.
16. Stage 3 keys: `E` in/out, `G` bell, `O` doors, `Space` emergency brake, `V` cameras, after a key grep. The run ends at
    the frame edge or the last stop with a summary and no score.
17. `?t=HH:MM` sets the tram clock; the timetable day is a fp2027 Tuesday outside school holidays.

## Open for the maintainer

1. **What time is it for the trams?**
   - (a) Zürich wall time, weekday timetable every day, as the Postauto (empty streets after about 00:30).
   - (b) Always a busy daytime (e.g. 17:30) on its own clock.
   - (c) Tied to `T`: Golden Hour, Mittag, Blaue Stunde and Nacht each map to a clock time.

   *Pick: (a)* with `?t=` for demos, the same as the game.
2. **What is a tram run for?**
   - (a) A free ride with the delay shown and a summary at the end.
   - (b) Scored punctuality (points per stop on time, penalties).
   - (c) Missions (e.g. "Bellevue in 4 minutes").

   *Pick: (a)* for the PoC. (b) can come later on the same data.
3. **What happens when the car hits a tram?**
   - (a) The car bounces off, a HUD toast, a counter.
   - (b) Also a crash sound and a short stop (the game's wreck feel).
   - (c) The run or drive ends.

   *Pick: (a)*. The PoC has no damage model.
4. **One generic tram or the real fleet?**
   - (a) One generic articulated tram for all lines.
   - (b) The VBZ types per line (Tram 2000, Cobra, Flexity), unbranded.

   *Pick: (a)* in stage 2, and (b) only if the scenery asks for it.
5. **How often is the timetable cut refreshed?** (terms clause 5.2)
   - (a) Once per timetable year (December), the feed version on the page.
   - (b) Each time the world is rebuilt.
   - (c) On a schedule (monthly).

   *Pick: (a) plus (b)*, the same as the Postauto cut today.
