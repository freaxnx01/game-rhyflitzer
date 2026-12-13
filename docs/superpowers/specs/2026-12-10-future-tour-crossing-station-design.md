# Future tour: the Rhine bridge Sisseln as a station before the cable car (#1752)

## Why

The two planned Rhine crossings of the future mode (#1686, spec `2026-12-10-future-rhine-crossings-design.md`) are
drivable, but the guided tour never leads to them, so a player never learns they exist. That spec left them out
because the cable car must stay the last station (`endsOnArrival`). Decision in #1752: add the crossing(s) as stations
**before** the cable car, which stays the finale.

## Goals

- The tour order becomes Südspange → Bachem → **Rheinbrücke Sisseln** → cable car.
- The new station has a hint text in EN and DE saying what is planned there, that the position is approximate, and
  that a second crossing (bus, bikes, pedestrians only) is planned further west between Stein and Bad Säckingen.
- The cable car stays the last station; the tour still ends on the cabin's arrival.

## Non-goals / anti-goals

- No separate station for crossing B (Stein–Bad Säckingen) — see Approaches.
- No change to the crossing geometry, boards, the cable car, the tour logic in `game.js`, or the tour start
  (#1750 moves the start separately).
- Never present the position as a published alignment (the crossings spec's rule).

## Approaches

1. **One station on crossing A's south approach (chosen).** A lies on the way: Bachem (820, 503) → station
   (1356, −226) ≈ 905 m, station → cable-car station (1046.3, −141.2) ≈ 321 m. B is named in A's hint, so the player
   learns both exist.
2. **Two stations, A and B.** B's south end (−842, −312) is ≈ 1.9 km west of Bachem and ≈ 1.9 km from the cable car —
   the opposite direction. Adds ≈ 3.5 km of driving to a short tour. Rejected.
3. **Station on A's deck, over the water.** The player would have to U-turn on a bridge, and the station marker is
   placed at `groundH(x, z)` (`game.js` `stepTour`), which may read the river bed under the deck. Rejected.

## Order and the bus-only crossing (settled 2026-12-13)

The tester was unsure where in the order the crossing belongs; only "cable car last" was fixed. Decision: **after
Bachem, before the cable car**, because
- the route then reads as one loop: tour start (#1750: Smile-Kreisel, 1265/-121) -> Südspange straight (≈ 4 km north
  of it) -> Bachem -> back south to the bridge (≈ 905 m) -> cable car (≈ 321 m). The bridge is the natural stop on the
  way back to the cable car's valley station;
- first or second place would put the station within ≈ 140 m of the new start (#1750) or send the player back and
  forth across the plant area;
- the hint then follows the Bachem hint (plans for the area) with the infrastructure that serves it.

Crossing B (Stein–Bad Säckingen, `busOnly: true`, `rheinquerung.js:25`) gets **no station of its own**: the car may
only take it as a forbidden shortcut, and the tour is driven by car. It is named in the bridge's hint, so the player
learns about it without a detour.

## Design

- `future.js` `TOUR_DEFS.hochrhein.stations`: insert
  `{ id: 'sisseln', x: 1356.0, z: -226.0, hint: 'tourHintSisseln' }` between `bachem` and `seilbahn`. The point is the
  middle of crossing A's south approach `(1360, −152) → (1352, −300)` (`rheinquerung.js` `CROSSINGS[0]`), on the draped
  approach ribbon, ≈ 50 m past the board `crossingBoardA` and ≈ 74 m short of the deck's south end — the bridge is in
  view ahead.
- `strings.js`: new key `tourHintSisseln` in EN and DE (plain string, like `tourHintBachem`).
  - EN: `A road bridge over the Rhine to Germany is planned here, reserved in the cantonal structure plan. Further west, a crossing between Stein and Bad Säckingen is planned for buses, bikes and pedestrians only. Both positions are approximate.`
  - DE: `Hier ist eine Strassenbrücke über den Rhein nach Deutschland geplant, gesichert im kantonalen Richtplan. Weiter westlich ist zwischen Stein und Bad Säckingen eine Querung nur für Bus, Velo und Fussgänger geplant. Beide Lagen sind geschätzt.`
- `game.js` needs no logic change: `stepTour` / `arriveAtStation` / `stepTourRide` iterate `TOUR_DEF.stations` and
  use `stations.length`; `tourDone` only looks at the last station.
- Tests: `tests/future.test.mjs` pins the new order and that the station lies on A's south approach (within `hw`);
  the cable-car station test reads the **last** station instead of index 2. `tests/test_future_mode.py` walks four
  stations (`of == 4`) and asserts the new hint.
- The crossings spec's "Tour: no new station" line gets a pointer to this spec.
- CHANGELOG entry for the player.

## Left to the builder

- Exact test wording; any comment wording.
