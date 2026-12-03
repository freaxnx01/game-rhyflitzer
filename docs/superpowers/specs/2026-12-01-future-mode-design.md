# Future mode „Sisslerfeld morgen“, phase 1 — design

Issue: #582 (milestone `gemeinde-sisseln`). Related: #581 (cable car, later), #580 (Holzheizkraftwerk and Bachem building), #42 (Südspange), #530 (1952 time layer), #534 (tutorial).

## Intent

The maintainer promised the public (NFZ article, 2026-11-19) and the Gemeinde Sisseln a look at the Sisslerfeld of tomorrow. Phase 1 delivers that look as a short **guided tour**: start it from the start screen, drive two stations of the future, read a closing text, back to the menu. It must be honest: what is planned is shown as planned, what is invented is labelled as invented. The audience is non-gamers from the region who open the link once.

## Goals

- **One switch for everything future.** A single flag (the "future state") turns all future content on. Phase 1 content: the finished Südspange and imagined production halls on the Bachem site. Later phases (the two Rhine crossings of #582, the cable car #581) hang their content on the same flag without changing how it is switched.
- **Entry from the start screen.** A new mode `future` („Sisslerfeld morgen“ / "Sisslerfeld tomorrow") next to the other modes in `startscreen.js` `MODES`. `?mode=future` preselects it (already supported by `startModeFrom`), so a link can be sent to the Gemeinde.
- **A guided tour like the tutorial.** Checkpoints lead from station to station; each station shows a short hint text (same look and mechanics as the tutorial, `tutorial.js`).
  - **Station 1: the Südspange**, finished.
  - **Station 2: the Bachem site**, with imagined production halls.
- **End:** after the last station a closing text appears (below); confirming it returns to the main menu. The future state ends with the tour.
- **Today stays today.** Outside the future mode nothing changes: the Südspange keeps its construction signs, no Bachem halls.

## Non-goals (phase 1)

- The Rhine crossings (phase 2 of #582) and the cable car (#581).
- Free roaming in the future world after the tour, or a hotkey toggle like <kbd>Ctrl</kbd>+<kbd>Y</kbd> for 1952.
- The future mode in generated worlds or other regions: Hochrhein only.
- Any detailed model of the Bachem plant. No plans or renderings are published.

## Anti-goals (a failure even if it works)

- Anything that reads as an official plan where none exists. The Bachem halls are illustrations and must say so.
- A change to the normal game: the tutorial, races and the 1952 layer behave exactly as before.
- The future mode pushing in front of newcomers: on a first visit the tutorial stays preselected.

## Decided with the maintainer

1. One switch for everything future.
2. The Südspange stays a construction site today and is finished only in the future mode.
3. A guided tour like the tutorial: checkpoints, a hint per station.
4. Station 1 is the Südspange, station 2 the Bachem site with **imagined production halls** (Bachem has not started building; production from 2030).
5. Entry is a **button on the start screen** (a mode).
6. At the end: a closing text, confirm → back to the main menu.
7. The closing text (approved 2026-12-03):

   DE:
   > **Sisslerfeld morgen: Tour geschafft!**
   > So könnte das Sisslerfeld in ein paar Jahren aussehen: Die Südspange entlastet die Dörfer, und neue Hallen bringen Arbeitsplätze ins Fricktal. Die Gebäude in dieser Tour sind Fantasie und keine offizielle Planung.
   > Mehr zur Zukunft des Sisslerfelds: plattform-sisslerfeld.com
   > [ Zurück ins Hauptmenü ]

   EN:
   > **Sisslerfeld tomorrow: tour complete!**
   > This is how the Sisslerfeld could look in a few years: the Südspange takes traffic out of the villages, and new halls bring jobs to the Fricktal. The buildings in this tour are imagined, not official plans.
   > More about the future of the Sisslerfeld: plattform-sisslerfeld.com
   > [ Back to main menu ]
8. **Station 1 gets an opening scene** (decided 2026-12-03): besides the four signs disappearing, a ribbon and flags reading „Südspange eröffnet“ / "Südspange open" at the station checkpoint, and fresh road markings on the Südspange, so the road visibly reads as finished.
9. **A board in front of the Bachem halls** (decided 2026-12-03): a plain construction-style board by the road, readable in screenshots: „Bachem · Produktion ab 2030 · Illustration, keine Planung“ (EN: "Bachem · production from 2030 · illustration, not a plan"). Plain, no Bachem logo, so it does not look official.

## Facts the builder needs

- **The Südspange today** is a normal drivable road (the tutorial drives along it, `tutorial.js:24`). Its "construction site" consists of four signs in `pipeline/anchors.json`: `suedspangeBaustelleOst`, `suedspangeBaustelleWest` (kind `baustelle`) and `suedspangeFahrverbotOst`, `suedspangeFahrverbotWest` (kind `fahrverbot`, the bus/bike section 3). "Finished" in phase 1 means these four signs are absent; no road geometry changes.
- **The 1952 layer** (#530) already hides and shows world content per era: `timelayer.js` (pure helpers), `ERA` in `index.html` (`ERA.group`, `ERA.solids`, `modern` / `past` flags, `ERA_COLLECT`). The future state is a sibling of that mechanism: content tagged as present-only (the four signs) is hidden, content tagged as future-only (the halls, later the crossings) is shown, solids included.
- **The tutorial** (`tutorial.js`): pure step and checkpoint definitions per region (`TUTORIAL_DEFS`), a result screen (`tutResultTitle`), and in the pause menu "End tutorial" instead of "Main menu" (`pause.js:9`). The tour reuses this pattern; its stations are data (position, hint key), so later phases append stations.
- **Start screen** (`startscreen.js`): `MODES`, `NEEDS_VIEWPOINTS` gating to Hochrhein, `startModeFrom()` honours `?mode=`, `lastModeFrom()` never restores the tutorial.
- **The Bachem site** (sources: Bachem site page with an aerial photo outlining the plot; NFZ; media 2022–2026): the open fields **south of the DSM works**, bounded to the west by the A3 near Eiken and to the south by the railway; the Südspange's "DSM/Bachem" section passes it (#42). A small **wood** stands inside the plot. Gemeinde Eiken; Bachem calls it "Sisslerfeld". Area about **155,000 m²**, bought from DSM in 2022; investment over CHF 500 million; production from 2030. No building application, plans, renderings or heights are published.

## My calls (not discussed; the maintainer may overrule)

- **Pause menu:** "End tour" replaces "Main menu" during the tour, as in the tutorial.
- **Bachem hint text** says what is known and what is not, e.g. „Bachem baut hier ein neues Werk, Produktion ab 2030. Die Hallen sind eine Illustration, Pläne gibt es noch keine.“
- **The wood stays** inside the Bachem plot, as on Bachem's own map.
- **Sources** for the future content (NFZ, Bachem, Kanton / #42) go into the About page credits, as #582 asks.
- **Not counted as played-through:** finishing the tour sets no flag and changes no preselection; `lastModeFrom` treats `future` like `tutorial` (never restored), so a returning player is not dropped into the tour.
- **The tour starts near the K295 end of the Südspange**, so station 1 is reached within a short drive. Station 1 sits on the Südspange itself (between the K295 junction and section 3), station 2 on the road by the Bachem plot; both are reachable by road in one short drive each.
- **Locating the Bachem plot:** derive it from OSM (the farmland south of the DSM works, west of it the A3, south the railway, the wood inside it), convert to world metres with the pipeline's usual transform, and check it with a top-down screenshot against Bachem's aerial photo before placing halls. The halls must keep clear of the A3, the Südspange, the railway and the wood.
- **Driving only, no score:** the tour has no on-foot steps, no time limit and no score; a missed checkpoint just stays the target, a flip or crash uses the normal reset.
- **The future state is scoped to the tour:** set on tour start, cleared on tour end, on "End tour", on a mode switch and on reload. The 1952 hotkey (<kbd>Ctrl</kbd>+<kbd>Y</kbd>) is off during the tour; future and 1952 are never on together.
- **`?mode=future` wins over the first-visit tutorial**, which `startModeFrom()` already does (an allowed `?mode=` comes first). Outside Hochrhein the mode is hidden, using the same gating as `NEEDS_VIEWPOINTS`, and `?mode=future` falls back as today.
- **The halls are solid:** they collide like other buildings (registered as future-only solids, mirroring `ERA.solids`).

## Left to the builder

- Station positions, checkpoint chain and start pose (within the facts above), and the Südspange hint text.
- The hall layout: a few large, plain, light-grey industrial halls with flat roofs on the plot, sized plausibly for a pharma site, not filling every square metre; no logos.
- How the future flag is stored and tagged (mirroring `ERA`), and how the tour finishes (reuse of the tutorial's result screen or a sibling).
- Analytics: send the mode like the other modes, nothing more.
- Tests: node tests for the pure parts (mode list, tour definitions), one Playwright file for the tour end-to-end.
