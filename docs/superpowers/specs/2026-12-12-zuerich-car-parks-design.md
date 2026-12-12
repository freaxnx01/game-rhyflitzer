# Zürich car parks you can drive into — design (#1776)

## Intent

The maintainer wants multi-storey and underground car parks in the Zürich PoC (`poc/webgpu-zuerich/`, tiles #1551) that
the player can drive into: an entrance ramp, levels joined by ramps, painted bays, and a roof deck where there is one.
Today every building is a solid collider and a solid mesh, so a car park is a box the car bounces off.

Success: from the street the player finds the Parkhaus Hauptbahnhof (Sihlquai 41) or Pfingstweid, drives in at ground
level, climbs ramp after ramp to the roof deck and back down; at a public underground garage (e.g. Hohe Promenade,
City Parking, Jelmoli where a ramp fits) the player drives down a ramp beside the building into a lit concrete level
with bays and pillars, and back up. Nothing about the surrounding street changes.

## The data (measured 2026-12-12)

**Overpass is not usable** from this environment (`overpass-api.de` answers "permanently banned", the kumi mirror
returns an HTML page), and the world pipeline that reads the Swiss OSM extract only runs on agent-jobs. The OSM tags
the issue names (`parking=multi-storey|underground`, `parking_entrance`) are therefore **not** the source of this
iteration. Two sources that need no OSM extract are:

1. **GWR building class in the committed tiles.** Every tile JSON carries `gwr: {buildingId: {year, gkat, gklas}}`.
   `gklas 1242` is "Garagengebäude". In the frame: 1,213 buildings with 1242, of which **18** have a footprint
   ≥ 600 m² and a drawn height `h` ≥ 6 m — the free-standing multi-storey car parks (largest: Bleulerstrasse 21–45
   4,151 m², Maagplatz 3,917 m² h 24.4, Pfingstweidstrasse 104 3,913 m², Hardturmstrasse 421, Sihlquai 41 1,319 m²
   h 9.6, Pfingstweidstrasse 1 1,398 m² h 18.3, …). Footprint, oriented rectangle (`rect: [cx, cz, w, d, angle]`),
   address and height come with the tile building.
2. **Stadt Zürich OGD "Öffentlich zugängliche Parkhäuser"** (`geo_oeffentlich_zugaengliche_parkhaeuser`, licence
   **CC0**), WFS:

   ```
   https://www.ogd.stadt-zuerich.ch/wfs/geoportal/Oeffentlich_zugaengliche_Parkhaeuser
     ?SERVICE=WFS&REQUEST=GetFeature&VERSION=1.1.0&TYPENAME=poi_parkhaus_view&outputFormat=GeoJSON&srsName=EPSG:2056
   ```

   136 `Point` features, **90 in the frame**, properties `name`, `adresse`, `anzahl_oeffentliche_pp` (capacity),
   `davon_behinderten_pp`, `kategorie` ("Parkhaus"), `poi_id`. No type (above/below ground), no levels, no outline.
   Matched to tile buildings: 35 by address (`st` + `addr`), 28 by point-in-footprint, 27 not in any building.
   Only 4 of the matched buildings are GWR 1242 (Hardturm, Hardturmpark, Hauptbahnhof, Pfingstweid); the rest sit in
   or under ordinary buildings — Zürich's public garages are mostly underground.

## Goals / non-goals / anti-goals

- Goals
  - The 18 GWR multi-storey buildings that fit the layout rules are drivable car parks: ground entrance, stacked
    levels, ramps, pillars, open parapet walls, painted bays, roof deck.
  - The OGD public car parks that are not in such a building become underground car parks under their footprint,
    with an outside ramp from street level, as many as the placement rules allow; the rest are skipped and counted.
  - The car's ground, walls and camera follow the car park while the car is in it; driving the street above an
    underground car park is unchanged.
  - Data step reproducible in CI and on agent-dev in seconds, no OSM extract, no agent-jobs.
- Non-goals: OSM tags as a source (follow-up once the world pipeline runs again: keep `parking=multi-storey|underground`
  and `parking_entrance` in `world_parking.py`, which today counts and skips them, `pipeline/world_parking.py:184-187`);
  interiors of private underground garages under every apartment block; barriers, ticket machines, signage, lettering;
  parked cars; real lights (emissive strips only); the minimap and big map; the Hochrhein world and the game itself;
  `CHANGELOG.md` (PoC commits leave it alone).
- Anti-goals: the car falling from the street into an underground level; the car popping up onto the slab above while
  on a ramp; the camera seeing the sky or the roof from inside a level; a hole in a road or under another building; a
  new draw call per car park, level or bay; patrol flooding with "Auto im Gelände" from cars legitimately underground.

## Approaches

1. **Committed source list + `apply` onto the committed tiles; geometry baked by the tool, read by a pure runtime index
   (chosen).** `tools/car-parks.mjs fetch` stores the OGD points in `data/car-parks-ogd.json`; `apply` reads every
   `data/tiles/*.json` + `.zth`, picks candidates, lays out levels/ramps/walls/bays and writes a `carParks` key into the
   tile that holds each car park's centre and a `carParkHoles` key into every tile its terrain holes touch. Same shape
   as the street-parking bays of #1718 (`parking` key), so the two never touch the same key. Runs anywhere in seconds;
   documented to follow every `tile-world.mjs` run.
2. Through the world pipeline with OSM tags (what the issue lists first). Needs the Swiss extract on agent-jobs for any
   data change and still has no levels for most garages. Rejected for now; it is the natural follow-up as the data
   source behind the same baked format.
3. Lay out the car parks at page time from the raw candidates. Rejected: puts the placement search (buildings, roads,
   terrain of neighbouring tiles) on the main thread and in every tile load; baking keeps the page to reading.

## Design

### Units and constants (`js/zuerich-car-parks.js`, pure, node-tested)

`LEVEL = 3.0` m floor to floor, `SLAB = 0.3` m slab thickness, `RAMP_W = 3.6` m, `RAMP_LEN = 20` m (rise 3 m, 15 %),
`PARAPET = 1.1` m, `BAY_W = 2.5` m, `BAY_D = 5.0` m, `AISLE = 6.0` m, `PILLAR = 0.5` m square every 7.5 m,
`MIN_SHORT = 16` m and `MIN_LONG = 30` m (rect sides a loop of aisle + ramp needs), `MAX_LEVELS_UP = 8`,
`MAX_LEVELS_DOWN = 4`, `SLOPE_MAX = 2.0` m (terrain range over a multi-storey footprint), `BAY_AREA = 25` m² per bay.

### Candidates (tool side)

- **Multi-storey:** tile buildings with `gwr[id].gklas === 1242`, footprint area ≥ 600 m², `h ≥ 6`, rect short side
  ≥ `MIN_SHORT`, long side ≥ `MIN_LONG`, terrain range over the rect ≤ `SLOPE_MAX`. Name: the OGD point inside or
  address-matched to it, else `"Parkhaus " + st + " " + addr`. Decks `k = 0 … n−1` with
  `n = clamp(round(h / LEVEL), 2, MAX_LEVELS_UP)`, deck `k` at `y0 + k·LEVEL`, `y0` = terrain at the entrance midpoint.
  The top deck is the open roof deck. The footprint is a terrain hole (`holes: [rect ring]`): the ground deck replaces
  the terrain there, and its edge gets a skirt from `y0` down to the terrain where the terrain is lower.
- **Underground:** every in-frame OGD point not assigned to a multi-storey car park. Footprint: the address-matched or
  containing building's rect when its area ≥ 300 m² (clamped to at most 80 × 60 m around its centre), else a 40 × 30 m
  rect centred on the point, long side parallel to the nearest drivable road. Levels
  `n = clamp(ceil(capacity · BAY_AREA / area), 1, MAX_LEVELS_DOWN)`, floor `k = 1 … n` at `g − k·LEVEL`, `g` = minimum
  terrain over the rect corners. The lid (the street over it) is the terrain.
- A candidate that fails its layout rule is dropped with a reason; `apply` prints kept / dropped by reason.

### Layout inside the rect (shared by both kinds)

In the rect's own frame (u along the long side, v across):

- **Ramp strip:** along one long side, inner edge at `v = RAMP_W` from that side, `u` from `a` to `a + RAMP_LEN`
  (`a` = 2 m from the entrance end). Every inter-level ramp is stacked in this same strip, each rising `LEVEL` from
  `u = a` to `u = a + RAMP_LEN`. Stacked ramps are `LEVEL` apart vertically, more than `bridgeAccepts`'
  1.5 m (`world.js:857`), so a car on one never snaps to the next.
- **Slabs:** each deck is the rect minus the ramp strip (an L-shaped ring); the deck a ramp arrives on also covers
  the strip beyond the ramp's top end. The car drives a loop: up the ramp, around the slab, back to the ramp start.
- **Walls:** per deck, parapet chunks (≤ 4 m, as `zuerich-area-decks.js`) along the outline, open where the ramp
  arrives and, on the entrance deck, over the entrance gap (6 m on the long side facing the nearest drivable road).
  Underground levels get full-height walls (floor to lid) instead of parapets. Each wall carries its own `y0, y1`.
- **Pillars:** a 0.5 m square every 7.5 m on the two lines between bays and aisle, skipping the strip and the entrance.
- **Bays:** rows of `BAY_W × BAY_D` along both long sides (perpendicular parking), one row along the far short side if
  it fits; skipped over the strip, the entrance and pillars. Lines only, 0.12 m wide.

### Underground entrance (outside ramp)

A `RAMP_W × RAMP_LEN` strip **outside** the footprint, parallel to the rect edge nearest a drivable road, inner side
0.5 m off that edge, descending from the lid at its top end to level −1 at its bottom end, then a flat 6 m connector
under the façade into level −1. Candidate positions: centred on the edge, then shifted along it in 5 m steps, both
directions. The first position wins whose strip (a) overlaps no tile building, (b) overlaps no road ribbon
(`max(road.w || 4, 2.5)`, as drawn) except within 3 m of its top end, (c) has its top end within 8 m of a drivable
road. Otherwise the car park is dropped (`no-ramp`). The strip is a terrain **hole** (no lid there) with side walls from
the ramp floor to lid + 0.9 m.

### Baked tile format

`carParks: [{ id, name, kind: 'up'|'down', rect, decks: [{ y, ring }], ramps: [{ ring, y0, y1, axis: [[x,z],[x,z]] }],
walls: [{ ring, y0, y1 }], pillars: [[x, z]], bays: [{ y, quads }], lid: { ring, y } | null, holes: [ring],
buildingId: id | null, capacity }]`, coordinates rounded to 0.01 m. `carParkHoles: [ring]` in every tile a hole ring's
box meets. A tile without car parks gets neither key.

### Runtime index (`js/zuerich-car-parks.js`)

`createCarParkIndex(carParks)` (grid, 32 m cells) answers:

- `surfaceAt(x, z, y)` → the highest accepted (`bridgeAccepts`) surface among the decks, ramps (linear along `axis`)
  and, for underground car parks, the **lid** over the footprint except its holes. The lid is what keeps the car on the
  street over an underground level; `null` outside every car park.
- `wallsNear(x, z, r, y)` → wall and pillar rings whose `[y0 − 0.2, y1]` window contains `y`.
- `ceilingAt(x, z, y)` → underside of the nearest slab or lid above `y + 0.5`, else `Infinity`.
- `inside(x, z, y)` → whether the point is in a car park's footprint or ramp at a height between its lowest floor − 1.5
  and its top deck + 3 (patrol uses it).
- `buildingIds` → the ids of the multi-storey buildings it replaces.

### Wiring

- `createTiledWorld` (`js/zuerich-tiled-world.js`): each tile builds its car-park index next to its bridges
  (`buildTileSteps`), the tile's reach box grows by the car parks' rects and ramp strips (as `reachOf` does for deck
  areas); `bridges.surfaceAt` takes the max with the car parks' surface, `bridges.wallsNear` concatenates theirs, a new
  `bridges.ceilingAt` takes the min; `buildingsNear` leaves out buildings whose id is in a car park's `buildingIds`.
  `viewFromSlice` (`js/zuerich-worldview.js`) gets the same members with an empty index, so the fixture tests still run.
- `js/zuerich-carsim.js`: building rings are walls only while the car is above ground — skipped when
  `P.y < view.heightAt(P.x, P.z) − 2` (inside an underground level under a house).
- `js/zuerich-car.js` follow camera: `wanted.y = min(wanted.y, bridges.ceilingAt(wanted.x, wanted.z, P.y) − 0.3)`
  after the ground clamp, and the eye pulled toward the car until it is not inside a wall ring of the car park.
- `js/zuerich-buildings.js`: `drawnBuildings` also drops the ids in the tile's `carParks[].buildingId`.
- Terrain (`js/zuerich-ground.js` / `js/zuerich-terrain.js`): the tile surface drops triangles whose centroid lies in a
  `carParkHoles` ring. (#1590 tunnels plans the same mechanism for tube mouths; whichever lands second reuses it.)
- Patrol (`js/zuerich-patrol-checks.js`): `sunk` and `sinking` skip a car the index says is `inside`.
- `__poc.carParks.list()` → `[{ id, name, kind, decks, x, z }]` of the loaded tiles, for tests and patrol jumps.

### Drawing (`js/zuerich-car-park-mesh.js`, stage `carParks` after `bridges`)

One merged concrete mesh per tile with car parks (slab tops, undersides, edges; ramps; parapets/walls; pillars; the lid
underside for underground levels; the hole's side walls) and one merged paint mesh (bay lines, white `0xe6e6e2`,
`polygonOffset`), both from the material cache, layer `detail`, the tile cell stamped. One emissive strip mesh merged
into the concrete mesh as a second group is allowed (ceiling light strips every 10 m along the aisle on covered levels).
Work counted with `spend('sample', vertices)`.

### Docs

README: section "Car parks (#1776)" — sources and licences, the measured numbers above, the layout rules, the two
commands, that `apply` follows every `tile-world.mjs` run, and the follow-up to switch the source to OSM tags.
CREDITS.md: "Öffentlich zugängliche Parkhäuser © Stadt Zürich, Open Government Data, CC0".

## Testing

- Node tests for the pure module on synthetic rects: layout (ramp strip, decks, walls, bays, pillars), the stacked-ramp
  gap, `surfaceAt` (street over an underground level stays at the lid; on a ramp no snap to the slab above), walls by
  height, `ceilingAt`, `inside`.
- Node test of the tool's candidate selection and ramp placement on a fake tile set (buildings, roads, flat terrain),
  plus idempotence (second `apply` gives byte-identical files).
- A `createCarSim` drive test: into a synthetic multi-storey car park, up two ramps to the roof deck, and into a
  synthetic underground one, down and back up.
- One Playwright check on the real page: jump to the Sihlquai 41 car park, drive in, assert the car's `y` reaches the
  roof deck height (autopilot or scripted input), no console errors.

## Left to the builder

- Exact concrete/paint colours and the light-strip look under the four light moods.
- How ramp/deck rings are triangulated (earcut from three is fine).
- Whether `apply` caches the hole tests per tile.

## Assumptions and calls made without the maintainer (quick mode)

See the issue body's Assumptions block.
