# Choose the season in Settings (#2581)

## Intent

A tester found the world pale. That is the winter look: from December to February the ground, the fields and the trees
switch to winter (#1302), and some days have snow (#1318). Only the URL parameter `?season=` overrides it today. Players
should be able to pick the season they like, once per device.

## Behaviour

- Settings → Display gets a row **Season** with a select: **Automatic** (default), **Summer**, **Autumn**, **Winter**.
- Automatic is today's rule: the date decides (`seasonFor`, `trees.js`).
- The choice is stored in `localStorage` under `mm.season` as `auto`, `green`, `autumn` or `winter`. "Summer" is the existing
  season `green`; no new season is added. A missing or unknown value means `auto`.
- Order of precedence: a valid `?season=` in the URL, then the stored choice, then the date.
- A change applies after a reload. When the choice gives another season than the running world, a **Reload now** button
  appears in the row, as for Graphics (#2146). The button drops `season` and `snow` from the URL, so an old test link cannot
  keep overriding the choice; other parameters stay.
- The select always shows the stored choice, also while `?season=` overrides it.
- Snow follows the season that is running: a chosen Winter has snow on the usual snow days (about 15 % of all days, in any
  month), a chosen Summer or Autumn never has. A stored choice does not count as "forced"; only `?season=` switches the
  snow days off.
- German and English; the row changes with the language at once.

## Approaches

1. **Store the choice, apply after a reload (chosen).** The season is decided once at the world build and is baked into
   vertex colours, textures, tree geometry and a shader. The Graphics row already works this way, so players know it.
2. **Rebuild the affected parts live.** No reload, but terrain, fields, roofs, trees, billboards and traffic islands would
   all need a rebuild path. Much code and risk for a setting that is changed rarely.
3. **Reload at once on change.** One click less, but arrowing through the select with the keyboard would reload each time, and
   a running race would be lost without warning.

## Left as it is

- The Advent tree and calendar follow the calendar date, not the season.
- The Zürich PoC has no seasons.
- #1954 (open) plans `SEASONS` and `seasonFromQuery(search, date)` in `trees.js`. This change uses the same names and adds an
  optional third argument, so the two fit together in either order.

## Tests

Node tests cover the rules in `trees.js` and the snow days. One browser test picks Summer over a winter world, reloads and
checks the running season; it does not depend on today's date.
