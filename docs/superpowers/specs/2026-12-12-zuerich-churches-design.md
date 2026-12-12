# Zürich churches as landmarks — design (#1717)

## Intent

The Zürich PoC shows 17 hand-picked swissBUILDINGS3D landmarks (19 models with the two towers); every other church in the
8.5 × 6.5 km frame is an extruded OSM box with house windows. The maintainer wants **every church in the frame** to stand as
a real swissBUILDINGS3D model, selected **from data** (OSM church / place-of-worship outlines, never guessed or remembered
coordinates), with **one shared "church" facade rule** instead of a hand rule per building. The hand rules of the existing
landmarks stay. First check case: **Röm.-kath. Pfarrei St. Anton, Neptunstrasse 70** — the address is the parish office,
the church is the building beside it and must be resolved from data.

Success: driving or flying through any Quartier, a church reads as a church (nave, tower with sound openings, tall
arched windows, stone or plaster tone, a helmet in copper or tile), St. Anton included; the frame still streams smoothly
and only the churches near the car cost triangles.

## Today (what this touches)

- Landmarks are a hand list: `poc/webgpu-zuerich/landmarks.yaml` (19 entries) → `ch-landmarks` skill
  (`.claude/skills/ch-landmarks/scripts/fetch_landmarks.py`) → `assets/landmarks/<id>.glb` + `index.json` +
  `landmarks.lock.json`. Selection by `select.point` or `select.polygon` (+ `expect`), LV95, origin = the PoC frame
  (`landmarks.yaml:9-12`, `origin.h` 399).
- All 19 models load at page start (`js/main.js:240` `createLandmarks(landmarksInBox(landmarkIndex, index.frame))`,
  `js/zuerich-landmarks.js:67-98`): 41 k triangles, 145 kB in all (README "Landmarks").
- Look and openings are keyed by landmark id: `LANDMARK_LOOK` / `LANDMARK_STYLE` (`js/zuerich-landmark-plan.js:12-31`,
  `:330-423`); an id without an entry falls back to `DEFAULT_LOOK` and **no openings** (`:438-439`). The church rules
  already exist as building blocks: `GOTHIC_NAVE`, `ROUND_NAVE`, `belfry()` (`:312-314`).
- `classifyFaces` paints a roof face `spire` above an absolute world y `spireFrom` per landmark (`:12-31`, `:77`).
- Replaced OSM buildings: `tools/landmark-replaces.mjs` writes `assets/landmarks/replaces.json` and `far-slots.json` by
  footprint overlap; `buildingOptions.landmarks.replaces` hides them per tile; a model that fails to load gets its
  outlines back (`js/main.js:207-216`, `:346-349`).
- Tiles (#1551): 500 m grid, `createStreamer` (`js/zuerich-streamer.js:46`) fetches a tile (`fetchTile`, `js/main.js:89`),
  then builds its detail layer and, nearer, its buildings layer (`buildTileBuildings`); `disposeTile` frees geometry and
  leaves the shared materials (`js/zuerich-tile-mesh.js:104-111`).
- The jump directory test (`tests/poc-zuerich-jump.test.mjs`) checks every model landmark of `index.json` against
  `data/jump.json`, and the debug window labels `landmarksInBox(landmarkIndex, …)` (`js/main.js:515`).
- Tile building records carry no OSM tags (only `id, h, roof, palette, rect, ring, rh, hsrc, addr, st, …`), but the GWR rows
  per tile do: **158 buildings in the frame have GWR class `gklas 1272` (Kirchen und sonstige Kultgebäude)** (measured
  2026-12-12 over `data/tiles/*.json` `gwr`). This includes parish halls and chapels; the church set is OSM-led.
- St. Anton probe (GWR, measured): bldg **61412467**, Neptunstrasse **68**, gklas 1272, world (1118.4, 700.2), tile row
  data `h` 7.8 m — i.e. the church is the building at No. 68 next to the office at No. 70; its OSM height is far below the
  real tower, which is why the swissBUILDINGS3D model matters here.

## Goals

1. A reproducible **selection tool** that lists every church of the frame from OSM and writes a generated landmark
   config, one entry per church, selecting by the church's own outline.
2. **Exported church models** (Draco GLB) in a separate set `assets/landmarks/churches/` with their own `index.json`,
   `replaces.json`, lock file — the hand set and its tests stay untouched.
3. **One shared church look** (`style: "church"`): tower sound openings, tall nave windows (pointed or round), a stone or
   plaster wall tone, tile or copper helmet — derived per model from its geometry and its year, no per-church hand rule.
4. **Tile homing:** a church model belongs to the 500 m tile of its footprint centre and is downloaded, built, faded and
   unloaded with that tile's buildings layer, never at page start.
5. A **triangle budget** enforced by tests.

## Non-goals

- No change to the 17 hand landmarks' rules, models or the J directory (the churches do not enter `data/jump.json`).
- No change to collision (the car still hits the OSM outlines), the far city, or the Hochrhein game.
- No mosques/synagogues/temples as "churches" in look; they are out of this set (see Assumptions).
- No photos, no real window counts.

## Anti-goals

- Coordinates typed from memory or read off a viewer by the agent. Every selection comes from OSM geometry.
- An `expect` adjusted until it matches. A church whose selection fails its check is skipped and reported, never forced.
- Loading dozens of models at page start.

## Approaches

1. **Generated config + separate tile-homed church set (chosen).** A pipeline script reads OSM, writes
   `landmarks-churches.yaml`; the existing `fetch_landmarks.py` exports it into `assets/landmarks/churches/`; the page loads
   a church model with its tile. Reuses the proven export, keeps the hand set and its tests unchanged, and makes homing a
   property of the set rather than a per-model flag.
2. Append the churches to `landmarks.yaml` / `index.json`. Rejected: every church would load at page start
   (`js/main.js:240`), would enter the J-directory test and the debug labels, and the hand file would become unreadable.
3. Draw churches procedurally from the OSM outline (a tower extrusion on the box). Rejected: the issue asks for the
   swissBUILDINGS3D shapes "like the existing landmarks"; procedural towers would be guessed geometry.

## Design

### Selection (`pipeline/churches_osm.py`)

Input: a regional cut of the Swiss extract (as `pipeline/stations_osm.py`), the PoC `meta.json` (origin), the frame box
(`data/index.json`), and the hand set's `replaces.json`.

- A candidate is an OSM closed way or multipolygon with `building` in {`church`, `cathedral`, `chapel`}, or any `building=*`
  with `amenity=place_of_worship` and `religion=christian`, footprint ≥ 120 m², centre inside the frame.
- Bell towers: an OSM outline with `building` in {`bell_tower`, `tower`} or `man_made=tower` + `tower:type=bell_tower`
  within 3 m of a candidate joins that candidate's selection polygon (towers are often separate objects in both OSM and
  swissBUILDINGS3D, see the St. Peter note in the skill).
- Dropped: candidates whose outline is already replaced by a hand landmark (`assets/landmarks/replaces.json` lists OSM
  building ids; the tile records share OSM way ids).
- Output entry: `id: church-<osm way id>`, `name` (OSM `name`, else `Kirche <street> <no>` from the tile record), `select:
  {polygon: <outline buffered 2 m, LV95>}`, `expect: {min_count: 1}`, `mode: block`, plus `meta: {osm: <id>, religion,
  denomination, year: <GWR year or null>, tile: <tile id of the centre>}`. Coordinates are converted with pyproj from the
  OSM node positions, the same way `stations_osm.py` places points. A list `skipped:` names each dropped candidate and why.

### Export

`fetch_landmarks.py --config landmarks-churches.yaml --inspect` then the export with `--draco --out assets/landmarks/churches`.
**Sacral check:** an entry is kept only if at least one hit's `OBJEKTART` starts with `Sakral` (`Sakrales Gebaeude`,
`Sakraler Turm`); otherwise it is moved to `skipped` with the attributes `--inspect` showed. The `expect.roof_max` of each
kept entry is filled from its `--inspect` output (allowed by the skill: values from `--inspect`).
The export is heavy (~20–25 min and ~4.5 GB per city tile; the frame spans several swissBUILDINGS3D tiles) and runs on
**agent-jobs** as an operator step, the same split as #1661: the PR ships the tools, page code, tests and docs.
Then `tools/landmark-replaces.mjs` runs against the church set and writes `churches/replaces.json`.

### Church look (`js/zuerich-church-look.js`, pure)

- `churchLook(entry, top, groundY)` → `{ wall, roof, spire, spireFrom }`: wall from a three-tone list (sandstone, pale
  limestone, warm plaster) picked by `osm id mod 3`; roof `TILE`; `spire` `COPPER` for years ≥ 1850 or unknown, a dark
  slate/shingle tone before; `spireFrom = groundY + 0.6 · (bounds.max.y − groundY)` when the model rises ≥ 25 m over
  `groundY`, else no spire.
- `churchStyle(entry, height)` → a `LANDMARK_STYLE`-shaped rule set: a `belfry` rule for narrow high panels
  (`maxLength 12`, `minTop` = 55 % of the model height, at least 18 m), then a nave rule; shape `pointed` for years < 1530 or
  1840–1914, `arch` otherwise, tall slits (`kunsthaus-erweiterung`-like `single`, `width 0.5`) for years ≥ 1950;
  `notched: true` (porches and buttresses are the rule on churches).
- `landmarkGeometry(raw, id, groundAt, override)` takes an optional `{ look, style }` override; without it nothing changes
  for the hand set.

### Tile homing

- `js/zuerich-church-plan.js` (pure): `churchesOfTile(churchIndex, tileId)` and `homeTile(bounds, grid)` (the tile of the
  footprint centre).
- The page loads `assets/landmarks/churches/index.json` and `replaces.json` with the frame (missing files → empty set).
  `fetchTile(id)` also starts the GLB downloads of that tile's churches and resolves when tile files **and** church GLBs
  have settled; a failed GLB marks the church missing **before** the buildings layer is built, so its OSM outline is built
  instead. The buildings-layer builder adds the church groups (same facade/roof materials as the hand set) into the layer
  group, so they fade in and out and are disposed with it (`disposeTile` frees geometry only).
- Church-replaced buildings are hidden exactly like hand-replaced ones (merged `replaces` map).
- `__poc.churches.state()` → per id `{ tile, status: 'idle'|'loading'|'loaded'|'missing', triangles }`.

### Budget

Per church ≤ 12 k triangles after `withoutDuplicates`; the whole set ≤ 300 k; the churches homed in any 3 × 3 tile block
≤ 60 k. A church over the per-model cap is skipped by the export step (reported), not simplified.

## Assumptions (decisions made without the maintainer)

See the issue body: the Assumptions section lists each with confidence and evidence.

## Left to the builder

Exact rule numbers of the shared church style within the bounds above; how the tile-fetch wrapper stores the parsed GLBs;
test names.
