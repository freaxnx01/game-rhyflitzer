# Zürich road bed must not bank the lanes it does not treat (#2657)

Builds on #2656 (deck shadow in the same rule, `docs/superpowers/specs/2026-12-25-zuerich-road-bed-under-decks-design.md`).
Dispatch after #2656 has merged: both change `roadBedPoints` and re-bake `data/road-bed.json`.

## Problem

The patrol on main after PR#2641 (#1877) reports 14 findings in the narrow Niederdorf lanes (x 77…100, z −74…8):
`roadCrossfall` 0.13–0.27 m per m on seven lanes, `terrainOverRoad` 0.55–0.65 m, `sinking` 0.32–0.38 m. The lanes rise
sideways towards one house wall and the car leans hard.

## Root cause (measured in node over the committed tiles, main 2026-12-25)

**The road bed itself banks these lanes.** On the ground without the bed they lie level across; the bed tilts them.

`roadBedPoints` (`poc/webgpu-zuerich/js/zuerich-road-bed.js`) only lets a road claim grid points on the stretches where the
*raw* ground banks across it (`treatedSegments`, `ROAD_BED.hot` 0.12). A lane that lies level on its hill claims nothing.
So the grid points under its carriageway go to whichever **neighbouring** treated road is nearest: that road's strip
(its seat, taken along *its own* centre line) and its fade. In the Altstadt the lanes are 4–5 m wide and a few metres apart,
and they are steep along their length. A neighbour's seat changes fast along the neighbour, and its strip/fade is laid
across the level lane, so the neighbour's longitudinal grade turns into the lane's cross slope.

PR#2641 states "a road's own carriageway has the final say on its ground". That holds only for roads that are treated:
an untreated lane has no claim, so nothing protects its carriageway.

Crossfall per road (`checkRoadCrossfall` over `gradedHeightAt`, the page's triangulation):

| Road | Without bed | With committed bed | Who claims the lane's carriageway (within half width + 2 m) |
|---|---|---|---|
| 1061199623 | – | 0.19 | 75684683 (23 points), 50290646 (5) |
| 1067548671 | – | 0.15 | 75684683 (10) |
| 12292885 | – | 0.16 | 75684683 (44), 50290646 (4) |
| 332455391 | – | 0.27 | 39361060 (25), 64442901 (9), 50290646 (9) |
| 662090605 | – | 0.25 | 50290646 (6) |
| 50290646 | 0.15 | 0.13 | itself (raw bank, treated) |
| 64442901 | 0.13 | 0.25 | itself (30), 50290646 (1) |

None of the five lanes with the worst readings is treated (`hot` false); all five read clean without the bed.
Frame-wide, `roadCrossfall` gives 2,064 findings without the bed and 972 with it: the bed fixes many, but it also makes
new ones like these.

`terrainOverRoad` and `sinking` in the cluster come from the same lifted or tilted grid points beside and under the lanes:
the ribbon is laid along the lane's own centre line, while the ground at its edge belongs to the neighbour's terrace.

### #2658 shares the cause for three of its four findings

| Road | Without bed | With bed |
|---|---|---|
| 136617340 | – | 0.12 |
| 332455394 | – | 0.18 |
| 332455384 | 0.12 | 0.18 |
| 1363595322 | 0.11 | 0.11 (real slope, unchanged by the bed) |

### #2656's Lindenhof follow-ups partly share it

24978193 (– → 0.27) and 1098508350 (– → 0.19) are made by the bed too. 288152481, 544684289, 58658657 and 332455395 bank
0.24–0.56 on the raw ground: those are genuinely steep lanes the bed only partly levels, a different cause, not in scope.

## Prototype measurements (scratch harness, not committed)

All variants change only the rule and re-bake. Crossfall findings: frame / within 200 m of the start / Niederdorf box.
The #1877 data tests (`tests/poc-zuerich-road-bed-data.test.mjs`) were run against each bake.

The last column is the #1877 sweep depth at the issue's four `sinking` spots: a (91.5, -83), b (78.7, -68.8),
c (96.4, -32.2), d (97.9, -43.4).

| Variant | Findings | #1877 ten cells | Sinking a / b / c / d |
|---|---|---|---|
| no bed | 2064 / 26 / 3 | (8 of 10 over 0.25 m) | – |
| committed bed | 972 / 29 / 7 | green | 0.31 / 0.31 / 0.32 / 0.34 |
| A: every untreated stretch keeps its ground under its hold, and the nearest claim within its half width + 2 m wins without blending | 703 / 14 / 0 | 6,6 regresses (0.63 m) | – |
| F: such a lane only vetoes a neighbour's *fade* | 703 / 17 / 1 | 6,-17 regresses (1.39 m) | – |
| Q: bake once, then protect only the stretches the first bake banks over `THRESHOLDS.crossfall` where the raw ground does not (keep claims as in A); protection yields to a neighbour's own carriageway | 643 / 12 / 0 | only the stated residue -3,-23 regresses (0.48 m; the bound is 0.25 m) | 0.52 / 0.00 / 0.00 / 0.58 |
| R: as Q, but a protected stretch becomes *treated* (its own seat, strip and fade) instead of keeping raw ground | 700 / 19 / 1 (332455391 0.15) | 6,-17 regresses (0.45 m) | 0.51 / 0.00 / 0.00 / 0.00 |

**No variant met every gate yet.** Q is closest on crossfall. Its keep claims put a hard edge between kept raw ground
and a neighbour's terrace, and that edge is what deepens spots a and d. R has no hard edge (d goes to 0), but it loses
6,-17. Spot a sits on 332455391 where three treated neighbours meet. The design below combines Q's protection test with
a smooth edge. It still has to be proven against the gates; the plan's Task 2 gates do that.

Variant Q fixes all seven Niederdorf lanes and three of #2658's roads, and it cuts the frame-wide count by a third.
At -3,-23 it protects two samples of 27331148, a road that is itself treated (raw bank at 9 of its 12 samples there).
Protection padded into a treated road's own transition then holds raw ground against its neighbours' strips.

## Design: the rule, not the spot

Only the road-bed rule and the re-baked file change. No coordinates, road ids or per-place cases in the code.

1. **Two passes inside `roadBedPoints`.** Pass 1 is today's rule (with #2656's deck shadow). Then, for every drivable
   ground road the rule considers (same filter as today), sample its line every `ROAD_BED.sample` m. A sample is
   **banked by the bed** when the crossfall over the pass-1 graded ground (`gradedHeightAt(heightAt, lattice,
   pass1Points)`, measured like `treatedSegments`) is over `THRESHOLDS.crossfall` (0.1) and the crossfall over `heightAt`
   is not. The segments within `ROAD_BED.guardPad` (6 m) of such a sample are **protected**, if the sample lies in a run of
   banked samples at least `ROAD_BED.run` (4 m, two samples) long (added 2026-12-26: a one-sample bank at the start of
   service road 292550778 restored the hill beside 186044685 and sank the car 0.35 m at the #1877 cell 6,-17).
2. **No protection near a road's own treatment.** A segment of a road within `ROAD_BED.pad` of that road's own
   treated stretch is not protected. Its bank there is its own terrace's transition, and the treated road wins
   (the -3,-23 case).
3. **Pass 2 = pass 1 plus keep claims.** A protected segment claims the grid points within its half width +
   `ROAD_BED.hold` of its centre line. Under the carriageway (within half width + `ROAD_BED.guard`) the claim is the
   ground as it is (`y = heightAt`, move 0). Between there and the hold it fades from that ground back to whatever
   the other claims give, over the remaining `ROAD_BED.hold - guard` metres, so there is no hard edge (the cause of the
   deeper sinking spots a and d in variant Q). It records `half` and `keep`. Treated claims record `half` and `hold`
   as well.
4. **The own carriageway decides.** When the nearest claim is a keep claim and the point lies within its road's half
   width + `ROAD_BED.guard` (2 m, half a grid step), it is taken alone, unless the second claim lies within its own
   road's half width (another carriageway: then blend as today). In all other cases the blend is today's.
   Keep claims never count towards `maxMove`.
5. Constants are a starting point, as in PR#2641. Tune them against the measured gates below, and change a constant
   only for a failure you measured. Do not change any existing test to make it pass.
6. **Re-bake** `data/road-bed.json` with `tools/road-bed.mjs`. Two passes roughly double the bake time (about 3.5 min on
   agent-dev). Run it under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`.
7. **Fingerprints.** This is a mesh/ground change. `tests/test_world_fingerprint.py` covers Hochrhein only, and
   `tests/poc-zuerich-fingerprint.test.mjs` covers page state, so neither reads the Zürich ground. If any Zürich test
   records ground or geometry keys and they change, re-record them in the same PR.
8. **Patrol check.** Propose a kind `bedMadeBank` in the README Patrol table: a `roadCrossfall` finding whose road reads
   under the threshold on the bed-less ground. It names the bed as the cause.

## Acceptance

- None of the six Niederdorf roads (1061199623, 1067548671, 12292885, 332455391, 64442901, 662090605) gets a
  `roadCrossfall` finding over the committed bed. 50290646 is not one of them (corrected 2026-12-26): it banks 0.15 on the
  raw ground already (the table above, its T junction with 64442901), so the bed did not make its bank, and the bed's
  rule cannot level it; that is a raw-ground bank for #2684 or a note of its own.
- #2658's 136617340, 332455394 and 332455384 get none either. 1363595322 (0.11, real slope) may stay.
- Frame-wide `roadCrossfall` findings with the committed bed: no more than 972 (the count before this change).
- No road that reads clean without the bed and clean with today's bed reads banked with the new one.
- All existing `tests/poc-zuerich-road-bed*.test.mjs` tests stay green unchanged: the ten #1877 cells within
  `THRESHOLDS.sinking`, the -3,-23 residue bound, water and cutting tests.
- The four `sinking` spots of the issue, under the #1877 sweep (`deepest`), are within `THRESHOLDS.sinking`.
- `node --test tests/poc-zuerich-*.test.mjs` is green.
- Hochrhein code is untouched.
