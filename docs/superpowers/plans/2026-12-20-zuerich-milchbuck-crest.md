# Zürich Milchbuck crest and the ground between portals 37 and 44 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** In front of the portal 37 cutting (region A) and between/beside portals 37 and 44 (region B) no 1 m step is over 1 m and no drawn triangle is steeper than 1:1, whatever its size (#2123).

**Architecture:** Extend #2073's checks to both regions, built like the page (tunnels **and** cuttings). Then widen the batter (`zuerich-portal-batter.js`) to a front apron and to the sides of open portals, rebake `portals.json`. Only if B stays red, fade the #1989 `liftAt` in at a run's ends.

**Tech Stack:** Node ES modules (`node --test`), `poc/webgpu-zuerich/js/`, `poc/webgpu-zuerich/tools/`.

**Spec:** `docs/superpowers/specs/2026-12-20-zuerich-milchbuck-crest-design.md`

## Global Constraints

- No change to `data/tiles/`, no re-tile. `data/portals.json` is rebaked with `node poc/webgpu-zuerich/tools/portals.mjs`, `data/cuttings.json` with `node poc/webgpu-zuerich/tools/cuttings.mjs`; commit rebakes in the same PR.
- Run node under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 node --test <file>`. Run everything in the foreground.
- Limits: `MAX_STEP` 1.0 m between two 1 m samples, `MAX_SLOPE` 1.0 m/m for every triangle (no area cut-off).
- Region A: portal 37 frame, `d` from `front` (-5.5) to -18, `|lat|` <= 20. Region B: world box x -468..-428, z -1486..-1450.
- CHANGELOG entry under `[Unreleased]` in `poc/webgpu-zuerich/CHANGELOG.md`, German with an indented `- en:` line, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`, 1-3 **bold** keywords, written for the player.
- Hill-portal tests (`poc-zuerich-portals.test.mjs`, `poc-zuerich-portals-data.test.mjs`, the #2073 tests) stay green.

## Review Focus

- The new tests are red on `main` first (A: 10 steep triangles, 28 steps; B: 212 steep triangles, 11 steps, as the spec measures) and green only through the fix, never through a loosened limit or a smaller region.
- The batter change applies to all hill portals, not only 37.

### Task 1: Checks for regions A and B, red first

**Files:** `tests/poc-zuerich-milchbuck-cutting.test.mjs`

- [ ] **Step 1:** In the file's "H1" block build the terrain with the page's cut: `createCuttingIndex` over `data/cuttings.json`, and `cutOf = { shapesAt: tunnel shapes then cutting shapes, liftAt: cuttings.liftAt }` as `zuerich-tile-mesh.js:37-44` does; pass it to `terrainSurface`. The #2073 tests keep their meaning with it; run them and note whether they stay green.
- [ ] **Step 2:** Add `worstStepInRegion(inRegion)` (1 m grid over the region's box, `drawnHeight` at each point, the largest `|h(x+1)-h|` and `|h(z+1)-h|`) and `steepestTriangleInRegion(inRegion)` (centroid in the region, `slopeOf`). Add `test_milchbuckCrest_inFrontOfPortal37_noStepOverLimit`, `..._noShards`, and `test_milchbuckRamp_betweenPortals37And44_noStepOverLimit`, `..._noShards`. Message each failure with the count and the worst value.
- [ ] **Step 3:** Run the file. Expected: the four new tests fail with the measured numbers (A: slope 1.13, step 1.07; B: slope 13.69, step 1.34); all others pass. Commit `test(poc): Milchbuck crest and ramp checks, red (#2123)`.

### Task 2: Front apron in the batter

**Files:** `poc/webgpu-zuerich/js/zuerich-portal-batter.js`, `tests/poc-zuerich-portals.test.mjs`

- [ ] **Step 1:** Write the failing unit test in `tests/poc-zuerich-portals.test.mjs`: a synthetic height field with a 5 m fall past a ring's front edge; `batterOf` grades a point `BATTER.apron - 1` m in front of the edge, and leaves one `BATTER.apron + BATTER.fade + 1` m in front alone.
- [ ] **Step 2:** In `zuerich-portal-batter.js` add `apron: 12` to `BATTER` and a third zone in `weightAt`: the distance in front of the front edge line (`frontRight`-`frontLeft`), fading as `fadeAt` does, across the width between the wings plus `core`. Keep `weightAt` one level of abstraction (a helper per zone, `Math.max` of the three).
- [ ] **Step 3:** Run `node --test tests/poc-zuerich-portals.test.mjs`; it passes. Commit.

### Task 3: Rebake and region A green

**Files:** `poc/webgpu-zuerich/data/portals.json`, `tests/poc-zuerich-milchbuck-cutting.test.mjs`

- [ ] **Step 1:** `node poc/webgpu-zuerich/tools/portals.mjs`; check `git diff --stat` touches only `portals.json` and the `batter` arrays of hill portals.
- [ ] **Step 2:** Run the milchbuck test file: both region A tests pass, the #2073 tests and `test_hillPortalWings_copingFollowsTheGradedGround` stay green. If A still shows a triangle over 1:1, raise `apron` or `fade` by whole metres and rebake; do not touch the limits.
- [ ] **Step 3:** In the same file add a test that no building footprint of tile 7_2 has its centre inside A's batter points' hull, so a house is not lifted (`data/tiles/7_2.json` `buildings`). Commit `fix(poc): Milchbuck crest grades to a batter in front of the cutting (#2123)`.

### Task 4: Batter around open portals (region B, the hill east of portal 44)

**Files:** `poc/webgpu-zuerich/js/zuerich-portal-batter.js`, `poc/webgpu-zuerich/js/zuerich-portals.js`, `poc/webgpu-zuerich/data/portals.json`

- [ ] **Step 1:** Failing test (in `tests/poc-zuerich-portals.test.mjs`): an open portal built with a `lattice` carries a non-empty `batter` on a field with a steep rise beside its mouth line; one with level ground carries `[]`.
- [ ] **Step 2:** Add `batterOfMouth(portal, heightAt, lattice)` in `zuerich-portal-batter.js`: a ring-like strip from the mouth line (`portal.openings` first/last edge minus/plus `PORTAL.close`) `BATTER.core` m into the hill (`-out` side) and `BATTER.core` m in front, reusing `weightAt`/`filledAt`; call it from the open-portal branch of `zuerich-portals.js` (near line 238, where `NO_SHAPE` is used), so `portal.batter` exists for open portals. `gradeTile` already reads `portal.batter ?? []`.
- [ ] **Step 3:** Rebake `portals.json`; run the milchbuck, portals and portals-data tests. Region B's triangles over 1 m² are now at most 1:1, its steps at most 1 m, except what the #1989 corridor adds. Note the remaining numbers in the commit message. Commit.

### Task 5: Run-in of a street cutting, only if the region B tests are still red

**Files:** `poc/webgpu-zuerich/js/zuerich-cuttings.js`, `tests/poc-zuerich-cuttings.test.mjs`, `poc/webgpu-zuerich/data/cuttings.json`

- [ ] **Step 1:** Skip the task if both region B tests pass after Task 4; say so in the PR. Otherwise write a failing test in `tests/poc-zuerich-cuttings.test.mjs`: `liftAt` just outside a cutting's first wall sample lifts by less than `CUTTING.runIn * 0.7` m per m of distance from the run's end, and a point past `runIn` m lifts fully.
- [ ] **Step 2:** Add `runIn: 12` to `CUTTING` and fade the lift in `liftAt` (and the matching wall top where the wall stands) from 0 at a run's first and last sample to full at `runIn` m, no steeper than 0.7 m per m. Rebake `cuttings.json`; run `tests/poc-zuerich-cuttings.test.mjs`, `poc-zuerich-cuttings-data.test.mjs`, `poc-zuerich-cutting-mesh.test.mjs` and the milchbuck file. Commit.

### Task 6: Full run, changelog, one picture

**Files:** `poc/webgpu-zuerich/CHANGELOG.md`

- [ ] **Step 1:** Run `node --test tests/poc-zuerich-*.test.mjs` under the memory cap (targeted, not the full suite). All green.
- [ ] **Step 2:** Add the changelog entry (German plus `- en:`), e.g. the Milchbuck ramp now has a clean slope in front of the tunnel mouth and between the two portals.
- [ ] **Step 3:** One 1920x1080 shot of view "a" of #2073 (eye 26 m in front of portal 37's mouth, 8 m left of it, 7 m up, looking at the ramp) on the GPU browser via `PW_CDP_ENDPOINT`, never SwiftShader; attach it to the PR. If the GPU browser is unreachable, say so in the PR instead of using software GL.
