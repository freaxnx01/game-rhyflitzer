# A knee wall where two cut arms join at a bend (#1681)

## Problem

`tests/test_underpass.py::test_no_open_cut_faces` (`:245`) has been red since 91ccd5ef (PR#1660, #388). It reports 29 unique open points, 0.32–1.44 m deep, at (4611–4613, 5584–5586), beside the Königsweg / trail junction at (4609.8, 5582). 91ccd5ef^ passes.

`__mm.openCutFaces` (`game.js:6137`) samples each arm's bounds every 0.5 m. A point is open where the cut lowers the ground by more than 0.3 m, the point is at least 1 m outside every road corridor, and no wall or slope piece covers it.

Since #388, the trail (road 3777) is its own uncapped cut arm, running 15.9 m from (4609.8, 5582) to the world edge at 1.2–1.9 m deep. At the junction the road bends 46°:

- **Königsweg:** its east wall run ends at its polyline end plus `PATCH_BLEED`, with the last piece centred at (4614.56, 5582.29). The run stops at z ≈ 5583.3.
- **Trail:** its outer (south-east) run only starts at t ≈ 2.0, first piece at (4610.09, 5586.57). Before that, `otherRoad` (`game.js:2740`) blocks it, because Königsweg's round end cap reaches 2.75 + 1 + 0.28 = 4.03 m.
- **Corner:** `runCorners` / `cornerPiece` (`world.js:528`) only handle acute corners, not the outside of this bend.

So no piece retains the bank between (4614.6, 5583.3) and (4610.8, 5585.9).

## Decision

Add one **knee piece**. In the trough-wall builder (`game.js` ~2741–2756), when two arms of different roads meet at a shared polyline end (within 0.1 m), close the gap between their run ends on the same outer side with a single `troughPiece` along the chord. A prototype added exactly one piece world-wide: at (4612.69, 5584.59), rot 2.53, length 4.64 m, with total walls going from 749 to 750. `openCutFaces` dropped to count 0, and 13 of 13 related tests passed.

## Approaches

1. **Knee piece across the chord between the two run ends.** *Chosen.*
2. Let a continuing road's end cap not block the run (a `joinCap` exception in `otherRoad`). Rejected: 2 open points remain, and the trail's first piece lands 3.52 m from Königsweg's end. That breaks `test_walls_follow_skewed_decks_and_leave_side_roads_open` (≥ 3.75 m).
3. Rebuild wall runs on joined polylines. Rejected: a large refactor, because the roads differ in width (5.5 m and 3 m).

## Guards (from the prototype; all needed)

Skip the knee when any of these holds:

- its centre is less than `UNDERPASS.margin` from a road edge;
- either end is less than `UNDERPASS.margin + WALL_SLACK − 0.02` from one;
- an existing wall already covers the chord midpoint.

The midpoint guard keeps it off the inner side of a bend and off straight way-splits. Without it the prototype added 26 pieces.

## Non-goals

No change to `world.js`, `otherRoad`, `runCorners`, or #388's caps and trail.
