# Feedback 2026-12-15: future tour „Sisslerfeld morgen“

status: done

| # | Note (normalized, short EN) | Att. | Topic | Kind | Disposition | Rationale / link | Status |
|---|---|---|---|---|---|---|---|
| 01 | Tour station text disappears too fast to read the long ones (Bachem, Sisseln bridge) | | future tour | Improvement | Issue | `FUTURE_TOUR.hintS = 10` s fixed (future.js:5, #1751); the Sisseln text is ~250 chars. Read time should scale with the text length | done (#2109) |
| 02 | Cable car: looking around over the Rhine, the water turns blue then another colour | | cable car | Improvement (bug) | No action, comment on #1957 | Same symptom family as #1957 (Rhine disappears when looking out of the cabin); add as tester confirmation | done (comment on #1957) |
| 03 | Cable car cabin glass should be quite transparent | | cable car | Improvement | Issue | Cabin glass from #1685 / PR#1736; no open issue about its opacity | done (#2110) |
| 04 | New Rhine bridge Sisseln: Swiss-side road still partly sinks into the field (must fix) | | future / Rhine crossings | Improvement (bug) | Issue | No open issue; #1686 / #1754 closed. Priority per tester | done (#2111) |
| 05 | Tour order: cable car as stop 3 (to the German side), stop 4 back over the Rhine bridge to Sisseln | | future tour | Improvement | Issue | Today: Südspange, Bachem, Sisseln bridge, cable car (ends on arrival, future.js:15-23, game.js:2006) | done (#2112) |

## Raw notes

- [#01] die Infotafeln doch etwas länger eingeblendet lassen, weil zum Beispiel der Bach im Text ist viel Text und ich hatte gar keine Zeit, um alles zu lesen.
- [#02, #03] Grafikthemen, wenn man in der Gondel ist und auf den Rhein schaut und sich umschaut, wird der Rhein blau und dann bekommt er wieder eine andere Farbe und das Glas, die Scheiben von der Gondel sollen ziemlich transparent sein.
- [#04] Anderes Grafikthema ist bei der Überquerung bei der neuen Brücke die Straße auf der Schweizer Seite in Sisseln verschwindet teilweise immer noch im Feld. Unbedingt korrigieren.
- [#05] Die Reihenfolge ist komisch. Können wir nicht die Gondel als dritten Punkt machen und dann sind wir auf der deutschen Seite und als vierten und letzten Punkt machen wir von der deutschen Seite über die Rheinquerung wieder nach Sisseln.
