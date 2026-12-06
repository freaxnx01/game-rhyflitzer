# Christmas tree with an Advent calendar (#1422): design

## Intent

In December a **big decorated Christmas tree** stands in the Hochrhein world. Driving up to it and pressing <kbd>E</kbd>
opens an **Advent calendar** with 24 doors; today's door (and every door already due) gives a **car gift**: a timed
boost, stronger nitro, winter grip, moon gravity or a sparkle trail. The gifts are fun and temporary, never a permanent
stat. It ships **in December 2026**: on day one of the feature doors 1 to 6 are already due, so every due door can be
opened in catch-up, future doors never.

## Design

### Site: the meadow east of the vehicle depot, (490, 170)

The tree stands on the open meadow **between the depot's east end and the service road at x ≈ 512** (`depot.js:10`:
strip x 335..465 plus the 3 m apron of the #1424 slab; road points `(512, 52)..(511, 393)` in
`data/world_hochrhein.json`). Checked against the world file: no building, prop, car park, field polygon or water within
40 m (nearest buildings at (584, 213) and (448, 22)); the Sprungschanze at (265, -50) and the Plattform at (305, 427) are
far off. The car reaches it straight off the road (21 m), and from the depot's J landing (337.7, 170, facing east) the
tree closes the view down the vehicle rows. `free()` (`game.js:1329`) gets an `inAdventSite(x, z, rad + 3)` clause like
`inDepot`, so trees and props keep off a 12 m circle.

### When it shows: `advent.js` decides once at build

- `adventFor(date, param)` → `{ shown, day, year }`. `shown` from **1 December to 6 January** by local date
  (`seasonYear` = the December year, so Jan 1–6 2027 belong to 2026). `day` = the calendar day in December clamped to
  1..24; from 25 December to 6 January `day = 24` (every door openable). Outside the window `shown = false, day = null`.
- `?advent=N` (1..24) forces the tree on with that day; `?advent=0` forces it off; like `?snow=` (`game.js:228`).
  `?advent=1` is the test page.
- `ADVENT_ON = REGION.id === 'hochrhein' && !REGION.generated && adventFor(...).shown` beside `DEPOT_ON` (`game.js:1321`).
- 1952: the tree is built under `ERA_COLLECT = true` like the Hallenbad (`game.js:2667`), its J entry carries
  `modern: true`, the hint checks `!ERA.on`. So <kbd>Ctrl</kbd>+<kbd>Y</kbd> hides it.

### The tree (`adventtree.js`, geometry only; `game.js` glues)

- Crown: `tieredCone(SPRUCE_TIERS.fine.tiers, segments 10)` from `treegeo.js:60` scaled to **18 m high, 7 m wide**,
  one `MeshLambertMaterial` in the spruce green, tinted via `snowTreeHSL(.., SNOW)` on snow days (#1318).
- Trunk: one cylinder, 1.2 m, 2 m tall, brown.
- Baubles: **one `InstancedMesh`** of ~120 `IcosahedronGeometry(0.35, 0)` in the four `GIFT_COLOURS` (`game.js:3212`),
  placed on the cone surface by a seeded `mulberry32(1422)` (never `rr()`/`rnd()`, #439).
- Lights: **one `InstancedMesh`** of ~160 `IcosahedronGeometry(0.12, 0)`, `MeshBasicMaterial` warm yellow (unlit, so it
  reads as glowing in every look), the whole material's colour breathing with `0.75 + 0.25 * sin(t)` once per frame (one
  colour set, no per-instance work).
- Star: a flat five-point `ShapeGeometry`, gold `MeshBasicMaterial`, on top, slowly turning (one rotation per frame).
- Six static gift boxes under the tree, the hunt's box look (box + ribbon), in a ring r = 4 m.
- Solid: one `addOBB` 2.6 × 2.6 m around the trunk (the car may drive under the lower branches); 6 draw calls in total.

### Calendar flow

1. Within `ADVENT.reach = 14 m` of the trunk `contextAction()` (`game.js:5066`) returns `'advent'` (after `board`
   and `timetable`), the key bar and `#tE` show `barAdvent` ("Adventskalender"/"Advent calendar", `controls.js:78`).
2. <kbd>E</kbd> / tap opens `#advent`, a dialog in the `#timetable` style (`index.html:1090`): a 4 × 6 grid of door
   buttons 1..24, shuffled order by a fixed table so it looks like a calendar; title "Adventskalender", footer ✕ Esc.
   The dialog swallows the game keys like `#jump` (`game.js:4447`); Esc closes, Enter opens the lowest due door.
3. Door states: **locked** (day > today: greyed, `disabled`, no action), **due** (≤ today and not opened: bold, red,
   clickable), **opened** (shows the gift's icon and line, not clickable). Catch-up = every due door is clickable; on
   2026-12-06 that is doors 1 to 6. One click per door, ever.
4. Opening: `SFX.present()`, confetti at the tree (`burstConfetti`), the gift's toast via `toastBig`, the gift starts,
   state saved. Opened days persist in `localStorage['mm.advent.<year>']` as a JSON array `[1, 3, 6]`.
5. Not offered (no `'advent'` action, no hint) while `NET.session` is set or `ERA.on`.

### Gifts (`advent.js`, `GIFTS[24]`, fixed table, same for everyone)

| kind | effect | duration |
|---|---|---|
| `turbo` | nitro while on the gas, like the hunt's turbo (`SURP.turbo`, `game.js:5973`) | 90 s |
| `nitro` | stronger nitro: `topNitro`, `accelNitro` × 1.25 | 180 s |
| `grip` | winter tyres: `grip` × 1.5 | 180 s |
| `moon` | gravity 0.35 (the hunt's moon) | 60 s |
| `sparkle` | a glitter trail: the confetti cloud puffs behind the moving car every 0.4 s | 300 s |
| `repair` | damage to 0, plus 60 s `turbo` (so no door feels empty) | — |

Day order: 1 turbo, 2 sparkle, 3 grip, 4 nitro, 5 moon, 6 turbo, 7 sparkle, 8 grip, 9 nitro, 10 repair, 11 moon,
12 turbo, 13 sparkle, 14 grip, 15 nitro, 16 turbo, 17 moon, 18 sparkle, 19 grip, 20 nitro, 21 turbo, 22 sparkle,
23 moon, **24 = all of turbo, nitro, grip, sparkle for 300 s**. Timers live in `GIFT = { turbo, nitro, grip, moon,
sparkle }` (seconds), ticked by `tickGifts(GIFT, dt)` in the sim step, next to `SURP`; `giftDrive(VEH.drive, GIFT)`
returns the drive values used at `game.js:5977`; `gravityScale` takes `max(SURP.moon, GIFT.moon)`. Timers run in
every single-player mode, survive a mode change and the start screen, and end on reload.

### Fairness

- **Multiplayer:** while `NET.session` is set the calendar is not offered and `tickGifts` is not called (a running gift
  pauses and resumes after the session); `giftDrive` is bypassed. Remote cars never see a gift.
- **Timed runs** (trial, blitz, delivery, hunt): a drive gift (`turbo`, `nitro`, `grip`, `moon`) active at any moment
  of the run sets `R.gifted = true`, which joins the `clean` test in `finish()`/`endHunt()` (`game.js:6303`, `:6305`) and
  the delivery best: no record with a boost. `sparkle` is cosmetic and does not flag.

### Hint and analytics

- `place('advent', ['KeyE'], { touchSel: '#tE', icon: '🎄' })` in `hints.js:42` style, spot = `ADVENT_ON && !ERA.on &&
  !NET.session && distance ≤ 60 m`; strings `hintAdvent`.
- One Umami event `advent-door` `{ day, gift }` (`umamiTrack`, `game.js:9042` style): public ids only, no position,
  within the README privacy wording ("which features are used").

### Test hooks

`window.__mm.advent()` → `{ on, day, year, opened: [...], near, timers: { ...GIFT }, tree: { x, z, shown, drawCalls },
dialogOpen }`; `window.__mm.adventOpen(day)` opens a door as a click would (returns the gift kind or null).

## Goals

- A big, cheap, decorated tree at (490, 170) from 1 December to 6 January, with the J entry "Weihnachtsbaum" (Eiken).
- `E` at the tree opens a 24-door calendar; every due door opens once; future doors never; state survives a reload.
- Each door gives one of the timed car gifts above; day 24 gives the finale.
- Multiplayer and best times stay fair (not offered in a session; a drive gift blocks a record).
- `?advent=N|0` for tests and screenshots; 1952 hides the tree; de/en strings.

## Non-goals

- Gifts in generated editor worlds or the Ehrendingen region (the site is a fixed Hochrhein point).
- Permanent upgrades, unlocks or a progression system (#1422's first idea, dropped in the addendum).
- Falling snow, a night sky, sound beyond `SFX.present()`, a Santa hat or paint on the car models.
- Synchronising gifts over the relay.
- A hub card change or a screenshot change.

## Acceptance Criteria

- [ ] `adventFor`: Nov 30 → `shown false`; Dec 1 → `{ shown: true, day: 1 }`; Dec 6 → `day 6`; Dec 24 → 24; Dec 25
      and Jan 6 → `shown true, day 24`, `year` = the December year; Jan 7 → `shown false`.
- [ ] `adventFor(anyDate, '12')` → `shown true, day 12`; `'0'` → `shown false`; `'99'`/`'x'` → ignored (date rule).
- [ ] `doorState(day, opened, door)`: `'locked'` for door > day, `'opened'` for an opened door, else `'due'`;
      `openDoor` refuses locked and opened doors, returns the gift for a due door; `GIFTS.length === 24`, day 24 has
      four kinds, every kind is one of the six.
- [ ] `tickGifts` never goes below 0; `giftDrive(D, zero timers) === D`; `nitro` raises `topNitro` and `accelNitro`
      only; `grip` raises `grip` only; `loadOpened`/`saveOpened` round-trip and tolerate a blocked store and garbage.
- [ ] `inAdventSite(490, 170, 0)` true, `(520, 170, 0)` false; `landmarkEntries` lists "Weihnachtsbaum" with
      `modern: true` only when passed `advent: true`.
- [ ] `?advent=6` page: `__mm.advent().on === true`, `day === 6`, `tree.shown`, and a jump to "Weihnachtsbaum" puts the
      car within 30 m of (490, 170); `contextAction` gives `'advent'` there and <kbd>E</kbd> shows `#advent`.
- [ ] In that dialog door 7 is `disabled`, door 3 is enabled; clicking 3 sets `opened` to `[3]` in state and in
      `localStorage['mm.advent.2026']`, starts `timers.grip > 0`, and door 3 is disabled afterwards; a reload keeps `[3]`.
- [ ] `?advent=0` page: no tree, no J entry, `contextAction` at (490, 170) is null; `?advent=6` after
      <kbd>Ctrl</kbd>+<kbd>Y</kbd>: the tree is not shown and "Weihnachtsbaum" is not in the J list.
- [ ] `__mm.advent().tree.drawCalls <= 6`; no page errors; `tests/test_depot.py` and `tests/test_jump.py` stay green.
- [ ] `CHANGELOG.md` `[Unreleased]` has a German player entry.

## Assumptions

- **A1** [med] The tree stands on the meadow east of the depot at (490, 170), not on a village square. Rejected:
  in front of the Gemeindehaus Sisseln (1707, -424): dense houses and OSM props 10 m around, collision risk, no
  `free()` zone; Smile-Kreisel centre (1270, -148): the smiley radar stands there and a roundabout is carriageway.
  evidence: `depot.js:10`, `landmarks.js:43`, `game.js:1329`
- **A2** [med] The tree stays up to 6 January and from 25 December every door is openable (`day = 24`). Rejected:
  tree only 1–24 December (a tree gone on Christmas Day looks like a bug to a kid). evidence: `trees.js:34`
- **A3** [high] Catch-up = every due door is clickable, one click each, in any order. Rejected: one door per real day
  from now (6 doors would never open), auto-open of past doors (no surprise). evidence: issue addendum
- **A4** [high] Gifts are timed effects in seconds, like the hunt's `SURP`, ending on reload; nothing permanent.
  Rejected: permanent stat increases (multiplayer and best times). evidence: `presents.js:95`, `game.js:6105`
- **A5** [med] Gift per day is a fixed table (same for every player, kids can compare). Rejected: a day-hash random
  gift (snow.js style): harder to test, no shared "what did you get". evidence: `snow.js:9`
- **A6** [med] In a multiplayer session the calendar is simply not offered and timers pause; in timed single-player runs
  a drive gift blocks the record via `R.gifted`, the run itself continues. Rejected: cosmetic-only gifts everywhere
  (the user asked for boosts), gifts fully off in races (a kid would not understand why the door did nothing).
  evidence: `game.js:6305`, `:7777`
- **A7** [med] Hochrhein world only, `modern: true` so 1952 hides it. Rejected: a tree per generated world (needs a site
  rule), showing it in 1952 (the depot it belongs to is modern). evidence: `game.js:1321`, `landmarks.js:43`
- **A8** [low] `?advent=N` forces a day (1..24) and the tree, `?advent=0` forces off; no separate `?tree=`.
  evidence: `game.js:228`
- **A9** [low] One Umami event `advent-door { day, gift }`. Rejected: no event (the user tracks feature use), per-click
  details. evidence: `analytics.js:2`, `README.md:107`
- **A10** [med] Visual budget: two `InstancedMesh`es plus four meshes, ~6 draw calls, breathing lights via one material
  colour per frame. Rejected: per-instance twinkle (instance colour writes each frame), a point-light (shadows, GPU).
  evidence: #807, `treegeo.js:9`
- **A11** [low] `GIFT.moon` reuses `gravityScale` with `max(SURP.moon, GIFT.moon)`, `turbo` reuses the `SURP.turbo`
  gas rule, so the hunt stays as it is. evidence: `game.js:5973`, `:5988`
- **A12** [med] `nitro` × 1.25 on `topNitro`/`accelNitro`, `grip` × 1.5, 180 s; `turbo` 90 s, `moon` 60 s, `sparkle`
  300 s, finale 300 s. Single constants in `GIFTS`, easy to tune. evidence: `game.js:3228`, `presents.js:8`

## Consequences

- New files `advent.js` (pure rules), `adventtree.js` (geometry builder, pure), `tests/advent.test.mjs`,
  `tests/adventtree.test.mjs`, `tests/test_advent.py`; a `#advent` dialog in `index.html`; strings in `strings.js`;
  one `place` hint; one `landmarks.js` entry gated on `advent`; a `free()` clause.
- `game.js`: `ADVENT_ON`, tree build (under `ERA_COLLECT`), `GIFT` timers in the sim step, `giftDrive` at the drive
  read, `R.gifted` in two `clean` tests, `'advent'` in `contextAction`/`runContextKey`, the dialog, two hooks.
- Dead from 7 January: the code stays, the tree returns next December with `year` 2027 and an empty door list.
- Follow-ups to file: a sparkle look on remote cars, a bell horn, the tree in generated worlds.
