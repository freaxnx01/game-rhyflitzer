# The approach roads of the planned Rhine crossings lie on top of the fields (#2111)

## Intent

Future mode „Sisslerfeld morgen": on the Swiss side the approach road to the planned Rhine bridge Sisseln
(`rheinquerung.js` `CROSSINGS[0]`) still disappears into the field in patches. The tester: "verschwindet
teilweise immer noch im Feld. Unbedingt korrigieren." Expected: the approach lies on or above everything
drawn on the ground, along its whole length, from the Hauptstrasse to the deck.

## Reproduction (measured 2026-12-15, GPU browser, OSM world, `setFuture(true)`)

South approach `[[1360, -152], [1352, -300]]`, hw 4.5, sampled every 2 m along it (s = 0 … 148) at
lateral offsets −4, −2, 0, 2, 4 m: 375 samples. Per sample `__mm.topAt` (the topmost drawn surface),
`__mm.rayHits` (the field/meadow mesh height) and an exact replica of `ribbonGeo(…, onTerrain)` for the
approach (checked against `topAt` where the road is on top: identical to 1 mm).

| | value |
|---|---|
| topmost surface = `field` / `meadow` | **302 of 375** samples (`field` 293, `meadow` 9) |
| topmost surface = approach `road` | 63 (s 4 … 14 and three short stretches) |
| first / last covered spot | s = 16 (z −168, meadow parcel 2781) … s = 148 (z −300, the deck's near end, cereal parcel 2861) |
| field above the road, centre line | typically 0.03 – 0.15 m, worst 0.146 m at s = 40 (z −192) |
| field above the road, any offset | worst **0.237 m** at s = 38, l = −4 (1355.9 / −190) |

The two parcels under the south approach are LWB parcels 2781 (meadow, s 16–22) and 2861 (cereal, s 24–148).
A check of `data/world_hochrhein.json` shows the same on the German bank: the north approach
`[[1352, -700], [1356, -873]]` runs over cereal parcel 2377 on 60 of 87 two-metre samples. Crossing B (Stein)
crosses no field. Screenshots (GPU browser, chase camera): the road shows as a ragged black strip with the
cereal texture drawn over most of it.

## Cause

Not the terrain: the car drives on `terrainH`, and the approach ribbon is laid on `terrainH + 0.05` with
`ribbonLift` (`game.js:1199-1218`, called from `futureCrossings`, `game.js:1964`), so it is never under the
grass mesh. It is under the **field parcels**:

- `fieldMeshes` (`game.js:1172-1197`) drapes every parcel at `terrainH + FIELD_LIFT` (0.02 m) and then lifts
  each triangle by `meshLift` so it stays over the terrain folds; with `refineDraped` at `FIELD_TOL = 0.3` a
  parcel triangle may float up to ~0.3 m over the ground (`game.js:1162-1171`). Measured here: the cereal
  parcel sits 0.06 – 0.19 m over the terrain.
- Normal roads never meet this: the pipeline keeps every parcel **1 m off every road** (comment at
  `game.js:1162`). The planned crossings are not in the world file — they exist only in `rheinquerung.js`
  and are drawn by `futureCrossings` — so the parcels run straight under them.
- The approach is drawn only 0.05 m over the terrain, 0.03 m over the parcel's base, so wherever the parcel's
  lift exceeds 3 cm the field covers it.

#1686 decided "no cut, fill or embankment touches today's ground" (`game.js:1929-1931`); trees (#1686) and
buildings (#1754) in the lane already move into a layer that is hidden while the future is on. The fields were
missed.

## Approaches

1. **The parcels give way to the crossing in the future, as trees and buildings do** *(chosen)*. Each parcel
   that reaches a crossing's band is split exactly along the band's edges **after** it is refined and lifted;
   the pieces inside the band go into a new layer that is shown only while the future is off. Today the
   field is the same surface as now (the split lies in each triangle's own plane, so no crack and no step);
   in the future the band is grass, 1 m either side of the road — what the pipeline does for every real road.
2. **Lift the approach road over the fields** (a larger `y`, or an `hFn` that reads the parcel height). The
   parcel height is not a query (only a merged mesh), a fixed offset of 0.3 m makes the road float visibly
   over the grass at its edges and the car (on `terrainH`) sink into it. Rejected.
3. **Polygon offset on the approach** (`depthOffsetFor`). Hides 3 cm, not 0.24 m; the field still wins at a
   distance. Rejected.
4. **Cut the parcels in the world file / pipeline.** Would cut today's fields too: the crossings do not exist
   today. Rejected.

## Design

- `rheinquerung.js`: `CROSSING_CFG.fieldClear = 1` (the pipeline's 1 m off a road) and
  `crossingFieldBands(c, cfg)` → `[{ a, b, hw }]`: one band per approach segment and one per deck end covering
  `endClear` (10 m) of the deck, `hw = c.hw + fieldClear`, each band extended by `fieldClear` past both of its
  ends (so a slight bend between approach and deck leaves no wedge). The deck between those ends stays over
  the field: it is ≥ 0.6 m up there, the field never reaches it, and a mown strip under the whole span would
  look wrong.
- `world.js`: `splitByBands(tris, bands)` — pure, beside `cutRect`. `tris` is a list of `[[x, y, z] × 3]`;
  each band is the rectangle from `a` to `b`, `hw` either side. Returns `{ inside, outside }`, both triangle
  lists in the same winding; a cut vertex's `y` is interpolated linearly along the cut edge, so both halves lie
  in the original plane. A triangle whose bounding box misses every band goes to `outside` unchanged (same
  array object). Sutherland–Hodgman on the band's four half-planes; `outside` = the four complements in turn.
- `game.js` `fieldMeshes`: build each parcel's triangles as today (refine, lift, winding fix); when the field
  bands apply (today's parcels, hochrhein world with a tour; never the 1952 strips) pass them through
  `splitByBands(…, FIELD_BANDS)`, then emit `outside` as now and `inside` with the same colour/UV rule under a
  new collector `CLEARED_COLLECT` → `partsCleared` → `CLEARED = { group, mesh }`. UVs come from `fieldUV(x, z)`,
  which is linear in x/z, so a split triangle keeps its texture.
- `CLEARED.group` is visible exactly while the future is off (`setFuture`), is in `sceneMeshes()`, and gets its
  material in `applyStyle` beside `PRESENT.mesh`. Not `PRESENT`: `PRESENT` also hides in 1952, but today's
  fields stand in 1952 too.
- `counts.fields.n` stays per parcel; `tris` counts both halves.

## Assumptions

- **A1** [high] The cause is the field parcels, not the terrain: 302/375 samples have `topAt.role` field/meadow
  and the road replica matches `topAt` to 1 mm. Rejected: terrain fit/carve under the approach like normal
  roads (`roadFitAt`) — the terrain is already under the road everywhere. Evidence `game.js:1183`, measurements above.
- **A2** [high] Fix both crossings and both banks, not only the Swiss south approach the tester named: the
  north approach of Sisseln has the same defect (parcel 2377), and the fix is per band. Rejected: south only.
  Evidence `rheinquerung.js:22`.
- **A3** [med] Clearance 1 m either side of the road (`fieldClear = 1`), as the pipeline keeps parcels off real
  roads. Rejected: `treeClear` (4 m), which would mow a 17 m strip. Evidence `game.js:1162`.
- **A4** [med] The band covers the approaches and 10 m (`endClear`) of each deck end, not the whole deck line.
  Rejected: the whole chain (`crossingChain`) — a 11 m bare strip under 135 m of high deck on the Swiss bank.
- **A5** [med] A new layer `CLEARED` (hidden only in the future) instead of reusing `PRESENT` (also hidden in
  1952, which would open a hole in today's field in 1952). Evidence `game.js:10019`, `game.js:10060`.
- **A6** [med] Split after refine + lift, not before (as the depot does with `cutRect`): splitting before would
  lift the two halves separately and leave a visible step along the cut today. Evidence `game.js:1180-1183`.
- **A7** [high] The world fingerprint baselines are re-recorded for this intentional geometry change (only the
  field/meadow meshes and the new `CLEARED` meshes may move; no world-query key), as #1754 did (bbbc0b77).
- **A8** [low] The steep 2.7 m drop at the approach's south end (terrain 9.85 → 7.16 m between s 6 and 16,
  the road lifted up to 0.52 m over the terrain there) is out of scope; it is noted, not fixed.

## Consequences

- In future mode a grass band 11 m wide (road 9 m + 1 m each side) runs through cereal parcels 2861 and 2377
  and the meadow 2781 along the approaches; the parcels' straight cut edges show.
- The field meshes get a few hundred more triangles (the split pieces); the field/meadow geometry digests and
  the `hochrhein`, `hochrhein-era` and `hochrhein-future` fingerprint baselines change.
- A tester comparing today and future sees the fields jump back at the band edges when switching — the same
  behaviour as the cleared trees and buildings.

## Acceptance criteria

- [ ] Future on: on every approach of both crossings, at s every 2 m and l ∈ {−4, −2, 0, 2, 4}, the topmost
      drawn surface (`__mm.topAt`) is a road role (`road`, `roadOsm`, `roadPlain`), and no field/meadow mesh
      lies above `topAt.y − 0.03` there.
- [ ] Specifically the 302 measured spots of the south approach (s 16 … 148) are road on top.
- [ ] Future off: those spots read the same role and height as before the change (±1 mm) — today's fields
      are unchanged.
- [ ] 1952 (Ctrl+Y): the fields over the bands are still drawn.
- [ ] `splitByBands` and `crossingFieldBands` are unit-tested (`node --test`).
- [ ] GPU screenshots from the three measured spots show a clean road edge with grass beside it.
- [ ] No page errors; the world fingerprint changes only in field/meadow and `CLEARED` geometry keys.
