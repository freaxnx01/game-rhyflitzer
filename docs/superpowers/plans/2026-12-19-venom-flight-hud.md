# Venom flight HUD Implementation Plan (#2133)

Spec: `docs/superpowers/specs/2026-12-19-venom-flight-hud-design.md`. TDD for pure parts (`node --test`), one Playwright file on the GPU browser (`PW_CDP_ENDPOINT`), foreground only, targeted runs (no full suite). No new dependency. Rebase onto main first; #2278 and #2132 are merged.

### Task 1: Pure flight values
**Files:** `flighthud.js`, `tests/flighthud.test.mjs`
- `flighthud.js` (imports `numberLocale` from `./loading.js`, `looping` from `./plane.js`): `headingDeg(th)` = `bearing()` math (`game.js:10506`), rounded, 360 folds to 0. `loadFactor(prev, cur, dt, G = 9.81)`: 1 if `cur.ground`; velocity `(h cos th, vy, h sin th)`, `h = looping ? v * cos(pitch) : v`; `a = (velCur - velPrev) / dt`; `clamp(hypot(a.x, a.y + G, a.z) / G, -5, 12)`. `smoothG(g, target, dt, rate = 6)`. `verticalSpeed(vy)` = `Math.round(vy) || 0`. `formatG(g, lang, navLang)` one decimal via `numberLocale`; `formatSigned(n)`.
- Tests first: heading N/E/S/W and wrap; steady level flight 1 (+-0.01); 45 deg bank via `stepPlane` 1.41 (+-0.1); pull-up above 1; push-over below; ground exactly 1; clamp; `smoothG` no overshoot; `verticalSpeed(-0.4)` is 0; `formatG(1,'de','de-CH')` `1.0`, `de-DE` `1,0`.

### Task 2: Tape math and HUD layout
**Files:** `hudtape.js`, `tests/hudtape.test.mjs`
- Pure: `tapeTicks(value, { span, step, major })` returns `[{ value, pos, major }]` for every multiple of `step` inside `value +- span / 2`, `pos` -1 .. 1; `headingTicks(deg, opts)` same with wrap (ticks near 0/360 labelled 0..359); `hudLayout(w, h)` returns rects `{ speed, alt, heading, symbol, g, vs, thr }`.
- Tests: ticks for value 1234 span 100 step 10 (count, `pos` 0 at 1234 interpolated, majors every 50); heading 355 shows 0 and 5 right of centre; `hudLayout` at 1280x720, 390x844, 844x390: all rects inside y 27 %..64 % of h, none overlap, tapes left and right of the symbol.

### Task 3: Strings, en and de
**Files:** `strings.js`, `tests/strings.test.mjs`
- Replace `planeAlt` (`strings.js:372`, `:1533`) by `planeLblHdg` HDG / Kurs, `planeLblAgl` AGL / ü. Grund, `planeLblVs` VS / Steigen, `planeLblG` G / G, `planeLblThr` throttle / Gas. Update the key list and the two `planeAlt` assertions (`tests/strings.test.mjs:430-435`); real umlauts.

### Task 4: Distributed cells
**Files:** `index.html`, `game.js`
- `index.html`: `#planeplate` becomes the click-through layer (drop class `plate`; keep `hidden`, `.stall`, `body.hud-off`); children `#fl-nav` (`#fl-hdg`, `#fl-wind`), `#fl-alt` (`#fl-agl`, `#fl-vs`), `#fl-eng` (`#fl-g`, `#fl-thr`) as `.plate` cells per spec table: top centre `top:16px` (`@media (max-width:600px)`: `top:118px`), left and right edge `top:42%`; label small (Barlow Condensed), number Bungee. Delete the `#planeplate.cockpit` and `.cockpit.jet` rules (`:451-452`).
- `game.js`: `PLANE.g = 1` (reset in `planeToStand`, `:8999`); in `stepPlaneMode` (`:9036`) set `PLANE.g = smoothG(...)` after the obstacle nudge; rewrite `stepPlanePlate` (`:9690`): fill the cells from `PLANE.st` (`heliAltitude(...).agl`, throttle %, wind via `windText`); show `#fl-hdg`, `#fl-vs`, `#fl-g` only for the Venom; `.stall`. Remove the two class toggles at `:7128-7129`. Add `g` to `window.__mm.plane()`.

### Task 5: Green HUD canvas and de-duplication
**Files:** `jethud.js`, `index.html`, `game.js`
- `jethud.js`: `drawJetHud(ctx, w, h, data)` draws per spec section 2 from `tapeTicks` / `headingTicks` / `hudLayout`: green `#46ff8c`, `shadowBlur`, tapes with boxed exact numbers, centre caret, flight-path symbol, `G 1.0`, `VS +4`, `R 120`, `THR 60`. No pitch ladder, no horizon line. Canvas sized to window x min(dpr, 2), resized on `resize`; cleared and not drawn when not in HUD mode.
- `index.html`: `<canvas id="jethud">` in `#hud`, click-through, `body.hud-off` hides it; `body.jethud :is(#speedo,#speedplate,#altplate,#fl-alt,#fl-eng,#fl-hdg){display:none}`.
- `game.js`: next to `:7128` toggle `body.jethud` for `PLANE.on && PLANE.kind === 'venom' && v.eye`; call `drawJetHud` from `hud()` (after `stepPlanePlate`) with `st.v * 3.6`, `altitudeAsl(...) ?? agl`, `agl`, heading, `verticalSpeed`, `PLANE.g`, throttle.

### Task 6: Browser test
**Files:** `tests/test_venom_hud.py`, `tests/test_plane.py`, `tests/test_venom_cockpit.py`
- New `tests/test_venom_hud.py` (GPU browser, foreground): Venom chase view: cells `#fl-hdg` (`\d{3}°`), `#fl-vs`, `#fl-g`, `#fl-thr`, `#fl-agl` visible in three different regions (rects pairwise apart); level `plane().g` 0.9..1.2, banked above 1.2; `GG_LANG='de'` labels `Kurs`, `Gas`; Cub: no `#fl-hdg`/`#fl-vs`/`#fl-g` visible, `#fl-agl`, `#fl-thr` apart. Cockpit view (C): `body.jethud`, `#jethud` has green pixels, `#speedo`, `#speedplate`, `#altplate`, `#fl-alt`, `#fl-eng`, `#fl-hdg` not displayed, `#fl-wind` allowed; HUD tapes clear of `cockpitNdc()` bow and glareshield. Rect checks at 1280x720, 390x844 and 844x390 against `#tl`, `#tr`, `#br`, `#pausebtn`, `#speedplate`, touch buttons. No console errors.
- Rewrite the plate rectangle assertions in `tests/test_plane.py` (`:109-131`) and `tests/test_venom_cockpit.py` (`:14-17`, `:114`, `:128`) for the cells.

### Task 7: CHANGELOG and run
**Files:** `CHANGELOG.md`
- `[Unreleased]`, newest first, German entry with indented `- en:` line, `TZ=Europe/Zurich date '+%F %H:%M'`, 1-3 bold keywords: im **Venom-Cockpit** zeigt ein grünes **HUD** Geschwindigkeit, Höhe, Kurs und g-Kraft; ausserhalb stehen die **Flugwerte** verteilt am Bildrand.
- Run foreground: `node --test tests/flighthud.test.mjs tests/hudtape.test.mjs tests/strings.test.mjs tests/plane.test.mjs tests/jet.test.mjs`, then `pytest tests/test_venom_hud.py tests/test_plane.py tests/test_venom_cockpit.py -k "plate or hud or cell"`.
