# Zürich cutting wall that stops at a house keeps its height to the house (#2707)

Split from #2684 (the Urania helix leftovers). Fingerprint: `wallEndJump:-97.6,-229.2` (2.76 m per m).

## Problem

The Oetenbachgasse cutting `25614745:1:0` (`data/cuttings.json`) ends dead at (-97.56, -229.18), below the Urania helix
top. Its last sample's top is 24.35 against 30.19 one sample (1.9 m) before it: the wall falls from 7.0 m to 1.45 m over
the floor in one step, and the lifted bench behind it falls with it. `checkWallEndJump` reads 2.76 m per m (threshold 2).

## Root cause (measured on main a4bdd6bf, node, the bake's own inputs)

`cuttingsOnSide` (`poc/webgpu-zuerich/js/zuerich-cuttings.js:186-216`) ends a run where the next sample is dropped. The
next five samples of this side (-96.2 … -91.6, bank still 4.0-6.0 m) are dropped by `atAHouse`: the wall line runs into
a house footprint. The run's own last sample is an `edge`, and an edge always takes the ground at the wall foot
(`round2(Math.max(floors[i], edge ? grounds[...] : tops[i]))`, line ~212). That is right for a free end, where `reach`
has added one low sample past the run for the wall to fall onto. At a dead end there is no such sample: the run's last
real sample (bank 5.9 m) is turned into the ground, so the wall drops a full storey in 2 m, right in front of the house.

Frame-wide (all 316 dead ends of the committed `cuttings.json`, rebuild byte-equal to the committed file):

| What stopped the run | dead ends | `wallEndJump` findings |
|---|---|---|
| road ends (`roadEnd`) | 128 | 16 |
| another road at floor level (`road`) | 136 | 12 |
| house (`house`) | 22 | **4** (Oetenbachgasse among them) |
| tunnel (`tube`) | 20 | 3 |
| unclassified | 10 | 2 |

All 37 findings share the shape: end sample's top within 0-2 m of the floor, the next sample's top 5-11 m over it.

## Scope: house ends only

Road ends, side roads and tubes keep their plain dead end. That behaviour is pinned by existing tests
(`buildCuttings_roadInSevenMetreTrench_cuttingOnBothSides`, `buildCuttings_runIn_freeEndsFadeIn_deadEndsStayPlain`,
`buildCuttings_waysEndToEnd_joinIntoOneCutting`), and changing them is a separate decision (see Consequences). No
existing test covers an end against a house.

## Design: the rule

A run whose end sample is followed (or preceded, at its start) by a sample dropped **because of a house** keeps its own
top on that edge sample: the house face carries the wall on, so the wall stands at full height up to it. Implemented in
`cuttingsOnSide`: remember per sample whether `atAHouse` dropped it, and treat an edge as "on the ground" only when it is
a `reach`-added free-end sample or the neighbour beyond it was not dropped by a house.

`free` stays as it is (a house end is still dead), so `fadeIn` leaves it plain, and `checkCuttingEnd` still skips it.

Re-bake `data/cuttings.json` (`node poc/webgpu-zuerich/tools/cuttings.mjs`). `tools/road-bed.mjs` reads only the floors,
half widths and sides of the cuttings (`cuttingFloors`), so `data/road-bed.json` should not change; the
`roadBedJson_isTheRebuildFromTheCommittedTiles` test proves it either way.

## Acceptance

- Unit: a one-sided 7 m bank with a house footprint at the wall line past x = 60: the run's last sample before the house
  has the plain top (7), not the ground; with no house there the same end stays as today.
- Frame: `checkWallEndJump` gives no finding at any dead end stopped by a house (4 today, `wallEndJump:-97.6,-229.2`
  among them); the frame-wide count drops from 37 to at most 33.
- Every existing `tests/poc-zuerich-cuttings*.test.mjs`, `tests/poc-zuerich-road-bed*.test.mjs` and
  `tests/poc-zuerich-patrol-checks.test.mjs` test stays green unchanged.

## Patrol check

`wallEndJump` (Mauerende springt) already covers it. Proposed refinement for the README Patrol table: the finding names
what stopped the run (`house`/`road`/`tube`/`roadEnd`), so the other 33 can be triaged by cause.
