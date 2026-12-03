# Editor place and postcode search Implementation Plan (#1312)

**Goal:** a region-editor search box; a pick moves the map and centres the frame (same size).
**Architecture:** pure helpers in `api.js` and `geo.js`, DOM controller `editor/search.js`, wired to `commit()` in `editor.js`. Spec: `docs/superpowers/specs/2026-12-03-editor-place-search-design.md`.

## Global Constraints

- Use Test-Driven Development for every task: failing test first, minimum code, refactor; never edit a test to make it green.
- Buildless vanilla ES modules, no new dependency. `textContent` only, never `innerHTML` (labels contain HTML).
- `editor/frame.js` is NOT touched (#1306 edits it). Move the frame only via `commit(rect)`. Append CSS as one block at the end of `editor.css`.
- Node: `node --test tests/editor-*.test.mjs`. Playwright: only `tests/test_editor_search.py`, foreground, network stubbed with `page.route`, never live swisstopo. `test_world.py::test_expired_link_offers_build_again` is red on main (#977).
- Strings: every key in `en` and `de` (no `<`, `>`, `ß`).
- SearchServer with `sr=2056`: `x` is the NORTHING, `y` the EASTING.

## Task 1: Search URL and parsing (`editor/api.js`)

**Files:** modify `editor/api.js`; create `tests/editor-search.test.mjs`.
**Interfaces:** `SEARCH_MIN = 2`, `searchUrl(text, lang)`, `stripLabel(s)`, `parseSearch(json) -> [{label, E, N, origin}]`.

- [ ] Failing test:
```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchUrl, parseSearch, stripLabel } from '../editor/api.js';
const row = (o) => ({ attrs: { label: '<b>Sisseln (AG)</b>', origin: 'gg25', x: 1266924.5, y: 2641072.5, ...o } });
test('searchUrl asks for locations in LV95, only Gemeinden, PLZ and places', () => {
  const u = new URL(searchUrl('  Sisseln ', 'de')), p = u.searchParams;
  assert.equal(u.origin + u.pathname, 'https://api3.geo.admin.ch/rest/services/api/SearchServer');
  assert.equal(p.get('searchText'), 'Sisseln'); assert.equal(p.get('type'), 'locations'); assert.equal(p.get('sr'), '2056');
  assert.equal(p.get('origins'), 'zipcode,gg25,gazetteer'); assert.equal(p.get('lang'), 'de'); assert.equal(p.get('limit'), '8');
  assert.equal(new URL(searchUrl('x', 'fr')).searchParams.get('lang'), 'en');
});
test('stripLabel drops tags and whitespace', () => assert.equal(stripLabel('<b>Basel\n</b> (BL)'), 'Basel (BL)'));
test('parseSearch maps y to E and x to N and strips the label', () =>
  assert.deepEqual(parseSearch({ results: [row()] }), [{ label: 'Sisseln (AG)', E: 2641072.5, N: 1266924.5, origin: 'gg25' }]));
test('parseSearch drops duplicates, out-of-range points, other origins, garbage', () => {
  const rows = [row(), row(), row({ label: 'Far', x: 2641072, y: 1266924 }), row({ label: 'P', origin: 'parcel' }), null, {}];
  assert.equal(parseSearch({ results: rows }).length, 1);
  for (const bad of [null, {}, { results: 'x' }, 'x']) assert.deepEqual(parseSearch(bad), []);
});
```
- [ ] FAIL, then implement in `api.js`:
```js
export const SEARCH_MIN = 2, SEARCH_LIMIT = 8;
const SEARCH_ORIGINS = ['zipcode', 'gg25', 'gazetteer'];
export function searchUrl(text, lang) {
  const u = new URL('https://api3.geo.admin.ch/rest/services/api/SearchServer');
  u.search = new URLSearchParams({ searchText: text.trim(), type: 'locations', origins: SEARCH_ORIGINS.join(','), sr: '2056', limit: String(SEARCH_LIMIT), lang: lang === 'de' ? 'de' : 'en' }).toString();
  return u.toString();
}
export const stripLabel = (s) => s.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
const inLv95Ch = (E, N) => E >= 2485000 && E <= 2834000 && N >= 1075000 && N <= 1296000;
export function parseSearch(json) {
  const rows = json && Array.isArray(json.results) ? json.results : [], seen = new Set(), out = [];
  for (const r of rows) {
    const a = r && r.attrs; if (!a || typeof a.label !== 'string' || !SEARCH_ORIGINS.includes(a.origin)) continue;
    const label = stripLabel(a.label), E = a.y, N = a.x;
    if (!label || seen.has(label) || typeof E !== 'number' || typeof N !== 'number' || !inLv95Ch(E, N)) continue;
    seen.add(label); out.push({ label, E, N, origin: a.origin });
  }
  return out;
}
```
- [ ] PASS. Commit `feat(editor): swisstopo place search URL and parser (#1312)`.

## Task 2: Frame around a point (`editor/geo.js`)

**Files:** `editor/geo.js`, `tests/editor-geo.test.mjs`. `rectAround([E, N], rect)`: same size, centred, on the 250 m grid.

- [ ] Failing test :
```js
test('rectAround keeps the size, centres on the point, sits on the grid', () => {
  assert.deepEqual(rectAround([2641072.5, 1266924.5], [2667000, 1259750, 2669000, 1261750]), [2640000, 1266000, 2642000, 1268000]);
  const r = rectAround([2641072, 1266924], [0, 0, 4000, 3000]); assert.deepEqual([r[2] - r[0], r[3] - r[1]], [4000, 3000]);
});
```
- [ ] FAIL. Implement: `export function rectAround([E, N], [e0, n0, e1, n1]) { const w = e1 - e0, h = n1 - n0, x = snap(E - w / 2), y = snap(N - h / 2); return [x, y, x + w, y + h]; }`. PASS. Commit `feat(editor): rectAround (#1312)`.

## Task 3: Strings (`editor/strings.js`, `tests/editor-strings.test.mjs`)

Keys: `searchLabel` ("Search for a place or postcode" / "Ort oder Postleitzahl suchen"), `searchPlaceholder` ("Place or postcode" / "Ort oder PLZ"), `searchNone` ("No place found." / "Kein Ort gefunden."), `searchError` ("The search is not available right now. Try again later." / "Die Suche ist gerade nicht verfügbar. Versuch es später noch einmal.").

- [ ] Failing test: add the four keys to the key list in the "every error key" test. FAIL. Add to both tables. PASS. Commit `feat(editor): de/en texts for the place search (#1312)`.

## Task 4: The search box

**Files:** create `editor/search.js`, `tests/test_editor_search.py`; modify `editor/index.html`, `editor/editor.css`, `editor/editor.js`.
**Interface:** `createSearch({ input, list, message, t, lang, onPick, fetchJson, debounceMs = 300 }) -> { setEnabled(bool) }`; `fetchJson(url, signal)` defaults to fetch + `r.json()`, throws on non-2xx.

- [ ] Failing tests in `tests/test_editor_search.py`. Use `from test_editor import open_page, Api, umami` (else copy the helpers). After `open_page`, add `page.route("**/api3.geo.admin.ch/rest/services/api/SearchServer*", ...)` (wins over open_page's catch-all), fulfilling `{"results":[{"attrs":{"label":"<b>Sisseln (AG)</b>","origin":"gg25","x":1266924.5,"y":2641072.5}}]}` with `Access-Control-Allow-Origin: *` and counting calls. Every test ends `assert errs == []`:
  1. typing "Sis" then "seln" quickly makes one call; the option reads "Sisseln (AG)"; `#results` has no `b` element.
  2. clicking the option: `__ed.rect()` is `[2640000, 1266000, 2642000, 1268000]`, `#q` shows the label, list hidden, `#buildbtn` enabled.
  3. ArrowDown twice + Enter picks the second of two results; Escape closes, text stays.
  4. empty `results` shows the `searchNone` text in `#searchmsg`; an aborted request shows `searchError`; frame unchanged.
  5. "4334" + Enter (no arrows) picks the first hit.
  6. pressing Build (queued job) disables `#q`.
  7. `lang="de"`, viewport 390x800: placeholder "Ort oder PLZ", request has `lang=de`, `#q` height >= 44, no horizontal scroll.
  8. after a pick, Umami has one `editor-search` event with data exactly `{"origin": "gg25"}`; calls contain neither "Sisseln" nor an LV95 number.
- [ ] FAIL (foreground, this file only), then implement:
  - `index.html`, inside `#top` after `.tag`: `<form id="search" role="search" autocomplete="off" onsubmit="return false"><input id="q" type="search" role="combobox" aria-expanded="false" aria-controls="results" aria-autocomplete="list" enterkeyhint="search" data-i18n-aria="searchLabel" data-i18n-placeholder="searchPlaceholder" disabled><ul id="results" role="listbox" hidden></ul><p id="searchmsg" class="hint" role="status" hidden></p></form>`
  - `search.js`: input below `SEARCH_MIN` hides list and message; else debounce, then `searchUrl(value, lang())` with a new `AbortController` and a sequence number (stale answers dropped). Rows are `<li role="option" id="opt-N">` via `textContent`; click picks. No rows: `t('searchNone')` in `message`; a throw other than abort: `t('searchError')`. ArrowDown/Up move the active option (`aria-activedescendant`, `aria-selected`); Enter picks the active or the first option (request in flight: fetch at once, pick the first row on arrival); Escape closes. A pick sets `input.value` to the label, closes, calls `onPick(row)`. `setEnabled(false)` disables the input and closes. `aria-expanded` follows the list.
  - `editor.js`: loop over `[data-i18n-placeholder]` in `applyStaticStrings`; `const search = createSearch({ ..., lang: () => window.GG_LANG, onPick })` with `onPick = (row) => { if (S.state !== 'edit') return; commit(rectAround([row.E, row.N], S.rect)); map.fitBounds(poly.getBounds().pad(0.6)); track('editor-search', { origin: row.origin }); }`; `search.setEnabled(S.state === 'edit')` in `render()`.
  - `editor.css`, one appended block: `#search` (relative, `flex:1 1 260px`, `max-width:420px`), `#q` (full width, 44 px high, 16 px font), `#results`/`#searchmsg` (absolute under the input, `z-index:1000`), `#results li` (min 44 px high, sun background when selected or hovered); under `@media (max-width:899px)`: `#search{flex-basis:100%;max-width:none}`.
- [ ] Green: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python -m pytest tests/test_editor_search.py`, then `tests/editor-*.test.mjs`. Commit `feat(editor): search for a place or postcode (#1312)`.

## Task 5: CHANGELOG

- [ ] Under `### Added` in `## [Unreleased]`, newest first (refresh the time with `TZ=Europe/Zurich date '+%F %H:%M'`):
  `- `2026-12-03 15:40` Im **Region-Editor** sucht das neue Feld oben nach **Ort** oder **PLZ**: <kbd>↓</kbd> und <kbd>Enter</kbd> wählen ein Ergebnis, die Karte springt dorthin und der Rahmen sitzt in der Mitte.`
- [ ] Run `node --test tests/editor-*.test.mjs`. Commit `docs(changelog): editor place search (#1312)`.
