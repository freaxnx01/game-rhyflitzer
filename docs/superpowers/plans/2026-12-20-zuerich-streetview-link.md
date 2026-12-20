# Zürich PoC: Street View button (#2162) Implementation Plan

Spec: `docs/superpowers/specs/2026-12-20-zuerich-streetview-link-design.md`. Buildless vanilla JS; node tests for the pure part.

**Process rules for the implementer**
- Commit and push the branch and open the draft PR BEFORE any Playwright run.
- Run Playwright in the foreground, targeted, via the GPU browser (`PW_CDP_ENDPOINT`), only the one new test file. Not the full suite.
- Reuse `debugPosition`, `streetViewUrl` from `debug.js` and `bearingDeg` from `zuerich-map-math.js`. Do not write a second LV95/WGS84 conversion.
- Do not add an API key, an iframe or any embedded Google content.

### Task 1: Pure target builder (TDD)

**Files:** `poc/webgpu-zuerich/js/zuerich-streetview.js`, `tests/poc-zuerich-streetview.test.mjs`

- [ ] Write failing tests first: with origin `{E: 2683000, N: 1248000}`, a car at x 0, z 0, heading 0 gives a URL starting `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=47.` with `heading=` equal to `Math.round(bearingDeg(0))`; the viewpoint lat/lon equals `debugPosition(origin, 0, 0)` to 6 decimals; another x/z moves lat/lon; `origin` null or without `E`/`N` returns `null`; the URL contains no `key=`.
- [ ] Implement `streetViewTarget(origin, car)` returning `{ url }` or `null`, composed only of `debugPosition`, `bearingDeg`, `streetViewUrl`. Also export `STREETVIEW_KEY = 'KeyG'` and `isStreetViewKey(event)` (true for plain G: no ctrl/meta/alt, not `repeat`).
- [ ] Test `isStreetViewKey` (plain G true; Ctrl+G, Alt+G, repeat, other keys false).
- [ ] Run `node --test tests/poc-zuerich-streetview.test.mjs`, all green.
- [ ] Commit `feat(poc): Street View target from the car position (#2162)`.

### Task 2: Strings de + en

**Files:** `poc/webgpu-zuerich/js/zuerich-streetview.js`, `tests/poc-zuerich-streetview.test.mjs`

- [ ] Failing test: `streetViewStrings('de')` and `('en')` have `button`, `title`, `hint`, `noPosition`, none empty; an unknown language falls back to `en`.
- [ ] Add the table in the module (de: "Street View", "Google Street View an dieser Position öffnen (neuer Tab)", "Street View", "Keine Position bekannt"; en: the English equivalents). Add `currentLang()` reading `window.GG_LANG` with `en` fallback.
- [ ] Run the node test, green. Commit.

### Task 3: Markup, wiring and key

**Files:** `poc/webgpu-zuerich/index.html`, `poc/webgpu-zuerich/js/main.js`, `poc/webgpu-zuerich/css/style.css`

- [ ] In `index.html` add `<button id="streetview-btn" type="button">` in `.hud-top-right` and `<span class="hint" id="hint-streetview"><kbd>G</kbd> <span></span></span>` to the footer hints (next to `J Suchen`). Style it in the PoC stylesheet like the existing `.hud` buttons (find the file under `poc/webgpu-zuerich/css/`).
- [ ] In `main.js` import the module; add `openStreetView()`: `streetViewTarget(meta.origin ?? index.origin, flight.viewpoint)`; on `null` call `showSpotLabel(strings.noPosition)`; else `const w = window.open(url, 'rhyflitzer-streetview'); if (w) w.opener = null;` — a **named target**, so every press reuses and updates the same Street View tab (maintainer decision 2026-12-20). No `noopener` feature: with it the browser opens a fresh tab every time.
- [ ] Button click calls `openStreetView()` then `blur()`. In the shared keydown (`main.js:573-612`) add the `isStreetViewKey` branch after the repeat/modifier guard and before `else return;`; it must not break the existing `applyLook()` fall-through.
- [ ] Fill button and hint text from `streetViewStrings(currentLang())` at start and on `gg-langchange`.
- [ ] Verify with `grep -rn "KeyG" poc/webgpu-zuerich/js/` that G is bound only here.
- [ ] Commit `feat(poc): Street View button and G key (#2162)`.

### Task 4: Browser test and changelog

**Files:** `tests/test_zuerich_streetview.py`, `poc/webgpu-zuerich/CHANGELOG.md`

- [ ] Playwright test (GPU browser via `PW_CDP_ENDPOINT`, fallback only if unset): load the PoC, wait for the world, stub `window.open` to record calls, press G, assert one call whose URL starts with `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=`; click `#streetview-btn`, assert a second call with the same target `rhyflitzer-streetview`; press Ctrl+G, assert no third call; toggle language, assert the button text changes.
- [ ] Add the `[Unreleased]` entry (German, indented `- en:` line, Zurich timestamp, 1-3 bold keywords, `<kbd>G</kbd>` for the key).
- [ ] Run the new test file and `node --test tests/debug.test.mjs`, green. Commit `docs(poc): changelog for the Street View button (#2162)`.
