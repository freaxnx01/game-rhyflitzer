# Altitude in metres above sea level Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show the player's altitude in m ü. M. / m a.s.l. in the HUD in every mode, and each village's altitude on its floating name sign (#539).

**Architecture:** A pure `altitude.js` turns game `y` plus the terrain file's `base` (`REAL.hdr.base`, already parsed from the `.mmh` header) into whole metres and formats them by the OS region. `hud()` writes a desktop plate and a touch line; `villageTex` gets a second line.

**Tech Stack:** Vanilla JS ES modules, three.js sprites, `node --test`, Playwright (python) for the in-browser check.

**Spec:** `docs/superpowers/specs/2026-12-07-altitude-hud-design.md`

## Global Constraints

- Shown height is the body's `P.y` (car, walker, hover, helicopter, loco), never the ground under it.
- Value = `Math.round(y + base)`, `base` = `REAL.hdr.base` (284 Hochrhein, 405 Ehrendingen). No hard-coded base anywhere.
- Negative values are shown honestly (hideout at `BELOW_Y` −600 → −316 in Hochrhein).
- No measured terrain (`REAL` null) → HUD altitude hidden, village signs one line.
- Copy: de `302 m ü. M.`, en `302 m a.s.l.`; label de `Höhe`, en `Altitude`. Numbers via `Intl.NumberFormat(numberLocale(lang, navLang), { maximumFractionDigits: 0 })` (`loading.js:19`).
- Game code lives in `game.js`, markup/CSS in `index.html` (AGENT-NOTES.md, #631). No new dependencies.
- CHANGELOG entry under `[Unreleased]`, timestamped `TZ=Europe/Zurich date '+%F %H:%M'`, written for the player.

## Review Focus

- A language switch while a village sign is on screen: the sign's altitude line must switch language without a reload (Task 3 test).
- `base` missing or not a number in an uploaded `.mmh`: must hide, never show `NaN m` (Task 1 test).
- Values ≥ 1000 m (helicopter over the Jura): grouped per region, `1’050 m ü. M.` in de-CH (Task 1 test).
- `-0` after rounding (`y + base` = −0.3): must print `0`, not `-0` (Task 1 test).
- Narrow desktop window (≤ 900 px, mouse): `#gear` is hidden there, the altitude plate must stay (Task 2 Playwright check).

---

### Task 1: Pure altitude module and strings

**Files:**
- Create: `altitude.js`
- Modify: `strings.js` (en block near `trip:` line 104, de block near line 1069)
- Test: `tests/altitude.test.mjs`

**Interfaces:**
- Produces: `altitudeAsl(y: number, base: unknown) -> number | null`; `formatAltitude(m: number, lang: 'en'|'de', navLang: string) -> string` (number only, no unit); string keys `altitude: (n) => string`, `altitudeLabel: string`.

- [ ] **Step 1: Write the failing test** `tests/altitude.test.mjs`

```js
// #539: the altitude above sea level. node --test tests/altitude.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { altitudeAsl, formatAltitude } from '../altitude.js';
import { translate } from '../strings.js';

test('altitudeAsl_HochrheinGround_AddsBaseAndRounds', () => assert.equal(altitudeAsl(17.6, 284), 302));
test('altitudeAsl_Hideout_NegativeShownHonestly', () => assert.equal(altitudeAsl(-600, 284), -316));
test('altitudeAsl_Ehrendingen_UsesItsOwnBase', () => assert.equal(altitudeAsl(0, 405), 405));
test('altitudeAsl_NoBase_Null', () => {
  for (const b of [undefined, null, NaN, '284', Infinity]) assert.equal(altitudeAsl(10, b), null);
});
test('altitudeAsl_RoundsToMinusZero_ReturnsZero', () => assert.ok(Object.is(altitudeAsl(-284.3, 284), 0)));
test('formatAltitude_GermanWithoutRegion_SwissGrouping', () => assert.match(formatAltitude(1050, 'de', 'de'), /^1['’]050$/));   // Node's ICU prints ', browsers ’
test('formatAltitude_English_GroupedComma', () => assert.equal(formatAltitude(1050, 'en', 'en-GB'), '1,050'));
test('formatAltitude_Negative_KeepsSign', () => assert.match(formatAltitude(-316, 'de', 'de-CH'), /^[-−]316$/));
test('altitudeString_BothLanguages', () => {
  assert.equal(translate('de', 'altitude', '302'), '302 m ü. M.');
  assert.equal(translate('en', 'altitude', '302'), '302 m a.s.l.');
  assert.equal(translate('de', 'altitudeLabel'), 'Höhe');
  assert.equal(translate('en', 'altitudeLabel'), 'Altitude');
});
```

- [ ] **Step 2: Run it** — `node --test tests/altitude.test.mjs` → FAIL (module not found).
- [ ] **Step 3: Implement** `altitude.js` (pure, header comment `// #539 …`): `altitudeAsl` returns `null` unless `typeof base === 'number' && Number.isFinite(base)`, else `Math.round(y + base) || 0` (folds `-0`). `formatAltitude` uses `numberLocale` from `./loading.js`. Add `altitude` and `altitudeLabel` to both language blocks of `strings.js`.
- [ ] **Step 4: Run** `node --test tests/altitude.test.mjs tests/strings.test.mjs` → PASS.
- [ ] **Step 5: Commit** `feat(hud): altitude above sea level as a pure module (#539)`

### Task 2: HUD plate (desktop) and touch line

**Files:**
- Modify: `index.html` — `#bl` (line ~653-675), `#speedplate` (line 676), CSS near `#gear` (line 128) and in the `(pointer:coarse)` block (line ~364-371)
- Modify: `game.js` — import from `./altitude.js`; `hud()` (line 8785)
- Test: `tests/altitude-hud.test.mjs`, `tests/test_altitude_hud.py`

**Interfaces:**
- Consumes: `altitudeAsl`, `formatAltitude`, `tr('altitude', n)`, `tr('altitudeLabel')` (Task 1).
- Produces: DOM ids `#altplate` (plate), `#alt` (its value), `#altline` (touch line); `window.__mm.altitude = () => number | null`.

- [ ] **Step 1: Write the failing source test** `tests/altitude-hud.test.mjs` reading `PAGE_SOURCE` (`tests/source.mjs`): assert it contains `id="altplate"`, `id="alt"`, `id="altline"`, `data-i18n="altitudeLabel"`, `from './altitude.js'`, and that `#altplate` is **not** inside `<div id="gear">` (the substring between `id="gear"` and its closing `</div>\n  </div>` does not contain `altplate`).
- [ ] **Step 2: Run** `node --test tests/altitude-hud.test.mjs` → FAIL.
- [ ] **Step 3: Markup + CSS.** In `#bl`, after `#gear`'s closing tag: `<div id="altplate" class="plate" hidden><span data-i18n="altitudeLabel">Altitude</span> <b id="alt"></b></div>`, styled like `#tripplate`. In `#speedplate`, after `km/h`: `<small id="altline" hidden></small>` (`display:block`, small font, below km/h). In the `(pointer:coarse)` block: `#altplate{display:none}`. Do not add it to the `max-width:900px` rule that hides `#gear`.
- [ ] **Step 4: Wire `hud()`.** Compute `const m = REAL ? altitudeAsl(P.y, REAL.hdr.base) : null`; text = `m === null ? '' : tr('altitude', formatAltitude(m, window.GG_LANG, navigator.language))`. Keep the last text in `HUD.altText` and touch the DOM only when it changes: set `#alt` and `#altline` text, `hidden = m === null` on `#altplate` and `#altline`. Reset `HUD.altText` in `rerenderAll()` (`game.js:8373`) so a language switch re-renders. Expose `window.__mm.altitude = () => (REAL ? altitudeAsl(P.y, REAL.hdr.base) : null)` beside the other `__mm` hooks (~`game.js:5630`).
- [ ] **Step 5: Run** `node --test tests/` → all PASS.
- [ ] **Step 6: Commit and push the branch** `feat(hud): show the altitude above sea level (#539)`
- [ ] **Step 7: Playwright check** `tests/test_altitude_hud.py`, following `tests/test_phone_hud.py` for server/page setup, run in the foreground: (a) 1280×800 desktop: `#altplate` visible, text matches `/^\d[\d’,]* m a\.s\.l\.$|^Altitude/`, and `__mm.altitude()` equals `round(P.y + 284)`; (b) 800×600 mouse: `#altplate` still visible; (c) touch emulation (`has_touch=True, is_mobile=True`): `#altplate` hidden, `#altline` visible; (d) after toggling language (`ggSetLang('de')`), `#alt` ends in `m ü. M.`. Run: `python -m pytest tests/test_altitude_hud.py -q` → PASS.

### Task 3: Village sign altitude line

**Files:**
- Modify: `game.js` — `villageTex` / `villageSprite` / `updateVillageNames` (lines 2832-2838), `gg-langchange` listener (line 8374)
- Test: `tests/test_altitude_hud.py` (extend)

**Interfaces:**
- Consumes: Task 1 functions; `VILLAGE_SIGNS.ground` (`game.js:2832`).
- Produces: `villageTex(t: string, line: string) -> THREE.Texture`; `relabelVillageSigns() -> void`; `window.__mm.villageSprites()` entries gain `alt: number | null`.

- [ ] **Step 1: Extend the Playwright test**: teleport near Sisseln (the existing `__mm` jump hook used by other tests), wait until `__mm.villageSprites()` lists `SISSELN`; assert its `alt` equals `round(ground + 284)` and is between 250 and 450; switch language and assert the sprite's texture was rebuilt (`__mm.villageSprites()` exposes `lang` of the texture, equal to the new language).
- [ ] **Step 2: Run** → FAIL (`alt` undefined).
- [ ] **Step 3: Implement.** `villageTex(t, line)`: grow the canvas from 1024×160 to 1024×240, draw the name exactly as today in the top 160 px, and `line` (`tr('altitude', formatAltitude(...))`) in a ~60 px font centred below; empty `line` → one-line sign as today (keep the 1024×160 canvas then, so the sprite aspect stays). Sprite scale in `updateVillageNames` uses the texture's own aspect (`image.width / image.height`) instead of the fixed `1024 / 160`, keeping the name's world height `l.h` unchanged (scale y = `l.h * image.height / 160`). Store `alt` and `lang` in `sprite.userData`. `relabelVillageSigns()` disposes each sprite's map and assigns a fresh `villageTex`; call it from the `gg-langchange` listener at `game.js:8374`.
- [ ] **Step 4: Run** `node --test tests/` and `python -m pytest tests/test_altitude_hud.py -q` → PASS.
- [ ] **Step 5: CHANGELOG** under `[Unreleased]`, newest first, e.g. ``- `<TZ=Europe/Zurich date '+%F %H:%M'>` The HUD shows your **altitude** in m ü. M. – in the car, on foot, hovering, in the helicopter and in the steam loco – and every **village sign** shows how high the village lies.``
- [ ] **Step 6: Commit** `feat(hud): village signs show their altitude (#539)` and push.

Manual playtest before the PR: car on the Rhine bank ≈ 284-300, helicopter (F) rising climbs, hover on foot, steam loco, hideout below the Hübel negative, Ehrendingen region ≈ 405+, console clean.
