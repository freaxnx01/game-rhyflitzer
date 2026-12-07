# WebGPU Zürich PoC

(#1485, under #1406)

## Intent

The Sisseln PoC (`poc/webgpu-sisseln/`, #987) showed the WebGPU look of mrdoob's Slop New York on our own map data.
#1406 floats a **Zürich edition**, possibly rendered with WebGPU, and warns that better light makes flat or repeated
facades stand out *more*: facade quality is a prerequisite, not polish.

This third PoC answers one question for the maintainer: **is a Zürich edition worth doing, and are procedural
facades enough, or does it take photos?** It is a decision tool, not a showcase: an honest verdict beats a
flattering one. The game is untouched.

## Goals

- A separate page `poc/webgpu-zuerich/index.html`, same stack and look keys as the Sisseln PoC (WebGPURenderer +
  TSL, three.js 0.187.0 via import map, `T` time of day, `R` wet roads, `V` camera, `H` overlay, the no-WebGPU gate,
  `?webgl=1`).
- **Car handling from the game (Original), not the Sisseln PoC's arcade controller** (maintainer, 2026-12-07): the
  car must drive like it does in Rhyflitzer, so the comparison is about the look, not a different feel. The drive
  core of `stepCar` (`index.html`, ~line 6782) is ported into a pure module `poc/webgpu-zuerich/js/zuerich-drive.js`:
  gas with the `accel · (1 − v/top)` curve, brake and reverse, `rollingDrag` (from `world.js`, pure) plus the 0.6 m/s²
  constant, slope pull, lateral grip and handbrake grip, the steer rate with its speed fade (`STEER_FADE` = 2 m/s),
  air steer, nitro, gravity 22 m/s², landing on the ground, kerb step. It reads `drive` from the same car table
  (`bulldog.js`, pure) and imports the game's pure helpers instead of rewriting them: `steering.js` (wheel yaw/spin),
  `vehicle.js` (`stepSamples`, `isKerb`, `launchVy`), `world.js` (`rollingDrag`), `bus.js` (`wallYaw`). The chase
  camera is **not** in `camera.js` (that is only the drone view): its maths is copied from the inline camera update
  in `index.html`, driven by the car table's `camera` entries. Keys as in the game: `W` / `↑` / `Space` gas, `S` / `↓` brake and reverse, `A` / `D` / `←` / `→` steer,
  `Ctrl` handbrake, `N` nitro.
- **The slice: Zürich Altstadt along the Limmat** — Hauptbahnhof, Bahnhofstrasse, Limmatquai, Grossmünster, down to
  Bellevue. About lon 8.528 … 8.556, lat 47.362 … 47.382 (~2.1 × 2.2 km), snapped by the pipeline to 250 m LV95.
- **World data from the existing pipeline:** `osm.py world` (#166) builds the rectangle into `world.json` +
  `terrain.mmh` (MMW1 / MMH1), with swissSURFACE3D building heights. The Limmat and the north end of the lake come
  in as water.
- **Facades, two layers:**
  1. **Procedural, every building:** a TSL facade material driven by construction era and building category from the
     federal building register (GWR, Kanton Zürich extract): plaster colour, window rhythm, sills/cornices, plinth,
     shopfronts on the ground floor where the category says commercial, lit windows at night. The window grid is
     fitted to each wall's length (a whole number of bays, no cut windows at corners) because Altstadt walls are
     skewed and of arbitrary length.
  2. **Photo street: Limmatquai.** Rectified facade photos cut with the existing `pipeline/facades.py` (#1367),
     applied to the Limmatquai buildings instead of the procedural material. A key toggles photo ↔ procedural on
     that street, so the two can be compared on the same houses.
- A start pose and two or three preset camera spots chosen for the *comparison* (Limmatquai frontage, a Niederdorf
  lane, Bahnhofstrasse), not for beauty.

## Non-goals

- No change to the game: `index.html`, root `*.js`, `regions.js`, `data/`, the three.js 0.170 import map stay
  untouched. Zürich does **not** become a game region.
- No change to `poc/webgpu/` or `poc/webgpu-sisseln/`: shared code is copied, not moved.
- No real roof shapes (swissBUILDINGS3D, LoD2 CityGML): gable/flat from the footprint, as in Sisseln. Real roofs are
  a follow-up if the edition goes ahead.
- No Zürich 3D-Mesh 2025, no 3D Tiles loader. A separate download test may follow.
- Left out of the ported handling: wreck, tipping, water sinking, autopilot, network, lift, damage, sounds. The car
  does not drive into the Limmat (water counts as a wall).
- `stepCar` is **copied, not extracted**: moving it out of `index.html` into a shared module belongs to #631. The
  copy names its source line and commit so drift can be checked.
- No trams, tram tracks, traffic, pedestrians, audio, minimap, races, i18n, release, hub card.
- No Panoramax adapter for `facades.py` in this PoC (Mapillary only, see calls below).

## Anti-goals (fails even if it works)

- The game changes in any way.
- The procedural facades are tuned to look good only from the preset spots, hiding where they break.
- The photo street is cherry-picked so the comparison is unfair to one side.
- Third-party data or code without attribution; CC BY-SA facade crops relicensed under the game's licence.
- First frame takes so long the maintainer gives up (aim: ~10 s on a normal connection).

## Constraints

- **Buildless:** ES modules, no `package.json`, no bundler.
- **Memory:** the OSM cut (`--extract`, ~1.9 GB peak) and the swisstopo tile downloads run on **`agent-jobs`**, not
  on agent-dev. Results come back by `scp`. Anything else heavy on agent-dev under
  `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`.
- **Data lives with the PoC:** `poc/webgpu-zuerich/data/` (world, terrain, GWR sidecar, facade crops), not `data/`,
  so the game's data folder and region table stay unchanged.
- **Licences, shown on the page and in the README:** OSM (ODbL), swisstopo ("©swisstopo"), GWR ("GWR © BFS"),
  Mapillary crops (CC BY-SA 4.0, own `LICENSE.md` next to the crops), Slop New York code (MIT, © Mr.doob).
- **Texture budget:** keep the facade crops small (≤ 512 px per facade, a few MB in total).
- **Verification:** no GPU on the agent box or CI. Headless SwiftShader confirms load, gate, `?webgl=1`, no console
  errors; look screenshots via the homelab GPU browser (`PW_CDP_ENDPOINT`, #304) when reachable. The verdict is the
  maintainer's, in their own browser.

## Approaches

| | How | Trade-off |
|---|---|---|
| **A: `osm.py world` (picked)** | existing generated-world pipeline; copy the Sisseln world builder | proven code, fastest to screen; roofs only gable/flat |
| B: A + swissBUILDINGS3D roofs | real Altstadt roofs from swisstopo meshes | more pipeline work, bigger file, no area converter yet |
| C: Stadt Zürich LoD2 CityGML | read the city's roof model directly | most exact, new converter, Zürich-only, licence page not read |

Facades:

| | How | Trade-off |
|---|---|---|
| **Procedural + photo street (picked)** | TSL by GWR era everywhere, Mapillary photos on Limmatquai | answers "procedural enough or photos?" directly |
| Procedural only | TSL by era | fastest, but leaves the photo question open |
| Photos only | `facades.py` where images exist, plain walls elsewhere | most real where covered, most of the city stays plain |
| Mesh first | download and check the 3D-Mesh 2025 | biggest unknown, blocks everything else |

## Decided by the maintainer (2026-12-07)

- Start Zürich as a **WebGPU PoC**, not the game on WebGPU (#1376) and not a Rheinfelden pilot first.
- Slice **Altstadt/Limmat**.
- Facades **procedural + one photo street**.
- World data **A: `osm.py world`**.
- Purpose: **decide on a Zürich edition** (honest verdict over show).
- **Car handling taken over from the game (Original).**
- Buildings without a GWR match look **visibly neutral**, not a guessed era.
- Too few Limmatquai photos → **stop and report**, no automatic fallback.

## Calls made by Claude (maintainer can override)

- **Photo street = Limmatquai.** Long, continuous historic frontage on one side, the river on the other (unoccluded
  views). If Mapillary yields too few usable crops there (fewer than ~15 accepted facades), **stop and report
  to the maintainer** with the search result; no automatic street change, no Panoramax adapter (maintainer).
- **GWR for Zürich:** `gwr_ch.py` is hard-wired to the Aargau zip (`URL`, `MEMBER`) and emits only
  `{egid, E, N, year, period}`. It gets a canton parameter (same BFS URL pattern, `zh.zip`) and the category fields
  (`GKAT`, `GKLAS`). The join to footprints reuses the STRtree point-in-footprint match of `era_1952.py`
  (`Frame.lv95_to_game`) and writes `{buildingId: {year, category}}` as a sidecar JSON next to the PoC's world file.
  The world format (MMW1) is not changed.
- **Era classes** (first cut, tunable): before 1850 (Altstadt), 1850–1918 (Gründerzeit), 1919–1960, 1961–1990,
  after 1990; categories residential, mixed/commercial, public, other. Without a GWR match: a visibly
  neutral look (plain grey plaster, simple grid), never a guessed era; the README gives the match rate (maintainer).
- **`facades.py` on Zürich:** Gemeinde `Zürich`, street `Limmatquai`, `--decisions pipeline/facades_zuerich.json`
  passed explicitly (the default would be `facades_zürich.json`), committed like `facades_sisseln.json`. It filters on
  the building's street tag `st` and the Gemeinde ring in `world.boundaries`: check right after the world build that
  the generated world has both for Limmatquai (first step of the plan, before any facade work). It runs on agent-dev
  (the Mapillary token is there), after the world files are copied back from agent-jobs.
- **Photo ↔ procedural toggle:** `F`.
- **Building density:** a generated world keeps buildings within 30 m of a street plus big and public ones; some
  courtyard buildings drop out. Accepted, noted in the README.
- **Data run on agent-jobs:** the Swiss country extract is fetched there first; the commands and the date go into the
  README.
- **Module names:** `zuerich-*.js` copied from `sisseln-*.js`, plus `zuerich-facades.js` for the TSL material.
- **Water:** the Limmat and lake as `water` entries; the Sisseln water material reused.
- **Collision:** the car as a circle of the car table's radius against building footprints, with the game's wall
  response (push out, bounce `1.25 · vn`, speed loss `min(0.5, −vn · 0.025 / mass)`), not the game's OBB grid.

## Left to the builder

- The exact rectangle and start pose within the box above.
- How the facade material is built in TSL (procedural pattern vs a small atlas of era tiles), as long as it fits the
  window grid to the wall length and has a night variant.
- Which `sisseln-*` modules need changes for a dense city (culling, lamp count, tree density) and the exact presets.
- The toggle key for photo ↔ procedural (one that is free in the PoC).

## Acceptance criteria

- `poc/webgpu-zuerich/index.html` loads with three 0.187.0 and shows the slice: terrain, roads, buildings with
  procedural facades by era, the Limmat and lake, trees, the car.
- On Limmatquai the photo facades show; the toggle swaps them for the procedural material on the same buildings.
- The car drives with the game's keys and feels like the game: same top speed, acceleration, braking and steering
  for `bulldog.glb` (checked by the maintainer side by side with the game).
- `T`, `R`, `V`, `H` work as in Sisseln; at night lamps, lit windows and car lights show.
- Without WebGPU the gate message; `?webgl=1` renders through WebGL2.
- `node --test` covers the pure parts: GWR join (match by footprint, missing → fallback), era classification,
  window-grid fitting (whole bays per wall, minimum bay width), slice filter, and the ported drive step (top speed
  reached and not exceeded, braking to a stop then reversing, no steering at standstill, handbrake lowers grip,
  slope pull), with numbers taken from the game's formulas. Passes with the existing node tests.
- One Playwright smoke file `tests/test_poc_webgpu_zuerich.py`, run in the foreground: no page errors, gate or
  canvas, keys respond.
- `poc/webgpu-zuerich/README.md` with sources, licences, keys, how the data was built (commands, date), and the
  Limmatquai crop count. `CREDITS.md` gets the new data sources. Changes outside `poc/webgpu-zuerich/`, `tests/`,
  `CREDITS.md` and the pipeline (GWR canton parameter + join, `facades_zuerich.json`) are out of scope.
