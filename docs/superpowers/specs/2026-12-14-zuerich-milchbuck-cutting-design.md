# Zürich Milchbuck ramp cutting drawn as jagged terrain shards (#2073)

Scope: the two Milchbuck ramp portals in `poc/webgpu-zuerich/`. Not the sunken streets (#1989) and not the leftovers of PR#2035 (#2043), only what is still wrong at these two mouths.

## What the committed data says (probe over `data/portals.json` and the 4 m tile heights, 2026-12-14)

- The two mouths at the Milchbuck ramp are **portal 37** (`hill`, tunnel 60 end 1, origin (-470.1, -1483.8), floor 30.83, face 15.5 m in, front -1, one opening ±3.5 m) and **portal 44** (`open`, tunnel 68 end 0, origin (-453.5, -1470.4), floor 31.53, closing wall top 37.53). Tunnel 59 (Einfahrt) has no portal of its own since #1984; its ends are joins.
- Portal 37's cutting is 16.5 m deep (`face` 15.5 to `front` -1) with a flare of 0.5 m/m. Ground across the cutting (lat -12 .. +12):
  - at the face (d 15.5): 37.4 .. 38.3 m, i.e. 6.5 to 7.5 m over the apron;
  - half way (d 7.3): 31.2 .. 33.4 m;
  - at the front (d -1): 30.1 .. 31.3 m, level with the apron.
  So the ground climbs **about 6 m within 8 m** just in front of the head wall, beside the wing walls, on a 4 m height grid.
- Portal 44 is classed `open`: it gets no cutting ring, only a closing wall `OPEN_OVER` = 0.5 m over the ground (`top` 37.53, but the ground at the origin is 31.95 m).

## Hypotheses (not yet measured on screen)

A **render** is needed to confirm; the sandbox probe above only reads heights. Candidates, in the order the plan checks them:

1. **H1, slivers at the ring edge.** The terrain is cut along `portal.ring` (`shapesAt`, `drops: () => true`) out of 4 m triangles; the ground outside the ring still climbs 6 m, so the clip leaves thin triangles whose colours (brown, grey, green by the coarse colour rules) differ per vertex. Fix: a graded **batter** beside the wings, i.e. the ground just outside the ring is blended down towards the wing top so the slope is smooth, or the wing walls are extended up to the ground.
2. **H2, the black plate is portal 44's closing wall.** An `open` portal with a 5.4 m high wall standing at 31.5 m while the ground at the mouth is lower than the wall's `top` shows a black slab sticking out. Fix: `top` follows the ground the wall really stands on, or the wall is not drawn where the ground at the mouth is under the road.
3. **H3, the floating lamp** stands on a position that was valid before the cut: the lamp's base height comes from the tile ground, the cut lowered the ground. Fix: lamps inside a cutting ring (or its approach) are dropped, like trees (`TREE_KEEP_OUT_REACH`).

## Assumptions

Accept-low policy: on — the [low] items below were not reviewed by a human before dispatch.

- **A1** [low] "Rampe 59" means the Milchbuck ramp mouths at (-470, -1484) and (-453, -1470), portals 37 and 44. Rejected: tunnel 59's own start at (-452, -1472): it is a join since #1984 (`docs/superpowers/specs/2026-12-13-zuerich-shallow-tunnels-design.md:16-19`), so it has no head wall. The two portals 37 and 44 are the only ones within 20 m, which matches "zwei Portale mit Kopfwand".
- **A2** [low] The causes are H1 to H3 above, none confirmed on screen. Rejected: fixing before measuring. The plan's first task photographs the view and decides which hypothesis holds; a task for an unconfirmed hypothesis is dropped, not forced.
- **A3** [med] No re-tile and no change to `data/tiles`: the fix lives in `js/` (and `tools/portals.mjs` + a re-bake of `data/portals.json` if the portal shape changes). Rejected: a pipeline change, because the issue says the ground is right and only the cutting edge is rough (`js/zuerich-tunnels.js:337-351` cuts along the ring).
- **A4** [high] Verification is a headless photo of the view plus a pure test on the committed data; manual playtest of the browser build stays the gate, as for every `game-*` repo.

## Consequences

- A smoother batter changes the ground beside every hill portal, not only Milchbuck: 41 portals (`hill`) are affected; their screenshots will differ slightly.
- If `data/portals.json` is re-baked, `tests/poc-zuerich-portals-data.test.mjs` turns red until the bake is committed with the code.
