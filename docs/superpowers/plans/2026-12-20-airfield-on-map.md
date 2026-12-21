# Schupfart airfield on the map (#2267) Implementation Plan

**Goal:** paint the runway strip and the airfield on the minimap and the big map, always. **Spec:** `docs/superpowers/specs/2026-12-20-airfield-on-map-design.md`.
**Rules:** TDD, node tests via `node --test tests/<file>`. No Playwright run (the ~2 h suite is not needed; one targeted browser check only if the PR asks). The pure shapes live in a DOM-free module; `game.js` only paints them. No runway numbers. Do not touch `plane.js` geometry.

### Task 1: Pure airfield shapes

**Files:** `airfieldmap.js`, `tests/airfieldmap.test.mjs`

- [ ] Test first: `airfieldShape(RUNWAY, STAND, 40)` (import both from `../plane.js`) returns `{ strip, outline, label }`. `strip` is 4 corners `[x, z]` forming a rectangle whose long sides are parallel to `a -> b`, length equal to `hypot(b - a)`, width 30. Every strip corner lies inside `outline`; the STAND point lies inside `outline`; `outline` is the strip grown by 40 m on all sides, so its extent along the axis is `length + 80`.
- [ ] Test first: `label` is a point `[x, z]` outside the strip rectangle and within 120 m of the strip centre.
- [ ] Implement `airfieldShape(runway, stand, pad)` as a pure function (no DOM, no three.js), returning plain arrays. Guard: `a == b` throws a clear error. Export `AIRFIELD_PAD = 40`.

### Task 2: Paint it in the map base layer

**Files:** `game.js`

- [ ] Import `airfieldShape, AIRFIELD_PAD` from `./airfieldmap.js` next to the other imports (`game.js:17` imports `RUNWAY` and `PLANE_STAND` already; reuse them). Compute `const AIRFIELD = L ? airfieldShape(RUNWAY, PLANE_STAND, AIRFIELD_PAD) : null;` beside `MAP_NAMES` (`game.js:10066`).
- [ ] In `paintScene` (`game.js:10077`), after the BRIDGES loop and before the dashed rail line, when `AIRFIELD` is set: fill the outline polygon `rgba(120,170,100,.35)` with a 1 px edge `rgba(220,235,200,.8)`, then fill the strip polygon `#cfd8c0`. Convert points with `cp(MX(x), MZ(z))`. Skip it when `seen(...)` says the outline is off the view (`bboxOverlap`, as the other features do). Strip minimum width: after the fill, stroke the strip centre line `a -> b` with `lineWidth = Math.max(3, RUNWAY.width * MS * cv.z)` in the strip colour, so it never gets thinner than 3 px.
- [ ] Draw the label with the village names (inside the `if (L)` label branch, `game.js:10089`): `g.fillText(tr('airfieldName'), ...cp(MX(label[0]), MZ(label[1])))` in the existing name style.

### Task 3: Strings and language switch

**Files:** `strings.js`, `game.js`

- [ ] Add `airfieldName` to `strings.js` in both languages: de "Flugplatz Schupfart", en "Schupfart airfield" (follow the file's existing layout for `de`/`en`).
- [ ] In `game.js`, on `gg-langchange` bump `MAPBASE.ver++` so the cached base layer repaints the label. Reuse an existing `gg-langchange` listener in `game.js` if there is one (grep first) instead of adding a second.
- [ ] Add a debug hook next to `window.__mm.minimapNames` (`game.js:6558`): `window.__mm.airfield = () => AIRFIELD ? { strip: AIRFIELD.strip, outline: AIRFIELD.outline, label: tr('airfieldName') } : null;` so a later browser check can read it.

### Task 4: Changelog and verification

**Files:** `CHANGELOG.md`, `tests/airfieldmap.test.mjs`

- [ ] `CHANGELOG.md` under `## [Unreleased]`, newest first, German with an indented `- en:` line, bold 1-3 keywords, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`: de "Auf der **Karte** und der **Minimap** sind jetzt die **Piste** und das Gelände vom **Flugplatz Schupfart** eingezeichnet, als Landehilfe." / en "The **map** and the **minimap** now show the **runway** and the grounds of the **Schupfart airfield**, as a landing aid."
- [ ] Run `node --test tests/airfieldmap.test.mjs tests/mapcrisp.test.mjs tests/mapzoom.test.mjs tests/plane.test.mjs`; all must pass. Do not run Playwright.
- [ ] Final check by reading the diff: the strip is drawn only in `paintScene`, nothing per frame, no runway numbers, no change in `plane.js`.
