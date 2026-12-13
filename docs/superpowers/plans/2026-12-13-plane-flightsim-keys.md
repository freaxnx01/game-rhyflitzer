# Flight-sim keys for the Super Cub — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In the plane (Super Cub and Venom), ↓/S pull the nose up, ↑/W push it down, Space opens the throttle and Alt takes it back, without Alt ever reaching the browser.

**Architecture:** Key mapping change in the pure `planeInput` (`plane.js`), a new pure `planeAltKey(e, flying)` guard called from the keydown/keyup handlers in `game.js`, the `plane` context entries in `controls.js`, strings in `strings.js`, one F1 row in `index.html`, and the Playwright tests' held-key lists.

**Tech Stack:** Vanilla ES modules, `node --test` unit tests, Playwright (Python) browser tests.

**Spec:** `docs/superpowers/specs/2026-12-13-plane-flightsim-keys-design.md`

## Global Constraints

- Mapping: ↓ / S = pitch +1 (nose up), ↑ / W = pitch −1 (nose down), Space = throttle +1, AltLeft / AltRight = throttle −1, A/← D/→ bank unchanged. Shift is no longer a plane key.
- Touch input (`touch.g`, `touch.b`, `touch.x`, `touch.y`) is unchanged.
- No flight constant in `PLANE` changes. Helicopter keys unchanged.
- The Alt guard is active only while `PLANE.on`.
- Every new string exists in `en` and `de` (`tests/strings.test.mjs` "same keys" test).
- If #1939 (loops/rolls) has landed, `planeInput` returns a `roll` field and its tests have Q cases: keep both; only the throttle/pitch key lists change.

## Review Focus

- Alt held while pressing ← or → (Alt+Left = browser back): the keydown must be `preventDefault`ed, including auto-repeats — covered by `planeAltKey` test case `altKey: true` with `ArrowLeft`, and by the call sitting before `if (e.repeat) return`.
- Alt released alone (Firefox/Edge menu bar opens on keyup): keyup of `AltLeft` must be swallowed — covered by the keyup wiring in Task 3 and the `AltLeft` test case.
- Alt outside the plane (on foot, in the car): must stay untouched — test case `flying = false`.
- Holding Alt at idle on the runway brakes (old S behaviour) — covered by `planeInput` Alt → `throttle: -1` plus the existing `stepGround` braking rule; the roads test (Task 6) brakes with `AltLeft`.
- Space and ↓ together on the runway: full throttle plus pull gives a lift-off from `vRotate` — covered by the Venom test's `["Space", "KeyS"]` take-off in Task 6.

---

### Task 1: New key mapping in `planeInput`

**Files:** `plane.js`, `tests/plane.test.mjs`

**Interfaces:**
- Produces: `planeInput(keys, touch) -> { throttle, bank, pitch }` (plus `roll` if #1939 landed), same shape as today.

- [ ] **Step 1: Write the failing test** — replace the test at `tests/plane.test.mjs:26` (`planeInput: W/S throttle, …`) with:

```js
test('planeInput (#1955): Space/Alt throttle, ↓/S nose up, ↑/W nose down, A/D bank, touch unchanged, all clamped', () => {
  assert.deepEqual(planeInput({}, {}), IDLE);
  assert.deepEqual(planeInput({ Space: true, KeyD: true, ArrowDown: true }, {}), { throttle: 1, bank: 1, pitch: 1 });
  assert.deepEqual(planeInput({ AltLeft: true, ArrowLeft: true, ArrowUp: true }, {}), { throttle: -1, bank: -1, pitch: -1 });
  assert.equal(planeInput({ AltRight: true }, {}).throttle, -1);
  assert.equal(planeInput({ KeyS: true }, {}).pitch, 1);
  assert.equal(planeInput({ KeyW: true }, {}).pitch, -1);
  assert.equal(planeInput({ KeyW: true, KeyS: true }, {}).throttle, 0);   // W/S no longer touch the throttle
  assert.equal(planeInput({ ShiftLeft: true }, {}).pitch, 0);              // Shift is no plane key any more
  assert.equal(planeInput({ Space: true, AltLeft: true }, {}).throttle, 0);
  assert.deepEqual(planeInput({}, { g: 1, x: -0.5, y: 0.25 }), { throttle: 1, bank: -0.5, pitch: 0.25 });
  assert.deepEqual(planeInput({}, { b: 1, x: 0, y: -1 }), { throttle: -1, bank: 0, pitch: -1 });
  assert.equal(planeInput({ KeyD: true }, { x: 1 }).bank, 1);
  assert.equal(planeInput({ ArrowDown: true }, { y: 1 }).pitch, 1);
});
```

(If #1939 landed, every expected object gains `roll: 0`, as its IDLE/FULL already do.)

- [ ] **Step 2: Run** `node --test tests/plane.test.mjs` — expect the new `planeInput` test to FAIL.
- [ ] **Step 3: Implement** in `plane.js:34-40`: throttle = `axis(held(keys, ['Space']) || touch.g, held(keys, ['AltLeft', 'AltRight']) || touch.b)`, pitch = `axis(held(keys, ['KeyS', 'ArrowDown']), held(keys, ['KeyW', 'ArrowUp'])) + (touch.y || 0)`, bank unchanged. Update the comment above it with `#1955` and the new mapping.
- [ ] **Step 4: Run** `node --test tests/plane.test.mjs` — expect PASS (all existing flight tests unchanged).
- [ ] **Step 5: Commit** `feat(plane): flight-sim keys — arrows pitch, Space/Alt throttle (#1955)`

### Task 2: Pure Alt guard `planeAltKey`

**Files:** `plane.js`, `tests/plane.test.mjs`

**Interfaces:**
- Produces: `export const ALT_KEYS = ['AltLeft', 'AltRight']` and `export function planeAltKey(e, flying) -> boolean` in `plane.js` — `true` means "preventDefault this keydown/keyup". `e` is `{ code, altKey }`.

- [ ] **Step 1: Write the failing test** (add `planeAltKey`, `ALT_KEYS` to the import):

```js
test('planeAltKey (#1955): in the plane Alt and every Alt combo are swallowed, outside it nothing', () => {
  const ev = (code, altKey = false) => ({ code, altKey });
  assert.deepEqual(ALT_KEYS, ['AltLeft', 'AltRight']);
  assert.equal(planeAltKey(ev('AltLeft'), true), true);          // keyup of a lone Alt: altKey is false there
  assert.equal(planeAltKey(ev('AltRight', true), true), true);
  assert.equal(planeAltKey(ev('ArrowLeft', true), true), true);  // Alt+← would be history back
  assert.equal(planeAltKey(ev('KeyD', true), true), true);       // Alt+D would focus the address bar
  assert.equal(planeAltKey(ev('ArrowLeft'), true), false);
  assert.equal(planeAltKey(ev('Space'), true), false);
  assert.equal(planeAltKey(ev('AltLeft', true), false), false);  // on foot / in the car Alt stays the browser's
  assert.equal(planeAltKey(ev('ArrowLeft', true), false), false);
});
```

- [ ] **Step 2: Run** `node --test tests/plane.test.mjs` — expect FAIL (`planeAltKey` not exported).
- [ ] **Step 3: Implement** `planeAltKey` next to `planeKeyAction` (`plane.js:~181`): `flying && (ALT_KEYS.includes(e.code) || e.altKey === true)`, with a one-line comment (#1955: Firefox/Edge open the menu bar on a lone Alt keyup; Alt+←/→ go back/forward, Alt+D focuses the address bar).
- [ ] **Step 4: Run** `node --test tests/plane.test.mjs` — expect PASS.
- [ ] **Step 5: Commit** `feat(plane): swallow Alt and Alt combos while flying (#1955)`

### Task 3: Wire the Alt guard into the key handlers

**Files:** `game.js`

**Interfaces:**
- Consumes: `planeAltKey(e, flying)` from Task 2.

- [ ] **Step 1:** Add `planeAltKey` to the `./plane.js` import at `game.js:17`.
- [ ] **Step 2:** In the keydown handler (`game.js:4727`), right after `if (SETTINGS.on) { settingsKey(e); return; }` and before `if (liftPadKey(e)) return;`, insert `if (planeAltKey(e, PLANE.on)) e.preventDefault();   /* #1955: Alt is the plane's throttle -- never the browser's menu or an Alt shortcut; before the repeat return, so held keys are covered too */`. It must **not** return: the key still reaches `keys[e.code]`.
- [ ] **Step 3:** In the keyup handler on the same line, change it to `addEventListener('keyup', e => { keys[e.code] = false; if (planeAltKey(e, PLANE.on)) e.preventDefault(); if (CARSEL.on) carselKeyUp(e); });`.
- [ ] **Step 4: Run** `node --test tests/` — expect all PASS.
- [ ] **Step 5: Commit** `feat(plane): Alt never reaches the browser while flying (#1955)`

### Task 4: Key bar / command entries

**Files:** `controls.js`, `tests/controls.test.mjs`, `strings.js`, `tests/strings.test.mjs`

**Interfaces:**
- Produces: `plane` context actions `throttleUp` (`['Space']`, cap `Space`, label `barThrottleUp`), `throttleDown` (`['AltLeft', 'AltRight']`, cap `Alt`, label `barThrottleDown`), `pullUp` (`['ArrowDown', 'KeyS']`, cap `↓`, label `barPullUp`), `pushDown` (`['ArrowUp', 'KeyW']`, cap `↑`, label `barPushDown`); `bank` unchanged. All four `hold: true, core: true`. The `throttle` action and the `barThrottle` string are removed.

- [ ] **Step 1: Write the failing tests.** In `tests/controls.test.mjs:243` replace the `throttle` / `pullUp` / `pushDown` assertions with:

```js
  assert.equal(by('throttle'), undefined);
  assert.deepEqual(by('throttleUp').keys, ['Space']);
  assert.deepEqual(by('throttleDown').keys, ['AltLeft', 'AltRight']);
  assert.deepEqual(by('pullUp').keys.slice().sort(), ['ArrowDown', 'KeyS']);
  assert.deepEqual(by('pushDown').keys.slice().sort(), ['ArrowUp', 'KeyW']);
  for (const a of ['throttleUp', 'throttleDown', 'pullUp', 'pushDown']) assert.equal(by(a).core, true, a);
  assert.equal(by('throttleDown').cap, 'Alt');
  assert.equal(actionFor('plane', 'ShiftLeft'), null);   // #1955: Shift is no plane key any more
```

In `tests/strings.test.mjs:399` replace `'barThrottle'` with `'barThrottleUp', 'barThrottleDown'`.

- [ ] **Step 2: Run** `node --test tests/controls.test.mjs tests/strings.test.mjs` — expect FAIL.
- [ ] **Step 3: Implement** the four entries in `controls.js:70-72` (update the `#1430` comment above with the new mapping, `#1955`). In `strings.js:487` (en) / `:1573` (de) replace `barThrottle` with `barThrottleUp: 'more throttle'`, `barThrottleDown: 'less throttle'` / `barThrottleUp: 'Gas geben'`, `barThrottleDown: 'Gas weg'`.
- [ ] **Step 4: Run** `node --test tests/` — expect PASS (including `conflicts()` having no plane entry).
- [ ] **Step 5: Commit** `feat(plane): key bar shows ↓ ↑ Space Alt (#1955)`

### Task 5: Boarding hints and F1 row

**Files:** `strings.js`, `index.html`, `tests/strings.test.mjs`

**Interfaces:**
- Produces: string key `keyPlane` (en/de); `planeIn` and `jetIn` reworded.

- [ ] **Step 1: Write the failing test** in `tests/strings.test.mjs` (next to the plane strings test):

```js
test('plane hints name the flight-sim keys (#1955)', () => {
  for (const l of ['en', 'de']) {
    assert.ok(STRINGS[l].keyPlane.includes('Alt'), `${l} keyPlane`);
    for (const k of ['planeIn', 'jetIn']) assert.ok(STRINGS[l][k].includes('Space') || STRINGS[l][k].includes('Leertaste'), `${l} ${k}`);
    for (const k of ['planeIn', 'jetIn']) assert.ok(STRINGS[l][k].includes('↓'), `${l} ${k}`);
  }
});
```

- [ ] **Step 2: Run** `node --test tests/strings.test.mjs` — expect FAIL.
- [ ] **Step 3: Implement** the strings (exact copy):
  - en `planeIn`: `'Space opens the throttle, ↓ lifts her off from 65 km/h'`; de: `'Leertaste gibt Gas, mit ↓ hebt sie ab 65 km/h ab'`
  - en `jetIn`: `'Space opens the throttle, ↓ lifts her off from 140 km/h, N lights the afterburner'`; de: `'Leertaste gibt Schub, ↓ hebt ab 140 km/h ab, N zündet den Nachbrenner'`
  - en `keyPlane`: `'in the plane (E at Schupfart): ↓ · S nose up, ↑ · W nose down, ← → · A D turn, Space more throttle, Alt less throttle (at idle: brake), N nitro, R back to the stand, E get out'`
  - de `keyPlane`: `'im Flugzeug (E in Schupfart): ↓ · S Nase hoch, ↑ · W Nase runter, ← → · A D kurven, Leertaste Gas geben, Alt Gas weg (im Leerlauf: bremsen), N Nitro, R zurück zum Stand, E aussteigen'`
  
  In `index.html`, after the `keyTrain` row (~l.692) add `<kbd data-cmd="none">↓ ↑ · Space · Alt</kbd><span data-i18n="keyPlane">` + the en text + `</span>`.
- [ ] **Step 4: Run** `node --test tests/` — expect PASS.
- [ ] **Step 5: Commit** `feat(plane): hints and F1 list show the flight-sim keys (#1955)`

### Task 6: Playwright tests hold the new keys

**Files:** `tests/test_plane.py`, `tests/test_plane_roads.py`, `tests/test_venom_flight.py`

- [ ] **Step 1:** Replace held-key lists where they mean throttle/pitch: `"KeyW"` (throttle) → `"Space"` in `tests/test_plane.py:112,168,351,394,396,399`, `tests/test_plane_roads.py:201`, `tests/test_venom_flight.py:65,104,107,108,122`; `"KeyS"` (brake) → `"AltLeft"` in `tests/test_plane_roads.py:200`; `["KeyW", "Space"]` → `["Space", "KeyS"]` and its comment in `tests/test_venom_flight.py:99-100`. Leave `Shift+KeyC` (camera) alone. Grep `tests/test_*.py` for any other `planeSim`/`plane_sim` hold list and convert the same way.
- [ ] **Step 2: Commit and push the branch** (before the slow run).
- [ ] **Step 3: Run in the foreground** (no background): `pytest tests/test_plane.py tests/test_plane_roads.py tests/test_venom_flight.py -x` — expect PASS.
- [ ] **Step 4: Commit** any fix: `test(plane): drive the plane with the flight-sim keys (#1955)`

### Task 7: Changelog

**Files:** `CHANGELOG.md`

- [ ] **Step 1:** Under `## [Unreleased]` → `### Changed` (create the section if missing), newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<timestamp>` Das **Flugzeug** fliegt sich jetzt wie im **Flugsimulator**: <kbd>↓</kbd> zieht die Nase hoch, <kbd>↑</kbd> drückt sie runter, <kbd>Leertaste</kbd> gibt Gas, <kbd>Alt</kbd> nimmt es weg. Gilt für die Super Cub und die Venom.
  - en: The **plane** now flies like in a **flight simulator**: <kbd>↓</kbd> pulls the nose up, <kbd>↑</kbd> pushes it down, <kbd>Space</kbd> opens the throttle, <kbd>Alt</kbd> takes it back. For the Super Cub and the Venom.
```

- [ ] **Step 2: Commit** `docs(changelog): flight-sim plane keys (#1955)`

### Task 8: Verification

**Files:** none (verification only)

- [ ] **Step 1: Run** `node --test tests/` — expect all PASS.
- [ ] **Step 2:** In a real browser (Playwright, foreground): board the Cub, hold Space 10 s and ↓ — the plane lifts off; press and release Alt alone — `document.activeElement` stays the page and the HUD throttle drops; press Alt+ArrowLeft — `location.href` unchanged.
