# Zürich street lamps at their real positions — design (#1903)

## Intent

Split from #1720 (Zürich realism ideas). The PoC (`poc/webgpu-zuerich/`) places procedural lamp posts every 30 m along
every lit road (`lampSpots`, `js/zuerich-geom.js:119-152`) and lights the 16 nearest at night. Real Zürich does not look
like that: a large share of its street lights hang on span wires over the middle of the street, and the posts stand
where the city put them, not on a 30 m grid. Putting the city's own lamp points into the world makes a night drive read
as Zürich. Success: at night on Niederdorfstrasse, Bahnhofstrasse and Limmatquai the lamps (and the 16 real lights) sit
where the real ones are; lamps that hang over the street hang, they do not stand as posts in the lane; frame rate and
tile build budget do not move noticeably.

## The data (measured 2026-12-13)

**Stadt Zürich Open Data, "Öffentliche Beleuchtung der Stadt Zürich"** (`geo_oeffentliche_beleuchtung_der_stadt_zuerich`),
licence **CC0** (`cc-zero` in the catalogue). WFS:

```
https://www.ogd.stadt-zuerich.ch/wfs/geoportal/Oeffentliche_Beleuchtung_der_Stadt_Zuerich
  ?SERVICE=WFS&REQUEST=GetFeature&VERSION=1.1.0&TYPENAME=ewz_brennstelle_p&outputFormat=GeoJSON&srsName=EPSG:2056
```

- 11 MB GeoJSON, **42,522 features, all `Point`** (one per "Brennstelle", light point), LV95.
- Properties: `nisnr` (unique, e.g. `LEU118741`), `art` (`0` "Beleuchtung" 42,512; `2` "Undefiniert" 10),
  `orientierung` (degrees, 3,595 distinct values, `0.0` on 1,998), `objectid`/`objid`, `geometrie_gdo` (always null).
  **No height, no mounting type (post / wire / facade), no lamp model.**
- In the PoC frame (`data/index.json`, `x = E − origin.E`, `z = −(N − origin.N)`): **26,833 lamps** in 170 of the 221 tiles,
  at most 759 in one tile (`8_4`). The other ~51 tiles are lake or outside the city boundary (the frame reaches beyond it).
- Against the committed tile roads (6,000-point sample; nearest road centreline in the 3 × 3 tile neighbourhood, bridges
  included, tunnels `layer < 0` excluded; `hw = max(w || 4, 2.5) / 2`):
  - **43.6 %** lie on the drawn road ribbon (`d < hw`), **19.5 %** within 1 m of the centreline: span-wire lamps.
  - 1.9 % lie inside a building outline (facade lamps, arcades, courtyards).
  - Distance to the ribbon edge, deciles (m): −2.6, −1.9, −1.1, −0.2, 0.4, 1.1, 2.5, 7.1, 21.7.
  - Nearest road class: residential 40 %, tertiary 18 %, service 14 %, primary 9 %, secondary 7 %, pedestrian 4 %,
    living_street 4 %.

Not used: OSM `highway=street_lamp` (ODbL, sparse in Zürich; the city set is complete), `orientierung` (meaning not
documented; head orientation follows the street instead).

## Today (what this touches)

- `roadTileSteps(roads, groundAt, bridges, materials, cell, lib)` (`js/zuerich-roads.js:134-142`) builds the road surface,
  then `lampSpots(lampRoads(roads, bridges), 30).slice(0, 1600)` and `buildLampPosts` (one instanced post mesh
  `lamp-posts` + one instanced head mesh `lamp-heads`, translation-only matrices, `spot.y = ground + 7.2`).
- `STAGES.roads` (`js/zuerich-tile-mesh.js:44-51`) stores the spots as `context.lampSpots` → `group.userData.lampSpots`;
  `main.js:309-310,1032` feeds every loaded tile's spots to `createLampLights` (16 nearest lights, re-placed every 0.5 s).
- Committed tile files `data/tiles/<i>_<j>.json` (`roads`, `buildings`, … in world x/z). The tiler `tools/tile-world.mjs`
  needs inputs that only exist on agent-jobs, so — like #1720 fountains and #1718 street parking — the data step works
  on the committed tiles.
- The node test fixture tiles (`tests/fixtures/`) carry no lamp data.
- #1870 (open): a patrol check flagging lamp posts standing on the road.

## Goals / non-goals / anti-goals

- Goals: in every tile that has city lamp data, the procedural lamps are replaced by the real ones — posts where the
  point is off the carriageway, hanging luminaires with a span wire where it is over the carriageway; the 16 night lights
  use the real positions and heights; still two instanced draw calls for posts+heads, plus one for the wires; the data
  step is reproducible and runs without agent-jobs.
- Non-goals: lamp models per type, facade-mounted arms, wire anchors on facades, `orientierung`, lamps outside the city
  boundary (those tiles keep the procedural lamps), the Hochrhein world and the game, `CHANGELOG.md`.
- Anti-goals: a post standing in a lane; a wire through a building wall at street level; a draw call per lamp; more than
  16 real lights; a step needing agent-jobs or more than 2 GB.

## Approaches

1. **Committed lamp list + `apply` onto the committed tiles (chosen).** Same shape as #1720/#1718:
   `tools/street-lamps.mjs fetch` writes a compact committed `data/street-lamps.json`; `apply` classifies and places each
   lamp against the roads and buildings already in `data/tiles/*.json` and writes a `lamps` key into each tile. Seconds,
   on agent-dev or a CI runner.
2. Classify at page load from raw points. Rejected: the 3 × 3 neighbourhood road search per lamp is build-budget work the
   streamer would pay on every tile load; the tool pays it once.
3. Draw every point as a post. Rejected: 44 % would stand in the carriageway — exactly the #1870 defect, and not how
   Zürich looks.

## Design

### Pure module `js/zuerich-street-lamps.js` (no three.js; node-tested)

- `lampsInFrame(geojson, origin, frame)` → `{ lamps: [[x, z], …], dropped: { outside } }`: x/z rounded to 0.1 m, sorted by
  x then z. `art` is not filtered (the 10 "Undefiniert" are kept).
- `placeLamps(points, roads, buildings)` → `{ placed: [[x, z, kind, a, half], …], dropped: { inBuilding } }`:
  - drop a point inside any building `ring` (`pointInRing`, `js/zuerich-geom.js:164`);
  - nearest segment of a **carriageway** road within 25 m: `cls` not in `footway, path, cycleway, steps, track,
    bridleway, corridor, platform`, `layer >= 0` (bridges count; tunnels do not). `pedestrian` counts (Bahnhofstrasse,
    Niederdorf: wire lamps over pedestrian zones). `a` = segment angle `atan2(dz, dx)` (4 decimals); `hw = max(w || 4,
    2.5) / 2`; `d` = distance to that centreline;
  - **hanging** (`kind 1`) when `d < hw − 0.5`: stays at its point; the wire is centred on the lamp, runs perpendicular to
    `a`, and has half-length `half = hw + 1.0 + d` (rounded to 0.1), so it reaches 1 m past both ribbon edges however
    far off-centre the lamp hangs;
  - **post** (`kind 0`) otherwise: when `d < hw + 0.4` it moves perpendicular, away from the centreline, to `hw + 0.4`;
    `half = 0`;
  - no carriageway within 25 m → post, `a = 0`, `half = 0`.
- `lampsForTiles(points, tilesById, grid)` → `{ byTile: Map<id, rows>, dropped }`: places each point against the roads and
  buildings of the 3 × 3 neighbourhood of its tile and assigns it to the tile of the placed point; deterministic order.

### Tile data

Each tile JSON gets `lamps: [[x, z, kind, a, half], …]` when at least one real lamp falls in it. **No key → the tile keeps
the procedural lamps** (lake tiles, tiles outside the city, the node fixture, any world without the data).

### Tool `tools/street-lamps.mjs`

- `fetch --meta data/meta.json --out data/street-lamps.json`: GETs the WFS (Node 22 `fetch`), writes `{ source,
  licence: "CC0", fetched, counts: { total, inFrame }, lamps: [[x, z], …] }`, JSON without spaces (≈ 450 KB).
- `apply --lamps data/street-lamps.json --data data`: reads `index.json` for the grid and every `tiles/*.json`, writes the
  `lamps` key (deleted when empty; rows sorted by x then z), prints kept / dropped / posts / hanging. Re-running is byte-identical.

### Drawing (`js/zuerich-roads.js`)

- `roadTileSteps(roads, groundAt, bridges, materials, cell, lib, realLamps = null)`: with `realLamps` (an array), the spots
  come from `realLampSpots(realLamps)` instead of `lampSpots(...)`, still capped at `LAMP_CAP`.
- A spot carries `kind`, `a`, `half`. Ground as today (`bridges.surfaceAt ?? groundAt`). `spot.y` = ground + 7.2 for a post,
  ground + **6.5** (`HANG_HEIGHT`) for a hanging lamp.
- Meshes: `lamp-posts` instanced over the post spots only; `lamp-heads` over all spots (the head geometry is built at y = 0; each
  instance matrix translates it to `spot.y` and rotates it about y by `−a`, so the head's long side runs along the street); new `lamp-wires`: one instanced thin box (0.03 × 0.03 × 1 m, scaled to `2 * half` along
  its length) per hanging spot, perpendicular to `a`, at `spot.y + 0.25`, material `lamp/wire` (dark grey structure
  material). No mesh when its spot list is empty.
- `STAGES.roads` passes `tile.data.lamps ?? null`. `group.userData.lamps = { real: bool, posts, hanging }`;
  `__poc.tiles.lamps(id)` returns it (null when the tile is not loaded).
- `createLampLights` is unchanged: it reads `spot.x/y/z`, so hanging lamps light from 6.5 m.

### Docs

README "Street lamps (#1903)" section (source, CC0, measured numbers, the post/hanging rule, the two commands, that `apply`
must follow every `tile-world.mjs` run); the `apply` line in the build-commands block; `lamps(id)` in the `__poc.tiles`
list. `CREDITS.md`, the Zürich PoC line: "street lamps: Öffentliche Beleuchtung © Stadt Zürich, Open Government Data, CC0".

## Left to the builder

- How the node tests build fake roads, buildings and GeoJSON.
- Exact wire colour and thickness against the night mood.

## Assumptions and calls made without the maintainer (quick mode)

See the issue body's Assumptions block.
