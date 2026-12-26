# Zürich road bed treats a cutting road outside its cutting runs (#2684)

Builds on #1877 (road bed), #2654 (cutting floors), #2656 (deck shadow) and #2657 (two passes, keep claims).

## Problem

The control patrols after PR#2666 and PR#2670 still report, below the Urania garage helix:

| Fingerprint | Value | Where |
|---|---|---|
| `sinking:-4,-10`, `-4,-11`, `-4,-12`, `-5,-10` | 0.25-0.28 m (patrol), up to 0.72 m in a both-way node sweep | Oetenbachgasse 25614745 from the helix top down to Uraniastrasse |
| `roadCrossfall:25614745` | 0.41 | (-82.2, -257.0) |
| `terrainOverRoad:-79.9,-255.9` | 1.55 m | beside the same stretch |

## Root cause (measured on main a4bdd6bf, node, the bake's inputs; harness in the plan's Task 1)

**A road that owns a cutting gets no bed of its own along its whole length, so its neighbours' strips and fades take
over its carriageway on the stretches the cutting does not cover.**

`bedRoad` (`poc/webgpu-zuerich/js/zuerich-road-bed.js`, `!cuttingRoads.has(road.id)`) drops every road listed in
`data/cuttings.json` from the bed. Oetenbachgasse's only run, `25614745:1:0`, covers x -142 … -97.6 (the upper half).
On the lower 40 m (-93 … -77, -234 … -267) the road has no claim and no cutting floor, so the grid points under its
carriageway go to the nearest other road (a partial re-bake of the box (-200…0, -320…-100) reproduces the committed
`road-bed.json` byte for byte there, 1,277 points):

| Grid point | raw | committed bed | claimed by (distance, seat) |
|---|---|---|---|
| -88,-244 | 20.26 | 18.88 | Schipfe ramp 544684289 (1.2 m, 20.40) blended with garage access 58658650 (6.5 m, 16.70) |
| -84,-256 | 18.22 | – | 58658650 (4.3 m, 16.94) and 544684289 (8.3 m, 20.06): moved less than `least` |
| -80,-256 | 18.81 | 20.18 | Lindenhof lane 146545823 (5.7 m, 20.20) |
| -84,-264 | 17.03 | 17.61 | 58658650 (0.8 m, 16.91) / 146545823 (14.6 m, 19.49) |

The car's sinking findings there exist only with the bed (both-way sweep along every drivable road of the box, worst
corner per patrol cell): `-4,-10` 0.44 m, `-4,-11` 0.62 m, `-4,-12` 0.44 m (on Uraniastrasse 332455393 at the
Oetenbachgasse mouth), `-5,-10` 0.45 m; **0.00 on the bed-less ground at every one of them**.

### Prototype (scratch copy of the rule, same box)

Variant C: a cutting road is held only along its own runs; elsewhere it is an ordinary bed road (treated where the raw
ground banks across it, `ROAD_BED.hot`).

| | sinking -4,-10 | -4,-11 | -4,-12 | -5,-10 | crossfall 25614745 | box crossfall findings (bed-made) |
|---|---|---|---|---|---|---|
| committed bed | 0.44 | 0.62 | 0.44 | 0.45 | 0.41 | 11 (1) |
| variant C | – | 0.54 | – | 0.40 | 0.40 | 11 (1) |

Frame-wide (full two-pass bake of the variant, `checkRoadCrossfall` over every ground road, bed-made = clean on the
bed-less ground): **580 findings (60 bed-made) with the committed bed, 431 (50) with variant C.** 496 of the 520 cutting
roads have open stretches, 71 km of the 103 km of drivable cutting-road length; today none of it is bedded. With the
variant bake written in as `data/road-bed.json`, every frame gate of `tests/poc-zuerich-road-bed-data.test.mjs` passes
unchanged (11 of 11; the stale-bake test and the bed-less baseline skipped): the #1877 ten cells, the -3,-23 residue,
water, deck ends and helix piers, the #2657 level lanes and lane spots, the 972 bound and the `MADE_BY_BED_MAX` ratchet.

### What variant C does not fix (stated residue)

From -90 to -81 the Oetenbachgasse runs 5.4-5.5 m (centre to centre) beside the garage access 58658650, 1.0-3.4 m
lower; the two carriageways (half widths 2.6 and 2.0) leave 0.8 m between their edges. The 4 m lattice shares the grid
points between both, so no bed rule keeps both level: `roadCrossfall:25614745` stays 0.40 and `-4,-11` keeps 0.54 m
there. In reality a retaining wall stands between them. The cutting generator drops that wall on purpose
(`atAnotherRoad`: another carriageway within `CUTTING.rise` of the floor). A wall between parallel roads at different
levels is a new feature, not this rule fix; it is listed as a discovery in #2684.

`terrainOverRoad:-79.9,-255.9` lies on the same pair; re-measure it in the patrol after the fix.

## Design: the rule, not the spot

1. `roadBedPoints` gives a road in `cuttingRoads` its own claims like any bed road, **except on the stretches held by
   its own runs**: a segment of the road's sampled line is held when a sample of one of its runs (`cuttings` with
   `cutting.road === road.id`) lies within `ROAD_BED.cutHold` (3 m, the prototype's value) of either end of it (the
   runs are the road's own centre-line samples, 2 m apart).
   Held segments claim nothing, as today; the cutting floors of #2654 keep the ground there.
2. A road in `cuttingRoads` whose runs are not passed keeps today's whole-road hold. The bake always passes both
   (`tools/road-bed.mjs`), and the existing unit test `roadBedPoints_bridgeAreaFootwayCuttingRoad_leftAlone` pins this
   case.
3. Nothing else changes: `treatedSegments`, the two passes, keep claims, the deck shadow and the water rule apply to the
   open stretches as to any road.
4. Re-bake `data/road-bed.json`.

## Acceptance

- Unit: a cutting road with a run over half its length and a raw bank across the other half: the open half's strip is
  level across, the run's half is not moved; without `cuttings` the road is left alone as today.
- Frame, sweep as in the plan: `sinking` cells -4,-10 and -4,-12 at or under `THRESHOLDS.sinking` (0.25 m); -4,-11 and
  -5,-10 no deeper than with the committed bed.
- Every existing `tests/poc-zuerich-road-bed*.test.mjs` test green and unchanged: the #1877 ten cells, the -3,-23
  residue, the water and deck tests, the #2657 level lanes, the frame-wide crossfall bound (972) and the
  `MADE_BY_BED_MAX` ratchet (61; 60 on main).
- `node --test tests/poc-zuerich-*.test.mjs` green. Hochrhein untouched.

## Patrol check

Proposed kind **Einschnittstrasse ohne Bett** (`cuttingRoadUnbedded`): a `roadCrossfall` or `sinking` finding on a road
listed in `data/cuttings.json` at a point farther than `ROAD_BED.cutHold` from all of its runs. It names a cutting road's
open stretch as the cause. README *Planned kinds* table.
