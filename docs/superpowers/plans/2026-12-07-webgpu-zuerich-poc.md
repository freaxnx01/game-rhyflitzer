# WebGPU Zürich PoC Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A standalone page `poc/webgpu-zuerich/` that shows Zürich Altstadt/Limmat with the Sisseln PoC's WebGPU look, procedural facades by GWR era, a Limmatquai photo street with a photo ↔ procedural toggle, and the game's own car handling.

**Architecture:** World data comes from the existing generated-world pipeline (`osm.py world`, #166) plus a GWR sidecar and Mapillary facade crops, all stored under `poc/webgpu-zuerich/data/`. The page is a copy of `poc/webgpu-sisseln/` (`sisseln-*` → `zuerich-*`) with three new pure modules (facade rules, drive step, start pose) and a TSL facade material. Pure modules are tested with `node --test`, the page with one Playwright smoke file.

**Tech Stack:** three.js 0.187.0 (WebGPURenderer + TSL, import map, jsDelivr), vanilla ES modules, Python pipeline (shapely, numpy), pytest, `node --test`, Playwright (Python).

**Spec:** `docs/superpowers/specs/2026-12-07-webgpu-zuerich-poc-design.md` (issue #1485)

## Global Constraints

- The game is untouched: no change to `index.html`, `game.js`, root `*.js`, `regions.js`, `data/`, `poc/webgpu/`, `poc/webgpu-sisseln/`.
- Allowed changes: `poc/webgpu-zuerich/**`, `tests/poc-zuerich-*.test.mjs`, `tests/test_poc_webgpu_zuerich.py`, `pipeline/gwr_ch.py`, `pipeline/tests/test_gwr_ch.py`, `pipeline/facades_zuerich.json`, `CREDITS.md`.
- Buildless: ES modules, no `package.json`, no bundler. three pinned to 0.187.0 as in `poc/webgpu-sisseln/index.html`.
- Root modules may be imported only if they import neither `three` nor the DOM: `worlds.js` (`parseMmh`), `world.js`, `vehicle.js`, `steering.js`, `bus.js` (`wallYaw`), `bulldog.js`, `gltfvehicle.js` (as `poc-car.js` already does).
- Memory: the OSM cut and swisstopo downloads run on `ssh agent-jobs`. Anything >1 GB on agent-dev runs under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`.
- Facade crops ≤ 512 px on the long side; they stay CC BY-SA 4.0 with their own `LICENSE.md`.
- Credits shown on the page and in the README: "© OpenStreetMap contributors (ODbL)", "©swisstopo", "GWR © BFS", "Mapillary, CC BY-SA 4.0", Slop New York MIT © Mr.doob.
- Buildings without a GWR match: era `unknown`, a visibly neutral look (plain grey plaster, simple grid). Never a guessed era.
- Fewer than 15 accepted Limmatquai facades: **stop and report to the maintainer**. No street change, no Panoramax.
- Playwright runs in the **foreground**, never `run_in_background`.
- Commits follow Conventional Commits with scope `poc` (or `pipeline` for `pipeline/`), and reference `#1485`.

## Review Focus

1. A building with no GWR row → `eraOf(null) === 'unknown'`, neutral material (Task 4 test `eraOf_noYear_isUnknown`).
2. A wall shorter than one bay (Altstadt corner pieces, 1–2 m) → zero bays, no NaN in the geometry (Task 4 test `fitBays_shortWall_hasNoBays`).
3. A Limmatquai building whose crop was rejected → stays procedural in photo mode (Task 5 test `facadeSource_rejectedCrop_isProcedural`).
4. The car driving into the Limmat or the lake → it is stopped at the edge like at a wall (Task 6 test `pushOutOfRings_waterRing_pushesCarOut`).
5. A long frame (tab back from background) → `dt` clamped to 0.05 s, the car does not tunnel through a wall (Task 6 test `stepDrive_hugeDt_isClamped`).

---

### Task 1: Zürich world data (agent-jobs)

Data task, no code. It ends in a gate.

**Files:**
- Create: `poc/webgpu-zuerich/data/world.json`, `poc/webgpu-zuerich/data/terrain.mmh`, `poc/webgpu-zuerich/data/meta.json`

**Interfaces:**
- Produces: an MMW1 world with `roads[].n` (street names), `buildings[].{id, ring, h, roof, st?, addr?}`, `water`, `boundaries`, `origin`; an MMH1 terrain. Later tasks load them from `poc/webgpu-zuerich/data/`.

- [ ] **Step 1: Prepare agent-jobs.** `ssh agent-jobs`, clone the repo over https into `~agent`, create the pipeline venv (`pip install -r pipeline/requirements.txt`), fetch `switzerland-latest.osm.pbf` from Geofabrik into `pipeline/cache/osm/`. Check with `ls -la pipeline/cache/osm/`: the file is there and its size is about 450 MB or more.
- [ ] **Step 2: Build the world.** In `pipeline/`:
  `python osm.py world --bbox 8.528 47.362 8.556 47.382 --extract cache/osm/switzerland-latest.osm.pbf --out out/zuerich`
  Expected: `out/zuerich/world.json`, `terrain.mmh`, `meta.json`. The log names the snapped LV95 frame.
- [ ] **Step 3: Copy back** with `scp` from agent-dev into `poc/webgpu-zuerich/data/`. Record the command, the frame and the date for the README (Task 7).
- [ ] **Step 4: Gate check** with a short Python one-off on agent-dev (scratchpad, not committed). It counts: buildings; buildings with `st == "Limmatquai"`; whether `world["boundaries"]` holds a closed ring named `Zürich`; `water` entries; roads named `Limmatquai`, `Bahnhofstrasse`.
  Pass: at least 30 Limmatquai buildings, a Zürich boundary ring, water present. **If `st` or the boundary is missing, stop and report.** Do not patch `osm.py` in this plan.
- [ ] **Step 5: Commit** `poc/webgpu-zuerich/data/{world.json,terrain.mmh,meta.json}` with `feat(poc): Zürich Altstadt world data from osm.py world (#1485)`.

### Task 2: GWR for any canton, with category, and the footprint join

**Files:**
- Modify: `pipeline/gwr_ch.py` (`URL`/`MEMBER` → per canton, `parse`, `fetch`, `main`)
- Test: `pipeline/tests/test_gwr_ch.py`
- Create: `poc/webgpu-zuerich/data/gwr.json` (output)

**Interfaces:**
- Produces: `gwr_ch.zip_url(canton: str) -> str`; `parse(lines, lv95_box)` rows now also carry `"gkat": int|None, "gklas": int|None`; `join_buildings(world: dict, rows: list[dict]) -> dict[str, dict]`, which maps the building id (string) to `{"year": int|None, "gkat": int|None, "gklas": int|None}`. CLI: `fetch --canton zh` (default `ag`, so Aargau runs are unchanged), new `join --world W --gwr G --out O`. The output file is `{"source": "GWR © BFS", "buildings": {...}}`.

- [ ] **Step 1: Write failing tests** in `pipeline/tests/test_gwr_ch.py`:
  - `test_zip_url_canton`: `zip_url("zh") == "https://public.madd.bfs.admin.ch/zh.zip"` and `zip_url("ag")` equals the old `URL`.
  - `test_parse_keeps_category`: a 2-row TSV fixture with `GKAT` 1030 and `GKLAS` 1122 gives `gkat == 1030, gklas == 1122`. An empty `GKAT` gives `None`.
  - `test_join_point_inside_footprint`: a square footprint id 7 with one GWR point inside gives `{"7": {"year": 1890, ...}}`.
  - `test_join_several_points_oldest_year`: two points inside (1890, 1965) give year 1890.
  - `test_join_no_point_absent`: a footprint without points is not in the result (the JS treats absent as `unknown`).
- [ ] **Step 2: Run** `cd pipeline && ./.venv/bin/python -m pytest tests/test_gwr_ch.py -q`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** `zip_url`, `MEMBER` unchanged. Add `gkat`/`gklas` via `_int_or_none(r.get("GKAT"))` / `r.get("GKLAS")`. `join_buildings` converts with `Frame(world["origin"]["lat"], world["origin"]["lon"]).lv95_to_game` and does an STRtree `contains` query on each footprint buffered by `era_1952.MATCH_PAD`, as `era_1952._decide_matched` does. Of several hits it takes the oldest non-null year (and that row's codes). The `fetch` docstring and help text say "a canton's zip".
- [ ] **Step 4: Run** the whole pipeline suite: `./.venv/bin/python -m pytest -q`. Expected: all pass. `test_era_1952.py` must be unchanged and green.
- [ ] **Step 5: Produce the data.** First `curl -sI https://public.madd.bfs.admin.ch/zh.zip`: expect HTTP 200. **If it is not 200, stop and report the URL.** Then, under the memory cap:
  `python gwr_ch.py fetch --canton zh --bbox 8.528 47.362 8.556 47.382 --out cache/gwr/zuerich.json`
  `python gwr_ch.py join --world ../poc/webgpu-zuerich/data/world.json --gwr cache/gwr/zuerich.json --out ../poc/webgpu-zuerich/data/gwr.json`
  Log the match rate (matched / buildings) for the README.
- [ ] **Step 6: Commit** `pipeline/gwr_ch.py`, the test and `poc/webgpu-zuerich/data/gwr.json` with `feat(pipeline): GWR per canton with category and footprint join (#1485)`.

### Task 3: Limmatquai facade photos (agent-dev, gate)

**Files:**
- Create: `pipeline/facades_zuerich.json` (decisions), `poc/webgpu-zuerich/facades/<buildingId>.jpg`, `poc/webgpu-zuerich/facades/photos.json`, `poc/webgpu-zuerich/facades/LICENSE.md`

**Interfaces:**
- Produces: `photos.json` = `{"<buildingId>": {"file": "<buildingId>.jpg", "image": "<mapillary id>", "w": px, "h": px}}`, accepted crops only. Task 5 reads it.

- [ ] **Step 1: Run** `facades.py` on agent-dev, with `MAPILLARY_TOKEN` from direnv:
  `python facades.py --world ../poc/webgpu-zuerich/data/world.json --mmh ../poc/webgpu-zuerich/data/terrain.mmh --street Limmatquai --gemeinde Zürich --decisions facades_zuerich.json --out cache/facades/zuerich-limmatquai`
  Expected: `facades.json` plus the review sheet `index.html` in the out folder.
- [ ] **Step 2: Review** the sheet (vision review of the crops, as done for Sisseln on 2026-12-05). Write accept/reject plus a note per building into `pipeline/facades_zuerich.json` (same shape as `facades_sisseln.json`) and re-run Step 1.
- [ ] **Step 3: Gate.** Count `status == "accepted"`. **Below 15: stop, send the maintainer the count and the sheet (screenshot), do not continue with Task 5's photo part.**
- [ ] **Step 4: Export** the accepted crops, scaled to ≤ 512 px on the long side, into `poc/webgpu-zuerich/facades/`. Write `photos.json`, and `LICENSE.md` naming CC BY-SA 4.0, Mapillary, and the image ids (modelled on the facade licence file from #1368).
- [ ] **Step 5: Commit** with `feat(pipeline): Limmatquai facade crops from Mapillary (#1485)`.

### Task 4: Pure facade rules

**Files:**
- Create: `poc/webgpu-zuerich/js/zuerich-facade-rules.js`
- Test: `tests/poc-zuerich-facade-rules.test.mjs`

**Interfaces:**
- Produces:
  - `ERAS = ['pre1850', 'gruenderzeit', 'interwar', 'postwar', 'modern', 'unknown']`
  - `eraOf(year: number|null|undefined) -> string`: up to 1849 → `pre1850`; up to 1918 → `gruenderzeit`; up to 1960 → `interwar`; up to 1990 → `postwar`; later → `modern`; null or non-finite → `unknown`.
  - `categoryOf(gkat, gklas) -> 'residential'|'mixed'|'public'|'other'|'unknown'`: GKAT 1020 → residential; 1030, 1040 → mixed; 1060 → public if GKLAS ∈ {1261, 1262, 1263, 1264, 1265, 1272, 1274}, else mixed; 1010, 1080 → other; null → unknown.
  - `BAY_WIDTH = { pre1850: 2.6, gruenderzeit: 3.0, interwar: 3.2, postwar: 3.6, modern: 4.0, unknown: 3.2 }`, `MIN_BAY = 2.2`
  - `fitBays(wallLength: number, era: string) -> { bays: number, bayWidth: number }`: `bays = max(0, round(wallLength / BAY_WIDTH[era]))`, reduced while `wallLength / bays < MIN_BAY`; `bayWidth = bays ? wallLength / bays : 0`.
  - `storeys(height: number, era: string) -> number`: floor height 3.4 m for pre1850/gruenderzeit, 3.0 m otherwise; at least 1.
  - `facadeLookup(gwr: object, buildingId: string|number) -> { era, category }`: absent → `{ era: 'unknown', category: 'unknown' }`.

- [ ] **Step 1: Write failing tests:** `eraOf_boundaries` (1849 → pre1850, 1850 → gruenderzeit, 1918 → gruenderzeit, 1919 → interwar, 1990 → postwar, 1991 → modern), `eraOf_noYear_isUnknown` (null, undefined, NaN), `categoryOf_codes` (one per row above), `fitBays_wholeBays` (10.4 m pre1850 → 4 bays of 2.6), `fitBays_shortWall_hasNoBays` (1.5 m → `{bays: 0, bayWidth: 0}`), `fitBays_neverUnderMinBay` (for lengths 0.5…40 in 0.1 steps, every era: `bays === 0 || bayWidth >= MIN_BAY`), `storeys_atLeastOne` (2 m → 1), `facadeLookup_missing_isUnknown`.
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-facade-rules.test.mjs`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the module (pure: no three, no DOM).
- [ ] **Step 4: Run** `node --test tests/*.test.mjs`. Expected: all pass.
- [ ] **Step 5: Commit** with `feat(poc): facade rules by GWR era for the Zürich PoC (#1485)`.

### Task 5: Page scaffold, facade material, photo street

**Files:**
- Create: `poc/webgpu-zuerich/index.html`, `css/`, `LICENSE` (copied from `poc/webgpu-sisseln/`); `js/*.js` copied from `poc/webgpu-sisseln/js/`, with `sisseln-` renamed to `zuerich-` and each change marked `// PoC Zürich:`
- Create: `poc/webgpu-zuerich/js/zuerich-facades.js` (TSL facade + photo materials)
- Create: `poc/webgpu-zuerich/js/zuerich-start.js` (pure start pose)
- Delete from the copy: `zuerich-landmarks.js` (Plattform/chimney do not exist here) and its import
- Test: `tests/poc-zuerich-start.test.mjs`, `tests/test_poc_webgpu_zuerich.py`

**Interfaces:**
- Consumes: Task 1 data, Task 2 `gwr.json`, Task 3 `photos.json` (optional: missing or empty → no photo street, toggle is a no-op), Task 4 rules.
- Produces:
  - `zuerich-start.js`: `startPose(roads: Array<{n, pts}>, street = 'Limmatquai') -> { x, z, th }`, the midpoint of that street's longest road piece, `th` along the piece in **game convention** (forward = `(cos th, sin th)`). Without the street: the first road's first point, `th = 0`.
  - `zuerich-facade-rules.js` adds `facadeSource(buildingId, photos: object, mode: 'photo'|'procedural') -> 'photo'|'procedural'`: `photo` only if mode is `photo` and `photos[buildingId]` exists.
  - `zuerich-facades.js`: `createFacadeMaterial(era: string, category: string) -> NodeMaterial` (TSL; uniforms for bays per wall from the wall UV, storeys, era colour; ground floor shopfronts when category `mixed`; window emissive raised at night through `cityUniforms`); `createPhotoMaterial(texture) -> NodeMaterial`.
  - `zuerich-buildings.js`: `buildBuildings(scene, slice, terrain, { gwr, photos }) -> { setFacadeMode(mode) }`. Wall UVs: `u` in metres along the wall, `v` in metres up, so the material fits `fitBays` per wall.
  - `window.__poc` keeps Sisseln's fields and adds `facadeMode` (`'procedural'|'photo'`), `photoCount`, `gwrMatchRate`.

- [ ] **Step 1: Copy and rename** the Sisseln page. Point `WORLD_URL`/`TERRAIN_URL` in `main.js` to `./data/world.json` and `./data/terrain.mmh`, and also fetch `./data/gwr.json` and `./facades/photos.json` (404 → `{}`). `zuerich-slice.js`: `SLICE` = the world's own game box from `meta.json` (no cut), `MARGIN` stays 300. Credit line: the Global Constraints credits. Check: `python3 -m http.server 8000` from the repo root and load `/poc/webgpu-zuerich/?webgl=1`. Expected: the city renders with plain Sisseln walls and the console shows no errors.
- [ ] **Step 2: Failing tests** in `tests/poc-zuerich-start.test.mjs`: `startPose_onLimmatquai` (two road pieces, the longer named Limmatquai → its midpoint; `th` points along it within 1e-9), `startPose_noStreet_fallsBack`. In `tests/poc-zuerich-facade-rules.test.mjs`: `facadeSource_photoMode_withCrop_isPhoto`, `facadeSource_rejectedCrop_isProcedural` (id not in `photos`), `facadeSource_proceduralMode_isProcedural`.
- [ ] **Step 3: Run** `node --test tests/poc-zuerich-*.test.mjs`. Expected: FAIL. **Step 4: Implement** `zuerich-start.js` and `facadeSource`. **Step 5: Run** them again. Expected: PASS.
- [ ] **Step 6: Implement the facade material** and wire it into `zuerich-buildings.js`. Group the walls by (era, category) so there is one material per group, not one per building. Era colours and details are the builder's choice within the spec (plaster palette for pre1850/gruenderzeit, render/concrete for interwar/postwar, glass/metal bands for modern, flat grey with a simple grid for `unknown`). `F` (free in the PoC; check `poc-look.js` and the drive keys) toggles `setFacadeMode`. Skip it when no photos are loaded. Comparison spots: `1` / `2` / `3` put the car at `startPose(roads, 'Limmatquai' | 'Niederdorfstrasse' | 'Bahnhofstrasse')` (speed zeroed), and `__poc.spot` holds the current name.
- [ ] **Step 7: Playwright smoke** `tests/test_poc_webgpu_zuerich.py`, modelled on `tests/test_poc_webgpu_sisseln.py`, with the same fixtures, `?webgl=1` path and SwiftShader. Tests: `test_no_webgpu_shows_message`, `test_webgl_init_path_has_no_console_errors`, `test_world_is_built` (`__poc.ready`, buildings > 0, `gwrMatchRate` a number in 0…1), `test_look_keys_switch_time_and_wetness`, `test_facade_key_toggles_mode` (`F` → `facadeMode` flips when `photoCount > 0`; skip otherwise), `test_spot_keys_move_the_car` (`2` → `__poc.spot == 'Niederdorfstrasse'`, car position changed), `test_hud_key_toggles_the_overlay`. Run in the foreground: `cd pipeline && ./.venv/bin/python -m pytest ../tests/test_poc_webgpu_zuerich.py -q`, `timeout` 600000. Expected: PASS.
- [ ] **Step 8: Commit** with `feat(poc): Zürich page with era facades and the Limmatquai photo street (#1485)`.

### Task 6: Car handling from the game

**Files:**
- Create: `poc/webgpu-zuerich/js/zuerich-drive.js` (pure)
- Modify: `poc/webgpu-zuerich/js/zuerich-car.js` (replace Sisseln's arcade `accelerate`/steer, its `DRIVE` table and `DRIVE_KEYS`; keep the glTF/lamps/headlights)
- Test: `tests/poc-zuerich-drive.test.mjs`, extend `tests/test_poc_webgpu_zuerich.py`

**Interfaces:**
- Consumes: `bulldog.js` (`drive`, `camera.chase`, `camera.near`, radius/mass as the car table names them), `steering.js`, `vehicle.js` (`stepSamples`, `isKerb`, `launchVy`), `world.js` (`rollingDrag`), `bus.js` (`wallYaw`).
- Produces (`zuerich-drive.js`):
  - `GRAVITY = 22`, `STEER_FADE = 2`, `ROLL_DECEL = 0.6`, `MAX_DT = 0.05`
  - `driveInput(down: Set<string>) -> { gas, brake, steer, hb, nitro }`: gas = `KeyW|ArrowUp|Space|KeyN`, brake = `KeyS|ArrowDown`, steer = (`KeyD|ArrowRight`) − (`KeyA|ArrowLeft`), hb = `ControlLeft|ControlRight`, nitro = `KeyN`.
  - `stepDrive(P, input, env, D, dt)`, a command that mutates `P = { x, y, z, vx, vz, vy, th }`. `env = { groundH(x, z, y), roadDist(x, z), inWood(x, z) }`, `D` = the car table's `drive`. It is a line-by-line port of the ground/air branch of `stepCar` (`game.js:6110` ff. at commit `cb3bb187`, formerly `index.html` ~6782; the header comment names it): the accel curve `accel · (1 − max(0, vf)/top)`, brake → reverse up to `reverseMax`, `rollingDrag(false, 0, inWood, roadDist, D.drag)` plus `ROLL_DECEL`, slope pull `9.81 · sl / √(1 + sl²)` with samples ±3 m, stop below 0.3 m/s without input, lateral grip `exp(−grip · dt)` (`gripHandbrake` with hb), the steer rate with `clamp(speed/6, 0, 1) / (1 + speed/30)` and `clamp(vf/STEER_FADE, −1, 1)` plus the hb term, `airSteer` in the air, gravity, the landing snap and the kerb step via `stepSamples`/`isKerb`/`launchVy`. `dt` is clamped to `MAX_DT` first. Wreck, tipping, water sinking, autopilot, network, damage and sound are left out.
  - `pushOutOfRings(P, rings, radius, mass)`, a command: circle against the footprint rings (and water rings), push out by the penetration, bounce `vn · 1.25`, keep `1 − min(0.5, −vn · 0.025 / mass)`, as in `collide()` (`game.js:6109`).
  - `meshYaw(th) -> number` = `π/2 − th` (the root's `rotation.y`, since Sisseln's car faces `(sin h, cos h)`).
- `zuerich-car.js`: `V` cycles chase → near → top. Chase/near follow the chase branch of `stepCamera` (`game.js:6183` ff.) with `camera.chase` / `camera.near` `{dist, h}`. Top keeps Sisseln's.

- [ ] **Step 1: Failing tests** in `tests/poc-zuerich-drive.test.mjs`. Use a flat env (`groundH → 0`, `roadDist → -1`, `inWood → false`) and `D` from `bulldog.js`:
  - `stepDrive_gas_reachesTopNotBeyond`: 60 s of gas at dt 1/60 → `hypot(vx, vz)` within 2 % of the equilibrium the game's formula gives (computed in the test from the same formula, not hardcoded), and never above `D.top`.
  - `stepDrive_brake_stopsThenReverses`: from 20 m/s, brake → speed passes 0, then the forward speed goes negative, down to `−D.reverseMax`.
  - `stepDrive_steerAtStandstill_noTurn`: speed 0, steer 1, 1 s → `th` unchanged.
  - `stepDrive_handbrake_lowersGrip`: same lateral speed, after 0.1 s the lateral speed with hb > without.
  - `stepDrive_slope_pullsDownhill`: env with `groundH = (x) => -0.1 * x`, no input → `vx` grows along +x.
  - `stepDrive_hugeDt_isClamped`: dt 1.0 gives the same result as dt `MAX_DT`.
  - `pushOutOfRings_waterRing_pushesCarOut`: a car inside a ring edge moving into it → after the call outside by ≥ 0 and `vn ≥ 0`.
  - `driveInput_gameKeys`: Space → gas, ControlLeft → hb, KeyN → gas and nitro.
  - `meshYaw_matchesForward`: for th = 0.7, `(sin(meshYaw), cos(meshYaw))` ≈ `(cos th, sin th)`.
- [ ] **Step 2: Run** `node --test tests/poc-zuerich-drive.test.mjs`. Expected: FAIL. **Step 3: Implement** `zuerich-drive.js`. **Step 4: Run** `node --test tests/*.test.mjs`. Expected: all pass.
- [ ] **Step 5: Wire** it into `zuerich-car.js`: input from a key `Set` sampled by `keydown`/`keyup` (handlers only write the set), the fixed-step loop calls `stepDrive` then `pushOutOfRings` (buildings + water rings from the existing footprint grid). Wheels via `steering.js`. Start pose from Task 5's `startPose`.
- [ ] **Step 6: Playwright:** extend `test_poc_webgpu_zuerich.py` with `test_drive_keys_move_the_car` (hold `W` 1 s → `__poc.car` position changed; `Space` too) and `test_camera_key_cycles_the_view`. Run in the foreground as in Task 5. Expected: PASS.
- [ ] **Step 7: Commit** with `feat(poc): game car handling in the Zürich PoC (#1485)`.

### Task 7: README, credits, screenshots

**Files:**
- Create: `poc/webgpu-zuerich/README.md`
- Modify: `CREDITS.md`

- [ ] **Step 1: README** modelled on `poc/webgpu-sisseln/README.md`. It covers:
  - the question the PoC answers (from the spec) and the view URL
  - keys: the game's drive keys, `T` `R` `V` `H` `F`
  - the data run (Task 1 command, frame, date), the GWR match rate, the Limmatquai accepted count
  - what drops out (courtyard buildings within the 30 m rule)
  - the `stepCar` source commit
  - sources and licences, tests, "Not in the PoC"
- [ ] **Step 2: CREDITS.md**: add GWR © BFS (Kanton Zürich) and the Mapillary crops (CC BY-SA 4.0, see `poc/webgpu-zuerich/facades/LICENSE.md`).
- [ ] **Step 3: Screenshots.** Use the GPU browser if `PW_CDP_ENDPOINT` is reachable. Take 4 times of day × dry/wet from the start pose, plus procedural vs photo on Limmatquai at golden hour. Do not commit them. Send them to the maintainer at full size.
- [ ] **Step 4: Full check:**
  - `node --test tests/*.test.mjs`: all pass
  - `cd pipeline && ./.venv/bin/python -m pytest -q`: all pass
  - `git diff --stat main...HEAD`: only the allowed paths from Global Constraints
- [ ] **Step 5: Commit** with `docs(poc): README and credits for the Zürich PoC (#1485)`.
