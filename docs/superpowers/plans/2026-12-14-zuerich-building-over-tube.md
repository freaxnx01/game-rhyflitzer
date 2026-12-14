# Zürich: no building wall reaches into a tunnel tube Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** No building drawn in tile 8_2 (or any tile) has a wall foot inside a cut-away road tube, and the patrol reports one that does (#2072).

**Architecture:** A pure module `zuerich-over-tube.js` decides per building from the tunnel index and the ground; `buildTileBuildings` drops the buildings it flags; the patrol re-checks the drawn houses with the same predicate.

**Tech Stack:** Node ES modules (`node --test`), `poc/webgpu-zuerich/js/`.

**Spec:** `docs/superpowers/specs/2026-12-14-zuerich-building-over-tube-design.md`

## Global Constraints

- No change to `data/`, `pipeline/` or `zuerich-tile-cut.js`; no tile re-bake.
- Run the tests in the foreground, never `run_in_background`.
- CHANGELOG entry under `[Unreleased]`, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, 1-3 bold keywords, written for the player.
- Real-data tests build the world like `tests/poc-zuerich-shallow-tunnels.test.mjs` (`createTiledWorld` from `data/`).

## Review Focus

- The predicate in `wallIntoTube` and in `checkHouseInTube` is the same function, not two copies.
- Deep tubes (terrain intact) never drop a building (test `test_deepTube_keepsBuilding`).

### Task 1: The predicate and the filter

**Files:** `poc/webgpu-zuerich/js/zuerich-over-tube.js`, `tests/poc-zuerich-over-tube.test.mjs`

- [ ] **Step 1: Write the failing tests** in `tests/poc-zuerich-over-tube.test.mjs` with a synthetic tube from `createTunnelIndex([{ id: 1, kind: 'road', name: 't', w: 10, portals: [false, false], pts: [[0, 0, 100], [100, 0, 100]] }])`:
  - `test_wallIntoTube_cutAwayTube_returnsSample`: ground flat 102 (floor 100 + 2 < keep 4.5), square building (ring `[[40,-3],[50,-3],[50,3],[40,3]]`, h 10) -> returns a point with `z` between -3 and 3.
  - `test_deepTube_keepsBuilding`: ground flat 120 (>= floor + keep) -> `null`.
  - `test_beside_keepsBuilding`: same building moved to `z` 20..26 -> `null`.
  - `test_railTube_keepsBuilding`: tube `kind: 'rail'` -> `null`.
  - `test_dropOverTube_dropsOnlyFlagged`: two buildings, one over the tube -> `{ buildings: [other], dropped: [id] }`, order kept.
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-over-tube.test.mjs`; expect FAIL (module missing).
- [ ] **Step 3: Implement** `zuerich-over-tube.js`: `wallIntoTube(building, ground, tunnels)` and `dropOverTube(buildings, ground, tunnels)` as in the spec. Use `footprintSamples`, `groundRange`, `PLINTH_MARGIN` (export it already exists) from `zuerich-building-facts.js`, `ceilingAt` from `zuerich-tunnels.js`. `tunnels.at(x, z)` returns `{ tunnel, floor, edge }`; the tube is prepared with `prepareTube(hit.tunnel)` once per call (cache by tunnel id in a `Map`).
- [ ] **Step 4: Run** the test file; expect PASS.
- [ ] **Step 5: Commit** `feat(poc): flag buildings whose wall reaches into a cut-away tube (#2072)`.

### Task 2: Drop in the tile build

**Files:** `poc/webgpu-zuerich/js/zuerich-buildings.js`, `tests/poc-zuerich-over-tube.test.mjs`

- [ ] **Step 1: Write the failing real-data test** `test_milchbuckTile_dropsBuildingsOverTube61`: build the world as in `tests/poc-zuerich-shallow-tunnels.test.mjs`, load tile `8_2` (`world.view.heightAt`, `world.tunnels`; tile JSON from `data/tiles/8_2.json`), run `dropOverTube` and assert `108323690` is in `dropped` and every kept building has `wallIntoTube(...) === null`.
- [ ] **Step 2: Run**; expect FAIL or PASS-by-Task-1 (it exercises the real data); if it fails on the id, print the measured `dropped` list and adjust the assertion to the measured ids only if `108323690` is among them (it is the wall of the issue).
- [ ] **Step 3: Wire** `buildTileBuildings`: `const { buildings: shown, dropped } = dropOverTube(buildings, view.heightAt, view.tunnels)`; pass `shown` to `layerSteps`; add `overTube: dropped` to `group.userData`. Guard `view.tunnels` missing (`dropOverTube` returns all when `tunnels` is falsy).
- [ ] **Step 4: Run** `node --test tests/poc-zuerich-over-tube.test.mjs`; expect PASS.
- [ ] **Step 5: Commit** `fix(poc): drop Zürich buildings whose walls reach into a tunnel tube (#2072)`.

### Task 3: Measure over all tiles

**Files:** `tests/poc-zuerich-over-tube.test.mjs`

- [ ] **Step 1: Add test** `test_allTiles_dropFewBuildings`: for every `data/tiles/*.json` run `dropOverTube`; assert the total dropped is at most 25 and print the ids (`console.log`-free: put them in the assertion message).
- [ ] **Step 2: Run**; if the total exceeds 25, STOP and report in the PR which tiles/buildings drop (assumption A4); do not raise the limit.
- [ ] **Step 3: Commit** `test(poc): the over-tube rule drops only a few buildings (#2072)`.

### Task 4: Patrol finding

**Files:** `poc/webgpu-zuerich/js/zuerich-patrol-checks.js`, `poc/webgpu-zuerich/js/zuerich-buildings.js`, `tests/poc-zuerich-patrol-checks.test.mjs`

- [ ] **Step 1: Write the failing tests**: `test_checkHouseInTube_houseReachingTube_isFinding` (a house `{ id, x, z, ring, foot }` with the synthetic tube of Task 1 and `foot` 99 -> finding kind `houseInTube`), `test_checkHouseInTube_clean_isNull`, and that `KIND_LABELS.houseInTube` is `'Haus ragt in Tunnelröhre'`.
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-patrol-checks.test.mjs`; expect FAIL.
- [ ] **Step 3: Implement** `checkHouseInTube(house, ground, tunnels)` by calling `wallIntoTube` with `{ ring: house.ring }` and the house's own `foot` (extend `wallIntoTube` with an optional `foot` argument so the check judges the drawn foot, not a recomputed one). Add the label, add `foot` and `ring` to the `houses.push({...})` entry in `zuerich-buildings.js` (`plan.foot`, `plan.ring`), and call it from `houseEntries` / `scanEntriesSteps` (`view.heightAt`, `view.tunnels`).
- [ ] **Step 4: Run** the patrol test file and `tests/poc-zuerich-over-tube.test.mjs`; expect PASS.
- [ ] **Step 5: Commit** `feat(poc): Zürich patrol flags a house reaching into a tunnel tube (#2072)`.

### Task 5: Full suite and changelog

**Files:** `CHANGELOG.md`

- [ ] **Step 1: Run** `node --test tests/` (foreground, generous timeout) and the Python suite the repo's `justfile`/CI runs for `poc/webgpu-zuerich`; all green.
- [ ] **Step 2: Add** under `[Unreleased]`, newest first: `` - `<timestamp>` **Zürich PoC**: the dark-blue **wall** inside the **Milchbuck tunnel** is gone — a building no longer reaches down into the **tunnel tube**, and the patrol reports it if one does. ``
- [ ] **Step 3: Commit** `docs(changelog): Zürich building wall no longer in the Milchbuck tube (#2072)`.

### Task 6: Render check

**Files:** none (verification only)

- [ ] **Step 1:** Per the browser-game stack rules, load the PoC in headless Chromium (foreground), open "inside tube 61" 70 m after the portal, and confirm no blue wall stands in the tube. Push the branch first; do not background the run.
