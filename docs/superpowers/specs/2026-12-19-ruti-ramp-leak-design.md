# Rütistrasse rises above its limit under the A3 (#1774)

## Problem
`tests/test_road_underpass.py::test_rutistrasse_stays_level_under_the_a3` is red on main: `max(prof)` = 17.18 against a limit of 17.0 (`:168`). The limit stays.

## Reproduction (GPU browser, 2026-12-19, main c190c6a6)
`direnv exec . pipeline/.venv/bin/python -m pytest tests/test_road_underpass.py::test_rutistrasse_stays_level_under_the_a3 -q` fails with 17.18; the profile reads 15.66 (z 1112), then dips to **14.19** (z 1117) and jumps to **17.18** (z 1124), then settles at 16.0. The road ribbon (`roadOsm`) at z 1124 is 1.3 m above the drawn grass (15.88).

First bad commit, by `git bisect` over c6caf6bb..d8dfa376 plus direct runs: **c512aa6f** (#1328, PR#1347, 2026-12-03, "level the A3 decks over the Kaistenbergstrasse"). Its parent 2ad0e6f3 passes (profile 15.58 flat, then 16.0, max 16.61); c512aa6f gives 17.18196 and every later commit the same.

## Cause (measured)
At (x -876.5, z 1118), on the Rütistrasse (w31970306, t 47 of 49 m):

| | mesh | `fitCutRoads` | drawn terrain |
|---|---|---|---|
| 2ad0e6f3 | 17.22 | 0 | 15.94 (the cut floor, 16.02 at the bank) |
| c512aa6f / main | 17.22 | **-3.36** | **13.86** (3.4 m under the mesh, 2.2 m under the lowest cut floor there (16.02)) |

1. `matchTwinDecks` (`hochrhein-patchprep.js:288`, new in #1328) ramps the bank roads of the A3 twin pair, so w51688044 (start at x -885.1, z 1091.0) is now in `RAMPED` with its start ramping (`TWIN_MATCHED`: deck 51687867 end 1 -> road 51688044 21.13 -> 21.44).
2. `onRamp` (`hochrhein-patchprep.js:189`) judges a point only by the arc position `t` of the nearest point on that road, never by its distance. The Rütistrasse point is 28.3 m from w51688044, whose nearest point is its start (t 0), so `t <= DECK_LIFT.ramp + FIT.ramp` (40 + 16) holds.
3. `fitCutRoads` (`hochrhein-patchprep.js:190-195`): `all = gridQuery(FIT_GRID, ...)` returns every fitted road in the 32 m cell, w51688044 included although 28.3 m is beyond its `outer` 17.5. Because one of them "is on a ramp", `c = all` ("where a ramp reaches, every fitted road takes part") instead of only `CUT_FIT_ROADS`. The Rütistrasse's own fit (w31970306, `fit` -3.36, band hw 2.75 + margin, `outer` 11.8) now digs the terrain in full, though its ribbon yields to the drawn ground there (`profileWeight` 0).
4. The dug terrain (13.86 at z 1118-1119) climbs 1.7 m back to 15.78 by z 1121. `ribbonLift` (`world.js:1591`, called from `hochrhein-roadbuild.js:37`) lifts the ribbon quad by the most the ground rises over its drawn triangles, so the next ribbon station (z 1123.7, ribbon edge vertices 17.14 and 17.22) stands 1.3 m over the 15.88 grass. That is the 17.18, and the 14.19 dip is the dug road ahead of it.

## Fix
`onRamp` returns false for a point farther from the road than the road's own fit reach: `const n = nearestOnPolyline(f.pts, x, z); if (n.d > f.outer) return false;`. A ramp then reaches only the roads near its own fit, which is what its comment and the Blumenrainweg case (8 m beside the ramp) describe.

Checked in Node without a browser (`loadHochrheinNode({ fitN: 4 })`, 13 s): terrain at z 1108..1124 along the Rütistrasse goes from 13.87 (1118) to 16.02, and the whole run matches the 2ad0e6f3 floors (15.62 flat, 15.70 / 15.78 / 15.86 / 16.02 / 16.18 at 1114/1115/1116/1118/1120, 15.91 at 1122).

## Acceptance
- The failing test is green, limit 17.0 unchanged.
- A Node test pins `fitCutRoads` = 0 and terrain 15.5-16.5 at (-876.5, 1118).
- The committed bakes match the live build again.
- Other A3 deck tests stay green: `test_deck_seats_stay`, `test_rutistrasse_portal`, `test_kaistenberg_decks.py`.
