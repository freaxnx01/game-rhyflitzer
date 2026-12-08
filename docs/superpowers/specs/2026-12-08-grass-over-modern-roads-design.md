# Grass through modern roads: the grid's west edge and fine-ground bumps under the strip (#1270) — design

## Problem

Since PR#1269 the road-vs-ground scan (`__mm.roadScan`, `tests/test_road_scan.py`) also reads the 1952 time-layer
meshes, so roads flagged `modern` are scanned. The first scan found 9 spots where grass stands over a modern road. They
were parked in `tests/road_scan_known.json`; this issue removes them.

## Measured cause (main be5cbd6, swiftshader Chromium on agent-jobs, OSM world, 2026-12-08)

A probe read, at each spot, the drawn grass and road triangles (vertices included), `terrainH`, `profileWeight`,
`cutDepth` and the nearby roads. A fresh `roadScan(4)` (321,051 probes) was compared with the known list.

The 9 spots fall into three groups. None of the causes is specific to `modern` roads: modern roads were simply not
scanned before.

### A — 5 spots on the grid's west edge (x ≈ -4688)

`TGRID.x0` is **-4688.660**. The spots at -4688.6/425.9 (Schöneggstrasse, 0.50 m), -4686.0/258.0 (0.10 m),
-4687.8/-728.4 (Oberdorfweg, 0.06 m), -4688.3/-784.0 (0.04 m) and -4688.1/-1219.7 (Heidigrabenweg, 0.01 m) all lie in
column `i = 0`, in a 4 m fit cell (`FIT_CELLS`).

The grass triangle over -4688.1/425.9 has vertices `(-4688.661, 72.142)`, `(-4684.661, 70.448)`, `(-4684.661, 70.461)`.
`terrainH` just inside the edge (-4688.6) is **70.892**; just outside (-4689.1, cell -1) it is **72.146**. The edge
vertex is drawn at the *outside* height: 1.25 m over the fitted ground.

Why: `patchGeo` (`game.js:2423`) reads each vertex position back from a `PlaneGeometry`, whose positions are
**Float32**. At |x| ≈ 4688 a float32 step is ~0.5 mm, so the west-edge vertex lands a hair below `x0`. `terrainH`
(`game.js:795`) guards its patch lookup with `fx >= 0`; the vertex fails it and falls through to `meshH`, which outside
the grid returns `baseH` — the ground before the road fit. The road keeps its profile (71.52), so the 4 m triangle
from the high edge vertex to the fitted inner vertex stands over the road for the first 1–2 m.

The same happens on the other three borders (`fx <= nx`, `fz >= 0`, `fz <= nz`) and for 1 m patches (`CUT_CELLS`).
The four non-modern known spots on the same edge — Wolftürlistrasse -4687.6/9.7, Bahnhofstrasse -4686.6/102.7,
Alter Forstweg -4686.6/-1439.9 and (unnamed) -4688.6/4762.8 — have the same cause.

### B — 2 spots on the road strip over 1 m patches (Bahndammstrasse, A3 near Stein)

- -867.1/1236.3, Bahndammstrasse (residential, profiled): grass 23.709, road 23.697.
- -4012.2/493.1, A3 carriageway (motorway, profiled): the scan's worst probe in that cluster is now -4015.6/490.9,
  grass 9.117, road 9.050.

Both lie in 1 m patch cells (grass triangles 1 m on a side) where `profileWeight` is 0 at the spot and at every corner
of the drawn road triangle. There the road is the ground: `roadHeightFn` returns `yieldBaseH`, which in a patch cell is
`terrainH`. The road triangle's corners sit exactly **0.040 m** (the ribbon's `y`) over `terrainH`
(23.067/23.027, 23.654/23.614, 23.818/23.778 at the Bahndammstrasse). So `ribbonLift` (`world.js:1454`) lifted nothing.
A 0.25 m lattice over ±2 m around each spot finds the ground up to **0.020 m** (Bahndammstrasse) and **0.089 m** (A3)
over the drawn road.

Why: the ground in a 1 m patch bends every metre. `ribbonLift` first tests six points inside each 4 m quad
(`scan(4, 3, true)`) and runs its full lattice only when one of them finds the ground over the strip. Here the six
points miss the 1 m bumps between them. Even the full lattice (0.5 m across, 1 m along) is not aligned with the
patch's vertices, so it can miss a peak by a few cm.

### C — 2 spots already gone

-674.6/1073.2 and -582.5/1051.2 (unnamed A3 carriageways at the Stein decks) are not found by today's scan. #1277
(8be8b0a, "no cracks, buried roads or grass through the measured A3 decks") rebuilt that ground after the list was
written. They only need to be removed from the list.

## Design

### A — the grid's border belongs to the grid

Add a pure helper to `world.js`:

```js
// #1270: (x, z) as fractional grid coordinates, or null outside the grid. A point within GRID_EDGE_EPS m outside a
// border counts as on it: a Float32 vertex on the border can land half a millimetre outside.
export const GRID_EDGE_EPS = 1e-3;
export function gridFrac(G, x, z, eps = GRID_EDGE_EPS) { ... }   // { fx, fz } clamped into [0, nx] x [0, nz], or null
```

`terrainH`, `unfittedH` and `yieldBaseH` use it instead of their `fx >= 0 && fz >= 0 && fx <= G.nx && fz <= G.nz`
guard. `meshH` is unchanged: outside the grid its `baseH` matches the grid vertex at `x0` to the millimetre, and its
callers sample at float64 positions.

### B — `ribbonLift` also tests the ground's own vertices

The ground in a patch is piecewise linear, so its greatest rise over a planar triangle lies at one of its vertices or on
the triangle's edge. Testing the patch vertices that fall inside a quad makes the interior check exact.

`ribbonLift` gets an optional last parameter `nodes(x0, z0, x1, z1)`: it returns the ground's vertices (`[x, z]` pairs)
in that box. For each quad, the vertices inside the quad's drawn triangles are tested together with the six pre-scan
points; any excess there counts and also triggers the full lattice. Without `nodes` nothing changes.

`ribbonGeo` passes `nodes` only for strips laid on terrain (`onTerrain`). `game.js` supplies it as `groundNodes`: the
vertices of every `CUT_CELLS` (1 m, `CUT_N`) and `FIT_CELLS` (4 m, `FIT_N`) cell overlapping the box. Coarse 16 m cells
contribute none.

## Approaches considered

- **A: snap the vertex in `patchGeo`** (compute x, z from the lattice index in float64). Fixes the drawn patch, but
  `terrainH` would still return `baseH` for a float32 point a hair outside, so the car, the road strips and the tests
  read a different ground than the drawn one. Rejected for the guard in the height functions.
- **B: drop the six-point pre-scan** and always run the full lattice. More expensive on every quad in the region
  (~140,000), and still not aligned with the patch vertices. Rejected.
- **B: finer lattice (0.25 m)** in patch cells. Costs 8× the samples and still approximate. Rejected.
- **B: lower the patch under the road** instead of lifting the strip. Where `profileWeight` is 0 the road *is* the
  ground (#1247), so lowering the ground lowers the road with it. Rejected.

## Acceptance

- The 9 spots of #1270, plus the four west-edge spots of group A, are removed from `tests/road_scan_known.json`, and a
  scan on the branch reports none of them.
- At every group A spot, `terrainAt(x0 − 0.0005, z)` and `terrainAt(x0 + 0.0005, z)` differ by less than 0.01 m, and
  the drawn grass stands no more than 0.01 m over the drawn road.
- At the two group B spots the drawn grass stands no more than 0.01 m over the drawn road.
- `node --test tests/*.test.mjs` passes; `ribbonLift` and `gridFrac` have new unit tests.
- The load-cost guard `tests/test_road_profiles.py::test_cost_within_budget` stays green (#1189 tracks its CI flakiness).

## Out of scope

- **#1274**: on main the scan reports fresh spots that differ between runs and environments (40 fresh in this probe,
  2 in the nightly). That issue owns them. This one does not regenerate the list wholesale: it removes only the spots
  above.
- Coarse 16 m cells as `nodes` for `ribbonLift`.
