# Zürich road-edge gap posts Implementation Plan (#2472)

Spec: `docs/superpowers/specs/2026-12-22-zuerich-road-edge-gap-design.md`. Base: `main` with PR#2420 merged (grid, K, F3 switch). Files under `poc/webgpu-zuerich/`. TDD: failing test first, minimum code, full node suite at the end. CHANGELOG entry (hand-written, timestamped `TZ=Europe/Zurich date '+%F %H:%M'`, bold keywords) under `[Unreleased]` in `poc/webgpu-zuerich/CHANGELOG.md`.

### Task 1: Pure gap module (classification, stats, line)
Files: create `js/zuerich-road-gap.js`, `tests/poc-zuerich-road-gap.test.mjs`.
- Test first (`node --test`): `gapColor_*` at -0.11, -0.1, 0.1, 0.1001, 0.3, 0.31 (blue/green/green/yellow/yellow/red, exact arrays above); `gapStats_empty_nNull`; `gapStats_three_meanMaxNear` (near = nearest sample's gap); `gapLine_empty` and `gapLine_values` (`gap near 0.12 m · mean 0.05 · max 0.31 · n 84`, `Fahrbahnrand` prefix is added by the window, not here); `GAP_OK/GAP_WARN` values.
- Implement `GAP_OK`, `GAP_WARN`, `gapColor`, `gapStats(edges, carX, carZ)`, `gapLine(stats)` as in #2422 `groundgap.js` (copy the logic, same names).
- Verify: `node --test tests/poc-zuerich-road-gap.test.mjs` green.

### Task 2: Edge sampling from the ribbon
Files: modify `js/zuerich-road-gap.js`, `tests/poc-zuerich-road-gap.test.mjs`.
- Test first with a synthetic road `{ pts: [[0,0],[10,0],[20,0]], w: 4 }` and `ground = (x,z) => 0.02*x` (plus a variant with a 0.5 m step beside the edge): `roadEdgeSamples_flatRoad_gapIsLift` (gap ~ 0.06 - slope*0.5 within 1e-6 on a flat ground = 0.06), `roadEdgeSamples_stepBesideEdge_gapIsStep` (ground 0.4 lower outside -> gap ~0.46, red), `roadEdgeSamples_bridge_skipped`, `roadEdgeSamples_beyondRadius_skipped`, `roadEdgeSamples_bothEdges_present` (samples at z = +w/2 and -w/2), 2 m spacing (count for the 20 m road).
- Implement `roadEdgeSamples(roads, cx, cz, r, ground, step = 2)` -> `[{ x, z, top, ground, gap }]`: per non-bridge road, `roadRibbon(pts, Math.max(w || 4, 2.5))` from `zuerich-geom.js` (positions: 6 floats per cross-section, edges at offsets 0 and 3), interpolate edge y as `ground(vertex) + ROAD_LIFT` (0.06, import from `zuerich-crossing-mesh.js`), outward = edge minus other edge, normalised, ground sampled 0.5 m out; keep samples within `r` of (cx, cz). Cap the result at 3000 (nearest first).
- Add `stiltTransforms(edges, rise = 0.3)` -> `{ matrices: Float32Array (16 per post), colors: Float32Array (3 per post) }`: x/z at the sample, y from `min(top, ground)` to `max + rise`, post width 0.12 m. Test: `stiltTransforms_post_spansLowToHighPlusRise`, `_colorMatchesGap`.
- Verify: node test green.

### Task 3: Instanced posts + remembered toggle in main.js
Files: modify `js/main.js`, `js/zuerich-road-gap.js` (add `createRoadGapPosts({ scene })`), `tests/poc-zuerich-road-gap.test.mjs`.
- Test first (pure part): `gridStore_roundTrip` with a fake storage object (`loadGrid(storage)` default false when empty/throws, `'1'` -> true; `saveGrid(storage, on)` writes `'1'`/`'0'`, swallows throws), key `zh-grid`.
- `createRoadGapPosts`: `THREE.InstancedMesh(new BoxGeometry(1,1,1) (translated so y spans 0..1), new MeshBasicMaterial(), 3000)`, `frustumCulled = false`, `renderOrder = 9`, `visible = false`, `update(x, z, view)` (rebuild only when the car moved >= 8 m or `force`; `view.roadsNear(x, z, 60)` -> samples -> transforms -> `setMatrixAt`/`setColorAt`, `count = n`, flag `needsUpdate`), `stats()`, `hide()`. Import `THREE` the way `zuerich-bridge-mesh.js` does (works for both backends).
- In `main.js` `setMetreGrid` (PR#2420): initial `gridOn = loadGrid(localStorage)` applied at startup through `setMetreGrid(gridOn, { silent: true })` (no spot label on load; checkbox follows via `debug.setGrid`); `saveGrid` inside `setMetreGrid`. Per frame next to `debug.tick(now)`: `gridOn ? posts.update(car x, z, view) : posts.hide()`. Expose `__poc.roadGap` = `{ shown, count, stats }`. `resetCar` / `__poc.reset` leave it alone (as the grid).
- The test reset in main.js (`zh-` keys removal) also clears `zh-grid`: fine, a reset means default off.
- Verify: node test green; page loads (Task 5).

### Task 4: Readout line in the F3 window
Files: modify `js/zuerich-debug.js`, `js/main.js`, `tests/poc-zuerich-road-gap.test.mjs`.
- Test first: `roadGapLine_prefix` -> `Fahrbahnrand gap near ...` for `n > 0`; empty stats -> `Fahrbahnrand: keiner in der Nähe` (German like the window).
- `createDebugPanel` gets option `roadGap = () => null` (stats or null); in `refresh` append the line after the `tileLine` when stats are non-null (grid off -> null -> no line). Wire `roadGap: () => (gridOn ? posts.stats() : null)` in main.js.
- Verify: node test green.

### Task 5: Browser check (one Playwright file)
Files: create `tests/test_zuerich_road_gap.py`, same fixture pattern as `tests/test_zuerich_metre_grid.py` (module-scope `grid_page` over `poc_backends.BACKENDS`; WebGPU params skipped unless `PW_CDP_ENDPOINT` and `PW_GPU_LOCAL_CHECKS=1`; WebGL2 runs on CI).
- `test_roadGap_defaultOff_noPosts`: fresh context -> `__poc.roadGap.shown` false.
- `test_roadGap_gridOn_postsAndLine`: start spot is on a road; press `KeyK`, open the window (`F3`), wait frames; `__poc.roadGap.count > 0`, `shown` true, `stats.n > 0`, the window text contains `Fahrbahnrand`; the posts' colours are green/yellow/red/blue (instanceColor values from `__poc`), `max >= near` numerically.
- `test_roadGap_remembered_afterReload`: K on, `page.reload()`, wait ready -> `__poc.grid` true, switch checked, posts shown; K off, reload -> off.
- `test_roadGap_gridOff_hidesPosts`: K again -> `shown` false, no Fahrbahnrand line.
- Run in the foreground: WebGL2 with `PW_ALLOW_SOFTWARE_GL=1`; WebGPU with `PW_CDP_ENDPOINT=... PW_GPU_LOCAL_CHECKS=1` locally (look at one GPU screenshot with the grid on). Do NOT run in the background.

### Task 6: Changelog and full suite
Files: modify `poc/webgpu-zuerich/CHANGELOG.md`.
- Entry: `- \`<timestamp>\` With the **grid** on (<kbd>K</kbd>), **posts** on the road edges show how far the road stands over the ground; the F3 window reads the **gap**, and the grid is **remembered** after a reload.`
- Run `node --test tests/` (full node suite) and the two grid Playwright files on WebGL2. Fix regressions before pushing.
