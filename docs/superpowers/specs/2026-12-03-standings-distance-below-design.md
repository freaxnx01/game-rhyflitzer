# Standings panel: the distance on a second line (#1337) - design

## Problem

The race standings panel (#1281, PR#1334) puts place, name, checkpoints and distance on one line per player
(`.nb-row`, `index.html:46`, `nbRow` `:7922`). The distance shares the line with the name, so it is cramped and
hidden on phones (`.nb-right{display:none}`, `index.html:163`). The tester wants the distance in metres below, with a
thousands separator ("1'250 m" / "1,250 m").

## Assumptions

- **A1** [confirmed] Position, "Zweite Zeile pro Gegner": each opponent row becomes two lines: top line place, name,
  checkpoints x/y; below it, small, the distance (e.g. "1’250 m"). The panel grows taller; names get more room (no
  longer share the line with the distance). (Answer quoted from the issue owner; not re-decided.)
- **A2** [confirmed] Format, "Wie heute, Region-Format": still the metres to that opponent's next checkpoint (as
  today, `opponentRows`/`standingsRows` in `netrace.js:168-183`, `progress` rounds to whole metres); thousands
  separator by device region, not UI language (de-CH "1’250", en "1,250"), per the repo's localization rule (regional
  formatting follows the OS region via Intl; de with unknown region falls back to de-CH). Rendered via the platform
  API, never string concatenation. (Answer quoted from the issue owner; not re-decided.)
- **A3** [med] The own row gets a second line too: it holds what that row's right cell holds today, the gap to the car
  ahead ("+1.2 s", `gapText`, `index.html:7912`, `nbRight` `:7915-7920`). Rejected: a one-line own row. Every row then
  has the same height and the same two-line grid, so the panel does not jump when a place changes, and the own row
  keeps the gap that A3 of the #1281 spec confirmed. The issue asks for a distance for opponents; the own row has none
  (its distance is on `#dist`), so the gap is the only content it can carry.
- **A4** [med] The second line also carries "Finish"/"DNF" (`mpFinish`/`mpDnf`) and "—" when an opponent's pose is
  unknown (`nbRight`, `:7915-7920`), as the right cell does today. Rejected: leaving those on the first line; the
  right cell is one element and moves as a whole.
- **A5** [confirmed] ("Ja, auch am Handy", 2026-12-03) Phone (`pointer:coarse`, `max-width:600px`): the second line is shown. The plate is 140 px wide
  (`index.html:161`), `.plate` padding is 14 px + 4 px border each side (`:18`), the row has 6 px padding and a 4 px
  border (`:46`), so a row's content is 140 - 36 - 16 = 88 px wide. The old line had to fit place (~14 px), name,
  `x/y` (~24 px) and the distance (~50 px) plus three 8 px gaps into 88 px, which is why the column was hidden. On its
  own line "1’250 m" at 11 px is ~45 px and fits with room. The cost is height: ~13 px more per row (about 52 px
  for four players). `renderNetBoard` already measures `#tr` and sets `--trdrop` (`:7939`), so the minimap, `#pausebtn`
  and `#radiobtn` (`:404`) and `#radiopanel` (`:405`) follow. Rejected: keeping the column hidden on phones (it fits
  now, and the tester's wish is about reading it while driving); a font below 11 px.
- **A6** [high] The grouping uses the existing `numberLocale(lang, navLang)` (`loading.js:21`), the same helper that
  `LOAD_NUM` (`index.html:1265`) and `ttLocale` (`:8921`) use. Rejected: `toLocaleString(undefined)` as `oppDist` does
  now (`:7913`): that follows the browser language, not the "de falls back to de-CH" rule.
- **A7** [high] The formatting goes into a pure `formatMetres(metres, lang, navLang)` in `netrace.js` (testable in
  node), which replaces `oppDist` in `index.html`. `standingsRows`, `opponentRows` and `standings` keep their
  behaviour.
- **A8** [high] No string key changes: the unit " m" stays literal as in `oppDist` today and in `naviDist`
  (`:9367`); no new `strings.js` keys, so `strings.test.mjs` is untouched.
- **A9** [med] `gapText` keeps `toLocaleString(undefined)` (`:7912`). It formats a seconds gap, not the thousands
  separator asked for here; parked as a discovery below.

## Design

### Pure logic (`netrace.js`)

```js
export function formatMetres(metres, lang, navLang)   // "1’250 m" (de-CH), "1,250 m" (en)
```

`new Intl.NumberFormat(numberLocale(lang, navLang), { maximumFractionDigits: 0 }).format(metres) + ' m'`. `numberLocale`
is imported from `./loading.js` (pure, no DOM, so node can import it).

### Markup and CSS (`index.html`)

`nbRow` keeps its four spans; only the grid changes, no DOM change:

- `.nb-row`: `grid-template-columns: auto 1fr auto` (pos, name, cp), `gap: 0 8px`.
- `.nb-right`: `grid-column: 2 / -1; grid-row: 2; font-size: 12px; font-weight: 600; color: var(--steel)`, so it sits
  under the name. On the own row (`.you`) it keeps `var(--cream)`.
- Phone: delete `.nb-right{display:none}` from the `@media (max-width:600px)` block (`:163`); `.nb-right{font-size:11px}`.
  `.nb-name` keeps its ellipsis, now with the whole row width minus place and `x/y`.
- Desktop `#netboard` min-width stays 200 px; the plate grows ~14 px per row, four rows end ~296 px from the top,
  which would reach `#navi` (top 260 px, `:75`) if that were open during a race. The implementer confirms it is not
  (`grep -n "#navi{" index.html`) and reports instead of moving it if it is.

### Test hook

`window.__mm.netRace().rows` (`index.html:8455`) gets a `right` field with the `.nb-right` text per row.

## Consequences

- Plate height: a net race plate is ~14 px taller per player on desktop and phone; on a phone the minimap and the
  pause/radio buttons sit that much lower (A5), by the existing `--trdrop` mechanism.
- Phone landscape is the tight case (a 390 px high viewport with four players: plate ~245 px, `#radiopanel` at
  `--trdrop` + 136 px). It is the same mechanism #1281 introduced; the plan has the implementer measure it once.
- `rows[i].text` in the `__mm` hook now contains the distance text after the checkpoints ("1.Bob3/5310 m"). Tests use
  `startsWith`/`includes` only (`tests/test_multiplayer_race_cp.py:61-64`), which still hold.

## Parked discovery

- `gapText` (`:7912`) formats seconds with the browser locale, not `numberLocale`. Same family of issue, different
  string; not part of #1337.

## Verification

- `node --test tests/netrace.test.mjs tests/loading.test.mjs`
- `pytest tests/test_multiplayer_race_cp.py` in the foreground (pair fixture); never the full suite.
