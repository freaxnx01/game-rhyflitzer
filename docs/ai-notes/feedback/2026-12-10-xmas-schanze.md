# Feedback 2026-12-10: Christmas tree, Advent gifts, Sprungschanze

status: done

| # | Note (normalized, short EN) | Att. | Topic | Kind | Disposition | Rationale / link | Status |
|---|---|---|---|---|---|---|---|
| 1 | Christmas tree should be much bigger and visibly decorated | | area:world (#1422 tree) | Improvement | Issue #1726 | `adventtree.js:7` `TREE.h` 18 m, one cone; baubles r 0.35 m and lights r 0.12 m (`game.js:1381-1383`) are too small to read from the car | done |
| 2 | Unclear when an Advent gift applies and how long it lasts | | area:ui (#1422 gifts) | Improvement | Issue #1727 | gifts last 60–300 s (`advent.js` `GIFT_SECS`), shown only once as a toast (`game.js:1427`); no running indicator or countdown | done |
| 3 | Sprungschanze still looks very odd from both sides | | area:world (jump) | Improvement (bug) | Issue #1728 | `game.js:2884` gravel wedge 25 m long × 36 m wide × 3.4 m, "no side walls": open sides, bare 3.4 m back face. Earlier: #80, #969, #1409 | done |

## Raw notes

- [#01] baum soll viel grösser und geschmückt sein.
- [#02] die dinge aus dem adventskalender war mir nicht klar, wann es angewendet wird und wie lange es anhält
- [#03] die schanze ist nach wie vor super komisch. von beiden seiten sieht es komisch aus.
