# Schulhausstrasse floats over Kirchgasse's fit (#2620): design

## Problem

At the Gemeindehaus Sisseln (car x 1722.2, z -442.1, facing SW) the debug ground grid shows red posts along the south edge
of the school's access road: the road edge stands up to 4.5 m over the drawn ground.

## Reproduction (GPU browser, main 362bb515)

`groundgap.js` `edgeGaps(1722.2, -442.1, 40, 0.5)` against `__mm.roadSurf/roadTop/terrainAt`:

| profile | near | mean | max | n |
|---|---|---|---|---|
| full  | 0.05 | 0.33 | 4.19 | 1003 |
| light | 0.04 | 0.35 | 3.90 | 1003 |

(User panel: near 0.03, mean 0.38, max 4.54, n 1015, a slightly different car spot.)

The 169 red edges (gap > 0.3 m) by nearest way:

- **142 on w220028626 Schulhausstrasse (service, w 4 m, profile ~19.6 m)**, its south edge, x 1682-1716: max 4.19, mean 1.92.
- 11 on w220028627 Schulhausstrasse and 16 on w1238808240 Friedweg near the junction at (1721.7, -434.1): max 0.48.

Cross-section at x 1684 (full):

| z | unfitted mesh | drawn ground | road top |
|---|---|---|---|
| -437 | 18.19 | 16.66 | 19.58 (Schulhausstrasse) |
| -439 | 17.75 | 15.71 | 19.59 (south edge) |
| -442 | 17.10 | 14.87 | |
| -446 | 16.20 | 14.78 | 14.83 (Kirchgasse north edge) |

The measured DEM (swissALTI3D, 8 m) there falls evenly from 18.8 at the Schulhausstrasse's south edge to 16.2 at
Kirchgasse's north edge: a slope, no terrace break and no wall in the data.

## Root cause

Kirchgasse (w220028623, w 5.5 m) climbs from 10.8 to 18.6 m about 9 m south of, and parallel to, the level
Schulhausstrasse service road. The #1152 road fit (`world.js` `roadFitAt`) gives every profiled road a flat band at its
profile out to `hw + FIT_MARGIN` (2.75 + 6.16 = 8.91 m for Kirchgasse, outer 11.88 m), and where two roads reach a point the
**lowest wins**. Kirchgasse's band and bank reach over the Schulhausstrasse's whole south half: 85 of its red edges lie in
Kirchgasse's flat band, 32 in its bank, 25 just beyond its reach (pulled down by the 4 m fit lattice's interpolation). So the
ground under the higher road is laid at Kirchgasse's profile (14.7 m) and the 19.6 m ribbon floats.

This is not a data or Weltbau fault: both profiles agree with the DEM within 1.5 m, neither way is a bridge or embankment,
and the bake reproduces the live build. It is the fit rule: the two carriageway edges are 6.05 m apart and each band wants
6.16 m of flat ground past its edge, so on the 4 m lattice the bands cannot both hold and lowest-wins hands the conflict to
the higher road.

## Options

1. **(Recommended) 1 m conflict cells with a nearer-edge split.** Where the fit leaves a road's own edge (carriageway + 1 m)
   more than 0.3 m under its profile because another road's band or bank took the point, the 16 m cell is drawn as a 1 m
   patch (CUT_N, the cut registry) instead of the 4 m fit patch. In it a new pure `splitFitAt` uses the 1 m margin
   (`fitMargin(16)`, 1.91 m) and, beyond every carriageway, lets the road whose carriageway edge is nearer win; on a
   carriageway and beyond every flat band it is lowest-wins as before. Result: both roads keep 1.9 m of flat ground past
   their edges and the 2.2 m between them is a steep bank (about 4.9 m over 2.2 m, reads as an embankment face).
   `roadFitAt` is unchanged, so every pinned rule (`#1152 two roads at different heights`, the #2488 ramp tests,
   `AlongTheRoadPastItsRamp_LowestWinsAsBefore`) keeps passing.
2. **Change `roadFitAt` itself (nearer edge wins between roads ≥ 4 m apart).** Smaller diff, but it changes the whole
   map, contradicts `AlongTheRoadPastItsRamp_LowestWinsAsBefore` / `PastTheRampsBand_LowestWinsAsBefore`, and on the 4 m
   lattice the step still interpolates over one cell: at 0.5 m past the edge the ground would be about 1.2 m low, still
   red. Rejected.
3. **A retaining-wall mesh between the two roads.** Matches a sunken lane, but there is no wall in OSM or the DEM, and it
   needs a new wall builder; out of proportion for one spot.

## Acceptance

- `edgeGaps` around the spot: no edge of w220028626 more than 0.3 m over the ground, on full and light.
- Kirchgasse is not buried: on its ribbon the ground stays at most 0.2 m over its road top (what ribbonLift covers).
- Conflict cells are rare: their count is logged in the PR (expected tens, not thousands); load time unchanged within noise.
- Bakes regenerated, data hashes refreshed, world fingerprints re-recorded.
