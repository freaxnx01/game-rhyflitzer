# Road bake step 2: baked markings and road discs, both profiles (#2240) Implementation Plan

**Goal:** The `markings` window decodes `data/bake_hochrhein_<profile>_roads.bin` instead of computing heights (G2 ≤ 1.5 s GPU browser), with live fallback, key chaining and a CI drift check.

**Design:** `docs/superpowers/specs/2026-12-19-road-bake-design.md` (Step 2, G2–G6, No regressions). Builds on #2239 (`hochrhein-roadbuild.js`: `makeRoadBuild` → `ribbonData`, `markData`, `discY`, `markingRuns`, `endDiscs`, `junctionDiscs`; `pipeline/hochrhein-node.mjs`: `loadHochrheinNode({ fitN, baked, roads })`, `ringXZ`). Pattern: `fieldbake.js`, `pipeline/bake_fields.mjs`, `tests/fieldbake-drift.test.mjs`, `tests/test_bake_fields.py`. **Re-check every name with `sed -n`/`grep` first** (written against the PR#2243 branch).

**Measured (Node, #2243 branch, 2026-12-19), same in both profiles:** 3 keys in first-seen order `white33`, `yellow33`, `white10`; 1073 runs, 373,308 marking vertices = 63,291 strip samples; discs 10,310 (7,192 ends + 3,118 junctions) × **60** vertices (`RingGeometry(0, r, 14, 3)` = 4 × 15, not ~43). Disc offsets to centre height −8.0…+4.1 m. Projected file: markings 0.79 MB raw / 0.21 MB gzip, discs 1.37 / 0.32 → **~2.2 MB raw, ~0.54 MB transferred per profile**. Totals: full 2.42 + 0.54 ≈ 3.0 MB, light 1.54 + 0.49 + 0.54 ≈ 2.6 MB (≤ 5 MB).

## Global constraints

- `roadbake.js` and `hochrhein-roadbuild.js` stay pure (no `three`, DOM, fetch).
- Baked and live geometry come from the **same** expansion code (`stripData`, Task 1); no second copy.
- Order kept: marking records in `markingRuns` order, discs `endDiscs` then `junctionDiscs` (geometry digest order).
- Do **not** touch `tests/world_fingerprint/`. Fingerprint re-record pending — interactive session before merge; the 14-file regression gate is run there too, not by the pipeline.
- Run only `node --test tests/*.test.mjs` and `python -m pytest tests/test_bake_roads.py -q`, foreground, timeout ≥ 1500 s. Never the full browser suite.
- Heavy Node runs: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 node …` where available.

### Task 1: `stripData` — the shared quad expansion

**Files:** `hochrhein-roadbuild.js`, `tests/roadbuild.test.mjs`

1. Failing test: `stripData(left, right, hl, hr, dist, tileLen)` returns `{ pos, nrm, uv }` equal (exact) to `ribbonData(...)`'s `pos/nrm/uv` for a marking run from `markingRuns` (left/right/hl/hr read back from `pos`: A = quad i corner 0, B = corner 1, last sample from the last quad's D/C).
2. Move the final `pos/uv/nrm` loop of `ribbonData` **verbatim** into `stripData`; `ribbonData` calls it. Export it in the factory's return (or top-level, it needs no closure). Behaviour-neutral.

### Task 2: `roadbake.js` codec (RPB1)

**Files:** `roadbake.js`, `tests/roadbake.test.mjs`

1. Failing tests: round-trip of 2 marking records + 2 disc records (values within 0.005 m, `dist` within 0.001 m, order/keys/flags exact); `ROAD_BAKE_VERSION` mismatch throws; an int16 overflow in encode throws (fail fast, like `fieldbake.js` `toCm`); `roadBakeKey(terrainKey)` = `` `${terrainKey}-r${ROAD_BAKE_VERSION}` ``.
2. API: `encodeRoadBake({ terrainKey, profile, keys, marks, discs })` → `Uint8Array`; `decodeRoadBake(u8)` → `{ header, marks, discs }`.
   - Header JSON (length-prefixed, as `fieldbake.js`): `format: 'RPB1'`, `version`, `key` (= `roadBakeKey`), `terrainKey`, `profile`, `keys` (`[{ key, spec }]` in first-seen order), 500 m `tiles` with offsets, `counts`.
   - Records grouped by the 500 m tile of their first point, each carrying its global `order` (u32); decode returns them sorted by `order`.
   - Mark record: `order`, `keyIndex` u8, `modern` u8, `tileLen` f32, `n` u32, first sample as int32 cm (`lx, lz, rx, rz, hl, hr`), then per sample int16 cm deltas of those six to the previous sample + uint16 mm delta of `dist`.
   - Disc record: `order`, `x, z, r` f32, `modern` u8, `n` u8, `yRef` f32 (height at centre), `n` × int16 cm offsets.
3. Header comment: bump `ROAD_BAKE_VERSION` on any change to `hochrhein-roadbuild.js` output, `markLines`/`keptRuns`/`surfFolds`/`surfTriAt`, or the disc ring.

### Task 3: `pipeline/bake_roads.mjs [--check]`

**Files:** `pipeline/bake_roads.mjs`, `pipeline/hochrhein-node.mjs`, `data/bake_hochrhein_full_roads.bin`, `data/bake_hochrhein_light_roads.bin`

1. `bakeRoads(profile)`: `loadHochrheinNode({ fitN, baked: true, roads: true })` (baked terrain = what the browser uses with this file, C4); `terrainKey` = decoded terrain bake key (export it from the loader's return if not exposed). Marks: `RB.markingRuns(L.roads, ROAD_SURF)` → per run read samples from `data.pos` (as Task 1) and `dist` from `data.surf.pts` arc length (centre = midpoint, no clip in `markData`). Discs: for each `endDiscs` then `junctionDiscs` item, heights `RB.discY(x, z, 0.05)` at every `ringXZ(x, z, r)` point, `yRef` = `discY` at centre. Use `Math.fround` x/z/r for the ring so Node samples where the browser will.
2. Writes both files; `--check` compares in memory against the committed files like `bake_terrain.mjs` (key, counts, values ≤ 0.01 m) and exits 1 with `re-run node pipeline/bake_roads.mjs`.
3. Prints per profile: counts, raw and gzip size (`zlib.gzipSync` level 9). Run it, commit both `.bin`.

### Task 4: drift test

**Files:** `tests/roadbake-drift.test.mjs`

Mirror `tests/fieldbake-drift.test.mjs` for both profiles: committed vs fresh `bakeRoads` — same key and terrainKey, same counts/keys, every value ≤ 0.01 m; message `road bake is stale: run node pipeline/bake_roads.mjs`. Stale bake fails CI (`node --test tests/*.test.mjs` in `tests.yml` picks it up).

### Task 5: browser load with fallback

**Files:** `game.js`

1. Next to `BAKE_FETCH`: `ROAD_FETCH = BAKE_FETCH ? fetch(\`./data/bake_hochrhein_${GFX.profile}_roads.bin\`)… : null` (same `.catch(() => null)`).
2. In the `markings` stage, `if (L)`: decode inside try/catch; use only if `BAKED` and `header.terrainKey === BAKED.header.key` and `header.profile === GFX.profile`, else `ROAD_BAKE_REASON` (`'disabled by ?nobake=1'`, `'terrain built live'`, `'fetch failed'`, `'terrain key mismatch'`, `'decode failed (…)'`); `console.info`/`console.warn` like the terrain bake.
3. Baked markings: materials from `header.keys` (same loop as live), each record → `geoOf(RB.stripData(...))` with `userData`-free geometry, pushed to `geos`/`geosModern` in order; merge as today. `RB.markingRuns` does not run.
4. Discs: split `disc()` into ring + heights + finish so both paths share it (no flag argument): `ringGeo(x, z, r, seg)`, `finishDisc(g, x, z, r, role, c)` (DISC_GRID `tris`, uv scale, colorize, push). Live: heights via `RB.discY`. Baked: `y = yRef + off/100` per vertex; if `rec.n !== p.count` → live heights for that disc, count it in `ROAD_BAKE_LIVE`. `ERA_COLLECT = rec.modern` around each as today. `RB.endDiscs`/`RB.junctionDiscs` do not run on the baked path.
5. `window.__mm.roadBake = () => ({ source, reason, key, marks: { runs, verts }, discs: { n, live }, sample })` — `sample`: positions of every 50th mark record's first 6 vertices and every 500th disc's `tris`.

### Task 6: browser test

**Files:** `tests/test_bake_roads.py`

Mirror `tests/test_bake_fields.py` (skip unless world + all bakes exist). For `gfx=light` and `gfx=full`: normal load → `source == 'baked'`, `discs.live == 0`, no page errors; `&nobake=1` → `source == 'live'`; both agree on `marks`/`discs` counts and every `sample` value within 0.01 m. Run in the foreground.

### Task 7: CHANGELOG

**Files:** `CHANGELOG.md`

Under `[Unreleased]` → `### Changed`, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`, German + indented `- en:` line, e.g. „Die **Strassenmarkierungen** und **Kreuzungsscheiben** kommen jetzt **vorgebacken** aus der Pipeline: die Welt lädt einige Sekunden schneller, besonders auf schwachen Tablets." / en: "Road **markings** and **junction discs** now come **pre-baked** …".

### Task 8: verify and PR

**Files:** none (verification only)

1. `node pipeline/bake_roads.mjs --check` exits 0; `node --test tests/*.test.mjs` green; `python -m pytest tests/test_bake_roads.py -q` green (foreground).
2. PR body: raw + transferred size per file (`gzip -9 -c f | wc -c`) and per-profile totals vs 5 MB; max baked-vs-live difference from the test; the line **"fingerprint re-record pending — interactive session before merge (plus the 14-file regression gate)"**. `Closes #2240`.
