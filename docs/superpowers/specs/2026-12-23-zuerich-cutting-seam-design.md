# Zürich PoC: no steep seam pieces at the Milchbuck ramp (#2391)

Follow-up of #2123 (PR#2387) and #1989. Scope: `poc/webgpu-zuerich/` and its node tests.

## Intent

No drawn triangle in the ramp box (x -468..-428, z -1486..-1450) is steeper than 1:1, whatever its area (clip needles under
1e-4 m² aside), and the `test.todo` that names this issue becomes a real assertion.

## What is wrong, measured

Measured 2026-12-23 on `main` (9bbd2504) in node, terrain built as the page builds it. 28 pieces are steeper than 1:1, the steepest
1.170 m/m. **They do not lie behind the wall**, as the issue assumed (one touches the wall line). There are two causes:

1. **Open joints, 21 pieces.** `corridorShapes` cuts the terrain per 2 m sample step, with that step's own normal. Two neighbouring
   steps never have exactly the same direction (the samples are rounded to cm), so a wedge stays open at every joint. The terrain
   left in it stands inside the corridor. City-wide the joints turn 0.18° at the median, 14° at the 99th percentile, 75° at most.
2. **The lift tilts the ground across the road, 7 pieces.** `liftAt` lifts a grid point up to 4 m inside the wall line, so the
   bench behind the wall lies level. The same grid point also belongs to triangles that reach over the *far* carriageway edge, and
   the piece kept there (lat -3.5 to -3.9) lies on the tilted plane. One of the 7 is the mirror case at the first sample: a point
   0.4 m off the centre line is not lifted, although its triangle reaches the bench.

## Approaches

All measured over the 115 tiles with a cutting. "Steep" counts triangles over 1:1 and 1e-4 m² near a cutting, city-wide.

| Approach | Ramp box | Steep | Cracks over 2 cm | Verdict |
|---|---|---|---|---|
| `main` | 28 | 23421 | 0 | |
| Mitred outline only | 7 | 13297 | 0 | needed, not enough |
| Mitred + lift tapering across the corridor (0.2 to 0.5 m/m) | 68, 68, 68, 0 | 7242 to 17619 | not measured | 0.5 clears the box, but the bench sags 0.32 m at the median wall |
| Mitred + lift decided per triangle | 0 | 2659 | 1214, up to 9.4 m | neighbours disagree on their shared edge |
| **Mitred + lift decided per side of the corridor** | **0** (steepest 0.965) | **2739** | **0** | picked |

## Design

1. **One mitred outline.** A step's corners come from three lines offset from the whole centre line (`offsetPolyline`, as the
   collision ring already does): far carriageway edge, wall foot, back of the coping. The hole in the terrain, the paved floor, the
   wall and its coping all use them, so neighbouring steps share their corners. In a bend tighter than the corridor is wide a
   mitred quad folds over (8 triangles in 5 cuttings); that step keeps its square ends.
2. **The wedge answers like the corridor.** `floorAt`, `liftAt` and `groundAt` also answer in the wedge outside a joint, so the
   car's ground matches the floor drawn there. The two ends of a cutting answer nothing past their last sample, as today.
3. **Each side reads its own ground.** Grid points stay as they are. A point the clip adds to a triangle gets its height from the
   side it lies on: behind the wall the grid points inside the corridor count as lifted, across the road as not lifted. The height
   depends on the point and the corners it lies between only, so two triangles sharing an edge agree and no crack opens.

## Non-goals

- `data/cuttings.json` and `data/portals.json` are not rebaked. `CUTTING` keeps its values.
- The 2739 steep triangles that remain city-wide (real slopes, other causes).
- Hochrhein.

## Assumptions

- **A1** [high] The pieces are removed at their cause, not filtered by size. The issue asks for "whatever its area".
- **A2** [med] The fix applies to all 470 cuttings. Rejected: a rule for the Wasserwerkstrasse cutting only. Both causes sit in shared
  code (`zuerich-cuttings.js`, `corridorShapes` and `liftAt`), and the city-wide numbers improve with no crack.
- **A3** [med] Lift per side. Rejected: taper (the bench sags) and per triangle (cracks), see the table.
- **A4** [med] Folded steps keep square ends. Rejected: mitring them too, which turns 8 floor triangles face down.
- **A5** [med] The look is checked by a person on the GPU browser in the PR. Node measured the geometry; nothing was rendered.

## Consequences

- The drawn ground, floor and walls change at every bend of every cutting. The walls now meet at the joints.
- The car's ground changes inside the wedges: the floor or the bench instead of the bare terrain height.
- About 61,000 fewer terrain triangles over the 115 tiles (436,758 to 375,199 near cuttings).
- The clip does more work per cut point. Building the 115 tiles in node with the prototype's first version took 18 s against 14 s,
  measurement included; frame times were not measured.

## Verification so far

A throwaway prototype of this design passed all 1202 tests of the other `poc-zuerich*` node suites and the Milchbuck ramp, crest and
wing tests with the seam exception removed.
