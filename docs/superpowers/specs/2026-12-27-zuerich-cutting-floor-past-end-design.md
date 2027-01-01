# Zürich road bed: a cutting's floor stops at the run's end (#2726)

Builds on #1877 (road bed), #2654 (cutting floors), #2657 (keep pass) and #2684 (cutting roads bedded past their runs).

## Problem

The lower end of the Weinbergstrasse (road `4687956`) at Central ends in a crest at the crosswalk, with a wedge of road
beside the next lane (`https://rhyflitzer.ch/poc/webgpu-zuerich/?at=122.2,-590.1,1.361`).

## Root cause (measured on main 42f632b3, node, the committed tiles)

It is not the raw ground and not the wall. It is the **road bed**. Height along the centre line of `4687956`:

| z | -584 | -582 | -580 | -578 | -576 | -574 | -572 | -570 | -568 |
|---|---|---|---|---|---|---|---|---|---|
| without the bed | 19.43 | 19.30 | 19.18 | 19.05 | 18.93 | 18.81 | 18.69 | 18.59 | 18.49 |
| committed bed | 19.43 | 19.41 | **19.36** | **19.36** | **19.36** | 18.91 | 18.44 | 18.44 | 18.44 |
| with this fix | 19.43 | 19.30 | 19.18 | 19.05 | 18.93 | 18.71 | 18.44 | 18.44 | 18.44 |

19.36 m is the floor of the **second** sample of the wall's run `4687956:1:0` (z -582.84). The run ends at z -580.85.
`cuttingFloors` (`poc/webgpu-zuerich/js/zuerich-road-bed.js`) drops points past the run's end, but `pastTheEnds` is asked
per segment and only answers for the first and the last one. A point past the end is refused by the end segment and then
accepted by the next one: its projection is clamped to that segment's end, and the hold (half width 3.5 + 4 m) reaches
5.5 m past the run. The floor lies there as a flat step, then the ground falls 0.92 m within 4 m.

In the issue's own measure: from z -580 to -575 and from -575 to -570 main falls 0.22 m and 0.70 m, with the fix 0.36 m and
0.38 m.

Every run sampled every 2 m has this at both ends. At 1,220 run ends the road goes on past the wall; at 145 of them the
graded road is steeper than the bed-less ground by more than 0.1 per m within 12 m past the end.

## Approaches (prototyped with full two-pass bakes)

| | off the bed-less ground at Central | steep run ends (of 1,220) | made worse by > 0.05 | crossfall findings (bed-made) | side effect |
|---|---|---|---|---|---|
| main | 0.43 m | 145 | | 431 (50) | |
| A: no floor past the end, nothing else | up to 0.31 m too low | not counted on-road | | 432 (48) | at run `6067875:1:0` the neighbour's fade takes the road and lowers it 2.3 m |
| **B: no floor past the end, neighbours' fades stay out over the whole hold** | on it down to z -576 | **72** | 8 | **426 (46)** | fades now stay out 7.5 m past the end (main: 5.5 m), so at a few ends the drop to a lower neighbour is shorter and steeper |
| C: like B, but fades stay out only the 5.5 m of today | not profiled | 85 | 5 | 431 (48) | as on main |

**B is chosen**: the fewest steep ends and crossfall findings, and a rule that does not depend on the run's sampling. The
leaked points also kept neighbours' fades off the carriageway, and that part was right.

## Design: the rule, not the spot

1. Per run, a lattice point within the hold is judged by its **nearest** segment alone. If that segment says the point lies
   past the run's end, the point carries no floor (`y: null`).
2. Such a point still counts in `floors`, so no road's fade reaches it (`roadClaims`: `distance > hold && floors.has(key)`).
   A road's own strip still does.
3. `addFloorClaims` skips points without a floor: they keep the ground as loaded unless a road's strip claims them.
4. Where several runs reach one point, a floor beats a point past an end; between equals the nearer run decides, as today.
5. Re-bake `data/road-bed.json` (prototype: 645,760 points, 647,234 before; 2,792 points differ).

## Stated residue

- From z -575 to -568 the bed still lies up to 0.25 m under the bed-less ground: the crossing street's own bed levels the
  junction there. The street falls at most 0.14 m per m and never rises. This is a junction, not a crest.
- 8 of the 1,220 run ends get steeper than on main by more than 0.05 per m, against 101 that get flatter. The worst is
  `10621518:1:0` (0.07 to 0.39 per m, a drop of 1 m between 7 and 10 m past the end): the bed lies 1.5-2 m below the raw
  ground there, and the kept raw ground meets it at the end of the hold. The others: `134807808:1:0` 0.37, `15219744:-1:2`
  0.33, `1163566968:1:0` 0.86 (main 0.71), `1171706152:1:0` 0.13, `26396653:-1:0` 0.35, `31017798:1:0` 0.31,
  `38698216:1:0` 0.67 (main 0.60). Not part of this issue.
- 5 roads get a new crossfall finding, 10 lose theirs.

## Acceptance

- Unit: with runs sampled every 2 m, a grid point past the first or last sample keeps its ground.
- Frame: on the last piece of `4687956` down to the junction, the graded ground never rises, drops at most 0.18 m per m, and
  stays within 0.3 m of the bed-less ground (main: 0.43 m off).
- Every existing `tests/poc-zuerich-road-bed*.test.mjs` test green and unchanged, except that `MADE_BY_BED_MAX` tightens.
- `node --test tests/poc-zuerich-*.test.mjs` green. Hochrhein untouched.

## Patrol check

Proposed kind **Kuppe am Einschnittende** (`cuttingEndCrest`): within 10 m past a cutting run's end, along its road, the
graded ground is steeper than the bed-less ground by more than 0.1 per m. README *Planned kinds* table.
