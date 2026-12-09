# Choosing the Helicopter (#798) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The player picks one of four helicopters (classic, puma, gazelle, h145) in the car-selection screen; F flies the picked one with its own model, size and flight feel; the pick persists in `mm.heli`.

**Architecture:** A pure table `helis.js` merges per-type overrides onto `HELI` (`heli.js`, unchanged). A three.js builder `helimesh.js` builds each model from primitives. `game.js` keeps one `heli` scene group, refills it on a pick, and passes `FLY.cfg` wherever it passed `HELI`. The car-selection screen gets a "Helicopter (F)" row with four buttons and a turntable preview.

**Tech Stack:** vanilla ES modules, three.js (importmap `three`), `node --test`, Playwright (Python, pytest, `server` fixture from `tests/conftest.py`).

**Spec:** `docs/superpowers/specs/2026-12-08-heli-choice-design.md`

## Global Constraints

- Buildless: no new packages, no `package.json` changes, no downloaded models. All four helis are own primitive builds.
- No maker logo, no Rega logo or lettering, no Swiss Air Force roundel or registration, no cross on the H145.
- In-game names (en / de): `Rhy Heli`/`Rhy-Heli`, `Rhy Transporter`/`Rhy-Transporter`, `Rhy Dragonfly`/`Rhy-Libelle`, `Rhy Rescue`/`Rhy-Retter`. Real type names appear only in code, docs and the About credit.
- Class lines (en / de): classic `The yellow all-rounder`/`Der gelbe Allrounder`; puma `Large transport helicopter`/`Grosser Transporthelikopter`; gazelle `Light helicopter with a ducted tail rotor`/`Leichter Helikopter mit Mantelrotor`; h145 `Air-rescue helicopter`/`Rettungshelikopter`.
- `heli.js` is not edited (keeps clear of #1091, which edits `heliInput`).
- Storage key `mm.heli` (plain id string); query `?heli=<id>` wins for one load.
- Every user-facing string in `strings.js` in both `en` and `de`.
- Playwright tests run in the foreground. Commit and push before running them.
- Game code goes in `game.js`, markup in `index.html` (`AGENT-NOTES.md`).

## Review Focus

- A stored `mm.heli` from a removed/unknown id or garbage (`"null"`, `"{}"`) → falls back to `classic`, no console error. (Task 1 test `parseHeli`.)
- Picking another heli **while flying** (pause → Change vehicle) → same position and height, new mesh and cfg, no snap to the ground. (Task 3 test.)
- Back in a vehicle swap after picking a heli → the previous heli comes back (mesh and `mm.heli`). (Task 3 test.)
- Closing the car-selection screen after a heli preview while on the ground → the car is visible again, the heli hidden. (Task 3 test.)
- Phone (390 × 844, `de`) → all four heli buttons visible inside the screen and tappable; the existing phone layout test still passes. (Task 3 test.)

---

### Task 1: `helis.js` — the heli table and choice parsing

**Files:**
- Create: `helis.js`
- Test: `tests/helis.test.mjs`

**Interfaces:**
- Consumes: `HELI` from `./heli.js`.
- Produces: `HELI_IDS: string[]` (`['classic', 'puma', 'gazelle', 'h145']`), `DEFAULT_HELI = 'classic'`, `HELIS: { [id]: { flight: object } }`, `HELI_MESH: { [id]: { blade: number, tailX: number } }`, `heliCfg(id: string) → object` (throws `Error('heliCfg: unknown helicopter <id>')` on an unknown id), `parseHeli(raw: string|null) → id`, `initialHeli(stored: string|null, search: string) → id`.

- [ ] **Step 1: Write the failing tests** in `tests/helis.test.mjs`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HELI } from '../heli.js';
import { HELI_IDS, DEFAULT_HELI, HELIS, HELI_MESH, heliCfg, parseHeli, initialHeli } from '../helis.js';

test('HELI_IDS: four helicopters, classic first and default', () => {
  assert.deepEqual(HELI_IDS, ['classic', 'puma', 'gazelle', 'h145']);
  assert.equal(DEFAULT_HELI, 'classic');
  assert.deepEqual(Object.keys(HELIS), HELI_IDS);
  assert.deepEqual(Object.keys(HELI_MESH), HELI_IDS);
});
test('heliCfg: classic is exactly HELI', () => assert.deepEqual(heliCfg('classic'), HELI));
test('heliCfg: every type has HELI\'s keys, finite and positive where HELI is', () => {
  for (const id of HELI_IDS) { const c = heliCfg(id); assert.deepEqual(Object.keys(c).sort(), Object.keys(HELI).sort(), id);
    for (const k of Object.keys(HELI)) { assert.ok(Number.isFinite(c[k]), `${id}.${k}`); if (HELI[k] > 0) assert.ok(c[k] > 0, `${id}.${k}`); } }
});
test('heliCfg: the agreed overrides', () => {
  assert.deepEqual(HELIS.puma.flight, { top: 38, topNitro: 55, accel: 13, accelNitro: 20, drag: 1.3, yawRate: 0.85, climb: 12, climbAccel: 15, climbDrag: 2.8,
    pitchMax: 0.16, rollMax: 0.2, tiltRate: 3, bobAmp: 0.1, bobRate: 2.0, rotorMargin: 10.5, camDist: 22, camH: 7.5, camAhead: 10, camUp: 2.5 });
  assert.deepEqual(HELIS.gazelle.flight, { top: 42, topNitro: 62, accel: 26, accelNitro: 36, drag: 2.2, yawRate: 1.6, climb: 18, climbAccel: 28, climbDrag: 4,
    pitchMax: 0.3, rollMax: 0.36, tiltRate: 7, bobAmp: 0.22, bobRate: 3.2, rotorMargin: 7, camDist: 13, camH: 5, camAhead: 6.5, camUp: 1.6 });
  assert.deepEqual(HELIS.h145.flight, { top: 44, topNitro: 64, accel: 22, accelNitro: 32, drag: 1.9, yawRate: 1.3, climb: 17, climbAccel: 24, climbDrag: 3.6,
    pitchMax: 0.24, rollMax: 0.3, tiltRate: 5.5, rotorMargin: 7.5, camDist: 15, camH: 5.5, camAhead: 7.5 });
});
test('heliCfg: the take-off assist still ends below its goal (climb / climbDrag <= assistStop)', () => {
  for (const id of HELI_IDS) { const c = heliCfg(id); assert.ok(c.climb / c.climbDrag <= c.assistStop, id); }
});
test('heliCfg: rotorMargin covers each model\'s blades and tail', () => {
  assert.deepEqual(HELI_MESH, { classic: { blade: 5.5, tailX: -7.85 }, puma: { blade: 7.8, tailX: -9.6 }, gazelle: { blade: 5.25, tailX: -6.3 }, h145: { blade: 5.5, tailX: -7.0 } });
  for (const id of HELI_IDS) assert.ok(heliCfg(id).rotorMargin >= Math.max(HELI_MESH[id].blade, -HELI_MESH[id].tailX), id);
});
test('heliCfg: puma is the heaviest to fly, gazelle the most nimble', () => {
  const c = Object.fromEntries(HELI_IDS.map(id => [id, heliCfg(id)]));
  for (const id of HELI_IDS.filter(i => i !== 'puma')) { assert.ok(c.puma.accel < c[id].accel); assert.ok(c.puma.yawRate < c[id].yawRate); assert.ok(c.puma.rotorMargin > c[id].rotorMargin); }
  for (const id of HELI_IDS.filter(i => i !== 'gazelle')) { assert.ok(c.gazelle.accel > c[id].accel); assert.ok(c.gazelle.yawRate > c[id].yawRate); }
});
test('heliCfg: an unknown id throws', () => assert.throws(() => heliCfg('f16'), /unknown helicopter f16/));
test('heliCfg: returns a fresh object (mutating it leaves HELI alone)', () => { const c = heliCfg('classic'); c.top = 1; assert.equal(HELI.top, 40); });
test('parseHeli: valid ids pass, anything else is classic', () => {
  for (const id of HELI_IDS) assert.equal(parseHeli(id), id);
  for (const raw of [null, '', 'null', '{}', '"puma"', 'PUMA', 'f16', '__proto__', 'constructor']) assert.equal(parseHeli(raw), 'classic', String(raw));
});
test('initialHeli: ?heli= wins for this load, an unknown one is ignored', () => {
  assert.equal(initialHeli('gazelle', ''), 'gazelle');
  assert.equal(initialHeli('gazelle', '?heli=puma'), 'puma');
  assert.equal(initialHeli('gazelle', '?vehicle=mini&heli=h145'), 'h145');
  assert.equal(initialHeli('gazelle', '?heli=f16'), 'gazelle');
  assert.equal(initialHeli(null, ''), 'classic');
});
```

- [ ] **Step 2: Run** `node --test tests/helis.test.mjs` — Expected: FAIL (cannot find module `../helis.js`).

- [ ] **Step 3: Implement `helis.js`** (pure: no DOM, no three.js; header comment naming #798 and the spec). `classic.flight` is `{}`. `parseHeli` uses `HELI_IDS.includes(raw)` (never an `in`/`hasOwn` lookup, so `__proto__` falls back). `initialHeli` reads `/[?&]heli=([^&]*)/` like `initialChoice` (`carselect.js:90-98`).

- [ ] **Step 4: Run** `node --test tests/*.test.mjs` — Expected: all PASS.

- [ ] **Step 5: Commit** `git add helis.js tests/helis.test.mjs && git commit -m "feat(heli): table of four helicopters with their flight values (#798)"`

---

### Task 2: `helimesh.js` and flying the chosen heli

**Files:**
- Create: `helimesh.js`
- Modify: `game.js:93` (imports), `game.js:3785-3791` (heli build → `setHeli`), `game.js:5167-5169` (`takeOff`), `game.js:5717-5721` (`stepFly`), `game.js:5811` (`__mm.fly`), `game.js:6221-6222` (`flyCamera`)
- Test: `tests/test_heli_choice.py` (new)

**Interfaces:**
- Consumes: Task 1's `HELI_IDS`, `HELI_MESH`, `heliCfg`, `initialHeli`.
- Produces:
  - `helimesh.js`: `buildHeli(id: string, glass: THREE.Material) → { group: THREE.Group, rotor: THREE.Group, tail: THREE.Object3D | null }` (nose +x, right +z, skid/wheel bottoms at y = 0; `rotor` spins about y, `tail` about z).
  - `game.js`: `let HELI_ID`; `saveHeli()`; `setHeli(id)` (refills the `heli` group, sets `HELI_PARTS = { rotor, tail }` and `FLY.cfg = heliCfg(id)`, keeps every other `FLY` field); `window.__mm.fly()` gains `type` and `cfg: { top, accel, yawRate, rotorMargin }`; `window.__mm.heliParts() → { id, meshes, tail }` (`meshes` = count of `isMesh` under `heli`); `window.__mm.setHeli(id)` (test hook: `HELI_ID = id; saveHeli(); setHeli(id)`).

- [ ] **Step 1: Write the failing tests** in `tests/test_heli_choice.py`, reusing `open_hand`'s pattern from `tests/test_heli.py:16-23` (hand world, data files blocked) with an optional `query` and `viewport`:

```python
def test_default_is_classic_and_flies_with_heli_values(server):
    # F → __mm.fly(): on, type == 'classic', cfg == {top: 40, accel: 20, yawRate: 1.2, rotorMargin: 8}; heliParts().tail is False

@pytest.mark.parametrize("hid,cfg", [("puma", {"top": 38, "accel": 13, "yawRate": 0.85, "rotorMargin": 10.5}),
                                     ("gazelle", {"top": 42, "accel": 26, "yawRate": 1.6, "rotorMargin": 7}),
                                     ("h145", {"top": 44, "accel": 22, "yawRate": 1.3, "rotorMargin": 7.5})])
def test_query_heli_flies_that_type(server, hid, cfg):
    # goto index.html?heli=<hid>; F; fly()["type"] == hid and fly()["cfg"] == cfg; heliParts()["tail"] is True

def test_each_type_has_its_own_mesh(server):
    # for each id via __mm.setHeli(id): collect heliParts()["meshes"]; len(set(counts)) == 4

def test_gazelle_turns_faster_than_puma(server):
    # for each of puma, gazelle: setHeli, F, fly_sim(10); th0 = fly()["th"]; fly_sim(2, ["KeyD"]); turn = fly()["th"] - th0; land (F) between runs
    # assert turn(gazelle) > turn(puma) * 1.5

def test_glass_still_found_on_every_heli(server):
    # for each id: setHeli(id); __mm.glass()["heli"] is not None
```

- [ ] **Step 2: Commit and push the failing tests, then run** `pytest tests/test_heli_choice.py -x -q` (foreground, `timeout` ≥ 600 s). Expected: FAIL (`type` missing from `__mm.fly()`).

- [ ] **Step 3: Implement `helimesh.js`** (header comment like `locomesh.js:1-2`; local `box`/`cyl` helpers; every mesh `castShadow`; the cabin glass mesh uses the passed `glass` material and `userData.glass = true`). Per spec "helimesh.js": classic = the code of `game.js:3789-3791` moved verbatim (`tail: null`); puma olive-grey `0x4b5340`, ~15.5 m, box cabin, engine hump, tapering boom, swept fin, open 5-blade tail rotor + disc r 1.5 on the right (+z) of the fin at `HELI_MESH.puma.tailX`, nose wheel + two sponson main wheels, 4 blades, disc r 7.8; gazelle `0x2f6a96` with white belly, ~9.5 m, large glass bubble, slim boom, fenestron (torus r 0.4 + fan disc) in the fin, skids, 3 blades, disc r 5.25; h145 `0xd8232a`, white band and white boom `0xf2f2f2`, ~11.5 m, rounded cabin, high boom, fenestron r 0.5, stabiliser with end plates, skids, 4 blades, disc r 5.5. Blade length = 2 × `HELI_MESH[id].blade`. Discs: `MeshBasicMaterial({ color: 0xc8d8e8, transparent: true, opacity: 0.13, side: DoubleSide, depthWrite: false })`.

- [ ] **Step 4: Wire `game.js`.** `HELI_ID = initialHeli(localStorage 'mm.heli' (try/catch like game.js:3756), location.search)`; `saveHeli()` writes `mm.heli` in try/catch; the old build at 3787-3791 becomes `setHeli(HELI_ID)` after `FLY` exists. Replace `HELI` with `FLY.cfg` in `takeOff` (`heliStart`), `stepFly` (grid radius `FLY.cfg.rotorMargin + 2`, `heliFloor(..., FLY.cfg)`, `stepHeli(..., FLY.cfg, ceiling)` with the ground ceiling `ground + FLY.cfg.maxAgl`, `heliBob(FLY.t, FLY.cfg)`, `heliLoad(s.v, s.vy, input, FLY.cfg)`), `flyCamera` (`heliChaseFrom(camPos, P, P.th, FLY.cfg)`, `heliChaseStep(..., dt, FLY.cfg)`). `rotor.rotation.y += dt * 24` → `HELI_PARTS.rotor`; add `if (HELI_PARTS.tail) HELI_PARTS.tail.rotation.z += dt * 60`. Drop the `HELI` import if no use remains. Add the three `__mm` hooks from Interfaces.

- [ ] **Step 5: Run** `node --test tests/*.test.mjs`, then (foreground) `pytest tests/test_heli_choice.py tests/test_heli.py -q`. Expected: all PASS, and the page console is empty on load.

- [ ] **Step 6: Commit** `git add helimesh.js game.js tests/test_heli_choice.py && git commit -m "feat(heli): fly the chosen helicopter with its own model and feel (#798)"` and push.

---

### Task 3: The "Helicopter (F)" row in the car-selection screen

**Files:**
- Modify: `index.html` (after `#cschairrow`, `index.html:1004`; CSS near `index.html:557` and the `max-width:700px` block at `index.html:579`), `game.js` (`CARSEL` at 6817, `openCarSel`/`closeCarSel`/`openVehicleSwap`/`leaveVehicleSwap`/`restoreVehicleSwap` at 6820-6832, `selectVehicle` 6834, `stepVehicle`, `renderCarSel`, paint handler, `stepTurntable` 6260), `strings.js` (en and de blocks)
- Test: `tests/test_heli_choice.py`

**Interfaces:**
- Consumes: Task 2's `HELI_ID`, `saveHeli()`, `setHeli(id)`, `HELI_PARTS`, `FLY.cfg`; Task 1's `HELI_IDS`, `heliCfg`.
- Produces: markup `#cshelirow`, `#csheliname`, `#cshelis` with `button[data-heli]` (`aria-pressed`); `CARSEL.showHeli: boolean`; `CARSEL.swap.heli`; `pickHeli(id)`; strings `heliLabel`, `heli_<id>_name`, `heli_<id>_class` for the four ids; `window.__mm.carsel()` gains `heli: HELI_ID, showHeli: CARSEL.showHeli, heliVisible: heli.visible`.

- [ ] **Step 1: Write the failing tests** (append to `tests/test_heli_choice.py`):

```python
def test_row_shows_four_helis_classic_pressed(server):
    # open car selection (#carbtn): 4 buttons in #cshelis with data-heli classic/puma/gazelle/h145; classic aria-pressed="true";
    # en texts "Rhy Heli", "Rhy Transporter", "Rhy Dragonfly", "Rhy Rescue"; #csheliname == "The yellow all-rounder"

def test_pick_persists_and_previews(server):
    # click [data-heli=gazelle]: localStorage mm.heli == "gazelle"; carsel()["showHeli"] and carsel()["heliVisible"] are True; #csheliname contains "ducted"
    # click #csnext: showHeli False; close (#csback): heliVisible False, carVisible True
    # reload: carsel()["heli"] == "gazelle"; F → fly()["type"] == "gazelle"

def test_swap_mid_flight_switches_and_keeps_height(server):
    # F, fly_sim(10); y0 = fly()["y"]; Escape → #pausevehicle → click [data-heli=puma] → #csrace (Drive on)
    # fly()["type"] == "puma", abs(fly()["y"] - y0) < 1, fly()["on"] is True, heliVisible True

def test_back_in_a_swap_restores_the_heli(server):
    # pause → #pausevehicle → click [data-heli=h145] → #csback: carsel()["heli"] == "classic", localStorage mm.heli == "classic"

def test_row_hidden_in_the_multiplayer_pick(server):
    # with CARSEL.mp (open via the lobby path used in tests/test_carselect.py or a __mm hook if one exists): #cshelirow hidden

def test_phone_row_fits_and_taps_de(server):
    # viewport 390x844, gg-lang "de": open car selection; each of the 4 buttons is_visible, bounding box inside the viewport after scrolling into view,
    # height >= 44; texts "Rhy-Heli", "Rhy-Transporter", "Rhy-Libelle", "Rhy-Retter"; tap [data-heli=h145] → mm.heli == "h145"
```

- [ ] **Step 2: Commit, push, run** `pytest tests/test_heli_choice.py -x -q` (foreground). Expected: the new tests FAIL (`#cshelis` missing).

- [ ] **Step 3: Markup, CSS and strings.** Row: `<div id="cshelirow"><div class="cs-label cs-split"><span data-i18n="heliLabel">Helicopter (F)</span><span id="csheliname"></span></div><div id="cshelis" class="cs-helis" role="group"></div></div>`. `.cs-helis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}`; in the `max-width:700px` block `grid-template-columns:repeat(2,minmax(0,1fr))` and `min-height:44px`; pressed state styled like `.cs-chips [aria-pressed=true]`. Strings: `heliLabel` en `Helicopter (F)` / de `Helikopter (F)`, names and class lines from Global Constraints.

- [ ] **Step 4: Glue.** `renderCarSel` fills `#cshelis` (escaped text via `tr('heli_<id>_name')`, `aria-pressed`), `#csheliname` = `tr('heli_<HELI_ID>_class')`, `#cshelirow.hidden = CARSEL.mp`. `pickHeli(id)`: guard `HELI_IDS.includes(id)`; `HELI_ID = id; saveHeli(); setHeli(id); CARSEL.showHeli = true; renderCarSelKeepFocus()`; extend `renderCarSelKeepFocus` to re-find `[data-heli=…]`. `$('cshelis').onclick` → `pickHeli`. `CARSEL.showHeli = false` in `openCarSel`, `selectVehicle`, the paint handler and `closeCarSel`/`leaveVehicleSwap`; both close paths end with `heli.visible = FLY.on` and the car visibility the camera step sets. `stepTurntable`: when `CARSEL.showHeli`, `car.visible = false; heli.visible = true`, place `heli` at the stage pose (y = stage y, rotation like the car, no bob), orbit distance `max(VEH.camera.chase.dist * 1.5, FLY.cfg.camDist)`, height `FLY.cfg.camH`, and spin `HELI_PARTS.rotor` slowly. `openVehicleSwap` stores `heli: HELI_ID` in `CARSEL.swap`; `restoreVehicleSwap` calls `pickHeli`'s state change (without preview) when it differs.

- [ ] **Step 5: Run** (foreground) `pytest tests/test_heli_choice.py tests/test_carselect.py tests/test_heli.py -q` and `node --test tests/*.test.mjs`. Expected: all PASS, including `test_phone_layout_de` and `test_vehicle_change_while_flying_shows_the_car_not_the_heli`.

- [ ] **Step 6: Commit** `git add index.html game.js strings.js tests/test_heli_choice.py && git commit -m "feat(heli): choose the helicopter in the car selection (#798)"` and push.

---

### Task 4: Credits, brand tracker, changelog

**Files:**
- Modify: `index.html:910-911` (About → Credits → Models), `strings.js` (en + de), `docs/07-brands-and-permissions.md` (tracker table), `CHANGELOG.md` (`[Unreleased]`)
- Test: `tests/test_heli_choice.py`

**Interfaces:**
- Consumes: nothing from earlier tasks.
- Produces: string `creditHelis`.

- [ ] **Step 1: Write the failing test:**

```python
def test_about_credits_name_the_helicopters(server):
    # open About, Credits tab: a [data-i18n=creditHelis] element whose text contains "Super Puma", "Gazelle", "H145" and "slop-newyork"
```

- [ ] **Step 2: Run** it (foreground). Expected: FAIL.

- [ ] **Step 3: Implement.** Append `<small data-i18n="creditHelis"></small>` after `creditTanker`. en: `Helicopters: own low-poly look-alikes of the Super Puma, Gazelle and H145, without maker or operator markings; flight feel after mrdoob/slop-newyork (MIT)`. de: `Helikopter: eigene Low-Poly-Nachbauten von Super Puma, Gazelle und H145, ohne Hersteller- oder Betreiberzeichen; Flugverhalten nach mrdoob/slop-newyork (MIT)`. Tracker row: `| Super Puma, Gazelle, H145 shapes; air-rescue red/white | Airbus Helicopters; Rega | Choosable helicopters (#798) | **Not asked — look-alike, decided 2026-12-08 (#798).** Built from primitives, generic in-game names (Rhy Transporter, Rhy Dragonfly, Rhy Rescue), no logo, lettering, roundel or registration. |`. CHANGELOG under `## [Unreleased]` → `### Added` (create the heading if absent), timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, German like the existing entries: `` - `<timestamp>` Im **Auto-Auswahl**-Bildschirm wählst Du jetzt den **Helikopter** für <kbd>F</kbd>: den gelben Rhy-Heli, den grossen **Rhy-Transporter**, die flinke **Rhy-Libelle** oder den rot-weissen **Rhy-Retter**. ``

- [ ] **Step 4: Run** (foreground) `pytest tests/test_heli_choice.py tests/test_about.py tests/test_about_tabs.py -q` and `node --test tests/*.test.mjs`. Expected: all PASS.

- [ ] **Step 5: Commit** `git add index.html strings.js docs/07-brands-and-permissions.md CHANGELOG.md tests/test_heli_choice.py && git commit -m "docs(heli): credit the helicopters and log the look-alikes (#798)"` and push.
