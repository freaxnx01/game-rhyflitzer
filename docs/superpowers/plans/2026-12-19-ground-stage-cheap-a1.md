# A1: a cheap `ground` stage (baked field topology, patches built directly) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The `ground` load stage (14 s on the maintainer's tablet, light) costs a fraction, with the world unchanged.

**Architecture:** A CPU profile of `ground` on the GPU browser (light, 2026-12-19) shows where the time goes:
`fieldMeshes` 3.0 s incl. `fieldTopology` 1.4 s (triangulate + subdivide, recomputed although the heights are baked) and
`drapeFieldBaked` 1.7 s; `patchGeo` 2.7 s (one `THREE.PlaneGeometry` + `snapSeams` + `computeVertexNormals` per cut/fit
cell, then merged); the base lattice's `groundVertex` only 0.85 s. Task 1 adds the field topology to the light field bake
so the browser skips `fieldTopology`; Task 2 builds all cut/fit patches straight into typed arrays in a pure module,
bit-identical to today's per-cell three.js path.

**Tech Stack:** vanilla ES modules, three.js r187 (importmap), Node `node --test`, Playwright browser tests (GPU browser).

**Spec:** `docs/superpowers/specs/2026-12-19-two-stage-build-design.md` (Track A, A1), conventions from
`docs/superpowers/specs/2026-12-18-pipeline-bake-design.md`.

## Global Constraints

- The finished world must not change: `tests/test_world_fingerprint.py` unchanged; if Task 1's float32 point storage
  moves anything, re-record once (interactive, `RECORD_WORLD_FINGERPRINT=1` then `=2`) only with no discrete probe change
  and heights ≤ 1 cm, and say so in the PR.
- Never touch the seeded `rr` / `rnd` sequence (the 40 decorative fields at game.js ~2439, houses, trees). House colours
  must stay the same.
- Baked data: bake key chained to the terrain key, per-item live fallback, `--check` drift test in CI, the format
  version bumped. Budget ≤ 5 MB **transferred** for all light bake files together (today 2.51 MB); report raw and gzip
  sizes in the PR.
- No npm packages, no headless Chromium in the pipeline scripts.

## Review Focus

- A parcel whose stored topology point count no longer matches (data drift) must drape live, not crash.
- The 1952 fields (`L.eraFields`, list 1) take the baked path too, not only today's.
- Crossing bands (`splitByBands`, the future layer) must still split baked parcels exactly as before.
- A cut cell inside the cave system is drawn by `cellTris`, not by the new patch builder.
- A patch next to a coarser neighbour keeps its seam snapped (`snapSeams`, #1243) — no slits.

---

### Task 1: field topology in the light field bake (FPB2)

**Files:**
- Modify: `fieldbake.js` (FPB2: per record also `pts` as float32 x,z pairs and `tris` as uint32 triples), `pipeline/bake_fields.mjs`,
  `fielddrape.js` (`drapeFieldBaked` takes an optional baked topology), `game.js` (~2451–2460, pass it through)
- Test: `tests/fieldbake.test.mjs`, `tests/bake_fields.test.mjs`, `tests/fieldbake-drift.test.mjs`; regenerate `data/bake_hochrhein_light_fields.bin`

**Interfaces:**
- Produces: `decodeFieldBake(u8)` records gain `pts: Float32Array` (2 per point) and `tris: Uint32Array` (3 per triangle);
  `drapeFieldBaked(f, y, opts, topo = null)` uses `topo` (`{ pts: [[x, z]...], tris: [[a, b, c]...] }`) instead of
  calling `fieldTopology` when `topo` is given and `topo.pts.length === y.length`.

- [ ] **Step 1: Failing tests:** `fieldbake.test.mjs` round-trips a record with `pts`/`tris` (x,z equal as float32,
  indices exact, version `FPB2`); a `FPB1` buffer is rejected with the same error path as a bad magic (the browser then
  drapes live). `bake_fields.test.mjs`: for every light parcel the baked `pts`/`tris` equal `fieldTopology(f, opts)`'s
  output (x,z within float32 rounding, tris exact). Add a check that `drapeFieldBaked(f, y, opts, topo)` returns the
  same `draped` as `drapeFieldBaked(f, y, opts)` for a sample of 50 parcels (coordinates within 1e-3 m).
- [ ] **Step 2:** `node --test tests/fieldbake.test.mjs tests/bake_fields.test.mjs` → FAIL (no `pts`).
- [ ] **Step 3:** implement FPB2 encode/decode, bake it in `pipeline/bake_fields.mjs`, bump `FIELD_BAKE_VERSION`, thread
  `topo` through `drapeFieldBaked` and `fieldMeshes`. Run `node pipeline/bake_fields.mjs` to regenerate the file.
- [ ] **Step 4:** node tests above + `tests/fieldbake-drift.test.mjs` PASS; `node pipeline/bake_fields.mjs --check` exits 0.
- [ ] **Step 5:** browser: `tests/test_bake_fields.py`, `tests/test_fields.py`, `tests/test_field_depth.py`,
  `tests/test_plattform_field.py` green. Commit + push, open the draft PR.

### Task 2: cut/fit patches built straight into typed arrays

**Files:**
- Create: `groundpatches.js` (pure: no three.js, no DOM)
- Modify: `game.js` ~2386–2420 (`cellRes`, `snapSeams`, `patchGeo` and the two loops over `CUT_CELLS` / `FIT_CELLS`)
- Test: `tests/groundpatches.test.mjs`

**Interfaces:**
- Produces: `buildPatches(cells, { grid, groundVertex, cellRes, flipsFor }) -> { position: Float32Array, normal:
  Float32Array, uv: Float32Array, color: Float32Array, index: Uint32Array }` — `cells` is the ordered list
  `[{ i, j, n }]` in today's push order (all non-cave `CUT_CELLS` keys with `CUT_N`, then `FIT_CELLS` with `FIT_N`);
  `groundVertex(x, z) -> { h, c: { r, g, b } }`; `flipsFor(i, j) -> Uint8Array | null`.
- game.js keeps cave cells on `cellTris` and pushes **one** geometry from `buildPatches` into `parts.grass` in place of
  the per-cell `patchGeo` geometries.

- [ ] **Step 1: Failing test** `tests/groundpatches.test.mjs`: node cannot import three.js (importmap; see
  `tests/cubshape.test.mjs:1`), so the test carries a small reference port of three r187's `PlaneGeometry` vertex/index
  loop, `rotateX`/`translate` and `computeVertexNormals` (indexed branch), copied from
  `https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.core.js` with a comment naming the version. For a small grid
  with a cut cell (n = CUT_N, with flips), a fit cell (n = 2) next to a coarse cell and next to each other, compare
  `buildPatches` against today's `patchGeo` reference (PlaneGeometry → flips → rotateX(-π/2) → translate →
  groundVertex heights, uv `((x - x0) / 20, (z0 + GD - z) / 20)`, colours → `snapSeams` → `computeVertexNormals`,
  then `mergeGeometries` order): position, normal, uv, color arrays **===** element-wise, index equal after the merge
  offsets.
- [ ] **Step 2:** `node --test tests/groundpatches.test.mjs` → FAIL (module missing).
- [ ] **Step 3:** implement `buildPatches` (per cell: grid of (n+1)² vertices in PlaneGeometry's order, flips as in
  `patchGeo`, heights/colours from `groundVertex`, seam snapping via the existing `snapSeamEdge` (move `snapSeams` into
  the module), per-cell area-weighted normals exactly as three's `computeVertexNormals` on an indexed geometry, then
  appended with an index offset). Wire it into game.js.
- [ ] **Step 4:** node test PASS; `node --test tests/*.test.mjs` no new failures vs `main`.
- [ ] **Step 5:** browser: `tests/test_world_fingerprint.py` (unchanged), `tests/test_junction_taper.py`,
  `tests/test_road_underpass.py`, `tests/test_underpass.py`, `tests/test_tlm_heights.py` — no new failures vs `main`
  (known reds in #2242 must report identical values). Commit + push.

### Task 3: measure and report

- [ ] `tools/load_peak.py` is not needed; time the `ground` stage before/after on the GPU browser if available
  (`?gfx=light`, the debug panel's `load` line or the console's "the ground stage took … ms"), otherwise SwiftShader
  with the same method on both sides. Report before/after and the bake file sizes (raw, gzip -9) in the PR body.
