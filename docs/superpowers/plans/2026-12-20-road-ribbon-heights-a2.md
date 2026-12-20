# A2: baked road ribbon heights (the `roads` stage decoded, not computed) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The `roads` load stage (~9.7 s on the maintainer's Tab A8, light) shrinks to the cheap part, with the drawn world bit-identical.

**Architecture:** A CPU profile of `roads` on the GPU browser (light, `main` 632b977a) shows `buildRoadSurfaces` 3.89 s, of which `ribbonData` 3.56 s, almost all in the edge heights: `ribbonLift` 2.83 s and `hAt` 2.66 s (`roadHeightFn` → `profileWeight`/`yieldWeight`). The strip's x/z frame (resample, mitre normals, clip) is cheap. So the bake stores **only each road ribbon's final edge heights `hl`/`hr` (after the lift) as float32**; the browser computes the frame live, takes the baked heights, and runs the unchanged rest (`lim` surface extension, `stripData`, `registerSurface`). `stripData` copies heights into `pos`, which `geoOf` stores in a `Float32BufferAttribute`, so a float32 height is the exact value the GPU gets today: the road geometry stays bit-identical; only `surf.hl/hr` (float64 today) move by ≤ 3e-5 m.

**Tech Stack:** vanilla ES modules, three.js r187 (importmap), Node `node --test`, Playwright browser tests.

**Spec:** `docs/superpowers/specs/2026-12-19-two-stage-build-design.md` (Track A, item 2: the road ribbons; the cut network ARMS/WALLS/SLOPES is **not** in this plan, it follows as A3 after the tablet measurement), conventions from `docs/superpowers/specs/2026-12-19-road-bake-design.md` (RPB1).

## Global Constraints

- The finished world must not change: `tests/test_world_fingerprint.py` passes **without** re-recording. If a probe moves, stop and report (do not re-record).
- No `rr` / `rnd` draws in the roads stage today; none may be added.
- Bake conventions: same file per profile (`data/bake_hochrhein_<profile>_roads.bin`), key chained to the terrain key (`roadBakeKey`), `ROAD_BAKE_VERSION` bumped to 2 (RPB2; an RPB1 file is rejected like a bad magic → whole roads bake live), per-road live fallback, `node pipeline/bake_roads.mjs --check` drift test.
- Budget ≤ 5 MB **gzip-transferred** for all light bake files together (today 2.93 MB: `pipeline/bake_fields.mjs` prints the total). Report raw and gzip sizes per profile in the PR. Full gets the same section if its total stays ≤ 5 MB; otherwise light only (say so in the PR).
- Pure modules stay pure: `hochrhein-roadbuild.js` and `roadbake.js` import no three.js (`tests/roadbuild.test.mjs` enforces it).
- Float32 lesson from A1 (PR#2293): reproduce three.js's float32 roundings exactly where the live path has them; test with real-world coordinates, not a grid at 0.

## Review Focus

- A road whose live frame has a different sample count than the baked record (OSM drift) must build live, not crash or misalign.
- Clipped roads (`roadClipFn`, dual carriageways #1231, tapers): `surf.hl/hr` are the linear extension of the baked drawn heights; `DUAL_DRAWN` gets the baked `hl/hr`.
- Bridges (`L && r.bridge`) are skipped exactly as today; roads with `onTerrain` false do not exist in `buildRoadSurfaces` (all pass `onTerrain = true`).
- Markings and discs are baked from a road stage that used the **baked** heights, so the browser's `SURF_GRID` and the bake agree.
- `emit(r, d)` order and roles (`motorway`, `gravel`, `roadOsm`, `road`, `ERA_COLLECT`) unchanged.

---

### Task 1: split `ribbonData` into frame + heights + finish (behaviour-neutral)

**Files:** Modify `hochrhein-roadbuild.js` (`ribbonData`, `buildRoadSurfaces`). Test: `tests/roadbuild.test.mjs`.

**Interfaces (produces):**
- `ribbonFrame(src, hw, resampled, clip) -> { pts, left, right, dist, lim }` (`lim` = `{ l, r, ext }` or null; `resampled` = `onTerrain || hFn` today).
- `ribbonHeights(frame, hAt, onTerrain) -> { hl, hr }` (the edge heights incl. the `ribbonLift` lift).
- `ribbonFinish(frame, hl, hr, hw, tileLen) -> { pos, nrm, uv, surf, drawn }` (the `shl/shr` extension, `stripData`, the return object).
- `ribbonData` = the three composed; `markData` keeps calling `ribbonData`.
- `buildRoadSurfaces(ROADS, emit, heightsFor = null)`: `heightsFor(r, roadIndex, frame) -> { hl, hr } | null`; null → `ribbonHeights` live.

- [x] **Step 1:** test `ribbonData` before/after the split is deep-equal for every road of a small fixture and, via `pipeline/hochrhein-node.mjs` `loadHochrheinNode({ fitN: 2, baked: true, roads: true })`, for all light roads: record each road's `{pos, surf, drawn}` from the current code first (write the expected output from the unsplit function in the same test run by keeping a private copy of the old body in the test, with a comment saying why).
- [x] **Step 2:** split; `node --test tests/roadbuild.test.mjs tests/roadbake*.test.mjs` PASS. Commit + push, open the draft PR.

### Task 2: RPB2 — ribbon heights section

**Files:** Modify `roadbake.js` (encode/decode, `ROAD_BAKE_VERSION = 2`), `pipeline/bake_roads.mjs`. Test: `tests/roadbake.test.mjs`, `tests/roadbake-drift.test.mjs`. Regenerate `data/bake_hochrhein_light_roads.bin` (and full per the budget rule).

**Interfaces (produces):** decoded bake gains `ribbons: Map<roadIndex, { n, hl: Float32Array, hr: Float32Array }>` (`roadIndex` = index in `L.roads` as `buildRoadSurfaces` iterates it; `n` = sample count).

- [x] **Step 1: failing tests:** round-trip of a ribbon record (heights equal as float32, `n` exact); an RPB1 buffer is rejected with the same error path as a bad magic; bake test: for every light road, baked `hl/hr` equal `Math.fround` of the live `ribbonHeights` output.
- [x] **Step 2:** implement; in `bake_roads.mjs` compute heights live, then **rebuild the road stage with `heightsFor` reading the just-encoded-and-decoded heights** and compute marks/discs from that `ROAD_SURF` (so marks see the browser's surfaces). `--check` compares heights within 0.01 m plus the existing checks.
- [x] **Step 3:** `node pipeline/bake_roads.mjs` regenerates; `--check` exits 0; print raw/gzip sizes and the light total (terrain + fields + roads).

### Task 3: the browser uses the baked heights

**Files:** Modify `game.js` (~2484–2540: the roads stage, `roadBake()` hook). Test: `tests/test_bake_roads.py`.

- [ ] **Step 1: failing browser test** in `tests/test_bake_roads.py`: `roadBake()` reports `ribbons: { n, live }` with `live == 0` on a normal load and `source == 'live'` with `?nobake=1`; the road roles' `geometryDigest` entries (`window.__mm.geometryDigest`) are **equal** between baked and `?nobake=1` (bit-identical drawn geometry), for `gfx=light` (and `full` if baked).
- [ ] **Step 2:** pass `heightsFor` from the decoded bake (only when the header key and profile match, as for marks); a record whose `n` differs from `frame.pts.length` → `null` (live) and counted in `ribbons.live`.
- [ ] **Step 3:** run `tests/test_bake_roads.py`, `tests/test_world_fingerprint.py` (must pass unchanged), `tests/test_dual_carriageway.py`, `tests/test_junction_taper.py`, `tests/test_suedspange.py`. Commit + push.

### Task 4: measure and report

- [ ] Time the `roads` stage before/after (`?gfx=light&debug`, the debug panel's `load` line or the console's stage timing), same machine both sides; report it and the bake sizes in the PR body. Add a CHANGELOG entry under `[Unreleased]` (player-facing: loading on weak devices is faster).
