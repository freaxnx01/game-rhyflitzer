# Limited nitro tank (#657) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In time trial, Blitz and the future race track, nitro uses a tank. It empties while boosting, refills slowly and gets a bonus per knocked-over prop. A HUD bar shows the level. In multiplayer the host picks tank or unlimited in the lobby, and the default is tank.

**Architecture:** The tank maths goes in a new pure module `nitro.js` (node-tested like `blitz.js`). `game.js` feeds it the N key, `dt` and the local knock count, and gates only the car's `P.nitro`. The multiplayer option copies the course option from #1285: it goes in the `lobby` and `start` messages, `netcodec.js` validates it, and the host stores it in localStorage.

**Tech Stack:** Vanilla ES modules, three.js scene, `node --test` for pure modules, pytest + Playwright for in-browser checks.

**Spec:** `docs/superpowers/specs/2026-12-07-nitro-tank-design.md`

## Global Constraints

- Game code lives in `game.js`, not `index.html` (AGENT-NOTES). `index.html` gets markup and CSS only.
- Tank numbers: `NITRO = { drain: 0.25, refill: 0.04, rearm: 0.2, knockBonus: 0.2 }` (4 s full boost, 25 s full refill, 5 s to re-arm).
- Limited modes: `['trial', 'blitz', 'track']`. All other single-player modes stay unlimited and unchanged.
- Multiplayer modes: `['tank', 'endless']`, default `'tank'`. The host's choice is in `localStorage['mm.mpNitro']`.
- Foot nitro (`foot.js`), heli nitro (`heli.js`) and the surprise turbo (`SURP.turbo`) do not touch the tank.
- Only the local car's knocks refill the tank (`onCount` from `knock.js`, never `knockRemote`).
- Every new UI string is in en and de (`strings.js`). The German text uses real umlauts.
- No new packages, no build step.
- Run Playwright tests in the foreground. Commit and push the branch before starting them.

## Review Focus

- **Holding N on an empty tank:** the car must still drive (N implies gas) at normal top speed. It must not stop and must not flicker in and out of nitro. Pinned in Task 1 (`stepTank_heldWhileLocked_noBoostAndRefills`).
- **Restart mid-race with an empty tank:** the restarted run starts full. Pinned in Task 3 (Playwright restart check).
- **An older host sends no `nitro` field:** the guest falls back to `'tank'` and the message is still accepted. Pinned in Task 2 (`parseStart_nitro_absent_stillValid`).
- **A malformed `nitro` from a peer** (`'turbo'`, `1`, `null`): the whole message is dropped. Pinned in Task 2.
- **Resetting the props** (`resetCount`, count back to 0) must not count as a knock bonus. Pinned in Task 1 (`knockDelta_countReset_noBonus`).

---

### Task 1: `nitro.js` — the pure tank

**Files:**
- Create: `nitro.js`
- Test: `tests/nitro.test.mjs`

**Interfaces:**
- Produces:
  - `NITRO` (object above), `LIMITED_MODES`, `NITRO_MODES = ['tank', 'endless']`, `NITRO_STORE = 'mm.mpNitro'`
  - `nitroModeFrom(v: any) -> 'tank' | 'endless'`. Unknown values give `'tank'`.
  - `nitroLimited(mode: string, mpNitro: 'tank'|'endless'|null = null) -> boolean`
  - `fullTank() -> { level: 1, locked: false }`
  - `stepTank(tank, held: boolean, dt: number) -> { tank, boost: boolean }`. This is pure and returns a new tank.
  - `addKnockBonus(tank, knocks: number) -> tank`
  - `knockDelta(prev: number, now: number) -> number`. This is the number of new knocks: `max(0, now - prev)`, and 0 when `now < prev` (a reset).

- [ ] **Step 1: Write the failing tests**

```js
// #657: the nitro tank. Pure module, so node --test can import it without a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NITRO, LIMITED_MODES, NITRO_MODES, NITRO_STORE, nitroModeFrom, nitroLimited, fullTank, stepTank, addKnockBonus, knockDelta } from '../nitro.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test('NITRO_table_values', () => {
  assert.deepEqual(NITRO, { drain: 0.25, refill: 0.04, rearm: 0.2, knockBonus: 0.2 });
  assert.deepEqual(LIMITED_MODES, ['trial', 'blitz', 'track']);
  assert.deepEqual(NITRO_MODES, ['tank', 'endless']);
  assert.equal(NITRO_STORE, 'mm.mpNitro');
});

test('nitroLimited_singlePlayer_onlyRaceModes', () => {
  for (const m of ['trial', 'blitz', 'track']) assert.equal(nitroLimited(m), true);
  for (const m of ['cruise', 'hunt', 'delivery', 'tutorial', 'future', 'view']) assert.equal(nitroLimited(m), false);
});

test('nitroLimited_multiplayer_hostChoiceWinsOverMode', () => {
  assert.equal(nitroLimited('cruise', 'tank'), true);
  assert.equal(nitroLimited('trial', 'endless'), false);
});

test('nitroModeFrom_unknown_defaultsToTank', () => {
  assert.equal(nitroModeFrom('endless'), 'endless');
  assert.equal(nitroModeFrom('tank'), 'tank');
  for (const v of [undefined, null, 'turbo', 1]) assert.equal(nitroModeFrom(v), 'tank');
});

test('stepTank_held_drainsAndBoosts', () => {
  const r = stepTank(fullTank(), true, 1);
  assert.equal(r.boost, true); near(r.tank.level, 0.75); assert.equal(r.tank.locked, false);
});

test('stepTank_fullTank_lastsFourSeconds', () => {
  let t = fullTank(), boosted = 0;
  for (let i = 0; i < 600; i++) { const r = stepTank(t, true, 0.01); t = r.tank; if (r.boost) boosted += 0.01; }
  assert.ok(boosted > 3.95 && boosted < 4.05, String(boosted));
  assert.equal(t.locked, true);
});

test('stepTank_heldWhileLocked_noBoostAndRefills', () => {
  const r = stepTank({ level: 0, locked: true }, true, 1);
  assert.equal(r.boost, false); near(r.tank.level, 0.04); assert.equal(r.tank.locked, true);
});

test('stepTank_reachesRearm_unlocks', () => {
  let t = { level: 0, locked: true };
  for (let i = 0; i < 500; i++) t = stepTank(t, false, 0.01).tank;   // 5 s
  assert.equal(t.locked, false); assert.ok(t.level >= NITRO.rearm - 1e-9);
});

test('stepTank_released_refillsAndClampsAtOne', () => {
  near(stepTank({ level: 0.5, locked: false }, false, 1).tank.level, 0.54);
  assert.equal(stepTank({ level: 0.99, locked: false }, false, 1).tank.level, 1);
});

test('stepTank_doesNotMutateInput', () => {
  const t = fullTank(); stepTank(t, true, 1); assert.deepEqual(t, { level: 1, locked: false });
});

test('addKnockBonus_addsPerKnock_clampsAndUnlocks', () => {
  const r = addKnockBonus({ level: 0, locked: true }, 1);
  near(r.level, 0.2); assert.equal(r.locked, false);
  assert.equal(addKnockBonus({ level: 0.9, locked: false }, 3).level, 1);
});

test('knockDelta_countReset_noBonus', () => {
  assert.equal(knockDelta(3, 5), 2);
  assert.equal(knockDelta(5, 0), 0);
  assert.equal(knockDelta(4, 4), 0);
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `node --test tests/nitro.test.mjs`
Expected: FAIL, `Cannot find module '../nitro.js'`

- [ ] **Step 3: Implement `nitro.js`**

These are the exports from the Interfaces block. `stepTank` works like this. Set `boost = held && !tank.locked && tank.level > 0`. While boosting, the level drops by `drain·dt`, floored at 0, and `locked` turns on when it reaches 0. Otherwise the level rises by `refill·dt`, capped at 1, and `locked` stays on until `level >= rearm`. `addKnockBonus` uses the same unlock rule. Start the file with a header comment that references #657.

- [ ] **Step 4: Run the tests and watch them pass**

Run: `node --test tests/nitro.test.mjs`
Expected: PASS, every test

- [ ] **Step 5: Commit**

```bash
git add nitro.js tests/nitro.test.mjs
git commit -m "feat(nitro): pure tank module for limited nitro (#657)"
```

---

### Task 2: `nitro` on the wire (`lobby` + `start`)

**Files:**
- Modify: `netcodec.js:205-216` (`parseStart`), `netcodec.js:318-326` (`parseLobby`)
- Modify: `netrace.js:68-73` (`lobbyMessage`)
- Test: `tests/netcodec.test.mjs`, `tests/netrace.test.mjs`

**Interfaces:**
- Consumes: `NITRO_MODES` from `nitro.js` (Task 1)
- Produces:
  - `lobbyMessage(lobby, you, course = 'turn', nitro = 'tank')`. The result has a `nitro` field.
  - The parsed `lobby` and `start` (both `cruise` and `race`) messages carry `nitro` **only when** the raw message had a valid one. An invalid one makes the whole message `null`.

- [ ] **Step 1: Write the failing tests** (append; reuse each file's existing `P` helper / imports)

```js
// tests/netcodec.test.mjs
const L = { type: 'lobby', you: 0, region: 'hochrhein', cls: 'B', players: [{ id: 0, name: 'A', car: null, paint: null, ready: false }] };
test('parseLobby_nitro_validAbsentAndInvalid', () => {
  assert.equal(P({ ...L, nitro: 'endless' }).nitro, 'endless');
  assert.equal(P({ ...L, nitro: 'tank' }).nitro, 'tank');
  assert.equal('nitro' in P(L), false);
  for (const bad of ['turbo', 1, null]) assert.equal(P({ ...L, nitro: bad }), null);
});
test('parseStart_nitro_cruiseAndRace', () => {
  assert.deepEqual(P({ type: 'start', mode: 'cruise', nitro: 'endless' }), { type: 'start', mode: 'cruise', nitro: 'endless' });
  assert.deepEqual(P({ type: 'start', mode: 'race', t0: 5000, now: 1000, course: 2, nitro: 'tank' }), { type: 'start', mode: 'race', t0: 5000, now: 1000, course: 2, nitro: 'tank' });
  assert.equal(P({ type: 'start', mode: 'cruise', nitro: 'turbo' }), null);
  assert.equal(P({ type: 'start', mode: 'race', t0: 5000, now: 1000, course: 2, nitro: 7 }), null);
});
test('parseStart_nitro_absent_stillValid', () => {
  assert.deepEqual(P({ type: 'start', mode: 'cruise' }), { type: 'start', mode: 'cruise' });
});

// tests/netrace.test.mjs
test('lobbyMessage_nitro_defaultTankAndPassedThrough', () => {
  const lobby = createLobby('hochrhein', 'Host');
  assert.equal(lobbyMessage(lobby, 0).nitro, 'tank');
  assert.equal(lobbyMessage(lobby, 0, 'turn', 'endless').nitro, 'endless');
});
```

- [ ] **Step 2: Run and watch them fail**

Run: `node --test tests/netcodec.test.mjs tests/netrace.test.mjs`
Expected: FAIL on the four new tests only

- [ ] **Step 3: Implement**

Add a helper in `netcodec.js`: `nitroField(m)`. It returns `{}` when `m.nitro === undefined`, `{ nitro: m.nitro }` when the value is in `NITRO_MODES`, and `null` otherwise. Use it in `parseLobby` and in both branches of `parseStart` (reject the message on `null`, spread it otherwise). Add the `nitro` parameter to `lobbyMessage`.

- [ ] **Step 4: Run all the node tests**

Run: `node --test tests/*.test.mjs`
Expected: PASS (the existing course/start tests unchanged)

- [ ] **Step 5: Commit**

```bash
git add netcodec.js netrace.js tests/netcodec.test.mjs tests/netrace.test.mjs
git commit -m "feat(net): carry the host's nitro mode in lobby and start (#657)"
```

---

### Task 3: Single-player tank in the car, HUD bar, knock bonus

**Files:**
- Modify: `game.js` (the imports near line 59, the knock deps `game.js:2162`, `stepCar` `game.js:6032-6035`, `startRace` `game.js:6231`, `hud()` `game.js:8785`, and the debug hooks near `game.js:6011`)
- Modify: `index.html` (a `#nitrorow` in the `#tl` plate after `#knockrow` at line 562, plus CSS)
- Modify: `strings.js` (`nitroLabel` en ~411 / de ~1373)
- Test: `tests/test_nitro_tank.py` (new, Playwright, pattern of `tests/test_blitz.py`)

**Interfaces:**
- Consumes: `NITRO`, `nitroLimited`, `fullTank`, `stepTank`, `addKnockBonus`, `knockDelta` (Task 1)
- Produces (Task 4 relies on these):
  - `NET.nitro`: `null` outside a session, `'tank'|'endless'` inside one. Add it to the `NET` state with `null`.
  - `const nitroOn = () => nitroLimited(R.mode, NET.session ? NET.nitro : null)`
  - `const NITRO_S = { tank: fullTank(), knocks: 0 }`
  - The debug hook `window.__mm.nitroTank = () => ({ on: nitroOn(), level: NITRO_S.tank.level, locked: NITRO_S.tank.locked, shown: !$('nitrorow').hidden })`
  - The debug hook `window.__mm.setNitroLevel = (l) => { NITRO_S.tank = { level: l, locked: l <= 0 }; }`. It is for tests only.

- [ ] **Step 1: Write the failing Playwright test** `tests/test_nitro_tank.py`

Copy `open_page` from `tests/test_blitz.py` (same ARGS and routes, READY waits for `window.__mm.nitroTank`). Tests:

```python
def tank(page): return page.evaluate("() => window.__mm.nitroTank()")

def test_trial_has_a_tank_that_drains_with_n_and_shows_in_the_hud(server):
    # click #startbtn, wait for the overlay to hide
    t = tank(page); assert t["on"] is True and t["level"] == 1 and t["shown"] is True
    # hold N for ~1.5 s of sim: page.keyboard.down("KeyN"); wait_for_function("() => window.__mm.nitroTank().level < 0.9"); keyboard.up
    assert tank(page)["level"] < 0.9
    assert errors == []

def test_empty_tank_gives_no_nitro_flag_but_still_drives(server):
    # start trial, setNitroLevel(0), hold N for ~1 s
    # window.__mm.drive().nitro == 0 while held, and window.__mm.drive().gas == 1
    # tank level > 0 afterwards (it refilled while held and locked)

def test_restart_refills_the_tank(server):
    # start trial, setNitroLevel(0.1), call window.__mm.restart?.() or press the pause→restart button (#pauserestart)
    assert tank(page)["level"] == 1

def test_cruise_has_no_tank_and_no_bar(server):
    # click #cruisebtn
    t = tank(page); assert t["on"] is False and t["shown"] is False

def test_knocking_a_prop_tops_up_the_tank(server):
    # start trial, setNitroLevel(0.1), window.__mm.knockHit() (game.js:2163, the local knock path)
    # skip (pytest.skip) when knockHit returns null (no props in the hand layout)
    assert abs(tank(page)["level"] - 0.3) < 0.05
```

Use the restart route the existing tests use. Find it with `grep -n "pauserestart\|restartRace" tests/*.py`.

- [ ] **Step 2: Run it and watch it fail**

Run: `python3 -m pytest tests/test_nitro_tank.py -x -q` (foreground, timeout ≥ 10 min)
Expected: FAIL, `window.__mm.nitroTank` is undefined (READY timeout). Shorten READY's wait while you iterate if needed.

- [ ] **Step 3: Implement in game.js**

- Import from `./nitro.js` next to the `blitz.js` import.
- `stepCar`: keep `nitro` (the key) as is, because it still feeds `gas`. Replace `P.nitro = nitro || (SURP.turbo > 0 && gas) ? 1 : 0` with a gated `nb`. When `nitroOn()`, set `const r = stepTank(NITRO_S.tank, !!nitro, dt); NITRO_S.tank = r.tank; nb = r.boost ? 1 : 0`, otherwise `nb = nitro`. Then `P.nitro = nb || (SURP.turbo > 0 && gas) ? 1 : 0`. The tank also steps when N is not held, so it refills. Put it in a small helper `nitroBoost(held, dt)` so the long line only gains one call.
- `startRace`: `NITRO_S.tank = fullTank();` next to `P.dmg = 0`.
- Knock deps `onCount: (n) => { … existing …; const d = knockDelta(NITRO_S.knocks, n); NITRO_S.knocks = n; if (d && nitroOn()) NITRO_S.tank = addKnockBonus(NITRO_S.tank, d); }`.
- `hud(dt)`: `$('nitrorow').hidden = !nitroOn()`. When shown, set `$('nitrofill').style.width = level·100 + '%'` and toggle the class `low` on `#nitrorow` while `locked`.
- The debug hooks from the Interfaces block.

- [ ] **Step 4: Markup, CSS, strings**

`index.html`, after `#knockrow`:

```html
<div class="cps" id="nitrorow" hidden><span data-i18n="nitroLabel">Nitro</span> <span class="nitrobar"><span id="nitrofill"></span></span></div>
```

The CSS goes with the other `#tl` rules. `.nitrobar` is an inline-block about 90×10 px with a dark border. `#nitrofill` is a block filled with `var(--sun)`. `#nitrorow.low #nitrofill` is dimmed or red. `#nitrorow[hidden]{display:none}` is needed because `.cps` sets display.
`strings.js`: `nitroLabel: 'Nitro'` in both en and de.

- [ ] **Step 5: Run the node and Playwright tests**

Run: `node --test tests/*.test.mjs && python3 -m pytest tests/test_nitro_tank.py tests/test_blitz.py -q` (foreground)
Expected: PASS. `test_blitz.py` stays green, so Blitz is unaffected apart from the bar.

- [ ] **Step 6: Commit**

```bash
git add game.js index.html strings.js tests/test_nitro_tank.py
git commit -m "feat(nitro): limited nitro tank in time trial and Blitz (#657)"
```

---

### Task 4: Lobby option — tank or unlimited

**Files:**
- Modify: `index.html` (a `#mpnitrorow` after `#mpcoursetext` at line 1045, and CSS rules extended with `#mpnitrobtns` next to `#mpcoursebtns` at lines 494-497)
- Modify: `game.js`: `renderLobby` (`game.js:7149-7151` pattern), a new click handler next to `game.js:7772`, `lobbyMessage` calls (`game.js:7069`, `7076`), the `start` broadcasts (`game.js:7698`, `7779`, `7783`), guest `start` handling (`game.js:7097`), `netStartSession` (`game.js:7351`) and `netEndSession`
- Modify: `strings.js` (`mpNitroLabel`, `mpNitroTank`, `mpNitroEndless`, `mpNitroIs`, both languages)
- Test: `tests/test_multiplayer_lobby_nitro.py` (new, a copy of the `tests/test_multiplayer_lobby_course.py` setup)

**Interfaces:**
- Consumes: `NITRO_STORE`, `nitroModeFrom` (Task 1). `lobbyMessage(…, nitro)` and the parsed `nitro` fields (Task 2). `NET.nitro`, `nitroOn`, `window.__mm.nitroTank` (Task 3).
- Produces: `const nitroMode = () => { try { return nitroModeFrom(localStorage.getItem(NITRO_STORE)); } catch (e) { return 'tank'; } }`. `netStartSession(mode = 'cruise', t0 = null, course = null, nitro = 'tank')`.

- [ ] **Step 1: Write the failing Playwright test**

Reuse `connect` from `test_multiplayer_lobby.py`, as the course test does:

```python
def test_host_picks_nitro_mode_and_guest_sees_it(server):
    # host + guest connected (connect(...)), lobby open on both
    assert host.locator("#mpnitrobtns button[aria-pressed=true]").get_attribute("data-nitro") == "tank"
    assert guest.locator("#mpnitrobtns button").count() == 0
    guest.wait_for_function("() => document.querySelector('#mpnitrotext').textContent.includes('tank')")
    host.locator("#mpnitrobtns button[data-nitro=endless]").click()
    guest.wait_for_function("() => document.querySelector('#mpnitrotext').textContent.includes('unlimited')")

def test_shared_cruise_uses_the_host_choice(server):
    # default: both ready, host clicks #mpgo -> on both pages window.__mm.nitroTank().on is True (shared cruise, tank)
    # back to the lobby / new pair with 'endless' picked first -> nitroTank().on is False on both
```

Use the course test's own steps for car pick, ready and go.

- [ ] **Step 2: Run it and watch it fail**

Run: `python3 -m pytest tests/test_multiplayer_lobby_nitro.py -x -q` (foreground)
Expected: FAIL, `#mpnitrobtns` not found

- [ ] **Step 3: Implement**

- Markup, after `#mpcoursetext`:

```html
<div id="mpnitrorow" class="mp-class">
  <span class="mp-label" data-i18n="mpNitroLabel">Nitro</span>
  <span id="mpnitrobtns"></span>
</div>
<p id="mpnitrotext" class="mp-hint"></p>
```

- `renderLobby`: `const nitro = host ? nitroMode() : nitroModeFrom(lobby.nitro)`. The host gets the buttons `['tank','endless']` with `data-nitro` and `aria-pressed` and the labels `mpNitroTank` / `mpNitroEndless`. Guests get `#mpnitrotext = tr('mpNitroIs', nitro)`. The host's `#mpnitrorow` is shown and the guest's is hidden, like the course row.
- Click handler on `#mpnitrobtns`. It is host-only, stores `nitroModeFrom(b.dataset.nitro)` under `NITRO_STORE`, then calls `renderLobby(); netHostBroadcast();`.
- Both `lobbyMessage(…, courseMode())` calls get `nitroMode()` as the 4th argument.
- Every host `start` broadcast adds `nitro: nitroMode()`. The host's own `netStartSession(...)` call passes `nitroMode()`.
- The guest's `start` handling passes `msg.nitro` as the 4th argument.
- `netStartSession`: `NET.nitro = nitroModeFrom(nitro)` **before** `startRace(...)`, so that the full tank and the first `nitroOn()` already see it. `netEndSession` sets `NET.nitro = null`.
- Strings, en: `mpNitroLabel: 'Nitro'`, `mpNitroTank: 'Tank'`, `mpNitroEndless: 'Unlimited'`, `mpNitroIs: (m) => \`Nitro: ${m === 'endless' ? 'unlimited' : 'tank'}\``. Strings, de: `mpNitroLabel: 'Nitro'`, `mpNitroTank: 'Tank'`, `mpNitroEndless: 'Unendlich'`, `mpNitroIs: (m) => \`Nitro: ${m === 'endless' ? 'unendlich' : 'Tank'}\``.

- [ ] **Step 4: Run the tests**

Run: `node --test tests/*.test.mjs && python3 -m pytest tests/test_multiplayer_lobby_nitro.py tests/test_multiplayer_lobby_course.py tests/test_nitro_tank.py -q` (foreground)
Expected: PASS

- [ ] **Step 5: Changelog + commit**

Add an entry under `## [Unreleased]` → `### Added` in `CHANGELOG.md`, newest first, timestamped with `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `YYYY-MM-DD HH:MM` In time trial and Blitz the **nitro** (<kbd>N</kbd>) now comes from a **tank** that refills slowly, and faster when you knock things over; in multiplayer the host picks **tank or unlimited** in the lobby.
```

```bash
git add game.js index.html strings.js CHANGELOG.md tests/test_multiplayer_lobby_nitro.py
git commit -m "feat(nitro): host picks tank or unlimited nitro in the lobby (#657)"
```
