# Sisseln LCD info boards at the village entrance and exit (#750): design

**Issue:** #750 (milestone `gemeinde-sisseln`, feeds the request to the Gemeinde, #748). **Builds on:** the smiley
speed display (#745, `speeddisplay.js`, `speedDisplayBuild`/`stepSpeedDisplay` at `game.js:2345`/`game.js:2360`,
spec `2026-11-08-sisseln-speed-display-design.md`): same prop pattern — pure placement/content module, one live
`CanvasTexture`, redraw only when the shown key changes, built in the landmark block next to the speed display
(`game.js:2830`) and hidden in 1952.

## Goal

Sisseln has, since a few weeks, two **LCD information boards** for the population, one at the **village entrance**
and one at the **village exit** of the Hauptstrasse. Both go into the game: a landscape LED board on two posts beside
the road, facing the traffic that enters the village there, cycling through a few short pages (welcome, date and
time, Gemeinde notes). Pure village detail: no gameplay, no collision.

## What is there today (measured, `data/world_hochrhein.json`)

- Nothing like it: the only live roadside panel is the speed display at `(1465.45, −158.27)`.
- The Hauptstrasse through Sisseln is one chain of `tertiary` ways from the Smile-Kreisel exit `(1277.3, −147.4)` to
  `(3128.1, −244.7)` (ways 4803548 … 232342876). Buildings within 50 m of the centre line, every 40 m along it:
  0–4 up to s ≈ 118 m (`x 1395`), 13–15 from s ≈ 158 m, still 11 at s ≈ 818 m (`x 2017`, the Lerchenweg junction),
  then 4 at s ≈ 858 m and 0–3 from there on. So the built-up stretch is `x ≈ 1370 … 2030`; outside it are fields.
- West candidate (traffic from the Smile-Kreisel, heading east `u = (0.99870, −0.05088)`): road point
  `(1366.8, −152.4)` (s ≈ 90 m), right of travel (+z), `7.5/2 + 1.2 m` out → foot `(1367.05, −147.46)`:
  1.23 m off the asphalt of way 54827251, nearest building 11.7 m (512632907), no OSM prop within 6 m. It stands
  98 m before the speed display, on the same shoulder.
- East candidate (traffic from the east, heading west `u = (−0.99693, 0.07836)` along way 1238803413): road point
  `(2057.1, −302.24)` (s ≈ 858 m, 40 m east of the Lerchenweg junction), right of travel (−z), `7.0/2 + 1.2 m` out →
  foot `(2056.73, −306.92)`: 1.20 m off the asphalt, nearest building 25.2 m, Bodenackerstrasse ≥ 25 m away, no prop
  within 6 m.
- Game axes: +x east, +z south; right of travel is `n = (−u.z, u.x)` (`busstop.js:76`).

## Design

### 1. Pure module `infoboard.js` (node --test)

No DOM, no three.js. Exports:

- `INFO_BOARDS`: two entries `{ id, x, z, approach }` — `west` (foot and `u` above) and `east`. `approach` is the
  unit direction of the traffic the board faces.
- `BOARD`: `{ w: 2.0, h: 1.2, y: 2.4, depth: 0.15, posts: 0.8, tex: { w: 512, h: 256 }, page: 6 }` — housing size,
  centre height, post offset from centre, canvas size, seconds per page.
- `boardYaw(board)` → `Math.atan2(−approach[0], −approach[1])`: the group's `rotation.y` that turns local +z (the
  LED face) towards the oncoming traffic (same formula as `faceYaw`, `speeddisplay.js:17`).
- `PAGES`: the page list, German only (in-world signage, like the Ortstafeln). Each page is `{ kind, lines }`:
  1. `welcome`: `Willkommen` / `in Sisseln`
  2. `clock`: weekday + date and time, filled from a `Date` (`Di 08.12.2026`, `20:15`), Swiss format via
     `toLocaleDateString('de-CH', …)`-equivalent pure formatting (no locale lookups in the test)
  3. `notice`: `Gemeinde Sisseln` / `www.sisseln.ch`
  4. `notice`: `Vorsicht` / `Schulweg`
- `pageIndex(t, cfg = BOARD)` → `Math.floor(t / cfg.page) % PAGES.length` (t ≥ 0, game-clock seconds).
- `pageLines(index, date)` → the page's text lines; only the clock page reads `date`.
- `boardKey(index, date)` → `` `${index}` `` for static pages and `` `${index}:${HH:MM}` `` for the clock page, so
  the canvas redraws on a page change and once a minute while the clock page shows — never per frame.
- `pageColors(kind)` → `{ bg: '#050607', fg }` with `fg` amber `#ffb000` for text pages and white `#f2f2f2` for the
  clock; pure so the test can pin it.

### 2. The boards (`game.js`)

`infoBoardsBuild()` next to `speedDisplayBuild()`, called on the same `at('smileKreisel')` guard inside
`ERA_COLLECT = true … false` (`game.js:2830`), so the Ehrendingen world has none and 1952 hides them. One shared
canvas + `THREE.CanvasTexture` (`SRGBColorSpace`), drawn by `drawInfoPage(g, w, h, lines, colors)`; both boards
show the same page at the same time, so one texture serves both. Per board, a group in `signs` at
`(x, terrainH(x, z), z)`, `rotation.y = boardYaw(board)`:

- two grey `#9aa0a8` posts (`POLE_R`) at local `x = ±posts`, up to 5 cm under the housing top (`poleTop`, #822);
- anthracite `#2b2f36` housing box `w × h × depth` centred at `y`;
- face: `PlaneGeometry(w − 0.1, h − 0.1)` at local `z = depth/2 + 0.005`, `MeshBasicMaterial({ map })` (unlit LEDs);
- the back stays plain housing.

Drawing: black background, lines centred, Barlow Condensed 700, sized so the longest line fits 90 % of the width
(max 0.38 h per line), plus a faint LED dot grid (every 4 px, 10 % alpha) so it reads as a matrix display.

### 3. Per frame (`game.js`)

`stepInfoBoards(dt)` in `loop` right after `stepSpeedDisplay(dt)` (`game.js:9191`): returns early when the boards
were not built or `ERA.on`; advances `INFOBOARDS.t += dt` (game clock, so a paused game and the capture mode stay
deterministic), computes `index = pageIndex(t)` and `key = boardKey(index, new Date())`; only when the key changes:
redraw, `tex.needsUpdate = true`, `redraws++`.

### 4. Debug hook

`window.__mm.infoBoards = (dt = 0) => { stepInfoBoards(dt); return INFOBOARDS ? { boards: [{ id, x, z, yaw }],
page, key, redraws } : null; }` — steps first, like `__mm.speedDisplay` (`game.js:5760`).

### 5. Tests (targeted only)

- `tests/infoboard.test.mjs` (node --test): `pageIndex` wraps and changes every `BOARD.page` s; `pageLines` for the
  clock page with a fixed `Date` gives `Di 08.12.2026` / `20:15`; `boardKey` is stable within a page and a minute
  and changes across either; `boardYaw` turns +z against `approach` for both boards; `pageColors`; and a data guard
  over `data/world_hochrhein.json` (skipped when missing, like `tests/speeddisplay.test.mjs`): each foot is
  1.0–1.5 m off the nearest asphalt edge, that road is a `Hauptstrasse`, and the board is on the right of its
  `approach`.
- `tests/test_info_boards.py` (Playwright, one file, foreground, `open_page` as in `tests/test_speed_display.py`):
  `__mm.infoBoards()` returns two boards at the spec feet; `infoBoards(6.05)` moves to the next page and bumps
  `redraws` by one; `infoBoards(0)` twice does not redraw; no page errors. Not the full suite.

### 6. Changelog

`CHANGELOG.md` `[Unreleased]` → `### Added`, player voice, Swiss timestamp: at the Sisseln village entrance and exit
two **LCD info boards** now greet you, with the date and time and notes from the Gemeinde.

## Approaches

- **Chosen — fixed hand-placed points in a pure module** (the #745 pattern): two coordinates measured from the world
  file, guarded by a node data test. Small, testable, consistent with the speed display.
- Rejected — new pipeline anchors in `pipeline/anchors.json` + world rebuild: a data build for two props.
- Rejected — placing at OSM `traffic_sign=city_limit` nodes: the world file has none for Sisseln (the Ortstafeln
  are still hand-path only, `game.js:2865`), so it would need pipeline work first.

## Non-goals

- No real Gemeinde announcements (events, dates): the game cannot keep them current, and stale or invented notices
  would misinform the very Gemeinde #748 writes to.
- No coat of arms, no Gemeinde logo (rights unclear).
- No collision, no interaction, no HUD text.
- No English page: the boards are part of the world, like the Ortstafeln and street names.
