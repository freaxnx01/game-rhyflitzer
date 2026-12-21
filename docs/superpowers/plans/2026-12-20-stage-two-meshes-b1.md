# Second role meshes for a stage-2 build, behaviour-neutral (B1, #2200)

Part of epic #2200, track B step 4 (B1). Tablet after A1+A2 (v0.55.1, Tab A8 light): load ~61 s (was 70.4 s); the
two-stage build is the next lever.

Spec: `docs/superpowers/specs/2026-12-19-two-stage-build-design.md` (on main).

## Implementation Plan

**Goal:** Every part layer can hold a second set of role meshes ("stage 2") that is merged and added to the scene
separately, and the world it draws is identical to the single-pass build. With no URL flag, nothing goes into
stage 2 and nothing changes.

**Architecture:** `push()` sends a geometry to the stage-2 twin of its layer while `STAGE2_COLLECT` is on. After the
stage-1 role meshes are taken (game.js ~3210–3215), `takeStage2()` merges the stage-2 maps into their own meshes. It
adds them to the same parent as the stage-1 twin and records them in sibling maps (`MESH2`, `ERA.mesh2`, …).
Every place that walks all role meshes also walks the stage-2 sets. `geometryDigest` adds a stage-2 mesh's count and
position sums into its stage-1 twin's entry, so the fingerprint stays comparable. The debug flag `?stage2=houses`
routes the whole houses stage into stage 2 and proves all of this against the existing fingerprint. B3 later
replaces that flag with the radius split.

**Tech Stack:** vanilla ES modules, three.js r187 (importmap), Node `node --test`, Playwright (GPU browser per
`PW_CDP_ENDPOINT`; the fingerprint test launches local SwiftShader as today).

## Global Constraints

- Behaviour-neutral without the flag. `tests/test_world_fingerprint.py` passes **without re-recording**, and no
  draw call is added.
- With `?stage2=houses`, the fingerprint (today, 1952, future) equals the same recorded baselines. Each role gets
  +1 draw call, which is accepted.
- `rr` / `rnd` / `seed` sequences are untouched. Only the target map of a push changes, never the order of the build.
- Pure modules (`roleseal.js`, `worldprobe.js`) import no three.js.
- `ROLE_SEAL`'s early seals (~2483, ~2851, ~2907) never seal a stage-2 map. Stage-2 lists are merged only by
  `takeStage2()`.
- Known reds in #2242 must stay byte-identical. Run the 14-file gate on the GPU browser before the merge.

## Review Focus

- A role that exists only in stage 2 (no stage-1 twin) must still be drawn, raycast and styled. Its digest key is
  the one a single-pass build would give it.
- The time layers: a modern house goes to `partsModern`'s twin, and so on. Ctrl+Y and `setFuture` show and hide
  stage-2 meshes together with their group.
- `applyStyle` (the Smooth/Flat look) and `roleDigestKeys` must reach stage-2 meshes.
- Collision (`pushOBB` / `addSolid`) is unchanged by the flag. Solids never go through `push()`.
- Memory peak: stage-2 maps are not sealed early, so on light the flag holds the houses' parts until `takeStage2()`.
  That is fine for a debug flag. Note the peak in the PR (`mem` line, with and without the flag).

---

### Task 1: digest entries that add up (pure)

**Files:** `worldprobe.js`. Test: `tests/worldprobe.test.mjs`.

- [x] Step 1: failing tests for `digestAdd`/`digestOf`.
- [x] Step 2: `node --test tests/worldprobe.test.mjs` → FAIL (`digestAdd` missing).
- [x] Step 3: implement both in `worldprobe.js`.
- [x] Step 4: tests PASS. Commit, push, open the draft PR.

### Task 2: stage-2 part maps, meshes and consumers (game.js)

**Files:** `game.js` (part maps + `push`, houses stage, take + `sceneMeshes`, `applyStyle`, `positionDigest` /
`geometryDigest` / `roleDigestKeys`, `roleVertexColors`, the roles' `flatMap`). Test: `tests/test_stage2_meshes.py`
(new), `tests/test_world_fingerprint.py`.

- [ ] Step 1: failing browser test `tests/test_stage2_meshes.py`.
- [ ] Step 2: run it → FAIL (`__mm.stage2` missing).
- [ ] Step 3: implement `STAGE2_COLLECT`, `STAGE2_PARTS`, `MESH2`/`ERA.mesh2`/…, `push()` routing, `STAGE2_FLAG`,
      `takeStage2()`, `window.__mm.stage2()`, and reach every consumer (`sceneMeshes`, `applyStyle`,
      `roleVertexColors`, `geometryDigest`, `roleDigestKeys`, the `rolesTopAt` flatMap).
- [ ] Step 4: `tests/test_stage2_meshes.py` PASS; `tests/test_world_fingerprint.py` PASS **unchanged**;
      `tests/test_bake_roads.py` PASS. Commit and push.

### Task 3: gate and report

- [ ] Run the 14-file gate on the GPU browser against the same `main` commit. Known reds in #2242 must report
      identical values. Run `test_bake_roads[light]` separately (hangs over CDP).
- [ ] Report in the PR body, light, GPU browser, with and without `&stage2=houses`: the `load` line and the `mem`
      line; `gpu … calls` (+role count with the flag, equal without it).
- [ ] No CHANGELOG entry (nothing changes for the player). Mark the PR ready and ask for the merge.
