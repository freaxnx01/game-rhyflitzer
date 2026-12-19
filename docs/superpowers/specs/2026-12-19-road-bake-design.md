# Pipeline bake, part 2: the road stage in Node, markings and discs baked (#2200)

Status: draft 2026-12-19. Epic #2200. Follows `docs/superpowers/specs/2026-12-18-pipeline-bake-design.md` (part 1: terrain
patches #2215, light fields #2212 — merged) and reuses its conventions (bake key, fallback, drift check, C1–C7).

## Intent

After part 1 the maintainer's Galaxy Tab A8 loads in ~55 s (was ~80 s). The next big block is the `markings` window: on the
GPU browser (light) **6.4 s**, profiled 2026-12-18 — `markGeo` 2.55 s (per-vertex road-surface heights) and the junction /
road-end discs (`disc`) 2.50 s (per-vertex `max(terrainH + 0.05, roadSurfH + 0.01)`), ~1.4 s rest. On the tablet that is
~10–12 s. Like the terrain, all of it depends only on committed data and code. #2234 (cheaper `surfTriAt`) trims ~1.5 s of
it at runtime; this design removes the window's height work altogether.

Everything here needs the **road stage reproducible in Node**: the road ribbons (`ROAD_SURF`, `SURF_GRID`), the deck seating
that runs right after them, and the clip / profile closures. That extraction is also the basis for baking the cut network
(`ARMS`, still ~3 s of `terrain`) later.

## Goals

- G1. `game.js`'s road-stage geometry maths runs in plain Node, behaviour-neutral (fingerprint unchanged, no re-record).
- G2. The `markings` window (markings + end / junction discs) on the GPU browser drops from ~6.4 s to **≤ 1.5 s** in both
  profiles, by decoding baked data instead of computing heights.
- G3. Both profiles are baked (heights read `terrainH`, which depends on `fitN`): `bake_hochrhein_<profile>_roads.bin`.
- G4. Download: what counts is the **transferred** size. GitHub Pages already gzips `.bin` (full terrain 4.45 MB raw →
  2.44 MB transferred, light fields 0.70 → 0.49 MB, measured 2026-12-18). Budget per profile stays **≤ 5 MB transferred** for
  all bake files together (part 1 design G4); the PR reports raw and transferred sizes.
- G5. Fallback as in part 1: missing / undecodable / key mismatch → live build; the roads file carries the terrain bake's key
  and is used only together with it (C4). Per-item fallback where a count does not match (as the fields do per parcel).
- G6. Baked vs live within the quantisation step (≤ 1 cm), checked by a Node test and the drift check.

## Non-goals

- Baking `ARMS` / `WALLS` / `SLOPES` (the live cut network) and the road ribbons themselves (`roads` stage ~2.4 s): a later
  part 3, decided after G2 is measured. This design only makes them reachable (G1).
- The `bridges` stage geometry, houses, trees, props.
- Frame-rate work on weak devices (next topic, needs tablet fps numbers first).

## Anti-goals

- Same as part 1: no visible change (seams between disc and ribbon, markings floating or sinking), no second copy of the
  geometry code, no headless Chromium, no silent staleness, no npm packages.

## Constraints (from the code, 2026-12-18 recon)

- Road stage: `game.js:2300-2345`. Per road `ribbon(...)` → `ribbonGeo` (772) → `registerSurface(sf)` into `SURF_GRID`;
  then `seatGenericEnds` / `seatApproachEnds` / `fillTlmDecks` (pure, in `PREP`) **mutate `OSM_BRIDGES`** from `roadTopH`.
  Markings loop 2318-2330, end discs 2334, junction discs 2344 (`L.junctions`, 3265), `disc` at 838 (`RingGeometry(0, r, 14,
  3)`, ~43 vertices, also fills `DISC_GRID` with world-space `tris` that car physics reads via `discSurfH`).
- Closures to extract (free variables listed in the recon): `resample` (714), `ribbonGeo` (772, THREE only for the container),
  `roadHeightFn` (2308), `dualClipFn` / `roadClipFn` / `onProfile` (2309-2312), `markGeo` (793), the height part of `disc`,
  `junctionR` / `oldRoadNear` / `overCut`. Most of what they read already exists in Node (`PREP`, `HW.surfaces`, `ROAD_GRID`,
  `onBridge` with `approach` flags).
- Runtime state: only layer routing (`ERA_COLLECT`, `r.modern`: 1079 of 3674 roads) — geometry does not depend on it, but the
  bake must keep the modern / old split per mesh and the `modern` flag on `DISC_GRID` items.
- Sizes (from `world_hochrhein.json`): ~98 km of marked line (≈ 24.6k samples at 4 m plus fold vertices), ~10k discs
  (≈ 430k vertices).

## How (decided)

### Step 1 — extract the road stage (behaviour-neutral)

Move the closures above into a pure module (name builder's call, e.g. `hochrhein-roadbuild.js`) that returns plain / typed
arrays; `game.js` wraps the results in `BufferGeometry` and does `colorize` / `push` / layer routing as today. Extend
`pipeline/hochrhein-node.mjs` so Node builds `ROAD_SURF` / `SURF_GRID`, runs the deck seating, and can produce the marking
runs and disc heights. Verbatim move, same order (part 1 C2); fingerprint identical. Lands after #2234 (same functions).

### Step 2 — bake markings and discs

- **Markings:** store per merged mesh (key = `color+dash+gap` × modern / old) the final ribbon vertex data the browser
  would build — positions quantised (x, z cm relative to a 500 m tile origin or the mesh's bbox, y int16 cm relative to a
  per-run base; builder's call by measured size) plus whatever of `uv` is not cheaply derivable (v = arc length / period is
  derivable from positions). Normals are constant (0, 1, 0) and not stored. The browser builds the three or so marking meshes
  directly from the arrays; `markLines` / `roadClipFn` / `resample` / `keptRuns` / `markGeo` do not run.
- **Discs:** store per disc (in build order: road ends, then junctions) its centre, radius, modern flag and the ~43 vertex
  heights (int16 cm relative to the centre's height). The browser rebuilds the `RingGeometry` xz from `(x, z, r)`, applies
  the heights, fills `DISC_GRID` with the same `tris`, and merges as today. A disc whose stored vertex count does not match
  the ring falls back live for that disc.
- One file per profile, sectioned like part 1 (500 m tiles + offset table) so streaming can reuse it; bake key = terrain
  bake key + roads code version; `pipeline/bake_roads.mjs [--check]`; drift test in CI fails on staleness (maintainer rule).
- Fingerprint re-recorded once in the interactive session before merge (part 1 C5); the PR reports the max probe difference.

## No regressions (maintainer 2026-12-19)

The bake must not lose any earlier fix (crossings, bridge ends, deck-end discs, junction tapers, underpasses, TLM heights,
fields that do not float). Three guards:

1. **Same code.** The pipeline runs the game's own JS — every fix in that code is in the bake. A fix made later changes the
   live code; the drift check then fails CI until the bake is re-run, so a fix cannot be shadowed by stale baked data.
2. **World fingerprint** (32×32 probe: `terrainH`, `groundH`, `roadTopH`, `onBridge`, `roofedAt`, `heliGround`, … plus the
   geometry digest): step 1 must leave it identical; step 2 re-records it only after checking that no discrete value changed
   and heights moved ≤ 1 cm.
3. **Regression gate before every bake merge** (interactive session, GPU browser, both the baked build and `?nobake=1`
   where the test allows): `test_a3_bridge_stein`, `test_bridge_ends`, `test_deck_end_discs`, `test_enter_6c_ground`,
   `test_field_depth`, `test_fields`, `test_future_rhine_crossings`, `test_junction_taper`, `test_kaistenberg_decks`,
   `test_plattform_field`, `test_road_underpass`, `test_tlm_heights`, `test_underpass`, `test_zuercherstrasse_junction`,
   plus the bake's own tests. Any red test blocks the merge.

## Order and issues

1. Extract the road stage into a pure module + Node loader (fingerprint unchanged). After #2234 merges.
2. Bake + load markings and discs, both profiles, fallback, key, drift check; fingerprint re-recorded once.
3. Measure (GPU browser + tablet), then decide part 3: road ribbons and `ARMS` / `WALLS` / `SLOPES`.

## Expected effect (estimate)

GPU browser: −4.5 to −5 s in both profiles (6.4 → ~1.5 s for the window); tablet roughly −9 to −10 s (~55 → ~45 s).
Download: + ~0.5–1.5 MB transferred per profile (to be measured).

## Left to the builder

- Module boundaries and names; whether markings and discs share one file.
- Quantisation origins and per-vertex layout, chosen by measured size and decode cost.
- Whether `DISC_GRID`'s `tris` are rebuilt from the decoded geometry or stored.

## Step 2 — measured and decided at enrichment (#2240, 2026-12-19)

- Node, #2243 branch, both profiles alike: 3 marking keys (`white33`, `yellow33`, `white10`), 1073 runs, 373,308 vertices
  (non-indexed, 6 per quad) = 63,291 strip samples; 10,310 discs (7,192 ends + 3,118 junctions) × **60** vertices
  (`RingGeometry(0, r, 14, 3)` has 4 × 15, not ~43).
- Markings are stored as **strip samples** (left/right xz, both edge heights, arc length), expanded in the browser by the
  same function `ribbonData` uses for its quads — lossless for the final vertices, 6× fewer values. Discs: centre/radius f32,
  `yRef` + 60 int16 cm offsets.
- Projected: ~2.2 MB raw / ~0.54 MB gzip per profile → full ≈ 3.0 MB, light ≈ 2.6 MB transferred with all bakes (≤ 5 MB).
- Plan: `docs/superpowers/plans/2026-12-19-road-bake-step2-markings-discs.md`.
