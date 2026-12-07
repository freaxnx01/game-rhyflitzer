# Hideout info plaques — design (#609)

## Intent

Every hideout object room gets a short info plaque just inside its portal: the object's name, a two-to-three
line blurb, and a way to open its Wikipedia article. The player learns what they found without the
spokes giving the surprise away (`signed: false` stays; the plaque stands *inside* the room).

## Goals

- One plaque per room that has an object (ring 1 and ring 2), built from data, so each new weekly object (#420
  queue) only adds a data entry and two strings.
- Text in `de` and `en` (strings.js), redrawn on `gg-langchange` like the Enterprise dedication.
- Wikipedia opens in a new tab, in the game language (`de.wikipedia.org` / `en.wikipedia.org`).

## Non-goals

- No spoke signs, no map markers, no change to the J dialog or the credits.
- No plaques for the secondary pieces (fries figure, Manneken Pis corner, Orion capsule, docked Defiant); the
  blurb of the main object may mention them.
- No plaque in an empty room (`object: null`).

## Anti-goals

- The plaque must not block the portal lane or collide with the dedication plaque.
- No new key: the player already knows E as "the thing in reach" (doors, depot, stop timetable).

## Approaches

1. **E at the plaque (chosen).** The plaque joins `contextAction()` as a new action `'wiki'`; the key bar
   highlights "E Wikipedia ↗" when in reach, the phone context button follows via `stepTouch`, and E opens the
   link with `window.open(url, '_blank', 'noopener')` (the #914 `openVerein` precedent, `game.js:5101`).
2. **A link in the J dialog / credits.** Works without being near, but the link is far from the object and the
   J list is about jumping, not reading.
3. **A dedicated key (e.g. V, like the Verein site).** V is the car's hide-car toggle; a second meaning in the
   car would surprise. Rejected.

## Design

- **Pure module `roominfo.js`** (no three.js, no DOM), tested by `tests/roominfo.test.mjs`:
  - `INFO = { a: 45, b: -14, w: 8, h: 4.5, lift: 1.2, depth: 0.4, reach: { foot: 5, car: 9, speed: 2 } }` —
    the dedication's dimensions (`enterprise.js:39`), mirrored to the other side of the lane (`b: -14`).
  - `infoPlacement(room, cfg)` — same shape as `dedicationPlacement` (`enterprise.js:40-45`): `{ x, z, y, face, colliders }`.
  - `infoInReach(info, x, z, reach)` — distance from the plaque centre ≤ reach.
  - `wikiUrl(wiki, lang)` — `https://<lang>.wikipedia.org/wiki/<encodeURIComponent(slug)>`, falling back to `en`.
- **Data:** each object descriptor gets `info: { title, text, wiki: { en, de } }` where `title`/`text` are
  strings.js keys. Descriptors: `EIFFEL`, `ATOMIUM`, `TITANIC`, `VASA` (hideout.js), `ARTEMIS`, `FERRIS`,
  `RALLYHALL`, `ENTERPRISE`, `DS9`, `SHUTTLE`.
- **Layout:** `roomLayout` returns `info: room.object?.info ? { ...infoPlacement(...), ...room.object.info } : null`
  and pushes its collider.
- **Mesh:** `roomInfo(group, R)` in game.js builds the same panel as `roomDedication` (`game.js:4227`) with a
  canvas: title, wrapped blurb, footer `tr('infoMore')`. `relabelInfo()` added to the `gg-langchange` listener
  (`game.js:8374`). `ROOM.info` is cleared with the room.
- **Context key:** `contextKeyAction` (`controls.js:103`) gets `infoPrompt` as the lowest-priority branch →
  `'wiki'`; `CONTEXT_LABELS.wiki = 'barWiki'`. `infoNear()` in game.js: only in a built room, not flying, not
  in the train; on foot within `reach.foot`, in the car within `reach.car` below `reach.speed`.
  `runContextKey` handles `'wiki'` → `openWiki()`.
- **Wikipedia slugs (all verified 200 on 2026-12-07):**

  | Object | en | de |
  |---|---|---|
  | Eiffel | Eiffel_Tower | Eiffelturm |
  | Atomium | Atomium | Atomium |
  | Artemis II | Artemis_II | Artemis_2 |
  | Vasa | Vasa_(ship) | Vasa |
  | Rally hall | World_Rally_Championship | Rallye-Weltmeisterschaft |
  | Ferris wheel | Ferris_wheel | Riesenrad |
  | Titanic | Titanic | Titanic_(Schiff) |
  | Enterprise | USS_Enterprise_(NCC-1701-D) | USS_Enterprise_(NCC-1701-D) |
  | Deep Space Nine | Star_Trek:_Deep_Space_Nine | Star_Trek:_Deep_Space_Nine |
  | Space Shuttle Enterprise | Space_Shuttle_Enterprise | Enterprise_(Raumfähre) |

## Left to the builder

- Exact blurb wording (≤ 160 characters each, facts only).
- Canvas font sizes and line wrapping.
