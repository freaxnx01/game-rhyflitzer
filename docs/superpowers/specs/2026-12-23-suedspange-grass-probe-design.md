# Südspange grass probe reads the time layer (#1253)

## Problem

`tests/test_suedspange.py::test_real_route_names_ground_and_underpass` is red on `main`: `__mm.grassOverRoad(100, 'Südspange')`
returns `done: 0`. Every other assertion before it passes. Reproduced on 77d78443, 2026-12-22,
[run 51196094042](https://github.com/freaxnx01/game-rhyflitzer/actions/runs/51196094042).

## Cause

A bug in the test hook, not in the game.

- All five Südspange pieces in `data/world_hochrhein.json` are `modern: true` since #1237 (#1150: hidden in 1952).
- `game.js:2932` builds a modern road under `ERA_COLLECT`, so it lands in `partsModern`, and `game.js:3656` makes that
  `ERA.mesh.roadOsm`, not `MESH.roadOsm`.
- `__mm.grassOverRoad` (`game.js:7040`) raycasts `MESH.*` only. Every ray misses the road, `probe` returns null
  (`game.js:7046`), `done` stays 0.
- #1269 fixed the same gap in `__mm.rayHits` (`game.js:7012`) and `rolesTopAt` (`game.js:7072`); `grassOverRoad` was left out.
- `test_standin_underpass` passes because its stand-in road has no `modern` flag.

## Measured with the time layer included

At the exact points `grassOverRoad` probes, on a GPU runner (77d78443,
[run 51197495369](https://github.com/freaxnx01/game-rhyflitzer/actions/runs/51197495369), heights from `__mm.indexTop`):

| Roads | probes | done | bad (> 5 mm) | worst |
|---|---|---|---|---|
| Südspange, 100 % | 66 | 66 | 0 | -0.035 m (grass below the road) |
| all roads, 10 % (the smoke test's sample, without its fixed `GRASS_SPOTS`) | 3999 | 3995 | 2 | 0.019 m |

`__mm.roadScan(4)` also finds no spot on the Südspange. So the terrain needs no change.

## Design

`grassOverRoad` collects its road and green meshes the way `rolesTopAt` does: `MESH[role]` plus `ERA.mesh[role]`,
whatever layer is shown. Roles, probe points, the 5 mm limit and the returned fields stay as they are.

## Approaches

1. **Always add the time-layer meshes (picked).** Same rule as `rolesTopAt`, so the result does not depend on the layer
   shown, and it is what was measured above.
2. Add them only while `ERA.group.visible`, as `rayHits` does. Flaky: the test stays on the main menu, where the tour runs
   (`attractWanted`, `game.js:11371`) and reaches a 1952 scene (`duck-1952`, `attract.js:18`) that hides the group.
3. Rebuild `grassOverRoad` on `rolesTopAt` itself. Faster, but a larger change to a hook other tests use.
4. Call `roadScan` in the test. Loses the test's own probe points and limit.

## Non-goals

- Grass spots on other roads (#1270, #1274, #1292), `tests/road_scan_known.json`.
- `sinkCheck` (`game.js:7037`), which also reads `MESH` only.
- Markings of modern roads: they are in `ERA.group`, not in `marks`, and stay unread.

## Side effects on the smoke test

`test_smoke.py::test_grass_and_fields_stay_below_the_road[osm]` (#1292, red on `main`) calls the same hook for all roads:

- It now also reaches modern roads: 1,383 of the sample's probes sit on them, where the MESH-only set found no road at all.
  One of them, Leimatt at -3747.1 / 945.1, has grass 0.0101 m over the road, just past the test's 0.01 m limit. #1292 has
  to deal with that spot too.
- Measured with the widened set (2026-12-22, [run 51197495369](https://github.com/freaxnx01/game-rhyflitzer/actions/runs/51197495369),
  era off, the same sample the smoke test takes): 3,999 probes, 3,995 done, 2 bad, worst 0.019 m — Leimatt and an unnamed
  non-modern road at -2183.0 / -536.6, 1.9 cm over. The test's nightly failure on `main` measures 6 bad and 0.258 m worst
  (#1292), so the widened scan leaves that test no redder, and whatever still fails it is #1292's to clear. The PR's test
  runs this unfiltered sample too and fences it at that state (`bad <= 2`, `worst < 0.03`), so the PR's `Tests` run
  demonstrates the widened scan over the full map; the smoke test itself stays #1292's — red on `main`, and a `game.js`
  diff does not select it, only the full run does.
- Points that found no road before now count the markings there, so `marksSeen` can rise. `marksBelow` can rise where a modern
  road lies over an older road's marking. Not measured.
