# Zürich: no building wall reaches into a tunnel tube Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** No building drawn in any tile has a wall foot inside a cut-away road tube: the four buildings of tile 8_2 stay, their walls end at the tube's top, and the patrol reports a house that still reaches into a tube (#2072). Maintainer decision: clip, never drop.

**Architecture:** A pure module `zuerich-over-tube.js` finds the tube top under a footprint; `buildingPlan` lifts the wall foot to it; the patrol re-checks the drawn houses with the same function.

**Tech Stack:** Node ES modules (`node --test`), `poc/webgpu-zuerich/js/`.

**Spec:** `docs/superpowers/specs/2026-12-14-zuerich-building-over-tube-design.md`

## Global Constraints

- No change to `data/`, `pipeline/` or `zuerich-tile-cut.js`; no tile re-bake. No building is dropped.
- Run the tests in the foreground, never `run_in_background`.
- CHANGELOG entry in `poc/webgpu-zuerich/CHANGELOG.md` under `[Unreleased]`, German line plus indented `- en:` line, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, 1-3 bold keywords, written for the player.
- Real-data tests build the world like `tests/poc-zuerich-shallow-tunnels.test.mjs` (`createTiledWorld` from `data/`).

## Review Focus

- `tubeTopUnder` is the one function behind the lifted foot and `checkHouseInTube`, not two copies.
- Deep tubes (terrain intact) never change a foot (test `test_deepTube_footUnchanged`).

### Task 1: The predicate and the foot

**Files:** `poc/webgpu-zuerich/js/zuerich-over-tube.js`, `tests/poc-zuerich-over-tube.test.mjs`

- [ ] **Step 1: Write the failing tests** with a synthetic tube from `createTunnelIndex([{ id: 1, kind: 'road', name: 't', w: 10, portals: [false, false], pts: [[0, 0, 100], [100, 0, 100]] }])`:
  - `test_tubeTopUnder_cutAwayTube_returnsRoofTop`: ground flat 102 (floor 100 + 2 < keep 4.5), ring `[[40,-3],[50,-3],[50,3],[40,3]]` -> `100 + ceilingAt(...)` (105.5 or as `ceilingAt` gives), not `null`.
  - `test_deepTube_footUnchanged`: ground flat 120 -> `null`, `clipFoot(f, null) === f`.
  - `test_beside_footUnchanged`: building at `z` 20..26 -> `null`. `test_railTube_footUnchanged`: `kind: 'rail'` -> `null`.
  - `test_clipFoot_liftsLowFootOnly`: `clipFoot(99, 105.5) === 105.5`, `clipFoot(110, 105.5) === 110`.
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-over-tube.test.mjs`; expect FAIL (module missing).
- [ ] **Step 3: Implement** `tubeTopUnder(ring, ground, tunnels)` and `clipFoot(foot, top)` as in the spec. Use `footprintSamples` from `zuerich-building-facts.js` and `ceilingAt`, `prepareTube` from `zuerich-tunnels.js`; `tunnels.at(x, z)` returns `{ tunnel, floor, gap }`; cache `prepareTube` by tunnel id in a `Map`. Falsy `tunnels` -> `null`.
- [ ] **Step 4: Run** the test file; expect PASS.
- [ ] **Step 5: Commit** `feat(poc): find the tube top under a building footprint (#2072)`.

### Task 2: Lift the foot in the plan and the tile build

**Files:** `poc/webgpu-zuerich/js/zuerich-building-plan.js`, `poc/webgpu-zuerich/js/zuerich-buildings.js`, `tests/poc-zuerich-over-tube.test.mjs`

- [ ] **Step 1: Write the failing real-data test** `test_milchbuckTile_clipsFourBuildingsAtTubeTop`: build the world like `tests/poc-zuerich-shallow-tunnels.test.mjs`, take tile `8_2`, plan the buildings `108323690`, `108323707`, `1538765`, `108323738` through `buildingPlan` with `tubeTop` from `tubeTopUnder(..., world.view.heightAt, world.tunnels)`. Assert each id is built (a plan exists, none dropped), `plan.foot >= tubeTop` (the lowest wall vertex is at or above the tube roof) and `plan.foot < plan.eaves`. Also `test_buildTileBuildings_keepsAllBuildings`: the count of drawn buildings of 8_2 equals that of `drawnBuildings(...)`.
- [ ] **Step 2: Run**; expect FAIL (`foot` is the raw plinth, below the tube top).
- [ ] **Step 3: Implement**: `buildingPlan` takes an optional `tubeTop` and sets `foot = clipFoot(plinthBase(...), tubeTop)` (land branch only; piles unchanged). `buildTileBuildings` passes `tubeTopUnder(building.ring, view.heightAt, view.tunnels)` (guard missing `view.tunnels`).
- [ ] **Step 4: Run** `node --test tests/poc-zuerich-over-tube.test.mjs` and the existing `tests/poc-zuerich-building*.test.mjs`; expect PASS.
- [ ] **Step 5: Commit** `fix(poc): Zürich building walls end at the tube top, not inside the tube (#2072)`.

### Task 3: Over all tiles

**Files:** `tests/poc-zuerich-over-tube.test.mjs`

- [ ] **Step 1: Add test** `test_allTiles_noFootInsideTube`: for every `data/tiles/*.json`, every drawn building's planned foot is `>= tubeTopUnder(...)` when that is not `null`; no building is missing from the plan (ids in the assertion message). Also `test_deepTube_noBuildingChanged`: for a tile with deep tubes only the buildings with a non-null `tubeTop` have a foot that differs from `plinthBase`.
- [ ] **Step 2: Run**; expect PASS. Do not loosen the bound if it fails: fix the code.
- [ ] **Step 3: Commit** `test(poc): no building foot lies inside a tube on any tile (#2072)`.

### Task 4: Patrol finding

**Files:** `poc/webgpu-zuerich/js/zuerich-patrol-checks.js`, `poc/webgpu-zuerich/js/zuerich-buildings.js`, `tests/poc-zuerich-patrol-checks.test.mjs`

- [ ] **Step 1: Write the failing tests**: `test_checkHouseInTube_houseReachingTube_isFinding` (a house `{ id, x, z, ring, foot }` with the synthetic tube of Task 1 and `foot` 99 -> finding kind `houseInTube`), `test_checkHouseInTube_clippedFoot_isNull` (`foot` 106), `test_milchbuck_frameReportsNone` (the four 8_2 houses with their clipped feet -> 0 findings), and that `KIND_LABELS.houseInTube` is `'Haus ragt in Tunnelröhre'`.
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-patrol-checks.test.mjs`; expect FAIL.
- [ ] **Step 3: Implement** `checkHouseInTube(house, ground, tunnels)` by calling `tubeTopUnder` on `house.ring` (it reports when `house.foot < tubeTopUnder(house.ring, ground, tunnels)`, so it judges the drawn foot). Add the label, add `foot` and `ring` to the `houses.push({...})` entry in `zuerich-buildings.js` (`plan.foot`, `plan.ring`), and call it from `houseEntries` / `scanEntriesSteps` (`view.heightAt`, `view.tunnels`).
- [ ] **Step 4: Run** the patrol test file and `tests/poc-zuerich-over-tube.test.mjs`; expect PASS.
- [ ] **Step 5: Commit** `feat(poc): Zürich patrol flags a house reaching into a tunnel tube (#2072)`.

### Task 5: Full suite and changelog

**Files:** `poc/webgpu-zuerich/CHANGELOG.md`

- [ ] **Step 1: Run** `node --test tests/` (foreground, generous timeout) and the Python suite the repo's `justfile`/CI runs for `poc/webgpu-zuerich`; all green.
- [ ] **Step 2: Add** under `[Unreleased]`, newest first: `` - `<timestamp>` Die **Wand** im **Milchbuck-Tunnel** ist weg: Das Gebäude steht weiter, seine Wand endet über der **Tunnelröhre**. `` and `` - en: The **wall** in the **Milchbuck tunnel** is gone: the building stays, its wall ends above the **tunnel tube**. ``
- [ ] **Step 3: Commit** `docs(changelog): Zürich building wall no longer in the Milchbuck tube (#2072)`.

### Task 6: Render check

**Files:** none (verification only)

- [ ] **Step 1:** Per the browser-game stack rules, load the PoC in headless Chromium (foreground), open "inside tube 61" 70 m after the portal, and confirm no blue wall stands in the tube and the glazed block `108323690` still stands there; look for a gap under its wall beside the tube (A4) and report it. Push the branch first; do not background the run.
