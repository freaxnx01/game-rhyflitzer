# Cable car over the Rhine („Seilbahn Sisslerfeld“) — design

Issue: #581 (milestone `gemeinde-sisseln`). Builds on #582 (future mode „Sisslerfeld morgen“, spec `docs/superpowers/specs/2026-12-01-future-mode-design.md`, implementation PR#1350). **Lands after #582 is merged**; it extends #582's tour and future switch and must not start before they exist on `main`.

## Intent

For the Sisslerfeld a cable car over the Rhine was really studied (Potenzialstudie „Sisslerfeld – Erschliessungssystem in Hochlage“, 2023) and then dropped: the canton's report of May 2026 recommends „Verzicht auf ein Seilbahnsystem“ (too expensive, rigid, too few riders); NFZ reported it on 2026-06-18 („Keine Seilbahn über den Rhein“). The game builds it anyway, as a fun ride at the end of the future tour, and says honestly that it exists only in the game. The audience is the same as #582's: non-gamers from the region who open the tour link once.

## Goals

- **The route of the real study, one leg of it.** A gondola line crossing the Rhine on the study's eastern crossing ("Szenario Basis"): **valley station by the DSM site in Sisseln** ↔ **top station at the planned P+R site on the German bank between Bad Säckingen and Murg (around Obersäckingen)**. No intermediate station.
- **Future mode only.** The cable car hangs on #582's future switch: not there in today's world, there while the future state is on (meshes and any solids, like the Bachem halls).
- **The tour's third and last station.** #582's tour becomes Südspange → Bachem → cable car. After Bachem the checkpoint leads to the valley station.
- **Ride on foot.** At the valley station the player leaves the car, walks to the boarding gondola and boards with <kbd>E</kbd> (the existing on-foot context key, like the train depot `boardPrompt` of #801). The gondola then travels by itself over the Rhine to the top station while the camera looks out over the Rhine and the Sisslerfeld. The player does not steer.
- **Arrival ends the tour.** When the gondola arrives at the top station, #582's closing screen appears (with one added sentence, below); confirming returns to the main menu as in #582.
- **An honest board** at the valley station, plain like the Bachem board, readable in screenshots:
  DE „Seilbahn Sisslerfeld · 2023 geprüft, 2026 verworfen · gibt es nur im Spiel“
  EN "Seilbahn Sisslerfeld · studied 2023, dropped 2026 · only in the game"

## Non-goals

- The other legs of the study (Bahnhof Stein, Industriestrasse, Novartis, Bahnhof Bad Säckingen, the southeast stop). One line, two stations.
- Taking the car along in the gondola (the issue's "optional"), stepping out at the top station, walking around in Germany, a return trip.
- The cable car in today's world, in other regions, in generated worlds, or outside the tour.

## Anti-goals (a failure even if it works)

- Anything that reads as if the cable car were still planned. It was dropped; the board and the closing sentence say so.
- A change to today's world: with the future state off, no station, tower, rope or gondola is visible or solid.
- A ride that can strand the player: a gondola that stops mid-Rhine, a camera inside a tower, or a tour that cannot be finished.

## Decided with the maintainer (2026-12-04)

1. Route: the eastern Rhine crossing of the study, DSM ↔ German P+R site (around Obersäckingen). Answer to "which line": "Ostquerung DSM".
2. Experience: ride along, then the end — on foot into the gondola, automatic ride over to Germany, closing text on arrival.
3. Board text: „Seilbahn Sisslerfeld · 2023 geprüft, 2026 verworfen · gibt es nur im Spiel“ (with the background, not just "only in the game").
4. Future mode only, on the same switch as #582 (issue addendum 2026-11-08).

## Facts the builder needs

- **The study's map** (canton report „Gesamtheitliche Betrachtung eines ÖV-Systems in Hochlage Sisslerfeld“, Metron, 2026-05-20, Abbildung 5/7, ag.ch): in "Szenario Basis" the line runs north from a station near the DSM, crosses the Rhine and the German railway, and ends at a P+R site north of the Rhine between Bad Säckingen and Murg. The report gives no coordinates; the map puts the German end roughly opposite western Sisseln, by the railway. Large cabins (the study rules out small 6–8-person gondolas); stations ~380 m² (Weissenstein example); rope carried over single towers; direction changes only in stations.
- **The world covers both banks.** Obersäckingen lies inside the Hochrhein extent (`docs/superpowers/specs/2026-10-02-village-names-design.md:29`); Bad Säckingen and Murg are German Gemeinden in `landmarks.js:4`.
- **DSM:** anchors `dsmChimney` (OSM w806132044) and `dsmWaterTower` (w194161080) in `pipeline/anchors.json`; the vehicle depot meadow lies west of the DSM site at about [400, 170] (`landmarks.js:43`, `depot.js:1`). The Bachem plot (#582) lies south of the DSM works.
- **Prior art:** the Ferris wheel (`ferris.js`, `ferrismesh.js`: gondolas hung from a moving structure, a boarding pad); the train boarding (`controls.js` context `train`, `contextKeyAction({ boardPrompt })`, `index.html` `depotNear()`), a ride on a fixed path without steering; the on-foot mode (`foot.js`, `FOOT.on`).
- **#582's pieces to extend** (from its plan): `future.js` `TOUR_DEFS.hochrhein.stations` (append a third station), `futureShown()` and the `FUTURE` group/solids in `index.html`, the closing screen strings `tourEndTitle`/`tourEndText`, the About credits `creditFuture`.

## My calls (not discussed; the maintainer may overrule)

- **Look:** a modern urban gondola: two plain concrete-and-glass stations, slim steel towers, a few large cabins (about 15 people, as the study requires) circulating on the loop at regular spacing. No logo, no operator name.
- **Clearance:** the rope spans the Rhine and the German railway high enough to read as plausible (towers on the banks, no tower in the river; lowest rope point well above the water and the catenary). Exact tower count and heights are the builder's.
- **Ride length:** the real distance at a gondola speed of about 6 m/s, so roughly one to two minutes; no skip. If that proves too long in play, the builder may speed the ride up, but not cut it.
- **Camera:** a fixed seat inside the cabin looking out sideways along the river, mouse look allowed; no third-person chase.
- **Closing text:** one sentence added after #582's first paragraph — DE „Die Seilbahn über den Rhein wurde 2023 geprüft und 2026 verworfen. Hier fährt sie trotzdem.“ EN "The cable car over the Rhine was studied in 2023 and dropped in 2026. Here it runs anyway." The rest of the closing text stays as approved in #582.
- **Tour hint at station 3:** DE „Steig aus und nimm die Seilbahn über den Rhein.“ EN "Get out and take the cable car across the Rhine."
- **No J landmark entry.** The issue asked for J; but the cable car exists only during the tour, and J would point at nothing in today's world. The tour checkpoint leads to it instead.
- **Credits:** the canton report (2026-05-20) and the NFZ article (2026-06-18) join #582's sources in About.
- **The 1952 layer** stays blocked during the tour as in #582; nothing extra.
- **Plan against the merged #582 code**, not its spec: if names differ from the ones listed under Facts, the merged code wins.
- **Station 3 does not end the tour.** Reaching the station-3 checkpoint (by car or on foot) only shows the hint and arms boarding; the tour ends when the player's gondola arrives at the top station. #582's "end after the last checkpoint" gets a hook for that.
- **Getting out:** the normal exit key works during the tour; nothing tour-specific. A flip or reset near the station uses the normal reset; the checkpoint stays the target.
- **Boarding model: one waiting cabin.** One cabin stands in the valley station with its doors open; <kbd>E</kbd> near it boards (a `depotNear()`-style proximity prompt). It then departs and travels to the top station. The other cabins circulate on the loop as scenery and are not boardable, so the player can never miss a cabin.
- **At the top station** the cabin stops, then the closing screen appears. Returning to the menu clears the ride, the on-foot state and the future state through the same path as "End tour"; the parked car is simply dropped with the world reset.
- **Leaving mid-ride** (pause "End tour", mode switch, reload) aborts the ride and restores today's world, the same cleanup as above.
- **German-bank data:** the builder checks terrain height and the railway at the chosen top station in the world data; if the ground there is missing or unusable, move the top station to the nearest usable free ground on the German bank rather than adding a pipeline step.

## Left to the builder

- Exact station positions (within the facts: valley station on free ground by the DSM, reachable by road and on foot, clear of the Bachem halls and the depot meadow; top station on free ground on the German bank near the railway), tower positions and heights, cabin count and spacing.
- How the ride is stepped (a parametric position along the rope, like the Ferris wheel's turn) and how the player is attached to the cabin.
- What the parked car does during the ride (it can simply stay where it was left).
- Tests: node tests for the pure geometry (route, towers clear of the river, rope clearance over water and railway); one Playwright file for board → ride → closing screen.
