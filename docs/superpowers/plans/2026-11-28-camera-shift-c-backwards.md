# Shift+C camera backwards (#1182) Implementation Plan

**Goal:** Shift+C steps the car camera views backwards; C stays forwards.
**Spec:** `docs/superpowers/specs/2026-11-28-camera-shift-c-backwards-design.md`
**Files:** `camera.js`, `tests/camera.test.mjs`, `index.html` (lines ~583, ~1170, ~4937, ~6463), `strings.js` (lines ~408, ~1320), `CHANGELOG.md`.
Run only `node --test tests/camera.test.mjs`. No Playwright, no full suite.
Do not touch the loco (`trainKey`), heli or foot code, `controls.js` or `hints.js`.

## Task 1 - Failing test first

In `tests/camera.test.mjs` add `stepView` to the import from `../camera.js` and append:

```js
test('stepView_ForwardAndBack_WrapsAtBothEnds', () => {
  assert.equal(stepView(0, 1, 6), 1);
  assert.equal(stepView(5, 1, 6), 0, 'forward wraps last -> first');
  assert.equal(stepView(3, -1, 6), 2);
  assert.equal(stepView(0, -1, 6), 5, 'backward wraps first -> last');
});

test('stepView_SixForwardOrBackSteps_ReturnsToStart', () => {
  let f = 2, b = 2;
  for (let i = 0; i < 6; i++) { f = stepView(f, 1, 6); b = stepView(b, -1, 6); }
  assert.equal(f, 2);
  assert.equal(b, 2);
});
```

Run `node --test tests/camera.test.mjs`: it must fail (no export `stepView`).

## Task 2 - The helper

Append to `camera.js`:

```js
// #1182: step a view index by dir (+1 forwards, -1 backwards) through count views, wrapping at both ends
export function stepView(index, dir, count) {
  return ((index + dir) % count + count) % count;
}
```

Run `node --test tests/camera.test.mjs`: it must pass.

## Task 3 - Wire it in `index.html`

1. Line ~1170: add `stepView` to the existing `import { DRONE, SIDE, ... } from './camera.js';`.
2. Line ~6463: change `function cycleCamera() { camView = (camView + 1) % CAM_VIEWS.length; ...` to
   `function cycleCamera(dir = 1) { camView = stepView(camView, dir, CAM_VIEWS.length); ...`. Leave the rest of the line (`window.__mm.camView`, the toast) unchanged.
3. Line ~4937 (the one long keydown line): replace only `cycleCamera();` inside
   `if (e.code === 'KeyC' && $('overlay').hidden && !FLY.on) cycleCamera();` with `cycleCamera(e.shiftKey ? -1 : 1);`.
   Do not change anything else on that line.
4. Line ~583: the default help text becomes `camera: chase · near · cockpit · bumper · drone · side (Shift: backwards)`.

## Task 4 - Help strings in `strings.js`

- Line ~408 (EN): `keyCamera: 'camera: chase · near · cockpit · bumper · drone · side (Shift: backwards)',`
- Line ~1320 (DE): `keyCamera: 'Kamera: Verfolger · nah · Cockpit · Stossstange · Drohne · Seite (Shift: rückwärts)',`

If a test pins these strings (`grep -rn keyCamera tests/`), update only that expectation.

## Task 5 - CHANGELOG

In `CHANGELOG.md`, directly under the first `### Added` below `## [Unreleased]`, add as the newest entry (take the time from `TZ=Europe/Zurich date '+%F %H:%M'`):

```markdown
- `2026-11-28 HH:MM` Mit <kbd>Shift</kbd>+<kbd>C</kbd> schaltest Du die **Kamera** im Auto **rückwärts** durch; <kbd>C</kbd> geht wie bisher vorwärts.
```

## Task 6 - Check and commit

Run `node --test tests/camera.test.mjs` once more, then
`git diff --stat` (expect the six files above only). Commit as
`feat(camera): Shift+C steps the camera views backwards (#1182)`.
