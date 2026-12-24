# Zürich aerial ground on the page (#2445) Implementation Plan

**Goal:** Terrain, roads and the coarse ground show the baked SWISSIMAGE colour, with no tile seams, within the memory and frame budget.

**Architecture:** One texture per loaded tile (decoded bitmap, `gc.webp`), swapped per mesh into the shared `terrain` and `roadSurface` materials. Tile edges are harmonised in the data by a post-bake script, so the shader pays nothing for seams. The coarse ground takes `ground-coarse.webp`.

**Spec:** `docs/superpowers/specs/2026-12-23-zuerich-aerial-ground-page-design.md`

## Global Constraints

- Only `pipeline/`, `poc/webgpu-zuerich/` and `tests/` change. No new dependency; do not edit `version.js`. Find code by the quoted text, not line numbers.
- Dispatch only once the maps are committed (`index.json` has `gnd`). Tasks 1-6 use synthetic maps; Task 7 needs the real ones.
- No Playwright in the pipeline run (no GPU browser): push, open the draft PR, say so, let the `Tests` workflow run the browser tests.
- A tile without `gnd`, or with a failed map request, looks as today. Tunnel floors, roofs, water and marking meshes get no aerial colour.
- Budget: 1.4 MB per tile map, 7.5 MB coarse, no tile build step over 25 ms, no new mesh, draw call or material.

## Review Focus

- The per-object texture swap reaches the GPU on WebGPU and `?webgl=1` (Task 5).
- Texture and bitmap disposed exactly once per tile, also on a cancelled fetch and a failed build (Tasks 3, 4).
- A road past its tile box shows its own tile's edge, not the far side (Task 2).

### Task 1: Harmonise the tile edges

**Files:** `pipeline/ground_edges.py`, `tests/test_ground_edges.py`

- [ ] Write failing tests on synthetic 512 px maps: two tiles 8 levels apart meet within 1 level on the shared edge; the centre of each tile is untouched; the gain clamps at 0.8-1.25; a corner multiplies both gains; a missing neighbour leaves that edge alone; running twice changes nothing more than rounding.
- [ ] Implement `harmonise(tiles_dir, grid) -> report`: strip mean of the outer 4 texels, per-channel gain to the mean of both sides, a 32 texel fade, rewrite `gc.webp` (quality 80), return the largest remaining edge difference. `main()` takes `--tiles` and `--index`, prints the report.
- [ ] Run `python -m pytest tests/test_ground_edges.py`. Commit.

### Task 2: Coordinate and weight maths

**Files:** `poc/webgpu-zuerich/js/zuerich-ground-map.js`, `tests/poc-zuerich-ground-map.test.mjs`

- [ ] Test, then write pure functions: `tileUv(x, z, origin)` = clamp((x - o) / 500) mapped to `(0.5 + 511 t) / 512`, v grows with z; `boxWeight(x, z, origin)` = 1 inside, 0 beyond 4 m outside; `coarseUv(x, z, frame)` = `(p - frameOrigin) / frameSize` with no half texel; `coarseWeight(entry)` = 0 without `gnd`. Cases: box edges, a neighbour's shared edge, 202 m outside, frame 23 x 15.
- [ ] Run `node --test tests/poc-zuerich-ground-map.test.mjs`. Commit.

### Task 3: Load the colour map

**Files:** `poc/webgpu-zuerich/js/zuerich-tile-fetch.js`, `poc/webgpu-zuerich/js/zuerich-streamer.js`, `poc/webgpu-zuerich/js/zuerich-tiled-world.js`, `poc/webgpu-zuerich/js/main.js`, `tests/poc-zuerich-tile-fetch.test.mjs`, `tests/poc-zuerich-streamer.test.mjs`

- [ ] Test: `fetchTile` with no `gnd` returns `ground: null` and makes no map request; with `gnd` it returns the bitmap (`createImageBitmap`, `premultiplyAlpha: 'none'`, `colorSpaceConversion: 'none'`); a failed map request logs a warning and gives `ground: null` while the tile still loads (own catch, outside the `Promise.all`).
- [ ] Pass the tile's index entry in from `main.js`'s `fetchTile`. The tile record takes the bitmap before `detailJob` clears `layer.files`. Close the bitmap when a tile leaves the plan during its fetch and when its build throws (test both).
- [ ] Run the two test files. Commit.

### Task 4: Texture per tile, assigned and disposed

**Files:** `poc/webgpu-zuerich/js/zuerich-ground-texture.js`, `poc/webgpu-zuerich/js/zuerich-tile-mesh.js`, `tests/poc-zuerich-ground-texture.test.mjs`

- [ ] Test with the injected fake `lib`: `makeGroundTexture(bitmap)` is sRGB, `flipY = false`, mipmaps on, anisotropy 4; `groundPlaceholder()` is 1 x 1 with alpha 0 and the same colour space, type and filters; at the end of `buildTile` every mesh using the `terrain` or `roadSurface` material (including `tunnel-apron` and `cutting-floor`) gets `userData.groundColour`, no other mesh does; `disposeTile` disposes the texture once and closes the bitmap.
- [ ] Implement, wire into `buildTile` and `disposeTile`. Run the test and `tests/poc-zuerich-tiles*.test.mjs`. Commit.

### Task 5: The shader, both backends

**Files:** `poc/webgpu-zuerich/js/zuerich-materials.js`, `poc/webgpu-zuerich/js/zuerich-ground.js`, `tests/test_zuerich_ground_colour.py`

- [ ] First, the check the spec calls for: a Playwright test (GPU browser, `PW_CDP_ENDPOINT`) that loads two neighbouring tiles with synthetic one-colour maps (red, blue) and reads pixels from each on WebGPU and `?webgl=1`. If the swap does not reach the GPU on either backend, stop and use one material per tile from the material cache; say so in the PR.
- [ ] `texture(placeholder, uv).onObjectUpdate(({ object }) => object.userData.groundColour ?? placeholder)` with `uv` from Task 2 as a TSL function of `positionWorld.xz` and the `tileCell` origin; weight = sampled alpha times `boxWeight`.
- [ ] Terrain: mix the vertex colour with `AERIAL_GAIN` (start 0.22, linear) times the sample; drop the `patch` noise, keep `furrow`, the wet darkening and the metre grid. Road: the sample replaces the asphalt pair's mean, grit stays as a factor around 1 (start 0.5 of today's range); wet darkening, puddles, roughness, normals, canyon bounce unchanged. `createTunnelFloorMaterial` gets no texture node. Do not touch `emissiveNode`.
- [ ] Run `node --test tests/poc-zuerich-metre-grid.test.mjs` and the new test on the PR's workflow. Commit.

### Task 6: Coarse ground

**Files:** `poc/webgpu-zuerich/js/zuerich-tile-mesh.js`, `poc/webgpu-zuerich/js/main.js`, `tests/poc-zuerich-coarse-ground.test.mjs`

- [ ] Test: each coarse mesh carries a per-vertex weight attribute from `index.tiles[id].gnd` (0 keeps today's colours, so a tile the bake left black does not turn black); a failed `ground-coarse.webp` request leaves the coarse ground as today.
- [ ] `buildCoarseTiles` takes the coarse bitmap; one shared texture, `coarseUv` from Task 2, the same shader path as the terrain. Load it in `main.js` with its own catch. Run the test. Commit.

### Task 7: Measure, tune, credits

**Files:** `CREDITS.md`, `poc/webgpu-zuerich/CHANGELOG.md`, `tests/test_zuerich_ground_budget.py`

- [ ] On the GPU browser with the real maps at the Limmatquai, WebGPU and `?webgl=1`: console empty; no seam close up or from a distant view; bridges and a water edge look right; load, unload, reload returns to the same `renderer.info.memory` counts and textures equal loaded tiles + 1; frame time within 1 ms of main, also while tiles stream in; no build step over 25 ms.
- [ ] Tune `AERIAL_GAIN` and the grit share from the screenshots (send them early); write the final values into the spec.
- [ ] `CREDITS.md` and the PoC `CHANGELOG.md` (hand-written, timestamped, newest first) name SWISSIMAGE © swisstopo. Commit and push.
