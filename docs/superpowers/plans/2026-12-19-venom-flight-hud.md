# Venom flight HUD Implementation Plan (#2133)

Spec: `docs/superpowers/specs/2026-12-19-venom-flight-hud-design.md`. Lands after #2278. TDD for the pure parts (`node --test`), one Playwright file on the GPU browser (`PW_CDP_ENDPOINT`), run in the foreground. No new dependency. Venom only; the Cub's plate stays as it is. Do not touch the plate's cockpit position rule (#2132, PR#2271) or the wind line (#2183, PR#2266); if either has merged, rebase onto it.

### Task 1: Pure flight values
**Files:** `flighthud.js`, `tests/flighthud.test.mjs`
- New `flighthud.js` (pure, imports only `numberLocale` from `./loading.js`):
  - `headingDeg(th)`: same math as `bearing()` (`game.js:9872`): `((atan2(cos th, -sin th) * 180 / PI) + 360) % 360`, rounded, 360 folds to 0.
  - `loadFactor(prev, cur, dt, G = 9.81)`: if `cur.ground` return 1. Velocity of a state is `(h cos th, vy, h sin th)` with `h = looping ? v * cos(pitch) : v` (import `looping` from `./plane.js`, default cfg). `a = (velCur - velPrev) / dt`; return `clamp(hypot(a.x, a.y + G, a.z) / G, -5, 12)`.
  - `smoothG(g, target, dt, rate = 6)`: `g + (target - g) * min(1, rate * dt)`.
  - `verticalSpeed(vy)`: `Math.round(vy) || 0`.
  - `formatG(g, lang, navLang)`: `Intl.NumberFormat(numberLocale(lang, navLang), { minimumFractionDigits: 1, maximumFractionDigits: 1 })`; `formatSigned(n)`: `+4`, `-3`, `0`.
- Tests first (`MethodName_State_Expected` naming): `headingDeg` for th giving north/east/south/west and 360 wrap; `loadFactor` steady level flight is 1 within 0.01; a steady 45 deg bank turn (build prev/cur with `stepPlane` from `plane.js` at v 60, roll 0.785, 1/60 s) is 1.41 within 0.1; a pull-up (pitch rising) is above 1; a push-over below 1; on the ground exactly 1; clamp holds on a huge spike; `smoothG` never overshoots; `verticalSpeed(-0.4)` is 0 not -0; `formatG(1, 'de', 'de-CH')` and `formatG(1, 'en', 'en-US')` both read `1.0`, and a `de-DE` navLang gives `1,0`.

### Task 2: Strings, en and de
**Files:** `strings.js`, `tests/strings.test.mjs`
- Add `jetPlate: (hdg, agl, vs, g, pct) =>` to both language tables, next to `planeAlt` (`strings.js:370`, `:1526`). en: `` `HDG ${hdg}° · ↑ ${agl} m · VS ${vs} m/s\n${g} g · throttle ${pct} %` ``; de: `` `Kurs ${hdg}° · ↑ ${agl} m · Steigen ${vs} m/s\n${g} g · Gas ${pct} %` ``. `hdg` arrives zero-padded to three digits, `vs` signed, `g` already formatted.
- `tests/strings.test.mjs`: add `'jetPlate'` to the plane key list (line 429) and one assertion per language with sample numbers (`073`, `120`, `+4`, `1.0`, `60`), including the line break.

### Task 3: Wire the plate
**Files:** `game.js`, `index.html`
- `game.js`: import `flighthud.js`. Add `PLANE.g = 1`. In `stepPlaneMode` (`game.js:9036`), after `PLANE.st = s` is final (after the obstacle nudge, next to `syncPlaneP()`), set `PLANE.g = smoothG(PLANE.g, loadFactor(prev, PLANE.st, dt), dt)`; reset to 1 in `planeToStand` (`game.js:8999`).
- `stepPlanePlate` (`game.js:9071`): keep the Cub branch exactly (`planeAlt`). For `PLANE.kind === 'venom'` set `el.textContent = tr('jetPlate', String(headingDeg(s.th)).padStart(3, '0'), agl, formatSigned(verticalSpeed(s.vy)), formatG(PLANE.g, window.GG_LANG, navigator.language), Math.round(s.throttle * 100))` with `agl` from `heliAltitude(...)` as today; `el.classList.toggle('jet', PLANE.kind === 'venom')`.
- `index.html` (`#planeplate`, line 446): add `#planeplate.jet{white-space:pre-line;text-align:center}` and `@media (max-width:600px){#planeplate.jet{font-size:14px}}`. Do not edit the `.cockpit` rules.
- Debug read-back: add `g: PLANE.g` to `window.__mm.plane()` (`game.js:9092`) for the test.

### Task 4: Browser test
**Files:** `tests/test_venom_hud.py`
- GPU browser via `PW_CDP_ENDPOINT`, foreground only, no SwiftShader. Board the Venom (as `tests/test_venom_flight.py` does), take off with `planeSim`, then assert: the plate text matches `HDG \d{3}°` and `VS [+-]?\d+ m/s` and ` g · throttle`; level flight gives `plane().g` within 0.9 .. 1.2; a banked turn (hold `KeyD`) raises it above 1.2; heading in the text equals `heading()` within 1 degree; with `GG_LANG = 'de'` the plate reads `Kurs` and `Gas`; the `#altplate` / `#altline` still show m ü. M.
- Cub check: board the Cub, plate text has no `HDG` and no `VS`.
- Cockpit check: press C to the cockpit view; the plate rectangle does not overlap `cockpitNdc()` panel top or sight (skip this assertion with a clear message if #2132's `cockpitNdc` is not on the branch yet).
- No console errors.

### Task 5: CHANGELOG and run
**Files:** `CHANGELOG.md`
- `CHANGELOG.md` `[Unreleased]`, newest first, one German entry with an indented `- en:` line, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, 1-3 bold keywords, German with real umlauts and capitalised Du: the **Venom** shows **Kurs**, **Höhe über Grund**, g-Kraft, Steigrate and Gas, also in the Cockpit view.
- Run in the foreground: `node --test tests/flighthud.test.mjs tests/strings.test.mjs tests/plane.test.mjs tests/jet.test.mjs`, then `pytest tests/test_venom_hud.py tests/test_plane.py -k "plate or hud"`, targeted only (the full suite takes about 2 h).
