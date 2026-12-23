# Zürich PoC touch controls (#2217) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Zürich PoC can be driven with two thumbs on a tablet or phone.

**Architecture:** A new `zuerich-touch.js` holds the touch state and binds the controls, reusing `bindStick` from the root `touch.js`. `driveInput(down, touch)` adds that state to the held keys; `main.js` hands it to the car and the engine sound. The layout is CSS under `@media (pointer:coarse)`.

**Tech Stack:** Vanilla ES modules, CSS, `node --test`, Playwright (pytest).

**Spec:** `docs/superpowers/specs/2026-12-23-zuerich-touch-controls-design.md`

## Global Constraints

- Edit no file at the repo root (`touch.js`, `game.js`, `index.html`, `CHANGELOG.md`): only `poc/webgpu-zuerich/` and `tests/`.
- No new dependency. Do not edit `poc/webgpu-zuerich/version.js`.
- Without a coarse pointer the page looks and behaves as before.
- `driveInput` keeps its return shape `{ gas, brake, steer, hb, nitro }`; existing tests compare it with `deepEqual`.
- Line numbers drift (open PRs #2473 and #2477 also edit `main.js`): find each place by the quoted code.
- Do not run Playwright in the pipeline (no GPU browser, see `AGENT-NOTES.md`). Push, open the draft PR and let its `Tests` workflow run them; say so in the PR body.

## Review Focus

- A hold ends without `pointerup` (system gesture, `pointercancel`, app switch): the gas must not stay on. Task 2, `bindHold` test.
- Keyboard and stick used together: steering never exceeds ±1. Task 1.
- Touch while flying: the parked car must not drive off and stays silent. Task 3, `carTouch()`.
- `?debug=1` on a tablet: the debug window must not cover the controls. Task 3, layout test.
- Phone in landscape (390 px high): nothing overlaps. Task 3, layout test.

### Task 1: The drive input reads the touch state

**Files:** `poc/webgpu-zuerich/js/zuerich-drive.js`, `poc/webgpu-zuerich/js/zuerich-car.js`, `tests/poc-zuerich-drive.test.mjs`

**Interfaces:**
- Produces: `driveInput(down: Set<string>, touch = {})`, where touch is `{ x?, y?, g?, b? }`; `car.update(dt, down, autopilot = null, warp = 1, touch = {})`.

- [ ] **Step 1: Write the failing tests** in `tests/poc-zuerich-drive.test.mjs`, after `driveInput_gameKeys`:

```js
test('driveInput_touch_gasBrakeAndAnalogSteer (#2217)', () => {
  assert.deepEqual(driveInput(new Set(), { x: 0, y: 1, g: 1, b: 0 }), { ...NONE, gas: 1 });   // the stick's y is not gas
  assert.deepEqual(driveInput(new Set(), { x: 0, y: 0, g: 0, b: 1 }), { ...NONE, brake: 1 });
  assert.equal(driveInput(new Set(), { x: 0.4, y: 0, g: 0, b: 0 }).steer, 0.4);
});

test('driveInput_touchPlusKeys_steerIsClamped (#2217)', () => {
  assert.equal(driveInput(new Set(['KeyD']), { x: 0.8 }).steer, 1);
  assert.equal(driveInput(new Set(['KeyA']), { x: -0.8 }).steer, -1);
  assert.equal(driveInput(new Set(['KeyA']), { x: 1 }).steer, 0);
});

test('driveInput_missingTouchFields_countAsZero (#2217)', () => {
  assert.deepEqual(driveInput(new Set(), {}), NONE);
  assert.deepEqual(driveInput(new Set()), NONE);
});
```

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-drive.test.mjs`. Expected: the first two new tests fail.
- [ ] **Step 3: Implement.** In `driveInput`: gas also when `touch.g`, brake also when `touch.b` (both stay 0 or 1), steer = `clamp(<key steer> + (touch.x || 0), -1, 1)` with the file's own `clamp`. In `zuerich-car.js`, `update` takes the fifth parameter and calls `driveInput(down, touch)`.
- [ ] **Step 4: Run** `node --test tests/poc-zuerich-*.test.mjs`. Expected: all pass.
- [ ] **Step 5: Commit** `feat(poc): Zürich drive input reads a touch state (#2217)`.

### Task 2: The touch module

**Files:** `poc/webgpu-zuerich/js/zuerich-touch.js`, `tests/poc-zuerich-touch.test.mjs`

**Interfaces:**
- Consumes: `bindStick(base, knob, onMove)` from `../../../touch.js`; `onMove` gets `{ x, y }`, each in [-1, 1].
- Produces:
  - `NO_TOUCH`: frozen `{ x: 0, y: 0, g: 0, b: 0 }`
  - `bindHold(button, onChange)`: calls `onChange(1)` on press and `onChange(0)` on release
  - `createTouchControls({ stick, gas, brake, reset, onReset })` returning `{ state, clear() }`; `state` is one object, mutated in place
  - `touchStrings(lang)` returning `{ stick, gas, brake, reset }`

- [ ] **Step 1: Write the failing test** `tests/poc-zuerich-touch.test.mjs`:

```js
/* #2217: the Zürich PoC's touch controls: hold buttons, state, strings. Elements are plain EventTargets. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NO_TOUCH, bindHold, createTouchControls, touchStrings } from '../poc/webgpu-zuerich/js/zuerich-touch.js';

const fire = (el, type, over = {}) => el.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { pointerId: 1, clientX: 0, clientY: 0 }, over));
const element = () => Object.assign(new EventTarget(), {
  style: {}, clientWidth: 104, offsetWidth: 44, blur() { this.blurred = true; },
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 104, height: 104 })
});
function controls() {
  const parts = { stick: Object.assign(element(), { firstElementChild: element() }), gas: element(), brake: element(), reset: element() };
  let resets = 0;
  return { ...parts, touch: createTouchControls({ ...parts, onReset: () => { resets++; } }), resets: () => resets };
}

for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  test(`bindHold_${end}_endsTheHold`, () => {
    const button = element();
    const seen = [];
    bindHold(button, (on) => seen.push(on));
    fire(button, 'pointerdown');
    fire(button, end);
    assert.deepEqual([seen[0], seen.at(-1)], [1, 0]);
  });
}

test('bindHold_captureThrows_stillPresses', () => {
  const button = Object.assign(element(), { setPointerCapture() { throw new Error('no such pointer'); } });
  const seen = [];
  bindHold(button, (on) => seen.push(on));
  fire(button, 'pointerdown');
  assert.deepEqual(seen, [1]);
});

test('controls_stickAndGasTogether_fillTheState', () => {
  const c = controls();
  fire(c.stick, 'pointerdown', { clientX: 52 + 56, clientY: 52 });
  fire(c.gas, 'pointerdown', { pointerId: 2 });
  assert.deepEqual([c.touch.state.x, c.touch.state.g, c.touch.state.b], [1, 1, 0]);
  fire(c.gas, 'pointerup', { pointerId: 2 });
  assert.deepEqual([c.touch.state.x, c.touch.state.g], [1, 0]);
  fire(c.brake, 'pointerdown', { pointerId: 3 });
  assert.equal(c.touch.state.b, 1);
});

test('controls_clear_zeroesTheSameObject', () => {
  const c = controls();
  const { state } = c.touch;
  fire(c.gas, 'pointerdown');
  c.touch.clear();
  assert.equal(c.touch.state, state);
  assert.deepEqual({ ...state }, { ...NO_TOUCH });
});

test('controls_resetClick_callsOnResetAndDropsTheFocus', () => {
  const c = controls();
  fire(c.reset, 'click');
  assert.equal(c.resets(), 1);
  assert.equal(c.reset.blurred, true);   // Space is gas: a focused button would reset again
});

test('touchStrings_deAndEn_unknownIsEn', () => {
  assert.deepEqual(touchStrings('de'), { stick: 'Lenken', gas: 'Gas', brake: 'Bremsen', reset: 'Auf die Strasse zurücksetzen' });
  assert.deepEqual(touchStrings('en'), { stick: 'Steer', gas: 'Accelerate', brake: 'Brake', reset: 'Reset to the road' });
  assert.equal(touchStrings('fr'), touchStrings('en'));
});
```

- [ ] **Step 2: Run** `node --test tests/poc-zuerich-touch.test.mjs`. Expected: fails, module not found.
- [ ] **Step 3: Implement** `zuerich-touch.js` with the interfaces above. No three.js, no global DOM access (elements are passed in). `bindHold` listens to `pointerdown` (`preventDefault`, then `setPointerCapture?.(pointerId)` in a `try`, because a synthetic pointer makes it throw), `pointerup`, `pointercancel` and `lostpointercapture`. The knob is `stick.firstElementChild`. The reset button's `click` calls `onReset()`, then `blur()`.
- [ ] **Step 4: Run** `node --test tests/poc-zuerich-touch.test.mjs`. Expected: all pass.
- [ ] **Step 5: Commit** `feat(poc): Zürich touch controls module (#2217)`.

### Task 3: Markup, layout and wiring

**Files:** `poc/webgpu-zuerich/index.html`, `poc/webgpu-zuerich/css/style.css`, `poc/webgpu-zuerich/js/main.js`, `tests/test_zuerich_touch.py`

**Interfaces:**
- Consumes: everything Tasks 1 and 2 produce; `currentLang()` (already imported in `main.js`); `resetCar()`, `flight`, `input` in `main.js`.
- Produces: `window.__poc.touch()` returning `{ x, y, g, b }`.

- [ ] **Step 1: Write the browser test** `tests/test_zuerich_touch.py` (it runs in the PR's `Tests` workflow):

```python
"""#2217: the Zürich PoC's touch controls -- stick and gas drive the car, the reset button works, and nothing overlaps.

Slow (Playwright): run in the foreground on the GPU browser. has_touch without is_mobile makes the pointer coarse, as in
tests/test_touch_controls.py.
"""
import os

import pytest
from playwright.sync_api import sync_playwright

import poc_backends

ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
READY = "() => window.__poc?.ready === true"
READY_TIMEOUT = 180000
T = 60000
TABLET = {"width": 1280, "height": 800}
CONTROLS = ["#tStick", "#tG", "#tB", "#tR"]
HUD = ["#map-mini", ".cluster", "#credit", "#debug"]
# two synthetic pointers at once are a pair of thumbs; Playwright's own tap cannot hold two
PTR = """([sel, type, id, dx]) => { const el = document.querySelector(sel), r = el.getBoundingClientRect();
  el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', bubbles: true, cancelable: true,
    clientX: r.left + r.width / 2 + dx, clientY: r.top + r.height / 2 })); }"""
BOXES = """(sels) => Object.fromEntries(sels.map((s) => { const b = document.querySelector(s).getBoundingClientRect();
  return [s, b.width ? [b.left, b.top, b.right, b.bottom] : null]; }))"""


def ptr(page, sel, kind, pointer_id, dx=0):
    page.evaluate(PTR, [sel, kind, pointer_id, dx])


def overlap(a, b):
    return not (a[2] <= b[0] or b[2] <= a[0] or a[3] <= b[1] or b[3] <= a[1])


@pytest.fixture(scope="module")
def browser():
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        yield b
        b.close()


@pytest.fixture(scope="module")
def touch_page(server, browser):
    context = browser.new_context(viewport=TABLET, has_touch=True, locale="de-CH")
    page = context.new_page()
    page.goto(poc_backends.page_url("webgl", server, "rt=1000&rb=1000&debug=1"))
    page.wait_for_function(READY, timeout=READY_TIMEOUT)
    problem = poc_backends.software_gl_problem(poc_backends.gl_renderer(page), os.environ)
    if problem:
        pytest.fail(problem, pytrace=False)
    yield page
    context.close()


def test_stick_and_gas_drive_and_release_zeroes(touch_page):
    page = touch_page
    ptr(page, "#tG", "pointerdown", 1)
    page.wait_for_function("() => window.__poc.state().speed > 5", timeout=T)
    before = page.evaluate("window.__poc.state().heading")
    ptr(page, "#tStick", "pointerdown", 2)
    ptr(page, "#tStick", "pointermove", 2, dx=56)
    held = page.evaluate("window.__poc.touch()")
    page.wait_for_function("(th) => window.__poc.state().heading > th + 0.05", arg=before, timeout=T)   # right = heading grows
    ptr(page, "#tStick", "pointerup", 2)
    ptr(page, "#tG", "pointerup", 1)
    assert held == {"x": 1, "y": 0, "g": 1, "b": 0}
    assert page.evaluate("window.__poc.touch()") == {"x": 0, "y": 0, "g": 0, "b": 0}


def test_brake_reverses_and_the_reset_button_stops_the_car(touch_page):
    page = touch_page
    ptr(page, "#tB", "pointerdown", 1)
    page.wait_for_function("() => window.__poc.state().speed < -1", timeout=T)
    ptr(page, "#tB", "pointerup", 1)
    page.tap("#tR")
    page.wait_for_function("() => document.getElementById('spot-label').textContent === 'Zurückgesetzt'", timeout=T)
    page.wait_for_function("() => Math.abs(window.__poc.state().speed) < 0.5", timeout=T)


@pytest.mark.parametrize("size", [(1280, 800), (390, 844), (844, 390)])
def test_controls_cover_nothing(touch_page, size):
    page = touch_page
    page.set_viewport_size({"width": size[0], "height": size[1]})
    boxes = page.evaluate(BOXES, CONTROLS + HUD)
    hint = page.evaluate("getComputedStyle(document.querySelector('.hud-bottom-center')).display")
    page.set_viewport_size(TABLET)
    assert hint == "none"
    for i, a in enumerate(CONTROLS):
        assert boxes[a] is not None, a
        assert boxes[a][0] >= 0 and boxes[a][1] >= 0 and boxes[a][2] <= size[0] and boxes[a][3] <= size[1], (a, boxes[a])
        for other in CONTROLS[i + 1:] + HUD:
            assert boxes[other] is None or not overlap(boxes[a], boxes[other]), (a, other, boxes[a], boxes[other])
    assert (boxes["#map-mini"] is None) == (size[1] <= 500)


def test_names_follow_the_language(touch_page):
    page = touch_page
    page.evaluate("window.ggSetLang('en')")
    assert page.get_attribute("#tG", "aria-label") == "Accelerate"
    page.evaluate("window.ggSetLang('de')")
    assert page.get_attribute("#tB", "aria-label") == "Bremsen"


def test_no_controls_with_a_mouse(server, browser):
    context = browser.new_context(viewport=TABLET)
    page = context.new_page()
    page.goto(poc_backends.page_url("webgl", server), wait_until="domcontentloaded")
    display = page.evaluate("getComputedStyle(document.getElementById('touch')).display")
    context.close()
    assert display == "none"
```

- [ ] **Step 2: Markup.** In `index.html` add `<link rel="modulepreload" href="./js/zuerich-touch.js" />` after the `zuerich-car.js` one, and before `<p id="credit">`:

```html
  <!-- #2217: touch driving, shown on a coarse pointer only; the names come from touchStrings in main.js -->
  <div id="touch">
    <div id="tStick" role="img"><i></i></div>
    <button id="tR" type="button">↺</button>
    <button id="tB" type="button">▼</button>
    <button id="tG" type="button">▲</button>
  </div>
```

- [ ] **Step 3: Layout.** Append at the very end of `css/style.css` (after the `max-width: 720px` block, which it must override):

```css
/* #2217: touch driving, after the game's #touch: stick bottom left, brake and gas bottom right, reset above gas. The controls
   stand 48 px above the edge so the credit line stays readable; the minimap, speed and hint bar make room for them. */
#touch { display: none; }
@media (pointer: coarse) {
  #canvas-container { touch-action: none; }
  #touch {
    --low: calc(48px + env(safe-area-inset-bottom, 0px));
    --left: calc(16px + env(safe-area-inset-left, 0px));
    --right: calc(16px + env(safe-area-inset-right, 0px));
    position: fixed;
    inset: 0;
    z-index: 15;
    display: block;
    pointer-events: none;
  }
  body.clean-view #touch { display: none; }
  #tStick, #touch button {
    position: absolute;
    bottom: var(--low);
    padding: 0;
    border: 2px solid var(--ink);
    border-radius: 50%;
    background: rgba(10, 14, 22, 0.3);
    color: var(--ink);
    pointer-events: auto;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
  }
  #tStick { left: var(--left); width: 104px; height: 104px; }
  #tStick i { position: absolute; left: 28px; top: 28px; width: 44px; height: 44px; border-radius: 50%; background: var(--ink); opacity: 0.7; pointer-events: none; }
  #touch button { width: 64px; height: 64px; font: 800 28px/1 system-ui, sans-serif; }
  #touch #tG { right: var(--right); }
  #touch #tB { right: calc(var(--right) + 72px); }
  #touch #tR { right: calc(var(--right) + 10px); bottom: calc(var(--low) + 72px); width: 44px; height: 44px; font-size: 22px; }
  .hud-bottom-center { display: none; }
  .hud-bottom-left { top: 96px; bottom: auto; }
  .hud-bottom-right { right: auto; left: calc(50% - 16px); bottom: 48px; transform: translateX(-50%); }
  .cluster { align-items: center; padding: 4px 8px; white-space: nowrap; }
  #credit { left: 0; right: 0; transform: none; }
  .debug, .patrol { max-height: calc(100vh - 236px); overflow-y: auto; }
}
/* the minimap is 200 px (MINI_CSS in zuerich-map.js): no room above the stick on a phone in landscape */
@media (pointer: coarse) and (max-height: 500px) {
  .hud-bottom-left { display: none; }
}
```

  If a layout test fails, change these numbers, never the test.

- [ ] **Step 4: Wire `main.js`.**
  - Import `createTouchControls, NO_TOUCH, touchStrings` from `./zuerich-touch.js`, below the `./zuerich-car.js` import.
  - Directly after `const flight = createFlight({ car, view });` create `const touch = createTouchControls({ stick, gas, brake, reset, onReset: resetCar })` from `#tStick`, `#tG`, `#tB`, `#tR`, and `const carTouch = () => (flight.on ? NO_TOUCH : touch.state);`.
  - Set the four `aria-label`s from `touchStrings(currentLang())` in `applyTouchStrings()`, called once and on `gg-langchange`, like `applyStreetViewStrings`.
  - In `createSound`: `driveInput(flight.on ? flight.idle : input, carTouch())`.
  - In the animation loop: pass `carTouch()` as the fifth argument of `car.update(...)`.
  - Call `touch.clear()` beside both `input.clear()` calls (the jump dialog's `onOpen` and `resetPlainState`), and on window `blur`.
  - Add `touch: () => ({ ...touch.state }),` with a one-line `/** #2217 ... */` comment to `window.__poc`.
- [ ] **Step 5: Run** `node --test tests/*.test.mjs` and `python3 -m py_compile tests/test_zuerich_touch.py`. Expected: both pass.
- [ ] **Step 6: Commit** `feat(poc): Zürich can be driven by touch (#2217)`, push and open the draft PR. `test_zuerich_touch.py` runs there.

### Task 4: Changelog and README

**Files:** `poc/webgpu-zuerich/CHANGELOG.md`, `poc/webgpu-zuerich/README.md`

- [ ] **Step 1: Changelog.** Under `## [Unreleased]` in an `### Added` section (create it above `### Fixed` if missing), newest first, stamped with `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<stamp>` Zürich fährt jetzt per **Touch**: auf Tablet und Handy lenkt der **Joystick** links, rechts sind Gas ▲ und Bremse ▼, und ↺ stellt das Auto zurück auf die Strasse.
  - en: Zürich can now be driven by **touch**: on tablets and phones the **joystick** on the left steers, gas ▲ and brake ▼ are on the right, and ↺ puts the car back on the road.
```

- [ ] **Step 2: README.** Add one bullet at the end of the `## Keys` list: the touch controls (`js/zuerich-touch.js` on the game's `touch.js`), that they show on a coarse pointer only, what ▲ ▼ ↺ and the stick do, where the minimap and speed go, and `__poc.touch()`.
- [ ] **Step 3: Commit** `docs(poc): Zürich touch controls (#2217)`.
