# Heli and Loco Touch Controls Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On a touch device the player can fly the helicopter (stick = forward/back + turn, ▲ climb, ▼ sink) and drive the steam loco (▲ steam, ▼ brake/reverse), and the heli and loco discovery hints show on touch again.

**Architecture:** No new DOM. The existing joystick (`#tStick`) and the round ▲ (`#tG`) / ▼ (`#tB`) buttons get a context-dependent meaning. The pure input functions `heliInput` (`heli.js`) and `trainInput` (`train.js`) learn to read the game's `touch` object `{ x, y, g, b, h }`; one CSS block in `index.html` shows the right buttons per `data-ctx`; `stepTouch` in `game.js` relabels them.

**Tech Stack:** Vanilla JS ES modules, `node --test tests/*.test.mjs`, Playwright via `pytest` (foreground only).

**Spec:** `docs/superpowers/specs/2026-12-08-heli-loco-touch-controls-design.md`

## Global Constraints

- Buildless: no new dependencies, no `package.json` scripts, no new DOM elements in `#touch`.
- `heli.js`, `train.js`, `hints.js` stay pure (no DOM, no three.js).
- Game code goes in `game.js`, never in `index.html`'s script (AGENT-NOTES #631); CSS stays in `index.html`.
- Car and walker touch behaviour unchanged: on foot `#tG` is still the jump (`keys.Space`), aria `barJumpUp`, glyph `⤒`.
- No nitro on touch; no heli land button (F/Z stay in the ☰ menu).
- Playwright runs in the foreground, never backgrounded. Commit and push before starting Playwright verification.
- CHANGELOG: one hand-written entry under `## [Unreleased]` → `### Added`, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, 1–3 bold keywords, written for the player.

## Review Focus

- **Context switch while a button is held** (▲ held, then Z out of the heli via ☰): `touch.g` stays 1 until pointerup, so the walker must not jump — the walker reads `keys.Space`, not `touch.g`, so it doesn't; Task 3's Playwright test releases and re-checks `touch` is zeroed after pointerup.
- **Stick and keys together** (a tablet with a keyboard): `heliInput` clamps each axis to [-1, 1] — pinned in Task 1 (`KeyD` + stick x=1 → yaw 1).
- **Wreck / tipped car passes `NO_INPUT = {}`** (`game.js:3426`): missing touch fields must count as 0 — pinned in Task 1 and Task 2 (`heliInput({}, {})`, `trainInput({}, {})`).
- **Loco reverse on touch**: ▼ held at rest reverses (existing `speedStep`), so a phone player can back out of a buffer stop — pinned in Task 2's unit test via `speedStep(0, trainInput({}, { b: 1 }), 1)` < 0.
- **Small analog stick deflection in the heli**: any fwd past the dead zone = full thrust (`stepSpeed` reads only the sign); yaw stays analog — pinned in Task 1 (`y: 0.3` → fwd 0.3, `stepHeli` reaches `HELI.top`).

---

### Task 1: `heliInput` reads the stick and ▲/▼

**Files:**
- Modify: `heli.js:16-25` (`heliInput` and its comment)
- Test: `tests/heli.test.mjs:6` (`NO_TOUCH`), `tests/heli.test.mjs:32-42`

**Interfaces:**
- Produces: `heliInput(keys, touch) -> { fwd, yaw, lift, nitro }` where `touch` is `{ x?, y?, g?, b?, h? }` (missing = 0). `fwd = clamp(axis(W|↑|nitro, S|↓) + touch.y, -1, 1)`, `yaw = clamp(axis(D|→, A|←) + touch.x, -1, 1)`, `lift = clamp(axis(Space, Shift) + touch.g - touch.b, -1, 1)`. `touch.l`/`touch.r` are no longer read.

- [ ] **Step 1: Write the failing test** — change `NO_TOUCH` to `{ x: 0, y: 0, g: 0, b: 0, h: 0 }` and replace the two touch lines (38-39) of the existing `heliInput` test with:

```js
  assert.deepEqual(heliInput({}, { ...NO_TOUCH, y: 1, x: -1 }), { fwd: 1, yaw: -1, lift: 0, nitro: 0 });      // stick up-left: forward, turn left
  assert.deepEqual(heliInput({}, { ...NO_TOUCH, y: -0.5, x: 0.4 }), { fwd: -0.5, yaw: 0.4, lift: 0, nitro: 0 }); // analog
  assert.deepEqual(heliInput({}, { ...NO_TOUCH, g: 1 }), { fwd: 0, yaw: 0, lift: 1, nitro: 0 });               // ▲ climbs
  assert.deepEqual(heliInput({}, { ...NO_TOUCH, b: 1 }), { fwd: 0, yaw: 0, lift: -1, nitro: 0 });              // ▼ sinks
  assert.deepEqual(heliInput({ KeyD: true, Space: true }, { ...NO_TOUCH, x: 1, g: 1 }), { fwd: 0, yaw: 1, lift: 1, nitro: 0 }); // clamped
  assert.deepEqual(heliInput({}, {}), IDLE);                                                                    // NO_INPUT of a wreck
```

Add a new test:

```js
test('heliInput_SmallStickForward_ReachesTopSpeed', () => {
  close(run(at(50), heliInput({}, { y: 0.3 }), 5).v, HELI.top, 1e-6);
});
```

- [ ] **Step 2: Run** `node --test tests/heli.test.mjs` — Expected: FAIL (stick not read, `g` flies forward).
- [ ] **Step 3: Implement** `heliInput` in `heli.js` per the Interfaces block; read touch fields as `(touch.x || 0)` etc. Update the comment above it ("touch: the game's touch object { x, y } stick, g ▲ climb, b ▼ sink").
- [ ] **Step 4: Run** `node --test tests/*.test.mjs` — Expected: all PASS.
- [ ] **Step 5: Commit** `feat(heli): fly the helicopter with the touch stick and buttons (#1091)`

### Task 2: `trainInput` reads ▲/▼ and the loco gets the touch object

**Files:**
- Modify: `train.js:95`, `game.js:5365` (`stepTrainMode`: `trainInput(keys)` → `trainInput(keys, touch)`)
- Test: `tests/train.test.mjs:74-78`

**Interfaces:**
- Produces: `trainInput(keys, touch = {}) -> { throttle, brake }`; `throttle = W|↑ || touch.g ? 1 : 0`, `brake = S|↓ || touch.b ? 1 : 0`.

- [ ] **Step 1: Write the failing test** — add to `trainInput_WAndS_ThrottleAndBrake`, and a new test:

```js
  assert.deepEqual(trainInput({}, { g: 1 }), { throttle: 1, brake: 0 });
  assert.deepEqual(trainInput({}, { b: 1 }), { throttle: 0, brake: 1 });
  assert.deepEqual(trainInput({}, {}), { throttle: 0, brake: 0 });
  assert.deepEqual(trainInput({}, { x: 1, y: 1, h: 1 }), { throttle: 0, brake: 0 });   // the stick and H do nothing in the loco

test('trainInput_TouchBrakeAtRest_Reverses', () => {
  assert.ok(speedStep(0, trainInput({}, { b: 1 }), 1) < 0);
});
```

- [ ] **Step 2: Run** `node --test tests/train.test.mjs` — Expected: FAIL.
- [ ] **Step 3: Implement** `trainInput` per Interfaces; pass `touch` at `game.js:5365`.
- [ ] **Step 4: Run** `node --test tests/*.test.mjs` — Expected: all PASS.
- [ ] **Step 5: Commit** `feat(train): steam and brake the loco with the touch buttons (#1091)`

### Task 3: Show and label the controls per context

**Files:**
- Modify: `index.html:388-389` (CSS), `game.js:4600-4607` (`stepTouch`)
- Test: `tests/test_touch_controls.py` (heli), `tests/test_train.py` (loco)

**Interfaces:**
- Consumes: Task 1 `heliInput`, Task 2 `trainInput(keys, touch)`.
- Produces: in `data-ctx=heli` visible `#tStick #tG #tB #tMenu`, hidden `#tH`; in `data-ctx=train` visible `#tG #tB #tMenu`, hidden `#tStick #tH`; foot/indoors/lift unchanged.

- [ ] **Step 1: Write the failing Playwright tests.**

In `tests/test_touch_controls.py` (hand layout; F takes off there as in `tests/test_heli.py`):

```python
def test_heli_flies_with_the_stick_and_climbs_with_the_buttons(server):
    with sync_playwright() as p:
        b, page, errors = open_phone(p, server)
        x, z = ROAD
        page.evaluate(f"() => window.__mm.place({x}, {z}, 0)")
        page.tap("#tMenu"); page.tap("#tMenuList button[data-cmd=KeyF]")
        page.wait_for_function("() => window.__mm.fly().on", timeout=T)
        page.evaluate("() => window.__mm.flySim(10)")             # let the take-off climb finish
        ctx = page.evaluate("() => window.__mm.touch().ctx")
        boxes = page.evaluate(BOXES, CONTROLS)
        labels = [page.get_attribute(s, "aria-label") for s in ("#tG", "#tB")]
        f0 = page.evaluate("() => window.__mm.fly()")
        ptr(page, "#tStick", "pointerdown", 1); ptr(page, "#tStick", "pointermove", 1, dx=40, dy=-56)
        ptr(page, "#tG", "pointerdown", 2)
        f1 = page.evaluate("() => window.__mm.flySim(2)")
        ptr(page, "#tG", "pointerup", 2); ptr(page, "#tStick", "pointerup", 1)
        ptr(page, "#tB", "pointerdown", 3)
        f2 = page.evaluate("() => window.__mm.flySim(2)")
        ptr(page, "#tB", "pointerup", 3)
        released = page.evaluate("() => window.__mm.touch()")
        b.close()
    assert errors == []
    assert ctx == "heli", ctx
    assert boxes["#tStick"] and boxes["#tG"] and boxes["#tB"] and boxes["#tMenu"], boxes
    assert boxes["#tH"] is None, boxes
    assert labels == ["steigen", "sinken"], labels                  # de-CH
    assert f1["v"] > 5 and f1["y"] > f0["y"] and f1["th"] != f0["th"], (f0, f1)   # forward, up, turned
    assert f2["y"] < f1["y"], (f1, f2)                                              # ▼ sinks
    assert released["g"] == 0 and released["b"] == 0 and released["x"] == 0, released
```

In `tests/test_train.py` (needs the real world; reuse `open_world`/`board`, but with a touch context so `#touch` is visible — add a `touch=False` parameter to `open_world` that creates `b.new_context(viewport=..., has_touch=True, locale="de-CH")` when set, and a local copy of `ptr`/`BOXES` from `test_touch_controls.py`). `board` uses the keyboard; that still works on a touch context.

```python
@needs_world
def test_touch_buttons_steam_and_brake_the_loco(server):
    with sync_playwright() as p:
        b, page, errors = open_world(p, server, touch=True)
        board(page)
        ctx = page.evaluate("() => window.__mm.touch().ctx")
        boxes = page.evaluate(BOXES, ["#tStick", "#tG", "#tB", "#tH", "#tMenu"])
        labels = [page.get_attribute(s, "aria-label") for s in ("#tG", "#tB")]
        ptr(page, "#tG", "pointerdown", 1)
        t1 = page.evaluate("() => window.__mm.trainSim(10)")
        ptr(page, "#tG", "pointerup", 1)
        ptr(page, "#tB", "pointerdown", 2)
        t2 = page.evaluate("() => window.__mm.trainSim(3)")
        ptr(page, "#tB", "pointerup", 2)
        b.close()
    assert errors == []
    assert ctx == "train", ctx
    assert boxes["#tStick"] is None and boxes["#tH"] is None, boxes
    assert boxes["#tG"] and boxes["#tB"] and boxes["#tMenu"], boxes
    assert labels == ["Dampf", "bremsen"], labels                  # de-CH barSteam / barBrake
    assert t1["kmh"] > 5, t1
    assert t2["kmh"] < t1["kmh"], (t1, t2)
```

- [ ] **Step 2: Run (foreground)** `pytest tests/test_touch_controls.py -k heli tests/test_train.py -k touch -v` — Expected: FAIL (controls hidden in heli/train).
- [ ] **Step 3: Implement CSS** — replace `index.html:388-389` with:

```css
#touch:not([data-ctx=car]) #tH{display:none}   /* the handbrake is the car's */
#touch:not(:is([data-ctx=car],[data-ctx=heli],[data-ctx=train])) #tB{display:none}   /* ▼: brake in the car, sink in the heli, brake/reverse in the loco (#1091); on foot Gas is the jump */
#touch[data-ctx=train] #tStick{display:none}   /* the loco runs on rails: switches are Q / E in the ☰ menu */
```

- [ ] **Step 4: Implement `stepTouch` labels** in `game.js` — per context `ctx`: `#tG` aria = `barJumpUp` (FOOT.on) / `barClimb` (`heli`) / `barSteam` (`train`) / `accelerate` (else); `#tB` aria = `barSink` / `barBrake` / `brake`; `#tG` glyph `⤒` on foot else `▲`. Keep it a small helper (e.g. `touchLabels(ctx, onFoot) -> { g, b }` returning string keys) so `stepTouch` stays short; `touchSig` already includes `ctx`.
- [ ] **Step 5: Commit and push the branch**, then run (foreground, generous timeout) `pytest tests/test_touch_controls.py tests/test_train.py -v` — Expected: all PASS, including the existing foot/car touch tests.
- [ ] **Step 6: Commit** `feat(touch): show the stick and buttons in the heli and the loco (#1091)`

### Task 4: Hints back on touch, CHANGELOG

**Files:**
- Modify: `hints.js:12` (comment), `hints.js:30` (`heli`), `hints.js:40` (`loco`), `CHANGELOG.md`
- Test: `tests/hints.test.mjs:21`

- [ ] **Step 1: Write the failing test** — in `HINTS_OrderTextsTouch` the expected touch list becomes:

```js
['advent', 'autopilot', 'bodenacker', 'camera', 'crash', 'depot', 'foot', 'freight', 'heli', 'holz', 'jumpTo', 'loco', 'modes', 'ostriches', 'photo', 'plattform', 'pontoon', 'postauto', 'radio', 'wink']
```

- [ ] **Step 2: Run** `node --test tests/hints.test.mjs` — Expected: FAIL.
- [ ] **Step 3: Implement** — drop `touch: false` from the `heli` and `loco` entries; the comment at `hints.js:12` lists only "nitro, full map" (and the existing others) as having no touch route.
- [ ] **Step 4: Run** `node --test tests/*.test.mjs` and `pytest tests/test_hints.py -v` (foreground) — Expected: PASS.
- [ ] **Step 5: CHANGELOG** — under `## [Unreleased]` → `### Added`, newest first, e.g.:
  `` - `<TZ=Europe/Zurich date '+%F %H:%M'>` On a phone you can now fly the **helicopter** (stick to fly and turn, ▲ climb, ▼ sink) and drive the **steam loco** (▲ steam, ▼ brake). ``
- [ ] **Step 6: Commit** `feat(hints): heli and loco hints on touch again (#1091)`
