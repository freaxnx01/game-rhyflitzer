# Stations in generated worlds - Implementation Plan (#1619)

**Goal:** A generated world shows its railway stations (platforms, canopies on posts, blue name board) from a new optional `stations` key in `world.json`.

**Spec:** `docs/superpowers/specs/2026-12-09-generated-world-stations-design.md`

## Global Constraints

- TDD per task: failing test first (run it red), implement, green, commit.
- Do not change `PIPELINE_VERSION`, `osm.py`, `world_buildings.SKIP`, `stationAt`, `stationSign`, `data/world_hochrhein.json`.
- No new dependency; pipeline deps in a scratch venv; pytest under `systemd-run --user --scope -q -p MemoryMax=2G`. Playwright: foreground, only the Task 4 test.
- Nothing drawn here is solid (no `addOBB` / `pushOBB` / `addSolid`) or calls `rr()` / `rnd()`.
- Entry: `{n, x, z, platforms: [ring], roofs: [{ring, rect}], board?: {x, z, rot, w, off}, b?}`; ring = `[[x, z], ...]`, 0.1 m, not closed.
- #1620 also edits `pipeline/region.py` (version bump): land before it or rebase. #1624 shares `stations_osm.classify`: import it, do not copy it.

### Task 1: `pipeline/world_stations.py`

**Files:** create `pipeline/world_stations.py`, `pipeline/tests/test_stations.py`; modify `region.py`, `tests/test_region.py`, `docs/11-pipeline-osm.md` (module list, world keys, a Stations paragraph).

**Interfaces:** `build(named_nodes, ways, areas, buildings, clip) -> (stations, stats: dict)`. Constants `NEAR_STATION = 300.0`, `NEAR_PLATFORM = 2.0`, `NEAR_BUILDING = 150.0`, `STRIP = 1.5`, `MIN_AREA = 20.0`, `WALL = "#e0d8c8"`, `ROOF = "#5a4a48"`.
- Stations: nodes in `clip` with `stations_osm.classify(n.tags) in {"Bahnhof", "Haltestelle"}`; one per name (lowest id).
- Platforms: ways with `railway=platform`; skip `tunnel=yes`, `location=underground`, negative `layer` / `level`. `line.is_ring` -> `world_buildings._clean(Polygon(line))`, else `line.buffer(STRIP, cap_style="flat")`. Keep from `MIN_AREA`, centroid in clip. Owner: station named like the way's `name`, else nearest node within `NEAR_STATION`, else count `platform_no_station`. Ring: `simplify(0.3)`.
- Roofs: areas with `building=roof` whose `_clean(geom)` is within `NEAR_PLATFORM` of a kept platform -> its station; `rect = world_buildings.roof(poly)[1]`.
- Building: records in `buildings` whose id is a `building=train_station` area; nearest (`rect[0:2]`) within `NEAR_BUILDING`, used once; `rec.setdefault("fc", WALL)`, `rec.setdefault("rc", ROOF)`, entry `b = id`.
- Board: building -> `{x: rect[0], z: rect[1], rot: rect[4], w: max(3, min(9, rect[2] - 1)), off: rect[3] / 2}`; else largest platform: `r = roof(poly)[1]`, `r[0:2]` if inside the polygon else `representative_point()`, `rot = r[4]`, `w = 9.0`, `off = 0.0`.
- Neither platform nor building: no entry, count `bare`. Sorted by name; largest platform first.
- `region._world`, after `osm.build_world(...)`: `world["stations"], st = world_stations.build(data.named_nodes, data.ways, data.areas, world["buildings"], shapely.box(*box))`.

**Failing tests** (`pipeline/tests/test_stations.py`):

```python
import shapely
import world_stations as WS
from osm_read import Area, NamedNode, Way

CLIP = shapely.box(-1000, -1000, 1000, 1000)
def halt(i, x, z, name="Adorf", **t): return NamedNode(i, {"railway": "halt", "name": name, **t}, float(x), float(z))
def ring(x0, z0, x1, z1): return [(x0, z0), (x1, z0), (x1, z1), (x0, z1), (x0, z0)]
def plat(i, *box, **t): return Way(i, {"railway": "platform", **t}, shapely.LineString(ring(*box)))
def area(i, kind, *box): return Area(i, True, {"building": kind}, shapely.Polygon(ring(*box)))

def test_platform_canopy_and_free_board():
    out, _ = WS.build([halt(1, 0, 0)], [plat(10, -60, 5, 60, 9)], [area(20, "roof", -20, 4, 20, 10), area(21, "roof", 0, 200, 10, 210)], [], CLIP)
    s, b = out[0], out[0]["board"]
    assert s["n"] == "Adorf" and len(s["platforms"][0]) == 4 and len(s["roofs"]) == 1
    assert (b["x"], b["z"], b["w"], b["off"]) == (0.0, 7.0, 9.0, 0.0) and "b" not in s

def test_station_building_gets_board_and_colours():
    recs = [{"id": 30, "rect": [0, -20, 14.0, 8.0, 0.0]}, {"id": 31, "rect": [9, 0, 14.0, 8.0, 0.0]}]
    out, _ = WS.build([halt(1, 0, 0)], [], [area(30, "train_station", -7, -24, 7, -16), area(31, "house", 2, -4, 16, 4)], recs, CLIP)
    assert out[0]["b"] == 30 and out[0]["board"] == {"x": 0, "z": -20, "rot": 0.0, "w": 9, "off": 4.0}
    assert recs[0]["fc"] == WS.WALL and recs[0]["rc"] == WS.ROOF and "fc" not in recs[1]
```

`test_owner_and_drops`: halts Adorf (0, 0), Bdorf (900, 900), Leer (-900, 0), a `station=tram` halt; platforms `name="Bdorf"` at x 100 (to Bdorf), unnamed at x 600 (`platform_no_station == 1`), `tunnel="yes"` (skipped), an open 50 m way at z 30 (strip, to Adorf). Names are exactly Adorf and Bdorf, one platform each, `stats["bare"] == 1`.

`test_region.py`: `built[1]["stations"] == []`.

**Verify:** `cd pipeline && pytest tests/test_stations.py tests/test_region.py tests/test_golden.py -q`. **Commit:** `feat(region): stations with platforms and canopies in the world file (#1619)`.

### Task 2: file check and pass-through

**Files:** `worlds.js` (by `placeOk`), `world.js:148`, `tests/worlds.test.mjs`, `tests/world.test.mjs`.

**Interfaces:** `stationsOk(list)`: `undefined` ok; else array `<= 100`; entry: `str(n, 120)`, finite `x`, `z`, `platforms` `<= 12` rings, `roofs` `<= 12` of `{ring, rect: nums(rect, 5)}`, `board` undefined or `x, z, rot, w, off` finite, `b` undefined or finite. Ring: 3 to 400 `nums(p, 2)`. `checkWorld` adds `&& stationsOk(w.stations)`; `layoutFromWorld` adds `stations: w.stations || []`.

**Failing tests** (the file's `world()`, `ID`, `code` helpers): with `r = [[0, 0], [9, 0], [9, 3]]` and `st = { n: 'Adorf', x: 0, z: 0, platforms: [r], roofs: [{ ring: r, rect: [4, 1, 9, 3, 0] }], board: { x: 0, z: 0, rot: 0, w: 9, off: 0 }, b: 7 }`, `stations: [st, { n: 'A', x: 0, z: 0, platforms: [], roofs: [] }]` passes; each of `{}`, `[{ ...st, n: 5 }]`, `[{ ...st, platforms: [[[0, 0]]] }]`, `[{ ...st, roofs: [{ ring: r }] }]`, `[{ ...st, board: { x: 0 } }]`, `Array(101).fill(st)` throws `bad-world`.

`world.test.mjs`: `layoutFromWorld` gives `stations: []` without the key, the same array with it.

**Verify:** `node --test tests/worlds.test.mjs tests/world.test.mjs`. **Commit:** `feat(region): world file check accepts stations (#1619)`.

### Task 3: pure `stations.js`

**Files:** create `stations.js`, `tests/stations.test.mjs` (no THREE, no DOM).

**Interfaces:**
- `STATION = { top: 0.55, foot: 0.3, roofH: 4.2, roofT: 0.25, post: 0.24, postGap: 12, postInset: 1, boardY: 2.9, slab: '#c8c2b6', canopy: '#8a8f96', pole: '#9aa0a8' }`
- `wallQuads(ring, topAt, bottomAt) -> number[]`: two triangles per edge (18 numbers), facing outwards for either winding; `topAt(x, z)`, `bottomAt(x, z)` give y.
- `canopyPosts(rect) -> [[x, z]]`: on the long centre line, `t` from `-w/2 + postInset` to `w/2 - postInset`, even gaps `<= postGap`, at least 2; `x = cx + t cos(a)`, `z = cz + t sin(a)`.
- `boardSize(board) -> { w, h }`: `w` clamped to 3..9, `h = w / 6`.
- `boardFaces(board)`: for `s` of `[1, -1]`, `o = (board.off || 0) + 0.06`: `{ x: board.x - s o sin(rot), z: board.z + s o cos(rot), rotY: -rot + (s < 0 ? PI : 0) }`.
- `boardFontPx(name)`: `min(110, floor(1900 / max(1, [...name].length)))`.

**Failing tests:** unit square, both windings: `wallQuads` has 72 numbers, every triangle normal points away from the centre; `canopyPosts([0, 0, 30, 4, 0])`: 4 posts, x -14 to 14; `[0, 0, 5, 4, Math.PI / 2]`: 2 posts on the z axis; `boardSize({ w: 20 })`: `{ w: 9, h: 1.5 }`; `boardFaces({ x: 0, z: 0, rot: 0, off: 4 })`: z 4.06 and -4.06, rotY 0 and PI; `boardFontPx('Kehrsatz')` 110, 30 letters 63.

**Verify:** `node --test tests/stations.test.mjs`. **Commit:** `feat(region): station geometry helpers (#1619)`.

### Task 4: draw in `game.js`

**Files:** `game.js` (import `./stations.js`; `stationMeshes` beside `parkingMeshes`, line 2200; after `parkingMeshes(L.parking)`, line 2834: `if (L && L.stations.length) stationMeshes(L.stations);`), `CHANGELOG.md`; create `tests/test_world_stations.py`.

**Behaviour:**
- Platform: triangulated like `parkingMeshes` (`subdivideTris(..., 5)`) at `terrainH + STATION.top`, plus `wallQuads` down to `terrainH - STATION.foot`; `colorize` with `STATION.slab`, `push('stone', g)`.
- Canopy: `Y` = highest `terrainH` on the ring `+ top + roofH`; top face at `Y + roofT`, the same reversed at `Y`, `wallQuads` between; `STATION.canopy`, `push('roofFlat', g)`. Posts: a `box` (`post` wide, ground to `Y`, `STATION.pole`, role `stone`, `dark` 0) per `canopyPosts(rect)`.
- Board: the `textTex` material of `stationSign` (`game.js:2299`) with `boardFontPx(name)` as font size; per `boardFaces` a `PlaneGeometry(w, h)` mesh at `terrainH(board.x, board.z) + (board.off ? 0 : STATION.top) + STATION.boardY`, added to `signs`. `off === 0`: plus two `box` posts at its ends. `STATION_SIGNS.push({ t: name, x: board.x, z: board.z })`.
- `window.__mm.counts.stations = { platforms, roofs, boards }`.

**Failing browser test** `tests/test_world_stations.py`, pattern of `tests/test_jump_targets.py`: after `make_world(root, WID)` add to `world.json` a station `Testhalt` at `roads[0]["pts"][0]`: a 60 x 4 m platform, a 20 x 6 m roof with `rect`, `board` with `off: 0`. Boot `?worldhost=...&world=WID`, wait for `window.__mm.sim`; assert no errors, `__mm.counts.stations == {"platforms": 1, "roofs": 1, "boards": 1}`, `Testhalt` in `__mm.stationSigns()`. Commit and push before running it (foreground).

**Verify:** that test, the node tests, `pytest tests/test_street_labels.py -q -k station` (Hochrhein).

**Changelog** (`[Unreleased]` / `Added`, with `TZ=Europe/Zurich date '+%F %H:%M'`): "In **generated worlds** a railway station is now recognisable: **platforms**, platform roofs and a blue **station board** with its name. Existing worlds: after a rebuild."

**Commit:** `feat(region): draw stations in generated worlds (#1619)`.
