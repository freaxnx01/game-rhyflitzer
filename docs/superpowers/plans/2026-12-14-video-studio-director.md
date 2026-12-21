# Video studio automatic camera cuts (director) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** A scene with `"director": true` cuts between the car views by simple rules while it plays (roadside `side` view at landmarks, `drone` on long straights, `cockpit` in villages, look back after an overtake); `C`/`B` or a scripted `camera` step override it for 6 s (#2081).

**Architecture:** New pure module `director.js`. `studio.js` (from #2074) gains the `director` top-level field and calls `directorNext` inside `studioNext`. `game.js` builds the world snapshot, carries out a new `lookBack` action and tells the studio about manual camera keys.

**Tech Stack:** Vanilla ES modules, `node --test`, Playwright (pytest).

**Spec:** `docs/superpowers/specs/2026-12-14-video-studio-director-design.md`

## Global Constraints

- **Do not start before #2074 is merged** (`studio.js`, `scenes/`, `tests/studio.test.mjs`, `tests/test_studio.py`, `studioCamera`, `studioKeyAction`, `STUDIO` all come from it). If `studio.js` does not exist on `main`, stop and say so in the PR.
- Buildless, no new dependency, no `package.json` change. `director.js` imports only `route.js` (for `turnAt`, `pointAt`), no DOM, no three.js, nothing from `game.js`.
- Time comes only from `dt`. No wall clock in `director.js`.
- Cuts use the six existing car views through `studioCamera(view)`. No new camera rig, no new `camera` step field (#2074 rejects `cut`; keep it rejected).
- The director runs only in the `car` context. No change to on-foot, plane, heli or train behaviour.
- No new UI strings.
- Line numbers below are from `444b8fba`; re-grep before editing. #2074's code is not on `main` yet, so its names are quoted from its plan.
- Playwright: only `tests/test_studio.py`, foreground, GPU browser via `PW_CDP_ENDPOINT`; run under `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0`. Commit and push the branch before running Playwright.

## Review Focus

- Priority order and `minHold` in `directorNext`: no flicker, no cut during a manual hold.
- The director must never run when the script has `director` off or when the context is not `car`.
- Every scene end path clears the look-back flag.

---

### Task 1: The pure director

**Files:** create `director.js`, `tests/director.test.mjs`

**Interfaces:**

```js
export const DIRECTOR = { minHold: 4, manualHold: 6, backSecs: 2.5, landmarkR: 45, straightM: 250, maxTurnDeg: 12, fastMps: 15, villageR: 120 };
export const newDirector = () => ({ view: null, sinceCut: 99, hold: 0, back: 0, lastLmDist: Infinity });
export function holdDirector(d);                // -> { ...d, hold: manualHold, sinceCut: 0 }
export function straightAhead(route, s, opts);  // -> metres; opts { maxTurnDeg, step, limit } defaults 12 / 10 / 400
// snap = { speed, x, z, landmarks: [{x,z}], villages: [{x,z}], straightAhead, overtook }
export function directorNext(d, snap, dt);      // -> { d, view: string|null, back: boolean }
```

`view` is the view key to cut to this frame or `null`. The first call (`d.view === null`) may cut at once (no `minHold` wait). `d.view` always holds the last view the director asked for.

- [ ] **Step 1: Write failing tests** in `tests/director.test.mjs` (`node:test`, `assert/strict`). Build a `snap` helper `S = (o) => ({ speed: 10, x: 0, z: 0, landmarks: [], villages: [], straightAhead: 0, overtook: false, ...o })` and run with `dt = 0.1`:

```js
import test from 'node:test'; import assert from 'node:assert/strict';
import { DIRECTOR, newDirector, holdDirector, directorNext, straightAhead } from '../director.js';
const S = (o) => ({ speed: 10, x: 0, z: 0, landmarks: [], villages: [], straightAhead: 0, overtook: false, ...o });
const run = (d, snap, secs, dt = 0.1) => { let r = { d, view: null, back: false }; const views = []; for (let t = 0; t < secs; t += dt) { r = directorNext(r.d, snap, dt); if (r.view) views.push(r.view); } return { ...r, views }; };
test('directorNext_noRuleMatches_chase', () => assert.deepEqual(run(newDirector(), S({}), 1).views, ['chase']));
test('directorNext_inVillage_cockpit', () => assert.equal(run(newDirector(), S({ villages: [{ x: 50, z: 0 }] }), 1).views[0], 'cockpit'));
test('directorNext_villageOutOfRange_chase', () => assert.equal(run(newDirector(), S({ villages: [{ x: 500, z: 0 }] }), 1).views[0], 'chase'));
test('directorNext_longStraightFast_drone', () => assert.equal(run(newDirector(), S({ straightAhead: 300 }), 1).views[0], 'drone'));
test('directorNext_longStraightSlow_notDrone', () => assert.notEqual(run(newDirector(), S({ straightAhead: 300, speed: 5 }), 1).views[0], 'drone'));
test('directorNext_landmarkApproached_side', () => assert.equal(directorNext(newDirector(), S({ x: 20, landmarks: [{ x: 60, z: 0 }] }), 0.1).view, 'side'));   // first frame: lastLmDist is Infinity, so any in-range landmark counts as approaching
test('directorNext_landmarkReceding_notSide', () => { const d = { ...newDirector(), view: 'chase', lastLmDist: 20 }; const r = directorNext(d, S({ x: 30, landmarks: [{ x: 0, z: 0 }] }), 0.1); assert.equal(r.view, null); assert.equal(r.d.view, 'chase'); });   // in range (30 m) but the distance grew from 20 m
test('directorNext_landmarkBeatsStraightAndVillage', () => assert.equal(directorNext(newDirector(), S({ straightAhead: 300, villages: [{ x: 0, z: 0 }], landmarks: [{ x: 30, z: 0 }] }), 0.1).view, 'side'));
test('directorNext_minHold_noSecondCutInsideFourSeconds', () => { let r = run(newDirector(), S({}), 0.5); const v = run(r.d, S({ straightAhead: 300 }), 3); assert.deepEqual(v.views, []); assert.equal(run(v.d, S({ straightAhead: 300 }), 1.5).views[0], 'drone'); });
test('directorNext_sameViewWanted_noCut', () => assert.deepEqual(run(newDirector(), S({}), 10).views, ['chase']));
test('directorNext_overtake_lookBackFor2_5s', () => { let r = run(newDirector(), S({}), 5); r = directorNext(r.d, S({ overtook: true }), 0.1); assert.equal(r.back, true); assert.equal(run(r.d, S({}), 2.0).back, true); assert.equal(run(r.d, S({}), 2.7).back, false); });
test('directorNext_overtake_ignoresMinHold', () => { const r = directorNext(newDirector(), S({ overtook: true }), 0.1); assert.equal(r.back, true); });
test('directorNext_manualHold_noCutsForSixSeconds', () => { const r = run(holdDirector(newDirector()), S({ straightAhead: 300 }), 5.5); assert.deepEqual(r.views, []); assert.equal(r.back, false); });
test('directorNext_manualHold_resumesAfter', () => { const r = run(holdDirector(newDirector()), S({ straightAhead: 300 }), 11); assert.equal(r.views[0], 'drone'); });
test('directorNext_manualHold_blocksOvertakeLookBack', () => assert.equal(directorNext(holdDirector(newDirector()), S({ overtook: true }), 0.1).back, false));
test('directorNext_sameInputs_sameOutputs', () => { const a = run(newDirector(), S({ straightAhead: 300 }), 5), b = run(newDirector(), S({ straightAhead: 300 }), 5); assert.deepEqual(a.views, b.views); });
const line = (n) => { const pts = [], cum = [0]; for (let i = 0; i <= n; i++) { pts.push([i * 10, 0]); if (i) cum.push(i * 10); } return { pts, cum }; };
test('straightAhead_straightRoute_reachesLimit', () => { const r = line(100); assert.equal(straightAhead(r, 100, { limit: 400 }) >= 400, true); });
test('straightAhead_bentRoute_stopsAtBend', () => { const pts = [[0, 0], [100, 0], [100, 100]], cum = [0, 100, 200]; const d = straightAhead({ pts, cum }, 0, { limit: 400 }); assert.ok(d > 60 && d < 140, String(d)); });
test('straightAhead_nullRoute_zero', () => assert.equal(straightAhead(null, 0), 0));
```

- [ ] **Step 2:** `node --test tests/director.test.mjs` → FAIL (module missing).
- [ ] **Step 3: Implement `director.js`.**
  - `directorNext(d, snap, dt)`: copy `d`; `sinceCut += dt`; `hold = max(0, hold - dt)`; `back = max(0, back - dt)`.
  - If `hold > 0`: set `lastLmDist` from the nearest landmark (keep tracking), return `{ d, view: null, back: false }` (a running look-back is cut off by the manual hold: `back = 0`).
  - If `snap.overtook`: `back = backSecs`.
  - Compute `want` in the spec's rule order: landmark (nearest landmark within `landmarkR` **and** its distance now < `lastLmDist` from the previous frame; always store the new nearest distance in `lastLmDist`), else `straightAhead >= straightM && speed >= fastMps` → `drone`, else any village within `villageR` → `cockpit`, else `chase`.
  - Cut only if `want !== d.view` and (`d.view === null` or `sinceCut >= minHold`); on a cut set `d.view = want`, `sinceCut = 0` and return it. Return `back: d.back > 0`.
  - `holdDirector(d)`: `{ ...d, hold: manualHold, sinceCut: 0, back: 0 }`. After the hold, `d.view` is stale (the user changed the view), so also set `view: null` there; the next frame then cuts freely.
  - `straightAhead(route, s, { maxTurnDeg = 12, step = 10, limit = 400 })`: return 0 for a falsy route; walk `k = 1..` metres `k*step` ahead while `abs(turnAt(route, s + k*step, step))` ≤ `maxTurnDeg` in radians and the total (sum of signed turns from `s`) stays within `maxTurnDeg`; stop at the route end (`route.cum[route.cum.length-1]`) or at `limit`. Return the distance reached.
  - Run Step 1's tests again and adjust **the implementation**, never the tests.
- [ ] **Step 4:** `node --test tests/director.test.mjs` → all pass; then the whole suite `node --test tests/*.test.mjs` → no new failures.
- [ ] **Step 5: Commit** `feat(studio): pure director with camera-cut rules (#2081)`.

---

### Task 2: Teach `studio.js` the director

**Files:** `studio.js`, `tests/studio.test.mjs`

**Interfaces:**

```js
// parseScript: new top-level field  director: boolean (default false)  -> script.director
// studioNext(run, world, dt): when run.script.director && run.ctx === 'car' and the current step is not 'camera':
//   const o = directorNext(run.director, world.director, dt)   // world.director = { speed, x, z, landmarks, villages, straightAhead, overtook }
//   o.view  -> push action { type: 'camera', view: o.view }
//   o.back !== run.back -> push action { type: 'lookBack', on: o.back }, run.back = o.back
// a 'camera' step runs holdDirector(run.director) and clears run.back (push { type:'lookBack', on:false } if it was on)
export function studioManualCamera(run);   // -> run with director = holdDirector(run.director); no-op when the script has no director
```

`run.director` is created by the run constructor (`newDirector()`), only when `script.director`. At every scene end, `run.back` is false and the end result carries `lookBack: false` so game.js can clear it (see Task 3).

- [ ] **Step 1: Write failing tests** in `tests/studio.test.mjs` (use the file's existing fake-world helpers; re-read how #2074's tests build a `run` and a `world`):
  - `parseScript_directorTrue_kept`, `parseScript_directorString_error` (message `script: director must be true or false`), `parseScript_directorMissing_defaultsFalse`.
  - `studioNext_directorOn_carContext_emitsCameraAction`: a script `[start, wait 20]` with `director: true`, a world whose `director` has `straightAhead: 300, speed: 20`; assert a `camera` action with `view` `'drone'` appears within the first 5 s of fake time (the first cut may be `chase` at frame 1; assert the sequence contains `'drone'` after `minHold`).
  - `studioNext_directorOff_neverEmitsCameraAction`: same world, `director` absent: no `camera` action beyond a `start` step's own.
  - `studioNext_directorOn_footContext_noAction`: script `[start, exit, wait 5]` after the exit completes: no `camera` or `lookBack` action.
  - `studioNext_cameraStep_holdsDirector`: a `camera` step then a world that wants `drone`: no director `camera` action for 6 s of fake time.
  - `studioManualCamera_holdsDirector` and `studioManualCamera_noDirector_returnsSameRun`.
  - `studioNext_overtake_emitsLookBackOnThenOff`: `overtook: true` for one frame yields `{ type: 'lookBack', on: true }`, then `{ type: 'lookBack', on: false }` 2.5 s later.
- [ ] **Step 2:** `node --test tests/studio.test.mjs` → the new tests FAIL, the old ones pass.
- [ ] **Step 3: Implement.** Add `director` to the top-level field table and validation in `parseScript` (re-read how it checks `id` and `title`). Import `directorNext`, `holdDirector`, `newDirector` from `./director.js`. Wire as in the Interfaces block. Keep `studioNext` small: put the director step in a helper `directorActions(run, world, dt)` that returns `{ run, actions }`.
- [ ] **Step 4:** `node --test tests/*.test.mjs` → all pass.
- [ ] **Step 5: Commit** `feat(studio): director field in the script format (#2081)`.

---

### Task 3: Wire the director into `game.js`

**Files:** `game.js`

Re-grep these anchors first (#2074 adds the studio ones): `studioFrame`, `studioCamera`, `studioKeyAction`, `STUDIO`, the studio action executor (the `switch` over `a.type` that handles `place`, `camera`, `auto`, `exit`, `enter`, `hover`, `record`), the studio world-snapshot builder, `stepCamera` (`const back = !!keys.KeyB && $('overlay').hidden`, `game.js:6885`), `JUMP_ENTRIES` (`game.js:5111`), `AUTOP.st` (`game.js:5407`).

- [ ] **Step 1: World snapshot.** In the studio world-snapshot builder add `director: directorSnap()`, built only when `STUDIO.run.script.director` (else `undefined`, to avoid per-frame work):

```js
function directorSnap() {
  const st = AUTOP.on ? AUTOP.st : null;
  return { speed: Math.hypot(P.vx, P.vz), x: P.x, z: P.z, landmarks: DIRECTOR_LANDMARKS, villages: REGION.villages,
           straightAhead: st ? straightAhead(st.route, st.s) : 0, overtook: overtookNow() };
}
```

  `DIRECTOR_LANDMARKS` is `JUMP_ENTRIES.filter((e) => Number.isFinite(e.x) && Number.isFinite(e.z))`, computed once after `JUMP_ENTRIES` (and again where the jump list is rebuilt for an era switch, if the code rebuilds it; grep `JUMP_ENTRIES =`). Import `straightAhead` from `./director.js`.
- [ ] **Step 2: `overtookNow()`.** Find the traffic cars that the world already simulates (grep for the NPC/traffic car list, for example `traffic`, `npc`, `AI`, `rival`, `lanes`). Keep a `Map` of "was ahead of the player last frame" per car (ahead = positive dot of the offset with the player's heading `(cos P.th, sin P.th)` and within 60 m). Return true on the frame where a car flips from ahead to behind (offset dot ≤ 0) within 15 m sideways, and the player's speed is higher than that car's. **If the game has no readable list of moving traffic cars, `overtookNow()` returns `false`** and a comment says so; state this in the PR. Do not invent a traffic system.
- [ ] **Step 3: `lookBack` action.** In the action executor add `case 'lookBack': STUDIO.back = a.on; break;` and add `back: false` to `STUDIO`. In `stepCamera` change the look-back read to `const back = (!!keys.KeyB || STUDIO.back) && $('overlay').hidden, snap = back !== CAM.back, ...` (same line, keep the rest). The existing scene end path (done, abort, error) sets `STUDIO.back = false`.
- [ ] **Step 4: Manual override.** In the keydown chain, where #2074 handles `studioKeyAction(code)` returning `'pass'`, add: if the code is `KeyC` or `KeyB`, `STUDIO.run = studioManualCamera(STUDIO.run)`. Do nothing for other passed keys. Do not touch `keyup`.
- [ ] **Step 5: Expose for tests.** Extend the `__mm.studio` hook from #2074: `state()` gains `director: boolean` (the script has it) and `back: STUDIO.back`.
- [ ] **Step 6: Verify load.** `node --check game.js`; serve with `python3 -m http.server 8000`; open the page in the GPU browser; console must be empty on load. Run the unit suite `node --test tests/*.test.mjs`.
- [ ] **Step 7: Commit** `feat(studio): wire the director into the game (#2081)`.

---

### Task 4: Example scene and Playwright check

**Files:** `scenes/sisseln-regie.json`, `scenes/index.json`, `tests/test_studio.py`

- [ ] **Step 1: Scene.** Create `scenes/sisseln-regie.json`:

```json
{
  "id": "sisseln-regie",
  "title": { "de": "Sisseln zur Plattform (Regie)", "en": "Sisseln to the Plattform (director)" },
  "director": true,
  "steps": [
    { "type": "start", "at": "Bahnhof Sisseln", "camera": "chase" },
    { "type": "wait", "secs": 2 },
    { "type": "record", "on": true },
    { "type": "driveTo", "to": "Plattform Sisslerfeld" },
    { "type": "wait", "secs": 2 },
    { "type": "record", "on": false }
  ]
}
```

  Add its entry to `scenes/index.json` after the existing scene, in the same shape the existing entry uses (re-read it).
- [ ] **Step 2: Playwright.** Add two tests to `tests/test_studio.py`, using the file's fixtures and helpers (`@needs_world`, Preview play, `__mm.studio.sim`):
  - `test_director_cuts_cameras_on_the_example_route`: play `sisseln-regie` in Preview under `__mm.stepped`. Record `__mm.camView` after each `sim(1)` chunk until `state().on` is false. Assert at least two different view values were seen and `state().last == 'done'`. If only one view shows, report the route's measured `straightAhead`, speed and village distance (read from `__mm.studio.state()`), do **not** loosen the test or change the thresholds silently.
  - `test_manual_camera_key_holds_the_director`: play it again, `sim` until a cut happens, press `KeyC`, note `camView`, `sim(5)`, assert `camView` is unchanged; `sim(3)` more and assert `state().on` is still true or `last == 'done'` (no error).
- [ ] **Step 3:** Commit and push the branch first. Then `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0 python3 -m pytest tests/test_studio.py -x -q` → all pass (the #2074 tests too).
- [ ] **Step 4: Commit** `test(studio): the director cuts and yields to C (#2081)`.

---

### Task 5: CHANGELOG

**Files:** `CHANGELOG.md`

- [ ] **Step 1:** Get the timestamp with `TZ=Europe/Zurich date '+%F %H:%M'`. Under `## [Unreleased]` → `### Added` (create the heading if it is missing) add as the first entry, in the language the file uses for its entries (match the neighbouring #2074 entry, which has a German text and an English line):

```markdown
- `<YYYY-MM-DD HH:MM>` Videostudio: eine Szene kann jetzt mit **Regie** laufen (`"director": true`). Sie wechselt von selbst zwischen den Kameras: **Seitenansicht** an Sehenswürdigkeiten, **Drohne** auf langen Geraden, **Cockpit** im Dorf, **Blick zurück** nach einem Überholmanöver. <kbd>C</kbd> oder <kbd>B</kbd> übernehmen für sechs Sekunden.
  - en: Video studio: a scene can now run with a **director** (`"director": true`). It cuts between the cameras by itself: **side view** at landmarks, **drone** on long straights, **cockpit** in villages, **look back** after an overtake. <kbd>C</kbd> or <kbd>B</kbd> take over for six seconds.
```

- [ ] **Step 2: Commit** `docs(changelog): video studio director (#2081)`.
