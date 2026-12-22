# Intro feedback (2026-12-19)

status: done

Tester: maintainer. Build: main after PR#2128 (#2071 attract mode, player name "Intro").

| # | Note (normalized) | Att. | Topic | Kind | Disposition | Rationale / link | Status |
|---|---|---|---|---|---|---|---|
| 01 | Transitions between scenes go hard to black; make them softer | | Intro (#2071) | Improvement | Issue | `#attractdip.on` has `transition:none` (index.html): every dip cuts to black at once, only the lift fades (0.4 s) | done → #2249 |
| 02 | The Ente model still looks terrible | | area:vehicles | Improvement | No action | Open #2130 (Ente unfinished); add a tester-confirmed comment | done → #2130 (comment) |
| 03 | The moving loco drives through the standing loco | | Intro (#2071) | Improvement (bug) | Issue | `train` scene builds its own loco (`buildLoco`) on a track the parked loco stands on; no check | done → #2250 |
| 04 | Tour cars do not drive on the right-hand side | | Intro (#2071) | Improvement (bug) | Issue (with #05) | Authored points in `data/attract-hochrhein.json` | done → #2251 |
| 05 | Tour cars seem to float above the road | | Intro (#2071) | Improvement (bug) | Issue (with #04) | Tracks carry fixed `y` (13, 22 m); `poseAlong` uses it as is, not snapped to the road surface | done → #2251 |
| 06 | The Mazda in the Intro should be dark blue | | Intro (#2071) | Improvement | Issue | `buildTourCar` clones the cached model with shared materials, so the tour Mazda wears the player's chosen paint | done → #2252 |
| 07 | Once the Ente drives through the Mazda (or vice versa) | | Intro (#2071) | Improvement (bug) | Issue | Each scene builds one car; a second car in a shot points to the player's parked car or a scene vehicle not hidden. Cause unknown, needs repro | done → #2253 |
| 08 | Show the Venom in action: side camera, wing rocking or a loop, more action | | Intro (#2071) | Improvement | Issue | `planes-rhine` flies the Cub and the Venom straight along a path, the camera follows; no manoeuvres. Related: #2080 (scripted flying for videos) | done → #2254 |

## Raw notes

Intro

- [#01] Die Übergänge sind mir zu dunkel. Es wird kurz ganz schwarz, das Intro. Können wir den Übergang etwas weicher machen?
- [#02] Das Modell der Ente sieht immer noch katastrophal aus.
- [#03] Die fahrende Lok fährt durch die stehende Lok.
- [#04, #05] Die Autos fahren nicht auf der rechten Seite und sie scheinen irgendwie über der Fahrbahn zu schweben. Es sieht unnatürlich aus.
- [#06] Der Mazda soll in dunkelblau sein.
- [#07] Einmal fährt die Ente auch durch den Mazda oder umgekehrt.
- [#08] Ich möchte den Venom in Aktion sehen. Das vielleicht die Kamera von der Seite und dann wackelt er mit den Flügeln oder vielleicht ein Looping. Das soll ein bisschen actionhaft aussehen.
