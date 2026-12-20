# Zürich: a building over a tube edge has its foot on the ground beside the tube (#2108)

## Problem

PR#2105 (#2072) lifts the wall foot of a building over a road tube to the tube's drawn top for the **whole** footprint
(`buildingPlan`: `foot = clipFoot(plinthBase(...), tubeTop)`, `zuerich-building-plan.js`; one `foot` per building, one `base` Y for
all wall columns in `wallGeometry`, `zuerich-buildings.js:53`). A building that stands only partly over the tube keeps that high
foot on its far side and floats over the terrain there.

**Measured** (node, shipped data of tile 8_2, `world.heightAt`, footprint samples every 1 m that lie outside every road-tube
corridor, gap = `plan.foot - heightAt`):

| building | height | foot | tube top | samples in / outside tube | max gap outside the tube |
|---|---|---|---|---|---|
| 108323690 | 26.5 m (glazed block) | 40.24 | 40.24 | 1 / 27 | **3.65 m** (x -332.7, z -1603.1) |
| 108323707 | 11 m | 40.47 | 40.47 | 19 / 30 | **3.88 m** (same corner) |
| 1538765 | 7.4 m | 39.91 | 39.91 | 41 / 92 | **4.78 m** (x -370.6, z -1580.3) |
| 108323738 | 2.9 m | 40.84 | 40.33 | 27 / 10 | 0.00 m |

So the gap is 3.7 to 4.8 m, more than the 1 to 2 m seen by eye and the 3.5 m #2072 estimated (A4 there: "accepted").

## Design

A wall foot per wall vertex instead of one per building: over the tube corridor the tube top, everywhere else the building's
ordinary plinth.

`zuerich-over-tube.js` (pure):

- `tubeTopAt(x, z, ground, tunnels)`: the drawn top of the road tube at one point (`floor + ceilingAt(tube, floor, ground(x, z))`, as
  `tubeTopUnder` computes it per sample), or `null` outside every road-tube corridor. `tubeTopUnder` is rebuilt on it (same result).
- `footAtOf(plinth, ground, tunnels)` returns `(x, z) => clipFoot(plinth, tubeTopAt(x, z, ground, tunnels))`, or a constant function
  for a view without a tunnel index.
- `wallColumns(top, overTube, step)`: the top points of one wall edge (`topOf(from, to)`: `{ x, z, y }`), refined to a point at most
  `step` m apart (linear `y` between two neighbours) when `overTube` is true, else returned unchanged.

`buildingPlan` (`tubeTop` stays, so `plan.foot` and every existing test keep their meaning: the highest foot of the building):

- `plan.plinth = plinthBase(...)` (unclipped), `plan.footAt` = `footAtOf(plinth, ground, tunnels)` (new option `tunnels`, default
  null, next to `tubeTop`), `plan.walls[i].overTube` = true when a sample of edge `i` (`wallHigh` step, `WALL_STEP` = 1 m) lies in a
  road-tube corridor.

`wallGeometry` takes `footAt` instead of `base`: each column's bottom vertex is `(x, footAt(x, z), z)`, the `uv` v is
`footAt - ground`, and an edge with `overTube` goes through `wallColumns(..., WALL_STEP)`. Edges that never touch a corridor keep
their two columns: no extra vertices for the other 99 % of the city. The foot of a house on piles is a constant, as before.

Patrol: `houses[]` entries gain `footAt`; `checkHouseInTube` compares `footAt(x, z)` with `tubeTopAt(x, z)` at the over-tube footprint
samples when `house.footAt` exists, else `house.foot` against `tubeTopUnder` as today.

## Assumptions

- **A1** [high] Per-vertex foot with refined edges. Rejected: one foot per building (the current state, `zuerich-building-plan.js`
  `foot` line) and a gap-filler skirt (more geometry, a second material problem). #2072 A1 rejected the per-vertex clip for code
  size; this issue is the explicit follow-up that asks for it.
- **A2** [med] Outside the corridor the foot is the unclipped `plinthBase` (lowest ground under the footprint minus a margin,
  `zuerich-building-facts.js:54`), not the local ground. The gap to the ground is then at most 0 by construction, which is what the
  test asserts (0.3 m allowed). Rejected: local-ground foot (changes every wall's `uv` rows and the facade rows for a 1 m gain).
- **A3** [med] "Drawn ground outside the tube" = `view.heightAt` at samples outside every road-tube corridor: the terrain mesh is cut
  exactly along the corridor ring (`tubeShapes`, `zuerich-tunnels.js:340-351`), so beside it the mesh follows `heightAt`.
- **A4** [med] The wall's bottom edge steps from the tube top to the plinth over one 1 m column at the corridor edge. A sloped
  bottom edge there is hidden by the terrain on the outside and by the tube wall inside.
- **A5** [high] Only road tubes count (rail is not drawn, `zuerich-tunnels.js:19`), as in #2072 A5.

## Consequences

- Wall vertex count grows only for edges over a tube: the four 8_2 buildings plus any other house a tube passes under (the
  existing `allTiles_noFootInsideTube` loop lists them).
- The lower part of those walls on the far side reaches down again by up to 4.8 m, as the walls did before #2105 on that side.

## Acceptance criteria

See the issue body.
