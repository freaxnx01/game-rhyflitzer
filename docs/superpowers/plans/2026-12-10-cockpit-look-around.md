# Look around in the cockpit views (#1700) Implementation Plan

**Goal:** drag (mouse button held, or a swipe) turns the eye in the car's cockpit and bumper views and the Cub's cockpit view; release glides back. Spec: `docs/superpowers/specs/2026-12-10-cockpit-look-around-design.md`.

**Architecture:** pure state in `look.js` (node-tested); `game.js` owns the `#gl` pointer handlers and applies the offset as a rotation of the finished camera.

**Global constraints:** buildless, no new packages; `const`/`let`; no window globals except the `__mm` test hook. If the branch needs updating, merge origin/main into it, never rebase or force-push. **Task 3 needs #1676 merged first** (it adds `PLANE_VIEWS`, `PLANE.view` and the Cub cockpit branch in `planeCamera`); do tasks 1, 2 and 4 first, check `git log origin/main` for #1676 before task 3. Run only the affected tests (`node --test tests/look.test.mjs tests/camera.test.mjs`, then the one Playwright file), not the full suite.

## Task 1: `look.js` (pure)

**Files:** create `look.js`, `tests/look.test.mjs`.

**Interfaces:**
```js
export const LOOK = { radPerPx: 0.25 * Math.PI / 180, maxYaw: 170 * Math.PI / 180, maxPitch: 70 * Math.PI / 180, tau: 0.18 };
export const lookZero = () => ({ yaw: 0, pitch: 0 });
export function lookDrag(state, dx, dy, scale = 1, cfg = LOOK)   // dx > 0 -> yaw right, dy < 0 (finger up) -> pitch up; clamped; returns a new state
export function lookStep(state, held, dt, cfg = LOOK)            // held: unchanged; else exponential glide to 0, snapping to exactly 0 under 1e-3 rad
```

- [ ] **Step 1: write the failing tests** in `tests/look.test.mjs`:
```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOOK, lookZero, lookDrag, lookStep } from '../look.js';

test('lookDrag: right drag looks right, up drag looks up', () => {
  const s = lookDrag(lookZero(), 100, -40);
  assert.ok(s.yaw > 0); assert.ok(s.pitch > 0);
  assert.ok(Math.abs(s.yaw - 100 * LOOK.radPerPx) < 1e-9);
});
test('lookDrag: clamps yaw and pitch', () => {
  const s = lookDrag(lookZero(), 1e6, -1e6);
  assert.equal(s.yaw, LOOK.maxYaw); assert.equal(s.pitch, LOOK.maxPitch);
  const t = lookDrag(lookZero(), -1e6, 1e6);
  assert.equal(t.yaw, -LOOK.maxYaw); assert.equal(t.pitch, -LOOK.maxPitch);
});
test('lookDrag: scale multiplies the turn (touch uses TOUCH_LOOK)', () => {
  assert.ok(Math.abs(lookDrag(lookZero(), 10, 0, 2).yaw - 20 * LOOK.radPerPx) < 1e-9);
});
test('lookDrag: does not mutate its input', () => {
  const a = lookZero(); lookDrag(a, 50, 50); assert.deepEqual(a, lookZero());
});
test('lookStep: held keeps the offset', () => {
  const a = { yaw: 1, pitch: 0.5 };
  assert.deepEqual(lookStep(a, true, 1), a);
});
test('lookStep: released glides monotonically to exactly zero in about a second', () => {
  let s = { yaw: 2, pitch: -1 }, prev = Math.abs(s.yaw);
  for (let i = 0; i < 60; i++) { s = lookStep(s, false, 1 / 60); assert.ok(Math.abs(s.yaw) <= prev); prev = Math.abs(s.yaw); }
  assert.deepEqual(s, { yaw: 0, pitch: 0 });
});
test('lookStep: a huge dt does not overshoot', () => {
  assert.deepEqual(lookStep({ yaw: 1, pitch: 1 }, false, 100), { yaw: 0, pitch: 0 });
});
```
- [ ] **Step 2:** run `node --test tests/look.test.mjs`, expect FAIL (module missing).
- [ ] **Step 3: implement** `look.js` with a header comment `// #1700: look around in the eye views -- pure, no three.js, no DOM`. Glide: `const k = Math.exp(-dt / cfg.tau); yaw *= k; pitch *= k;` then snap under 1e-3 to 0.
- [ ] **Step 4:** run again, expect PASS. Commit `feat(camera): pure look-around state for the eye views (#1700)`.

## Task 2: car eye views in `game.js`

**Files:** modify `game.js`, `index.html` only if `look.js` needs a script tag (check how `foot.js` is loaded: it is an ES import at `game.js:99`, so add `import { LOOK, lookZero, lookDrag, lookStep } from './look.js';` next to it; no HTML change).

- [ ] **Step 1:** add near `TLOOK` (`game.js:9184`):
```js
const LOOKAT = { st: lookZero(), id: null };   // #1700: drag-to-look in the eye views
const eyeViewActive = () => !FOOT.on && !TRAIN.on && !FLY.on && !CARSEL.on && (PLANE.on ? false : !!CAM_VIEWS[camView].eye);   // task 3 adds the Cub's cockpit view
const lookDragOk = () => eyeViewActive() && $('overlay').hidden && !PAUSE.on;
const lookEnd = () => { LOOKAT.id = null; };
const lookReset = () => { LOOKAT.id = null; LOOKAT.st = lookZero(); };
$('gl').addEventListener('pointerdown', e => { if (LOOKAT.id !== null || !lookDragOk()) return; if (e.pointerType === 'mouse' && e.button !== 0) return; LOOKAT.id = e.pointerId; LOOKAT.x = e.clientX; LOOKAT.y = e.clientY; try { $('gl').setPointerCapture(e.pointerId); } catch (err) { } });
$('gl').addEventListener('pointermove', e => { if (e.pointerId !== LOOKAT.id) return; if (!lookDragOk()) { lookReset(); return; } LOOKAT.st = lookDrag(LOOKAT.st, e.clientX - LOOKAT.x, e.clientY - LOOKAT.y, e.pointerType === 'touch' ? TOUCH_LOOK : 1); LOOKAT.x = e.clientX; LOOKAT.y = e.clientY; });
for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) $('gl').addEventListener(t, e => { if (e.pointerId === LOOKAT.id) lookEnd(); });
addEventListener('blur', lookReset);
```
(`FOOT.on` guard keeps the on-foot `TLOOK`/pointer-lock look untouched.)
- [ ] **Step 2:** a `lookFrame(dt)` helper defined once above `stepCamera`: `function lookFrame(dt) { if (!eyeViewActive() || !lookDragOk()) { LOOKAT.st = lookZero(); LOOKAT.id = null; return; } LOOKAT.st = lookStep(LOOKAT.st, LOOKAT.id !== null, dt); }` and `const lookApply = () => { if (LOOKAT.st.yaw || LOOKAT.st.pitch) { camera.rotateY(-LOOKAT.st.yaw); camera.rotateX(LOOKAT.st.pitch); } };`. The reset branch makes C, leaving the car, menus and pause snap to front at once.
- [ ] **Step 3:** in `stepCamera` (`game.js:6301`) call `lookFrame(dt)` after `car.visible = ...`, and call `lookApply()` at the end of the `v.eye` branch, after the chair `camera.rotateZ(SWAY_S.roll)` line, so it composes with the chair roll.
- [ ] **Step 4:** add to the `__mm` block: `window.__mm.look = () => ({ yaw: LOOKAT.st.yaw, pitch: LOOKAT.st.pitch, held: LOOKAT.id !== null });`.
- [ ] **Step 5:** verify B: with `keys.KeyB` the eye branch already flips by `s`; the drag adds on top, nothing to change. Commit `feat(camera): drag to look around in the car's eye views (#1700)`.

## Task 3: Super Cub cockpit (after #1676)

**Files:** modify `game.js`.

- [ ] **Step 1:** confirm #1676 is on origin/main and merge origin/main into the branch (no rebase). Read `planeCamera` and `PLANE_VIEWS` as built there.
- [ ] **Step 2:** change `eyeViewActive` to `PLANE.on ? !!PLANE_VIEWS[PLANE.view].eye : !!CAM_VIEWS[camView].eye`. Check that `FLY.on` is false while `PLANE.on` (`game.js:6291` treats them as separate); if not, move the `!FLY.on` guard behind the car branch.
- [ ] **Step 3:** call `lookFrame(dt)` at the top of `planeCamera` and `lookApply()` right after the cockpit branch's `camera.lookAt(...)` (and after any roll it applies), before `camTail()`. Chase, near, drone and side branches get no call.
- [ ] **Step 4:** the Cub's exterior-hidden cockpit group (#1676 A7) is drawn by the same camera, so it turns with the view: look left to see the wing strut. Verify there is no code that pins the cockpit group to the camera.
- [ ] **Step 5:** commit `feat(camera): drag to look around in the Super Cub cockpit (#1700)`.

## Task 4: help row, Playwright test and CHANGELOG

**Files:** create `tests/test_lookaround.py`; modify `CHANGELOG.md`, `index.html`, `strings.js`, `tests/strings.test.mjs`.

- [ ] **Step 0 (help row, A13):** in `index.html` after the `keyLookBack` row (line ~653) add `<kbd data-cmd="hold" data-i18n="keyLookAroundKbd">Drag</kbd><span data-i18n="keyLookAround">look around</span>` (reads "Drag: look around" / "Ziehen: umsehen"). In `strings.js` add `keyLookAroundKbd: 'Drag'`, `keyLookAround: 'look around'` after the en `keyLookBack` (~487) and `keyLookAroundKbd: 'Ziehen'`, `keyLookAround: 'umsehen'` after the de one (~1508). Do not touch `controls.js` (key bar and touch menu stay unchanged). Add a test to `tests/strings.test.mjs` that both keys exist in en and de and that `index.html` references them; run `node --test tests/strings.test.mjs tests/helpfilter.test.mjs`. If `tests/test_help_filter.py` asserts a help-row count, bump it.

- [ ] **Step 1:** model `tests/test_lookaround.py` on `tests/test_plane.py` (`open_page`, same flags, flat terrain route). Test `test_drag_looks_and_releases_back`: start the game, press `c` until `window.__mm.camView === 2` (cockpit), `page.mouse.move(640, 360); page.mouse.down(); page.mouse.move(840, 360, steps=8)`, assert `__mm.look().yaw > 0.5` while held, `page.mouse.up()`, `page.wait_for_function("() => Math.abs(window.__mm.look().yaw) < 0.01", timeout=5000)`, assert no page errors. A second test `test_no_look_in_chase_view`: `camView` 0, same drag, `yaw == 0`. Run only this file, in the foreground.
- [ ] **Step 2:** add under `## [Unreleased]` in `CHANGELOG.md`, newest first, a timestamped entry (`TZ=Europe/Zurich date '+%F %H:%M'`): ``- `<timestamp>` In the **cockpit** views of the car and the Super Cub you can **look around**: hold the mouse button and drag (on a phone: swipe) and the view turns; let go and it glides back to the front.`` Add the Cub half only if #1676 has landed.
- [ ] **Step 3:** run `node --test tests/look.test.mjs tests/camera.test.mjs` and `tests/test_lookaround.py`; commit `test(camera): drag-to-look in the cockpit (#1700)`.

## Self-review

Spec A1-A13 covered: input/scope (tasks 2-3), eye views only (`eyeViewActive`), touch collision (A4: `#gl` only, stick is a separate element), limits and glide (task 1), instant reset (`lookFrame`), left button only (task 2 step 1), help row (task 4 step 0). Version bump and tag are not part of this change.
