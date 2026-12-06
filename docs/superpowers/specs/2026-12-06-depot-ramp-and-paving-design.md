# Sprungschanze out of the depot, depot paved throughout (#1409) — design

## Intent

Playtest 2026-12-06 (video, 36 s; contact sheets `docs/ai-notes/feedback/assets/2026-12-06-depot/sheet-01.jpg`,
`sheet-02.jpg`): after #1301 / PR#1307 moved the vehicle depot to the meadow at (400, 170), the brown walls of the
Sprungschanze stand in the middle of the car park, and the grey slab is cut by brown field strips with ragged edges.
User decision: **the Sprungschanze moves, the depot stays**; the depot ground must be **continuously paved** ("durchgehend
geteert"), no meadow or field showing through.

## Measurements (2026-12-06, OSM world + measured terrain, headless Chromium/swiftshader)

**The ramp is not where the issue says.** The live anchor is `jumpRamp` **(410.0, 170.2)** (`pipeline/anchors.json:15`,
`data/world_hochrhein.json` `anchors.landmarks`), not 337.8 (that was the pre-c57db6e8 site). `__mm.ramp()` = x 397.3..422.7,
z 152.4..188.0: the ramp sits **inside** the depot strip (`DEPOT` x 335..465, z 155..185, `depot.js:10`), 10 m from its centre.
J → Sprungschanze puts the run-up at (357.3, 170.2), 42.7 m from the depot centre, so it also builds the depot
(`DEPOT.build` 190, `game.js:7772`).

**Why the slab is patchy.** Probe: 306 points on a 4 m grid over the slab (x 332..468, z 152..188), drawn surfaces via
`__mm.rayHits`, slab height reconstructed from `depotGround()`'s 5 m grid (terrain + 0.04, `game.js:2034`).

| Surface under the slab | samples | above the slab | > 5 cm above | max above slab | over terrain (max / mean) |
|---|---|---|---|---|---|
| meadow (2 LWB parcels) | 81 | 81 | 81 | **0.998 m** | 1.12 / 0.58 m |
| cereal (2 parcels) | 202 | 156 | 65 | 0.134 m | 0.17 / 0.07 m |
| grass (terrain) | 306 | 16 | 0 | 0.049 m | 0 (grass = terrainH) |

237 of 306 samples (77 %) have a field or meadow surface **above** the slab. Root cause, three parts:

1. **Fields were never cut out of the depot.** The pipeline cuts fields off roads, rail, car parks, streams and the
   Crash-Platz (`keep_out`, `YARD_GAP` 3 m, `pipeline/world_fields.py:16,126`, `pipeline/osm.py:154`, #629). #1301 moved the
   depot onto open farmland without a keep-out, so four parcels (cereal/lwb x 342..443, meadow/lwb x 352..485,
   meadow/lwb x 313..341, cereal/osm) run straight through the slab. The Crash-Platz slab (`yardGround`, `game.js:2024`,
   same technique) looks clean only because its fields have a hole.
2. **The field mesh floats.** `fieldMeshes` (`game.js:1213`) subdivides to 48 m edges (`FIELD_EDGE`, `game.js:1212`) and
   `meshLift` (`world.js:1522`) raises whole triangles over the terrain folds; on this rolling site (terrain range 1.89 m
   over the slab) that lifts meadow by up to 1.12 m. The slab's polygonOffset (-3 vs the field's -1,
   `world.js:1504`) is a depth bias of a few millimetres to centimetres: it cannot beat 0.13..1.0 m.
3. **The slab dips under the terrain.** Its 5 m chords run up to 4.9 cm under convex ground (16 samples): grass specks
   and the ragged rim.

Ruled out: the ramp's `groundH` (it lifts the car surface, not the slab's draw height; its gravel mesh is the brown
walls, a separate symptom), and the 1952 layer (`era.fields` has **0** parcels over the depot; the slab hides in 1952).

**New ramp site.** Scan of the Swiss core (node, `terrain_hochrhein.mmh` + world file, 2 m raster): a 112 × 40 m window
(40 m run-up + 25.4 m ramp + landing, along +x) clear of buildings / woods / water / car parks / depot / Crash-Platz
(+15 m), every road incl. service and paths (+22 m), rail (+30 m), streams (+10 m), props (+8 m), 120 m from every
checkpoint, start and finish, terrain range ≤ 1.2 m. 4439 windows pass. Filtered to every corner ≥ 200 m from the depot
centre and inside Sisseln (`anchors.areas.sisseln`). Checked in the game:

| Site (ramp centre) | terrain range over window | run-up / foot / landing heights | nearest road | depot centre to run-up | ground |
|---|---|---|---|---|---|
| **(265, -50)** | 0.55 m | 19.79 / 19.87 / 19.85 / 19.78 (spread 0.09) | 45.4 m | 289 m | meadow, 0 trees |
| (585, -25) | 0.28 m | 20.45 / 20.40 / 20.41 / 20.41 | 22.7 m (service) | 236 m | field |
| (410, 170) today | 1.23 m | 20.74 / 20.59 / 20.37 / 20.17 (spread 0.57) | 44.1 m | 43 m | field, in the depot |

## Design

- **Ramp:** `jumpRamp` → **(265.0, -50.0)** in `pipeline/anchors.json` and, as a one-value patch (as c57db6e8 did), in
  `data/world_hochrhein.json`. Ramp box x 252.3..277.7, z -67.8..-32.2; J run-up at (212.3, -50), heading +x.
  `RAMP`, `rampMesh`, `jumpToRamp`, `RAMP_RUNUP` unchanged (they follow the anchor).
- **Fields keep off the slab (runtime):** a pure `cutRect(pts, tris, rect)` in `world.js` returns the triangle set minus an
  axis-aligned rectangle (each triangle clipped into the up-to-four convex pieces outside it, fanned). `fieldMeshes` applies it
  after `subdivideTris` and before `meshLift` with the slab rectangle grown by `DEPOT_FIELD_GAP` = 3 m (the `YARD_GAP` value),
  only when `DEPOT_ON` (`game.js:1317`).
- **Slab:** `depotGround()` keeps its rectangle (strip + 3 m apron) and grid, but lifts its vertices with `meshLift` against
  `terrainH` (step 1 m), so no grass shows through, and draws **asphalt**: `TEX.roadPlain` tinted like the car parks
  (`#b8b0a0`, `parkingMeshes`, `game.js:1957`). `counts.depotGround` gains `surface: 'asphalt'` and `maxLift`.
- **Test hook:** `__mm.depotSlabAt(x, z)` → drawn slab height (raycast on `DEPOT_GROUND`), or null.

## Goals

1. No part of the ramp, its run-up or its landing lies within the depot slab; J → Sprungschanze never builds the depot.
2. Over the whole slab no field, meadow or grass is drawn above the slab.
3. The slab reads as tarmac, one surface, straight edges.

## Non-goals

- Moving the depot or changing its layout, radii or J entry.
- The Crash-Platz slab (clean today, concrete by design).
- Rebuilding `data/world_hochrhein.json` with a pipeline keep-out (see A2).
- Fixing #1322, #993, #977 (red on main). #1322 may turn green as a side effect (see Consequences).

## Acceptance Criteria

- [ ] `jumpRamp` is (265.0, -50.0) in both `pipeline/anchors.json` and `data/world_hochrhein.json` (node drift test).
- [ ] The ramp box grown by its 40 m run-up and a 40 m landing does not intersect the depot slab, and the run-up start is
      more than `DEPOT.build` from the depot centre (node test).
- [ ] `cutRect` unit tests: a triangle fully inside is dropped, fully outside kept as is, a straddling one keeps exactly
      its area minus the overlap, upward winding preserved, no output point inside the rectangle.
- [ ] Measured world: on a 6 m grid over the slab, `rayHits` field and meadow are null or below `depotSlabAt`, and grass is
      at least 0.01 m below it.
- [ ] `counts.depotGround.surface === 'asphalt'` and `maxLift < 0.15`.
- [ ] J → Sprungschanze: car within 30..80 m of the ramp and before its low edge (`test_sprungschanze_puts_the_ramp_right_ahead`);
      measured-terrain level test and `rampGap` test green.
- [ ] `tests/test_depot.py::test_depot_slab_covers_the_strip_trees_keep_out_and_1952_hides_it` stays green.
- [ ] `CHANGELOG.md` `[Unreleased]` has a German player entry.

## Assumptions

- **A1** [high] New site (265, -50): flattest window near the old site that is ≥ 200 m from the depot centre, in Sisseln
  (the J chip `landmarks.js:49` stays right), 45 m from any road, meadow, no trees. Rejected: (585, -25) — flatter
  (0.28 m) but 23 m from a service road; (395, 230) / (395, 110) — 24 m from the slab and within `DEPOT.build`, so J would
  still build the depot. evidence `pipeline/anchors.json:15`, `depot.js:10`, `game.js:7772`.
- **A2** [med] Cut the fields at runtime, not in the pipeline. Rejected: `keep_out` + full world rebuild (#629 precedent,
  `pipeline/world_fields.py:126`) — it needs the gitignored `pipeline/cache` (pbf, DSM tiles) and a fresh WFS fetch that only
  the main checkout has, and the #629 plan had to stop on any unrelated diff; the dispatch runner has none of it. A later
  pipeline rebuild can add the depot to `keep_out` and drop the runtime cut. evidence `pipeline/osm.py:154`.
- **A3** [high] Raising the slab or a stronger polygonOffset is rejected: the meadow floats up to 1.12 m over the terrain,
  and the car drives on `groundH` (terrain), so a lifted slab would bury the wheels. evidence `game.js:1126`, probe table.
- **A4** [med] Asphalt (`TEX.roadPlain`, car-park tint) for "geteert". Rejected: keeping `TEX.concrete` (the user asked for
  tarmac). evidence `game.js:239`, `game.js:1957`.
- **A5** [med] `meshLift` on the slab (worst lift expected well under 0.15 m) beats a finer grid; the car may sit up to that
  much "in" the slab on convex spots. Rejected: 1 m grid (36× vertices, still chords). evidence `world.js:1522`.
- **A6** [high] `free()` needs no ramp keep-out: the probe finds 0 trees in the new window. evidence `game.js:1319`.
- **A7** [high] Pure fixtures stay: `tests/vehicle.test.mjs:89` (`crossesLip` RAMP constant) and the
  `landmarks.test.mjs:171-173` fixture (337.8) do not read the world; only the latter is renamed to the new site for grep clarity.

## Consequences

- A 3 m grass border runs between the slab and the cut fields, like the Crash-Platz.
- In 1952 the slab hides; today's fields keep their depot-shaped hole (the era layer has no parcel there).
- The ramp leaves the Eiken/Sisseln edge for a meadow 258 m north-west of the depot; old habits of driving to (410, 170)
  find the depot only.
- #1322 (touchdown 22 m past the lip, `assert 444.7 - 422.7 > 25`) was filed 16 h after PR#1307 merged; its landing zone was
  the depot strip. The move may turn it green; record the result, do not chase it.
- `fieldMeshes` costs one rectangle test per triangle (only the 4 parcels near the depot are actually split).
