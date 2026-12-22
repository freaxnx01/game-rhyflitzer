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
| all roads, 10 % (as the smoke test samples) | 3999 | 3995 | 2 | 0.019 m |

`__mm.roadScan(4)` also finds no spot on the Südspange. So the terrain needs no change.

## Design

`grassOverRoad` collects its road and green meshes the way `rayHits` does: `MESH[role]`, plus `ERA.mesh[role]` while
`ERA.group.visible`. Roles, probe points, the 5 mm limit and the returned fields stay as they are.

## Approaches

1. **Add the visible time-layer meshes (picked).** One place, same rule as `rayHits`.
2. Rebuild `grassOverRoad` on `rolesTopAt`. Faster, but it changes a hook other tests use and also reads hidden meshes in 1952.
3. Call `roadScan` in the test. Loses the test's own probe points and limit.

## Non-goals

- Grass spots on other roads (#1270, #1274, #1292), `tests/road_scan_known.json`.
- `sinkCheck` (`game.js:7037`), which also reads `MESH` only.
- Markings of modern roads (in `ERA.group`, not in `marks`): `marksSeen` / `marksBelow` keep covering today's set.
