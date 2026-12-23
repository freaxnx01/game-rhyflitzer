# Zürich roof shapes from swissBUILDINGS3D — design (#1661)

> **Superseded 2026-12-22** by `docs/superpowers/specs/2026-12-22-zuerich-roof-shapes-design.md` (level eaves, straight-skeleton roofs baked into the tiles, mansard). Kept for history; do not implement from this file.

## Intent

From the air the Zürich PoC shows "red flat roofs": where the data has no roof shape a house is drawn flat, and in the
Altstadt that is 1,136 pre-1950 houses, most of which really carry pitched clay roofs. #1785 already stopped drawn-flat
roofs from taking clay colours, but the houses are still flat. The maintainer decided the fix: take the **real roof shape
per building from swissBUILDINGS3D 3.0** (swisstopo LoD2, already used for the landmarks), join it to the OSM buildings
in the pipeline, store it in the world/tile data (#1551), and draw those houses pitched (gable or hipped). Genuine flat
roofs keep the non-clay palette.

Success: an Altstadt aerial view shows pitched roofs with ridges running the way the real ones do; a house the page draws
flat is never clay-coloured; houses without a swissBUILDINGS3D match look exactly as today.

## Today (what this touches)

- `pipeline/world_buildings.py:81-92` `roof()` guesses `gable` only for footprints < 250 m² that fill > 85 % of their rotated
  rectangle, else `flat`; OSM `roof:shape` can give `hipped` (`:24-26`). `building_heights.py` (DSM) refines it with the
  same rectangle rule (`building_heights.py:1-10`), so an irregular Altstadt footprint always ends up `flat`.
- Each building record carries `roof`, `rect = [cx, cz, long, short, angle]`, `ring`, `h`, optional `rh`
  (`world_buildings.py:198`). Game coordinates: `x = E − frame.e0`, `z = frame.n0 − N` (`building_heights.py:102`).
- The client draws a gable only (`zuerich-building-facts.js:18` `isGableDrawn`); `hipped` is drawn flat. The ridge always runs
  along the rect's long axis (`zuerich-roof.js:10-15`), the rise is `ridgeRise(short side)` (`zuerich-building-facts.js:15`);
  the DSM `rh` is ignored (it can be canopy, #630).
- Roof colour: `isPitched = roof !== 'flat'` (`zuerich-roof-colours.js:94`), so a `hipped` house drawn flat still draws clay.
- `tile-world.mjs` cuts `world.json` into `data/tiles/`; building objects pass through whole, so new keys reach the tiles
  without a format change. `zuerich-tile-cut.js:170-174` sizes the far-city box with the same rise rule.
- `world.json` itself is a build input, not committed (tiles spec, `2026-12-08-zuerich-tiles-design.md:178`); the node tests
  pin `tests/fixtures/poc-zuerich/world.json`.

## Goals / non-goals / anti-goals

- Goals: per-building roof shape (gable / hipped / flat), ridge direction and ridge rise from swissBUILDINGS3D for the
  Zürich frame; a hip-roof builder next to the gable one; drawn shape and colour family agree.
- Non-goals: drawing the real LoD2 roof meshes (dormers, multi-ridge, towers) — the PoC keeps its procedural roofs; the
  Hochrhein world; aerial-photo colours (#1630).
- Anti-goals: a house with no match changing at all; a ridge rise taller than plausible from a mis-join; clay on any roof
  the page draws flat; a pipeline step that needs > 2 GB on agent-dev.

## Approaches

1. **Pipeline sidecar keyed by OSM id + light `apply` (chosen).** `pipeline/roof_shapes.py build` streams each
   swissBUILDINGS3D CityGML tile of the frame, keeps only a compact per-building roof summary, joins to the OSM footprints of
   `world.json` and writes a small committed sidecar `pipeline/roof_shapes_zuerich.json` (like `facades_zuerich.json`).
   `apply` patches `world.json` in place, byte-identical elsewhere and idempotent (the `cap_ridges.py` pattern). The heavy
   parse runs once per tile on agent-jobs; any later world rebuild re-applies the sidecar in seconds.
2. Patch `world.json` directly from the tiles in one step. Rejected: every world rebuild would re-run the ~25 min/tile
   parse, and the result is not reviewable in git.
3. Ship the LoD2 roof meshes as GLB per tile. Rejected: megabytes per tile, a new loading path, and the issue asked for
   shape parameters, not meshes.

## Design

### Data: three keys per matched building

| key | meaning |
|---|---|
| `roof` | overwritten with `gable`, `hipped` or `flat` from swissBUILDINGS3D |
| `ra` | ridge angle in game coordinates, same convention as `rect[4]` (`atan2(dz, dx)`), radians, 4 decimals; pitched only |
| `rr` | ridge rise above the eaves from the LoD2 roof faces, metres, 1 decimal; pitched only |
| `rs` | `"sb3d"` — the roof came from swissBUILDINGS3D |

`rect`, `h`, `rh` stay untouched. A building with no match keeps every key as today.

### Pipeline: `pipeline/roof_shapes.py`

- **Tiles:** STAC collection `ch.swisstopo.swissbuildings3d_3_0`, tiled CityGML items covering the frame bbox (same query
  and SHA-256 check as `.claude/skills/ch-landmarks/scripts/fetch_landmarks.py:101-197`; the module imports nothing from
  the skill, it copies the small STAC helper).
- **Streaming parse** with `lxml.etree.iterparse` + `el.clear()`: per top-level `Building`/`BuildingPart`, keep only
  `{footprint polygon (LV95, 2D), roof faces: [(area, normal, zmin, zmax)]}`. Roof faces are `bldg:RoofSurface`
  polygons; if a tile has no semantic surfaces, every polygon whose normal has `|nz| > cos 80°` and whose centroid lies in
  the upper half of the building's z range counts as roof. Memory stays well under 2 GB per tile.
- **Classify** (pure, unit-tested on synthetic faces):
  - flat: ≥ 70 % of the roof area tilts < 10°;
  - otherwise take the pitched faces (tilt ≥ 10°), their downslope azimuths area-weighted into 4 bins relative to the
    dominant axis: two opposite bins holding ≥ 80 % → `gable`, ridge perpendicular to them; all four bins ≥ 8 % each → `hipped`,
    ridge perpendicular to the larger opposite pair; anything else → `gable` on the dominant pair (a gable is the closest
    procedural match for L-shapes and half-hips).
  - `rr` = `zmax` of the roof − area-weighted median `zmin` of the pitched faces, clamped to [1.0, 8.0] m.
- **Join:** for each OSM building, the swissBUILDINGS3D object with the largest footprint overlap; accept when the overlap
  is ≥ 50 % of the OSM footprint. If several objects together cover an OSM footprint (a block mapped as one way), take the
  classification of the one with the largest overlap.
- **Output** `pipeline/roof_shapes_zuerich.json`: `{"source": {"collection", "items": [{id, datetime, sha256}]},
  "roofs": {"<osm id>": ["gable"|"hipped"|"flat", ra|null, rr|null]}}`, sorted keys, compact.
- **`apply --world W --roofs R`**: sets `roof`, `ra`, `rr`, `rs` for listed ids, drops `ra`/`rr` on ones now `flat`,
  leaves everything else byte-identical; idempotent. Prints counts per shape and the number of `flat → pitched` changes.
- **Landmarks:** buildings replaced by a GLB landmark (`assets/landmarks/replaces.json`) are skipped by the client already;
  no special case.

### Client

- `zuerich-building-facts.js`: `isHipDrawn(b)` (`roof === 'hipped'` + rect), `isPitchedDrawn(b)` (gable or hip drawn),
  `drawnRise(b)` = `rr` when `rs === 'sb3d'` and `rr` is finite, else `ridgeRise(rect[3])`; `ridgeAngle(b)` = `ra` when finite,
  else `rect[4]`. `zuerich-tile-cut.js` (far box), `zuerich-buildings.js` and the debug panel use these instead of the
  inline `isGableDrawn`/`ridgeRise` pairs.
- `zuerich-roof.js`:
  - `ridgeAxis(rect, angle = rect[4])` takes the ridge angle.
  - The ridge split is generalised: `splitTriangle(triangle, line)` cuts at any line `{px, pz, nx, nz}`; a roof is a set of
    cut lines plus a height function. Gable: one line (v = 0). Hip: half-length `hl` and half-width `hw` from the ring's
    extent along u and v; height `eaves + rise · max(0, min(hw − |v|, hl − |u|)) / hw` (equal slopes on all four sides,
    ridge length `2 (hl − hw)`; when `hl ≤ hw` it degenerates to a pyramid); cut lines `v = 0`, `u = 0` and the four hip
    lines `±u ∓ v = hl − hw`. Within each cell of the cuts the height is planar, so the lifted triangles are exact.
  - `hipRoof(ring, rect, eaves, faces, angle, rise)` next to `gableRoof`; `wallTopProfile` inserts a vertex wherever a wall
    edge crosses any cut line, so walls meet the roof with no gap.
- `zuerich-roof-colours.js`: `isPitched` becomes the drawn shape (`isPitchedDrawn`), so every roof drawn flat takes the FLAT
  palette (gravel, sheet, bitumen, green) and every drawn hip takes the pitched palette.
- Debug panel (`zuerich-building-facts.js:132-142`): "Walmdach" for a drawn hip, and `(swissBUILDINGS3D)` after the roof line
  when `rs === 'sb3d'`.

### Data run (operator, not CI)

The CI runner has neither `world.json` nor time for ~25 min × 4–6 tiles. The implementing PR ships code, tests and docs.
The data step runs on **agent-jobs**: `roof_shapes.py build` (as a transient user service with `MemoryMax=8G`, ssh kept
open, see ch-landmarks SKILL.md "Hintergrundlauf"), commit `roof_shapes_zuerich.json`, then `apply` on `world.json`,
`tile-world.mjs`, commit `data/tiles/` + `far.json`. The PoC README documents the command sequence.

## Left to the builder

Exact helper names inside the pipeline module, the synthetic test fixtures, the STAC paging details, and the wording of
the README section.
