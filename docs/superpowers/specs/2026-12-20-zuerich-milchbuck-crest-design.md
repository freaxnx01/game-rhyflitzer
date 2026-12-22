# Zürich PoC: the Milchbuck crest and the ground between portals 37 and 44 (#2123)

Issue: #2123, follow-up of #2073 (PR#2106). Scope: `poc/webgpu-zuerich/` and `tests/` only. Hochrhein is out of scope.

## Intent

PR#2106 graded the ground beside the wing walls of hill portals (batter 0.7 m per m, no step over 1 m). The report on that PR names
two places it does not reach: the ragged crest in front of the portal 37 cutting (the ground falls about 7 m towards the street),
and the pieces between portals 37 and 44. After this change both read as a clean slope: no step over 1 m between two 1 m samples,
no drawn triangle steeper than 1:1, whatever its size. Same limits as `groundBesideWing_noStepOverLimit` and
`trianglesBesideWing_noShards`.

## What is wrong, measured

Measured 2026-12-20 on `main` (b7bf1660) in node over the committed tiles (`data/tiles/7_2.zth`, `portals.json`, `tunnels.json`,
`cuttings.json`), terrain built as the page builds it: `gradeTile`, then `terrainSurface` with the tunnel shapes **and** the
street cuttings' shapes and `liftAt` (`zuerich-tile-mesh.js:37-44`, `cutOf`). The #2073 tests build it with `tunnelIndex` only, so
they cannot see anything the #1989 cuttings do to the ground.

Region A, the crest: portal 37 frame, `d` -5.5 to -18 (from the ring's front edge out), `lat` within 20 m.
Region B, between and beside: world box x -468..-428, z -1486..-1450 (portal 44's mouth, its closing wall and the hill to its east).

| Region | Terrain | Triangles | Steeper than 1:1 | of them under 0.5 m² | Steepest | 1 m samples | Steps over 1 m | Largest step |
|---|---|---|---|---|---|---|---|---|
| A | tunnels only or with cuttings (identical) | 83 | 10 | 0 | 1.13 m/m | 982 | 28 | 1.07 m |
| B | tunnels only | 345 | 97 | 56 | 1.35 m/m | 2193 | 60 | 1.30 m |
| B | as the page builds it (with cuttings) | 608 | 212 | 203 | 13.69 m/m (area under 1 m²), 1.35 m/m over 1 m² | 1867 | 11 | 1.34 m |

- **A** is mild: ground at `d` -8 swings 27.4 to 30.3 m across the width, at `d` -14 it is 24.1 to 27.7 m, so the 7 m fall to the
  street is a 4 m grid zigzag. Only the 10 triangles at 1.0 to 1.13 and 28 steps at 1.0 to 1.07 m break the limits. #2073's batter
  already covers the first 15.5 m past the front (`core` 7 + `fade` 3 past a wing's end), so what is left lies at its fade-out and
  outside the wings' lines.
- **B**: two causes.
  1. The hill east of portal 44 (p44 `d` 8 to 28, `lat` -9 to 4, y 33 to 38): 9 triangles over 1 m² at 1.0 to 1.35 m/m and steps up
     to 1.30 m. Portal 44 is `open`, so it has no ring and no batter.
  2. The #1989 cutting `25956729:-1:0` (Wasserwerkstrasse, hw 3.5, 82 samples, its first sample at (-451.99, -1464.47), 15 m along
     the road from the road's start at (-465.4, -1473.2)). Its corridor clip and `liftAt` add 263 triangles in the box, 203 of them
     slivers under 0.5 m² steeper than 1:1. The worst, 3.7 m/m and up to 13.69 m/m, lie at its start (p44 `d` 5 to 7, `lat` -8 to -5,
     y 27 to 35), where the wall top jumps from 34.9 to 38.5 m within one sample.

## Retaining walls (#1989) against a batter

#1989's approach is a wall only where a **drivable road** lies at least 3 m below the ground beside it for 12 m. Region A has no
baked cutting (3 cuttings have a point in the box x -500..-420, z -1520..-1440, none in A), the street is below the crest rather than in a trench, and the issue accepts
a "saubere Böschung oder Stützmauer". A batter reuses #2073's code, bake and tests and needs no new wall mesh, so the crest gets a
batter. The wall approach stays what it is; the only change to it is at the start of a run (Task 5, if still needed).

## Design

1. **Measure like the page.** `tests/poc-zuerich-milchbuck-cutting.test.mjs` builds its terrain with the cuttings' shapes and
   `liftAt` as well, and gets two more checks (step and shard) for regions A and B. They are red on `main` with the numbers above.
2. **Front apron.** `BATTER` gets `apron` (m): the batter also holds in front of a hill portal's front edge, over the width of its
   wings plus `core`, fading over `fade`. Region A then meets the limits. All 41 hill portals get it; their tests stay green.
3. **Open portal sides.** An `open` portal gets the same batter around its closing wall (the mouth line plus `PORTAL.close` each
   side, `core` deep into the hill), baked into `portals.json` like the hill portals'.
4. **Run-in of a street cutting, only if 2 and 3 leave the B check red.** `liftAt` fades in over `CUTTING.runIn` m at a run's two
   ends instead of jumping, `data/cuttings.json` is rebaked. Not done unless the measurement says so.

Non-goals: the portal's meshes (#2073 did them), other portals' crests, the Zürich tile data (no re-tile).

## Assumptions

- **A1** [high] The check must build the terrain with the cuttings. Rejected: keeping `tunnelIndex` only. `zuerich-tile-mesh.js:37-44`
  shows the page cuts and lifts with both, and B's numbers differ (212 against 97 steep triangles).
- **A2** [med] A batter, not a wall, for the crest. Rejected: a new retaining wall. Evidence: no baked cutting at A
  (`data/cuttings.json`), `buildCuttings` needs a drivable road 3 m below the ground (`zuerich-cuttings.js:11-30`), the issue allows
  either.
- **A3** [med] The 1:1 and 1 m limits hold for every triangle in A and B whatever its area, as in #2073's shard test
  (`tests/poc-zuerich-milchbuck-cutting.test.mjs`, `MAX_SLOPE`). Rejected: ignoring slivers under 0.5 m². They are most of the
  steep triangles in B (203 of 212).
- **A4** [med] Slivers take the plane of the triangle they were cut from (#2073's finding), so grading the source triangles under 1:1
  removes them, except at a cutting's start (Task 5).
- **A5** [med] Raising the street side by a batter stays small here: the ground is steeper than 0.7 m/m only over the last 2 to 4 m
  of the fall, and roads and the car read the graded heights (`gradeTile`, #2073), so they follow.

## Consequences

- `data/portals.json` changes (more `batter` points; open portals get a batter) and, if Task 5 runs, `data/cuttings.json` for every
  cutting's two ends. Both have data tests that rebuild them.
- The terrain around the Milchbuck mouths is up to a few decimetres higher on the street side; buildings stand at `heightAt`
  of their centre, none lies in the apron (checked in Task 3).
