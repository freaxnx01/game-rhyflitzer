# Hiding the Place Names Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The big 3D village names hide with Ctrl+H (HUD off) and can be switched off for good in Settings › Display (`mm.placeLabels`).

**Architecture:** A pure rule in `settings.js` (`placeLabelsShown(settingOn, hudOff)`) decides; `updateVillageNames` in `game.js` asks it every frame, reading `body.hud-off` directly so camera paths and `scripts/shots.py` clean frames hide the names too. A new switch row in the Settings dialog flips and persists the setting.

**Tech Stack:** Vanilla JS ES modules, three.js sprites, `node --test`, pytest + Playwright.

**Spec:** `docs/superpowers/specs/2026-12-08-place-labels-toggle-design.md`

## Global Constraints

- Store key: `mm.placeLabels`, values `'1'` / `'0'`; missing or any other value means **on**.
- Shown rule: names drawn only when the setting is on **and** `document.body` does not carry `hud-off`.
- `hud-off` stays the single source of truth for "HUD off"; no JS flag mirrors it.
- Strings en/de exactly: `setPlaceLabels` "Place names" / "Ortsnamen"; `setPlaceLabelsCap` "the big village names over the landscape; Ctrl+H hides them too" / "die grossen Dorfnamen über der Landschaft; Ctrl+H blendet sie auch aus".
- Only the `VILLAGE_SIGNS` sprites are affected (no street names, address or facade labels, minimap).
- No new dependencies; buildless.
- Playwright runs in the foreground; commit and push before running the slow tests.
- CHANGELOG entry under `[Unreleased]`, timestamped with `TZ=Europe/Zurich date '+%F %H:%M'`, keys in `<kbd>`.

## Review Focus

- Camera-path flight (`ä`, `game.js:9233`) adds `hud-off` directly: names must vanish during the flight and come back after it when the HUD was on before. Covered by the class-read design; asserted in Task 3's Ctrl+H test via the class, not via `toggleHudShown`.
- Setting off, then Ctrl+H twice: names must stay off (setting wins). Pinned by `placeLabelsShown(false, false) === false` in Task 1 and the reload step in Task 3.
- Corrupt stored value (`'yes'`, `''`): treated as on. Pinned in Task 1.
- `localStorage` unavailable (private mode throws): reading and writing must not crash; try/catch as `toggleKeybar` (`game.js:5242`). Code-review item.
- Language switch while names are off: `relabelVillageSigns` must not make them visible (it only redraws textures). Code-review item.

---

### Task 1: Pure rule and store key

**Files:**
- Modify: `settings.js:2` (store) and append two exports
- Test: `tests/settings.test.mjs`

**Interfaces:**
- Produces: `SETTINGS_STORE.placeLabels === 'mm.placeLabels'`; `placeLabelsOnFrom(stored: string|null) => boolean`; `placeLabelsShown(settingOn: boolean, hudOff: boolean) => boolean`.

- [ ] **Step 1: Write the failing test** — update the existing deepEqual and add a test:

```js
// in 'store keys and defaults'
assert.deepEqual(SETTINGS_STORE, { sound: 'mm.sound', soundVol: 'mm.soundVol', placeLabels: 'mm.placeLabels' });

test('place names: on by default, off only for "0"; hidden with the HUD off', () => {
  assert.equal(placeLabelsOnFrom(null), true);
  assert.equal(placeLabelsOnFrom('1'), true);
  assert.equal(placeLabelsOnFrom(''), true);
  assert.equal(placeLabelsOnFrom('yes'), true);
  assert.equal(placeLabelsOnFrom('0'), false);
  assert.equal(placeLabelsShown(true, false), true);
  assert.equal(placeLabelsShown(true, true), false);
  assert.equal(placeLabelsShown(false, false), false);
  assert.equal(placeLabelsShown(false, true), false);
});
```

Add `placeLabelsOnFrom, placeLabelsShown` to the test's import line.

- [ ] **Step 2: Run** `node --test tests/settings.test.mjs` — Expected: FAIL (deepEqual mismatch / not exported).
- [ ] **Step 3: Implement** in `settings.js`: add `placeLabels: 'mm.placeLabels'` to the frozen `SETTINGS_STORE`; `placeLabelsOnFrom = (stored) => stored !== '0'`; `placeLabelsShown = (settingOn, hudOff) => settingOn && !hudOff`. One-line `// #803` comment.
- [ ] **Step 4: Run** `node --test tests/*.test.mjs` — Expected: all PASS.
- [ ] **Step 5: Commit** `feat(hud): rule for showing the place names (#803)`.

### Task 2: Wire the rule into the game and the Settings dialog

**Files:**
- Modify: `game.js` — import line of `./settings.js`; near `VILLAGE_SIGNS` (`game.js:2921`) add state; `updateVillageNames` (`game.js:2933-2937`); `renderSettings` (`game.js:6784-6792`); the settings `onclick` block (`game.js:6798-6807`); `window.__mm` hooks near `game.js:5763`.
- Modify: `index.html` — new row in the Display `st-section` after the hints row (`index.html:978-983`); help line `keyHud` (`index.html:677`).
- Modify: `strings.js` — en block (near `setHints`, line ~596; `keyHud`) and de block (near line ~1584; `keyHud`).
- Modify: `CHANGELOG.md` `[Unreleased]`.

**Interfaces:**
- Consumes: `SETTINGS_STORE.placeLabels`, `placeLabelsOnFrom`, `placeLabelsShown` (Task 1).
- Produces: `PLACE_LABELS = { on: boolean }`; `setPlaceLabelsOn(on: boolean): void` (sets and persists, try/catch); `window.__mm.placeLabels = () => ({ on: PLACE_LABELS.on })`; DOM `#setplacelabels` (`button.sw[role=switch]`, `aria-checked` = setting), label `#setplacelabelslabel`.

- [ ] **Step 1: State** — `const PLACE_LABELS = { on: placeLabelsOnFrom(<try localStorage.getItem(SETTINGS_STORE.placeLabels) catch null>) };` and `setPlaceLabelsOn(on)` writing `on ? '1' : '0'` in try/catch. Must be declared before the first `updateVillageNames` call (put it next to `VILLAGE_SIGNS`).
- [ ] **Step 2: Render** — in `updateVillageNames`, add `placeLabelsShown(PLACE_LABELS.on, document.body.classList.contains('hud-off'))` to the existing condition that produces `VILLAGE_SIGNS.shown` (else `[]`). The loop that hides all sprites then hides them; nothing else changes. `__mm.villages()` therefore also reports `[]`.
- [ ] **Step 3: Settings row** in `index.html`, same markup as the hints row:

```html
      <!-- #803: the big village names; Ctrl+H hides them too -->
      <div class="st-row"><span class="st-label" id="setplacelabelslabel" data-i18n="setPlaceLabels">Place names</span>
        <button id="setplacelabels" class="sw" type="button" role="switch" aria-checked="true" aria-labelledby="setplacelabelslabel"><span class="sw-track" aria-hidden="true"><span class="sw-knob"></span></span></button>
        <p class="st-cap" data-i18n="setPlaceLabelsCap">the big village names over the landscape; Ctrl+H hides them too</p></div>
```

`renderSettings`: `sw('setplacelabels', PLACE_LABELS.on);`. Handler: `$('setplacelabels').onclick = () => { setPlaceLabelsOn(!PLACE_LABELS.on); renderSettings(); };`
- [ ] **Step 4: Strings** — add `setPlaceLabels` / `setPlaceLabelsCap` in en and de (Global Constraints copy). `keyHud` en becomes "hide or show the HUD (speedometer, map, buttons, place names)"; de: append ", Ortsnamen" inside the existing parenthesis. Update the English fallback text in `index.html:677` to match.
- [ ] **Step 5: Run** `node --test tests/*.test.mjs` — Expected: all PASS (strings tests check en/de key parity).
- [ ] **Step 6: CHANGELOG** — one line under `[Unreleased]`, e.g. ``- `<timestamp>` <kbd>Ctrl</kbd>+<kbd>H</kbd> now hides the **place names** too, and **Settings › Place names** switches them off for good.``
- [ ] **Step 7: Commit and push** `feat(hud): hide the place names with the HUD and in Settings (#803)`.

### Task 3: Playwright test

**Files:**
- Create: `tests/test_place_labels.py`

**Interfaces:**
- Consumes: `__mm.place(x, z)`, `__mm.villageSprites()` (`game.js:5763`, lists only visible sprites), `__mm.placeLabels()`, `#setplacelabels`, `#settingsbtn`, `#settingsback`, `#startbtn`; fixture `server` (`tests/conftest.py:101`). Pattern: `tests/test_village_names.py` (`open_page`, `needs_world`, SISSELN `(1677.6, -329.8)`) and `tests/test_hud_toggle.py` (start, `Control+h`).

- [ ] **Step 1: Write the test** — module docstring `"""#803: ... Slow (Playwright): run in the foreground."""`, `@needs_world`, block only `terrain_hochrhein.mmh`, viewport 1280x720, collect `pageerror`.

```python
VISIBLE = "() => window.__mm.villageSprites().some(s => s.t === 'SISSELN')"
NONE = "() => window.__mm.villageSprites().length === 0"

def test_ctrl_h_hides_the_place_names_and_brings_them_back(server):
    # start, place 1500 m east of Sisseln, wait VISIBLE
    # Control+h -> wait hud-off and NONE; Control+h -> wait not hud-off and VISIBLE
    assert errors == []

def test_settings_switch_hides_the_place_names_across_a_reload(server):
    # on the start screen: wait world ready; click #settingsbtn; aria-checked == "true"
    # click #setplacelabels -> aria-checked == "false", localStorage mm.placeLabels == "0"
    # #settingsback, start, place east of Sisseln, wait ~2 s of frames: NONE stays true, __mm.placeLabels().on is False
    # reload, start, place: still NONE
    # open settings again, switch on, back: VISIBLE
    assert errors == []
```

The implementer writes the bodies from the comments; every wait uses `wait_for_function(..., timeout=120000)` (headless renders under 1 fps). For "stays NONE" (a negative cannot be waited for), place the car, `page.wait_for_timeout(3000)` so several frames run, then assert `page.evaluate(NONE)`.
- [ ] **Step 2: Run** (foreground, generous timeout) `python -m pytest tests/test_place_labels.py tests/test_hud_toggle.py tests/test_village_names.py tests/test_settings.py -v` — Expected: all PASS.
- [ ] **Step 3: Commit and push** `test(hud): place names follow Ctrl+H and the Settings switch (#803)`.
