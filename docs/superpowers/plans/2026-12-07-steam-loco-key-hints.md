# Steam Loco Key Hints Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Walking up to the steam loco shows "Z · Board the steam loco" and a highlighted Z in the key bar; inside the loco the key bar lists W, S, Q, E, H, R, C, Z, F1 (#505).

**Architecture:** The key bar is driven by the pure controls table in `controls.js` (`barEntries`); train entries get `core` flags and caps, and a new pure `withLocoBoard(bar)` relabels and highlights the walker's Z entry. `game.js` feeds the existing `nearLoco()` into `stepKeybar` (signature + transform) and adds one branch to `stepEnter` for the `#prompt` badge.

**Tech Stack:** Vanilla ES modules, `node --test` for pure modules, pytest + Playwright for in-browser checks.

**Spec:** `docs/superpowers/specs/2026-12-07-steam-loco-key-hints-design.md`

## Global Constraints

- `controls.js` stays pure: no DOM, no three.js.
- Strings in both languages (Swiss `ss`, real umlauts):
  - `locoPrompt` en `'Z · Board the steam loco'`, de `'Z · In die Dampflok einsteigen'`
  - `barBoardLoco` en `'board the loco'`, de `'in die Lok einsteigen'`
  - `barSwitchLeft` en `'switch left'`, de `'Weiche links'`
  - `barSwitchRight` en `'switch right'`, de `'Weiche rechts'`
  - `barWhistle` en `'whistle'`, de `'pfeifen'`
  - `barToStation` en `'to the station'`, de `'zum Bahnhof'`
- Train bar order (caps): `['W', 'S', 'Q', 'E', 'H', 'R', 'C', 'Z', 'F1']`.
- Menu entries (`menuEntries('train')`, the phone ☰ menu) and `actionFor('train', …)` must not change.
- The loco prompt condition is exactly `FOOT.on && nearLoco()` — the same test `pressZ` uses (`game.js:5233-5236`).
- CHANGELOG entry under `[Unreleased]` → `### Added`, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, player-facing, 1–3 bold keywords, keys in `<kbd>`.
- Unit tests: `node --test tests/*.test.mjs`. Playwright tests run in the **foreground**; commit and push before running them.

## Review Focus

- Parked car nearer than the loco: Z gets in the car, so no loco prompt / highlight — `nearLoco()` already compares; Task 2 Playwright asserts the prompt is absent right after getting out of the car (car in reach, loco far).
- From the car (not on foot) near the loco: no prompt — guarded by `FOOT.on`; Task 2 asserts `#prompt` has no `Z ·` before getting out.
- Language switch while standing at the loco: bar and prompt follow — `GG_LANG` is in the bar signature, the prompt is written per frame from `tr()`; Task 1 unit test checks both translations.
- A door / hop E-context at the same time: E entry stays first, Z highlighted second — Task 1 `withLocoBoard_WithContextEntry_EStaysFirst`.
- Key bar ghost-faded after 30 s: walking up must wake it — `loco` in the signature; Task 2 asserts `__mm.keybar().text` contains the loco label (signature change rebuilds the bar).

---

### Task 1: Train bar entries and `withLocoBoard` in `controls.js`, strings

**Files:**
- Modify: `controls.js` (the `train:` row of `TABLE`, ~line 76; new export after `barEntries`, ~line 93)
- Modify: `strings.js` (en block after `barBrake` ~line 435; de block after `barBrake` ~line 1397; `locoPrompt` next to `cablePrompt` lines 228 / 1192)
- Test: `tests/controls.test.mjs`

**Interfaces:**
- Produces: `withLocoBoard(bar: Array<{action, cap, label, highlight}>) → same shape` exported from `controls.js`; string keys listed in Global Constraints.

- [ ] **Step 1: Write the failing tests**

Replace the existing `barEntries_Train_SteamBrakeGetOutAndAllKeys` test (the spec changes what the train bar shows) and add the new ones; extend the import with `withLocoBoard`.

```js
test('barEntries_Train_AllLocoKeys', () => {   // #505
  const bar = barEntries('train');
  assert.deepEqual(bar.map(e => e.cap), ['W', 'S', 'Q', 'E', 'H', 'R', 'C', 'Z', 'F1']);
  assert.deepEqual(bar.map(e => translate('de', e.label)), ['Dampf', 'bremsen', 'Weiche links', 'Weiche rechts', 'pfeifen', 'zum Bahnhof', 'Kamera', 'aussteigen', 'alle Tasten']);
  assert.deepEqual(bar.map(e => translate('en', e.label)), ['steam', 'brake', 'switch left', 'switch right', 'whistle', 'to the station', 'camera', 'get out', 'all keys']);
});

test('menuEntries_Train_Unchanged', () => {   // #505: the phone menu keeps its labels
  assert.deepEqual(menuEntries('train').map(e => e.label), ['menuSwitchLeft', 'menuSwitchRight', 'menuWhistle', 'keyReset', 'barGetOut']);
});

test('withLocoBoard_Foot_ZHighlightedFirstWithLocoLabel', () => {   // #505
  const bar = withLocoBoard(barEntries('foot'));
  assert.deepEqual(bar.map(e => e.cap), ['Z', 'WASD', 'Space', 'J', 'F1']);
  assert.deepEqual([bar[0].highlight, translate('de', bar[0].label), translate('en', bar[0].label)], [true, 'in die Lok einsteigen', 'board the loco']);
  assert.ok(bar.slice(1).every(e => !e.highlight));
});

test('withLocoBoard_WithContextEntry_EStaysFirst', () => {   // #505
  const bar = withLocoBoard(barEntries('foot', 'enter'));
  assert.deepEqual(bar.map(e => e.cap).slice(0, 2), ['E', 'Z']);
  assert.deepEqual(bar.slice(0, 2).map(e => e.highlight), [true, true]);
});

test('withLocoBoard_NoGetIn_Unchanged', () => {   // #505: the train / car bars have no getIn entry
  assert.deepEqual(withLocoBoard(barEntries('car')), barEntries('car'));
});
```

Check the actual `menuEntries('train')` label list before the change (`node -e "import('./controls.js').then(m=>console.log(m.menuEntries('train').map(e=>e.label)))"`) and use that exact list in `menuEntries_Train_Unchanged` if it differs — the test pins "unchanged", not a new order.

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/controls.test.mjs`
Expected: FAIL — `withLocoBoard` is not exported; train caps are `['W','S','Z','F1']`.

- [ ] **Step 3: Implement**

- In the `train:` row: give `switchLeft` / `switchRight` / `whistle` / `trainReset` `core: true` plus `cap` `'Q'` / `'E'` / `'H'` / `'R'` and a bar label. Their menu label must stay (`menu()` sets `label` to the menu string and `menuEntries` reads `label`), so add a separate `bar` label field to `entry()` (`bar: o.bar ?? null`) and have `barEntries` use `e.bar ?? e.label`. `trainCamera` gets `core: true, cap: 'C', bar: 'barCamera'` (it has no menu entry). Keep the existing order of the row so the caps come out W S Q E H R C Z F1.
- `withLocoBoard(bar)`: if no entry with `action === 'getIn'` → return `bar`; else return the `context` entries first, then the getIn entry with `label: 'barBoardLoco', highlight: true`, then the rest in order.
- Add the six string keys in both language blocks.

- [ ] **Step 4: Run the whole unit suite**

Run: `node --test tests/*.test.mjs`
Expected: all PASS (including `strings.test.mjs` parity checks and `conflicts()`).

- [ ] **Step 5: Commit**

```bash
git add controls.js strings.js tests/controls.test.mjs
git commit -m "feat(train): list all loco keys in the key bar, add withLocoBoard (#505)"
```

### Task 2: Prompt and key bar at the loco in `game.js`, CHANGELOG

**Files:**
- Modify: `game.js` — import line 91 (add `withLocoBoard`); `stepKeybar` lines 5115-5122; `stepEnter` final else-branch lines 5227-5231
- Modify: `CHANGELOG.md` (`[Unreleased]` → `### Added`)
- Test: `tests/test_train.py` (append)

**Interfaces:**
- Consumes: `withLocoBoard` and the `locoPrompt` / `barBoardLoco` strings from Task 1; existing `nearLoco()`, `FOOT`, `tr`, `$('prompt')`, `HUD.enterShown`.

- [ ] **Step 1: Write the failing Playwright test**

```python
@needs_world
def test_walking_up_to_the_loco_shows_z_board_and_the_cab_lists_its_keys(server):   # #505
    with sync_playwright() as p:
        b, page, errors = open_world(p, server)
        in_car = page.evaluate("() => document.querySelector('#prompt').textContent")
        page.keyboard.press("z"); page.wait_for_function("() => window.__mm.foot().on", timeout=60000)
        at_car = page.evaluate("() => ({ prompt: document.querySelector('#prompt').textContent, bar: window.__mm.keybar().text })")
        t = page.evaluate("() => window.__mm.train()")
        side = t["th"] + math.pi / 2
        page.evaluate("([x, z]) => window.__mm.place(x, z)", [t["x"] + math.cos(side) * 3.0, t["z"] + math.sin(side) * 3.0])
        page.wait_for_function("() => document.querySelector('#prompt').textContent.startsWith('Z')", timeout=60000)
        at_loco = page.evaluate("() => ({ prompt: document.querySelector('#prompt').textContent, bar: window.__mm.keybar().text, ctx: document.querySelector('#keybar .ctx')?.textContent })")
        page.keyboard.press("z"); page.wait_for_function("() => window.__mm.train().on", timeout=60000)
        cab = page.evaluate("() => ({ prompt: document.querySelector('#prompt').textContent, bar: window.__mm.keybar().text })")
        b.close()
    assert errors == []
    assert "Z ·" not in in_car and "Z ·" not in at_car["prompt"] and "board the loco" not in at_car["bar"], (in_car, at_car)
    assert at_loco["prompt"] == "Z · Board the steam loco", at_loco
    assert "board the loco" in at_loco["bar"] and "board the loco" in (at_loco["ctx"] or ""), at_loco
    assert "Z ·" not in cab["prompt"], cab
    for label in ["steam", "brake", "switch left", "switch right", "whistle", "to the station", "camera", "get out", "all keys"]:
        assert label in cab["bar"], (label, cab)
```

(`at_car` holds because the parked car is in reach and nearer — `nearLoco()` is false there; the world starts the car away from Bahnhof Sisseln, as `test_z_near_the_car_still_gets_in_the_car` relies on.)

- [ ] **Step 2: Implement**

- `stepKeybar`: compute `loco = FOOT.on && nearLoco()`, append `|${loco}` to `sig`, and render `(loco ? withLocoBoard(bar) : bar)` where `bar = barEntries(ctx, act)`. The cable-car branch stays first and unchanged.
- `stepEnter`: in the final `else` branch, before `if (cableNear())`, add `if (FOOT.on && nearLoco()) { $('prompt').textContent = tr('locoPrompt'); HUD.enterShown = true; }` and turn the existing `if (cableNear())` into `else if`. Ride / hop / door / lift prompts above it keep priority.
- CHANGELOG: one entry, e.g. ``- `<timestamp>` Walk up to the **steam loco** and the screen says <kbd>Z</kbd> boards it; in the cab the **key bar** now lists every loco key: <kbd>Q</kbd> <kbd>E</kbd> switches, <kbd>H</kbd> whistle, <kbd>C</kbd> view, <kbd>R</kbd> back to the station.``

- [ ] **Step 3: Unit suite, commit and push**

Run: `node --test tests/*.test.mjs` → all PASS.

```bash
git add game.js CHANGELOG.md tests/test_train.py
git commit -m "feat(train): show Z board prompt at the steam loco (#505)"
git push
```

- [ ] **Step 4: Run the Playwright test in the foreground**

Run: `pytest tests/test_train.py -k "loco or z_" -x` (generous timeout, foreground)
Expected: PASS, including the existing `test_z_near_the_car_still_gets_in_the_car` and `test_the_loco_stands_on_the_track_at_sisseln_and_z_boards_it`.

- [ ] **Step 5: Manual check** — `python3 -m http.server 8000`, walk to Bahnhof Sisseln: badge "Z · Board the steam loco", highlighted Z in the bar; switch to DE via the footer toggle: "Z · In die Dampflok einsteigen"; board: nine entries in the bar (two rows is fine). Empty console.
