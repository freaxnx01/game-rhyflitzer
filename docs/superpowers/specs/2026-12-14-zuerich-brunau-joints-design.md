# Zürich Brunau deck joints meet at one height (#2055)

## Problem

#2034 (#1789) put every Brunau deck on its own height, with no step over 1.0 m inside a deck. At the joints between decks the heights still differ. Measured on the committed tiles (`poc/webgpu-zuerich/data/tiles/*.json`, `bridges.pieces[].prof`), all pieces inside the Brunau box (x -2000..-1500, z 2780..3360), ends within 4 m of each other:

| Joint at | Piece | End height | Neighbours |
|---|---|---|---|
| (-1907.8, 3142.7) | 137881933 | 42.12 | 78508613 and 438296341 at 44.33 (**dy 2.21**) |
| (-1877.5, 3105.8) | 38687027 | 49.36 | 179321707 and 137477233 at 48.75 (dy 0.61, within 1.0) |

Every other joint is exactly equal. So the one defect is 137881933's start.

## Cause

`road.tlm` of 137881933 starts at t = 88 m (`[[88,42.12],...]`): the first 88 m match no swissTLM3D axis. `measuredEnd` (`js/zuerich-bridges.js:100`) reads `profileY(tlm, 0)`, which clamps to the first sample, 42.12. The deck therefore starts flat at 42.12 over its unmeasured 88 m, while its neighbours, which do have measured ends there, sit at 44.33. A piece **without** any tlm already takes its joint neighbour's height (`jointHeight`); a piece **with** a tlm that has an unmeasured end stretch does not.

## Design

In `bridgePieces` (`js/zuerich-bridges.js`), before the pieces are finished: for each piece with a `tlm`, if an end's unmeasured stretch is longer than `UNMEASURED_END = 4` m (first sample t > 4, or last sample t < core - 4) and that end is a joint with at least one other piece whose own tlm measures that end (first/last sample within 4 m of it), pin that end: prepend `[0, y]` (or append `[core, y]`) to the piece's tlm, where `y` is the mean of the neighbours' measured end heights. The profile then ramps linearly over the unmeasured stretch to the first measured sample. An end with no measured neighbour keeps today's behaviour. The pinned end is a joint end, so `endOf` leaves it as a joint (no bank seat).

The slope over the stretch must stay at most 1 m per m (`MAX_RISE`); with 2.2 m over 88 m it is 2.5 %. If a pin would exceed it, the end keeps its measured height (no pin).

The committed tiles bake `prof`, so they are re-baked with `tools/rebridge-tiles.mjs --before-bridges <copy of the old bridges.js>` (the tool already supports a patch that changes how decks resolve).

## Test

A node test measures the joints, not only the steps within a deck: every pair of bridge-piece ends in the Brunau box within 4 m of each other differs by at most 1.0 m, over the committed tiles.

## Assumptions

- **A1** [high] The neighbour's measured end wins over the unmeasured piece's extrapolated flat height. Rejected: lowering the two neighbours to 42.12, because they carry measured TLM heights at that joint and 137881933 has none (`road.tlm` starts at t=88 in `data/tiles/5_11.json`).
- **A2** [high] Fix in the PoC resolver `js/zuerich-bridges.js`, not in `pipeline/world_tlm.py`. Rejected: extending the tlm in the pipeline, because the neighbour's height at a joint is only known after matching, and `jointHeight` for piece-less decks already lives in the resolver (`js/zuerich-bridges.js:111-118`).
- **A3** [med] "Unmeasured end stretch" is anything over 4 m. Rejected: any gap, since the first sample sits at t = 2 on a normally measured end (`78508613` tlm starts `[0,...],[2,...]`).
- **A4** [med] Scope is the Brunau box only for the test. The fix applies to every tlm piece with the same defect; the rebake report lists any piece outside the box that changes. Rejected: restricting the code to the box, which would leave the same defect elsewhere.
- **A5** [med] The two flat pieces 14502407 and 358590988 named in the issue (no TLM data, follow the joint height) are not touched. They are outside the Brunau box; the issue treats their 1.5 m rise to 73 m as a side effect, not a defect to fix.

## Consequences

- Every other tlm piece in the frame with a long unmeasured end at a measured joint changes its baked profile; the rebake lists them.
- 137881933 now dips 2.2 m over its first 88 m, then climbs as before; that stretch was flat before.
