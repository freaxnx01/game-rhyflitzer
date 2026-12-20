# B1: second role meshes for a stage-2 build, behaviour-neutral Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every part layer can hold a second set of role meshes ("stage 2") that is merged and added to the scene separately, and the world it draws is identical to the single-pass build. With no URL flag, nothing goes into stage 2 and nothing changes.

**Architecture:** `push()` sends a geometry to the stage-2 twin of its layer while `STAGE2_COLLECT` is on. After the stage-1 role meshes are taken (game.js ~3210–3215), `takeStage2()` merges the stage-2 maps into their own meshes. It adds them to the same parent as the stage-1 twin and records them in sibling maps (`MESH2`, `ERA.mesh2`, …). Every place that walks all role meshes also walks the stage-2 sets. `geometryDigest` adds a stage-2 mesh's count and position sums into its stage-1 twin's entry, so the fingerprint stays comparable. The debug flag `?stage2=houses` routes the whole houses stage into stage 2 and proves all of this against the existing fingerprint. B3 later replaces that flag with the radius split.

**Tech Stack:** vanilla ES modules, three.js r187 (importmap), Node `node --test`, Playwright (GPU browser per `PW_CDP_ENDPOINT`; the fingerprint test launches local SwiftShader as today).

**Spec:** `docs/superpowers/specs/2026-12-19-two-stage-build-design.md` (Track B item 2, "Order and issues" step 4, call "Fingerprint with two meshes per role").

## Global Constraints

- Behaviour-neutral without the flag. `tests/test_world_fingerprint.py` passes **without re-recording**, and no draw call is added.
- With `?stage2=houses`, the fingerprint (today, 1952, future) equals the same recorded baselines. Each role gets +1 draw call, which is accepted.
- `rr` / `rnd` / `seed` sequences are untouched. Only the target map of a push changes, never the order of the build.
- Pure modules (`roleseal.js`, `worldprobe.js`) import no three.js.
- `ROLE_SEAL`'s early seals (~2483, ~2851, ~2907) never seal a stage-2 map. Stage-2 lists are merged only by `takeStage2()`.
- Known reds in #2242 must stay byte-identical. Run the 14-file gate on the GPU browser before the merge.

## Review Focus

- A role that exists only in stage 2 (no stage-1 twin) must still be drawn, raycast and styled. Its digest key is the one a single-pass build would give it.
- The time layers: a modern house goes to `partsModern`'s twin, and so on. Ctrl+Y and `setFuture` show and hide stage-2 meshes together with their group.
- `applyStyle` (the Smooth/Flat look) and `roleDigestKeys` must reach stage-2 meshes.
- Collision (`pushOBB` / `addSolid`) is unchanged by the flag. Solids never go through `push()`.
- Memory peak: stage-2 maps are not sealed early, so on light the flag holds the houses' parts until `takeStage2()`. That is fine for a debug flag. Note the peak in the PR (`mem` line, with and without the flag).

---

### Task 1: digest entries that add up (pure)

**Files:** Modify `worldprobe.js`. Test: `tests/worldprobe.test.mjs`.

**Interfaces (produces):** `digestAdd(acc, count, sums, instanceSum) -> acc`, where `acc` is `{ count, sums: [sx, sy, sz], inst }` (`inst` is undefined when no part is instanced), and `digestOf(acc) -> digestEntry(acc.count, acc.sums, acc.inst)`. The raw sums are added **before** the `milli` rounding.

- [x] **Step 1: failing tests:**
  - `digestOf(digestAdd(digestAdd(null, 3, [1.0004, 2, 3]), 2, [0.0004, 1, 1]))` deep-equals `digestEntry(5, [1.0008, 3, 4])`. This proves the sums are added before rounding.
  - An instance sum is added the same way.
  - `digestOf(digestAdd(null, n, s, i))` equals `digestEntry(n, s, i)`.
- [x] **Step 2:** `node --test tests/worldprobe.test.mjs` → FAIL (`digestAdd` missing).
- [x] **Step 3:** implement both in `worldprobe.js`.
- [x] **Step 4:** the test PASSes. Commit, push, open the draft PR.

### Task 2: stage-2 part maps, meshes and consumers (game.js)

**Files:** Modify `game.js`:
- ~728–746: the part maps and `push`
- ~2852 (houses stage)
- ~3210–3217: take and `sceneMeshes`
- ~3895 `applyStyle`
- ~6347–6366 `positionDigest`, `geometryDigest`, `roleDigestKeys`
- ~6280 `roleVertexColors`
- ~6484 (the roles' `flatMap`)

Test: `tests/test_stage2_meshes.py` (new), `tests/test_world_fingerprint.py`.

**Interfaces:**
- Consumes: `digestAdd`, `digestOf` (Task 1).
- Produces:
  - `STAGE2_COLLECT` (let, default false) and `STAGE2_PARTS: Map<layer, {}>` (one empty map per entry of `PART_LAYERS`).
  - `MESH2 = {}`, plus `ERA.mesh2`, `ERA.pastMesh2`, `FUTURE.mesh2`, `PRESENT.mesh2`, `CLEARED.mesh2`.
  - `MESH_SETS`: an array of `[layer, set, set2, parent]` for the six layers, with parent `scene`, `ERA.group`, `ERA.past`, `FUTURE.group`, `PRESENT.group`, `CLEARED.group`.
  - `takeStage2()`: for each layer, `ROLE_SEAL.take(STAGE2_PARTS.get(layer), role)` for every role. Set `mesh.userData.stage2 = true`, add the mesh to the parent, and store it in `set2[role]`.
  - `window.__mm.stage2() -> { flag: string | null, roles: number }`, where roles counts the meshes in all `set2` maps.

- [ ] **Step 1: failing browser test** `tests/test_stage2_meshes.py`. It reuses `open_world`, `fingerprint` and `differing` from `test_world_fingerprint.py` (import them; do not copy). Skip it when `RECORD_WORLD_FINGERPRINT` is set.
  - `test_stage2_off_by_default`: on a normal load, `__mm.stage2()` equals `{flag: None, roles: 0}`.
  - `test_houses_in_stage2_match_the_fingerprint`:
    - Open the world with `&stage2=houses`.
    - Assert `__mm.stage2()["roles"] > 0`.
    - Run the same today → Ctrl+Y → back → `setFuture(true)` sequence as `test_hochrhein_today_1952_and_future`.
    - Each of the three fingerprints has `differing(values, base["values"], base["unstable"]) == []` against `hochrhein`, `hochrhein-era` and `hochrhein-future`.
    - `page.errors == []`.
  - `test_style_reaches_stage2`: with `&stage2=houses`, switch the look the way the existing style test does. Then every mesh with `userData.stage2` has the same `material.flatShading` as `MESH[role]` or its layer twin.
- [ ] **Step 2:** run it → FAIL (`__mm.stage2` missing).
- [ ] **Step 3: implement** (see interfaces above).
- [ ] **Step 4: run:**
  - `tests/test_stage2_meshes.py` PASS.
  - `tests/test_world_fingerprint.py` PASS **unchanged**. If a stage-1 key moves, stop and report; do not re-record.
  - `tests/test_bake_roads.py` (it reads `geometryDigest`).
  - Commit and push.

### Task 3: gate and report

- [ ] Run the 14-file gate on the GPU browser against the same `main` commit. The known reds in #2242 must report identical values. Watch the per-file timeout: `test_bake_roads[light]` hangs over CDP, so run it separately.
- [ ] Report in the PR body, light, GPU browser, with and without `&stage2=houses`:
  - the `load` line and the `mem` line;
  - `gpu … calls`, which must be +role count with the flag and equal without it.
- [ ] No CHANGELOG entry (nothing changes for the player). Mark the PR ready and ask for the merge.
