# Road heights baked from the exact terrain (#2246)

Enriched unattended (`/enrich --quick --headless`): the choices below are the agent's, not the maintainer's.

## Problem

The part 1 design (`2026-12-18-pipeline-bake-design.md`, G6) promises that the baked world matches the live build (`?nobake=1`)
within 1 cm. The roads do not. Measured in Node on `676e14eb`, `loadHochrheinNode` live against the committed bakes, all 3667 road ribbons
(231,336 edge heights), 208 rail lines, 41 boundaries and 10,308 discs:

| | full: worst | full: items > 1 cm | light: worst | light: items > 1 cm |
|---|---|---|---|---|
| terrain patches | 0.50 cm | 0 | 0.50 cm | 0 |
| road ribbons | **49.05 cm** | 10 | 7.73 cm | 10 |
| rail lines | 11.23 cm | 21 | 11.59 cm | 19 |
| marking runs | 48.88 cm | 7 | 7.50 cm | 5 |
| discs | 1.19 cm | 17 | 2.37 cm | 22 |
| boundaries | 0.49 cm | 0 | 0.48 cm | 0 |

The issue's 44 runs and 7.5 cm predate later world changes. The worst spots in the full profile: Ankengasse (way 25858953) at
(-3385, 793), 49 cm; Fricktalstrasse (175813492) at (-1536, 434), 7.7 cm; way 967940892 at (-2198, 153), 2.4 cm.

## Cause

The rounded terrain is fine: never more than 0.5 cm off. `ribbonLift` (`world.js:1763`) amplifies it. It raises a road quad over ground that
stands through it, but first tests six points inside the quad and runs the full lattice only if one of them stands more than
`PROBE` = 0.1 mm over the strip. Half a centimetre of rounding flips that test, and the whole lift appears or disappears.

At the Ankengasse, quad 3: the test reads 0.133 mm live (lattice runs, lift 0.49 m) and 0.000 mm baked (no lift). The ground stands
0.45 m over the unlifted strip on both terrains, so the live road is right and the shipped one lies under the ground there.

`pipeline/bake_roads.mjs` computes the road heights on the **decoded, rounded** terrain bake. That is against the part 1 design's own rule C3
("the bake runs the live code on full-precision values end to end, only the output is quantised").

## Approaches

1. **Bake the road file from the live terrain (chosen).** `bakeRoads` uses one live world for every section. Ribbon, rail and boundary heights
   are stored as float32 already, so they equal the live build. Checked in Node: ribbons, rails and boundaries 0.00 cm, markings below their
   0.5 cm rounding, discs 0.50 cm. No game code changes, same file size, same load time.
2. **Finer terrain quantisation** (the issue's suggestion). Rejected: the flip needs only a tenth of a millimetre, so a finer step makes it rarer,
   not impossible, and it costs download size.
3. **Remove the six-point test from `ribbonLift`.** Rejected here: it changes the live world wherever the test misses ground today, and
   costs load time on every live-built strip. It is a real defect of its own, see "Not in scope".
4. **Document the bound.** Rejected: 49 cm with the road under the ground is a visible defect.

## Design

- `bakeRoads(profile)` loads `loadHochrheinNode({ fitN, roads: true })` once and takes ribbons, rails, bounds, marks and discs from it.
- The file is still keyed to the terrain bake. `bakeRoads` throws if the committed terrain bake's key is not the live key (today
  `loadHochrheinNode({ baked: true })` does that).
- `ROAD_BAKE_VERSION` stays 3: format and road code are unchanged, and the drift test compares values.
- Both `data/bake_hochrhein_*_roads.bin` are rebuilt. The terrain, fine, field and ground bakes are untouched.
- New Node gate: the committed road bakes against an independent live build, every section, both profiles, within 1 cm.
- Tests that took "live roads on baked terrain" as the reference now take `?nobake=1`, which is what G6 is about.

## Not in scope

- **`ribbonLift`'s six-point test misses ground.** Example: Fricktalstrasse quad 5, where the lattice would find 16.8 cm but the test reads 0.
  Follow-up issue, possibly related to #1270.
- **Streams in the light ground bake.** `bake_ground.mjs:67` runs the same lift on the baked terrain, so it likely has the same effect. Not measured.
- A road that falls back to a live build in the browser because its sample count changed still builds on the baked terrain.
