# Jump to Coordinates (#1314) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pasting a Google Maps URL, plain decimal coordinates or DMS coordinates into the J dialog jumps the car there, or says the point is outside the loaded world.

**Architecture:** A new pure module `coordjump.js` parses the text and converts WGS84 → LV95 → game x/z (reusing `wgsToLv95` from `editor/geo.js`). `game.js`'s `jumpRows()` turns a parsed query into one synthetic row; `pickJump()` jumps it through the existing `jumpTo()` (nearest jumpable road, like a minimap click). Analytics reports only the constant `'coords'`.

**Tech Stack:** Vanilla ES modules, `node --test` unit tests, Playwright (pytest) browser test.

**Spec:** `docs/superpowers/specs/2026-12-11-jump-to-coordinates-design.md`

## Global Constraints

- Buildless: no packages, no bundler; `coordjump.js` is a plain ES module imported by `game.js`.
- `coordjump.js` is pure (no DOM, no `window`), so `node --test` imports it.
- The target of a Google Maps URL is the **last** `!3d<lat>!4d<lon>` pair; the `@lat,lon,zoom` viewport is used only when the URL has no `!3d…!4d…` pair and no DMS pair.
- Game frame: `x = E - origin.E`, `z = origin.N - N` (`debug.js:10-13`).
- World extent: `L.bbox` is WGS84 `[lonMin, latMin, lonMax, latMax]`.
- Coordinate rows only in `JUMP.mode === 'jump'` (J), not drive (O) or navi (I).
- Analytics (#1094): a coordinate jump reports `{ target: 'coords' }`, never the numbers.
- Every user-facing string in both `en` and `de` in `strings.js`.
- Playwright tests run in the foreground. CHANGELOG entry under `[Unreleased]`, timestamped `TZ=Europe/Zurich date '+%F %H:%M'`, keys in `<kbd>`.

## Review Focus

- A URL with a malformed `%` escape (e.g. a truncated paste) must not throw — `parseCoords` falls back to the raw text (Task 1 test `parseCoords survives a malformed escape`).
- A landmark search that happens to contain digits (`Bodenackerstrasse 6`) must not become a coordinate row (Task 1 test `parseCoords leaves landmark queries alone`).
- Out-of-range numbers (`123.4, 7.9`) must not produce a row (Task 1 test `parseCoords rejects out-of-range`).
- Enter on an outside-world row must neither jump nor close the dialog (Task 3 Playwright test).
- A world without `origin`/`bbox` (generated/old world) must not crash; the row shows as outside (Task 2 handles via `coordRow` returning `outside: true` when `coordsToGame` is `null`; Task 1 test `coordsToGame needs an origin`).

---

### Task 1: Pure coordinate parser and conversion

**Files:** `coordjump.js`, `tests/coordjump.test.mjs`

**Interfaces:**
- Consumes: `wgsToLv95(lat, lon) -> [E, N]` from `editor/geo.js`.
- Produces (all exported from `coordjump.js`):
  - `parseCoords(text: string) -> { lat: number, lon: number } | null`
  - `coordsToGame(origin: {E, N} | null, lat, lon) -> { x, z } | null`
  - `insideBbox(bbox: [lonMin, latMin, lonMax, latMax] | null, lat, lon) -> boolean` (false without a bbox)
  - `coordLabel(lat, lon) -> string` — 6 decimals, `'47.545800, 7.950813'`

- [ ] **Step 1: Write the failing tests** in `tests/coordjump.test.mjs`

```js
// #1314: coordinates pasted into J -- Google Maps URLs, decimal, DMS. Pure: node --test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCoords, coordsToGame, insideBbox, coordLabel } from '../coordjump.js';
import { lv95ToWgs84 } from '../debug.js';

const URL_1314 = "https://www.google.com/maps/place/47%C2%B032'44.9%22N+7%C2%B057'02.9%22E/@47.5458,7.9501693,19z/data=!3m1!4b1!4m13!1m8!3m7!1s0x47904918299a830f:0x400ff8840197b20!2s4332+Stein!3b1!8m2!3d47.544055!4d7.9551774!16zL20vMDVxYm5y!3m3!8m2!3d47.5458!4d7.950813?entry=ttu&g_ep=EgoyMDI2MTEyMy4wIKXMDSoASAFQAw%3D%3D";
const HOCH = { E: 2639781.3458206826, N: 1266787.080520644 };   // data/world_hochrhein.json origin
const HOCH_BBOX = [7.905, 47.5, 8.03, 47.572];
const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

test('parseCoords picks the last !3d!4d pair of a Google Maps URL (the pin)', () => {
  assert.deepEqual(parseCoords(URL_1314), { lat: 47.5458, lon: 7.950813 });
});

test('parseCoords reads plain decimal pairs', () => {
  assert.deepEqual(parseCoords('47.5458, 7.950813'), { lat: 47.5458, lon: 7.950813 });
  assert.deepEqual(parseCoords('  47.5458 7.950813 '), { lat: 47.5458, lon: 7.950813 });
  assert.deepEqual(parseCoords('-33.9,151.2'), { lat: -33.9, lon: 151.2 });
});

test('parseCoords reads DMS, raw and URL-encoded', () => {
  for (const s of [`47°32'44.9"N 7°57'02.9"E`, '47%C2%B032\'44.9%22N+7%C2%B057\'02.9%22E', '47°32′44.9″N, 7°57′02.9″E']) {
    const p = parseCoords(s);
    assert.ok(p && near(p.lat, 47 + 32 / 60 + 44.9 / 3600) && near(p.lon, 7 + 57 / 60 + 2.9 / 3600), s);
  }
  const sw = parseCoords(`33°52'0"S 151°12'0"W`);
  assert.ok(sw.lat < 0 && sw.lon < 0);
});

test('parseCoords falls back to the viewport of a URL without a pin', () => {
  assert.deepEqual(parseCoords('https://www.google.com/maps/@47.5458,7.9501693,19z'), { lat: 47.5458, lon: 7.9501693 });
});

test('parseCoords leaves landmark queries alone', () => {
  for (const s of ['', 'smile', 'Bodenackerstrasse 6', 'Bodenackerstrasse 10B', '47', 'A3-Brücke Mumpf']) assert.equal(parseCoords(s), null, s);
});

test('parseCoords rejects out-of-range', () => {
  assert.equal(parseCoords('123.4, 7.9'), null);
  assert.equal(parseCoords('47.5, 190'), null);
});

test('parseCoords survives a malformed escape', () => {
  assert.doesNotThrow(() => parseCoords('https://www.google.com/maps/data=!3d47.5458!4d7.950813%E0%A4%A'));
  assert.deepEqual(parseCoords('https://www.google.com/maps/data=!3d47.5458!4d7.950813%E0%A4%A'), { lat: 47.5458, lon: 7.950813 });
});

test('coordsToGame puts the #1314 pin west and south of the Hochrhein origin, round-trip under 1 m', () => {
  const g = coordsToGame(HOCH, 47.5458, 7.950813);
  assert.ok(Math.abs(g.x - -1222.4) < 1 && Math.abs(g.z - 541.7) < 1, JSON.stringify(g));
  const back = lv95ToWgs84(HOCH.E + g.x, HOCH.N - g.z);
  assert.ok(near(back.lat, 47.5458, 1e-5) && near(back.lon, 7.950813, 1e-5));
});

test('coordsToGame needs an origin', () => {
  assert.equal(coordsToGame(null, 47.5, 7.9), null);
  assert.equal(coordsToGame({}, 47.5, 7.9), null);
});

test('insideBbox: the pin is in the Hochrhein world, Zürich is not, no bbox is outside', () => {
  assert.equal(insideBbox(HOCH_BBOX, 47.5458, 7.950813), true);
  assert.equal(insideBbox(HOCH_BBOX, 47.3769, 8.5417), false);
  assert.equal(insideBbox(null, 47.5458, 7.950813), false);
});

test('coordLabel shows 6 decimals', () => {
  assert.equal(coordLabel(47.5458, 7.950813), '47.545800, 7.950813');
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `node --test tests/coordjump.test.mjs`
Expected: FAIL — `Cannot find module '../coordjump.js'`.

- [ ] **Step 3: Implement `coordjump.js`**

Header comment `// #1314: …` and "Pure: no DOM", like `jumptargets.js`. Import `{ wgsToLv95 } from './editor/geo.js'`. `parseCoords` order (spec "Design"): replace `+` with space, `decodeURIComponent` inside try/catch (raw text on error) → last `!3d(num)!4d(num)` match → DMS pair (`D°M'S"` + `[NS]`, then `D°M'S"` + `[EW]`; accept `′`/`″`; seconds may be decimal; S/W negative) → `@(num),(num)` → whole trimmed text `^-?\d+(?:\.\d+)?\s*[,\s]\s*-?\d+(?:\.\d+)?$` → range check (`|lat| ≤ 90`, `|lon| ≤ 180`, finite) else `null`. Return numbers via `Number()`, so `'47.5458'` → `47.5458` exactly (the deepEqual tests rely on it).

- [ ] **Step 4: Run to verify it passes**

Run: `node --test tests/coordjump.test.mjs`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add coordjump.js tests/coordjump.test.mjs
git commit -m "feat(jump): parse Google Maps URLs and coordinates (#1314)"
```

### Task 2: Coordinate row in J, analytics constant, strings

**Files:** `game.js`, `analytics.js`, `strings.js`, `tests/analytics.test.mjs`, `tests/coordjump.test.mjs`

**Interfaces:**
- Consumes: Task 1's `parseCoords`, `coordsToGame`, `insideBbox`, `coordLabel`.
- Produces: in `coordjump.js`, `coordRow(text, origin, bbox) -> { lat, lon, x, z, outside: boolean } | null` (pure; `outside` is true when `coordsToGame` is `null` or `insideBbox` is false; `x`/`z` `null` then); in `analytics.js`, `jumpData(name, 'coords') -> { target: 'coords' }`; strings keys `coordsRow(s)`, `coordsOutside`, `coordsOutsideToast` and the new `jumpSearch` copy.

- [ ] **Step 1: Write the failing tests**

Append to `tests/coordjump.test.mjs` (add `coordRow` to its import):

```js
test('coordRow: inside, outside, no origin, no coordinates', () => {
  const r = coordRow('47.5458, 7.950813', HOCH, HOCH_BBOX);
  assert.equal(r.outside, false);
  assert.ok(Math.abs(r.x - -1222.4) < 1 && Math.abs(r.z - 541.7) < 1);
  assert.equal(coordRow('47.3769, 8.5417', HOCH, HOCH_BBOX).outside, true);
  assert.equal(coordRow('47.5458, 7.950813', null, null).outside, true);
  assert.equal(coordRow('smile', HOCH, HOCH_BBOX), null);
});
```

Append to `tests/analytics.test.mjs`:

```js
test('jumpData: a coordinate jump reports only the constant (#1314, #1094)', () => {
  assert.deepEqual(jumpData('Coordinates 47.545800, 7.950813', 'coords'), { target: 'coords' });
});
```

Append to `tests/coordjump.test.mjs` (import `{ STRINGS } from '../strings.js'` — check the export name at the top of `strings.js` and in `tests/analytics.test.mjs`):

```js
test('coordinate strings exist in en and de', () => {
  for (const lang of ['en', 'de']) {
    const s = STRINGS[lang];
    assert.match(s.coordsRow('47.545800, 7.950813'), /47\.545800, 7\.950813/);
    for (const k of ['coordsOutside', 'coordsOutsideToast', 'jumpSearch']) assert.ok(s[k], `${lang}.${k}`);
  }
  assert.equal(STRINGS.en.coordsOutside, 'outside this world');
  assert.equal(STRINGS.de.coordsOutside, 'ausserhalb dieser Welt');
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/coordjump.test.mjs tests/analytics.test.mjs`
Expected: FAIL — `coordRow` not exported, jumpData returns `{ target: 'Coordinates …' }`, strings missing.

- [ ] **Step 3: Implement**

- `coordjump.js`: `coordRow(text, origin, bbox)` per the Interfaces block.
- `analytics.js:64`: `jumpData` also maps `kind === 'coords'` to `{ target: 'coords' }`.
- `strings.js` en block (beside `jumpSearch`, line ~774): `coordsRow: (s) => \`Coordinates ${s}\``, `coordsOutside: 'outside this world'`, `coordsOutsideToast: 'These coordinates are outside this world'`, `jumpSearch: 'Search landmarks or paste coordinates'`. de block (line ~1851): `coordsRow: (s) => \`Koordinaten ${s}\``, `coordsOutside: 'ausserhalb dieser Welt'`, `coordsOutsideToast: 'Diese Koordinaten liegen ausserhalb dieser Welt'`, `jumpSearch: 'Wahrzeichen suchen oder Koordinaten einfügen'`. If `index.html:722` carries the English placeholder/aria literally, update it to the new en copy too.
- `game.js`: import `{ coordRow, coordLabel } from './coordjump.js'` next to the `jumptargets.js` import (line 28).
  - `jumpRows()` (line ~9233): first line, when `JUMP.mode === 'jump'`: `const c = coordRow(JUMP.q, L && L.origin, L && L.bbox); if (c) return [{ n: tr('coordsRow', coordLabel(c.lat, c.lon)), g: c.outside ? tr('coordsOutside') : null, coords: true, x: c.x, z: c.z, outside: c.outside }];` — the single row replaces the landmarks and the Random spot.
  - `pickJump()` (line 9254): before the `random` branch, `else if (r.coords) { if (r.outside) toast(tr('coordsOutsideToast')); else jumpTo({ n: r.n, x: r.x, z: r.z, kind: 'coords' }); }`. An outside row leaves the dialog open (no `closeJump`).
  - `renderJump()` shows `g` in the side span already (`gLabel` returns `esc(r.g)` for a `g` not in the Gemeinde list) — verify the side span reads `outside this world`; no other change.

- [ ] **Step 4: Run to verify they pass, and the full unit suite**

Run: `node --test tests/*.test.mjs`
Expected: all PASS (in particular any en/de key-parity test in `tests/` still passes).

- [ ] **Step 5: Commit**

```bash
git add coordjump.js game.js analytics.js strings.js index.html tests/coordjump.test.mjs tests/analytics.test.mjs
git commit -m "feat(jump): jump to pasted coordinates from J (#1314)"
```

### Task 3: Browser test and changelog

**Files:** `tests/test_jump.py`, `CHANGELOG.md`

**Interfaces:**
- Consumes: Task 2's J behaviour; `tests/test_jump.py` helpers `open_page`, `rows`, `car`, `needs_world`; `window.__mm.toast()`.
- Produces: nothing for later tasks.

- [ ] **Step 1: Write the browser tests** at the end of `tests/test_jump.py`

```python
URL_1314 = ("https://www.google.com/maps/place/47%C2%B032'44.9%22N+7%C2%B057'02.9%22E/@47.5458,7.9501693,19z/data=!3m1!4b1!4m13!1m8"
            "!3m7!1s0x47904918299a830f:0x400ff8840197b20!2s4332+Stein!3b1!8m2!3d47.544055!4d7.9551774!16zL20vMDVxYm5y!3m3!8m2"
            "!3d47.5458!4d7.950813?entry=ttu&g_ep=EgoyMDI2MTEyMy4wIKXMDSoASAFQAw%3D%3D")


@needs_world
def test_pasted_google_maps_url_jumps_to_the_pin(server):   # #1314
    with sync_playwright() as p:
        b, page = open_page(p, server)
        page.keyboard.press("KeyJ")
        page.fill("#jumpq", URL_1314)
        r = rows(page)
        assert len(r) == 1 and r[0]["n"] == "Coordinates 47.545800, 7.950813"
        page.keyboard.press("Enter")
        assert page.is_hidden("#jump")
        c = car(page)
        assert math.hypot(c["x"] - -1222.4, c["z"] - 541.7) < 80   # nearest jumpable road to the pin (Hochrhein origin)
        b.close()


@needs_world
def test_coordinates_outside_the_world_do_not_jump(server):   # #1314
    with sync_playwright() as p:
        b, page = open_page(p, server)
        before = car(page)
        page.keyboard.press("KeyJ")
        page.fill("#jumpq", "47.3769, 8.5417")   # Zürich
        r = rows(page)
        assert len(r) == 1 and r[0]["g"] == "outside this world"
        page.keyboard.press("Enter")
        assert page.is_visible("#jump")
        assert "outside this world" in page.evaluate("() => window.__mm.toast()")["text"]
        after = car(page)
        assert math.hypot(after["x"] - before["x"], after["z"] - before["z"]) < 1
        b.close()
```

If `window.__mm.jumpList()` does not carry `g` for this row, extend `jumpList` (in `game.js`) to return `g` as it already does for landmark rows — check its definition first.

- [ ] **Step 2: Run in the foreground**

Run: `pytest tests/test_jump.py -k "google_maps or outside_the_world" -v` (generous timeout, never in the background)
Expected: 2 passed. Also run `pytest tests/test_jump.py -k "opens_the_landmark_list or no_match" -v` — still passes (placeholder change does not affect row tests).

- [ ] **Step 3: Changelog entry** under `## [Unreleased]` → `### Added` (create the subsection if missing), newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<timestamp>` Paste a **Google Maps link** or **coordinates** (`47.5458, 7.950813` or `47°32'44.9"N 7°57'02.9"E`) into <kbd>J</kbd> to jump there; a spot outside the map says so instead.
```

- [ ] **Step 4: Commit**

```bash
git add tests/test_jump.py CHANGELOG.md
git commit -m "test(jump): paste a Google Maps URL into J (#1314)"
```
