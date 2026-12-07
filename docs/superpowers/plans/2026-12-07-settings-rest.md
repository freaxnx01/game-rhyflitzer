# Settings dialog, the rest (#546) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add split Engine/Effects volume, a Graphics section (Style + Quality), a Language row and a Controls section (key list + mouse sensitivity) to the existing settings dialog.

**Architecture:** Pure rules go into `settings.js` (node-tested). `game.js` wires them: two gain buses under `ac.master` in `SFX`, an `effectiveStyle(k)` that caps `STYLES[k]` by the quality tier, and dialog rows rendered by the existing `renderSettings()`. Markup in `index.html`, strings in `strings.js` (`en` and `de`).

**Tech Stack:** Vanilla JS ES modules, three.js, WebAudio, `node --test`, Playwright (pytest).

**Spec:** [`docs/superpowers/specs/2026-12-07-settings-rest-design.md`](../specs/2026-12-07-settings-rest-design.md)

## Global Constraints

- High quality = today's rendering exactly: pixel ratio = the style's `pixel`, shadows as the style, shadow map 2048, `camera.far` 4200, trees as the style, fog untouched.
- Storage keys: `mm.engineVol`, `mm.fxVol`, `mm.gfx`, `mm.mouseSens`; `mm.sound` and `mm.soundVol` keep their meaning (`mm.soundVol` is only read as the seed).
- Volume range 0-10, gain `(v/10)^2` (`soundGain`). Mouse range 1-10, default 5, factor `WALKER.mouse * n / 5`.
- Quality tiers: `high` / `medium` / `low`, default `high`. Medium: pixel cap 1, shadow map 1024, far 2500. Low: pixel cap 0.75, shadows off, far 1500, trees off, `FogExp2` min density 0.0016.
- Every user-facing string in `strings.js` in both `en` and `de`; German with real umlauts.
- Game code lives in `game.js`, never in `index.html`'s script (AGENT-NOTES #631).
- No new dependencies. Playwright runs in the foreground. Commit and push the branch before running the slow Playwright checks.
- CHANGELOG: hand-written entry under `[Unreleased]`, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`, 1-3 bold keywords, keys in `<kbd>`.

## Review Focus

- A stored garbage value (`mm.gfx = 'ultra'`, `mm.engineVol = '11'`, `mm.mouseSens = '0'`) must fall back to the default, not break rendering or audio. Pinned in Task 1.
- An existing player with `mm.soundVol = '4'` and no new keys: both Engine and Effects start at 4. Pinned in Task 1 and Task 2.
- Switching quality while underwater or in the cave must not bring back shadows or the surface fog there. Pinned in Task 3 (cave check).
- <kbd>M</kbd> must still silence engine and effects together, with the music untouched. Covered by the existing `test_m_mutes_only_the_effects_the_music_keeps_playing`, which must stay green unchanged.
- Changing language from the dialog must relabel the dialog itself immediately (no reload). Pinned in Task 4.

---

## File Structure

- `settings.js` — modify: new pure rules (storage parsing, quality table, mouse factor).
- `tests/settings.test.mjs` — modify: tests for the new rules.
- `game.js` — modify: `SFX` buses and API, `effectiveStyle`, quality/style/language/controls/mouse wiring, debug hooks.
- `index.html` — modify: new rows/sections in `#settings`, CSS for the key list.
- `strings.js` — modify: new keys `en` + `de`.
- `tests/test_settings.py` — modify: update `sound` shape, new browser tests.
- `CHANGELOG.md` — modify.

---

### Task 1: Pure rules in settings.js

**Files:**
- Modify: `settings.js`
- Test: `tests/settings.test.mjs`

**Interfaces:**
- Produces (all exported from `settings.js`):
  - `SETTINGS_STORE` extended to `{ sound: 'mm.sound', soundVol: 'mm.soundVol', engineVol: 'mm.engineVol', fxVol: 'mm.fxVol', gfx: 'mm.gfx', mouse: 'mm.mouseSens' }`
  - `levelFrom(stored: string|null, seed: string|null) -> number` — valid 0-10 integer `stored` wins; else `soundVolFrom(seed)`.
  - `QUALITY_TIERS = ['high', 'medium', 'low']`, `qualityFrom(stored) -> 'high'|'medium'|'low'` (default `'high'`).
  - `qualityLook(style: { pixel, shadows, trees }, tier) -> { pixel, shadows, shadowMap, far, trees, minDensity }`
  - `MOUSE_SENS = { min: 1, max: 10, start: 5 }`, `mouseSensFrom(stored) -> number`, `mouseFactor(base: number, n: number) -> number` (= `base * n / MOUSE_SENS.start`).

- [ ] **Step 1: Write the failing tests** (append to `tests/settings.test.mjs`, extend the import line)

```js
test('levelFrom_MissingKey_SeedsFromOldSoundVolume', () => {
  assert.equal(levelFrom(null, '4'), 4);
  assert.equal(levelFrom(null, null), 10);
  assert.equal(levelFrom('7', '4'), 7);
  assert.equal(levelFrom('11', '4'), 4);
  assert.equal(levelFrom('x', null), 10);
  assert.equal(levelFrom('0', '9'), 0);
});

test('qualityFrom_UnknownValue_FallsBackToHigh', () => {
  assert.deepEqual(QUALITY_TIERS, ['high', 'medium', 'low']);
  assert.equal(qualityFrom(null), 'high');
  assert.equal(qualityFrom('ultra'), 'high');
  assert.equal(qualityFrom('low'), 'low');
});

test('qualityLook_High_IsTheStyleUnchanged', () => {
  const smooth = { pixel: 2, shadows: true, trees: 'cone' }, original = { pixel: 1.5, shadows: false, trees: 'bill' };
  assert.deepEqual(qualityLook(smooth, 'high'), { pixel: 2, shadows: true, shadowMap: 2048, far: 4200, trees: 'cone', minDensity: 0 });
  assert.deepEqual(qualityLook(original, 'high'), { pixel: 1.5, shadows: false, shadowMap: 2048, far: 4200, trees: 'bill', minDensity: 0 });
});

test('qualityLook_MediumAndLow_CapTheStyle', () => {
  const smooth = { pixel: 2, shadows: true, trees: 'cone' };
  assert.deepEqual(qualityLook(smooth, 'medium'), { pixel: 1, shadows: true, shadowMap: 1024, far: 2500, trees: 'cone', minDensity: 0 });
  assert.deepEqual(qualityLook(smooth, 'low'), { pixel: 0.75, shadows: false, shadowMap: 1024, far: 1500, trees: 'none', minDensity: 0.0016 });
  assert.equal(qualityLook({ pixel: 0.5, shadows: false, trees: 'bill' }, 'medium').pixel, 0.5);   // a cap never raises
});

test('mouse sensitivity: 5 is today, garbage falls back', () => {
  assert.equal(mouseSensFrom(null), 5);
  assert.equal(mouseSensFrom('0'), 5);
  assert.equal(mouseSensFrom('10'), 10);
  assert.equal(mouseFactor(0.0025, 5), 0.0025);
  assert.equal(mouseFactor(0.0025, 10), 0.005);
});
```

Also change the existing `store keys and defaults` assertion to the extended `SETTINGS_STORE` object above.

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/settings.test.mjs`
Expected: FAIL (`levelFrom` is not exported / `SETTINGS_STORE` mismatch).

- [ ] **Step 3: Implement the exports listed in Interfaces in `settings.js`**

Shadow map on Low stays 1024 (unused while shadows are off, avoids a pointless realloc). `trees: 'none'` on Low. `minDensity` 0 except Low. Pixel = `Math.min(style.pixel, cap)` with cap `Infinity`/1/0.75.

- [ ] **Step 4: Run to verify they pass**

Run: `node --test tests/settings.test.mjs` then the full node suite `node --test tests/`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add settings.js tests/settings.test.mjs
git commit -m "feat(settings): pure rules for split volume, quality and mouse (#546)"
```

---

### Task 2: Engine and Effects volume

**Files:**
- Modify: `game.js` (`SFX` ~4528-4585, settings wiring ~6648-6675), `index.html:921-925` (Sound row), `strings.js` (en ~583, de ~1545)
- Test: `tests/test_settings.py`

**Interfaces:**
- Consumes: `levelFrom`, `SETTINGS_STORE`, `soundGain` (Task 1).
- Produces: `SFX.sound() -> { on, engine, fx }`, `SFX.setEngineVol(v)`, `SFX.setFxVol(v)` (replace `setSoundVol`); `ac.engineBus`, `ac.fxBus` (GainNodes into `ac.master`); `SFX.graph()` unchanged.

- [ ] **Step 1: Write the failing test** (in `tests/test_settings.py`)

```python
def test_engine_and_effects_have_their_own_levels(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.click("#settingsbtn")
        set_range(page, "#setenginevol", 3)
        set_range(page, "#setfxvol", 8)
        got = page.evaluate("""() => { const g = window.__mm.sfxGraph().ac; return {
          sound: window.__mm.settings().sound, engine: g.engineBus.gain.value, fx: g.fxBus.gain.value,
          pct: [document.getElementById('setenginepct').textContent, document.getElementById('setfxpct').textContent],
          ls: [localStorage.getItem('mm.engineVol'), localStorage.getItem('mm.fxVol')] }; }""")
        page.reload(); page.wait_for_function(READY, timeout=240000)
        kept = page.evaluate("() => window.__mm.settings().sound")
        b.close()
    assert got["sound"] == {"on": True, "engine": 3, "fx": 8}, got
    assert abs(got["engine"] - 0.09) < 0.02 and abs(got["fx"] - 0.64) < 0.02, got   # setTargetAtTime: allow the ramp
    assert got["pct"] == ["Volume 30 %", "Volume 80 %"] and got["ls"] == ["3", "8"], got
    assert kept == {"on": True, "engine": 3, "fx": 8}, kept
    assert errors == []


def test_old_sound_level_seeds_both_new_levels(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.evaluate("() => { localStorage.setItem('mm.soundVol', '4'); localStorage.removeItem('mm.engineVol'); localStorage.removeItem('mm.fxVol'); }")
        page.reload(); page.wait_for_function(READY, timeout=240000)
        s = page.evaluate("() => window.__mm.settings().sound")
        b.close()
    assert s == {"on": True, "engine": 4, "fx": 4}, s
    assert errors == []
```

Update the existing #842 tests to the new shape (intended behaviour change, spec §Testing): every `{"on": ..., "vol": N}` for `sound` becomes `{"on": ..., "engine": N, "fx": N}`; in `test_m_and_the_dialog_share_the_sound_switch` replace the `#setsoundvol` slide by `#setfxvol` → 4, `pct` read from `#setfxpct`, and `ls` reads `{ on: mm.sound, fx: mm.fxVol }` expecting `{"on": "1", "fx": "4"}`. `test_m_mutes_only_the_effects_the_music_keeps_playing` stays unchanged.

- [ ] **Step 2: Run to verify it fails**

Run: `pytest tests/test_settings.py -k "own_levels or seeds_both" -x` (foreground, timeout ≥ 600 s)
Expected: FAIL (`#setenginevol` not found).

- [ ] **Step 3: Implement**

`SFX`: `snd = { on, engine: levelFrom(ls(engineVol), ls(soundVol)), fx: levelFrom(ls(fxVol), ls(soundVol)) }`. In `ctx()`: `ac.master.gain = snd.on ? 1 : 0`; create `ac.engineBus` and `ac.fxBus` (gains `soundGain(true, snd.engine|fx)`) connected to `ac.master`. `applySound()` saves `mm.sound`, `mm.engineVol`, `mm.fxVol` and ramps all three gains with `setTargetAtTime(..., 0.02)`. Route `buildEngine` (in `engine()` and the `bv` voices ~4593) and `buildRotor` to `a.engineBus`; every other `a.master` / `ac.master` destination inside `SFX` (beep, burst, crash, knock, plan, hiss, tyre, step, hum, siren, sirenVoice) to `a.fxBus`. Keep `muted = !snd.on` and the early returns.

Markup: the Sound row keeps `#setsound` but drops `#setsoundvol`/`#setsoundpct`; add after it, same `.st-row` pattern:
`#setenginelabel`/`#setenginevol`/`#setenginepct` with caption `setEngineCap`, and `#setfxlabel`/`#setfxvol`/`#setfxpct` with caption `setFxCap` (ranges `min=0 max=10 step=1`).

Wiring: `renderSettings` sets both ranges and `tr('radioVolume', v * 10)`; `#setenginevol.oninput → SFX.setEngineVol(+v)`; `#setfxvol.oninput → SFX.setFxVol(+v); SFX.blip()`. Remove the `#setsoundvol` handler.

Strings — en: `setEngine: 'Engine'`, `setEngineCap: 'the engine of your vehicle, the rotor, the buses'`, `setFx: 'Effects'`, `setFxCap: 'horn, crashes, tipping over, steps …'`, `setSoundCap: 'everything M mutes'`; de: `setEngine: 'Motor'`, `setEngineCap: 'Motor Deines Fahrzeugs, Rotor, Busse'`, `setFx: 'Effekte'`, `setFxCap: 'Hupe, Crashs, Umfallen, Schritte …'`, `setSoundCap: 'alles, was M stummschaltet'`.

- [ ] **Step 4: Run**

Run: `node --test tests/` and `pytest tests/test_settings.py` (foreground)
Expected: all PASS, including the unchanged `test_m_mutes_only_the_effects_the_music_keeps_playing`.

- [ ] **Step 5: Commit**

```bash
git add game.js index.html strings.js tests/test_settings.py
git commit -m "feat(settings): separate engine and effects volume (#546)"
```

---

### Task 3: Graphics section — Style and Quality

**Files:**
- Modify: `game.js` (`applyStyle` 3713, `treesVisible` 3715, `dayLook` 3725, `applyCaveLook` 3729, `setCave` 3737, `setBelowLook` 3760, `setUnderwater` 3785, `renderStyleName` 3786, settings wiring), `index.html` (new section after Display), `strings.js`
- Test: `tests/test_settings.py`

**Interfaces:**
- Consumes: `qualityFrom`, `qualityLook`, `QUALITY_TIERS`, `SETTINGS_STORE.gfx` (Task 1).
- Produces: `GFX = { tier }` state; `effectiveStyle(k) -> style object` (STYLES[k] with `pixel`, `shadows`, `trees`, `fog` replaced and `shadowMap`, `far` added); `setQuality(tier)`; debug hooks `window.__mm.gfx() -> { tier, style, far: camera.far, pixel: renderer.getPixelRatio(), shadows: sun.castShadow, shadowMap: sun.shadow.mapSize.x }`, `window.__mm.setQuality(tier)`, `window.__mm.setCave(on)` (calls `setCave(!!on)`).

- [ ] **Step 1: Write the failing test**

```python
def test_quality_low_caps_the_renderer_and_survives_reload(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        before = page.evaluate("() => window.__mm.gfx()")
        page.click("#settingsbtn")
        page.select_option("#setstyle", "smooth")
        page.select_option("#setquality", "low")
        low = page.evaluate("() => window.__mm.gfx()")
        page.select_option("#setquality", "medium")
        med = page.evaluate("() => window.__mm.gfx()")
        page.select_option("#setquality", "low")
        page.reload(); page.wait_for_function(READY, timeout=240000)
        kept = page.evaluate("() => ({ gfx: window.__mm.gfx(), ls: localStorage.getItem('mm.gfx') })")
        b.close()
    assert before["tier"] == "high" and before["far"] == 4200, before
    assert low["style"] == "smooth" and low["far"] == 1500 and low["shadows"] is False and low["pixel"] <= 0.75, low
    assert med["far"] == 2500 and med["shadows"] is True and med["shadowMap"] == 1024 and med["pixel"] <= 1, med
    assert kept["gfx"]["tier"] == "low" and kept["gfx"]["far"] == 1500 and kept["ls"] == "low", kept
    assert errors == []


def test_t_key_and_style_select_agree(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.keyboard.press("KeyT")
        page.click("#settingsbtn")
        shown = page.eval_on_selector("#setstyle", "s => s.value")
        b.close()
    assert shown == "smooth", shown
    assert errors == []
```

```python
def test_low_quality_keeps_shadows_off_after_the_cave(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.evaluate("() => { window.__mm.setStyle('smooth'); window.__mm.setQuality('low'); window.__mm.setCave(true); window.__mm.setCave(false); }")
        g = page.evaluate("() => window.__mm.gfx()")
        b.close()
    assert g["shadows"] is False and g["far"] == 1500, g
    assert errors == []
```

- [ ] **Step 2: Run to verify it fails**

Run: `pytest tests/test_settings.py -k "quality or style_select" -x`
Expected: FAIL (`__mm.gfx` undefined).

- [ ] **Step 3: Implement**

`GFX = { tier: qualityFrom(localStorage mm.gfx) }`. `effectiveStyle(k)`: `const base = STYLES[k], q = qualityLook(base, GFX.tier); return { ...base, ...q, fog: () => { const f = base.fog(); if (f.isFogExp2) f.density = Math.max(f.density, q.minDensity); return f; } }`. Replace `STYLES[styleKey]` / `STYLES[k]` with `effectiveStyle(...)` in the functions listed under Files (not in `renderStyleName`, which only needs `nameKey`). `treesVisible`: `trees: 'none'` makes both `bill` and `solid` false. In `applyStyle` also: `camera.far = St.far` (then `resize()` already calls `updateProjectionMatrix`), and if `sun.shadow.mapSize.x !== St.shadowMap`: `sun.shadow.map?.dispose(); sun.shadow.map = null; sun.shadow.mapSize.set(St.shadowMap, St.shadowMap)`. `setQuality(tier)`: guard unknown tier (throw), store, `GFX.tier = tier`, `applyStyle(styleKey)`.

Markup: `<section class="st-sec"><h2 data-i18n="setGraphics">Graphics</h2>` between Display and Race with rows `#setstylelabel`/`#setstyle` (select; options Original/Smooth from `tr(STYLES[k].nameKey)`) and `#setqualitylabel`/`#setquality` (select; options from `QUALITY_TIERS` with `setQualityHigh/Medium/Low`) + caption `setQualityCap`. Options rebuilt in `renderSettings` (language follows), values set from `styleKey` / `GFX.tier`. Handlers: `#setstyle.onchange → applyStyle(v); renderSettings()`; `#setquality.onchange → setQuality(v); renderSettings()`. `toggleStyle` (the <kbd>T</kbd> path) calls `renderSettings()` after `applyStyle`, so the dialog and T never disagree.

Strings — en: `setGraphics: 'Graphics'`, `setStyle: 'Style'`, `setQuality: 'Quality'`, `setQualityCap: 'lower it if the game stutters: resolution, shadows, view distance, trees'`, `setQualityHigh: 'High'`, `setQualityMedium: 'Medium'`, `setQualityLow: 'Low'`; de: `setGraphics: 'Grafik'`, `setStyle: 'Stil'`, `setQuality: 'Qualität'`, `setQualityCap: 'tiefer stellen, wenn das Spiel ruckelt: Auflösung, Schatten, Sichtweite, Bäume'`, `setQualityHigh: 'Hoch'`, `setQualityMedium: 'Mittel'`, `setQualityLow: 'Tief'`.

- [ ] **Step 4: Run**

Run: `node --test tests/`, `pytest tests/test_settings.py`, and the style/look regressions `pytest tests/test_car_look.py tests/test_baked_ao.py` (foreground)
Expected: all PASS (High = unchanged rendering).

- [ ] **Step 5: Commit**

```bash
git add game.js index.html strings.js tests/test_settings.py
git commit -m "feat(settings): graphics style and quality levels (#546)"
```

---

### Task 4: Language, Controls and mouse sensitivity

**Files:**
- Modify: `game.js` (settings wiring, `footMouse` 5523), `index.html` (Language row in Display, Controls section after Graphics, CSS), `strings.js`
- Test: `tests/test_settings.py`

**Interfaces:**
- Consumes: `mouseSensFrom`, `mouseFactor`, `MOUSE_SENS`, `SETTINGS_STORE.mouse` (Task 1); `barEntries` (controls.js), `capsRow` (keycaps.js), `WALKER` (foot.js), `window.ggSetLang` (i18n.js).
- Produces: `MOUSE = { sens }`; `__mm.settings()` gains `lang`, `mouse`, `gfx`.

- [ ] **Step 1: Write the failing tests**

```python
def test_language_select_switches_the_dialog(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.click("#settingsbtn")
        page.select_option("#setlang", "de")
        got = page.evaluate("() => ({ title: document.getElementById('settingstitle').textContent, lang: window.GG_LANG, ls: localStorage.getItem('gg-lang'), sel: document.getElementById('setlang').value })")
        b.close()
    assert got == {"title": "Einstellungen", "lang": "de", "ls": "de", "sel": "de"}, got
    assert errors == []


def test_controls_list_shows_car_and_foot_keys(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.click("#settingsbtn")
        car = page.inner_text("#setkeyscar")
        foot = page.inner_text("#setkeysfoot")
        b.close()
    assert "N" in car and "F1" in car, car       # nitro and all keys, from controls.js barEntries('car')
    assert foot.strip() != "", foot
    assert errors == []


def test_mouse_sensitivity_scales_foot_look_and_persists(server):
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        page.click("#settingsbtn")
        set_range(page, "#setmouse", 10)
        got = page.evaluate("() => ({ s: window.__mm.settings().mouse, ls: localStorage.getItem('mm.mouseSens') })")
        page.reload(); page.wait_for_function(READY, timeout=240000)
        kept = page.evaluate("() => window.__mm.settings().mouse")
        b.close()
    assert got == {"s": 10, "ls": "10"} and kept == 10, (got, kept)
    assert errors == []


def test_controls_hidden_on_touch(server):
    with sync_playwright() as p:
        b = p.chromium.launch(args=ARGS)
        page = b.new_context(viewport={"width": 390, "height": 844}, has_touch=True).new_page()
        page.goto(f"{server}/index.html")
        page.wait_for_function(READY, timeout=240000)
        page.click("#settingsbtn")
        shown = page.evaluate("() => ({ mouse: !!document.getElementById('setmouserow').offsetParent, keys: !!document.getElementById('setkeysrow').offsetParent })")
        b.close()
    assert shown == {"mouse": False, "keys": False}, shown
```

The touch setup mirrors `test_hints_row_shows_on_touch` (`tests/test_settings.py:189`); if that test also routes the terrain requests, copy those routes too.

- [ ] **Step 2: Run to verify they fail**

Run: `pytest tests/test_settings.py -k "language_select or controls or mouse" -x`
Expected: FAIL (`#setlang` not found).

- [ ] **Step 3: Implement**

Language: row `#setlanglabel` / `#setlang` (select, options `en` "English", `de` "Deutsch" — fixed endonyms, not translated) in the Display section; `renderSettings` sets `value = window.GG_LANG`; `onchange → window.ggSetLang(v)` (the existing `gg-langchange` listener re-renders).

Controls: `<section class="st-sec"><h2 data-i18n="setControls">Controls</h2>` after Graphics. Row `#setkeysrow` holds two groups with headings `setKeysCar` / `setKeysFoot` and containers `#setkeyscar`, `#setkeysfoot`, caption `setKeysCap`. `renderSettings` fills each container from `barEntries(ctx)` as `capsRow(e.cap) + ' ' + esc(tr(e.label))` per entry (labels from strings, so they follow the language). Row `#setmouserow`: label `setMouse`, range `#setmouse` min 1 max 10, value text `#setmouseval`, caption `setMouseCap`. CSS: `@media (pointer:coarse){#setkeysrow,#setmouserow{display:none!important}}`, key list styled like `#keybar kbd`.

Mouse: `MOUSE = { sens: mouseSensFrom(localStorage mm.mouseSens) }`; `#setmouse.oninput → MOUSE.sens = +v; save; renderSettings()`; `footMouse` calls `footLook(P.th, FOOT.pitch, dx, dy, { ...WALKER, mouse: mouseFactor(WALKER.mouse, MOUSE.sens) })`.

Debug hook: `__mm.settings()` adds `gfx: GFX.tier, lang: window.GG_LANG, mouse: MOUSE.sens`. Update the exact-equality `after` assertion in `test_opens_from_start_and_esc_returns` with `"gfx": "high", "lang": "en", "mouse": 5`.

`setSub` → en `'Sound, graphics, language and controls'`, de `'Ton, Grafik, Sprache und Steuerung'`. New strings — en: `setLanguage: 'Language'`, `setControls: 'Controls'`, `setKeysCar: 'In the car'`, `setKeysFoot: 'On foot'`, `setKeysCap: 'all commands: F1 or Ctrl+P during a run'`, `setMouse: 'Mouse'`, `setMouseCap: 'how fast you look around on foot'`; de: `setLanguage: 'Sprache'`, `setControls: 'Steuerung'`, `setKeysCar: 'Im Auto'`, `setKeysFoot: 'Zu Fuss'`, `setKeysCap: 'alle Befehle: F1 oder Ctrl+P während der Fahrt'`, `setMouse: 'Maus'`, `setMouseCap: 'wie schnell Du Dich zu Fuss umschaust'`.

- [ ] **Step 4: Run**

Run: `node --test tests/` (includes `strings.test.mjs` en/de parity) and `pytest tests/test_settings.py tests/test_controls.py` (foreground)
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add game.js index.html strings.js tests/test_settings.py
git commit -m "feat(settings): language, controls list and mouse sensitivity (#546)"
```

---

### Task 5: Changelog

**Files:**
- Modify: `CHANGELOG.md` (`[Unreleased]` → `### Added`, newest first)

- [ ] **Step 1: Add the entry** (timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`)

```markdown
- `YYYY-MM-DD HH:MM` The **settings** now have separate **Engine** and **Effects** volume, a **Graphics** section with the style and a quality level for slower devices, the language, and the keys plus mouse speed on foot.
```

- [ ] **Step 2: Commit**

```bash
git add CHANGELOG.md
git commit -m "docs(changelog): settings rest (#546)"
```
