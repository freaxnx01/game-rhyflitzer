# #1391 MP pause menu as an overlay - implementation plan

> **For agentic workers:** TDD, one task at a time; check off steps as you go.

**Goal:** In a multiplayer session the pause menu (and the timetable / border info) no longer freezes the loop; the own car brakes to a standstill under it. Single player unchanged.

**Architecture:** two pure rules in `pause.js` (`loopMode`, `menuHoldInput`), a `menuHeld()` helper in `index.html`, `loop()` switches on `loopMode`, `stepCar` uses `menuHoldInput` while held.

**Spec:** `docs/superpowers/specs/2026-12-05-mp-pause-overlay-design.md`

## Global constraints

- **Lands after #1262 (PR#1394).** Both change the pause logic (`pause.js`, `inRun`). Rebase on `main` with #1262 merged; do not touch `canPause`, `inRun` or `netApplyBoard`.
- Line numbers are from `main` at 7d4de83d; search by the quoted text.
- `menuHeld` is a `const` arrow defined after `stepCar` in the file. That is the same pattern as `netHeld` (`index.html:7961`) and safe because `stepCar` only runs from the loop and test hooks. Do not call it at top level (TDZ).
- Run node tests with `node --test tests/*.test.mjs`. Run the one Playwright file in the foreground under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`. Do not run the full browser suite.

## Task 1: `loopMode` (pure)

**Files:** `pause.js`, `tests/pause.test.mjs`

- [ ] **Write the failing test** (add `loopMode` to the import in `tests/pause.test.mjs`):

```js
const LM = { paused: false, dialog: false, carsel: false, inSession: false };

test('loopMode_NothingHolds_Run', () => {
  assert.equal(loopMode(LM), 'run');
  assert.equal(loopMode({ ...LM, carsel: true }), 'run');                 // the start screen's car select is not a hold
  assert.equal(loopMode({ ...LM, inSession: true, carsel: true }), 'run');
});

test('loopMode_SinglePlayerHold_Frozen', () => {
  assert.equal(loopMode({ ...LM, paused: true }), 'frozen');
  assert.equal(loopMode({ ...LM, dialog: true }), 'frozen');
  assert.equal(loopMode({ ...LM, paused: true, carsel: true }), 'frozen');
});

test('loopMode_SessionHold_Run', () => {
  assert.equal(loopMode({ ...LM, inSession: true, paused: true }), 'run');
  assert.equal(loopMode({ ...LM, inSession: true, dialog: true }), 'run');
  assert.equal(loopMode({ ...LM, inSession: true, paused: true, dialog: true }), 'run');
});

test('loopMode_SessionVehicleChange_Net', () => {
  assert.equal(loopMode({ ...LM, inSession: true, paused: true, carsel: true }), 'net');
});
```

- [ ] **Run:** `node --test tests/pause.test.mjs`. Expect: fail, `loopMode` is not exported.
- [ ] **Implement** in `pause.js`, after `leaveRule`:

```js
// #1391: what loop() runs this frame. A pause / timetable / border info freezes single player; in a multiplayer
// session the world runs on under it ('run'), except the vehicle change's showroom, which only keeps the net steps ('net')
export function loopMode({ paused, dialog, carsel, inSession }) {
  if (!paused && !dialog) return 'run';
  if (!inSession) return 'frozen';
  return carsel ? 'net' : 'run';
}
```

- [ ] **Run:** `node --test tests/*.test.mjs`. Expect: all pass.
- [ ] **Commit:** `feat(multiplayer): loop rule for the pause menu as an overlay (#1391)`

## Task 2: `menuHoldInput` (pure)

**Files:** `pause.js`, `tests/pause.test.mjs`

- [ ] **Write the failing test** (add `menuHoldInput` to the import):

```js
test('menuHoldInput_RollingForward_Brakes', () => {
  assert.deepEqual(menuHoldInput(12), { gas: 0, brake: 1, stopped: false });
});

test('menuHoldInput_RollingBackward_GasStopsIt', () => {
  assert.deepEqual(menuHoldInput(-3), { gas: 1, brake: 0, stopped: false });
});

test('menuHoldInput_Slow_Stopped', () => {
  for (const vf of [0, 0.5, -0.5, 0.2]) assert.deepEqual(menuHoldInput(vf), { gas: 0, brake: 0, stopped: true }, String(vf));
});
```

- [ ] **Run:** `node --test tests/pause.test.mjs`. Expect: fail, not exported.
- [ ] **Implement** in `pause.js`, after `loopMode`:

```js
// #1391: the own car under the menu in a session brakes to a standstill. The brake key would reverse below 0.5 m/s,
// so a car rolling backwards gets gas instead, and at or below 0.5 m/s it is stopped (held at rest by stepCar)
const REST = 0.5;
export function menuHoldInput(vf) {
  return { gas: vf < -REST ? 1 : 0, brake: vf > REST ? 1 : 0, stopped: Math.abs(vf) <= REST };
}
```

- [ ] **Run:** `node --test tests/*.test.mjs`. Expect: all pass.
- [ ] **Commit:** `feat(multiplayer): brake rule for the own car under the menu (#1391)`

## Task 3: wire into `index.html`

**Files:** `index.html` (import line of `pause.js`; `stepCar` ~6785-6788; PAUSE block ~8735-8742; `__mm.pause` ~8790; `loop` ~9745)

- [ ] Add `loopMode, menuHoldInput` to the existing `import { ... } from './pause.js'` line.
- [ ] PAUSE block: change the comment at 8735 to `... Rules in pause.js; loop() freezes while PAUSE.on in single player, in a multiplayer session the menu is an overlay (#1391).` and add after `netHostDriving` (8742):

```js
const menuHeld = () => !!NET.session && (PAUSE.on || BORDERINFO.open || TTV.open);   // #1391: the own car brakes under a menu in a session
```

- [ ] `stepCar`: after the line starting `const fx = Math.cos(P.th)` (6786) insert:

```js
  const mh = menuHeld() ? menuHoldInput(vf) : null;   // #1391: under the menu in a session: no keys, no autopilot, brake to a standstill
  if (mh?.stopped && P.y <= groundH(P.x, P.z, P.y) + 0.15) { P.vx = P.vz = 0; P.gas = 0; car.position.set(P.x, P.y, P.z); return; }   // at rest, like the grid hold
```

  In line 6787 change `inp = dead || down ? NO_INPUT : keys, tch = dead || down ? NO_INPUT : touch` to `inp = dead || down || mh ? NO_INPUT : keys, tch = dead || down || mh ? NO_INPUT : touch`.
  In line 6788 change `const ap = down ? null : autoInputs(dt)` to `const ap = down || mh ? null : autoInputs(dt)`, `gas = ap ? ap.gas :` to `gas = mh ? mh.gas : ap ? ap.gas :`, and `brake = ap ? ap.brake :` to `brake = mh ? mh.brake : ap ? ap.brake :`. Nothing else in `stepCar` changes (nitro, steer and handbrake read `NO_INPUT` and are 0).
- [ ] `__mm.pause` (8790): add `speed: Math.hypot(P.vx, P.vz), held: menuHeld()` to the returned object.
- [ ] `loop` (9745): replace `if (PAUSE.on || BORDERINFO.open || TTV.open) {` with

```js
const lm = loopMode({ paused: PAUSE.on, dialog: BORDERINFO.open || TTV.open, carsel: CARSEL.on, inSession: !!NET.session }); if (lm !== 'run') { if (lm === 'net') { stepNetCars(); stepNetRace(); }   /* #1391: the showroom stays frozen, the race does not */
```

  keeping the rest of the frozen branch unchanged (`fadeToast(dt); debugTick(); ... requestAnimationFrame(loop); return; }`).
- [ ] **Run:** `node --test tests/*.test.mjs` and `python3 -m http.server` + open the page: empty console, single-player Esc still freezes (`PAUSE.frame` counts, car does not move).
- [ ] **Commit:** `fix(multiplayer): the pause menu no longer stalls the race in a session (#1391)`

## Task 4: browser test

**Files:** create `tests/test_multiplayer_pause_overlay.py`

- [ ] **Write the test:**

```python
"""#1391: in a multiplayer session the pause menu is an overlay: the world, the remote cars and the host's
race logic keep running under it, and the own car brakes to a standstill. Single player is covered by test_pause.py.

Slow (Playwright, two heavy pages): run in the foreground."""
from test_multiplayer_cruise import pair_fixture  # noqa: F401  (fixture)
from test_multiplayer_lobby import T
from test_multiplayer_race_cp import SEEN_NEAR, start_race


def open_menu(page):
    page.bring_to_front()
    page.keyboard.press("Escape")
    assert page.evaluate("() => window.__mm.pause().on") is True


def test_host_pause_keeps_the_race_running(pair):
    host, guest, errors = pair
    start_race(host, guest)
    open_menu(host)
    assert host.evaluate("() => window.__mm.pause().held") is True
    t0 = host.evaluate("() => window.__mm.pause().t")
    x, z = guest.evaluate("() => window.__mm.netRace().cps")[0]
    guest.evaluate("([x, z]) => window.__mm.place(x - 12, z, 0)", [x, z])
    host.wait_for_function(SEEN_NEAR, arg=[1, x - 12, z], timeout=T)   # stepNetCars runs under the menu
    host.wait_for_function("(t0) => window.__mm.pause().t > t0 + 0.5", arg=t0, timeout=T)   # the race clock too
    assert errors == []


def test_own_car_brakes_to_a_standstill_under_the_menu(pair):
    host, guest, errors = pair
    start_race(host, guest)
    host.bring_to_front()
    host.keyboard.down("KeyW")
    host.wait_for_function("() => window.__mm.pause().speed > 5", timeout=T)
    open_menu(host)
    host.keyboard.up("KeyW")
    host.wait_for_function("() => window.__mm.pause().speed === 0", timeout=T)
    a = host.evaluate("() => window.__mm.pause()")
    host.wait_for_timeout(1000)
    b = host.evaluate("() => window.__mm.pause()")
    assert (b["x"], b["z"], b["speed"]) == (a["x"], a["z"], 0)
    guest.wait_for_function(SEEN_NEAR, arg=[0, a["x"], a["z"]], timeout=T)   # the others see it standing there
    assert errors == []
```

- [ ] **Run (foreground):** `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python3 -m pytest tests/test_multiplayer_pause_overlay.py -x -q`. Expect: 2 passed. If a page OOMs locally, use the GPU server (`PW_CDP_ENDPOINT`).
- [ ] Also run `tests/test_pause.py` (single-player freeze unchanged) in the same way. Expect: all pass.
- [ ] **Commit:** `test(multiplayer): pause menu as an overlay in a session (#1391)`

## Task 5: CHANGELOG

**Files:** `CHANGELOG.md`

- [ ] Under `## [Unreleased]` → `### Fixed`, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `YYYY-MM-DD HH:MM` Im **Mehrspieler** hält das **Pausenmenü** das Spiel nicht mehr an: die anderen fahren weiter und das **Rennen** läuft weiter, auch wenn der Host das Menü offen hat. Dein Auto **bremst** bis zum Stillstand und bleibt stehen, bis Du weiterfährst.
```

- [ ] **Commit:** `docs(changelog): pause menu as an overlay in multiplayer (#1391)`
