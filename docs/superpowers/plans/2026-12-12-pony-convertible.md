# Rhy Pony convertible (#863) Implementation Plan

**Goal:** A yellow, roof-down 1960s convertible look-alike in the garage, paintable, credited.

**Architecture:** `pony.js` (pure table entry, node-tested) + `tools/prepare-pony.mjs` → `assets/pony.glb`, wired into
`VEHICLES` in `game.js`; strings, credits, README, CHANGELOG as every glTF car. Template commit: `git show beb07da` (Rhy Estate).

**Spec:** `docs/superpowers/specs/2026-12-12-pony-convertible-design.md`

## Global Constraints

- TDD per task: failing test first, minimal code, green. Targeted tests only: `node --test tests/pony.test.mjs` and the one
  Playwright file `tests/test_pony_model.py` (`PW_CDP_ENDPOINT=http://192.168.1.120:9223 pipeline/.venv/bin/python -m pytest
  tests/test_pony_model.py -q`, foreground, never the suite). `tests/test_credits.py` is plain pytest, run it too.
- Id `pony`; en/de **Rhy Pony**; type `sport`; `paint: true`, `defaultPaint: 'sunflower'`; fallback `compact`; wheelbase 2.74 m.
- Unbranded: no hood script, grille pony, emblems, hub-cap centres or plate; plain materials, no textures.
- Source: Sketchfab uid `05f2a294087541ab82f681136d134344` (CC BY 4.0, kristian123), download with `SKETCHFAB_API_TOKEN`
  (direnv) into your own `mktemp -d`; fallback uid `e292340dbdd64d269bf111be131df282` only if the primary cannot be split.
- Prepare tool runs outside the repo (usage header of `tools/prepare-estate.mjs`) under
  `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`. Budget 24–30k triangles, ≤ 8 materials, glb ≤ 1 MB.
- Commits reference #863; CHANGELOG under `[Unreleased]` → `### Added`, German with `- en:` line, `TZ=Europe/Zurich date '+%F %H:%M'`.
- Landing order: #861/#862/#864/#865/#867 add vehicles in parallel; rebase and re-count `tests/test_carselect.py` before merge.

---

### Task 1: the table entry

**Files:** Create `pony.js`, `tests/pony.test.mjs`

- [ ] Test (copy `tests/estate.test.mjs`): `PONY_Entry_HasTheShapeCheckVehicleExpects` (model `gltf`, gltf `{ id: 'pony', url:
  './assets/pony.glb', fallback: 'compact' }`, finite drive/mass/wheelR, `checkSound`, `checkCrash`, 2 blinkers);
  `PONY_Drive_Is185KmhV8FourSpeed` (`round(top*3.6) === 185`, `topKmh 185`, `cylinders 8`, `gearAt(200, gears) === 3`);
  `PONY_IsPaintable_YellowFromTheFactory` (`paintable(PONY)`, `defaultPaint === 'sunflower'`, `paintOnSelect(PONY, 'navy') ===
  'sunflower'`, `paintOnSelect(PONY, 'meadow', true) === 'meadow'`, `buildableId` loading→`compact`, ready→`pony`);
  `PONY_Wheels_MatchTheModelsWheelNodes` (filled in Task 2). Run: fails (no module).
- [ ] Write `pony.js` after `estate.js`: header comment with the Mustang numbers, `export const PONY = { type: 'sport', model: 'gltf',
  …, paint: true, defaultPaint: 'sunflower', wheels: [[1.37, 0.74], [-1.37, 0.74]], wheelR: 0.33, drive: { top: 51.4, topNitro: 75,
  accel: 13, accelNitro: 28, brake: 18, reverse: 7, reverseMax: 11, grip: 8, gripHandbrake: 1.5, steerRate: 2.4, airSteer: 0.4 },
  mass: 1.2, engineAt: [1.7, 0.7, 0], collision: { shape: 'circle', r: 1.25 }, camera: { chase: { dist: 7.0, h: 2.5 }, near:
  { dist: 4.7, h: 1.8 }, cockpit: { eye: [-0.25, 1.15, -0.38] }, bumper: { eye: [2.3, 0.5, 0] }, drone: { dist: 18, h: 12 } },
  sound: { gears: [0, 40, 75, 115, 999], engine: { cylinders: 8, idleRpm: 650, shiftRpm: 4500, limitRpm: 5000, topKmh: 185,
  harmonics: as bulldog.js:16, filter: { idle: 300, open: 1700, offLoad: 0.5, q: 1.3 }, gain: { idle: 0.07, rev: 0.05, load: 0.1 },
  shiftTime: 0.3, shiftDip: 0.6, nitroHiss: 0.07 }, horn: { notes: [349, 440], dur: 0.6, gain: 0.22, band: 1200, wave: 'square' },
  crash: { weight: 1.2, thump: 62, noise: 1700, gain: 1 } }, blinkers: [[2.2, 0.7, 0.72], [-2.25, 0.8, 0.68]] }`.
- [ ] `node --test tests/pony.test.mjs` green. Commit `feat(vehicles): Rhy Pony table entry (#863)`.

### Task 2: the model

**Files:** Create `tools/prepare-pony.mjs`, `assets/pony.glb`, `assets/pony.LICENSE.md`; update `tests/pony.test.mjs`

- [ ] Download the primary archive (`GET /v3/models/<uid>/download` → `gltf.url`), unzip into the temp dir, inspect node and material
  names (`node -e` with `@gltf-transform/core`), and map every one in `MATERIAL_ROLES` / `NODE_ROLES` (an unmapped name throws).
- [ ] Copy `tools/prepare-estate.mjs` to `tools/prepare-pony.mjs`: `WHEELBASE_M = 2.74`, roles `Paint` (white, `extras.paint`),
  `Chrome`, `Black`, `Rubber`, `Interior` (cream: base ≈ `[0.55, 0.45, 0.3]`, rough 0.8), `Glass` (opaque dark, `extras.glass`),
  `LampHead`/`LampTail` (lamp extras), `Amber`; `DROP_MATERIALS`/dropped nodes for the hood script, grille pony and corral, emblems,
  hub-cap centres, plate; the four wheel groups found by name or by bounds and centred on their tyre; simplify to 24–30k; asset
  extras `{ title, author, license: 'CC-BY-4.0', source }`.
- [ ] Run it; the console prints the wheel centres and r: put the measured `x ±…, |z| …, r …` into `pony.js` `wheels`/`wheelR`
  and into `PONY_Wheels_MatchTheModelsWheelNodes`. Check `wrote … triangles ≤ 30000`, glb ≤ 1 MB.
- [ ] `assets/pony.LICENSE.md` as `assets/estate.LICENSE.md`: title, author, source, CC BY 4.0, the modifications list.
- [ ] Commit `feat(vehicles): Rhy Pony model and prepare tool (#863)`.

### Task 3: wiring, strings and credits

**Files:** `game.js`, `strings.js`, `index.html`, `README.md`, `CHANGELOG.md`, `tests/test_credits.py`, `tests/test_carselect.py`

- [ ] Test first in `tests/test_credits.py` (copy the estate pair): `test_pony_model_is_credited_everywhere` (README, CHANGELOG,
  `assets/pony.LICENSE.md` contain `kristian123`, `CC BY 4.0`, `1965 Ford Mustang Convertible`; `strings.js` has `creditPony`
  twice; `index.html` has `data-i18n="creditPony"`) and `test_pony_model_is_committed_and_small` (50 kB < size ≤ 1000 kB). Red.
- [ ] `game.js`: `import { PONY } from './pony.js';` beside the ESTATE import; `pony: PONY,` after `estate` in `VEHICLES` with the
  one-line comment the others carry.
- [ ] `strings.js` en + de: `creditPony` ('3D model „1965 Ford Mustang Convertible" by kristian123 (Sketchfab), CC BY 4.0; rescaled,
  simplified, plain materials with a paintable body, badges and plate removed' / de likewise), `veh_pony_name: 'Rhy Pony'`,
  `veh_pony_class: 'Convertible'` / `'Cabriolet'`, `veh_pony_desc` (yellow 1960s convertible, roof down, lazy V8, 185 km/h, drum
  brakes, "any colour you like" / "in jeder Farbe, die Du willst").
- [ ] `index.html`: `<small data-i18n="creditPony"></small>` after `creditEstate`. README "3D models" bullet after the Estate's.
  CHANGELOG `### Added` entry (de + `- en:`), bold **Rhy Pony**, **gelb**/**yellow**, **Cabrio**.
- [ ] `tests/test_carselect.py`: bump every `Car 1 of N` / `Car N of N` / `Garage · N vehicles|Fahrzeuge` / `["false"] * N` by one
  (see `git show beb07da -- tests/test_carselect.py`). Do not run it; CI does.
- [ ] `pipeline/.venv/bin/python -m pytest tests/test_credits.py -q` green. Commit `feat(vehicles): wire the Rhy Pony into the
  garage and credit the model (#863)`.

### Task 4: browser check

**Files:** Create `tests/test_pony_model.py`

- [ ] Copy `tests/test_estate_model.py` → `load_pony`; `test_pony_model_builds_true_to_size_paintable_with_lamps`: state ready,
  triangles ≤ 30000, `|l − 4.66| ≤ 0.06`, `|w − 1.80| ≤ 0.08`, 4 wheels / 2 front 2 rear, head 1 and tail 1 lamp material,
  `"Paint" in materials` and `paintColor`; `test_pony_wheels_face_outwards` (as the estate's); `test_pony_is_yellow_from_the_factory`:
  `open_carsel`, step to the pony tile, `#cspaintname` is "Sunflower" and `carMats().body.color === '#ffc61a'`.
- [ ] Push the branch first, then run the file in the foreground against the GPU browser; fix sizes/lamps in the prepare tool
  if red (re-run Task 2's tool, re-commit the glb).
- [ ] Commit `test(vehicles): Rhy Pony model check (#863)`; open the PR with the PR template, screenshot of the car in Choose car.
