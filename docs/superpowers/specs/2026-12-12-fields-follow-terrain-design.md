# Fields follow the terrain (#1943) — design

## Problem

Beside the Staffelweg at Flugplatz Schupfart the farm fields float over the ground, with a visible ledge to the road
(tester screenshots 2026-12-12, car at x -1011.3 z 4713.9 and x -1013.3 z 4707.4).

## Reproduction (GPU browser, main at 805858a9, `?season=green&advent=0`)

A line from each car position at right angles to the Staffelweg (direction `[0.97, 0.24]`), 1 m steps,
`__mm.rayHits` against `__mm.terrainAt`:

| point | road (`roadOsm` − terrain) | meadow (field 1742, pasture) − terrain |
|---|---|---|
| -1011.3 / 4713.9 | 0.45 – 0.52 m (normal, #227) | **1.65 / 1.67 / 1.74 / 1.57 / 1.39 / 1.48 / 1.57 / 1.48 / 1.38 / 1.27 / 1.16 / 1.09 m** at s = 5 … 16 m |
| -1013.3 / 4707.4 | 0.54 – 0.69 m | **1.08 / 1.58 / 1.41 / 1.20 / 1.00 m** at s = 7 … 11 m |
| -1000 / 4694 | 0.25 – 0.45 m | **1.53 / 1.38 / 1.22 / 1.10 / 1.14 m** at s = 6 … 10 m |

The west side of the road is plain grass (no field on the line): its step there is the terrain itself.

## Cause

1. `game.js:1144` `FIELD_EDGE = 48`: each parcel is cut into triangles up to 48 m long
   (`game.js:1151`, `subdivideTris`, `world.js:1091`), and their corners are laid on `terrainH` (`game.js:1154`).
2. A 48 m triangle cannot follow the terrain under it. The drawn terrain is the 16 m mesh, plus 4 m fit cells beside every
   profiled road (#1152, `buildFit`, `game.js:1029-1048`) and 1 m cut cells. Beside the Staffelweg the fit lowers the ground
   by 0.97 m (`__mm.gradeAt`: terrain 260.26, mesh 261.23 at s = 0; 259.39 vs 260.48 at s = 16): a trough under a flat
   48 m triangle, so the triangle hangs over it (chord sag).
3. `meshLift` (`world.js:1576`) then raises all three corners of a triangle by the worst terrain point that pokes through
   it. Field 1742: worst lift **1.65 m** at (-998.6, 4698.3).

It is not local. Over all 4188 parcels (28.9 km²) **36.6 %** of the field area floats more than 0.3 m and **14.7 %**
more than 0.6 m (worst lift 5.7 m, field 3959). On the bare 16 m mesh (fit and cuts ignored) it is still 32.6 % / 11.8 %:
the comment at `game.js:1142` ("worst lift of 0.16 m") no longer holds for the measured terrain.

**Not involved:** the road landing (#1868, PR#1883) and the plane work (#1430, #1677) never touch `fieldMeshes`. The runway
ends at `RUNWAY.b` (-1014.3, 4556.7), 157 m south (`plane.js:15`); the Staffelweg is not flattened.

## Design

Refine the field triangles where they do not follow the ground, before the lift.

- New pure function in `world.js`: `refineDraped(pts, tris, hAt, tol, minEdge, step)`. Repeatedly: for each triangle not
  yet accepted, with its corners on `hAt`, sample a lattice ≤ `step` m apart and find the worst `|hAt − plane|`
  (early exit once over `tol`). Over `tol` and the longest edge longer than `minEdge` → that edge is marked. Every triangle
  with a marked edge is split at it (shared midpoints, so neighbours split the same edge at the same vertex: no
  T-junctions). Children are checked in the next pass; accepted triangles are not checked again. Winding is kept.
- `fieldMeshes` (`game.js:1145`): after `subdivideTris` and the depot cut, `refineDraped(pts, tris, terrainH, 0.3, 8, 4)`,
  then the heights and `meshLift` as today (the lift stays the guarantee that no grass shows through).
- `counts.ms` (build time of the field meshes) is added to `window.__mm.counts[countsKey]`.

Measured with exactly this rule in the GPU browser (prototype, not committed):

| | today | tol 0.3, min edge 8, step 4 |
|---|---|---|
| field triangles | 360,995 | 830,767 |
| area floating > 0.3 m | 36.6 % | 7.1 % |
| area floating > 0.6 m | 14.7 % | 0.30 % |
| Staffelweg lines, worst float | 1.74 m | 0.52 m |
| extra build time (probe, through `__mm.terrainAt`) | – | ~9 s |

Rejected:

- Smaller `FIELD_EDGE` everywhere: 8 m gives 4.1 M triangles and still 2.9 m worst lift.
- Tighter tolerance (0.2 / 4 m): the page ran out of memory; 0.25 / 6 m gives 1.03 M triangles and the same 0.52 m at the
  Staffelweg (the rest is the lift of an 8 m triangle over a fold).
- Drape on the terrain's own grid (clip parcels to 16/4/1 m cells): exact, but over 1 M triangles and much more code.
- Cap the lift: the terrain then shows through the fields as grass patches — what `meshLift` was added against (#506).

## Acceptance criteria

- At the three Staffelweg lines above, meadow − terrain ≤ 0.6 m everywhere a field is hit (today up to 1.74 m).
- `counts.fields.tris` < 1,000,000 (was < 400,000 in `tests/test_fields.py`); the other assertions there unchanged.
- No field over a road: the Geuerenstrasse ray in `test_fields.py` (`rayHits(280, 418.2)`) still hits no field or meadow.
- `node --test tests/world.test.mjs` green, with new `refineDraped` tests.
- World fingerprint re-recorded: only the field/meadow role meshes change (hochrhein, hochrhein-era, hochrhein-future);
  every `point/` and `row/` key and every other `geo/` key identical; `hand` and `ehrendingen` (no fields) unchanged.
- CHANGELOG entry (German, with `  - en:`).

## Assumptions

- **A1** [high] Fixed for all fields, not only at Schupfart.
  Rejected: a local fix beside the Staffelweg. 36.6 % of all field area floats > 0.3 m from the same rule
  (`game.js:1144-1154`).
- **A2** [high] Not caused by #1868 / PR#1883 or the runway work. `fieldMeshes` is unchanged by them; the runway ends
  157 m away (`plane.js:15`); the ground there is the #1152 fit (`game.js:1029-1048`).
- **A3** [med] Tolerance 0.3 m, min edge 8 m, lattice 4 m.
  Rejected: 0.25/6 (1.03 M triangles, no gain at the Staffelweg), 0.2/4 (out of memory). Measured above.
- **A4** [med] The field triangle budget in `tests/test_fields.py:35` goes from 400 k to 1 M (measured 830,767).
  Rejected: keeping 400 k — no tolerance that fits it fixes the floating (today's 361 k already uses most of it).
- **A5** [med] A few seconds more world build are accepted (~9 s in the probe, which went through the `__mm` facade; the
  PR reports the real `counts.fields.ms` before and after).
  Rejected: building the fields in a worker — a separate change.
- **A6** [high] The world fingerprint baselines are re-recorded in this PR (outside phase 1 of #1802), with the check that
  only the field/meadow meshes changed. Not "only near Schupfart": the field meshes are merged per role
  (`game.js:1091`, `mergeRole` `game.js:3267`), so every field changes one and the same digest keys.

## Consequences

- About 470 k more triangles on the GPU (scene ~6.5 M, debug panel): +7 %.
- Fields over hills follow the ground more closely; field edges along roads sit lower. The 1952 strips (`eraFields`)
  use the same builder and change the same way.
- Up to 0.5 m float remains where an 8 m triangle spans a fold (0.3 % of field area over 0.6 m).
- The stale comment at `game.js:1139-1143` is rewritten with the new numbers.
