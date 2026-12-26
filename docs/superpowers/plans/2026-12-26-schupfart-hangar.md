# Schupfart Hangar Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Choose an aircraft in a hangar at Schupfart: look at it, page through the others, get in (#2714).

**Architecture:** `hangar.js` (pure: the list, the door, keys, framing) and `hangarmesh.js` (three.js: door, studio, releasing a model) carry the parts that can stand alone. `game.js` gets one `HANGAR` state with its dialog, a table `HANGAR_CRAFT` that says how each aircraft is loaded and built, and three ways in: the enterables register, the car's <kbd>E</kbd> and a J row. Flying and boarding code stays as it is.

**Tech Stack:** Vanilla ES modules, three.js 0.187, `node --test`, Playwright (pytest). No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-26-schupfart-hangar-design.md`; UI: `docs/design/schupfart-hangar/wireframe.md` and `flow.md`.

## Global Constraints

- **Prerequisites:** the owner approved the wireframe and flow in #2714, and #2691 (Hunter) is on `main`. If not, stop and say so.
- **Names from #2691** used here: `HUNTER_S`, `loadHunter`, `jumpToHunter`, `PLANE_ROWS` in `game.js`, and `buildHunterJet` on the loaded module. The Hunter was built by hand, so check them first; where a name or the build call differs, use what `seatInPlaneAt` uses. If #2692 or #2693 is merged too, the loader is `LAZY_JETS` / `LAZY_FLYERS` with `lazyAsk`: use that, and add those aircraft to the list.
- Nothing of a lazily loaded aircraft is requested before it is on the stage or picked. No static import of its modules, no `modulepreload`.
- `hangar.js` is pure: no three.js, no DOM.
- The view builds its own copy of every aircraft and never touches `PLANE.group` or `PLANE.groups`.
- `plane.js`, `jet.js`, `venommesh.js`, `planemesh.js`, `carselect.js` and the aircraft modules stay unchanged.
- World queries in `game.js` go through `WV` (`tests/worldaccess.test.mjs`).
- Texts in `de` and `en`; German with real umlauts, `ss` instead of `ß`, capital `Du`. No manufacturer names.
- Do not run browser tests or start Chromium in the pipeline (`AGENT-NOTES.md`, "No SwiftShader"). The PR's `Tests` workflow runs them; say so in the PR body.
- Find code by the quoted names, not by line number.

## Review Focus

- Quick paging past a lazily loaded aircraft: it is never fetched (Task 4, `skimming`).
- Paging on or closing while a file is loading: the late file changes nothing (Task 4, `late_load`).
- A J pick of the Hunter is still loading when the hangar opens: it must not seat the player behind the view (Task 4, `pending_pick`).
- Paging round many times: memory does not grow (Task 4, `released`).
- The tab is hidden while the hangar is open: no pause menu on top of it (Task 4, `hidden_tab`).

---

### Task 1: The hangar's data and rules

**Files:** `hangar.js`, `strings.js`, `tests/hangar.test.mjs`

- Create: `hangar.js`, `tests/hangar.test.mjs`
- Modify: `strings.js`

**Interfaces:**
- Produces in `hangar.js`:
  - `HANGAR_LIST`: `[{ id, name, year, topKmh, text }]`, `text` a string key.
  - `HANGAR_DOOR = { x: -1082.2, z: 4679.7, th: 1.281, w: 12, h: 4.2, reachCar: 8 }`; `th` is the direction you walk in.
  - `DWELL_MS = 300`.
  - `startIndex(list, last)`: the index of id `last`, else 0.
  - `hangarKeyAction(e, onButton)`: `'back' | 'prev' | 'next' | 'go' | 'pass' | 'ignore'`.
  - `frameDist(radius, fovDeg, aspect, fw, fh)`: the camera distance at which a sphere fits a stage that covers the fractions `fw`, `fh` of the screen.

- [ ] **Step 1: Write the failing tests.** `tests/hangar.test.mjs`:

```js
// #2714: the hangar's list and rules -- pure, `node --test tests/hangar.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HANGAR_LIST, HANGAR_DOOR, startIndex, hangarKeyAction, frameDist } from '../hangar.js';
import { PLANE, STAND, stepPlane } from '../plane.js';
import { JET } from '../jet.js';
import { HUNTER_JET } from '../hunter.js';
import { VENOM } from '../venom.js';
import { STRINGS } from '../strings.js';

const game = readFileSync(new URL('../game.js', import.meta.url), 'utf8');
const CFG = { cub: PLANE, venom: JET, hunter: HUNTER_JET };

// 60 s level at full throttle, km/h
function levelKmh(cfg) {
  let s = { x: 0, z: 0, y: 400, th: 0, v: cfg.vFull, vy: 0, pitch: 0, roll: 0, rollRate: 0, hold: 0, throttle: 1, ground: false };
  for (let i = 0; i < 3600; i++) s = stepPlane(s, { pitch: 0, bank: 0, rudder: 0, throttle: 1 }, 1 / 60, 0, cfg);
  return s.v * 3.6;
}

test('HANGAR_LIST_Shipped_HasTheThreeAircraftInOrder', () => {
  assert.deepEqual(HANGAR_LIST.map((c) => [c.id, c.name, c.year]), [['cub', 'Super Cub', 1949], ['venom', 'Venom', 1949], ['hunter', 'Hunter', 1951]]);
});
test('HANGAR_LIST_TopSpeed_IsWhatTheFlightModelReaches', () => {
  for (const c of HANGAR_LIST) if (CFG[c.id]) assert.ok(Math.abs(levelKmh(CFG[c.id]) - c.topKmh) <= 10, `${c.id}: ${levelKmh(CFG[c.id])}`);
});
test('HANGAR_LIST_EveryAircraftWithAJRow_IsInTheHangar', () => {
  const rows = [.../const PLANE_ROWS = \{([^}]*)\}/.exec(game)[1].matchAll(/(\w+):/g)].map((m) => m[1]);
  assert.deepEqual(rows.filter((k) => !HANGAR_LIST.some((c) => c.id === k)), []);
});
test('HANGAR_DOOR_Position_IsClearOfBothParkedAircraft', () => {
  const far = (x, z) => Math.hypot(HANGAR_DOOR.x - x, HANGAR_DOOR.z - z) - HANGAR_DOOR.reachCar;
  assert.ok(far(STAND.x, STAND.z) > PLANE.reachCar); assert.ok(far(...VENOM.at) > JET.reachCar);
});
test('startIndex_KnownUnknownOrNone_FindsItOrStartsAtTheFirst', () => {
  assert.deepEqual(['venom', 'nope', null].map((id) => startIndex(HANGAR_LIST, id)), [1, 0, 0]);
});
test('hangarKeyAction_Keys_PageBoardLeaveAndSwallowTheRest', () => {
  const act = (code, onButton = false) => hangarKeyAction({ code }, onButton);
  assert.deepEqual(['Escape', 'ArrowLeft', 'ArrowRight', 'Enter', 'NumpadEnter', 'Tab', 'Space', 'KeyJ', 'KeyE'].map((c) => act(c)),
    ['back', 'prev', 'next', 'go', 'go', 'pass', 'pass', 'ignore', 'ignore']);
  assert.equal(act('Enter', true), 'pass');   // a focused button takes its own Enter
});
test('frameDist_Sphere_FitsTheTighterSideOfTheStage', () => {
  const d = frameDist(5, 40, 1.6, 0.5, 0.6), t = Math.tan(20 * Math.PI / 180);
  assert.ok(Math.abs(Math.sin(Math.atan(t * Math.min(0.6, 1.6 * 0.5))) * d - 5) < 1e-9);
  assert.ok(frameDist(5, 40, 0.5, 0.9, 0.4) > frameDist(5, 40, 1.6, 0.9, 0.4));
});
test('strings_Hangar_ExistInBothLanguages', () => {
  const keys = ['jumpHangar', 'hangarPrompt', 'hangarTitle', 'hangarSub', 'hangarYear', 'hangarTop', 'hangarGo', 'hangarPrev', 'hangarNext', 'hangarCount', 'hangarDrag', 'hangarLoading', 'hangarFailed', 'hangarRetry', 'hangarClosed', ...HANGAR_LIST.map((c) => c.text)];
  for (const l of ['de', 'en']) for (const k of keys) { assert.ok(STRINGS[l][k], `${l} ${k}`); assert.doesNotMatch(String(STRINGS[l][k]), /ß/); }
  assert.equal(STRINGS.de.hangarCount(1, 3), 'Flugzeug 1 von 3');
});
```

- [ ] **Step 2: Run** `node --test tests/hangar.test.mjs` — expected: FAIL, `hangar.js` is missing.
- [ ] **Step 3: Write `hangar.js`** to the interfaces above. `topKmh`: cub 180, venom 610, hunter 730; `text`: `hangarTextCub`, `hangarTextVenom`, `hangarTextHunter`. If the speed test fails, correct the number in the list to the flight model's value rounded to 10, never the test. `frameDist` = `radius / Math.sin(Math.atan(Math.tan(fov / 2) * Math.min(fh, aspect * fw)))`.
- [ ] **Step 4: Strings**, next to `jumpVenom`:

| key | de | en |
|---|---|---|
| `jumpHangar` | `Hangar: Flugzeug auswählen` | `Hangar: choose an aircraft` |
| `hangarPrompt` | `E: in den Hangar` | `E: into the hangar` |
| `hangarTitle` | `Hangar` | `Hangar` |
| `hangarSub` | `Flugplatz Schupfart` | `Schupfart airfield` |
| `hangarYear` (function of the year) | `Erstflug 1949` | `First flight 1949` |
| `hangarTop` | `Spitze` | `Top speed` |
| `hangarGo` | `Einsteigen ›` | `Get in ›` |
| `hangarPrev` / `hangarNext` | `Vorheriges Flugzeug` / `Nächstes Flugzeug` | `Previous aircraft` / `Next aircraft` |
| `hangarCount` (function of i, n) | `Flugzeug 1 von 3` | `Aircraft 1 of 3` |
| `hangarDrag` | `Ziehen zum Drehen` | `Drag to rotate` |
| `hangarLoading` (function of the name) | `Hunter wird geladen …` | `Loading the Hunter …` |
| `hangarFailed` (function of the name) | `Hunter liess sich nicht laden.` | `The Hunter could not be loaded.` |
| `hangarRetry` | `Nochmals versuchen` | `Try again` |
| `hangarClosed` | `Der Hangar ist gerade zu: nicht im Mehrspieler, bei Lieferungen oder 1952` | `The hangar is closed right now: not in multiplayer, on deliveries or in 1952` |
| `hangarTextCub` | `Langsam und gutmütig. Hebt nach wenigen Metern ab und landet fast überall.` | `Slow and good-natured. Lifts off after a few metres and lands almost anywhere.` |
| `hangarTextVenom` | `Düsenjet der Schweizer Luftwaffe. Braucht die ganze Piste, fliegt dafür Loopings.` | `A jet of the Swiss Air Force. Needs the whole runway, but flies loops.` |
| `hangarTextHunter` | `Schneller als die Venom und wendiger in der Rolle.` | `Faster than the Venom and quicker in the roll.` |

- [ ] **Step 5: Run** `node --test tests/*.test.mjs` — expected: PASS.
- [ ] **Step 6: Commit** `feat(plane): the hangar's aircraft list and rules (#2714)`.

### Task 2: The view

**Files:** `hangarmesh.js`, `index.html`, `game.js`, `tests/hangar.test.mjs`

- Create: `hangarmesh.js`
- Modify: `index.html`, `game.js`
- Test: `tests/hangar.test.mjs`

**Interfaces:**
- Consumes: Task 1; `cycle`, `spinStep`, `SPIN_RESUME`, `lookShift` from `carselect.js`; `showCockpit` from `planemesh.js`; `buildCub`, `buildVenomJet`; `loadHunter`, `HUNTER_S`; `seatInPlane`, `jumpToPlane`, `canBoardPlane`, `holdSound`, `releaseFootLock`.
- Produces in `hangarmesh.js`:
  - `buildStudio()`: `{ scene, camera }`; a grey background, a round floor of radius 14 at y = 0, a hemisphere and a directional light without shadows; fov 40, near 0.1, far 200.
  - `releaseModel(group)`: takes the group from its parent and disposes each mesh's geometry, its material or materials, and every texture on them. Leaves a `Sprite`'s geometry alone, which three.js shares.
  - `buildDoor(door)`: used in Task 3.
- Produces in `game.js`: `HANGAR`, `HANGAR_CRAFT`, `hangarOpenable()`, `openHangar(from)` with `from` `'door' | 'jump'`, `closeHangar()`, `stepHangar(dt)`, and the test hook `__mm.hangar`.

- [ ] **Step 1: Write the failing test** in `tests/hangar.test.mjs`:

```js
test('hangar_LazyAircraft_AreNotImportedStatically', () => {
  for (const f of ['../hangar.js', '../hangarmesh.js', '../game.js']) assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), /^import[^\n]*'\.\/hunter(mesh)?\.js'/m, f);
});
test('hangar_Craft_CoversTheWholeList', () => {
  const body = /const HANGAR_CRAFT = \{([\s\S]*?)\n\};/.exec(game)[1];
  for (const c of HANGAR_LIST) assert.match(body, new RegExp(`^\\s*${c.id}: `, 'm'));
});
```

- [ ] **Step 2: Run** `node --test tests/hangar.test.mjs` — expected: FAIL, no `hangarmesh.js` and no `HANGAR_CRAFT`.
- [ ] **Step 3: Markup and CSS** in `index.html`, right after `#carsel`, as in the wireframe. `#hangar` (`hidden`, `role="dialog"`, `aria-modal="true"`, `aria-labelledby="hangartitle"`) with the `cs-head`, `cs-body`, `cs-info`, `cs-foot`, `cs-tag`, `cs-arrow`, `cs-hint`, `cs-label`, `cs-name`, `cs-desc` classes. Ids: `hangartitle`, `hgstage`, `hgcount`, `hgprev`, `hgnext`, `hgmsg` (`role="status"`), `hgretry`, `hgyear`, `hgname`, `hgtext`, `hgtop`, `hgback` (string `carselBack`), `hggo`. Add `#hangar` to the selectors written for `#carsel`: the dialog frame, `[hidden]`, the `z-index: 1` children, `h1`, the stage (`#csstage` → also `#hgstage`), the arrows' sides, the 700 px block, the rules that hide `#hud`, `#touch` and `#keybar`, and both `#game-nav` rules.
- [ ] **Step 4: Write `hangarmesh.js`** to the interfaces.
- [ ] **Step 5: The state and the table** in `game.js`, after the plane code:

```js
// #2714: how the hangar gets each aircraft -- always its own copy, so releasing it never touches a parked or flown one
const HANGAR_CRAFT = {
  cub: { build: () => buildCub() },
  venom: { build: () => buildVenomJet() },
  hunter: { load: () => loadHunter(), build: () => HUNTER_S.mod.buildHunterJet() },
};
const HANGAR = { on: false, from: 'door', i: 0, last: null, state: 'settling', ask: 0, timer: 0, model: null, radius: 1, mid: 1, studio: null, spin: { angle: 0, idle: SPIN_RESUME }, drag: 0, dragX: null };
// one look at one aircraft: whatever happens later (paging, closing, a retry) raises HANGAR.ask and makes this one stale
async function showCraft(ask) {
  const craft = HANGAR_LIST[HANGAR.i], how = HANGAR_CRAFT[craft.id];
  HANGAR.state = 'loading'; renderHangar();
  console.info(`Showing the ${craft.name} in the hangar.`);
  let model;
  try { await how.load?.(); if (ask !== HANGAR.ask) return; model = await how.build(); } catch (e) {
    console.warn(`The ${craft.name} could not be shown in the hangar:`, e);
    if (ask === HANGAR.ask) { HANGAR.state = 'failed'; renderHangar(); }
    return;
  }
  if (ask !== HANGAR.ask) { releaseModel(model); return; }
  standCraft(model); HANGAR.state = 'ready'; renderHangar();
  console.info(`The ${craft.name} is on the stage.`);
}
```

- [ ] **Step 6: The rest of the view**, one small function each:
  - `hangarOpenable = () => PLANE_ON && !ERA.on && !NET.session && !deliveryActive()`.
  - `standCraft(model)`: hides `userData.flame` and the cockpit (`showCockpit(model, false)`), shows `userData.gear`, puts the group at the origin with zero rotation and `visible = true`, adds it to the studio. `radius` is half the diagonal of its `Box3` without invisible objects, `mid` the box's middle height.
  - `lookAtCraft()`: `ask++`, clear the timer, release `HANGAR.model`, state `'settling'`, remember `HANGAR.last`, render, then `setTimeout(() => showCraft(ask), DWELL_MS)`.
  - `pageHangar(step)`: `cycle`, then `lookAtCraft()`. `hgretry` calls `lookAtCraft()` too.
  - `openHangar(from)`: when not openable, `closeJump()` and toast `hangarClosed`. Otherwise `HUNTER_S.ask++` (a pick from J that is still loading must not seat anyone behind the view), `closeJump()`, `closeHelp()`, `releaseFootLock()`, clear `keys`, `holdSound(true)`, build the studio on the first opening, `startIndex(HANGAR_LIST, HANGAR.last)`, show the dialog, `lookAtCraft()`, focus `hgnext`.
  - `closeHangar()`: `ask++`, clear the timer, release the model, hide the dialog, blur, `holdSound(false)`.
  - `boardFromHangar()`: only in state `'ready'`. Close first; from the door `if (canBoardPlane()) seatInPlane(kind)`, from J `jumpToPlane(JUMP_ENTRIES.find((e) => e.plane === kind))`.
  - `renderHangar()`: texts, `hggo.disabled = state !== 'ready'`, `hgmsg` with `hangarLoading` in `'settling'` and `'loading'` or `hangarFailed`, `hgretry` only in `'failed'`. Also on `gg-langchange` while open.
  - `stepHangar(dt)`: `spinStep` with the drag, camera at angle and 0.22 rad above level, distance `frameDist(radius * 1.05, …)` from the stage's rectangle, aimed at `mid` with `lookShift` as `stepTurntable` does, aspect from the window; renders the studio.
  - `hangarKey(e)`: `hangarKeyAction(e, document.activeElement?.tagName === 'BUTTON')`; everything but `'pass'` is `preventDefault`ed, `'back'` and `'go'` ignore a repeat.
  - Stage dragging as on `csstage`.
- [ ] **Step 7: Hook it into the game.**
  - Keydown chain: `if (HANGAR.on) { hangarKey(e); return; }` next to the `TTV.open` line.
  - `loop`: `HANGAR.on` joins the `dialog:` condition of `loopMode`. In the frozen branch `if (HANGAR.on) stepHangar(dt); else renderer.render(scene, camera);`.
  - `drawMirror`: `carsel: CARSEL.on || HANGAR.on`. `hintsBlocked` and `beamAllowed` count `HANGAR.on` as an open dialog.
  - `openPause` returns at once while `HANGAR.on`: the game already stands still, and a hidden tab is silent anyway.
  - Test hook: `window.__mm.hangar = () => ({ on, from, id, state, models, angle, geometries, textures })`, `models` the number of aircraft in the studio, the last two from `renderer.info.memory`.
- [ ] **Step 8: Run** `node --test tests/*.test.mjs` — expected: PASS.
- [ ] **Step 9: Commit** `feat(plane): the hangar view, one aircraft on the stage at a time (#2714)`.

### Task 3: The ways in

**Files:** `enterables.js`, `hangarmesh.js`, `game.js`, `tests/enterables.test.mjs`

- Modify: `enterables.js`, `hangarmesh.js`, `game.js`
- Test: `tests/enterables.test.mjs`

**Interfaces:**
- Consumes: `openHangar(from)`, `HANGAR_DOOR`, `buildDoor(door)`.
- Produces: the register entry `hangar-schupfart`; J rows with `hangar: true`; `jumpRowsFor` hides rows with `plane` while nothing is typed; `hangarNear()`.

- [ ] **Step 1: Write the failing tests** in `tests/enterables.test.mjs`:

```js
test('jumpRowsFor_AircraftRows_ShowOnlyOnceSomethingIsTyped', () => {   // #2714
  const rows = [{ n: 'Flugplatz Schupfart', g: 'Schupfart' }, { n: 'Hangar: Flugzeug auswählen', g: 'Schupfart', hangar: true }, { n: 'Venom (startbereit)', g: 'Schupfart', plane: 'venom' }];
  const names = (q, g = null) => jumpRowsFor(rows, [], { q, g, enterable: false, lang: 'de' }, false).map((r) => r.n);
  assert.deepEqual(names(''), ['Flugplatz Schupfart', 'Hangar: Flugzeug auswählen']);
  assert.deepEqual(names('  ', 'Schupfart'), ['Flugplatz Schupfart', 'Hangar: Flugzeug auswählen']);
  assert.deepEqual(names('venom'), ['Venom (startbereit)']);
});
test('enterableInfo_Hangar_StandsAtItsDoorAndIsOfToday', () => {   // #2714
  const bs = [{ id: 57688327, ring: [[0, 0], [10, 0], [10, 10]], modern: true }];
  const e = enterableEntries(ENTERABLE_INFO, {}, bs, {}).find((x) => x.id === 'hangar-schupfart');
  assert.equal(e.ready, true); assert.equal(e.modern, true); assert.equal(e.landmark, 'Flugplatz Schupfart');
  assert.deepEqual([e.entrances[0].x, e.entrances[0].z, e.entrances[0].th], [-1082.2, 4679.7, 1.281]);
});
```

- [ ] **Step 2: Run** `node --test tests/enterables.test.mjs` — expected: both new tests FAIL.
- [ ] **Step 3: `enterables.js`.** Import `HANGAR_DOOR` and append to `ENTERABLE_INFO`: id `hangar-schupfart`, kind `building`, name `Hangar Schupfart` in both languages, gemeinde `Schupfart`, landmark `Flugplatz Schupfart`, building 57688327, level `surface`, ready, not secret, one entrance `{ x, z, th, w: 3 }` from the door. In `jumpRowsFor` drop rows with `plane` when the trimmed query is empty. Extend the comment above it.
- [ ] **Step 4: `buildDoor(door)`** in `hangarmesh.js`: one mesh, a flat box `door.w` × `door.h`, 0.15 m thick, sliding-door panels and the word HANGAR painted on one 512 × 256 canvas; the origin is the bottom centre, the painted side faces out of the building.
- [ ] **Step 5: `game.js`.**
  - In `buildPlane`: add the door to `ERA.group` at (`HANGAR_DOOR.x`, `HANGAR_DOOR.z`), 0.1 m in front of the wall, its foot 0.2 m below `WV.heightAt` there. It has no collider; the building has one.
  - `ENTER_HANDLERS['hangar-schupfart'] = () => openHangar('door');`
  - `hangarNear()`, for the car only: `!FOOT.on && canBoardPlane()`, within `HANGAR_DOOR.reachCar` and slower than `DEPOT.reachSpeed`.
  - `contextAction`: in the car's line `hangarNear() ? 'enter'` after the `'board'` case. `pressEnter`: without `HUD.enter`, open the hangar when `hangarNear()`. `stepEnter`: prompt `hangarPrompt` after the `jetNear()` branch.
  - J row before the aircraft rows: `{ ...air, n: tr('jumpHangar'), hangar: true, modern: true }`. `pickJump` and `testhubGo`: `openHangar('jump')`. `randomPool` and `destEntries` leave rows with `hangar` out: it is no place to drive to.
- [ ] **Step 6: Run** `node --test tests/*.test.mjs` — expected: PASS.
- [ ] **Step 7: Commit** `feat(plane): open the hangar at its door and from J (#2714)`.

### Task 4: Browser tests and the changelog

**Files:** `tests/test_hangar.py`, `tests/test_jump.py`, `tests/test-map.json`, `CHANGELOG.md`

- Create: `tests/test_hangar.py`
- Modify: `tests/test_jump.py`, `tests/test-map.json`, `CHANGELOG.md`

**Interfaces:**
- Consumes: `open_page`, `plane`, `jump_into`, `needs_world` from `test_plane.py`; hooks `__mm.hangar()`, `__mm.plane()`, `__mm.pause()`, `__mm.contextAction()`.

Open with `jump_into(page, "hangar")`; wait on `hangar().state`, never on a fixed time. Hold a file back or fail it with `page.route("**/huntermesh.js", …)`. Every test collects page errors and asserts there are none, except the error a failed request logs.

- [ ] **Step 1: Write the tests.**
  - `test_the_hangar_shows_one_aircraft_and_loads_only_that`: from before `goto`, record URLs. After the start and with the Cub `ready` no URL contains `/hunter`. Two steps right, with the Venom awaited: the Hunter becomes `ready`, `models == 1`, exactly one `/huntermesh.js`.
  - `test_skimming_past_an_aircraft_never_fetches_it`: `ArrowRight` twice and `ArrowLeft` in one `page.evaluate` that dispatches the three keydown events; once the Venom is `ready`, no `/hunter` request.
  - `test_a_late_load_changes_nothing`: hold the Hunter's file, page to it, wait for `loading`, page left, release the file: the Venom is shown, `models == 1`. The same with `Escape` instead: `on` is False and the plane is not boarded.
  - `test_a_failed_load_can_be_tried_again`: fail the Hunter's file: state `failed`, `#hggo` disabled, `#hgretry` visible; paging still works. A click on `#hgretry` leads to `loading`.
  - `test_a_pending_pick_does_not_seat_behind_the_hangar`: hold the file, pick the Hunter's own J row, open the hangar, release: `plane().on` stays False.
  - `test_get_in_from_j_and_from_the_door`: from J with the Venom `ready`, `#hggo` seats in kind `venom` on the ground. In a second page put the car at (-1084.5, 4672) standing still, `contextAction() == 'enter'`, `KeyE`, get into the Cub: `on`, and after leaving the plane the car is within 1 m of where it stood.
  - `test_the_walker_enters_at_the_door`: on foot 1 m outside the door `enterables.prompt()` is `hangar-schupfart` and `KeyE` opens the view.
  - `test_back_continues_the_flight`: airborne in the Cub, open from J, `Escape`: still the Cub, position unchanged while the view was open.
  - `test_paging_round_releases_every_model`: page round the whole list twice, awaiting `ready` each time; `geometries` and `textures` at the Cub are the same after round two as after round one.
  - `test_the_hangar_is_closed_in_1952_and_on_deliveries`: in 1952 no hangar row in J and no door prompt. During a delivery the row shows the toast and `on` is False.
  - `test_a_hidden_tab_opens_no_pause_menu_over_the_hangar`: define `document.hidden` as true and dispatch `visibilitychange`: `pause().on` is False, and `Escape` still closes the hangar.
  - `test_the_hangar_fits_a_phone_and_an_ipad`: at 360 × 740 and 1024 × 768 `#hgback` and `#hggo` lie inside the window and `document.documentElement.scrollWidth <= innerWidth`.
- [ ] **Step 2: `tests/test_jump.py`.** The unfiltered list no longer shows any "… (ready for take-off)" row and gains one hangar row. `ALL_ROWS` must come to 54: 51 landmarks, the crash yard, the hangar and the Random spot. Replace the aircraft addend #2691 put in with `+ 1` for the hangar and correct the comment. In `test_flugplatz_schupfart_is_listed_and_jumpable` the list under the Schupfart chip becomes Flugplatz Schupfart, Venom J-1648, `{"n": "Hangar: choose an aircraft", "g": "Schupfart", "modern": True}`, Random spot. In `test_enterable_chip_lists_the_register_and_composes_with_the_gemeinde_chip` add `"Flugplatz Schupfart"`.
- [ ] **Step 3: `tests/test-map.json`:** `"hangar*.js": ["test_hangar.py"]`.
- [ ] **Step 4: `CHANGELOG.md`**, newest first under `[Unreleased]` → `### Added`, time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<timestamp>` Am **Flugplatz Schupfart** gibt es jetzt einen **Hangar**: Drück <kbd>E</kbd> am Tor oder wähl ihn mit <kbd>J</kbd>, schau Dir die **Flugzeuge** an, blättere mit <kbd>←</kbd> <kbd>→</kbd> und steig ein. In der J-Liste erscheinen die einzelnen Flugzeuge erst, wenn Du etwas tippst.
  - en: **Schupfart airfield** now has a **hangar**: press <kbd>E</kbd> at the door or pick it with <kbd>J</kbd>, look at the **aircraft**, page with <kbd>←</kbd> <kbd>→</kbd> and get in. In the J list the single aircraft now appear once you type something.
```

- [ ] **Step 5: Check** `python3 -m py_compile tests/test_hangar.py tests/test_jump.py`, `python3 -m pytest tests/test_select_tests.py -q` and `node --test tests/*.test.mjs` — expected: all clean. Do not run the browser tests here.
- [ ] **Step 6: Commit** `test(plane): the hangar in the browser, changelog (#2714)`, push, and open the draft PR. Its `Tests` run is the evidence for the browser tests; fix red shards in the PR. In the PR body ask the maintainer to look at the view on an iPad and to judge whether the door is easy to find.
