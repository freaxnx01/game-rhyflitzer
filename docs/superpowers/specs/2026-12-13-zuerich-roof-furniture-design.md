# Zürich roof furniture — dormers and chimneys from swissBUILDINGS3D — design (#1904)

## Intent

Split from the Zürich realism ideas (#1720). Once #1661 draws the Altstadt houses with their real roof shape (gable / hipped /
flat from swissBUILDINGS3D 3.0), the roofs are still bare planes. Real Zürich roofs carry **dormers** (Lukarnen) and
**chimneys**, and from the Lindenhof, the Grossmünster towers or the plane they are what makes a roofscape read as old town
rather than as a model railway. The issue asks to take them from the same swissBUILDINGS3D roof geometry #1661 reads.

Success: from an aerial or rooftop view, Altstadt houses whose swissBUILDINGS3D model has dormers or chimneys show them on the
drawn roof at about the right place, size and facing; houses without a match, or without furniture, look exactly as after #1661.

## Today (what this touches)

- **#1661 is designed and planned but not implemented yet** (spec `docs/superpowers/specs/2026-12-12-zuerich-roof-shapes-design.md`,
  plan `docs/superpowers/plans/2026-12-12-zuerich-roof-shapes.md`, docs PR #1895). It adds `pipeline/roof_shapes.py`
  (`RoofFace`, `classify`, `Sb3dRoof`, `join`, `apply_roofs`, `read_citygml`, `stac_items`, CLI `build`/`apply`), the sidecar
  `pipeline/roof_shapes_zuerich.json` (`roofs: {osm id: [shape, ra, rr]}`), building keys `ra`/`rr`/`rs`, a hip builder in
  `zuerich-roof.js` and `isPitchedDrawn`/`drawnRise`/`ridgeAngle` in `zuerich-building-facts.js`. **This issue builds on all of
  that and must be implemented after #1661 has merged.**
- #1661's spec lists "drawing the real LoD2 roof meshes (dormers, …)" as a non-goal: the PoC keeps procedural roofs. This issue
  keeps that line — it adds procedural dormer and chimney boxes driven by a few numbers per item, not LoD2 meshes.
- The roof of a house is one geometry from `roofOf` (`poc/webgpu-zuerich/js/zuerich-buildings.js:153-162`), tinted per vertex
  with `roofTint` (`setRoofTint`, `:168-177`) and merged into one roof mesh per palette (`roofBatches`, `:341`). The patrol reads
  `roofBase: lowestY(roof.geometry)` (`:345`).
- Per-house vertex spend is metered (`HOUSE_VERTEX_BUDGET = 300`, `:37`; `spendHouse(houseVertices(...))`, `:358`).
- Debug panel lines come from `buildingLines` (`zuerich-building-facts.js:127`).
- swissBUILDINGS3D parse: ~20–25 min and ~4.5 GB RAM per city tile, run on agent-jobs (`.claude/skills/ch-landmarks/SKILL.md`
  "Laufzeit", "Hintergrundlauf"). Every triangle appears twice in the export (SKILL.md "Doppelte Dreiecke").

## Goals / non-goals / anti-goals

- Goals: per matched building a short list of roof items (chimney or dormer) with position, footprint size, facing and height
  above the main roof, derived in the **same** `roof_shapes.py build` pass as #1661 (no second 25-min parse per tile); procedural
  geometry for them on the drawn roof; a debug-panel line.
- Non-goals: real LoD2 meshes; roof windows flush with the roof (Dachflächenfenster), solar panels, antennas; furniture on the
  Hochrhein world; furniture on landmark GLBs (they bring their own geometry).
- Anti-goals: a dormer floating above or sunk out of sight in the drawn roof; a "chimney" that is really a tower or a roof
  section of a multi-ridge block; any change to a house without furniture; a tile build that blows the per-house vertex budget.

## Approaches

1. **Same build pass, items in the sidecar, procedural boxes on the client (chosen).** `read_citygml` already holds every polygon
   of a building; a new pure module `pipeline/roof_furniture.py` finds the polygons that stick up out of the main roof planes,
   groups them, and turns each group into one item. `build` writes them into the #1661 sidecar, `apply` writes key `rf` onto the
   building. The client draws each item as a small box relative to the **drawn** roof surface. Cheap at runtime, reviewable in
   git, one parse.
2. A separate pipeline command with its own tile pass. Rejected: doubles ~2 h of agent-jobs parsing for the same tiles.
3. Ship the LoD2 roof meshes. Rejected for the same reason as in #1661: megabytes per tile, a new loading path, and the real
   mesh would not sit on the procedural roof (different rise).
4. Fake furniture procedurally from GWR era (random dormers on pre-1900 houses). Rejected: the issue asks for the real data, and
   random dormers on the wrong side of a roof read worse than none.

## Design

### Data: key `rf` per building

`rf` is a list of at most **8** items, each `[kind, x, z, w, d, up, a]`:

| field | meaning |
|---|---|
| `kind` | `0` chimney, `1` dormer |
| `x`, `z` | centre of the item's footprint, game coordinates (`x = E − e0`, `z = n0 − N`), 2 decimals |
| `w` | width along the facing's perpendicular (dormer: along the ridge), m, 2 decimals |
| `d` | depth along the facing (dormer: horizontal reach into the roof), m, 2 decimals |
| `up` | height of the item's top above the main roof surface at its centre (swissBUILDINGS3D), m, 2 decimals |
| `a` | facing angle, game coordinates (`atan2(dz, dx)`, as `rect[4]`), radians, 4 decimals; dormer: downslope direction it looks out to; chimney: long side direction |

Only buildings with `rs === 'sb3d'` (matched by #1661) carry `rf`. The list is sorted by kind, then x, then z, so `apply` stays
byte-stable.

### Pipeline: `pipeline/roof_furniture.py` (new, pure) + hooks in `roof_shapes.py`

- **Input per building:** its 3D polygons (LV95, closed rings as `(n, 3)` arrays) and the main-roof `RoofFace`s with their polygon.
- **Main planes:** the roof faces carrying the classification (pitched faces of the dominant bins, or the level faces of a flat
  roof) define a height function `main_z(E, N)`: the plane of the largest main face whose 2D outline contains the point, else
  the nearest one.
- **Candidates:** every polygon whose 2D centroid lies at least `INSET = 0.4` m inside the building footprint (outer walls and
  eaves drop out) and whose max z is more than `MIN_UP = 0.4` m above `main_z` at its centroid. Duplicate polygons (same
  vertices) are dropped first.
- **Groups:** candidates are merged by 2D touch (bounding boxes within `0.15` m); each group's 2D union gives a minimum rotated
  rectangle (`shapely` `minimum_rotated_rectangle`) → long side, short side, angle; `up = group zmax − main_z(centre)`.
- **Kind:**
  - chimney: rectangle area ≤ `4` m², long side ≤ `2.5` m, `up` in `[0.4, 4]` m;
  - dormer: only on a pitched main roof; long side in `[0.8, 8]` m, area ≤ `40` m², `up` in `[0.6, 4]` m, and the group's long
    side within 30° of the ridge (#1661's `ridge_azimuth_lv95`); facing = the downslope direction of the main face under it;
    `w` = side along the ridge, `d` = the other;
  - anything else is not furniture (towers, cross-gables, stair cores) and is dropped.
- At most 8 items per building, kept by `up × area` descending, then sorted for output. Items convert to game coordinates and
  game angles with #1661's `to_game_angle`.
- **Hooks in `roof_shapes.py`:** `Sb3dRoof` gains a defaulted 5th field `furniture` (tuple of LV95 items, default `()`), so
  every #1661 constructor and test stays valid; `read_citygml` calls `roof_furniture.detect(...)` for each building; `join`'s
  per-OSM-id value grows a 4th element only when the matched object has furniture inside the OSM ring
  (`[shape, ra, rr, rf]`); `apply_roofs` writes `rf` for those and **removes** `rf` from every other listed building, so `apply`
  stays idempotent and a re-run with fewer items cleans up. Unlisted buildings stay byte-identical. The CLI prints the count of
  chimneys and dormers.

### Client

- `zuerich-roof.js` gets one pure export `roofSurfaceY(building, ring, eaves) -> (x, z) => y`: the drawn roof's height at a
  point (gable / hip from #1661's height functions, flat → `eaves`). It reuses the functions `roofOf` already uses, so furniture
  sits on exactly the roof that is drawn.
- New module `poc/webgpu-zuerich/js/zuerich-roof-furniture.js` (pure, node-testable):
  - `furnitureBoxes(building, surfaceY) -> [{ kind, corners: [[x,z]×4], bottom, top, roofPart }]`:
    - **chimney:** footprint `w × d` rotated by `a` around `(x, z)`; `bottom` = lowest `surfaceY` at the four corners minus
      `0.1` m (no gap on the slope); `top` = `surfaceY(x, z) + up`.
    - **dormer:** front edge at `(x, z) + (d/2)·facing`, back edge at `(x, z) − (d/2)·facing`; `top` = `surfaceY(front centre) + up`;
      the back edge is pulled forward until `surfaceY(back) ≥ top` so the dormer roof runs into the main roof (a shed dormer); if
      that leaves less than `0.3` m of depth the item is dropped; `bottom` = lowest `surfaceY` over the four corners minus `0.1` m.
    - items whose centre lies outside the ring, and dormers on a house drawn flat (`!isPitchedDrawn`), are dropped.
  - `furnitureGeometry(boxes, lib)`: one `BufferGeometry` of closed boxes (5 faces each, no bottom), outward normals, a
    `roofTint` per vertex: a dormer's top face takes the house's roof tint, its walls and every chimney face take
    `FURNITURE_WALL` (a light plaster grey, `[0.78, 0.76, 0.72]` sRGB, weather `0.3`).
- `zuerich-buildings.js` `layerSteps`: after `roofOf`, when `building.rf` is a non-empty array, append the furniture geometry
  to the same roof batch (so it stays in one roof mesh), add its vertices to `spendHouse`, and keep `roofBase` computed from the
  main roof geometry only.
- Debug panel (`buildingLines`): a line `Dachaufbauten: 2 Lukarnen, 1 Kamin (swissBUILDINGS3D)` when `rf` has items; no line
  otherwise.

### Data run

Same operator step as #1661 (one `build` on agent-jobs writes shapes and furniture together, then `apply`, `tile-world.mjs`,
commit tiles). If #1661's data run has already happened when this lands, the README says to re-run `build` once. The PR ships
code, tests and docs only.

## Left to the builder

Exact helper names, how `main_z` picks a face on overlap, the synthetic CityGML/polygon fixtures, the exact wording of the
README and CHANGELOG entries, and the plaster tone within a light warm grey.
