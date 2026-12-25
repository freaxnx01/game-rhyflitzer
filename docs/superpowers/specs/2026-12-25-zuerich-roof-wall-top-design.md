# Zürich: walls reach the baked roof, no slot under it (#2659)

## Problem

The patrol kind `roof` reports two houses whose roof stands 3.9 m and 2.5 m above the top of the walls
(`zuerich:roof:284661601` at x 133 z 16, `zuerich:roof:64260375` at x 180 z -105, tile `15_7`). The shots are chase-camera
views and do not show the roofs.

## Verdict: a real defect (not a false positive)

Measured in node over the shipped tile `poc/webgpu-zuerich/data/tiles/15_7.json`, with the page's own decoder
(`roofMeshPositions`, `roofMeshWallTop` in `js/zuerich-roof-mesh.js`, eaves = 0). The check
(`zuerich-patrol-checks.js:847`, `checkRoof`) computes `gap = house.roofBase - house.wallTop`; `zuerich-buildings.js:428-429`
sets `roofBase = lowestY(roof geometry)` and `wallTop = lowestTop(walls)` (the lowest top of any wall column).

| House | roof lowest point | lowest wall top | gap |
|---|---|---|---|
| 284661601 (Spiegelgasse 7) | 3.9 m | 0 | 3.9 (= patrol value) |
| 64260375 (Froschaugasse 1-7) | 2.5 m | 0 | 2.5 (= patrol value) |

Both numbers reproduce the patrol's values exactly. The gap is geometry, not an artefact of the check:

- 284661601, edge 4 (`ring[4]` to `ring[5]`, 4.7 m): the baked `rm.w` has **no entry** for it, so `roofMeshWallTop` returns `null`
  and the wall is drawn level at the eaves, while the roof's boundary runs 3.9 m above it. A 4.7 m x 3.9 m open slot between
  wall and roof. Its neighbours end at the ring vertices at y 0 instead of 3.9.
- 64260375, edges 2 and 3: wall 2 slopes from 2.5 m at `ring[2]` down to **0 at `ring[3]`**, a vertex the roof mesh does not
  contain (it lies on the straight roof edge between two nodes at 2.5 m). Edge 3 spikes `0 -> 2.5 -> 0`.
  Corner vertices elsewhere sit at 0 next to a node at 2.5 m, 0.1 m away.

## Cause

`tools/roof-mesh.mjs` `meshOf` rounds every node to a decimetre around `ring[0]` and then lists, per ring edge, the mesh points
on it (`w`) with a **0.05 m** on-edge test and a **1e-6** corner merge (`onEdge`, `merged`). A rounded node can sit up to
~0.07 m off its ring vertex and misses the test; so the raised point is not recognised as the corner, the edge may get no `w`
entry at all, and a ring vertex that the roof boundary only passes over (collinear, not a mesh vertex) stays at 0. The page
(`roofMeshWallTop`) then takes the stored list literally: ring vertices listed at height 0, edges without `w` level at eaves.
All 36 of 26,052 shipped roof meshes with a gap > 0.3 m have this pattern; the patrol's 200 m radius found two of them.

Not #1661 (the roof shapes) and not #1904 (roof furniture): the roofs are as baked, the walls under them do not follow.

## Design (the rule, no per-house case)

**A wall rises to the roof surface that stands over it.** In `roofMeshWallTop` (pure, `js/zuerich-roof-mesh.js`), the top of
a wall at a ring vertex is `max(listed height, roof surface height at that point)`, and an edge without a `w` entry gets a
two-point top `[from, to]` at the roof height over its end points when either is above 0.05 m, else stays `null` (level).

- New pure helper `roofHeightAt(building, x, z)`: the height (eaves = 0) of the roof mesh at (x, z); the triangle that
  contains the point (or is nearest, within 0.5 m for the decimetre rounding and collapsed slivers; ties by the highest);
  `null` when no triangle is within 0.5 m (the walls then stay as baked).
- No data change: the shipped tiles and their baked `rm` stay byte-identical, so no re-bake and no `index.json` change. The
  bake tolerance in `tools/roof-mesh.mjs` is left alone (a re-bake needs the CGAL skeleton outside the repo); say so in the PR.

### Measured effect of the rule (prototype in node, all 26,052 meshed roofs)

- Gaps > 0.3 m: **36 -> 0** (both patrol houses included). A 0.3 m search slack leaves 2 open; 0.5 m closes all.
- 663 other houses get at least one wall-top point raised by more than 0.3 m (a corner where the roof surface stands over a
  wall top listed at 0). That closes small slits as well; it is the rule working, and it is why the PR shows before/after
  shots of 3 houses.

## Assumptions

- **A1** [high] Fix in the page decoder, not the bake. Rejected: re-baking all tiles. `tools/roof-mesh.mjs` needs the npm
  `straight-skeleton` (CGAL Wasm) outside the repo (`loadSkeleton`, line 347), and the tiles grow/change by megabytes; the
  decoder fix needs neither and covers every tile at once.
- **A2** [high] The `roof` patrol check stays unchanged: it reported a true defect (`zuerich-patrol-checks.js:847`).
- **A3** [med] Search slack 0.5 m. Rejected: 0.15 m / 0.3 m, which leave 6 / 2 of the 36 open in the prototype.
- **A4** [high] Zürich has no geometry fingerprint baseline for roofs: `tests/poc-zuerich-fingerprint.test.mjs` is the shared-page
  state fingerprint (pose, tiles, flags). If a Zürich test that records wall vertex counts or budgets fails because of the
  change, re-record it in the same PR; do not touch Hochrhein (`test_world_fingerprint.py`).

## Consequences

- Wall geometry changes for the 663 + 36 houses only; vertex counts do not grow (a level edge's two columns become two
  columns, an existing list keeps its points).
- Build cost: one `roofHeightAt` per ring vertex of a meshed roof, over its own triangles (about 10-40): negligible next to
  the roof decode already done per house.

## Acceptance

See the issue body.
