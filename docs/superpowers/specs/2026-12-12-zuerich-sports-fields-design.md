# Zürich stadiums and sports fields — design (#1777)

## Intent

In the Zürich WebGPU PoC (`poc/webgpu-zuerich/`) sports grounds do not exist: a football pitch, a tennis club or the
Letzigrund athletics track are plain terrain (grass or the 25 m pavement grey). The maintainer wants them visible as what
they are: **pitches with their surface colour and line markings** (football, tennis, basketball, athletics track …),
stadium stands as buildings (Letzigrund, the Hardturm area), drawn **per tile with no per-pitch draw call**, and shown on
the minimap and the big map. Same family as churches (#1717) and squares (#1719).

Success: flying over Altstetten / Kreis 4–5, the Letzigrund shows a red running track round a striped green field inside its
stands; the football pitches of Juchhof, Utogrund, Allmend and the school yards read as green rectangles with white lines;
tennis clubs read as red-brown courts. On the minimap the pitches show as their own light green.

## Today (what this touches, measured 2026-12-12)

- **Tiles** (`data/tiles/<i>_<j>.json`, 442 files incl. `.zth`): keys `id, box {x0,x1,z0,z1}, content, buildings, roads,
  rail, bridges, forests, fields, parks, parkTrees, gwr, models, skirt, ground[, treeKeepOut]` (`js/zuerich-tile-cut.js`
  `tileJson`). No sports data at all.
- **Stands already exist as buildings.** Letzigrund's four stands are tile buildings `1274254437` (h 11.5 m, tile `2_3`),
  `1274254438` (14.1 m, `2_2`), `1274254439` (17.0 m, `2_2`), `1274254440` (14.8 m, `2_3`), all `roof: 'flat'`, heights
  from the DSM. Nothing new is needed for stands; the Hardturm site has no `leisure=stadium` in OSM (the new stadium is not
  built/mapped), so it gets whatever pitches OSM has there.
- **Parks tint the ground**: `pipeline/parks_osm.py` (#1555) → tile `parks` → vertex colours of the 4 m terrain grid
  (`js/zuerich-ground.js`). A 4 m blur is too coarse for a 0.12 m line, so pitches need their own surface.
- **Tile stages**: `DETAIL_STAGES = ['terrain', 'roads', 'rail', 'bridges', 'trees']` (`js/zuerich-tile-mesh.js:19`),
  each a generator in `STAGES`; materials via the cache `materials.get(key, 'detail', make)`; geometry via
  `surfaceGeometrySteps(surface, cell, lib, attributes)` (`js/zuerich-surface.js:146`); clipping helpers `clipRing`,
  `clipPolyline`, `ringTouches` (`js/zuerich-slice.js`), `pointInRing` (`js/zuerich-geom.js:164`); road ribbons at
  `groundAt + 0.06` (`ROAD_LIFT`, `js/zuerich-roads.js:15`).
- **Maps** (#1778): `GREEN_TONES = ['meadow', 'forest', 'park']` (`js/zuerich-map-green.js:6`); the minimap paints
  `view.greenNear` (tile data through `greenAreas`, `js/zuerich-tiled-world.js:70`), the big map paints `map.json`
  `green` (built by `mapGreen`, `js/zuerich-tile-cut.js:318`); colours in `COLORS.green` (`js/zuerich-map.js:18`).
- The OSM world build (`cut.osm.pbf`) exists only on agent-jobs, so a data step must use a public API (as #1719/#1718 do).

**OSM in the frame (Overpass probe 2026-12-12, frame bbox `8.483936,47.336555,8.597661,47.396086`):** `leisure=pitch`
388 ways + 1 relation + 336 nodes (the nodes are almost all `sport=table_tennis`, 324 incl. ways); `leisure=track` 51 ways +
7 relations (`sport` running 20, athletics 17, cycling 17); `leisure=sports_centre` 53 ways + 1 relation + 38 nodes;
`leisure=stadium` 1 way (Stadion Letzigrund). Pitch sports: tennis 125, soccer 68, multi 60, basketball 28, athletics 20,
beachvolleyball 11 …; pitch surfaces: none 473, sand 68, asphalt 55, grass 54, tartan 21, clay 14, rubber 14,
artificial_turf 14.

## Goals / non-goals / anti-goals

- **Goals:** every outdoor `leisure=pitch` and `leisure=track` area of the frame drawn as a coloured surface, one merged mesh
  per tile (one draw call); white line markings on rectangular pitches of the common sports (soccer, tennis, basketball,
  handball, volleyball/beach volleyball) and lane lines on athletics/running tracks, inside the same mesh; pitches shown on
  the minimap and the big map; the data step reproducible from a public API, no world rebuild.
- **Non-goals:** new stand geometry (the stands are already buildings); goals, nets, floodlights, fences, seating; car
  physics (pitches are driven like the terrain under them); `leisure=sports_centre` and `leisure=stadium` outlines as
  surfaces (they enclose buildings, car parks and the pitches that are mapped on their own); pitch nodes; indoor, covered or
  rooftop pitches; the main game and its generated worlds; `CHANGELOG.md` (PoC changes do not touch the game changelog).
- **Anti-goals:** pitch paint over a road, the river or a building; z-fighting between a track and the pitch inside it;
  floating or sunken paint on a slope; a tile file that changes when it has no sports ground; a draw call per pitch.

## Approaches

1. **Overpass fetch → build sidecar → JS tool patches the committed tiles and `map.json` (chosen).**
   `pipeline/sports_osm.py` fetches pitches and tracks with one Overpass query, builds polygons (shapely), resolves overlaps,
   subtracts water and buildings, fits each pitch's oriented rectangle, writes `build/sports.json`.
   `poc/webgpu-zuerich/tools/tile-sports.mjs` clips per tile and writes `sports` into each tile JSON and `green.pitch` into
   `map.json`. Same shape as squares (#1719, `tile-squares.mjs`) and car parks; runs in CI and on agent-dev in seconds.
2. **Extend `parks_osm.py` and the world build.** Reuses the reader, but needs the Switzerland `.osm.pbf` that exists only on
   agent-jobs; the implementing run could not produce the data.
3. **Paint pitches into the terrain vertex colours (like parks).** No new stage, but a 4 m grid cannot carry lines, and
   court colours would blur into the grass around them. Rejected for the markings; it would satisfy only the colour half.

Drawing: the surface is cut into the 4 m terrain lattice cells it covers so every vertex lies on the terrain (as #1634 and
#1719 chose), and marking lines are thin quads subdivided every ≤ 2 m, each vertex on `groundAt`.

## Design

### A. Data: `pipeline/sports_osm.py` (pure core, pytest-tested on a stored Overpass JSON snippet)

- `QUERY(bbox)`: ways and relations with `leisure` in `pitch`, `track`; `out geom;` (no nodes — they have no area).
- `classify(tags) -> (kind, sport, surface) | None`: `kind` `'pitch' | 'track'`; `sport` the first value of `sport`
  (split on `;`) or `''`. Skipped when `indoor` or `covered` is `yes`, `building` is set, `location` is `roof`/`indoor`/
  `underground`, `layer` is set and not `0`, or `access` is `private` **and** `sport` is absent (a back garden).
  `surface` family from the `surface` tag, else from the sport:
  - `turf`: `grass`, `artificial_turf`, `astroturf`; default for soccer, field_hockey, rugby, american_football, baseball,
    multi with no surface → `hard`.
  - `clay`: `clay`, and `sand` when the sport is tennis (Swiss tennis "Sand" is clay); default for tennis.
  - `tartan`: `tartan`, `rubber`, `acrylic` on a track; default for athletics, running tracks.
  - `hard`: `asphalt`, `concrete`, `paved`, `acrylic` (on a pitch), `paving_stones`, `metal`; default for basketball,
    handball, multi, skateboard, cycling tracks, and anything unknown.
  - `sand`: `sand` (not tennis), `fine_gravel`, `compacted`, `dirt`, `gravel`; default for beachvolleyball, boules.
- `polygons(element)`: a closed way with `area` not `no` → its polygon; a closed `leisure=track` way **without**
  `area=yes` is a centreline → `buffer(width / 2, cap_style=flat)` of the line, `width` from the tag (metres) else
  `7.32` (6 lanes × 1.22 m) for athletics/running, `7.0` for cycling, and gets `lanes = round(width / 1.22)` for
  athletics/running; an open way is skipped. A relation → `shapely.ops.polygonize` of `outer` members minus `inner`
  members; invalid → `make_valid`, non-polygon parts dropped.
- `to_world(geom, frame)` as #1719 (`geo.Frame(origin.lat, origin.lon).to_game`, rounded to 0.01 m).
- `resolve(items)`: pitches have priority over tracks (a track area mapped as a full oval loses the infield pitch); every
  item minus the union of higher-priority items and of the pitches before it (first wins between two overlapping pitches,
  by OSM id). No two output polygons overlap.
- `minus(geom, water_rings, building_rings)`: minus the union of `data/global.json` `water[].rings` and of the tiles'
  building rings (passed in by the CLI from `data/tiles/*.json`).
- `court_frame(polygon)`: `minimum_rotated_rectangle` → `[cx, cz, length, width, angle]` (length ≥ width, angle of the
  long axis from +x in radians, normalised to `(-π/2, π/2]`), rounded to 0.01; `None` when the polygon's area is under
  `0.85` of the rectangle's (not rectangular enough for lines).
- Output records `{ "id": "<w|r><osmId>[#k]", "kind", "sport", "surface", "ring": [[x, z], …], "holes": [...],
  "frame": [...] | null, "lanes": n | 0 }`; parts under `MIN_AREA = 20` m² dropped; tracks and non-rectangular pitches get
  `frame: null`.
- CLI: `python pipeline/sports_osm.py --meta poc/webgpu-zuerich/data/meta.json --global poc/webgpu-zuerich/data/global.json
  --tiles poc/webgpu-zuerich/data/tiles --out build/sports.json [--cache build/sports-overpass.json]`. Fetch with
  `requests` POST to `https://overpass-api.de/api/interpreter` (timeout 180 s, three tries 30 s apart, generic
  User-Agent) or read `--cache`; writes `{ "version": 1, "source": "OpenStreetMap (Overpass)", "fetched", "counts", "sports" }`
  and logs counts by kind, sport and surface.

### B. Tiles and maps: `js/zuerich-sports.js` (pure) and `tools/tile-sports.mjs`

- `SPORT_SURFACES = ['turf', 'clay', 'tartan', 'hard', 'sand']`; `parseSports(doc)`: version 1, records with a known kind
  and surface and a ring of ≥ 3 finite points; `frame` kept only when it is 5 finite numbers with length, width > 0; a bad
  record is dropped, a bad doc throws.
- `cutSports(items, box)`: like `cutParks` (`js/zuerich-tile-cut.js:204`): `ringTouches`, `clipRing` ring and touching
  holes, parts under 3 points dropped; keeps `id, kind, sport, surface, frame, lanes` (the **unclipped** frame, so a pitch cut
  by a tile edge still places its lines right).
- `tools/tile-sports.mjs --sports build/sports.json --tiles poc/webgpu-zuerich/data/tiles --map
  poc/webgpu-zuerich/data/map.json`: for every tile JSON sets `sports` from `cutSports` (key removed when empty); sets
  `map.json` `green.pitch` from the whole-frame items (rings flattened and simplified exactly as `mapGreen` does);
  `JSON.stringify` with no spaces. Idempotent (a second run gives byte-identical files). Must be re-run after every
  `tile-world.mjs` run (README).
- **Maps:** `GREEN_TONES = ['meadow', 'forest', 'park', 'pitch']`; `greenAreas({ parks, forests, fields, sports })` adds
  `pitch` from `sports` (all surfaces); `mapGreen` takes `sports` too (so a later full world cut can include them; it gets
  `[]` until the world carries them); `COLORS.green.pitch = '#5c9a4e'` in `zuerich-map.js`.

### C. Drawing: `js/zuerich-sport-marks.js` (pure), `js/zuerich-sport-mesh.js`, `js/zuerich-materials.js`, `js/zuerich-tile-mesh.js`

- **Markings** (`zuerich-sport-marks.js`): `courtLines(sport, frame) -> [[[x, z], …], …]` polylines in world metres. The
  court is laid out in pitch-local `(u along length, v across width)` then rotated by `angle` round `(cx, cz)`. Standard
  sizes are used when they fit inside `0.95 ×` the frame, else scaled down uniformly to fit:
  - `soccer`: the frame itself inset 1 m (football pitches are mapped to the touchline); outline, halfway line, centre
    circle r = min(9.15, 0.13 W), both penalty areas (depth min(16.5, 0.16 L), width min(40.3, 0.6 W)), both goal areas
    (depth min(5.5, 0.05 L), width min(18.32, 0.27 W)), penalty arcs left to the builder.
  - `tennis`: 23.77 × 10.97 doubles court; outline, singles sidelines 1.37 in, service lines 6.40 from the net, centre
    service line, the net line.
  - `basketball`: 28 × 15; outline, halfway, centre circle r 1.8, keys 5.8 × 4.9, three-point arcs r 6.75 round baskets
    1.575 from each end, clipped to the court.
  - `handball`: 40 × 20; outline, halfway, goal-area arcs r 6 round each goal centre.
  - `volleyball` 18 × 9, `beachvolleyball` 16 × 8: outline and centre line.
  - anything else (multi, athletics, boules, skateboard …), or `frame: null`: no lines.
  - Circles and arcs: 32 segments per full circle.
- `laneLines(track)`: for a track with `lanes > 0`, the ring's inner offsets at `k × width / lanes`, k = 1 … lanes − 1,
  using the ring itself (a buffered centreline has the right shape; area tracks get no lane lines when `lanes` is 0).
- `LINE_WIDTH = 0.12` (tennis/basketball 0.08 is left to the builder), `LINE_COLOUR = 0xf2f2ee`.
- **Mesh** (`zuerich-sport-mesh.js`): `SPORT_LIFT = 0.05` (over squares' 0.04 and terrain, under road ribbons' 0.06);
  lines at `SPORT_LIFT + 0.005`. `latticeCells(item, cell = 4)` clips ring and holes to each 4 m world-aligned cell and
  triangulates with the injected `triangulate(contour, holes)` (three's `ShapeUtils.triangulateShape` on the page, a fake
  in tests). `lineQuads(polyline, width, groundAt, box)`: each segment clipped to the tile box (`clipPolyline`),
  subdivided to ≤ 2 m, a flat quad strip of `width` with vertices on `groundAt + lift`. Vertex `color` from
  `SPORT_COLOURS` (sRGB start values: `turf 0x4f8a3c`, `clay 0xb5653e`, `tartan 0xa8432f`, `hard 0x6f7b86`,
  `sand 0xd2bf8e`) or `LINE_COLOUR`. Soccer turf gets mowing stripes: the vertex colour alternates ±6 % lightness in
  5 m bands along the frame's long axis (done in the vertex colour, no texture).
- `sportsTileSteps(items, groundAt, materials, cell, box, lib)`: all items of the tile merged into one surface via
  `surfaceGeometrySteps(…, { color: [colours, 3] })`, material `sportSurface` (layer `detail`) from the cache,
  `spend('sample', vertices)` per item; returns the mesh (named `sports`) or `null` when the tile has none.
- `createSportSurfaceMaterial()` in `zuerich-materials.js`: `MeshStandardNodeMaterial`, vertex colours, roughness 0.9,
  darker when wet with `cityUniforms.uRoadWetness` (`mix(1, 0.8, smoothstep(0.2, 0.8, w))`), `polygonOffset` factor −1
  units −1, not a shadow caster.
- `STAGES.sports` right after `terrain` (after `squares` too if #1719 has landed by then). `group.userData.sports =
  { count, lines }` and `__poc.tiles.sports(id)` returns it (null when the tile is not loaded).

### D. Data, credits, docs

- Run `sports_osm.py` (seconds, well under 1 GB) then `tile-sports.mjs`; commit the patched tiles and `map.json`, not
  `build/sports.json`.
- README: a "Sports grounds (#1777)" bullet (sources, counts, surfaces, which sports get lines, the stands being the
  existing buildings), the two commands in the build-commands block with "after every tile-world run".
  `data/meta.json` `sources` already credits OSM; no new `CREDITS.md` line.

## Left to the builder

- Colour tuning in the four light moods; exact penalty-arc and line-width details.
- Whether the offset for lane lines uses a ring-offset helper or `buffer(-d)` precomputed in Python (then the record carries
  `laneRings` instead of `lanes` — either is fine, keep tests with it).
- Node test fakes for `triangulate` and the material cache (follow `tests/poc-zuerich-tile-mesh.test.mjs`).

## Assumptions (quick mode)

See the issue body's Assumptions block.
