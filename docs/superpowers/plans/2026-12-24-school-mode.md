# School mode (#2618) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** A "School mode" block in the debug panel: wireframe, black-and-white, textures off/on, big coordinates, moving light.

**Architecture:** Pure logic in new `schoolmode.js` (no three.js import, tested with `node --test` on fakes). `game.js` wires it to the scene; `index.html` holds the markup, `strings.js` the labels.

**Spec:** `docs/superpowers/specs/2026-12-24-school-mode-design.md`

## Global Constraints

- Buildless, no new dependency. Do not edit `version.js`.
- Do not run Playwright in the pipeline; node tests run, browser tests run in the PR's `Tests` workflow.
- Find each place in `game.js` by the quoted code; line numbers drift.
- Never `$(` at top level above its const (use `document.getElementById`).

## Review Focus

- Default sun vector equals `(-300, 400, -200)` exactly. Task 1, 3.
- Textures on restores every map and colour. Task 1.

### Task 1: Pure school mode logic

**Files:** `schoolmode.js`, `tests/schoolmode.test.mjs`

- [ ] Write failing tests first: `sunOffset(az, el, dist)` returns `[-300, 400, -200]` for the default `defaultSunAngles()`; elevation 90 gives x=z=0; `createFlatColours()` with fake materials `{map:{image}, color:{r,g,b,multiply...}}`: `apply(materials)` sets `map=null`, `needsUpdate=true`; `restore()` puts every map and colour back; a second `apply` on a new material adds only that one; `coordsText({x,z}, lv95)` gives two lines.
- [ ] Implement: `defaultSunAngles()` (derived from `SUN_OFFSET` in `sunlight.js`), `sunOffset(azimuthDeg, elevationDeg, distance)`, `createFlatColours({ averageOf })` (the average-colour sampler is injected so tests need no canvas), `coordsText`.
- [ ] Run `node --test tests/schoolmode.test.mjs` and the full `node --test tests/*.test.mjs`.

### Task 2: Labels and markup

**Files:** `strings.js`, `index.html`, `tests/schoolmode.test.mjs`

- [ ] Failing test: `translate` of each new key (`dbgSchoolTitle`, `dbgSchoolWire`, `dbgSchoolMono`, `dbgSchoolTextures`, `dbgSchoolCoords`, `dbgSchoolSunAz`, `dbgSchoolSunEl`, `dbgSchoolSunReset`) differs between en and de and the de ones contain no `ae/oe/ue` transliteration.
- [ ] Add the keys to both language tables in `strings.js` (near `dbgGroundGrid`). Add a `<div id="debugschool">` block with title, four `aria-pressed` buttons, two range inputs and a Reset, after `#debuggrid` in `#debug`, plus an empty `<div id="schoolcoords" hidden>` overlay with large CSS (font ~6vw, mono, top centre, `pointer-events:none`).
- [ ] Run `node --test`.

### Task 3: Wire it in the game

**Files:** `game.js`

- [ ] Import from `./schoolmode.js`. Add a `SCHOOL` state `{ textures: true, coords: false, az, el }` initialised from `defaultSunAngles()`.
- [ ] In `camTail`, replace the literal `sun.position.set(P.x - 300, base + 400, P.z - 200)` by `const [ox, oy, oz] = sunOffset(SCHOOL.az, SCHOOL.el)` and `sun.position.set(P.x + ox, base + oy, P.z + oz)`.
- [ ] Buttons: Wireframe calls the existing wireframe toggle, Black and white calls `toggleMono`; both reflect state via `aria-pressed` (extend the `MENU_TOGGLES` refresh). Textures button applies/restores `createFlatColours` over all scene materials (traverse `scene`, skip `ShaderMaterial` and sprites); while off, re-sweep every 2 s from the render loop. Sampler: draw `map.image` to a 1x1 canvas, cache per texture, fall back to grey when the image is not ready.
- [ ] Coordinates button shows `#schoolcoords` and fills it from `debugPosition(L && L.origin, P.x, P.z)` in `debugTick` (also when the panel text is folded).
- [ ] Sliders update `SCHOOL.az` / `SCHOOL.el`; Reset restores the defaults.
- [ ] Expose `window.__mm.school = () => ({ ...SCHOOL, sun: sunDir() })` for the browser test.

### Task 4: Browser test, changelog

**Files:** `tests/test_school_mode.py`, `CHANGELOG.md`

- [ ] `tests/test_school_mode.py` following `tests/test_wireframe.py`: open the debug panel, click Textures and assert `__mm.school().textures === false` and a sampled material has `map === null`; click again and assert restored; set the sun sliders, assert `sunDir()` changed, Reset gives `(-300, 400, -200)`; Coordinates shows non-empty text. Commit it; the PR's `Tests` workflow runs it.
- [ ] `CHANGELOG.md` `[Unreleased]` entry in the player-facing style, timestamp via `TZ=Europe/Zurich date '+%F %H:%M'`, bold keywords.
