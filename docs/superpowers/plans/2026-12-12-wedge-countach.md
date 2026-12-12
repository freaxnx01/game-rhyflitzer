# Rhy Wedge (Countach look-alike) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** A new glTF car `wedge` ("Rhy Wedge"), a 1988–90 Countach look-alike, paintable, Swiss red by default, in the car selection and the depot.

**Architecture:** The mclaren pattern: pure table entry `wedge.js`, asset `assets/wedge.glb` from `tools/prepare-wedge.mjs`, one import + one `VEHICLES` line in `game.js`, strings and credits. Tyres and rims come as one mesh each spanning both axles: split by quadrant as `tools/prepare-bulldog.mjs` does; the shared lamp materials split by end as `tools/prepare-mclaren.mjs` does.

**Spec:** `docs/superpowers/specs/2026-12-12-wedge-countach-design.md` — read it first; its model table and Decisions are binding.

## Global Constraints

- Model: „1989 Lamborghini Countach" by SINNIK, CC BY 4.0, https://sketchfab.com/3d-models/1989-lamborghini-countach-525b7214f99247758f6532e4e8f79605 (download via the Sketchfab API with `SKETCHFAB_API_TOKEN`; the fallback in the spec only if this one fails). Never commit the original.
- GLB budget: 20 000–25 000 triangles, 8 role materials, no textures, ≤ 1000 KB, `EXT_meshopt_compression` only; material `Logo` (the badge) dropped.
- Doors closed, no door geometry or animation [confirmed]. No maker, badge, lettering or plate anywhere (model, strings, comments, changelog).
- `paint: true, defaultPaint: 'swiss'`; no new swatch, `carselect.js` untouched.
- Drive, mass, camera, sound numbers exactly as the spec's Decisions table.
- Touch no other vehicle's entry or test. Memory-heavy steps (npm, the prepare tool) under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`.
- Browser test: only `tests/test_wedge_model.py`, foreground, after commit and push.

## Review Focus

- Wheel split: four nodes, each with the same share of outward faces (`wheelFacing`), none inside out (#721).
- Paint material is white with `extras.paint`; the swatch, not the file, carries the colour.
- Nothing sticks up from the `Black` mesh: the car is 1.07 ± 0.1 m high.
- `strings.test.mjs` en/de parity after the new keys.

---

### Task 1: Prepare tool and asset

**Files:** `tools/prepare-wedge.mjs`, `assets/wedge.glb`, `assets/wedge.LICENSE.md`

- [ ] Download the archive to a `mktemp -d` folder (API `GET /v3/models/525b7214f99247758f6532e4e8f79605/download`, Token header), unzip, keep `scene.gltf` + `scene.bin` + `license.txt`.
- [ ] Copy `tools/prepare-mclaren.mjs` to `tools/prepare-wedge.mjs`; adapt the header (source, licence, in-game name), `WHEELBASE_M = 2.5`, `TARGET_TRIS = { min: 20000, max: 25000, aim: 22000 }`.
- [ ] Frame: after baking the root matrix the front is **+z**, up **+y**, across **x**; map `new = k * (z - cz, y - y0, x - cx)` so +x is forward, +y up, +z right (determinant +1; check with the `HeadlightGlass` mesh ending at +x).
- [ ] `MATERIAL_ROLES` per the spec's table: `BodyMetal → Paint`; `Black → Black`; `Undermetal / Metal / WheelMetal / HeadlightMetal / Handles / Mirrors → Trim`; `Tires → Rubber`; `SteeringWheel / Seating / Interior / DashControls / HoodInterior → Interior`; `Windows / HeadlightGlass → Glass`; `Lights → Lamp` (split by end: ahead → LampHead, behind → Trim); `SignalLights → Signal` (split by end: behind → LampTail, ahead → Black); `DROP_MATERIALS = { Logo }`. Unmapped names throw. Strip every texture.
- [ ] Inspect the `Black` primitive's triangles above raw y 1.4 (the roof ends at 1.361): a wing stays; an antenna or open-door geometry is dropped by a y-threshold filter on that primitive. Document what was found in the tool's header.
- [ ] Wheels: the tyre primitive (`Tires`) spans both axles; take its quadrant centres as the wheel centres (bulldog step 2), split `Tires` and `WheelMetal` by quadrant into `wheel_FL/FR/RL/RR`, vertices centred on the tyre centre (bulldog step 3).
- [ ] Roles: Paint white `metal 0.3 rough 0.3 extras.paint`; Trim grey `metal 0.4 rough 0.45`; Black and Rubber near-black rough; Interior dark grey `0.03`; Glass dark alpha 0.3 `extras.glass`; LampHead/LampTail as the mclaren's with their extras.
- [ ] Run under the memory cap; read the printed wheel centres, radius, triangle count and body bounds (Task 2 needs them). Assert: 20–25k triangles, 8 materials, 0 textures, ≤ 1000 KB, body height 1.07 ± 0.1 m.
- [ ] Write `assets/wedge.LICENSE.md` on `assets/estate.LICENSE.md`'s template (title, author SINNIK, source, CC BY 4.0, modifications).
- [ ] Commit `feat(vehicles): prepare the Rhy Wedge model`.

### Task 2: Table entry (node test first)

**Files:** `wedge.js`, `tests/wedge.test.mjs`

- [ ] Write `tests/wedge.test.mjs` from `tests/estate.test.mjs`: shape test (`model`, `gltf { id: 'wedge', url: './assets/wedge.glb', fallback: 'compact' }`, `collision { circle, r 1.2 }`, finite numbers, `checkSound`, `checkCrash`, 2 blinkers); wheels equal Task 1's centres; `Math.round(top * 3.6) === 290`, `topKmh 290`, `cylinders 12`; `gearAt(10) === 0`, `gearAt(250) === 4`; `paintable`, `defaultPaint === 'swiss'`; `buildableId` loading → `compact`, ready → `wedge`; `statBars(WEDGE).top >= 9`.
- [ ] Run `node --test tests/wedge.test.mjs` — FAIL (module missing).
- [ ] Write `wedge.js` (`export const WEDGE`), header comment in `mclaren.js`'s voice (Countach figures, left-hand drive, the old-school fast car), values from the spec's Decisions; wheels/wheelR from Task 1; blinkers at the lamp bounds.
- [ ] Run `node --test tests/wedge.test.mjs` then `node --test tests/*.test.mjs` — PASS.
- [ ] Commit `feat(vehicles): Rhy Wedge table entry`.

### Task 3: Wire into the game, strings, credits

**Files:** `game.js`, `strings.js`, `index.html`, `README.md`, `docs/07-brands-and-permissions.md`, `tests/test_credits.py`

- [ ] `tests/test_credits.py`: `test_wedge_model_is_credited_everywhere` (SINNIK, CC BY 4.0, „1989 Lamborghini Countach" in README/CHANGELOG/LICENSE; `creditWedge` twice in `strings.js` and once in `index.html`) and `test_wedge_model_is_committed_and_small` (≤ 1000 KB) on the mclaren pair (~L173-184). Run — FAIL.
- [ ] `game.js`: `import { WEDGE } from './wedge.js';` next to the mclaren import (~L150); `wedge: WEDGE,` after `mclaren` in `VEHICLES` (~L3539) with the one-line comment pattern.
- [ ] `strings.js` en (~L852) and de (~L1930): `veh_wedge_name` „Rhy Wedge" (both), `veh_wedge_class` „Supercar" / „Supersportwagen", `veh_wedge_desc` (V12 behind the seats, 290 km/h, pop-up lamps, the wing, red from the factory, any colour; no maker); `creditWedge` next to `creditMclaren` (~L591/L1671).
- [ ] `index.html` ~L955: `<small data-i18n="creditWedge"></small>` after `creditMclaren`.
- [ ] `README.md` model list (~L140): the model line on the mclaren's template, "in the game as the **Rhy Wedge** car".
- [ ] `docs/07-brands-and-permissions.md`: a row „Lamborghini Countach shape | Automobili Lamborghini | Vehicle (#861) | Not asked — look-alike, decided 2026-12-12 …" after the Mini row.
- [ ] `node --test tests/*.test.mjs` — PASS (strings parity); `pytest tests/test_credits.py -k wedge` — PASS after Task 5's changelog entry (run again then). Commit `feat(vehicles): Rhy Wedge in the garage and the depot`.

### Task 4: Browser test

**Files:** `tests/test_wedge_model.py`

- [ ] Copy `tests/test_estate_model.py` to `tests/test_wedge_model.py`; `load_wedge`; asserts: `state == 'ready'`, `triangles <= 25000`, `l ≈ 4.17 ± 0.08`, `w ≈ 2.05 ± 0.08`, 4 wheels / 2 front yaw, `lamps.head == 1`, `lamps.tail == 1`, `'Paint' in materials`, `paintColor`; wheels face outwards; the car-select shows `swiss` selected by default, picking `ice` recolours the body; no errors. Drop the estate's silver-metallic test (no finish swatch here).
- [ ] Commit and push, then run `pytest tests/test_wedge_model.py` in the foreground (GPU browser via `PW_CDP_ENDPOINT` as the other model tests). Fix sizes in `wedge.js` if the measured length differs, re-run.
- [ ] Commit `test(vehicles): the Rhy Wedge model builds true to size`.

### Task 5: Changelog

**Files:** `CHANGELOG.md`

- [ ] Under `[Unreleased]` → `### Added`, newest first: German entry with `TZ=Europe/Zurich date '+%F %H:%M'`, 1–3 bold keywords (**Rhy Wedge**, **Keil**), the model credit („1989 Lamborghini Countach", SINNIK, CC BY 4.0), and an indented `- en:` line.
- [ ] `pytest tests/test_credits.py -k wedge` — PASS. Commit `docs(changelog): Rhy Wedge`. Rebase on `main` before the PR (other vehicle PRs land in parallel).
