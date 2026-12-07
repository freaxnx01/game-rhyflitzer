# Hideout info plaques Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every hideout object room shows an info plaque just inside its portal (name, short de/en blurb) and E at the plaque opens the object's Wikipedia article in the game language.

**Architecture:** A new pure module `roominfo.js` holds the plaque's dimensions, its placement, the reach test and the Wikipedia URL builder. Each object descriptor gets an `info` field (strings.js keys + Wikipedia slugs); `roomLayout` places the plaque and its collider. game.js builds the mesh like the Enterprise dedication plaque and wires a new context action `'wiki'` into the E key, the key bar and the phone context button.

**Tech Stack:** Vanilla ES modules, three.js (vendored), `node --test` for the pure modules, Playwright for the in-browser check.

**Spec:** `docs/superpowers/specs/2026-12-07-hideout-info-plaques-design.md`

## Global Constraints

- Buildless: no package, no bundler, no new dependency.
- Pure modules (`roominfo.js`, `rooms.js`, `controls.js`, `strings.js`) stay free of three.js and the DOM.
- Every new string exists in both `STRINGS.en` and `STRINGS.de` (`tests/strings.test.mjs` enforces parity).
- Spokes stay unsigned: no change to `signed: false` or `spokeSigns`.
- The link opens with `window.open(url, '_blank', 'noopener')`, like `openVerein` (`game.js:5101`).
- `INFO = { a: 45, b: -14, w: 8, h: 4.5, lift: 1.2, depth: 0.4, reach: { foot: 5, car: 9, speed: 2 } }`.
- Blurbs: facts only, ≤ 160 characters each language.
- CHANGELOG entry under `[Unreleased]` → `### Added`, timestamped with `TZ=Europe/Zurich date '+%F %H:%M'`, written for the player, E as `<kbd>E</kbd>`.

## Review Focus

- Language switched while standing at the plaque → plaque text and the key-bar label redraw at once, and E opens the *new* language's Wikipedia (URL built at press time, not at build time).
- Driving past the plaque at speed → no `'wiki'` action (speed ≥ `reach.speed`), so E does not pop a tab mid-drive.
- Flying (F) or in the train near the plaque → no `'wiki'` action.
- Leaving the room for the ring / another room → `infoNear()` is `null` (the old room's `ROOM.info` must not stay in reach after `ROOM.built` changes or the level changes).
- Enterprise and Ferris rooms already have a panel at `b: +14` → the info plaque at `b: -14` does not overlap it and the portal lane stays drivable (rooms flood-fill test).

---

### Task 1: `roominfo.js` — placement, reach, URL

**Files:**
- Create: `roominfo.js`
- Test: `tests/roominfo.test.mjs`

**Interfaces:**
- Produces:
  - `export const INFO` (values in Global Constraints)
  - `export function infoPlacement(room: { portal: { c: [x,z] }, frame: { f, v }, y: number }, cfg = INFO) -> { x, z, y, face, colliders: [one box] }` — same maths as `dedicationPlacement` (`enterprise.js:40-45`) with `cfg.b`.
  - `export function infoInReach(info: { x, z }, x: number, z: number, reach: number) -> boolean`
  - `export function wikiUrl(wiki: { en: string, de?: string }, lang: string) -> string`

- [ ] **Step 1: Write the failing tests**

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INFO, infoPlacement, infoInReach, wikiUrl } from '../roominfo.js';
import { DEDICATION, dedicationPlacement } from '../enterprise.js';

const room = { portal: { c: [100, 50] }, frame: { f: [1, 0], v: [0, 1] }, y: -600 };

test('infoPlacement_JustInsideThePortal_LeftOfTheLane_MirrorsTheDedication', () => {
  const p = infoPlacement(room), d = dedicationPlacement(room);
  assert.equal(p.x, 100 + INFO.a); assert.equal(p.z, 50 + INFO.b);
  assert.equal(p.x, d.x); assert.equal(p.z, 50 - (d.z - 50), 'mirrored across the lane');
  assert.equal(p.face, d.face); assert.equal(p.y, -600);
  assert.equal(p.colliders.length, 1);
  const c = p.colliders[0]; assert.equal(c.hd, INFO.w / 2); assert.equal(c.h, -600 + INFO.lift + INFO.h);
});

test('infoPlacement_SameSizeAsTheDedication', () => {
  for (const k of ['w', 'h', 'lift', 'depth']) assert.equal(INFO[k], DEDICATION[k], k);
});

test('infoInReach_InsideAndOutsideTheRadius', () => {
  assert.equal(infoInReach({ x: 0, z: 0 }, 3, 4, 5), true);
  assert.equal(infoInReach({ x: 0, z: 0 }, 3, 4.1, 5), false);
});

test('wikiUrl_FollowsTheLanguage_FallsBackToEnglish_EncodesTheSlug', () => {
  const w = { en: 'Vasa_(ship)', de: 'Vasa' };
  assert.equal(wikiUrl(w, 'de'), 'https://de.wikipedia.org/wiki/Vasa');
  assert.equal(wikiUrl(w, 'en'), 'https://en.wikipedia.org/wiki/Vasa_(ship)');
  assert.equal(wikiUrl({ en: 'Atomium' }, 'de'), 'https://en.wikipedia.org/wiki/Atomium');
  assert.equal(wikiUrl(w, 'fr'), 'https://en.wikipedia.org/wiki/Vasa_(ship)');
  assert.equal(wikiUrl({ en: 'X', de: 'Enterprise_(Raumfähre)' }, 'de'), 'https://de.wikipedia.org/wiki/Enterprise_(Raumf%C3%A4hre)');
});
```

- [ ] **Step 2: Run** `node --test tests/roominfo.test.mjs` — Expected: FAIL (module not found).

- [ ] **Step 3: Implement `roominfo.js`** — header comment in the repo's style (`#609`, pure, unit-tested). `wikiUrl` uses `encodeURIComponent(slug)` but keeps `(`, `)` and `:` readable (encodeURIComponent already leaves `(` `)` unencoded; replace `%3A` back to `:` for `Star_Trek:_Deep_Space_Nine`).

- [ ] **Step 4: Run** `node --test tests/roominfo.test.mjs` — Expected: PASS.

- [ ] **Step 5: Commit** `feat(hideout): add info plaque placement and Wikipedia URL (#609)`

---

### Task 2: Object data, strings, and the room layout

**Files:**
- Modify: `hideout.js` (EIFFEL, ATOMIUM, TITANIC, VASA), `artemis.js` (ARTEMIS), `ferris.js` (FERRIS), `rallyhall.js` (RALLYHALL), `enterprise.js` (ENTERPRISE), `ds9.js` (DS9), `shuttle.js` (SHUTTLE)
- Modify: `strings.js` (en and de blocks)
- Modify: `rooms.js:114-205` (`roomLayout`)
- Test: `tests/rooms.test.mjs`, `tests/strings.test.mjs`

**Interfaces:**
- Consumes: `INFO`, `infoPlacement` (Task 1)
- Produces: each descriptor's `info: { title: string, text: string, wiki: { en: string, de: string } }` (title/text are strings.js keys); `roomLayout(...)` returns `info: { x, z, y, face, colliders, title, text, wiki } | null`; string key `infoMore`, `barWiki`.

Slugs (verified 200, 2026-12-07) and string keys:

| Descriptor | title / text keys | en | de |
|---|---|---|---|
| EIFFEL | infoEiffelTitle / infoEiffelText | Eiffel_Tower | Eiffelturm |
| ATOMIUM | infoAtomiumTitle / infoAtomiumText | Atomium | Atomium |
| ARTEMIS | infoArtemisTitle / infoArtemisText | Artemis_II | Artemis_2 |
| VASA | infoVasaTitle / infoVasaText | Vasa_(ship) | Vasa |
| RALLYHALL | infoRallyTitle / infoRallyText | World_Rally_Championship | Rallye-Weltmeisterschaft |
| FERRIS | infoFerrisTitle / infoFerrisText | Ferris_wheel | Riesenrad |
| TITANIC | infoTitanicTitle / infoTitanicText | Titanic | Titanic_(Schiff) |
| ENTERPRISE | infoEnterpriseTitle / infoEnterpriseText | USS_Enterprise_(NCC-1701-D) | USS_Enterprise_(NCC-1701-D) |
| DS9 | infoDs9Title / infoDs9Text | Star_Trek:_Deep_Space_Nine | Star_Trek:_Deep_Space_Nine |
| SHUTTLE | infoShuttleTitle / infoShuttleText | Space_Shuttle_Enterprise | Enterprise_(Raumfähre) |

Extra strings: `infoMore` en `'More on Wikipedia ↗'` / de `'Mehr auf Wikipedia ↗'`; `barWiki` en `'Wikipedia ↗'` / de `'Wikipedia ↗'`.

- [ ] **Step 1: Write the failing tests** (append to `tests/rooms.test.mjs`; add the import of `INFO` from `../roominfo.js` and `translate`/`STRINGS` from `../strings.js`)

```js
test('roomLayout_EveryObjectRoom_HasAnInfoPlaque_EmptyRoomsNone', () => {
  for (const L of [...rooms, ...rooms2]) {
    if (!L.object) { assert.equal(L.info, null, L.id); continue; }
    assert.ok(L.info, L.id); assert.ok(L.colliders.includes(L.info.colliders[0]), `${L.id}: the plaque is solid`);
    assert.ok(L.info.wiki.en && L.info.wiki.de, L.id);
    for (const lang of ['en', 'de']) for (const k of [L.info.title, L.info.text]) {
      assert.ok(STRINGS[lang][k], `${lang}.${k}`); assert.ok(translate(lang, k).length <= 160, `${lang}.${k} too long`);
    }
  }
});

test('roomLayout_InfoPlaque_DoesNotTouchTheDedicationOrTheFerrisSign_LaneStaysOpen', () => {
  for (const L of [...rooms, ...rooms2].filter(r => r.info)) {
    const other = [L.dedication, L.ferris && L.ferris.sign].filter(Boolean);
    for (const o of other) assert.ok(Math.hypot(o.x - L.info.x, o.z - L.info.z) > INFO.w + 4, L.id);
    assert.equal(blocked(L, L.spawn.x + L.frame.f[0] * 25, L.spawn.z + L.frame.f[1] * 25), false, `${L.id}: the lane past the plaque is free`);
  }
});

test('strings_InfoMoreAndBarWiki_BothLanguages', () => {
  assert.equal(translate('en', 'infoMore'), 'More on Wikipedia ↗');
  assert.equal(translate('de', 'infoMore'), 'Mehr auf Wikipedia ↗');
  assert.equal(translate('de', 'barWiki'), 'Wikipedia ↗');
});
```

Also update the existing assertion at `tests/rooms.test.mjs:357` — the spec adds a second solid panel to the Enterprise room, so the expected count becomes `M.colliders.length + R.dedication.colliders.length + R.info.colliders.length` (message: `'the ship adds no collider; only the two plaques do'`). Likewise `tests/rooms.test.mjs:449` becomes `M.colliders.length + ds9Room.info.colliders.length`. These are spec-driven changes, not test-greening.

- [ ] **Step 2: Run** `node --test tests/rooms.test.mjs tests/strings.test.mjs` — Expected: FAIL (`L.info` undefined).

- [ ] **Step 3: Add `info` to each descriptor, the 22 strings per language, and in `roomLayout`** next to the dedication (`rooms.js:170-172`):
  `const info = room.object && room.object.info ? { ...infoPlacement({ portal: { c: P }, frame: { f, v }, y: Y }), ...room.object.info } : null; if (info) colliders.push(...info.colliders);` and return `info` in the layout object. Blurbs are the builder's wording (facts, ≤ 160 chars); the Atomium blurb may mention the Manneken Pis corner, the DS9 one the docked Defiant.

- [ ] **Step 4: Run** `node --test tests/` — Expected: all PASS (full suite: descriptor tests in other files must still pass with the extra field).

- [ ] **Step 5: Commit** `feat(hideout): info data and plaque layout for every object room (#609)`

---

### Task 3: The `'wiki'` context action

**Files:**
- Modify: `controls.js:78` (`CONTEXT_LABELS`), `controls.js:103-111` (`contextKeyAction`)
- Test: `tests/controls.test.mjs`

**Interfaces:**
- Produces: `contextKeyAction({ ..., infoPrompt = false })` returns `'wiki'` as the lowest-priority branch; `contextLabel('wiki') === 'barWiki'`.

- [ ] **Step 1: Write the failing test**

```js
test('contextKeyAction_WikiOnlyWhenNothingElseIsUp', () => {   // #609
  assert.equal(contextKeyAction({ infoPrompt: true }), 'wiki');
  assert.equal(contextKeyAction({ stopPrompt: true, infoPrompt: true }), 'timetable');
  assert.equal(contextKeyAction({ boardPrompt: true, infoPrompt: true }), 'board');
  assert.equal(contextKeyAction({ indoors: true, infoPrompt: true }), 'leave');
  assert.equal(contextKeyAction({}), null);
  assert.equal(contextLabel('wiki'), 'barWiki');
});
```

- [ ] **Step 2: Run** `node --test tests/controls.test.mjs` — Expected: FAIL.
- [ ] **Step 3: Implement** the parameter and the label.
- [ ] **Step 4: Run** `node --test tests/` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(controls): E opens Wikipedia at an info plaque (#609)`

---

### Task 4: Mesh, reach and the E key in game.js; changelog; browser check

**Files:**
- Modify: `game.js` — `ROOM` (`:3797`, add `info: null`), room teardown (`:3970`, `ROOM.info = null`), `roomMeshes` (`:3982`, `if (R.info) roomInfo(group, R);`), next to `roomDedication` (`:4227-4244`), `contextAction` / `runContextKey` (`:5105-5111`), `gg-langchange` listener (`:8374`), `window.__mm` debug hook
- Modify: `CHANGELOG.md`

**Interfaces:**
- Consumes: `INFO`, `infoInReach`, `wikiUrl` (Task 1); `R.info` (Task 2); `'wiki'` / `infoPrompt` (Task 3)
- Produces: `roomInfo(group, R)`, `drawInfo(g, w, h)`, `relabelInfo()`, `infoNear() -> ROOM.info | null`, `openWiki()`, `window.__mm.info() -> { x, z, title, url, near } | null`

- [ ] **Step 1: `roomInfo(group, R)`** — same panel, posts and canvas face as `roomDedication`, reading `INFO` and `R.info`; `userData.role = 'info'`; stores `ROOM.info = { tex, x, z, face, title, text, wiki }`. `drawInfo` draws: gold frame as the dedication, `tr(title)` large, `tr(text)` wrapped to the panel width (measureText word wrap, ≤ 4 lines), `tr('infoMore')` at the bottom in `#c9a45c`. `relabelInfo()` mirrors `relabelDedication()` and joins the `gg-langchange` listener.

- [ ] **Step 2: `infoNear()`** — returns `ROOM.info` only when `ROOM.info && ROOM.built !== null && LEVELS.id === ROOM.layouts[ROOM.built].id && !FLY.on && !TRAIN.on`; on foot `infoInReach(ROOM.info, P.x, P.z, INFO.reach.foot)`; in the car additionally `Math.hypot(P.vx, P.vz) < INFO.reach.speed` and `INFO.reach.car`. `contextAction()` passes `infoPrompt: !!infoNear()` on foot and appends `: infoNear() ? 'wiki'` in the car branch. `runContextKey` handles `a === 'wiki'` → `openWiki()`, which calls `window.open(wikiUrl(ROOM.info.wiki, window.GG_LANG), '_blank', 'noopener')` — URL built at press time.

- [ ] **Step 3: Debug hook** `window.__mm.info = () => ROOM.info && { x: ROOM.info.x, z: ROOM.info.z, title: tr(ROOM.info.title), url: wikiUrl(ROOM.info.wiki, window.GG_LANG), near: !!infoNear() }`.

- [ ] **Step 4: CHANGELOG** under `[Unreleased]` → `### Added`:
  `` - `<TZ=Europe/Zurich date '+%F %H:%M'>` Every hideout room now has an **info plaque** just inside the portal; press <kbd>E</kbd> beside it to read about the object on **Wikipedia**. ``

- [ ] **Step 5: Run** `node --test tests/` — Expected: PASS. Commit `feat(hideout): info plaque mesh and E for Wikipedia (#609)` and **push the branch before the browser check**.

- [ ] **Step 6: Browser check (foreground, never backgrounded)** with Playwright against `python3 -m http.server`: jump into the Eiffel room (via the J dialog or the existing room debug hooks), walk/teleport to the plaque, then assert `__mm.info().near === true`, `__mm.keybar().action === 'wiki'`, `__mm.info().url === 'https://en.wikipedia.org/wiki/Eiffel_Tower'` with `gg-lang` = en; after `ggSetLang('de')` the url is `https://de.wikipedia.org/wiki/Eiffelturm` and `__mm.keybar().text` contains `Wikipedia`; pressing E opens a popup (`page.expect_popup()`) with that URL. Teleport 30 m away → `near === false`. Console stays free of errors.

- [ ] **Step 7: Commit** any fixes from the check.
