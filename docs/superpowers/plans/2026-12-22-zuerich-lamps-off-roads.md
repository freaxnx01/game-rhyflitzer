# Zürich lamps off the road ribbon (#2057) Implementation Plan

**Goal:** `lampSpots` drops a spot standing inside any drivable road's ribbon; the patrol `lamp` check reports 0 on the fixture slice. **Spec:** `docs/superpowers/specs/2026-12-22-zuerich-lamps-off-roads-design.md`.
**Rules:** TDD (test red first, paste RED and GREEN), node tests `node --test tests/<file>` under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`. Do NOT touch `poc/webgpu-zuerich/js/main.js` or the F3 debug window (#2472, #2419 run there). No Playwright needed (pure geometry); WebGPU checks only under `PW_GPU_LOCAL_CHECKS=1`, not required here. Commit and push after each task; draft PR after Task 1.

### Task 1: Shared depth rule in geom, `checkLamp` uses it

**Files:** `poc/webgpu-zuerich/js/zuerich-geom.js`, `poc/webgpu-zuerich/js/zuerich-patrol-checks.js`, `tests/poc-zuerich-patrol-checks.test.mjs`

- [ ] Test first (add to the existing `checkLamp_*` block, ~line 888): import `lampDepth, LAMP_ON_ROAD, UNDRIVABLE` from geom; `lampDepth({x:50,z:2.5}, [straightRoad({w:6})])` is 0.5; a footway and a `bridge: true` road give `null`/no depth; the deeper of two roads wins; `LAMP_ON_ROAD === 0.3`. All existing `checkLamp_*` tests stay green unchanged.
- [ ] In `zuerich-geom.js` add `UNDRIVABLE` (move the set from `zuerich-patrol-checks.js:82`, same members), `LAMP_ON_ROAD = 0.3`, a private `distanceToPolyline` (move from patrol-checks:386, keep exported there only if something else imports it: grep first) and `export function lampDepth(spot, roads)` returning `{ depth, road }` or `null` (the loop body of `checkLamp`, lines 410-415). `checkLamp` calls it; `THRESHOLDS.lamp` becomes `LAMP_ON_ROAD`.

### Task 2: `lampSpots` drops spots on a ribbon

**Files:** `poc/webgpu-zuerich/js/zuerich-geom.js`, `tests/poc-zuerich-patrol-checks.test.mjs` (or a new `tests/poc-zuerich-lamps-off-roads.test.mjs`)

- [ ] Test first, RED: two crossing synthetic roads (`straightRoad` + a `secondary` crossing at x=50): `lampSpots(roads, 30)` today contains the spot at (50, 4.7); with the new third argument `nearRoads = () => roads` it does not, and every other spot is unchanged (same x/z, same order). Without the third argument the result equals today's (default `nearRoads` = the roads passed: for the same two roads this also drops it; so assert the unchanged case with a single road).
- [ ] Test first: a lamp over a `bridge` pseudo road (a `lampRoads` deck) is kept even when a ground road runs under it (A3); a `nearRoads` returning `[]` keeps all spots.
- [ ] Implement `lampSpots(roads, spacing = 30, nearRoads = () => roads)`: push a spot only if `(lampDepth(spot, nearRoads(spot.x, spot.z))?.depth ?? -Infinity) <= LAMP_ON_ROAD`, skipped (spot kept) when the source `road.bridge` is true. Extract the push into a small `keep(spot, road)` helper; keep functions under ~20 lines (split the walk if needed, no behaviour change).

### Task 3: Wire the tile build and the patrol scan

**Files:** `poc/webgpu-zuerich/js/zuerich-roads.js`, `poc/webgpu-zuerich/js/zuerich-tile-mesh.js`, `poc/webgpu-zuerich/js/zuerich-patrol-checks.js`, `tests/poc-zuerich-patrol-checks.test.mjs`, `tests/poc-zuerich-tile-mesh.test.mjs`

- [ ] Test first, RED (`poc-zuerich-patrol-checks.test.mjs`, near the lamps-stage test ~line 656, using `tiledWorld(ALL_FIXTURE_IDS)`): for every fixture tile, `lampSpots(lampRoads(tile.data.roads, tiled.bridges), LAMP_SPACING, (x, z) => tiled.roadsNear(x, z, 12))` yields spots with `checkLamp(spot, tiled.roadsNear(spot.x, spot.z, 12)) === null` for all (count of findings is 0 over the whole fixture; today 748). Assert total spot count > 2500 and `pickLampLights(allSpots, 0, 0).length === 16`.
- [ ] Test first (`poc-zuerich-tile-mesh.test.mjs`): building a fixture tile through the roads stage gives `context.lampSpots` with none flagged by `checkLamp` against the view's `roadsNear`; if the existing harness has no view, extend it with the tiled world's `roadsNear`.
- [ ] `zuerich-roads.js`: `roadTileSteps(..., lib = threeLib, nearRoads)`; pass it to `lampSpots(lampRoads(roads, bridges), LAMP_SPACING, nearRoads)` before the `.slice(0, LAMP_CAP)`; update the JSDoc. `zuerich-tile-mesh.js` `STAGES.roads`: pass `(x, z) => view.roadsNear(x, z, 12)`. `zuerich-patrol-checks.js` lamps pass (~line 854): pass the same function so the scan lists the placed lamps.
- [ ] Update the comments in the existing tests that say "a lamp beside a bridge road stands on the deck's polyline" only if they become wrong (the allowed-set code at ~line 455 must pass the same third argument, else the fixture scan test fails).

### Task 4: Budget, full suite, changelog

**Files:** `tests/poc-zuerich-patrol-checks.test.mjs`, `CHANGELOG.md`

- [ ] Timing assertion (generous, in node): the filtered `lampSpots` for the busiest fixture tile runs in under 5 ms after one warm-up call; the existing step-work/25 ms tests stay green. Report the measured ms in the PR.
- [ ] Run `node --test tests/poc-zuerich-*.test.mjs` (not the Playwright suite). State the fixture patrol `lamp` count (expect 0; any residue with its reason).
- [ ] `CHANGELOG.md` under `[Unreleased]`, newest first, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`, bold keywords, e.g. `- <ts> In Zürich no more **street lamps** standing in the middle of a **road** at junctions and side streets.`
