# Zürich street parking drawn on the roads — design (#1718)

## Intent

The maintainer wants public street parking in the Zürich PoC (`poc/webgpu-zuerich/`) painted on the roads the way it is
in the real city: blue zone, white and yellow bays (disabled and delivery bays too where the data has them) as coloured
ground markings along the kerb side. It makes the streets read as Zürich streets from the driver's seat and from the air.
Rendering constraint from the issue: markings belong to the tile (#1551), with no draw call per bay.

Success: driving the Altstadt and Kreis 4/5 shows rows of blue and white bay outlines along the residential streets where
real bays are; taxi stands and disabled bays show yellow; the frame rate and the tile build budget do not move noticeably.

## The data (measured 2026-12-12)

**Stadt Zürich Open Data, "Öffentlich zugängliche Strassenparkplätze OGD"** (`geo_oeffentlich_zugaengliche_strassenparkplaetze_ogd`),
licence **CC0** (`cc-zero` in the catalogue). The download links on the catalogue page return an HTML page; the WFS works:

```
https://www.ogd.stadt-zuerich.ch/wfs/geoportal/Oeffentlich_zugaengliche_Strassenparkplaetze_OGD
  ?SERVICE=WFS&REQUEST=GetFeature&VERSION=1.1.0&TYPENAME=view_pp_ogd&outputFormat=GeoJSON&srsName=EPSG:2056
```

- 13 MB GeoJSON, **46,282 features, all `Point`**, LV95 (EPSG:2056): **one point per bay**, at the bay's centre.
  No orientation, no outline, no length.
- Properties: `art`, `gebuehrenpflichtig`, `parkdauer`, `objectid`, `id1`, `geometrie_gdo` (always null).
- In the PoC frame (`data/index.json` frame, `x = E − origin.E`, `z = −(N − origin.N)`): **30,078 bays** in 150 of the
  221 tiles, at most 663 in one tile (`13_2`).

| `art` | in frame | colour |
|---|---|---|
| Blaue Zone | 19,712 | blue |
| Weiss markiert | 9,623 | white |
| Nur mit Geh-Behindertenausweis | 318 | yellow |
| Nur für Taxi | 269 | yellow |
| Für Reisecars | 83 | yellow |
| Zeitweise Taxi, zeitweise Güterumschlag | 70 | yellow |
| Für Elektrofahrzeuge | 3 | white |

- There is **no "yellow" category as such**: yellow in Switzerland marks bays reserved for a user group, which here are
  the taxi, coach, delivery and disabled bays.
- Nearest-neighbour spacing (deciles, m): 2.4, 3.1, 4.2, 4.6, 4.9, 5.2, 5.4, 5.7, 6.1. Most bays are parallel bays in a row
  (≈ 5–6 m apart); the low tail is perpendicular or angled bays (≈ 2.5 m apart).
- Distance from the nearest drawn road centreline (deciles, m): 1.6 … 6.1; distance minus the drawn half width:
  −1.1 … 3.3, median ≈ 0. The points sit on the **kerb edge of the drawn ribbons**, half inside, half outside, because the
  ribbons use OSM widths. 999 bays have no road within 20 m (parking courtyards, squares).
- Nearest road class: residential 22,564, tertiary 1,672, service 1,505, living_street 1,163, others small.

Related datasets not used: "Behindertenparkplätze" (a separate list, the OGD set already carries the 318 disabled bays),
"öffentlich zugängliche Parkplätze DAV", counts per Quartier/PLZ, Parkhäuser.

## Today (what this touches)

- Roads are one asphalt ribbon mesh per tile (`js/zuerich-roads.js:47-67`, `roadTileSteps` `:132-141`), lifted
  `ROAD_LIFT = 0.06` m over `groundAt`, width `max(road.w || 4, 2.5)`; bridges follow their deck profile. No lane or kerb
  markings exist yet.
- A tile is built in stages `DETAIL_STAGES = ['terrain', 'roads', 'rail', 'bridges', 'trees']`
  (`js/zuerich-tile-mesh.js:19`, `STAGES` `:36-68`); every geometry carries the tile cell, every material comes from the
  shared cache `materials.get(key, layer, make)` (`js/zuerich-material-cache.js:13`), layer `detail` fades with the tile.
  Build work is bounded with `spend('sample', n)` (`js/zuerich-step-work.js`).
- Tile files are written by `tools/tile-world.mjs` from `build/world.json` and sidecars that are **not committed** and are
  built on agent-jobs (README "Build commands"). The committed `data/tiles/<i>_<j>.json` carry the roads in world x/z
  (`{ id, n, cls, w, mark, bridge, layer, pts, … }`; `bridge` and `layer` are present on every road).
- PoC commits do not touch `CHANGELOG.md` (game changelog; recent `feat(poc)` commits leave it alone).

## Goals / non-goals / anti-goals

- Goals: every in-frame bay that lies on a drawable street is drawn as a coloured outline of the right size and
  orientation, coloured by type; one extra mesh (one draw call) per tile that has bays; the data step is reproducible and
  runs without the agent-jobs world build.
- Non-goals: pictograms and lettering (wheelchair, "TAXI", "P", blue-zone time plates); parked cars; parking garages;
  minimap/big-map display; wet-road darkening of the markings; widening the road ribbons to real widths; the Hochrhein
  world and the game itself.
- Anti-goals: markings floating or z-fighting with the asphalt; a bay drawn across a bridge deck or over a river; a new
  draw call per bay; a step that needs the full Swiss OSM extract or more than 2 GB on agent-dev.

## Approaches

1. **Committed bay list + `apply` onto the committed tiles (chosen).** `tools/parking-bays.mjs fetch` reads the WFS once and
   writes a compact committed list `data/parking-bays.json` (in-frame bays as `[x, z, type]`, ≈ 0.5 MB). `apply` snaps each
   bay to the roads **already in `data/tiles/*.json`** and writes a `parking` key into each tile file, idempotently. Works in
   CI and on agent-dev in seconds; a later full tiler run is followed by `apply` again (documented).
2. Feed the bays into `tile-world.mjs` as one more sidecar. Rejected for now: the tiler needs `build/world.json` and the
   terrain, which only exist on agent-jobs, so the implementing run could not produce data; approach 1 can still be folded
   into the tiler later.
3. Separate per-tile files `data/parking/<id>.json` loaded beside the tile. Rejected: one more fetch per tile and a second
   loading path in the streamer, for 4 KB per tile.

## Design

### Pure module `js/zuerich-parking.js` (no three.js, no DOM; node-tested)

- `PARKING_TYPES`: the `art` string → type code, `0` blue (Blaue Zone), `1` white (Weiss markiert, Für Elektrofahrzeuge),
  `2` yellow (taxi, Güterumschlag, Reisecars), `3` disabled (Geh-Behindertenausweis, drawn yellow; own code so a pictogram
  can come later). Unknown `art` → dropped and counted.
- `baysInFrame(geojson, origin, frame)` → `[[x, z, type], …]`, x/z rounded to 0.1 m, sorted by x then z (stable diff).
- `snapBays(bays, roads)` → per bay `{ x, z, a, t, l }` or dropped: nearest centreline segment of a **drivable** road
  (classes other than `footway`, `path`, `cycleway`, `steps`, `track`, `bridleway`, `corridor`, `platform`, `motorway`,
  `motorway_link`, `trunk`, `trunk_link`) within **12 m**; dropped when that road has `bridge: true` or `layer ≠ 0`
  (the tile roads carry no `tunnel` key; tunnels have negative layers, 16 roads in the frame have `layer: -1`). `a` = the segment's
  angle `atan2(dz, dx)` (4 decimals); `l` = layout: **perpendicular** (`1`) when another bay snapped to the same road
  and the same side lies within **3.6 m**, else **parallel** (`0`).
- Placement (the issue wants markings on the road along the kerb): with `hw = max(road.w || 4, 2.5) / 2` (the ribbon half
  width as `zuerich-roads.js:61` draws it), a **parallel** bay (2.0 m across × 5.5 m along) is moved across the road so
  its outer long line lies on the ribbon edge (centre at `hw − 1.0` from the centreline on the bay's side; if `hw < 2.0`
  the centre is at `hw / 2`); a **perpendicular** bay (2.5 m along × 5.0 m across) puts its inner short line on the
  ribbon edge and extends outward (centre at `hw + 2.5`). The along-road position stays the measured one. The stored
  `x, z` is the moved centre (0.1 m).
- `bayOutlineQuads(bay)` → the four line quads of the bay's rectangle outline, line width **0.12 m**, as corner lists
  in x/z; `PARKING_COLOURS` (linear-ish sRGB hex): blue `0x2a62c9`, white `0xe6e6e2`, yellow `0xf0c419`.

### Tile data

Each tile JSON gets `parking: [[x, z, a, t, l], …]` (bays whose moved centre lies in the tile box). Tiles without bays get
no key; the page treats a missing key as no bays. ≈ 30 bytes per bay, ≈ 0.9 MB raw over the frame.

### Tool `tools/parking-bays.mjs`

- `fetch --meta data/meta.json --out data/parking-bays.json`: GETs the WFS above (Node 22 `fetch`), keeps in-frame bays,
  writes `{ source, licence: "CC0", fetched, counts: {by art}, bays: [[x, z, type], …] }`.
- `apply --bays data/parking-bays.json --data data`: reads every `data/tiles/*.json`, gathers the roads of the 3 × 3 tile
  neighbourhood for snapping (a bay near a tile edge can belong to a road cut into the neighbour), writes `parking` into
  each tile file (replacing an old key; JSON written as the tiler does, `JSON.stringify` without spaces), prints bays
  kept / dropped by reason. Re-running gives byte-identical files.

### Drawing

- New stage **`parking`** after `roads` in `DETAIL_STAGES` (`['terrain', 'roads', 'parking', 'rail', 'bridges', 'trees']`),
  in `js/zuerich-parking-mesh.js`: one `THREE.Mesh` named `parking` per tile with bays — all outline quads merged, vertex
  colours, the tile cell stamped, material `parking` (layer `detail`) from the cache: a `MeshStandardNodeMaterial` with
  `vertexColors`, roughness 0.75, `polygonOffset` (factor −2, units −2). Heights: `view.heightAt(x, z) + ROAD_LIFT + 0.02`
  at each quad corner. Work counted with `spend('sample', vertices)`. A tile without bays adds nothing.
- `group.userData.parking = { bays, byType: [blue, white, yellow, disabled] }`; `__poc.tiles.parking(id)` returns it
  (null for a tile not loaded).
- `disposeTile` already frees every mesh of the group; nothing new to free.

### Docs

README: a "Street parking (#1718)" section (source, licence, the measured numbers above, the placement rule, the two
commands, and that `apply` must follow every `tile-world.mjs` run); the build-commands block gets the `apply` line.
CREDITS.md: "Strassenparkplätze © Stadt Zürich, Open Government Data, CC0".

## Left to the builder

- Exact material colour tuning against the asphalt in the four light moods (keep the hexes as start values).
- How the node tests construct fake roads and bays.

## Assumptions and calls made without the maintainer (quick mode)

See the issue body's Assumptions block; the [med] items are the placement rule, the layout heuristic and drawing disabled
bays yellow without a pictogram.
