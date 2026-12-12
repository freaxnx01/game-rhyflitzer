# Rhy Rumble roadster (#864) Implementation Plan

**Goal:** A 1930 Model A roadster look-alike in the garage: open two-seater, Rhine blue from the factory, paintable, 105 km/h,
a second vintage car beside the Tin Lizzie, credited.

**Architecture:** `rumble.js` (pure table entry, node-tested) + `tools/prepare-rumble.mjs` → `assets/rumble.glb` (a Model A
Tudor cut down to a roadster), wired into `VEHICLES` in `game.js`; strings, credits, README, CHANGELOG as every glTF car.
Templates: `git show beb07da` (Rhy Estate, paintable) and `tools/prepare-modelt.mjs` (same author, `box()` helper).

**Spec:** `docs/superpowers/specs/2026-12-12-rumble-roadster-design.md`

## Global Constraints

- TDD per task: failing test first, minimal code, green. Targeted tests only: `node --test tests/rumble.test.mjs` and the one
  Playwright file `tests/test_rumble_model.py` (GPU browser via `PW_CDP_ENDPOINT`, foreground, never the suite); `tests/test_credits.py` too.
- Id `rumble`; en/de **Rhy Rumble**; type `everyday`; `paint: true`, `defaultPaint: 'rhine'`; fallback `compact`; wheelbase 2.629 m.
- Unbranded: the Ford oval (`Material.002`), the number plate (the only texture) and the rear seat go; plain materials, no textures.
- Source: Sketchfab uid `a47c505c928c4706b32231ac4c8f802a` (CC BY 4.0, Libau Media / robinmikart), `GET /v3/models/<uid>/download`
  → `gltf.url` with `SKETCHFAB_API_TOKEN` (direnv) into your own `mktemp -d`. Fallback uid `d3787602494d45f391e33763f9840eea`
  (CC BY 4.0, unknownfromradio) only if the cut body shows holes the deck cannot cover in Task 4.
- Prepare tool runs outside the repo (usage header of `tools/prepare-modelt.mjs`) under
  `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`. Budget 22–30k triangles, ≤ 10 materials, glb ≤ 1 MB.
- Commits reference #864; CHANGELOG under `[Unreleased]` → `### Added`, German with `- en:` line, `TZ=Europe/Zurich date '+%F %H:%M'`.
- Landing order: #861/#862/#863/#865/#867 add vehicles in parallel; rebase and re-count `tests/test_carselect.py` before merge.

---

### Task 1: the table entry

**Files:** Create `rumble.js`, `tests/rumble.test.mjs`

- [ ] Test (copy `tests/estate.test.mjs`): `RUMBLE_Entry_HasTheShapeCheckVehicleExpects` (model `gltf`, gltf `{ id: 'rumble', url:
  './assets/rumble.glb', fallback: 'compact' }`, collision `{ shape: 'circle', r: 1.1 }`, finite drive/mass/wheelR, `checkSound`,
  `checkCrash`, 2 blinkers); `RUMBLE_Drive_Is105KmhThreeSpeedQuickerThanTheTinLizzie` (`round(top*3.6) === 105`, `topKmh 105`,
  `cylinders 4`, `gearAt(200, gears) === 2`, `RUMBLE.drive.top > MODEL_T.drive.top` and `accel >` likewise, import `MODEL_T` from
  `../modelt.js`); `RUMBLE_IsPaintable_RhineBlueFromTheFactory` (`paintable(RUMBLE)`, `defaultPaint === 'rhine'`,
  `paintOnSelect(RUMBLE, 'navy') === 'rhine'`, `paintOnSelect(RUMBLE, 'meadow', true) === 'meadow'`, `buildableId` loading →
  `compact`, ready → `rumble`); `RUMBLE_Wheels_MatchTheModelsWheelNodes` (values filled in Task 2). Run: fails (no module).
- [ ] Write `rumble.js` after `modelt.js`: header comment with the Model A numbers and the cut, `export const RUMBLE = { type:
  'everyday', model: 'gltf', gltf: { id: 'rumble', url: './assets/rumble.glb', fallback: 'compact' }, scale: 1.0, paint: true,
  defaultPaint: 'rhine', wheels: [[1.31, 0.76], [-1.31, 0.76]], wheelR: 0.38, drive: { top: 29.2, topNitro: 42, accel: 7,
  accelNitro: 16, brake: 16, reverse: 5, reverseMax: 8, grip: 7, gripHandbrake: 1.4, steerRate: 2.2, airSteer: 0.3 }, mass: 0.95,
  engineAt: [1.3, 0.85, 0], collision: { shape: 'circle', r: 1.1 }, camera: …, sound: …, blinkers: [[1.47, 1.05, 0.41],
  [-1.77, 0.77, 0.76]] }` with the camera, sound (`gears: [0, 25, 55, 999]`, four cylinders, `topKmh 105`, the ahooga horn) and
  crash values from the spec's Decisions table (rows Sound, Cameras); the engine block otherwise as `modelt.js:14-15`.
- [ ] `node --test tests/rumble.test.mjs` green. Commit `feat(vehicles): Rhy Rumble table entry (#864)`.

### Task 2: the model, cut down to a roadster

**Files:** Create `tools/prepare-rumble.mjs`, `assets/rumble.glb`, `assets/rumble.LICENSE.md`; update `tests/rumble.test.mjs`

- [ ] Download the archive, unzip, list node and material names (`node -e` with `@gltf-transform/core`); they must match the
  spec's Model section (15 materials, nodes `body`, `door left/right`, `seat front/rear`, wheels, `spare`, …); an unmapped name throws.
- [ ] Copy `tools/prepare-modelt.mjs` to `tools/prepare-rumble.mjs`: `WHEELBASE_M = 2.629`; bake transforms as there (frame +z
  forward, +x left → the same `[z, y, -x]` map); `DROP_NODES` = `seat rear`, `Plane.001_Glass_0`, `license plate … number plate`,
  `body_Material.002_0`, `body_Glass_0`, `door * body 1/metal/Glass`; `MATERIAL_ROLES` per the spec's Materials row (`Paint`
  with `extras.paint`, `Chrome`, `Black`, `Spokes`, `WhiteWall`, `Rubber`, `Interior`, `Glass`, `LampHead`, `LampTail`, `Hood`).
- [ ] Add `clipBelow(prim, yCut, keep)`: per triangle, keep whole if all three corners are below `yCut` or `keep(corner)` is true
  for all, drop if all above, else split at the plane (new vertices by linear interpolation, 1–2 triangles kept). Apply with
  `yCut = 56` original units to the `body` node's `body_1`/`body_2`/`interior`/`metal` primitives and the doors' `body_2`, with
  `keep = (z > 10 && y <= 86)` (cowl, windscreen posts; the roof header above 86 goes).
- [ ] Add the deck and the folded top with `box()`: `Paint` deck at `[-1.28, 1.18, 0]` size `[0.96, 0.05, 1.24]`, a 0.02 m seam box
  across it at x −1.0 for the rumble lid, `Hood` bundle at `[-0.76, 1.27, 0]` size `[0.3, 0.18, 1.2]` (game metres, after the map).
- [ ] Wheels: four groups by name (`isWheel`, `wheelGroup` as in the Model T tool), centred on the tyre; the `spare` stays in the body.
  Simplify to 22–30k (`simplify` from `@gltf-transform/functions`, ratio from the measured count, error 0.001), weld, meshopt.
  Asset extras `{ title: 'Ford Model A downloadable (modified)', author, license: 'CC-BY-4.0', source }` as in `prepare-modelt.mjs`.
- [ ] Run it; put the printed wheel `x ±…, |z| …, r …` into `rumble.js` and `RUMBLE_Wheels_MatchTheModelsWheelNodes`; print and
  copy the lamp bounds into `blinkers`. Check `triangles ≤ 30000`, body bounds y max ≤ 1.65 except the windscreen, glb ≤ 1 MB.
- [ ] `assets/rumble.LICENSE.md` as `assets/estate.LICENSE.md`: title, author, source, CC BY 4.0, modifications (rescaled, roof and
  rear cabin cut off to a roadster, deck and folded top added, badge/plate removed, plain materials, paintable body, simplified).
- [ ] Commit `feat(vehicles): Rhy Rumble model and prepare tool (#864)`.

### Task 3: wiring, strings, credits, brands doc

**Files:** `game.js`, `strings.js`, `index.html`, `README.md`, `CHANGELOG.md`, `docs/07-brands-and-permissions.md`, `tests/test_credits.py`, `tests/test_carselect.py`

- [ ] Test first in `tests/test_credits.py` (copy the estate pair): `test_rumble_model_is_credited_everywhere` (README, CHANGELOG,
  `assets/rumble.LICENSE.md` contain `robinmikart`, `CC BY 4.0`, `Ford Model A downloadable`; `strings.js` has `creditRumble` twice;
  `index.html` has `data-i18n="creditRumble"`) and `test_rumble_model_is_committed_and_small` (50 kB < size ≤ 1000 kB). Red.
- [ ] `game.js`: `import { RUMBLE } from './rumble.js';` after the MODEL_T import (`game.js:143`); `rumble: RUMBLE,` after `modelt`
  in `VEHICLES` (`game.js:3532`) with the one-line comment the others carry.
- [ ] `strings.js` en + de: `creditRumble` ('3D model „Ford Model A downloadable" by Libau Media (robinmikart, Sketchfab), CC BY
  4.0; rescaled, the sedan roof cut off to a roadster, deck and folded top added, plain materials with a paintable body, badge and
  plate removed' / de likewise), `veh_rumble_name: 'Rhy Rumble'`, `veh_rumble_class: 'Vintage roadster'` / `'Oldtimer-Roadster'`,
  `veh_rumble_desc` (open two-seater of 1930, three gears, 105 km/h, the rumble seat, the ahooga horn, Rhine blue from the factory,
  "any colour you like" / "in jeder Farbe, die Du willst").
- [ ] `index.html`: `<small data-i18n="creditRumble"></small>` after `creditEstate`. README "3D models" bullet after the Model T's
  (line 133). CHANGELOG `### Added` entry (de + `- en:`), bold **Rhy Rumble**, **Roadster**, **105 km/h**. Brands doc row
  „Ford Model A roadster shape" after the Mini row (line 25).
- [ ] `tests/test_carselect.py`: bump every `Car 1 of N` / `Car N of N` / `Garage · N vehicles|Fahrzeuge` / `["false"] * N` by one
  (see `git show beb07da -- tests/test_carselect.py`). Do not run it; CI does.
- [ ] `pipeline/.venv/bin/python -m pytest tests/test_credits.py -q` green. Commit `feat(vehicles): wire the Rhy Rumble into the
  garage and credit the model (#864)`.

### Task 4: browser check

**Files:** Create `tests/test_rumble_model.py`

- [ ] Copy `tests/test_estate_model.py` → `load_rumble`; `test_rumble_model_builds_true_to_size_open_paintable_with_lamps`: state
  ready, triangles ≤ 30000, `3.6 ≤ l ≤ 3.8`, `1.75 ≤ w ≤ 1.9`, `carSize().h ≤ 1.65` (the roof is gone), 4 wheels / 2 front 2 rear,
  head 1 and tail 1 lamp material, `"Paint" in materials` and `paintColor`; `test_rumble_wheels_face_outwards` (as the estate's);
  `test_rumble_is_rhine_blue_from_the_factory`: `open_carsel`, step to the rumble tile, `#cspaintname` is "Rhine blue" and
  `carMats().body.color === '#2f6a96'`.
- [ ] Push the branch first, then run the file in the foreground against the GPU browser; take a chase-cam screenshot and look at
  it: the beltline edge straight, no holes, the deck and bundle in place. Fix the cut height / boxes in the prepare tool if not
  (re-run Task 2's tool, re-commit the glb). Only if the shell shows holes from outside that the deck cannot cover: switch to the
  fallback model (same tool shape, no cut), note it in the LICENSE and credits.
- [ ] Commit `test(vehicles): Rhy Rumble model check (#864)`; open the PR (template, screenshot of the car in Choose car).
