# Zürich PoC: button opens Google Street View at the car (#2162) - Design

Maintainer decision 2026-12-20: **no embedded Google Maps / Street View and no split view** (an embed needs a public API key on a static page). Instead a button and a key open Google Street View in **one dedicated tab** at the car's or flying camera's position and heading, through the keyless Google Maps URLs API.

## Goal

Compare the rendered scene with the real street at the same spot: buildings, streets, bridges, tunnel portals.

## What exists already (reused, not rebuilt)

- `debug.js` (repo root): `gameToLv95(origin, x, z)`, `lv95ToWgs84`, `debugPosition(origin, x, z)` (world to LV95 to WGS84), `streetViewUrl(lat, lon, heading)` which builds `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=<lat>,<lon>&heading=<deg>&pitch=0&fov=90`, and `mapUrls(pos, heading)`.
- `poc/webgpu-zuerich/js/zuerich-map-math.js`: `bearingDeg(th)`, car heading to compass degrees.
- `poc/webgpu-zuerich/js/zuerich-debug.js:100-104` `openMap('street')` already does exactly this, but only inside the F3 debug window (`#debuglinks`, `index.html:114-118`). The new feature makes it reachable without the debug window.
- `main.js:517` passes `flight.viewpoint` as `car`: it gives `root.position` and `heading` of the car, or of the flying camera while flying. Reusing it covers "car / camera".

## Design

- New module `poc/webgpu-zuerich/js/zuerich-streetview.js`, pure part: `streetViewTarget(origin, car)` returns `{ url }` or `null` (no origin or no LV95 origin in the index). It only composes `debugPosition`, `bearingDeg` and `streetViewUrl`. No second conversion.
- A button `#streetview-btn` in the HUD (hud-top-right) and the key **G** ("Google") call the same `openStreetView()`: `window.open(url, 'rhyflitzer-streetview')` with a named target (then `w.opener = null`), so a second press updates the same tab to the current pose instead of opening another one; then `button.blur()` so Enter/Space cannot click it again. `window.open` runs inside a click or keydown, so pop-up blockers allow it.
- When the target is `null`, show a short message through the existing `showSpotLabel`.
- Key check (grep of all `poc/webgpu-zuerich/js/*.js` plus `../../debug.js`, `../../record.js`): used are W A S D N B F J M P H V T R, Shift+F, Shift+R, Tab, Space, Digit1-4, Escape/Enter/arrows/Backspace in the jump dialog, `§` (record), F3 and Ctrl+D (debug), Ctrl+H. **G is free.** The handler goes into the shared keydown in `main.js:573-612` after the `event.repeat || ctrl/meta/alt` guard, so Ctrl+G and a held G do nothing. It must not fire while the jump search field has focus (that field already swallows keys; verify in the test).
- Hint in the footer: `<kbd>G</kbd> Street View`. `hint-spots` style `<span class="hint">`.
- i18n: the PoC UI is German-only today. The new strings (button label and title, hint, "no position" message) get a small `de`/`en` table keyed by `window.GG_LANG` (`i18n.js` is already loaded by `index.html:59`), with a `gg-langchange` listener that relabels the button and hint. Other PoC text stays as it is.
- PoC `CHANGELOG.md` entry under `[Unreleased]`, German with an indented `- en:` line, timestamp via `TZ=Europe/Zurich date '+%F %H:%M'`.

## Acceptance criteria

- [ ] A visible HUD button and the key G open Google Street View in one named tab (`rhyflitzer-streetview`); pressing again updates that same tab to the car's current position and heading, using `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=<lat>,<lon>&heading=<deg>&pitch=0&fov=90`.
- [ ] While flying (F) the position and heading are those of the flying camera.
- [ ] No API key, no iframe, no embedded Google content anywhere.
- [ ] The conversion reuses `debugPosition` / `streetViewUrl`; no second LV95/WGS84 implementation.
- [ ] Ctrl/Alt/Meta+G and a held G do nothing; G typed into the jump search field does nothing.
- [ ] Without a world origin the button does not open a tab and says so briefly.
- [ ] Button, title, footer hint and message exist in de and en and follow the language toggle.
- [ ] Unit test for `streetViewTarget`; the existing debug test stays green.

## Assumptions

- **A1** [high] Reuse `streetViewUrl` from `debug.js`. Rejected: a new URL builder. `debug.js:68` already builds the requested URL.
- **A2** [high] Position source is `flight.viewpoint`, as for the debug window (`main.js:517`). Rejected: reading `camera.position` (orbit/chase cameras sit behind the car and would offset the panorama).
- **A3** [med] Heading is the car's heading (`bearingDeg(car.heading)`), pitch 0, fov 90, as the debug link has it. Rejected: the look-back (B) camera direction.
- **A4** [med] Key G. Rejected: K and U (free too, but G reads as "Google").
- **A5** [low] HUD placement top-right and German-first button text "Street View" (same word in de and en). The exact spot is a layout call for the implementer; keep it clear of `#hud-state`.
- **A6** [low] Only the new strings are i18n'd; translating the whole PoC UI is out of scope.

## Consequences

- Pressing G while driving opens a tab and the browser may take focus; the game pauses input on `blur` only where it already does.
- Where Google has no panorama at the spot, Google Maps shows the nearest one or an error; the game cannot know.
