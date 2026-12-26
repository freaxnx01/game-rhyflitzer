# Zürich trams run on their lines (#2685) — spec delta and plan

Stage 2 of `docs/superpowers/specs/2026-12-08-zuerich-tram-design.md` (#1585), first cut. TDD, node `--test` and pytest, mirror `tests/poc-zuerich-tram-mesh.test.mjs`. JS under `poc/webgpu-zuerich/js/`, no new packages. **Depends on branch `feat/2685-tram-model` (the tram model) being merged first**: Task 4 imports `zuerich-tram-model.js` (`tramModules(lib)` -> 7 module descriptors with `length` and the two pivot distances; `buildTramPreview`). Task 4 starts by reading the merged file and adapts names in one adapter, `moduleSpecs(lib)`.

## Spec delta (what this cut decides, against the 2026-12-08 spec)

- **No GTFS, no `world.json --tram` tiler path.** Lines come from one committed `data/tram-lines.json` (`TRL1`), loaded with `loadOptionalJson`; without it nothing changes. The file is global, not per tile.
- **One run per `route=tram` relation** (one direction). Variants of the same `ref` and destination: keep the longest in the frame, drop the rest (follow-up).
- **Fixed headway** 7.5 min per run (`TRAM_CFG.headway`, s), phase = hash(ref, to) mod headway so lines do not leave in lockstep. Service 05:30-00:30, else no tram.
- **Not in this cut:** braking or bell for the car, 10 m gap to the tram ahead (the first cut accepts tram-on-tram overlap on shared tracks), signals, map dots, LED display, overhead line.
- Units: world metres, seconds. LV95 to world: `x = E - 2683375`, `z = -(N - 1247375)`.

`TRL1`: `{ format, lines: [{ id, ref, colour, from, to, ways: [wayId], pts: [[x, z]] }], stops: [{ node, uic, name, x, z }], platforms: [{ id, name, pts }] }`. `pts` is the chained polyline in running direction; a way on a bridge is a normal member.

### Task 1: Pipeline data and the operator step
**Files:** `pipeline/tram_lines_osm.py`, `pipeline/tests/test_tram_lines_osm.py`
**Produces:** `chain_ways(members, ways)`, `build_lines(relations, ways, frame)`, `build_stops(nodes, platforms, frame)`, `main(--meta, --in, --out)`. **Consumes:** `world_frame`, `to_world` from `tram_osm.py` / `stations_osm`.

TDD (pytest, synthetic Overpass-JSON dicts, no network): chaining three ways given out of order, one reversed, gives one polyline in running direction with joined end points; a gap yields the longest piece plus a counter; a bridge way (`bridge=yes`, `layer=1`) is kept in the line (it is dropped from `tram.json`, not here); a relation with no member in the frame is skipped; `colour` and `ref` pass through; stops keep `uic_ref`, name, position and are cut to the frame; platforms with `tram=yes` become `pts`; output rounded to 0.1 m, sorted by `ref`, then `to`. Add `--fetch`: POST one Overpass query (`relation[route=tram](bbox); way(r); node(w); node[railway=tram_stop](bbox); way[public_transport=platform][tram=yes](bbox)`, `out body; >; out skel qt;`) with urllib, then convert. **The fetch is an operator task:** the pipeline runner cannot reach Overpass or geodienste, so the code ships first and does nothing without the file. Operator: `python pipeline/tram_lines_osm.py --fetch --meta poc/webgpu-zuerich/data/meta.json --out poc/webgpu-zuerich/data/tram-lines.json`, check about 38 relations and 39 stop names, commit the file.
Commit: `feat(pipeline): tram lines, stops and bridge ways for tram-lines.json (#2685)`

### Task 2: Pure line model
**Files:** `js/zuerich-tram-line.js`, `js/zuerich-tram-run.js`, `tests/fixtures/tram-lines-mini.json`, `tests/poc-zuerich-tram-run.test.mjs`
**Produces:** `export const TRAM_CFG = { headway: 450, dwell: 20, vmax: 13.9, accel: 1.0, brake: 1.2, serviceFrom: 19800, serviceTo: 88200 }`; `createLine(line, stops)` -> `{ cum, length, stopS: [s], at(s) -> {x, z, th} }`; `runTimeline(stopS, length, cfg)` -> legs `{ s0, s1, t0, tArrive, tDepart }`; `sOfRun(timeline, dt)`; `tramsAt(line, tSec, cfg)` -> `[{ key, s }]` (active trips, deterministic from line and t); `moduleAt(line, s, pivots)` -> for each module `{ x, z, th, a, b }`, `a`/`b` the pivot points, each found by `at(s - offset)` on the curve. **Consumes:** fixture only (no three.js).

TDD, tests first: `at` on a bent polyline interpolates and `th` is the segment heading; `stopS` projects each stop to the nearest arc length, in order; a leg that is long enough accelerates, cruises at `vmax`, brakes to zero exactly at the stop (v = 0, s = stopS), a short leg uses a triangular profile and never exceeds the stop; dwell is 20 s with s constant; `tramsAt` at two times one headway apart gives the same set shifted by one trip, and none outside the service window; the same `(line, t)` twice gives identical output; `moduleAt` on a 90 degree bend keeps each module's pivot distance equal to its descriptor length, and consecutive modules share a pivot point (articulation) within 1e-6. Trips that started before midnight are included by also testing `t + 86400`.
Commit: `feat(poc): Zürich tram line model with timeline and module placement (#2685)`

### Task 3: Clock
**Files:** `js/zuerich-tram-clock.js`, `tests/poc-zuerich-tram-clock.test.mjs`
**Produces:** `tramClock(search, wallMs)` -> `{ seconds(wallMs), step(dt) }`. **Consumes:** `zurichSeconds`, `parsePatime` from `postauto.js`, `createSimClock`/`simClockNow`/`simClockAdvance` from `simclock.js`.

TDD: with no `?t=` the value equals `zurichSeconds(new Date(ms))` (winter and summer date); `?t=08:00` starts at 28800 and runs in real time; a bad value (`?t=25:99`) falls back to wall time; `step(dt)` advances a stepped clock for tests.
Commit: `feat(poc): Zürich tram clock on Zürich wall time with ?t=HH:MM (#2685)`

### Task 4: Drawing, WebGPU and WebGL2
**Files:** `js/zuerich-trams.js`, `js/main.js`, `tests/poc-zuerich-trams.test.mjs`
**Produces:** `createTrams({ lines, stops, groundAt, lib, materials, scene })` -> `{ update(focus, tSec, radius), active, group }`. **Consumes:** Task 2, Task 3, `tramModules(lib)`; main.js adds `loadOptionalJson(\`${DATA_URL}tram-lines.json\`)` to `loadFrame`, creates trams after the world, and calls `trams.update(...)` in the frame loop before `renderPipeline.render()`. Keep the diff to these lines.

TDD (fake three.js as in the tram-mesh test): runs whose line bbox lies farther than `radius` from the focus are not evaluated; only trams with a module within `radius` get instance slots; one `InstancedMesh` per distinct module type with capacity `maxTrams * count`, `count` set per frame, and no per-frame allocation (matrices written into a reused scratch); height per module = mean of `groundAt` at both pivots, pitch from the two heights, `groundAt(x, z, y)` called with the previous y so a bridge deck wins over the street below; with an empty `lines` the module adds nothing; a tram's attribute count stays at most 8 per mesh (`TRAM_BUFFERS` guard, as `WALL_BUFFERS`). Same code path for WebGPU and `?webgl=1` (materials from the material cache, no TSL-only calls outside it).
Commit: `feat(poc): Zürich trams drawn as instanced modules on their lines (#2685)`

### Task 5: Kinematic collision
**Files:** `js/zuerich-carsim.js`, `js/zuerich-tram-footprint.js`, `js/zuerich-worldview.js` (one `trams` slot), `js/main.js`, `tests/poc-zuerich-tram-collision.test.mjs`
**Produces:** `tramRings(modules)` -> one oriented-box ring per module (`length` x 2.4 m from the pivots); `view.tramRingsNear(x, z, r)` (empty by default; `createTrams` sets it, like PR#2683's `fountainRingsNear`); `carSim.tramHits` counter and `onTramHit(cb)`. **Consumes:** Task 4's live module poses, `pushOutOfRings`.

TDD: a car driven into a standing module's ring ends outside it with reduced speed; the ring list is never mutated (the tram is not pushed); only rings within the car's `NEAR_RINGS` are tested; a contact counts once per 2 s (debounced on `elapsed`), a car on a deck 3 m above the tram is not hit (compare `P.y` with the module y). In `collide()` add one `pushOutOfRings(P, view.tramRingsNear(...), ...)` line, guarded by `!inTube`, next to the fountain line. main.js: toast `Kollision mit Tram` (`Collision with tram` in en) in a new `#hud-toast` element for 2 s, plus counter.
Commit: `feat(poc): Zürich car bounces off trams, toast and counter (#2685)`

### Task 6: Debug hooks, page test, README, CHANGELOG
**Files:** `js/main.js`, `tests/test_poc_webgpu_zuerich.py`, `poc/webgpu-zuerich/README.md`, `poc/webgpu-zuerich/CHANGELOG.md`
**Produces:** `__poc.tram = { visible, positions(), collisions, setTime(sec), stepped }`. **Consumes:** Tasks 3-5.

TDD: a `poc_page` test (`BOTH_BACKENDS`) opens with `?t=08:00` and the fixture-free real data; skips if `data/tram-lines.json` is absent (the file is an operator step); with it, at the Bahnhofstrasse pose asserts `__poc.tram.visible > 0` after `setTime`, and teleporting the car onto a standing tram raises `collisions`. Run this page test only, not the full suite. README: a *Trams* section (data file, `?t=HH:MM`, headway, what is not in) and move trams out of *Not in the PoC*. fps note in the README: GPU browser, 1920 x 1080, Bahnhofstrasse and Limmatquai chase views, with and without trams, budget 5 %; record the numbers in the PR. CHANGELOG under `[Unreleased]`: German entry, `**Trams**` bold, indented `- en:` line, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`.
Commit: `feat(poc): Zürich tram debug hooks, page test and docs (#2685)`

### Task 7: Hand-off (not for the pipeline run)
After merge an operator runs the fetch of Task 1, commits `data/tram-lines.json`, and a Playwright look check on the GPU browser (`PW_CDP_ENDPOINT`) confirms trams on the rails at Bellevue and Central and the fps budget.
