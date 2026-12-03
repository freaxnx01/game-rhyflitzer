# Race standings panel (#1281) - design

## Problem

During a multiplayer race the top-right clock plate `#tr` carries two small lines: `#netpos` ("P 2/3 · +1.2 s",
`index.html:43`, `:903-909`) and `#netopp`, one 14 px line per opponent "Name · 2/5 · 310 m" (`:44`, `:912-924`, #1119).
A tester finds it too small and all on one line, hard to read while driving. Related: #837 (board, position line),
#1119 (opponent checkpoints and distance).

## Assumptions

- **A1** [confirmed] Layout: "Tabelle oben rechts": own place large (e.g. "2./3"), below it one row per player:
  place, name, checkpoints x/y, distance. The own row highlighted. As usual in racing games.
  (Answer quoted from the issue owner; not re-decided.)
- **A2** [high] The panel lives inside the existing `#tr` plate, under the clock, in place of `#netpos`/`#netopp`.
  Rejected: a new plate. `#tr` already is the race plate (`index.html:563-569`), every hide rule (`hud-off` `:21`,
  overlays `:306-309`, `body.cruise` `:130`) and the phone offsets (`--trdrop` `:340`) already apply to it, and a net
  race runs in trial mode (`netStartSession`, `:7981`), so the plate is shown.
- **A3** [confirmed] ("Gegner: Meter, ich: Abstand", 2026-12-03) The right column is per row: an opponent's row shows the metres to its next checkpoint (as #1119
  does today); the own row shows the gap to the car ahead (as `#netpos` does today, `:908`, `gapText`). Rejected:
  gap for every row. The own distance is already on the arrow row (`#dist`), and #1119 asked for the opponents'
  distance on purpose; the gap is the only thing the own row can add.
- **A4** [med] Place text: `de` "2./3", `en` "2nd/3" (`mpPlace`, ordinal suffix for 1-4; the lobby holds at most four
  players, `addPlayer` `netrace.js:31`). Rejected: "P 2/3" in both languages, which is what the tester found too small
  and cryptic.
- **A5** [med] On a phone (`@media (pointer:coarse)`, `:339-349`) the plate is 140 px wide (`:157`) and the minimap
  sits at `--trdrop` = 88 px under it (`:340`, `:346`). The panel there drops the distance column, ellipsizes names,
  and `renderNetBoard` sets `--trdrop` on `body` to the measured plate height + 8 px while a race is on, so the
  minimap, `#pausebtn`/`#radiobtn` (`:398`) and `#radiopanel` (`:399`) move down with it. The property is removed when
  the session ends. Rejected: a fixed drop (leaves a gap for two players, overlaps for four); a second plate elsewhere
  (every free band on a phone is taken, `:380-383`).
- **A6** [med] The existing Playwright assertion on the old text (`tests/test_multiplayer_race_cp.py:43`,
  `pos.startswith(("P 1/2", "Platz 1/2"))`) is updated to the new place text, and `.opp` on the `__mm.netRace()`
  hook (`:8371`) reads the panel's text so `:46-48` still holds. The display format changes by request; this is not a
  test bent to go green.
- **A7** [high] `opponentRows` and `standings` stay exported and untouched in behaviour (tests
  `tests/netrace.test.mjs:106-150`); the new `standingsRows` reuses them.

## Design

### Pure logic (`netrace.js`)

```js
export function standingsRows(rows, you, cps, finish, posOf)
```

Returns `standings(rows)` order (place, gap) merged with the per-row progress `opponentRows` computes
(`done`, `total`, `dist`), for **every** player including `you`, each row `{ id, name, pos, st, gap, done, total,
dist, you }`. The per-row progress is pulled out of `opponentRows` into a private `progress(r, cps, finish, posOf)`,
which `opponentRows` calls too, so there is one copy of the checkpoint/distance rule.

### Markup and render (`index.html`)

`#netpos` stays (big own place) and `#netopp` becomes `#netboard`, a column of `.nb-row` divs under it; both inside
`#tr` (`:567-568`). `renderNetBoard()` replaces `renderNetPos`+`renderNetOpp` (called from `netApplyBoard`, `:900`):

- `#netpos`: `tr('mpPlace', me.pos, rows.length)`; 32 px, `var(--sun)`, bold italic like `#time`.
- one `.nb-row` per `standingsRows` entry: `<span class="nb-pos">2.</span><span class="nb-name">Name</span>
  <span class="nb-cp">3/5</span><span class="nb-right">310 m</span>`; the right cell is the gap (`gapText`) on the own
  row, else `oppDist`/"—" while running, `tr('mpOppFin')`-style "Finish"/"DNF" otherwise. Names via `textContent`
  only (they come from peers).
- own row: class `you`, `var(--cream)` text on a `rgba(255,198,26,.18)` background, left border `var(--sun)`.
- rows: 15 px, grid `auto 1fr auto auto`, gap 8 px, min-width 200 px on desktop.
- hidden with `NET.race.board` null, and at session end (`:7999-8000`).

### Strings (`strings.js`)

`mpPlace: (p, n)` en `${p}${suffix}/${n}` (st/nd/rd/th), de `${p}./${n}`. `mpOppFin` and `mpDnf` are reused for
the right cell; `mpPos` and `mpOpp` are removed (no other users, `strings.test.mjs` checks key parity).

### Phone (`@media (pointer:coarse)` and `max-width:600px`)

`.nb-right{display:none}`, `.nb-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}`, rows 13 px, place
24 px; `--trdrop` follows the plate (A5). The desktop plate grows downwards; with four rows it ends ~240 px from the
top, just above `#navi` (`:75`, top 260 px), which is not open in a race.

## Consequences

- A phone's minimap and pause/radio buttons sit lower during a race than in a cruise (by the panel's height); every
  other time they stay where #1181 put them.
- The toast column `#tc` is centred and up to 100vw wide (`:29`); on a narrow desktop window a long toast can touch
  the wider plate, as it can touch the clock today.
- Removing `mpPos`/`mpOpp` changes the `__mm.netRace().pos` text every multiplayer test reads.

## Verification

- `node --test tests/netrace.test.mjs tests/strings.test.mjs`
- `pytest tests/test_multiplayer_race_cp.py` in the foreground (pair fixture); never the full suite.
