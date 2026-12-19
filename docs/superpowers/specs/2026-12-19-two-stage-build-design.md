# Driving in 20 s on a weak tablet: bake part 3 and a two-stage world build (#2200)

Status: draft 2026-12-19. Epic #2200. Follows `2026-12-18-pipeline-bake-design.md` (part 1) and
`2026-12-19-road-bake-design.md` (part 2) and reuses their conventions (bake key, per-profile files, browser fallback,
drift check, fingerprint re-record, "No regressions" gate).

## Intent

The maintainer's Galaxy Tab A8 (3 GB, Unisoc T618, Mali-G52) needs **69–79 s** on the light profile until the start menu
works (debug panel `load` line, 2026-12-19). It is ~3.3× slower than the GPU browser in *every* stage, so trimming single
stages no longer moves the total much; memory was ruled out as the main brake (heap −77 MB by PR#2277, no measurable load
change). The school iPads (7th gen A10, 9th gen A13, 3 GB) are the real audience; the class visit is in January 2027.

The maintainer wants: **tap Cruise and drive after about 20 s on the Tab A8**, without giving anything up. Decided with
the maintainer:

- The world is still built **once and completely**; only the order changes. Stage 1 makes the area around the start
  drivable, stage 2 builds the rest in the background, one time, no continuous streaming, nothing unloaded.
- During stage 2 **only Cruise** may be started; the other modes unlock when the world is complete. A little stutter
  while stage 2 runs is acceptable; far-away houses / trees may appear late.
- **Nothing is missing under the car:** terrain, ground and roads are complete everywhere from the start. To afford that
  in 20 s they are baked (part 3), as markings and discs were in part 2.
- Applies to the **light** profile only. Full keeps today's single-pass build (my call, not discussed).

## Goals

- G1. Tab A8, light, warm cache: **Cruise drivable ≤ 20 s** after opening the page (`load` line in the debug panel,
  which then measures stage 1). GPU-browser proxy: ≤ 6 s (light, cached).
- G2. Stage 2 completes the world on the Tab A8 within ~60 s after stage 1, while the player can drive.
- G3. After stage 2 the world is **identical** to today's single-pass light build: world fingerprint (probe + geometry
  digest) unchanged or re-recorded with no discrete change and ≤ 1 cm (bake quantisation), 14-file regression gate
  unchanged against `main`.
- G4. Bake part 3: the ground lattice (`ground` stage, 14 s on the tablet) and the road ribbons plus the cut network
  (`roads` stage and the `ARMS`/`WALLS`/`SLOPES` share of `terrain`, ~17 s together) are decoded, not computed, in the
  light profile — and in full too where it is free to do so (builder's call by size).
- G5. Download budget of part 1 still holds: ≤ 5 MB transferred per profile for all bake files together.

## Non-goals

- Real streaming (loading and unloading tiles while driving), a smaller world, fewer houses.
- Frame-rate work on light (4.46 M triangles, 9 fps on the tablet in the menu) — next topic after this.
- Web Workers. Allowed if the builder finds it simpler for a piece, but not required; stage 2 may run on the main
  thread in per-frame slices.
- Changing the full profile's load.

## Anti-goals

- Visible change in the finished world: colours of houses, tree scatter, field patterns must be the same as today
  (the seeded RNG sequence, see constraints). A house that changes colour between two loads is a failure even if the
  load is fast.
- A hole, missing road, or floating car anywhere in stage 1.
- A mode that starts before its content exists (a time trial route through unbuilt houses, a teleport into nothing).
- Silent staleness of baked data (drift check as in parts 1/2).

## Constraints (recon 2026-12-19, `main` after PR#2279)

- **Stage labels ≠ code.** `loadStage(name)` only updates the loading text and timing; ground→props share one block
  (~2361) and its `parts*` maps; the per-role merge of the whole world is at ~3185 ("river"); tree meshes are built in
  "river" (3302–3343); "cars" (3386–10865) builds no world but wires vehicles, HUD, minimap, multiplayer.
- **One mesh per role.** `ROLE_SEAL` seals a role once; a second push throws (`roleseal.js`). `MESH[role]`,
  `sceneMeshes()`, `applyStyle`, the ERA / FUTURE toggles assume one mesh per role.
- **One seeded RNG stream** (`rr` / `rnd`) runs through ground's 40 decorative fields, every house
  (`osmBuildingDraw`, comment ~1204), props and the 9000 scatter trees, in build order. Building near houses first
  changes every later colour unless the sequence is preserved.
- **Global readers:** minimap `MAPBASE` (cached, built from `OBB`, roads, lists), `OBB_GRID` solids, `CH_LM`,
  `hideOutsideVillage`, About / `renderStatus` counts, test hooks.
- **Readiness:** mode buttons are enabled by `renderModeButtons()` when the start car's glTF is ready, not by
  `endLoading()`. Tests' `start_ready` waits for `#worldstatus` (written by `renderStatus`) plus the car.
- **Shader warm-up** (`renderer.compile` in "paint") covers the materials present at that time.
- **Start point:** `START` = `snapRoad(L.anchors.start)` (Sisseln); other starts (tutorial, future tour, multiplayer grid,
  teleports, attract scenes) are elsewhere — they are the modes locked in stage 1.
- **Reusable:** per-512 m forest tiles with `stepTreeLod` already exist; the Zürich PoC has pure tile planning and a
  per-frame build budget (`poc/webgpu-zuerich/js/zuerich-tile-grid.js`, `zuerich-build-budget.js`).
- Pure, Node-capable modules (pipeline already runs terrain + road stage in Node): see part 2; `osmBuildingDraw`,
  `propMeshes`, `fieldMeshes` are not pure.

## How (decided)

### Track A — bake part 3 (independent of track B, lands first)

1. **Ground lattice:** bake the per-vertex height and colour of the base ground plane (`groundVertex`, the patch
   cells under `CUT_CELLS` / `FIT_CELLS`) per profile, like the terrain patches; the browser fills the `PlaneGeometry`
   and patches from arrays.
2. **Road ribbons and cut network:** bake `ROAD_SURF` ribbon geometry and the `ARMS` / `WALLS` / `SLOPES` results the
   terrain stage computes live today (part 2 extracted the road stage into `hochrhein-roadbuild.js`, so Node can run it).
3. Same conventions as parts 1/2: one file per profile (or sections), bake key chained to the terrain key, per-item
   fallback, `--check` drift test in CI, fingerprint re-recorded once interactively, 14-file gate before every merge.

### Track B — two-stage build (light only)

1. **Stage 1** = map, terrain, ground, roads, markings, bridges (all global, cheap after track A) + houses, props,
   trees, signs **inside a radius around `START`** + the shader warm-up + everything "cars" wires up. Then the menu
   shows; only Cruise is enabled.
2. **Stage 2** builds the remaining houses, props, trees, signs in per-frame slices (Zürich PoC budget, ~25 % of a
   frame), merges them into **second meshes per role** (stage-2 parts maps, sealed separately) that join `MESH` /
   `sceneMeshes()` / the ERA and FUTURE toggles, then refreshes the minimap base, counts and `renderStatus`, and unlocks
   the other modes.
3. **RNG sequence preserved:** every house / prop / scatter tree must draw exactly the numbers it draws today. The
   builder picks how (e.g. snapshot the RNG state before each item in a cheap pre-pass or in the bake; or fast-forward
   the generator by each item's draw count); the check is the fingerprint and an explicit colour test.
4. **Readiness:** a new signal for "stage 1 drivable" (hook + `#worldstatus` wording); `start_ready` keeps meaning
   "world complete", so today's tests are unchanged; new tests cover the stage-1 state.
5. **Locked modes:** disabled with a small visible state (lock or progress) and a tooltip / aria label in de + en; the
   tour behind the menu is already off on light (PR#2273).

### Calls made after the builder check (author's calls, maintainer to confirm)

- **Measuring point for G1:** the Cruise button enabled = stage 1 done **and** the start car's glTF ready (today's
  rule for the buttons). The car fetch already runs in parallel with the build; if it ends up on the critical path,
  start it earlier. The `load` line keeps measuring the world build; a second number (time to Cruise) is added.
- **Fingerprint with two meshes per role:** the geometry digest compares **per role** (stage-1 + stage-2 mesh of a role
  summed; position sums are additive), so "identical to the single-pass build" stays checkable. The +1 draw call per
  role (~20) is accepted.
- **Collision is global in stage 1:** every building's and tree's solid (`pushOBB` / `addSolid` into `OBB_GRID`, trunk
  colliders) is registered in stage 1, even when its mesh comes in stage 2, so the car never drives through an unbuilt
  house. If that needs the footprint maths split from `osmBuildingDraw`, so be it. The radius cut is **per item** (its
  centre); forest tiles go by tile centre.
- **RNG already in track A:** the ground bake must not drop any `rr` / `rnd` draw from the live path (the 40 decorative
  fields draw before the houses). A1 bakes only the per-vertex lattice; if any draw moves into the bake, the live path
  advances the generator by the same count. A1's acceptance includes "house colours unchanged".
- **Shader warm-up covers stage-2 materials:** stage 1 compiles every material stage 2 will use (as today's pre-warm
  of the landmark material does), so stage 2 adds no first-sight hitch.
- **Edges:** no fence at the stage-1 radius; pop-in of houses and trees during stage 2 is accepted (maintainer). Reset /
  respawn snap to roads, which are global.
- **Multiplayer** is one of the locked modes until stage 2 is done.
- **If the tablet lands above 20 s** after B3, the next step is chosen with the maintainer from the measured `load`
  breakdown (radius, stage-1 content, or a Worker); the 20 s is the target, not a merge gate.
- Bake sizes are estimates; the builder measures and reports raw / transferred size per PR.

## No regressions

Parts 1/2 rules apply unchanged: same code runs in the pipeline, fingerprint, 14-file gate on the GPU browser before
every merge (known reds in #2242 must stay byte-identical), plus for track B: the fingerprint is taken **after stage 2**
and must equal the single-pass build.

## Order and issues

1. A1 ground lattice bake. 2. A2 road ribbons + cut network bake. 3. Measure tablet (expect ~45 s).
4. B1 stage-2 meshes per role (refactor `ROLE_SEAL` / `MESH` for two passes, behaviour-neutral with everything in
   stage 1). 5. B2 RNG sequence preservation (behaviour-neutral). 6. B3 the split + locked modes + readiness signal.
7. Measure tablet and an iPad if available.

## Expected effect (estimate)

Tab A8 light: start + map ~5 s, terrain + ground + roads + markings after track A ~5 s, near houses / props / trees
~4–6 s, warm-up and wiring ~3 s → **~17–20 s** to drive; full world ~60 s later. Download + ~1–2 MB transferred
per profile.

## Left to the builder

- Stage-1 radius (start with ~1.5 km, tune by measurement), tile size, the per-frame budget.
- How the RNG sequence is preserved; how stage-2 meshes join `MESH` (array, group or second key).
- File layout of the part 3 bake; whether full also uses it.
- Whether any piece runs in a Worker.
