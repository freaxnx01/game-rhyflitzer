# Zürich Milchbuck ramp cutting without terrain shards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** At the Milchbuck ramp mouths (portals 37 and 44) the cutting is a clean slope or wall: no terrain slivers, no black slab beside the mouth, no lamp in the air (#2073).

**Architecture:** Measure first (a photo and a height probe decide which of H1 to H3 in the spec holds), then fix only the confirmed causes, each behind a pure test on the committed data.

**Tech Stack:** Node ES modules (`node --test`), `poc/webgpu-zuerich/js/`, headless Playwright via `tools/patrol_shots.py`.

**Spec:** `docs/superpowers/specs/2026-12-14-zuerich-milchbuck-cutting-design.md`

## Global Constraints

- No change to `data/tiles/` and `pipeline/`; no tile re-bake. `data/portals.json` may be re-baked with `node poc/webgpu-zuerich/tools/portals.mjs`, and then committed in the same PR.
- Run every command in the foreground, never `run_in_background`. Commit and push the branch before the photo step.
- Screenshots on the agent box: software rendering is slow; use `PW_ALLOW_SOFTWARE_GL=1` only for single viewpoints, with a generous timeout. Cap memory: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 <cmd>`.
- CHANGELOG entry under `[Unreleased]` in `poc/webgpu-zuerich/CHANGELOG.md`, German with an indented `- en:` line, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, 1-3 bold keywords, written for the player.
- Tests build the world like `tests/poc-zuerich-portals-data.test.mjs` (data from `poc/webgpu-zuerich/data`).

## Review Focus

- A cause only gets a fix if Task 1 shows it on screen or in a measured number; no speculative code.
- The fix applies to all 41 hill portals, not only to ids 37 and 44, and the existing portal tests stay green.

### Task 1: Reproduce and measure

**Files:** `docs/ai-notes/2026-12-14-milchbuck-cutting-measure.md`

- [ ] **Step 1:** Place the car at the street in front of portal 37 and portal 44 (`window.__poc.patrol.showAt`/`patrol.show`, see `poc/webgpu-zuerich/tools/patrol_shots.py`) and take one 1920x1080 shot of each from the street, plus one from 15 m above. Save under `docs/ai-notes/screenshots/2026-12-14-milchbuck/`.
- [ ] **Step 2:** From a scratch node script (not committed), print for portals 37 and 44 the ground heights on the grid `d` in {face, 12, 8, 4, 0, front} x `lat` in {-14 .. 14 step 3.5} (`tileHeightAt` from `js/zuerich-portal-heights.js`, `toWorld` from `js/zuerich-portals.js`) and, outside the ring, the largest height step between neighbouring 4 m samples.
- [ ] **Step 3:** Write the note: which of H1, H2, H3 the pictures and numbers show, with the measured numbers. Commit `docs(poc): measure the Milchbuck cutting (#2073)`. Tasks 2 to 4 are done only for the hypotheses the note confirms; for each one it does not confirm, write "not confirmed, no change" in the note and skip that task.

### Task 2: H1 — a smooth batter beside the wing walls

**Files:** `poc/webgpu-zuerich/js/zuerich-tunnels.js`, `tests/poc-zuerich-milchbuck-cutting.test.mjs`

- [ ] **Step 1: Write the failing test** `test_hillPortalCutting_groundBesideWing_noStepOverLimit` in `tests/poc-zuerich-milchbuck-cutting.test.mjs`: build the tunnel index from `data/portals.json` + `data/tunnels.json`; for every hill portal, sample the ground the terrain uses (the cut shapes' `drops` and the tile heights) along both wings from face to front, 1 m outside the ring; assert no height step between consecutive 1 m samples above `MAX_STEP` (pick it from the Task 1 numbers: the largest step a clean slope of 1:1 would show, 1.0 m).
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-milchbuck-cutting.test.mjs`; expect FAIL on portal 37.
- [ ] **Step 3: Implement** the batter in `js/zuerich-tunnels.js` (extend the shape list returned by `shapesAt` with a strip beside each wing whose `drops` is `y > wingTopAt + 0` or blend the ground height towards the wing top over `BATTER` m, as the Task 1 note shows is needed). Keep rings convex (`zuerich-clip.js`).
- [ ] **Step 4: Run** `node --test tests/poc-zuerich-milchbuck-cutting.test.mjs tests/poc-zuerich-tunnels.test.mjs tests/poc-zuerich-portals-data.test.mjs`; expect PASS.
- [ ] **Step 5: Commit** `fix(poc): grade the ground beside a portal's wing walls (#2073)`.

### Task 3: H2 — the closing wall of an open portal

**Files:** `poc/webgpu-zuerich/js/zuerich-portals.js`, `poc/webgpu-zuerich/data/portals.json`, `tests/poc-zuerich-milchbuck-cutting.test.mjs`

- [ ] **Step 1: Write the failing test** `test_openPortal_closingWall_notOverGroundSlab`: for portal 44, the wall's `top` minus the ground over the wall's width stays within `OPEN_OVER` + the wall's real height need (crown 5.5 m over the floor), i.e. the wall does not stand more than 0.5 m over the highest ground it touches unless the ground is higher than the crown.
- [ ] **Step 2: Run** the test; expect FAIL on portal 44 (skip the whole task if Task 1 did not confirm H2).
- [ ] **Step 3: Implement** in `topOf` (`js/zuerich-portals.js`): sample the ground across the openings (`lats`), not only at `frame.origin`; then re-bake `node poc/webgpu-zuerich/tools/portals.mjs`.
- [ ] **Step 4: Run** `node --test tests/poc-zuerich-milchbuck-cutting.test.mjs tests/poc-zuerich-portals-data.test.mjs tests/poc-zuerich-tunnels.test.mjs`; expect PASS.
- [ ] **Step 5: Commit** `fix(poc): an open portal's closing wall follows the ground across the mouth (#2073)`.

### Task 4: H3 — no lamp in the air

**Files:** `poc/webgpu-zuerich/js/zuerich-tile-mesh.js`, `tests/poc-zuerich-milchbuck-cutting.test.mjs`

- [ ] **Step 1: Write the failing test** `test_lampsNearCutting_standOnGround`: build the tile with portal 37 (home tile of the origin) and assert no lamp base lies more than 0.3 m over the drawn ground; find where lamps are placed first (`grep -n "lamp" poc/webgpu-zuerich/js/*.js`) and use that module's exported function in the test.
- [ ] **Step 2: Run** the test; expect FAIL (skip the task if Task 1 did not confirm H3).
- [ ] **Step 3: Implement:** drop lamps inside a cutting ring grown by `TREE_KEEP_OUT_REACH`, in the module the grep found; if lamps are in `zuerich-tile-mesh.js`, edit there, otherwise change this task's file list in the same commit.
- [ ] **Step 4: Run** the full `node --test tests/poc-zuerich-*.test.mjs`; expect PASS.
- [ ] **Step 5: Commit** `fix(poc): no street lamp inside a portal cutting (#2073)`.

### Task 5: Photo check, changelog, patrol

**Files:** `poc/webgpu-zuerich/CHANGELOG.md`, `docs/ai-notes/2026-12-14-milchbuck-cutting-measure.md`

- [ ] **Step 1:** Retake the Task 1 shots, save next to the old ones, add a "after" section to the note with what changed.
- [ ] **Step 2:** Add the CHANGELOG entry under `[Unreleased]` / `### Fixed`.
- [ ] **Step 3:** Run the full suite `node --test tests/*.test.mjs` and `python3 -m pytest tests/test_poc_webgpu_zuerich.py -q`; expect PASS.
- [ ] **Step 4: Commit** `docs(poc): Milchbuck cutting before/after and changelog (#2073)`.
