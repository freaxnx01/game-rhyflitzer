# Zürich PoC: Milchbuck junction and shallow tunnels — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Milchbuck junction has no false portals, road tubes under a street keep the street over them (lower ceiling, no slot), and a covered dead end is closed by a wall.

**Architecture:** Three rules in the pure tunnel code: `withJoins` turns ends that run into another tube into joins; `KEEP.road` (4.5 m) replaces `ceiling + COVER` as the terrain-cut and collision threshold for road tubes, with `ceilingAt` lowering the drawn ceiling where the ground is close; #1940's `buried` class uses the same threshold, and a buried road end gets the `edge` end wall.

**Tech Stack:** Vanilla ES modules, `node --test`, committed tiles under `poc/webgpu-zuerich/data/`.

**Spec:** `docs/superpowers/specs/2026-12-13-zuerich-shallow-tunnels-design.md`

## Global Constraints

- **Prerequisite:** #1940 is merged (`js/zuerich-portals.js`, `tools/portals.mjs`, `data/portals.json`, `createTunnelIndex(tunnels, portals)`, `shapesAt`). If an interface named below differs on `main`, adapt to `main` and keep the rule.
- Scope: `poc/webgpu-zuerich/` and `tests/`. No re-tile, no change to `data/tunnels.json` or `pipeline/`.
- Constants (in `poc/webgpu-zuerich/js/zuerich-tunnels.js`): `MIN_CLEAR = 4.0`, `SLAB = 0.5`, `KEEP = { road: MIN_CLEAR + SLAB, rail: CEILING.rail + COVER }` (4.5 / 8.5). `CEILING`, `COVER`, `BELOW`, `MOUTH` keep their values.
- Rail tubes behave exactly as before.
- `tests/test_world_fingerprint.py` and the Hochrhein game are untouched.
- Changelog: one entry in `poc/webgpu-zuerich/CHANGELOG.md` under `[Unreleased]`, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`, written for the player.

## Review Focus

- A twin portal (both tubes end side by side) must stay a portal: Ulmberg 64/1 + 66/0, Entlisberg 57/0, 58/1, Wasserwerkstrasse 68, 69 — pinned in Task 1 (synthetic) and Task 5 (data).
- A car jumping inside a tube above `floor + 4.5` leaves the tube window; check the drive-through tests still pass (Task 2 runs `poc-zuerich-tunnel-drive.test.mjs`).
- Ground between two tube vertices dipping under a lowered ceiling: the ceiling is sampled every 4 m or less (Task 3 test on a tube with vertices 40 m apart).
- A dead-end wall must not block a sideways merge: the Ulmberg ramp 65/67 side walls next to 64/66 stay left out (Task 4 asserts the existing Ulmberg drive test).
- Ground exactly at `floor + 4.5`: kept and outside the window (Task 2 boundary test).

---

### Task 1: Junction ends are joins

**Files:** `poc/webgpu-zuerich/js/zuerich-tunnels.js`, `poc/webgpu-zuerich/tools/portals.mjs`, `tests/poc-zuerich-tunnels.test.mjs`

**Interfaces:**
- Produces: `export function withJoins(tunnels: Tunnel[]): Tunnel[]` — same order, unchanged tunnels returned by identity, a changed tunnel is a shallow copy with a new `portals` array. `createTunnelIndex(tunnels, portals)` applies it first; its returned `tunnels` is the joined list.

- [ ] **Step 1: Write the failing tests** in `tests/poc-zuerich-tunnels.test.mjs`
  - `withJoins_rampEndingInsideMainTube_becomesJoin`: main road tube `w 10` from (0,0) to (100,0) with `portals [true, true]`; ramp `w 7` from (-60, 20) to (2, 2.4), `portals [true, true]` → ramp `portals` is `[true, false]`, main unchanged (`=== ` input object).
  - `withJoins_twinTubesEndingSideBySide_stayPortals`: two `w 7` tubes (0,0)→(100,0) and (0,6)→(100,6), all `true` → all stay `true`.
  - `withJoins_railTube_isUntouched`: same Y layout with `kind: 'rail'` → unchanged.
  - `withJoins_edgeOrFalseEnd_isUntouched`: an end with `'edge'` or `false` keeps its value.
  - `createTunnelIndex_exposesJoinedTunnels`: `createTunnelIndex([main, ramp]).tunnels[1].portals[1] === false`.
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-tunnels.test.mjs` — Expected: FAIL, `withJoins` is not exported.
- [ ] **Step 3: Implement `withJoins`.** Probe point = end + outward unit direction (end minus its neighbour vertex) × (`w / 2 + 1`). Join when the probe's distance to another road tube's axis polyline is at most that tube's `w / 2`. Call it at the top of `createTunnelIndex`.
- [ ] **Step 4: `tools/portals.mjs`** builds from `withJoins(tunnels)` (it may already, through `createTunnelIndex`; then nothing to change).
- [ ] **Step 5: Run** `node --test tests/poc-zuerich-tunnels.test.mjs tests/poc-zuerich-tunnel-mesh.test.mjs tests/poc-zuerich-tunnel-drive.test.mjs` — Expected: PASS.
- [ ] **Step 6: Commit** `fix(poc): Milchbuck ramp ends that run into the main tube are joins, not portals (#1984)`

### Task 2: Road tubes keep the ground from 4.5 m over the floor

**Files:** `poc/webgpu-zuerich/js/zuerich-tunnels.js`, `tests/poc-zuerich-tunnels.test.mjs`

**Interfaces:**
- Produces: exports `MIN_CLEAR`, `SLAB`, `KEEP` (frozen). The footprint shape's `drops(x, z, y)` is `y < floor + KEEP[kind]`; `floorAt` and `wallsNear` window is `floor - BELOW <= y <= floor + KEEP.road`.

- [ ] **Step 1: Write the failing tests**
  - `shapesAt_roadTube_keepsGroundFrom4_5m`: flat road tube, floor 10 → the segment shape drops at `y = 14.49`, not at `14.5` or `16.9`.
  - `shapesAt_railTube_unchanged`: rail tube floor 10 → drops at `18.49`, not at `18.5`.
  - `floorAt_groundAt4_5mOverFloor_isNotInTube`: `floorAt(x, z, 14.5) === 10`, `floorAt(x, z, 14.51) === null`.
  - `wallsNear_streetOverShallowTube_noWalls`: `wallsNear(x, z, 5, 14.6)` is empty, `wallsNear(x, z, 5, 11)` is not.
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-tunnels.test.mjs` — Expected: FAIL.
- [ ] **Step 3: Implement** the constants and the two thresholds. Remove `COVER` from the road path only; the hill-portal ring still always drops.
- [ ] **Step 4: Run** `node --test tests/poc-zuerich-tunnels.test.mjs tests/poc-zuerich-terrain.test.mjs tests/poc-zuerich-tunnel-drive.test.mjs tests/poc-zuerich-ground-steps.test.mjs` — Expected: PASS. A #1940 test that pinned "drops only under `floor + ceiling + COVER`" for a **road** tube now states `floor + KEEP.road`; that is the rule this issue changes, say so in the commit body.
- [ ] **Step 5: Commit** `fix(poc): Zürich road tubes keep the street over them from 4.5 m (#1984)`

### Task 3: Ceiling follows close ground

**Files:** `poc/webgpu-zuerich/js/zuerich-tunnels.js`, `poc/webgpu-zuerich/js/zuerich-tunnel-mesh.js`, `tests/poc-zuerich-tunnels.test.mjs`, `tests/poc-zuerich-tunnel-mesh.test.mjs`

**Interfaces:**
- Consumes: `KEEP`, `MIN_CLEAR`, `SLAB` (Task 2).
- Produces: `export function ceilingAt(tube, floor: number, ground: number): number` — road: `ground >= floor + KEEP.road ? clamp(ground - floor - SLAB, MIN_CLEAR, tube.ceiling) : tube.ceiling`; rail: `tube.ceiling`.

- [ ] **Step 1: Write the failing tests**
  - `ceilingAt_values`: road floor 10 → ground 20: 5.5; ground 15.5: 5.0; ground 14.5: 4.0; ground 14.4: 5.5 (cut, open); rail ground 15: 7.
  - `tunnelGeometry_flatGroundAt5mOverFloor_ceilingAt4_5`: one road tube (0,0)→(40,0), floor 10, `heightAt = () => 15` → max y of the ceiling, side wall tops and light strips is `14.5 ± 1e-6`, none above 15.
  - `tunnelGeometry_groundDipBetweenVertices_neverAbove`: tube (0,0)→(40,0), floor 10, `heightAt = (x) => (Math.abs(x - 20) <= 2 ? 15.0 : 16.0)` → no shell vertex lies above `heightAt(x) - SLAB + 1e-6`, and a ceiling vertex exists with `|x - 20| <= 2` (proves ≤ 4 m sampling; with only the two end vertices the ceiling at x = 20 would be 15.5).
  - `tunnelGeometry_deepGround_unchanged`: `heightAt = () => 30` → same positions as before the change (snapshot of the current output computed in the test from `tube.ceiling`).
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-tunnels.test.mjs tests/poc-zuerich-tunnel-mesh.test.mjs` — Expected: FAIL.
- [ ] **Step 3: Implement.** In `zuerich-tunnel-mesh.js` resample each road tube's axis every 4 m or less (keep the original vertices) for the ceiling ribbon and the side wall tops; the light strip `y` uses `ceilingAt` at its own `s`. Head walls and closing walls keep `tube.ceiling`.
- [ ] **Step 4: Run** `node --test tests/poc-zuerich-tunnel-mesh.test.mjs tests/poc-zuerich-tunnels.test.mjs tests/poc-zuerich-tile-mesh.test.mjs` — Expected: PASS.
- [ ] **Step 5: Commit** `fix(poc): Zürich tunnel ceiling stays under the street over a shallow tube (#1984)`

### Task 4: A covered dead end is closed

**Files:** `poc/webgpu-zuerich/js/zuerich-portals.js`, `poc/webgpu-zuerich/js/zuerich-tunnels.js`, `poc/webgpu-zuerich/js/zuerich-tunnel-mesh.js`, `poc/webgpu-zuerich/data/portals.json`, `tests/poc-zuerich-portals.test.mjs`, `tests/poc-zuerich-portals-data.test.mjs`, `tests/poc-zuerich-tunnels.test.mjs`

**Interfaces:**
- Consumes: `KEEP` (Task 2), #1940's portal classes and `tools/portals.mjs`.
- Produces: road class `buried` when every sample at `d = 0` is `>= floor + KEEP.road`. In the tunnel index and the mesh, a road end in a `buried` portal is treated like `'edge'`: `endWall` collision ring and the drawn closing wall.

- [ ] **Step 1: Write the failing tests**
  - `portals_roadMouthUnder4_5mOfGround_isBuried`: synthetic flat ground at floor + 5.0 → class `buried`; at floor + 4.4 → `open`.
  - `portals_railMouth_ruleUnchanged`: rail, ground at floor + 7.5 → class as before (`open`).
  - `wallsNear_buriedRoadEnd_hasEndWall`: index with a buried portal at a tube end → `wallsNear(end, 2, floor)` contains a ring across the end.
  - `portalsData_buriedEnds`: in the committed data the `buried` road ends are exactly 56/1, 65/0, 67/1, and no portal names 59/1, 60/0 or 61/0. Update the pinned class counts to the rebuilt file's and note in the commit body which ends moved (Milchbuck groups gone, 56/1 open→buried).
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-portals.test.mjs tests/poc-zuerich-portals-data.test.mjs tests/poc-zuerich-tunnels.test.mjs` — Expected: FAIL.
- [ ] **Step 3: Implement** the class rule and the end wall; then rebuild: `node poc/webgpu-zuerich/tools/portals.mjs` (use the exact command from #1940's README / tool header).
- [ ] **Step 4: Run** the same tests plus `tests/poc-zuerich-tunnel-drive.test.mjs` — Expected: PASS.
- [ ] **Step 5: Commit** `fix(poc): Zürich tunnel ends under the street are closed by a wall (#1984)`

### Task 5: The Milchbuck and the Sihlpost tube on the committed data

**Files:** `tests/poc-zuerich-shallow-tunnels.test.mjs`, `poc/webgpu-zuerich/CHANGELOG.md`

**Interfaces:**
- Consumes: Tasks 1–4. World built as in `main.js:255`: `createTiledWorld({ index, coarse, global, tunnels, portals })` from `poc/webgpu-zuerich/data/` (read files with `fs`, tiles via `addTile(id, { json, zth })` in the shape `fetchTile` returns), tiles `7_2`, `8_2`, `7_3`, `8_3` and their neighbours as needed.

- [ ] **Step 1: Write the tests**
  - `joins_onCommittedData_exactlyMilchbuck`: comparing `withJoins(tunnels)` with `tunnels`, the changed ends are exactly `59/1, 60/0, 61/0`.
  - `ground_overShallowStretches_stays`: for samples every 4 m along 59 s 24–96, 60 s 4–96 and 56 s 52–116, `shapesAt(x, z)` drops nothing at `y = heightAt(x, z)`.
  - `street_overShallowStretches_isTheGround`: at the same samples `bridges.groundAt(x, z, heightAt(x, z) + 0.05)` is within 0.3 m of `heightAt(x, z)`.
  - `drive_59Into61_staysOnFloor`: car set on 59 at s = 20 (`setPose`, then `P.y` = floor), aim along 59 then 61 to 61 s = 60, gas held (steering as in `poc-zuerich-tunnel-drive.test.mjs`) → every step `|P.y - floor| < 0.3`, reaches 61 s = 60.
  - `drive_into56End1_stopsAtWall`: car on 56 at 40 m before end 1, `P.y` = floor, gas held along the axis for 10 s → the car never passes the end by more than 1 m and `P.y` never rises above floor + 1.
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-shallow-tunnels.test.mjs` — Expected: PASS (it pins Tasks 1–4 on real data; if one fails, fix the implementation, not the numbers).
- [ ] **Step 3: Changelog** entry under `[Unreleased]` in `poc/webgpu-zuerich/CHANGELOG.md`, e.g. `` `<timestamp>` The **Milchbuck** junction has no portal walls inside the tunnel any more, and the streets over shallow tunnels are **closed** again. ``
- [ ] **Step 4: Run the whole Zürich node suite** `node --test tests/poc-zuerich-*.test.mjs` — Expected: PASS.
- [ ] **Step 5: Commit** `test(poc): Milchbuck junction and Sihlpost tube on the committed data (#1984)`
