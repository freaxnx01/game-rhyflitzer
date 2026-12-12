# Rhy Boxer (#862) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A drivable Impreza WRX STI look-alike, blue with gold wheels and the tall rear wing, fixed livery, unbranded, credited.

**Architecture:** `tools/prepare-boxer.mjs` turns the CC BY Sketchfab model into `assets/boxer.glb` (the `prepare-knight.mjs`
output contract). `boxer.js` is the pure vehicle entry (node-tested). `game.js` imports it into `VEHICLES`; strings, credits and
tests follow the Rhy Knight commit `73bd413d` (with `game.js` where that commit edited `index.html`'s table).

**Tech Stack:** vanilla JS ES modules, three.js (game.js only), `@gltf-transform` + `meshoptimizer` (prepare tool, run outside the
repo), `node --test`, Python Playwright on the GPU browser.

**Spec:** `docs/superpowers/specs/2026-12-12-subaru-rally-saloon-design.md`

## Global Constraints

- TDD per task: failing test first, minimal implementation, verify green. Run only targeted tests: `node --test tests/boxer.test.mjs`
  and the named Playwright files (`PW_CDP_ENDPOINT=http://192.168.1.120:9223 pipeline/.venv/bin/python -m pytest <file> -q`,
  foreground), never the whole suite.
- Vehicle id `boxer`; names en/de **Rhy Boxer**; class en "Rally saloon", de "Rallye-Limousine"; `type: 'sport'`; `paint: false`;
  `gltf.fallback: 'compact'`. German text with `Du` capitalised, real umlauts.
- Unbranded: no star emblem, no "STI"/"WRX"/"Subaru" lettering, no plate text, no decals. Blue body, gold rims (spec A7).
- Budget (#368): ≤ 25 000 triangles, no textures, ≤ 8 material roles, ≤ 250 KB compressed; `EXT_meshopt_compression` only.
- Source: Sketchfab uid `d2a7a11fec074476a797fec81ac4b0e8` (iammoney45, CC BY 4.0). Download it yourself with
  `SKETCHFAB_API_TOKEN` (direnv: `direnv exec /home/freax/repos/github/freaxnx01/public …`) into your own `mktemp -d`; never
  ask the user to. Fallback uid `d5fb1b03ae724f7ba9dbbbaf0c16cdf8` (ddiaz-design, CC BY-NC-SA 4.0, simplify to ~24k, badges off).
- The prepare tool runs from a scratch dir outside the repo under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`
  (usage header of `tools/prepare-knight.mjs`). Commit the glb and `assets/boxer.LICENSE.md` with the tool.
- Commits reference #862; CHANGELOG entry under `[Unreleased]` → `### Added`, German with an `- en:` line, timestamp
  `TZ=Europe/Zurich date '+%F %H:%M'`, bold 1–3 keywords.
- Landing order: #861/#863/#864/#865/#867 edit the same files; rebase on `main` before the PR and re-bump the carselect counts.

## Review Focus

- The two rally cars must differ in the gallery bars: Task 2's node test pins `statBars(BOXER) !== statBars(RALLY)` and top 250 km/h.
- Nothing brand-shaped survives: Task 1's render check (front, rear three-quarter) is looked at, not only counted.
- The compact must stand in while the glb loads (`buildableId('boxer', BOXER, 'loading') === 'compact'`).

---

### Task 1: the model

**Files:** Create `tools/prepare-boxer.mjs`, `assets/boxer.glb`, `assets/boxer.LICENSE.md`; Test `tests/test_boxer_model.py`

**Interfaces:**
- Output contract (header of `tools/prepare-knight.mjs`): metres, +x forward, +y up, +z right, wheels on y = 0, origin on the
  axle midpoint, wheelbase 2.525 m (the 2006 STI's); root node `boxer` → `body`, `wheel_FL` `wheel_FR` `wheel_RL` `wheel_RR`
  (translation = tyre centre, vertices centred). Materials by role: `Body` (blue), `Rim` (gold), `Rubber`, `Black`, `Interior`,
  `Glass { extras: { glass: true } }`, `LampHead { extras: { lamp: 'head' } }`, `LampTail { extras: { lamp: 'tail' } }`. No `Paint`.
- The tool prints the wheel centres, the radius, the corner-lamp positions and the body extent — Task 2 copies them.

- [ ] Step 1: `tests/test_boxer_model.py` in the shape of `tests/test_knight_model.py` (`load_knight` → `load_boxer`): state `ready`,
  `triangles <= 25000`, length 4.4 ± 0.1 m, four wheel nodes with two steering, `lamps.head == 1` and `lamps.tail == 1`,
  `"Paint" not in materials`, `"Rim" in materials`, no page errors.
- [ ] Step 2: run it → FAIL (no glb).
- [ ] Step 3: write `tools/prepare-boxer.mjs` from `prepare-knight.mjs`: map every source material/mesh name to a role (throw on an
  unmapped name), drop an emblem mesh if there is one, bake transforms, scale to the wheelbase, group the wheels into the four
  nodes, rebuild normals, weld, meshopt. Run it outside the repo; copy the glb in; write `assets/boxer.LICENSE.md` like
  `assets/knight.LICENSE.md` (title, author, source URL, CC BY 4.0, the modifications list).
- [ ] Step 4: run the model test → pass. Render front, rear three-quarter and side on the GPU browser into your mktemp dir and look at
  them: blue body, gold rims, the wing, dark windows, nothing brand-shaped. Fix the role map if a part has the wrong colour.
- [ ] Step 5: commit `feat(boxer): the rally saloon model from a CC BY Impreza WRX STI (#862)`.

### Task 2: the vehicle entry and its credits

**Files:** Create `boxer.js`, `tests/boxer.test.mjs`; Modify `game.js` (import, `VEHICLES` after `estate`), `strings.js` (en + de:
`veh_boxer_name/_class/_desc`, `creditBoxer`), `index.html` (`<small data-i18n="creditBoxer">` in the credits line), `README.md`
(credit line next to the Knight's), `CHANGELOG.md`, `tests/test_carselect.py` (every vehicle count +1), `tests/test_credits.py`
(`test_boxer_model_is_credited_everywhere`, `test_boxer_model_is_committed_and_small`)

**Interfaces:**
- `export const BOXER` with the fields of `knight.js`: `type 'sport'`, `model 'gltf'`, `gltf { id: 'boxer', url: './assets/boxer.glb',
  fallback: 'compact' }`, `paint: false`, `wheels`/`wheelR`/`blinkers` from Task 1's printout, `collision { shape: 'circle', r: 1.25 }`,
  `drive { top: 69.4, topNitro: 95, accel: 17, accelNitro: 36, brake: 25, reverse: 8, reverseMax: 14, grip: 11, gripHandbrake: 1.8,
  steerRate: 2.7, airSteer: 0.4 }`, `mass: 1.5`, `engineAt [1.5, 0.7, 0]`, cameras as `estate.js`, `sound.gears` six forward
  (`[0, 50, 85, 125, 170, 215, 999]`), engine `cylinders 4, idleRpm 750, shiftRpm 6500, limitRpm 7000, topKmh 250`, harmonics with
  strong `mul 0.5` (gain 0.6) and `mul 1.5` (gain 0.35), filter idle 350 / open 2800, horn notes `[349, 440]`.

- [ ] Step 1: `tests/boxer.test.mjs` in the shape of `tests/knight.test.mjs`: the entry shape (`checkSound`, `checkCrash`, two
  blinkers), wheels match the tool's printout, `Math.round(top * 3.6) === 250`, six gears (`gearAt(240, gears) === 5`), livery fixed
  (`paintable(BOXER) === false`, `buildableId` loading → `compact`, ready → `boxer`), and
  `assert.notDeepEqual(statBars(BOXER), statBars(RALLY))` importing `RALLY` from `../rally.js`. Credits test: "iammoney45",
  "CC BY 4.0", "2006 Subaru Impreza WRX STI" in README, CHANGELOG, `assets/boxer.LICENSE.md`; `strings.count("creditBoxer") == 2`
  and `data-i18n="creditBoxer"` in `index.html`; glb 50 KB < size ≤ 1000 KB.
- [ ] Step 2: run `node --test tests/boxer.test.mjs` and `pytest tests/test_credits.py -q` → FAIL.
- [ ] Step 3: implement `boxer.js` (header comment: what the car is, the STI numbers, why it differs from the Rhy Rally); the
  `game.js` import and `boxer: BOXER,   // Rhy Boxer, …` line; strings en/de — desc in the voice of `veh_rally_desc`/`veh_estate_desc`
  (blue with gold wheels, the wing, all-wheel drive that sticks, a boxer that rumbles, 250 km/h); credits in both languages in the
  wording of `creditKnight`; README and CHANGELOG lines; bump the counts in `tests/test_carselect.py` (currently 22 → 23).
- [ ] Step 4: `node --test tests/boxer.test.mjs`, `pytest tests/test_credits.py tests/test_carselect.py tests/test_boxer_model.py -q`
  → pass.
- [ ] Step 5: commit `feat(vehicles): Rhy Boxer, a rally saloon with a rear spoiler (#862)`.

### Task 3: push and hand-off

**Files:** none (verification only)

- [ ] Step 1: `git fetch origin && git rebase origin/main`; if a sibling vehicle landed, re-bump the carselect counts and rerun
  `pytest tests/test_carselect.py -q`.
- [ ] Step 2: push the branch, open the PR (summary, the three render screenshots' paths, the targeted tests run), `Closes #862`.
