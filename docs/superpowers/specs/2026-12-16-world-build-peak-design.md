# Lower the world-build memory peak, one role at a time (#2150, part C of #2146)

## Intent

School iPads kill the tab during the world build, not after it (#2146). The load peak (JS heap + ArrayBuffers) is
2.5-3x the settled size. This change finds where that peak sits and lowers it without changing the built world
(`tests/test_world_fingerprint.py` and its baselines stay unchanged).

## Measurement (main `5140b006`, 2026-12-16)

Method: the #2146 method. GPU browser (`PW_CDP_ENDPOINT=http://192.168.1.120:9223`, Chrome 153, idle, no other page),
full Hochrhein world, `?gfx=full`, 1280x720, cache off. CDP `Runtime.getHeapUsage` (`usedSize` + `backingStorageSize`)
sampled every 0.1 s. A second load paused at every stage boundary, forced `HeapProfiler.collectGarbage` and read what
was still **live**. Temporary instrumentation counted the `parts` lists per role at each boundary. Two runs agreed
within 2 MB.

| stage (at its start) | sampled peak in the stage, JS + AB | live after GC at the start | `parts` ArrayBuffers | `parts` geometries |
|---|---:|---:|---:|---:|
| map | 39 MB | 9 MB | 0 | 0 |
| terrain (world JSON parsed before it) | | 29 | 0 | 0 |
| ground | 89 | 67 | 0 | 0 |
| roads | 347 | 302 | 139 | 63.0 k |
| markings | 389 | 350 | 169 | 66.7 k |
| bridges | 512 | 489 | 201 | 77.0 k |
| houses | 537 | 502 | 208 | 80.4 k |
| props | 689 | 672 | 249 | 191.2 k |
| trees | 742 | 698 | 267 | 192.1 k |
| signs | 809 | 749 | 267 | 192.1 k |
| river | 784 | 753 | 267 | 192.1 k |
| merge start (`game.js:3445`) | | **756** (JS 428 + AB 328) | 267 | 192.1 k |
| merge end (`game.js:3451`) | **1,029** before GC (JS 455 + AB 574) | 491 | 0 | 0 |
| cars | 1,176 | 546 | 0 | 0 |
| paint | 1,287 | 558 | 0 | 0 |
| driveable + 15 s | **1,303** (no GC ran) | settled 438 | | |

- The sampled peak is a lower bound. The build is synchronous between stages, so the samples land at the boundaries.
- The peak arrives with the merge and stays until a GC runs. In one run V8 collected at `endLoading` (658 MB). In the
  clean run nothing was collected for 15 s after driveable (1.30 GB).

### Cause

All 192 k part geometries of every role are kept from the ground stage to the merge. That is 267 MB of ArrayBuffers
plus about 226 MB of JS geometry objects: JS live drops from 428 to 202 MB when the lists go. Together that is 0.49 GB
of the 0.76 GB live at the merge. The merge at `game.js:3445-3450` then allocates the merged copies (about 0.23 GB,
kept until the first upload) on top, before the parts become garbage. So 0.76 GB live becomes 1.03-1.30 GB sampled.

### When each role is complete (last push seen, all six layers)

| complete after | roles | `parts` AB | geometries |
|---|---|---:|---:|
| ground | `grass` 107.4, `meadow` 19.1, `water` 4.0 MB | 130.5 MB | 61.7 k |
| bridges | `roadOsm` 28.0, `rail` 3.1, `retaining` 2.4, `motorway` 1.8 | 35.3 | 6.0 k |
| houses | 9 roles (`contactShade`, `fac_farm_1`, `roofFlat`, ...) | 14.2 | 30.8 k |
| props | 12 roles (`roadPlain` 48.8, `wall` 12.9, `field` 8.6, `plaster` 8.3, ...) | 86.5 | 93.6 k |
| trees, signs, river | nothing is pushed | 0 | 0 |

### The world JSON

Parsed in Chrome it is about 19 MB live (JS 5 -> 24 MB across `game.js:551-555`). In node, the largest arrays are
`fields` 13.5, `buildings` 6.7 and `roads` 3.3 MB. That is about 2 % of the peak. `L.fields` is still read after the
build (`window.__mm.fieldProbe`, `game.js:6642`), and roads and buildings are used at runtime. **So it is not part of
this change.**

## Today

- `parts`, `partsModern`, `partsPast`, `partsFuture`, `partsPresent`, `partsCleared`: `game.js:1112-1127`.
  `push()` files a geometry into one of them (`game.js:1133`). The ground stage also writes `parts.grass` directly
  (`game.js:2634`, `2669-2683`).
- The build block runs from `game.js:2615` to `game.js:3136`. Its stages: ground `2616`, roads `2703`, houses `3048`,
  props `3081`, trees `3103`. The renderer only exists from `game.js:3140`.
- The merge helpers sit after the build block: `CPU_GEO` (a `const`), `pickGeometry`, `freeCpuCopy`,
  `GPU_VERTEX_BYTES` (a `const`), `withIndex`, `compactAttribute`, `gpuStats`, `mergeRole`, `roleMesh`
  (`game.js:3401-3444`). Calling them from inside the build block today would hit the `const` TDZ.
- The six merge loops (`game.js:3445-3450`) each call `roleMesh` -> scene/group -> `freeCpuCopy` -> `delete`.
  `freeCpuCopy` drops the non-position arrays only on the first upload (`onUpload`), after the build.

## Design

Merge each role as soon as its last part is pushed, instead of all of them at the end.

- **`roleseal.js`** (new, pure, node-tested) has `SEALED` (a frozen empty array) and `createRoleSeal(build)`:
  - `seal(layers, roles)` builds each listed role of each layer now, with `build(role, list)`. It keeps the mesh and
    puts `SEALED` in place of the list. `roles = null` means every role present.
  - `take(layer, role)` returns the stored mesh, or builds one if the role was never sealed, and deletes the key.
- **Order is kept.** `seal` replaces the value and never deletes the key. So `for (const role in parts)` still visits
  the roles in their first-push order, and the meshes go into the scene in the same order as today.
- **A late push fails loudly.** `push()` throws a named error when the list is `SEALED`. A direct `.push` on the
  frozen array throws a `TypeError` (modules are strict). A role sealed too early can never be merged without its
  last parts.
- **Seal points**, one line each, right before the stage call:
  - S1 before `loadStage('roads')`: `grass`, `meadow`, `water`
  - S2 before `loadStage('houses')`: `roadOsm`, `rail`, `retaining`, `motorway`
  - S3 before `loadStage('trees')`: every role that is left
  Houses-only roles get no seal point of their own: 14 MB, and the role names depend on the world.
- The merge helpers (`game.js:3401-3444`) move above the build block (before `game.js:2614`), unchanged.
- `build = (role, list) => { const m = roleMesh(role, list); freeCpuCopy(m); return m; }`. The six loops call
  `ROLE_SEAL.take(layer, role)` and attach the meshes exactly as today.
- **`tools/load_peak.py`** (new) is the measurement as a reusable script, used for the before/after numbers in the PR.
  - **Plain pass:** the overall sampled peak and the settled value.
  - **Hooked pass:** JS + AB before and after a forced GC at every stage boundary.
  - The hooked pass needs one line in `loadStage`: `if (window.__loadStageHook) await window.__loadStageHook(stage);`.
    The tool installs the hook with an init script. The hook logs the stage and waits until the tool has read the heap.
  - Tried and rejected during enrichment:
    - a CDP breakpoint on `loadStage`: `HeapProfiler.collectGarbage` never returns while the page is paused
    - a GC sent on the console line: it is served one or two stages late, so the numbers shift

## Goals / acceptance

- [ ] `tests/test_world_fingerprint.py` passes unchanged (5 variants: hochrhein, era, future, hand, ehrendingen), with
      no page error.
- [ ] `node --test tests/roleseal.test.mjs` passes. It covers seal, take, the kept order, `null` = all, and that a
      late push throws.
- [ ] `tools/load_peak.py` was run on the GPU browser, full profile, after the change. Its table is in the PR, next to
      the "before" table above.
      The highest live stage boundary is <= 600 MB (today 753 MB at the river stage).
- [ ] CHANGELOG entry (German + `- en:`).

## Expected numbers

Model: about 1.2 KB of JS per part geometry (226 MB / 192 k), and merged copy ~ 0.72 x the parts' ArrayBuffers.

- **Live:**
  - props start 672 -> about 555 MB
  - trees start 698 -> about 405 MB (after S3)
  - the highest live point becomes props/S3 at about 0.58-0.65 GB, from 0.76 GB at the merge start (about -0.2 GB live)
- **Sampled peak:** expected 1.03-1.30 -> about 0.8-1.0 GB. That depends on when V8 collects: the same garbage is
  made, but in four smaller batches spread over the stages.

## Non-goals

- Lazy-loading districts, pre-built geometry (#2163).
- Fewer, larger part geometries (the 226 MB of JS objects). That is the next lever, and it is a builder refactor.
- Uploading earlier so the non-position arrays drop sooner. The renderer is created after the build block
  (`game.js:3140`). About 120 MB of AB waits for the first upload (331 MB at `endLoading` vs 211 MB settled).
- Dropping the world JSON's arrays (see above).
- The light profile (#2160) and its settings.

## Assumptions

- **A1** [confirmed] Scope: "lower the load peak without changing the built world (`tests/test_world_fingerprint.py`
  unchanged); merge/free one role at a time and drop the parsed JSON's large arrays once consumed, as far as the
  measurement supports it. Lazy-loading districts and pre-built geometry are out of scope (tracked in #2163)."
- **A2** [confirmed] "The maintainer wants it implemented through the pipeline with Sonnet after enrichment (keep the
  plan Sonnet-sized: <= ~6 tasks)."
- **A3** [high] Merge per role at stage boundaries, keeping the key order.
  Rejected: merging inside `push()` incrementally, which needs `mergeRole`'s indexed decision before all parts are known
  (`game.js:3437-3438`).
  Evidence: the per-role table above, and `for...in` over string keys keeps insertion order.
- **A4** [med] The JSON drop is left out: about 19 MB (about 2 % of the peak), and `L.fields` is still read by
  `fieldProbe` (`game.js:6642`). A1 allows it "as far as the measurement supports it", and it does not.
- **A5** [med] The seal lists are fixed role names taken from the Hochrhein measurement. The other worlds (hand-traced,
  Ehrendingen, generated `?world=`) follow different code paths in places (`if (!L)`). A late push there throws
  instead of building a wrong world. The hand and Ehrendingen variants of the fingerprint test catch that. If one
  throws, drop that role from S1/S2 (S3 is always safe).
  Rejected: sealing at S3 only, which keeps the 130 MB terrain parts alive through four more stages.
- **A6** [med] The acceptance bound is <= 600 MB live at the highest stage boundary (model: about 555 MB). The JS
  bytes per geometry are derived, not measured per role.
- **A7** [high] `tools/load_peak.py` is committed as a dev tool in Python, like the tests, and adds no package.
  - Its only footprint in the game is an opt-in `window.__loadStageHook` line in `loadStage`, which is a no-op unless a
    tool sets it, like the existing `window.__mm` test hooks.
  - Rejected: probe code kept in `game.js` behind a query flag. That is more code in the game for the same numbers.

## Consequences

- The loading bar moves differently: S1 adds the `grass`/`meadow`/`water` merge (about 1 s) at the end of the ground
  stage, and S3 moves the rest from the river stage to the end of the props stage. The total time stays about the
  same.
- `CPU_GEO.builtOther` counts the same bytes, just earlier.
- The role meshes are created earlier, so their three.js `id`s now come before the meshes built in the later stages.
  `geometryDigest` keys by label path (#1836), so the fingerprint does not see this. three.js uses `id` only as the
  last tie-break when it sorts the draw order.
- From now on, any code that pushes to a role after its seal point throws during the build. A new feature that adds
  `grass` in the houses stage has to move the seal.
