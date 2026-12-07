# On foot: back to the car (Q) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On foot, Q puts the walker beside the parked car's driver door, facing it, from anywhere on the same level; Z then gets in as usual.

**Architecture:** A pure helper `backToCarSpot` in `foot.js` picks the spot (unit-tested with `node --test`); `controls.js` lists the action for the key table and the phone ☰ menu; `game.js` applies it in a new `backToCar()` next to `getIn()`. Strings in `strings.js`, a help row in `index.html` (which the Ctrl+P command search reads).

**Tech Stack:** vanilla ES modules, three.js (game.js only), `node --test` unit tests, Playwright + pytest e2e tests.

**Spec:** `docs/superpowers/specs/2026-12-07-foot-back-to-car-design.md`

## Global Constraints

- Key: `KeyQ`, on foot outdoors **and** indoors. In the loco Q stays `switchLeft`; in the car Q stays unbound.
- Q moves only the walker, never the car.
- Same level only: `FOOT.car.level !== LEVELS.id` → toast `footBackOtherLevel`, nothing moves. Missing `level` = same level.
- No fade, no camera flight: hard cut, look snaps.
- Strings exactly (en / de):
  - `footTooFar`: `Walk back to the car to get in · Q takes you there` / `Geh zurück zum Auto, um einzusteigen · Q bringt Dich hin`
  - `footBack`: `Back at the car · Z gets in` / `Zurück beim Auto · Z steigt ein`
  - `footBackOtherLevel`: `The car is on another level` / `Das Auto ist auf einer anderen Ebene`
  - `menuBackToCar`: `Back to the car` / `Zurück zum Auto`
  - `keyFootBack`: `on foot: back to the car, from anywhere` / `zu Fuss: zurück zum Auto, von überall`
- German: `ss` not `ß`, capitalized `Dich`.
- Game code lives in `game.js`, not `index.html` (AGENT-NOTES.md). No new files besides tests' additions.
- Run Playwright tests in the foreground (CLAUDE.md "Tooling & Testing").

## Review Focus

1. **Q while hovering high up** — the walker must land on the ground by the car, hover off (pinned in Task 3's e2e test).
2. **Q with no free door spot** (car parked against walls) — gets straight in instead of doing nothing (Task 1 `null` test + Task 3 fallback to `getIn()`).
3. **Q pressed in the loco** — must still pick the left switch, not jump (Task 2 controls test; `trainKeyAction` runs only when `TRAIN.on`, and `FOOT.on` is false then).
4. **Q on a Ferris / cable ride or in the lift** — ignored like Z (Task 3 guards copy `pressZ`'s).
5. **Car on a bridge deck or in the hideout** — the walker lands on the deck / cave floor, not the terrain below: `groundH(x, z, FOOT.car.y + 1)` as `getOut` does (Task 3).

---

### Task 1: Pure helper and key mapping in `foot.js`

**Files:**
- Modify: `foot.js` (after `exitSpots`, ~line 100; `FOOT_BLOCKED` / `footKeyAction`, ~lines 113-120)
- Test: `tests/foot.test.mjs`

**Interfaces:**
- Produces: `backToCarSpot(car: {x,z,th}, size: {w,l}, isFree: (x,z)=>boolean, cfg = WALKER) -> {x, z, th} | null`
- Produces: `footKeyAction('KeyQ', indoors) === 'back'` for both `indoors` values.

- [ ] **Step 1: Write the failing tests** (add `backToCarSpot` to the import on line 3)

```js
// #584: Q -- the first free exit spot (driver's side first), facing the car
test('backToCarSpot_AllFree_DriverSideFacingTheCar', () => {
  const car = { x: 10, z: 5, th: 0 }, size = { w: 1.8, l: 4.2 };
  const s = backToCarSpot(car, size, () => true), first = exitSpots(car, size)[0];
  close(s.x, first.x, 1e-9); close(s.z, first.z, 1e-9);
  close(Math.cos(s.th), (car.x - s.x) / Math.hypot(car.x - s.x, car.z - s.z), 1e-9);
  close(Math.sin(s.th), (car.z - s.z) / Math.hypot(car.x - s.x, car.z - s.z), 1e-9);
});
test('backToCarSpot_DriverSideBlocked_TakesTheNext', () => {
  const car = { x: 0, z: 0, th: 1 }, size = { w: 1.8, l: 4.2 }, spots = exitSpots(car, size);
  const s = backToCarSpot(car, size, (x, z) => !(x === spots[0].x && z === spots[0].z));
  close(s.x, spots[1].x, 1e-9); close(s.z, spots[1].z, 1e-9);
});
test('backToCarSpot_AllBlocked_Null', () => {
  assert.equal(backToCarSpot({ x: 0, z: 0, th: 0 }, { w: 1.8, l: 4.2 }, () => false), null);
});
test('footKeyAction_KeyQ_BackToCar_OutdoorsAndIndoors', () => {
  assert.equal(footKeyAction('KeyQ', false), 'back');
  assert.equal(footKeyAction('KeyQ', true), 'back');
});
```

Deliberate requirement change (#584): remove `'KeyQ'` from the `'block'` lists in the three existing tests
`footKeyAction_FTogglesHover_CarKeysBlocked_RestPass` (line ~128), `footKeyAction_SignalKeys_BlockedOnFoot` (~141) and
`footKeyAction_OtherCarKeys_StayBlocked` (~145). Change nothing else in them.

Extend `footStrings_BothLanguages_SwissGerman`'s key list with `'footBack', 'footBackOtherLevel', 'keyFootBack'` and add:

```js
assert.match(translate('en', 'footTooFar'), /\bQ\b/); assert.match(translate('de', 'footTooFar'), /\bQ\b/);
```

(The strings themselves come in Task 2; this test stays red until then — run only the helper tests in Step 2/4.)

- [ ] **Step 2: Run to verify they fail**

Run: `node --test --test-name-pattern="backToCarSpot|KeyQ" tests/foot.test.mjs`
Expected: FAIL (`backToCarSpot` is not exported; `footKeyAction('KeyQ')` returns `'block'`).

- [ ] **Step 3: Implement**

In `foot.js`: drop `'KeyQ'` from `FOOT_BLOCKED`; in `footKeyAction`, `if (code === 'KeyQ') return 'back';` with a `// #584` comment.
Add `export function backToCarSpot(car, size, isFree, cfg = WALKER)`: first spot of `exitSpots(car, size, cfg)` with
`isFree(x, z)`, `th = Math.atan2(car.z - z, car.x - x)`; `null` if none.

- [ ] **Step 4: Run to verify they pass**

Run: `node --test --test-name-pattern="backToCarSpot|footKeyAction" tests/foot.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add foot.js tests/foot.test.mjs
git commit -m "feat(foot): Q picks the spot beside the parked car (#584)"
```

### Task 2: Controls table, strings, help row

**Files:**
- Modify: `controls.js` (WALK table, ~line 46-58)
- Modify: `strings.js` (en block near `footTooFar` ~line 280, `menuHover` ~439, `keyFoot` ~471; de block ~1244, ~1401, ~1433)
- Modify: `index.html` (after the `keyFoot` row, line ~620)
- Test: `tests/controls.test.mjs`, `tests/foot.test.mjs` (strings test from Task 1)

**Interfaces:**
- Consumes: nothing from Task 1 in code.
- Produces: `actionFor('foot'|'indoors', 'KeyQ') === 'backToCar'`; menu entry `{ cmd: 'KeyQ', label: 'menuBackToCar' }` in `menuEntries('foot'|'indoors')`; string keys `footBack`, `footBackOtherLevel`, `menuBackToCar`, `keyFootBack`.

- [ ] **Step 1: Write the failing test** (`tests/controls.test.mjs`, use the file's existing imports / `cmds` helper pattern)

```js
// #584: Q on foot jumps back to the car; it is in the phone's ☰ menu; the loco keeps Q as the left switch
test('actionFor_KeyQOnFoot_BackToCar_MenuEntry', () => {
  for (const c of ['foot', 'indoors']) {
    assert.equal(actionFor(c, 'KeyQ'), 'backToCar', c);
    assert.ok(menuEntries(c).some(m => m.cmd === 'KeyQ' && m.label === 'menuBackToCar'), c);
  }
  assert.equal(actionFor('train', 'KeyQ'), 'switchLeft');
  assert.equal(actionFor('car', 'KeyQ'), null);
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `node --test tests/controls.test.mjs tests/foot.test.mjs`
Expected: FAIL in the new controls test and in `footStrings_BothLanguages_SwissGerman`.

- [ ] **Step 3: Implement**

- `controls.js` WALK: `menu('backToCar', ['KeyQ'], 'menuBackToCar'),` after the `getIn` entry, `// #584` comment.
- `strings.js`: the five strings exactly as in Global Constraints (update `footTooFar`, add the other four next to their siblings).
- `index.html`: `<kbd data-cmd="KeyQ">Q</kbd><span data-i18n="keyFootBack">on foot: back to the car, from anywhere</span>` after the `keyFoot` row.

- [ ] **Step 4: Run the full unit suite**

Run: `node --test tests/*.test.mjs`
Expected: all PASS (watch `strings.test.mjs`, `editor-strings`, help-row tests for key-parity checks).

- [ ] **Step 5: Commit**

```bash
git add controls.js strings.js index.html tests/controls.test.mjs
git commit -m "feat(foot): Q back to the car in keys, menu, help and texts (#584)"
```

### Task 3: Game wiring, e2e test, changelog

**Files:**
- Modify: `game.js` — `getOut()` (~5296: `car0` gets `level: LEVELS.id`), new `backToCar()` after `getIn()` (~5307), keydown foot branch (~4486: `if (fa === 'back') backToCar();`), import `backToCarSpot` from `./foot.js`
- Modify: `CHANGELOG.md` (`[Unreleased]` → `### Added`, newest first)
- Test: `tests/test_on_foot.py`

**Interfaces:**
- Consumes: `backToCarSpot` (Task 1), `footKeyAction` → `'back'` (Task 1), strings `footBack`, `footBackOtherLevel` (Task 2).
- Produces: `function backToCar()` in `game.js` (no return value).

- [ ] **Step 1: Write the failing e2e test** (reuse `open_hand`, `foot`, `foot_sim`, `toast`, `press_z`, `ROAD`)

```python
def test_q_jumps_back_beside_the_car_and_z_gets_in(server):
    with sync_playwright() as p:
        b, page, errors = open_hand(p, server)
        x, z = ROAD
        page.evaluate(f"() => window.__mm.place({x}, {z}, 0)")
        page.wait_for_function(f"() => Math.abs(window.__mm.foot().carMesh.x - {x}) < 0.01", timeout=60000)
        press_z(page)
        page.keyboard.press("KeyF")                  # hover ...
        page.wait_for_timeout(100)
        foot_sim(page, 2, ["Space"])                 # ... up
        away = foot_sim(page, 3, ["KeyS"])           # and away
        page.keyboard.press("KeyQ")
        page.wait_for_timeout(200)
        back = foot(page)
        back_toast = toast(page)
        press_z(page)
        inside = foot(page)
        b.close()
    assert errors == []
    assert math.hypot(away["x"] - x, away["z"] - z) > 10, away
    assert back["on"] is True and back["hover"] is False, back
    assert 1.0 < math.hypot(back["x"] - x, back["z"] - z) < 3.0, back            # beside the car, within enterReach
    assert abs(back["y"] - back["ground"]) < 0.05, back                          # on the ground, not in the air
    assert math.cos(back["th"] - math.atan2(z - back["z"], x - back["x"])) > 0.99, back   # facing the car
    assert abs(back["carMesh"]["x"] - x) < 0.01, back                            # the car did not move
    assert "Z" in back_toast, back_toast
    assert inside["on"] is False and abs(inside["x"] - x) < 0.01 and abs(inside["z"] - z) < 0.01, inside
```

Also in `test_z_gets_out_and_back_in_next_to_the_car`, add: `assert "Q" in far["toast"], far`.

- [ ] **Step 2: Run to verify it fails**

Run (foreground, generous timeout): `python3 -m pytest tests/test_on_foot.py -k "q_jumps_back or z_gets_out" -x`
Expected: FAIL (Q does nothing; the walker stays away).

- [ ] **Step 3: Implement `backToCar()` in `game.js`**

Order: guards `LIFT_RIDE.busy`, `RIDE.s.phase !== 'idle'`, `cableRiding()` → return; `!FOOT.car` → return;
`FOOT.car.level !== undefined && FOOT.car.level !== LEVELS.id` → `toast(tr('footBackOtherLevel'))`, return;
`spot = backToCarSpot(FOOT.car, CAR_SIZE, (sx, sz) => footFree(sx, sz, FOOT.car.y))`; `!spot` → `getIn()`, return;
then `FOOT.hover = false; FOOT.vy = 0; FOOT.pitch = 0; FOOT.eye = FOOT.mv = FOOT.view = null;`
`P.x/P.z = spot; P.y = groundH(spot.x, spot.z, FOOT.car.y + 1); P.th = spot.th; P.vx = P.vz = P.vy = 0;`
`toast(tr('footBack'))`. Comment `// #584`. Add `level: LEVELS.id` to `car0` in `getOut()`. In the keydown foot branch add
`if (fa === 'back') backToCar();` next to the hover line (the existing `if (fa !== 'pass') { e.preventDefault(); return; }` then swallows it).

- [ ] **Step 4: Run tests**

Run: `python3 -m pytest tests/test_on_foot.py tests/test_controls.py tests/test_touch_controls.py` (foreground), then `node --test tests/*.test.mjs`.
Expected: all PASS, empty console (`errors == []`).

- [ ] **Step 5: Changelog and commit**

Add under `## [Unreleased]` → `### Added`, top, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:
`` - `YYYY-MM-DD HH:MM` On foot, <kbd>Q</kbd> takes you **back to your car** from anywhere: you land by the driver's door, and <kbd>Z</kbd> gets in. On a phone it is in the ☰ menu. ``

```bash
git add game.js tests/test_on_foot.py CHANGELOG.md
git commit -m "feat(foot): Q jumps the walker back beside the car (#584)"
```
