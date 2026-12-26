# Zürich road bed: a far neighbour's seat must not tilt a road's own carriageway (#2708)

Split from #2684. Builds on #1877, #2656 and #2657 (`docs/superpowers/specs/2026-12-25-zuerich-road-bed-level-lanes-design.md`).
Blocked by the #2684 fix (cutting roads' open stretches): both change `roadBedPoints` and re-bake `data/road-bed.json`,
and the prototype below interacts with it.

## Problem

`roadCrossfall:1098508350` (0.34) on the ground service road at the foot of the Urania helix (-123, -247) stays after
PR#2666 and PR#2670. On the bed-less ground the road lies level (0.00-0.07 across); the committed bed banks it
0.16-0.43 over 8 m. The car's `sinking:-5,-11` (0.31 m, node sweep) next to it is bed-made too (0.00 without the bed).

## Root cause (measured on main a4bdd6bf, node; partial re-bake of the box (-200…0, -320…-100) is byte-equal to the committed file)

**The 30 m blend between the two nearest claims (`pointsOf`, `ROAD_BED.blend`) mixes in a far road whose seat is metres
higher or lower, even at a point that lies on the nearest road's carriageway.**

The four grid points under 1098508350's carriageway:

| Grid point | raw | committed | nearest claim (distance, seat) | second claim (distance, seat) | keep claim |
|---|---|---|---|---|---|
| -124,-248 | 16.51 | 18.55 | 50005673 (4.2 m, 16.72) | helix top road 1098508352 (15.7 m, 22.66) | 1098508350 @ 1.1 m |
| -124,-244 | 16.17 | 19.25 | 50005673 (3.9 m, 16.74) | 1098508352 (11.8 m, 23.54) | 1098508350 @ 2.5 m |
| -128,-248 | 16.32 | 18.06 | 50005673 (0.3 m, 16.71) | 1098508352 (16.5 m, 22.58) | 1098508350 @ 5.1 m |
| -124,-252 | 16.93 | 18.03 | 50005673 (5.0 m, 16.70) | 1098508352 (19.7 m, 21.90) | 1098508350 @ 2.2 m |

At -124,-248 the share is 0.5 + (15.7 - 4.2)/60 = 0.69, so the point gets 0.69 x 16.72 + 0.31 x 22.66 = 18.56: two
metres over both the raw ground and the nearest seat, pulled by a road on the helix top 6 m higher. #2657 protects
1098508350 (it is bed-banked), but `keepShare` gives the keep claim no share because the nearest claim's carriageway plus
guard (2 + 4 m) reaches the point, and that nearest carriageway's own height is not what the blend writes there.

## Prototype (scratch copy of the rule, same box)

Variant B: when the nearest claim lies within its road's half width + 4 m (`ROAD_BED.guard`) and the second does not lie
within its own road's half width + 4 m, the nearest claim takes the point alone (share 1).

| | crossfall findings in the box (bed-made) | 1098508350 | sinking -5,-11 | -3,-10 | regressions |
|---|---|---|---|---|---|
| committed bed | 11 (1) | 0.34 | 0.31 | 0.48 | |
| B alone | 9 (0) | – | – | 0.35 | 25614745 0.41 → 0.62, 544684289 0.24 → 0.38, sinking -4,-12 0.44 → 0.69, -7,-7 0.41 → 0.62 |
| B on top of the #2684 fix | 10 (0) | – | – | 0.35 | 544684289 0.24 → 0.33, -7,-7 0.41 → 0.62 |

Frame-wide (full two-pass bake, crossfall findings / bed-made): committed 580 / 60; B alone **593 / 66** (over the
`MADE_BY_BED_MAX` ratchet of 61); #2684's variant C 431 / 50; C + B **438 / 53**. So B as it stands makes the frame
slightly worse than C alone, though it fixes the reported road.

**B is not finished.** It fixes the reported finding and removes every bed-made crossfall finding in the box, but where
two treated roads cross or run within a carriageway of each other (the Oetenbachgasse / Schipfe-ramp junction at -89,
-242; -7,-7 west of the Lindenhof), giving the point to the nearer road alone puts a seat step between neighbouring grid
points. The plan tunes it against gates, starting from B, the way #2657 did.

## Design: the rule, not the spot

1. In `pointsOf`, the blend is limited by the nearest road's carriageway: within `near.half + ROAD_BED.guard` of the
   nearest claim's centre line, the second claim counts only if the point also lies within its own carriageway + guard
   (two carriageways meet: blend as today). Elsewhere the blend is unchanged.
2. Tuning room, in this order, each change only for a measured failure: (a) a narrower zone (`near.half + guard / 2`);
   (b) fading the second claim's weight out over the zone instead of cutting it; (c) leaving the blend alone where the
   two seats differ by less than `ROAD_BED.least * blend / ROAD_BED.sample` (the step then stays under the threshold).
3. Re-bake `data/road-bed.json`.

## Acceptance

- Unit: a level lane between a near level street and a far road 6 m higher: the lane's carriageway grid points take the
  near street's seat (no point within the near carriageway + guard rises towards the far seat).
- Frame: `roadCrossfall:1098508350` gone; `sinking:-5,-11` within `THRESHOLDS.sinking`; frame-wide crossfall count and
  bed-made count no worse than after the #2684 fix (the `MADE_BY_BED_MAX` ratchet may be lowered to the new count).
- Every existing `tests/poc-zuerich-road-bed*.test.mjs` test green and unchanged.

## Patrol check

`bedMadeBank` (proposed by #2657, README *Planned kinds*) already names a bank the bed made. Proposed addition: its text
names the second claim's road when the blend moved the edge more than the nearest seat would have, so a far-neighbour
pull is told apart from a fade.
