# Recognisable railway stations in generated worlds (#1619)

## Problem

In a generated world (`?world=<id>`) a railway station cannot be told from the road. Tester 2026-12-09: "Bei Welt Kehrsatz fehlt der Bahnhof" (world `fe94e085be67`). The station building of Kehrsatz is drawn as a village house, the two canopies of Kehrsatz Nord are dropped (`building=roof` is in `SKIP`, `pipeline/world_buildings.py:13`), no platform and no name board exist. Hochrhein has hand-built stations (`stationAt` / `stationSign`, `game.js:2297-2299`).

## Finding (OSM probe, Swiss extract, 2026-12-09)

Cut around Kehrsatz (`osmium extract -s simple -b 7.455,46.900,7.490,46.925`):

| Halt | Node | `railway=platform` | `building=roof` at a platform | `building=train_station` |
|---|---|---|---|---|
| Kehrsatz | n3081154387 | 2 closed ways (`area=yes`, `name=Kehrsatz`), 21 and 22 m from the node | 3 (10 to 13 m from the node) | way 149923693, 30 m |
| Kehrsatz Nord | n158849968 | 2 closed ways (`name=Kehrsatz Nord`), 78 and 103 m | 2 (the 304 and 352 m² roofs) | none |

- All four platforms are closed ways that carry the halt's name. No platform relation in the cut.
- Every `public_transport=platform` without `railway=platform` in the cut is a bus platform (`highway=platform` or `highway=bus_stop`).
- Four more `building=roof` lie 118 to 196 m from a halt node and touch no platform (carports, a fuel station): they must stay skipped.
- `osm_read.read` already delivers what is needed: ways with a `railway` key as `Way` (`pipeline/osm_read.py:119`), `building=*` areas as `Area` (`AREA_KEYS`, line 16), station and halt nodes as `NamedNode` (line 23).

## Design

### World file: new optional top-level key `stations`

Not `buildings` (solid houses with a roof kind) and not `props` (points pushed to a road edge, `pipeline/world_props.py:83-117`). One entry per station that has at least a platform or a station building:

```json
{"n": "Kehrsatz Nord", "x": -1389.0, "z": 713.0,
 "platforms": [[[x, z], ...]],
 "roofs": [{"ring": [[x, z], ...], "rect": [cx, cz, w, d, angle]}],
 "board": {"x": 0.0, "z": 0.0, "rot": 0.0, "w": 9.0, "off": 0.0},
 "b": 149923693}
```

- `platforms`: outer rings (game x/z, 1 decimal), `roofs`: canopy ring plus its minimum rotated rectangle (same `rect` layout as a building's).
- `board`: where the name board goes. `off > 0`: on both long faces of the station building (`off` = half its depth, `rot` = its long axis). `off == 0`: free-standing on two posts on the platform.
- `b`: id of the station building in `buildings` (absent without one).

### Pipeline: `pipeline/world_stations.py`, generated worlds only

Called from `region._world` after `osm.build_world`; Hochrhein (`osm.py build`) is untouched and keeps `stationAt`.

1. **Stations**: `NamedNode`s inside the clip with `stations_osm.classify(tags)` in `Bahnhof` / `Haltestelle` (no subway, tram, bus, funicular). One per name (lowest node id).
2. **Platforms**: ways with `railway=platform`, not `tunnel=yes`, not `location=underground`, `layer` and `level` not negative. A closed way is the polygon; an open way becomes a 3 m wide strip (`buffer(1.5)`, flat caps). Kept from 20 m², centroid inside the clip. It belongs to the station whose name equals its `name` tag, else to the nearest station node within 300 m; without one it is dropped.
3. **Canopies**: `building=roof` areas within 2 m of a kept platform; they go to that platform's station.
4. **Station building**: the nearest kept building with `building=train_station` within 150 m of the node; one building serves one station. It gets the Hochrhein station colours (`fc` `#e0d8c8`, `rc` `#5a4a48`, `game.js:2297`) unless OSM colour tags already set them. Shape, height and roof stay.
5. **Board**: on the building if there is one (`w = min(9, long side - 1)`, at least 3); else at the centre of the station's largest platform, along its long axis (`w = 9`, `off = 0`).

`PIPELINE_VERSION` stays `"1"` (#1620 bumps it).

### Client

- `worlds.js` `checkWorld`: `stations` may be missing; when present it must be an array (at most 100) of well-formed entries, else `bad-world`.
- `world.js` `layoutFromWorld`: `stations: w.stations || []`.
- New pure module `stations.js`: constants (platform 0.55 m high, canopy 4.2 m above the platform, 0.25 m thick, posts every 12 m), wall quads for a ring, canopy post positions, board faces and size, font size for long names.
- `game.js` `stationMeshes(L.stations)`, after the car parks: platform top following the terrain (+0.55 m, role `stone`, colour `#c8c2b6` as Hochrhein's slab) with a skirt to the ground; canopy as a flat roof slab (role `roofFlat`) on posts (role `stone`); the blue board with the look of `stationSign` (`#1c5fb0`, white, Barlow Condensed). Each board is pushed to `STATION_SIGNS`, so `__mm.stationSigns()` lists it; `__mm.counts.stations = { platforms, roofs, boards }`.
- Nothing here is solid: Hochrhein's platform slab is not solid either (`game.js:2297` registers only the building).

## Acceptance criteria

- A world built by `region.build_world` has `stations`; for a station with platform ways each platform is a ring, each canopy touching a platform is in `roofs`, and `board` is set.
- `building=roof` away from a platform is still skipped; bus platforms never become station platforms.
- A `building=train_station` near its node carries `fc` / `rc` of the Hochrhein station unless OSM tags gave colours, and the board sits on it.
- A station with neither platform nor station building produces no entry.
- `checkWorld` accepts a world without `stations` and one with valid `stations`, and refuses malformed ones.
- In the game a generated world with `stations` shows platform slab, canopy on posts and blue board; `__mm.stationSigns()` lists the name; no console error.
- Hochrhein is unchanged (`data/world_hochrhein.json` not rebuilt, its two station signs still there).
- `PIPELINE_VERSION` is unchanged.

## Assumptions

- **A1** [confirmed] The feature is wanted as the issue describes it. Maintainer 2026-12-09 chose "Issue anlegen" for: "platforms from OSM railway=platform, canopies (building=roof at a platform kept as roof on posts), a blue station board with the name, as described in the issue body".
- **A2** [high] New top-level key `stations`. Rejected: extending `buildings` or `props`. `world.js:148` maps optional keys with `|| []` and `worlds.js:56-57` requires only five arrays, so older clients ignore the key.
- **A3** [high] Generated worlds only. Rejected: all worlds through `osm.build_world`. Hochrhein has hand-built stations (`game.js:2845`) and a golden world file.
- **A4** [high] `PIPELINE_VERSION` is not bumped here; #1620 bumps it (`pipeline/region.py:27`).
- **A5** [med] Only `railway=platform` ways count. Rejected: platform relations (multipolygons) and `public_transport=platform` alone. `osm_read.py:16` builds areas only for `AREA_KEYS` (no `railway`), ways with a `railway` key arrive as lines (`osm_read.py:119`); in the probe all four platforms are closed ways and every `public_transport`-only platform is a bus platform. Big stations mapped as relations get no platform from this issue.
- **A6** [med] A platform belongs to the station named in its `name` tag, else to the nearest station node within 300 m. Rejected: OSM `stop_area` relations (not read by `osm_read`). Probe: 21 to 103 m.
- **A7** [med] A canopy is a `building=roof` within 2 m of a kept platform. Rejected: any roof within a radius of the node (would catch the carports at 118 to 196 m).
- **A8** [confirmed] Platform, canopy and posts are not solid and the platform is not a driving surface. Rejected: colliders. Hochrhein's slab has none (`game.js:2297`). User answer 2026-12-09: "Nicht fest, wie Hochrhein".
- **A9** [med] The station building keeps its OSM shape and gets the Hochrhein station colours through the existing `fc` / `rc` fields (`game.js:1554`, #1316). Rejected: a new palette or a dedicated station mesh.
- **A10** [med] Board on both long faces of the station building, else free-standing at the middle of the largest platform. Rejected: a board at the node itself (it lies on the track).
- **A11** [med] Sizes: platform 0.55 m (Swiss P55), canopy 4.2 m above it, posts every 12 m, board up to 9 x 1.5 m at 2.9 m as in `stationSign` (`game.js:2299`).
- **A12** [med] Stations come from nodes only; a station mapped only as a way or area gets nothing. `osm_read.py:23` reads `railway=station|halt` on nodes.
- **A13** [med] A station with neither platform nor station building gets no entry and no board.

## Consequences

- Existing generated worlds, `fe94e085be67` included, show stations only after a rebuild; without a version bump the same rectangle keeps its world id, so that happens with #1620's bump.
- A car can drive through platform and canopy posts.
- Station buildings in generated worlds change colour (cream walls, dark roof).
- `world.json` grows by a few kB per station.
- #1624 (stations in the J list) reads the same nodes; both use `stations_osm.classify` as the rule for "is a railway station".
