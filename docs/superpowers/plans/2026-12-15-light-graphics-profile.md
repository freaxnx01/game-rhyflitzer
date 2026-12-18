# Light graphics profile + crash-loop guard Implementation Plan (#2146, part B)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** A `light` profile (fit patches `FIT_N` 2, no field refinement, 1024² shadow map, pixel ratio 1), picked by a crash-loop guard, an iOS / low-memory default or a "Grafik: leicht / voll" setting.

**Architecture:** Pure rules in a new `gfxprofile.js` (node-tested). `game.js` picks the profile once at the top, before `await loadStage('map')`, and reads `GFX` where the four costs are built.

**Spec:** `docs/superpowers/specs/2026-12-15-light-graphics-profile-design.md`

## Global Constraints

- Dispatch after #2147 has merged (both touch `fieldMeshes` in `game.js`).
- `full` must build exactly today's world: `tests/test_world_fingerprint.py` baselines are never re-recorded.
- Storage keys: `mm.gfx` (`light`/`full`), `mm.worldLoading` (`'1'`). Every `localStorage` access in `try/catch`.
- Strings in `strings.js`, en and de. No new dependency, no framework.
- Browser checks in the foreground, only `tests/test_gfx_profile.py` (+ `tests/test_iosinstall.py`), on the GPU browser (`PW_CDP_ENDPOINT`).

---

### Task 1: `gfxprofile.js` rules (TDD)

**Files:** `gfxprofile.js`, `tests/gfxprofile.test.mjs`

- [ ] Write the failing test:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickProfile, profileSettings, GFX_STORE } from '../gfxprofile.js';

const DESK = { query: '', stored: null, loadingLeft: false, ua: 'Mozilla/5.0 (X11; Linux x86_64)', platform: 'Linux x86_64', maxTouchPoints: 0, deviceMemory: 8 };
const IPAD = { ...DESK, ua: 'Mozilla/5.0 (Macintosh)', platform: 'MacIntel', maxTouchPoints: 5 };

test('pickProfile_desktop_full', () => assert.deepEqual(pickProfile(DESK), { profile: 'full', reason: 'default' }));
test('pickProfile_query_winsOverAll', () => assert.deepEqual(pickProfile({ ...IPAD, loadingLeft: true, query: '?gfx=full' }), { profile: 'full', reason: 'query' }));
test('pickProfile_flagLeft_lightCrash', () => assert.deepEqual(pickProfile({ ...DESK, stored: 'full', loadingLeft: true }), { profile: 'light', reason: 'crash' }));
test('pickProfile_stored_winsOverDevice', () => assert.deepEqual(pickProfile({ ...IPAD, stored: 'full' }), { profile: 'full', reason: 'choice' }));
test('pickProfile_ipad_lightDevice', () => assert.deepEqual(pickProfile(IPAD), { profile: 'light', reason: 'device' }));
test('pickProfile_lowMemory_lightDevice', () => assert.deepEqual(pickProfile({ ...DESK, deviceMemory: 2 }), { profile: 'light', reason: 'device' }));
test('pickProfile_noDeviceMemory_full', () => assert.equal(pickProfile({ ...DESK, deviceMemory: undefined }).profile, 'full'));
test('pickProfile_junkStored_ignored', () => assert.equal(pickProfile({ ...DESK, stored: 'ultra' }).reason, 'default'));
test('profileSettings_light', () => assert.deepEqual(profileSettings('light'), { fitN: 2, fieldRefine: false, shadowMap: 1024, pixelRatio: 1 }));
test('profileSettings_full', () => assert.deepEqual(profileSettings('full'), { fitN: 4, fieldRefine: true, shadowMap: 2048, pixelRatio: null }));
test('GFX_STORE_keys', () => assert.deepEqual({ ...GFX_STORE }, { choice: 'mm.gfx', loading: 'mm.worldLoading' }));
```

- [ ] `node --test tests/gfxprofile.test.mjs` → FAIL (module missing).
- [ ] Implement `gfxprofile.js`: header comment `// gfxprofile.js (#2146): ... No DOM, so node --test imports it.`; `GFX_STORE` frozen; `PROFILES` frozen; `pickProfile` checks in order `query` (`/[?&]gfx=(light|full)\b/`), `loadingLeft`, `stored` in `PROFILES`, `isIos(...)` (import from `./iosinstall.js`) or `deviceMemory < 4`, else full; `profileSettings(p)` returns a copy.
- [ ] Test passes; commit `feat(gfx): light/full profile rules (#2146)`.

### Task 2: `fitN` through the terrain (TDD)

**Files:** `hochrhein-terrain.js`, `hochrhein-world.js`, `tests/hochrhein-terrain.test.mjs`

- [ ] Add to `tests/hochrhein-terrain.test.mjs`:

```js
test('createTerrain_fitN_defaultsTo4', () => assert.equal(measured().FIT_N, 4));
test('createTerrain_fitN_2', () => assert.equal(measured({ fitN: 2 }).FIT_N, 2));
```

- [ ] Run → the second fails.
- [ ] `createTerrain({ ..., fitN = 4 })`, `const FIT_N = fitN`. `createHochrheinWorld(data, hooks, { fitN } = {})` passes `fitN` to `createTerrain`. Update both JSDoc blocks.
- [ ] `node --test tests/hochrhein-terrain.test.mjs tests/hochrhein-world.test.mjs` green; commit.

### Task 3: Pick the profile and arm the guard in `game.js`

**Files:** `game.js`

- [ ] Import `pickProfile, profileSettings, GFX_STORE` from `./gfxprofile.js`.
- [ ] Before `await loadStage('map')` (`game.js:241`): read both keys in `try/catch`; `const GFX_PICK = pickProfile({ query: location.search, stored, loadingLeft: loading === '1', ua: navigator.userAgent, platform: navigator.platform, maxTouchPoints: navigator.maxTouchPoints, deviceMemory: navigator.deviceMemory })`; `const GFX = { ...GFX_PICK, ...profileSettings(GFX_PICK.profile), armed: true }`. When `reason === 'crash'` store `mm.gfx = light`. Then store `mm.worldLoading = '1'`.
- [ ] `createHochrheinWorld(HDATA, {...}, { fitN: GFX.fitN })`.
- [ ] `fieldMeshes`: run the `refineDraped` line only `if (GFX.fieldRefine)`.
- [ ] `sun.shadow.mapSize.set(GFX.shadowMap, GFX.shadowMap)` (`game.js:3195`).
- [ ] `applyStyle`: `renderer.setPixelRatio(GFX.pixelRatio ?? St.pixel)`.
- [ ] `node --test tests/worldaccess.test.mjs` green (the new reads are not world queries); commit.

### Task 4: Clear the flag once driveable, crash hint

**Files:** `game.js`, `strings.js`

- [ ] In `frame`, a one-shot: when `GFX.armed`, `endLoading()` has run, one frame has rendered since, and the start car is ready (`tests/conftest.py:32` `start_ready`: `const d = VEHICLES[CHOICE.id]; !d.gltf || ['ready', 'failed'].includes(GLTF_CARS[d.gltf.id]?.state)`) → remove `mm.worldLoading`, `GFX.armed = false`.
- [ ] After `endLoading()`, when `GFX.reason === 'crash'`: `toast(tr('gfxCrashHint'), 8)`.
- [ ] Strings: en `gfxCrashHint: 'The last load did not finish. Graphics are now set to light – change it in Settings.'`, de `gfxCrashHint: 'Das letzte Laden ist abgebrochen. Die Grafik steht jetzt auf «leicht» – umstellen unter Einstellungen.'`
- [ ] `window.__mm.gfx = () => ({ profile: GFX.profile, reason: GFX.reason, fitN: FIT_N, fieldRefine: GFX.fieldRefine, shadowMap: sun.shadow.mapSize.x, pixelRatio: renderer.getPixelRatio(), loading: <read mm.worldLoading> })`.
- [ ] Commit.

### Task 5: Graphics row in Settings

**Files:** `index.html`, `game.js`, `strings.js`

- [ ] In the Display section, after the hints row: label `#setgfxlabel` (`setGfx`), `<select id="setgfx" class="btn small">`, a `#setgfxreload` button (`setGfxReload`, `hidden`) and a caption `#setgfxcap`.
- [ ] `renderSettings`: options `full`/`light` (`setGfxFull`, `setGfxLight`), value = stored choice or the running profile; caption `setGfxCap`; `#setgfxreload` hidden unless the stored choice differs from `GFX.profile`.
- [ ] `$('setgfx').onchange` stores `mm.gfx`, `renderSettings()`. `$('setgfxreload').onclick = () => location.reload()`.
- [ ] Strings: en `setGfx: 'Graphics'`, `setGfxFull: 'full'`, `setGfxLight: 'light'`, `setGfxCap: 'light: for tablets and older devices · applies after a reload'`, `setGfxReload: 'Reload now'`; de `'Grafik'`, `'voll'`, `'leicht'`, `'leicht: für Tablets und ältere Geräte · gilt nach dem Neuladen'`, `'Jetzt neu laden'`.
- [ ] `__mm.settings()` gains `gfx`. Commit.

### Task 6: Browser test

**Files:** `tests/test_gfx_profile.py`, `tests/shard_durations.json`

- [ ] Boot like `tests/test_settings.py` (`boot`, hand-traced layout, `READY`), with tests:
  - `test_query_light_and_full`: `?gfx=light` → `__mm.gfx()` has `fitN 2, fieldRefine False, shadowMap 1024, pixelRatio 1`; `?gfx=full` → `4, True, 2048`; `loading` is `None` after `READY` (poll ≤ 10 s).
  - `test_flag_left_loads_light_with_hint`: set `mm.worldLoading='1'`, reload → `reason 'crash'`, `localStorage['mm.gfx']=='light'`, `#toast` contains "did not finish".
  - `test_settings_switch_and_reload`: open Settings, select `full` → `mm.gfx=='full'`, `#setgfxreload` visible when running light; click → `profile 'full'`.
  - `test_iphone_starts_light`: iPhone UA (from `tests/test_iosinstall.py`) → `reason 'device'`.
  - No page errors in any.
- [ ] Add `"test_gfx_profile.py": 30.0` to `tests/shard_durations.json`.
- [ ] Push the branch, then run in the foreground: `python3 -m pytest tests/test_gfx_profile.py tests/test_iosinstall.py -x`. Green; commit.

### Task 7: CHANGELOG and full node suite

**Files:** `CHANGELOG.md`

- [ ] Under `[Unreleased]` / `### Added`, time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<time>` **Leichte Grafik** für Tablets und ältere Geräte: iPads und Geräte mit wenig Speicher starten damit, und bricht das Laden ab, nimmt der nächste Start sie von selbst. Umstellen unter Einstellungen → **Grafik**.
  - en: **Light graphics** for tablets and older devices: iPads and low-memory devices start with it, and if loading breaks off, the next start switches to it by itself. Change it in Settings → **Graphics**.
```

- [ ] `node --test tests/` green. Commit `docs(changelog): light graphics profile (#2146)`.

### Task 8: Hand-off check (maintainer)

**Files:** none (verification only)

- [ ] PR description asks the maintainer to check on the Android tablet over `chrome://inspect`: `?gfx=light` loads; killing the tab during "Building the world" makes the next start light with the hint; Settings → Graphics → full + reload gives full.
