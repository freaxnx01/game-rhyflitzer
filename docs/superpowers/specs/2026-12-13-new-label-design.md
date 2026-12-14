# NEW / NEU label for new vehicles and game modes (#2051)

Issue: #2051. Scope: `newlabel.js` (new), `game.js`, `strings.js`, `index.html` (CSS), the vehicle modules, `tests/`.

## Intent

A new vehicle or game mode shows a small **NEW / NEU** label so players notice it. Each carries a `since` date. The label
shows at most 30 days after `since`, and disappears earlier once the player picked the vehicle or started the mode once.
So a first-time player does not see twenty labels (only things that are both recent and unseen).

## Design

- **`newlabel.js`**, a pure module (no DOM, no storage): `NEW_DAYS = 30`, `SEEN_KEY = 'mm.newSeen'`, `NEW_MODES` (mode id to
  `since`), `seenFrom(raw)`, `markSeen(seen, kind, id)`, `isNew(since, seen, kind, id, today)`, `dayKey(date)`.
  Stored value: `{"v":{"boxer":1},"m":{"future":1}}`.
- **Vehicles:** a `since: 'YYYY-MM-DD'` field in the vehicle's own module entry (`boxer.js`, `wedge.js`, `pony.js`), next to
  `type`. A vehicle without `since` never gets a label. `renderGallery` (game.js:7498) adds `<span class="cs-new">` to a tile
  when `isNew`. Nothing on the turntable stage or the Choose car button.
- **Modes:** the start-menu buttons get `data-new="NEW"/"NEU"` (a CSS `::after` shows it, so the buttons' own `data-i18n`
  text replacement cannot wipe it). Set in `renderStartScreen` (game.js:7144), which runs on the start and result screens.
- **Marking seen:** `selectVehicle` (game.js:7428) marks the vehicle; `startRace(mode)` (game.js:6927) marks the mode and
  `startEra1952` (game.js:7287) marks `era`. The vehicle chosen at load is marked too.
- **Storage:** `localStorage` `mm.newSeen`, every access in try/catch like `mm.car` (game.js:3932). Blocked storage: no label.
- **Strings:** `newLabel` in `strings.js`, en `NEW` / de `NEU`.
- **Later vehicles:** each vehicle PR sets `since` in its own module (its merge date). The convention goes to `AGENT-NOTES.md`.

## Assumptions

- **A1** [confirmed] When does the label disappear? "Nach Anschauen, max. 30 Tage": each new vehicle/mode carries a `since`
  date; the label shows at most 30 days after it and disappears earlier once the player picked the vehicle / started the mode
  once (remembered in localStorage).
- **A2** [confirmed] Scope? "Fahrzeuge und Spielmodi": one shared mechanism for vehicles and game modes.
- **A3** [confirmed] Where for vehicles? "Galerie-Kacheln" only: on the tiles of the "All vehicles" gallery in Choose car (not
  the turntable stage, no dot on the Choose car button).
- **A4** [confirmed] Storage: localStorage (the maintainer asked for it). Every access wrapped in try/catch like the existing
  `mm.*` keys in game.js.
- **A5** [high] The logic is a pure module tested with `node --test`; game.js only reads and writes the store, as it does
  for hints (`game.js:5635-5640`). Rejected: inline in game.js, which node cannot import.
- **A6** [high] `since` lives on the vehicle's module entry (e.g. `pony.js:7-8`), modes in a `NEW_MODES` table. Rejected: one
  central date table for vehicles, because every vehicle PR would edit the same file. `checkVehicle` (`game.js:3922`) only
  validates the keys it needs, so an extra `since` is accepted.
- **A7** [med] Storage blocked or unreadable: show no label, as hints do (`game.js:5633`: "treat every hint as seen, so
  nobody is nagged"). Rejected: showing the label on every visit for 30 days.
- **A8** [med] The vehicle already selected at load counts as picked, so returning players are not told their current car is new.
- **A9** [med] Initial mode dates: `future` 2026-12-06 (#582, PR#1408), `era` 2026-12-13 (#1969, PR#1993). The other buttons
  (`MODE_BTN`, `game.js:7111`) get no `since`; Delivery neither.
- **A10** [med] "Today" is the player's local calendar date (`dayKey(new Date())`), compared by whole days. Rejected: Zurich
  time; the label is a hint, a day's skew costs nothing.
- **A11** [med] Look: a small badge in the existing yellow `--sun` / `--ink` palette (`index.html:607`), top right of the
  tile; on a button a `::after` chip. Rejected: a dot, a new colour.
- **A12** [med] Vehicles from #865 Tourer, #867 Cat/E-Type and #864 Rumble get `since` in their own PRs; any already on main
  when this lands get it in plan Task 6. A vehicle landing in parallel and missing `since` is harmless (no label).

## Consequences

- A player who never opens the gallery never sees a vehicle label; modes show on the start menu itself.
- Two start-menu buttons carry a chip, which widens them slightly on a narrow phone layout.
- #865, #867, #864 edit `game.js` imports/`VEHICLES`, `strings.js` and carselect files; this change touches other lines of
  the same files (renderGallery, selectVehicle, startRace, renderStartScreen), so expect a trivial rebase, no logic conflict.
