# Shift+C steps the car camera backwards (#1182) - Design

## Goal
<kbd>Shift</kbd>+<kbd>C</kbd> steps the car's six camera views backwards (chase, near, cockpit, bumper, drone, side). Plain <kbd>C</kbd> keeps stepping forwards.

## Current behaviour
- `CAM_VIEWS` has six entries (`index.html:6457`); `cycleCamera()` does `camView = (camView + 1) % CAM_VIEWS.length` (`index.html:6463`).
- The keydown handler calls `cycleCamera()` on `KeyC` whatever the Shift state (`index.html:4937`: `e.code === 'KeyC' && $('overlay').hidden && !FLY.on`). So Shift+C today steps forwards.
- Shift is not bound in the car (`controls.js` CAR table); it is bound only in the heli (`sink`, `controls.js:64`).
- The loco handles C before the car does (`trainKeyAction` -> `trainKey`, `index.html:5683`) and toggles only chase/cab.

## Design
1. `camera.js` gets a pure helper `stepView(index, dir, count)`: `((index + dir) % count + count) % count`. No DOM, no three.js.
2. `cycleCamera(dir = 1)` uses `stepView(camView, dir, CAM_VIEWS.length)`; the keydown handler passes `e.shiftKey ? -1 : 1`. The toast and `window.__mm.camView` stay as they are.
3. Help line `keyCamera` (EN `strings.js:408`, DE `strings.js:1320`) gains "(Shift: backwards)" in the existing style. `index.html:583` default text is updated the same way.
4. `controls.js` / `hints.js`: no new entry. `camera` stays one action on `KeyC`; Shift is a modifier of it, not a second binding, and the hint chip shows `C`.
5. CHANGELOG: one German player-facing entry under `[Unreleased]` / `### Added`.

## Out of scope
Loco camera (two views only), heli and foot (C is blocked there).

## Assumptions
- **A1** [confirmed] Scope is the car only. Answer: "Car only: Shift+C steps the six CAM_VIEWS backwards (cycleCamera in index.html ~line 6463; keydown at ~line 4937 currently calls cycleCamera() on KeyC regardless of Shift). Shift is not bound in the car (controls.js CAR table)."
- **A2** [confirmed] Loco unchanged. Answer: "No change: the loco camera (index.html trainKey, ~line 5683) toggles between only two views (chase/cab), so backwards equals forwards."
- **A3** [confirmed] Heli and foot unchanged. Answer: "No change: C is already blocked there (FLY.on guard, foot.js FOOT_BLOCKED)."
- **A4** [confirmed] Help text. Answer: "Mention Shift+C backwards in the keyCamera help line in strings.js (EN line ~408 and DE line ~1320), in the existing style; DE uses real umlauts." Checked `controls.js:12` and `hints.js:33`: both describe the action `camera` on `KeyC`; a Shift modifier is not a separate entry, so nothing is added there.
- **A5** [confirmed] CHANGELOG. Answer: "one German player-facing entry under [Unreleased] with timestamp (TZ=Europe/Zurich), keys in <kbd>."
- **A6** [high] The index arithmetic is a pure helper in `camera.js`, tested in `tests/camera.test.mjs`, with no Playwright test. Rejected: inline `(camView - 1 + n) % n`, which no node test can reach. `camera.js` is already imported at `index.html:1170`.
- **A7** [high] The decision is made by `e.shiftKey` on the keydown, not by a new `actionFor` entry. Rejected: a `cameraBack` entry in `controls.js`, because Shift is a modifier here, not a rebindable key. `e.code === 'KeyC'` still matches while Shift is held.
- **A8** [high] No other Shift+C handler exists in the car path; the handler calls `cycleCamera()` once per keydown (`if (e.repeat) return` precedes it, `index.html:4937`), so one press steps one view.

## Consequences
- Anyone who used Shift+C as a second "forward" now goes backwards (the issue asks for exactly this).
- The `[Unreleased]` entry and the changed help line are the only visible text changes.
