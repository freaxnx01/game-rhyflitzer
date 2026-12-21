# Tour order: cable car third, bridge back to Sisseln last (#2112)

## Intent

New order of „Sisslerfeld morgen" (decided by the user): 1 Südspange, 2 Bachem, 3 cable car over the Rhine (its ride no
longer ends the tour), 4 from the German side over the Rhine bridge back to Sisseln as the last stop, with today's
`tourHintSisseln` text.

## Today

- `future.js:15-24`: stations `suedspange`, `bachem`, `sisseln` (1356.0 / -226.0), `seilbahn` (1046.3 / -141.2,
  `endsOnArrival: true`).
- `game.js:7143-7168`: after the last station `stepTourRide` points at the valley cabin; `cableNear` (`game.js:1993`)
  needs `TOUR_RUN.i >= stations.length`; the cabin's arrival (`game.js:2006`) calls `finishTour`.
- The car stays parked at the valley station while the player rides (`FOOT.car`, `game.js:5914-5928`). The cabin ends
  at the top station (`cablecar.js:24-28`: 1046 / -726, German bank) with the player on foot.

## Findings (from the code and `data/world_hochrhein.json`)

- The bridge deck `CROSSINGS[0]` (`rheinquerung.js:25-28`): `a` = (1352, -300) south end, `b` = (1352, -700) north end;
  approaches: south [[1360,-152],[1352,-300]], north [[1352,-700],[1356,-873]] up to the Schaffhauser Strasse (road
  within 4 m of 1356/-873). The north approach crosses the **Murger Weg** (OSM way 108784140, `service`, 4 m wide, runs
  east-west) at about z = -721.
- From the top station (1046, -726) the Murger Weg lies 29.9 m away: at x = 1046 its centre line is at z ≈ -696 (between
  points 981.5/-690.2 and 1183.3/-708.3), heading -0.0895 rad (east, slightly north). The deck's north end is 306 m east.
  So the German-side route is: top station -> Murger Weg -> east 306 m -> the north approach -> south over the deck.
- Today's station 3 (1356, -226) is on the south approach, t = 0.5 of (1360,-152)->(1352,-300): proven by
  `tests/future.test.mjs` "stands on the bridge's south approach".

## Goals

- Station order as above; pips stay 4; the toast is still `Station k/4`.
- Reaching station 3 (cable car) only shows its hint; the ride's **arrival** completes it and the tour goes on.
- On arrival the cabin is released, the player's car appears on the Murger Weg 30 m south of the top station, the target
  arrow points at the car until the player is in it, then at station 4.
- Station 4 reuses (1356.0, -226.0) and `tourHintSisseln`; arriving ends the tour (result overlay as today).

## Non-goals

- No change to the tour start, the Südspange/Bachem stations, the end text strings, or the cable-car ride itself.
- No new road or deck geometry; no change to `rheinquerung.js` or `cablecar.js`.

## Design

- `future.js`: station order `suedspange, bachem, seilbahn, sisseln`. The `seilbahn` entry gets `awaitsRide: true`
  (replaces `endsOnArrival`) and `afterRide: { x: 1046.0, z: -696.0, th: -0.0895 }` (where the car is parked after the
  ride). New pure `tourAwaitsRide(def, reached, rideDone)`: true when station `reached - 1` has `awaitsRide` and the ride
  is not done. `tourDone(def, reached)`: true only for the last station (no `arrived` argument any more).
- `game.js`: `TOUR_RUN` gets `rideDone: false`. `arriveAtStation`: no `finishTour` unless `tourDone`; for the ride station
  the hint is the cable-car hint as today. `stepTour`: while `tourAwaitsRide(...)` call `stepTourRide(TOUR_RUN.i - 1)`
  (marker on the valley cabin, hint kept until boarding, nothing timed). `cableNear` (`:1993`) uses `tourAwaitsRide`
  instead of `i >= length`. `stepCableRide` arrival (`:2006`): `rideDone = true`, `CABLE.ride = cableRideIdle()`
  (cabin back in the valley, walker released at the top station), `parkCarAt([afterRide.x, afterRide.z, afterRide.th],
  WV.groundAt(...))` so `getIn` works there, `hintIn = tourHintSeconds(new text)`.
- Leg hint after the ride: a new string `tourHintDrueben` (EN/DE) is shown for its reading time; while the player is on
  foot the target is the car (`tutCarTarget`, as `game.js:7121`), afterwards station 4 with `tourDriveTo(4, 4)`.
- `finishTour`: `TOUR_RUN.endIn = Math.max(TUT.endS, hintIn)`, so the long bridge text (#2109: 17.7 s) is not cut off by
  the result overlay after 6 s.
- Strings: `tourHintDrueben` EN: "You are across the Rhine. Walk to your car on the Murger Weg, drive east and then south over the new bridge back to Sisseln." DE: "Geschafft, Du bist über dem Rhein. Geh zu Deinem Auto auf dem Murger Weg, fahr ostwärts und dann südwärts über die neue Brücke zurück nach Sisseln."

## Assumptions

- **A1** [high] Stop 4 = (1356.0, -226.0) on the bridge's south approach, i.e. "just south of the deck in Sisseln". Rejected: a point on the deck (a stop mid-bridge ends the tour before the crossing is done); a new point near the south ramp (an unproven road position). Evidence: `future.js:19`, `tests/future.test.mjs:19-25` (already proven on the road surface).
- **A2** [high] The player must cross the whole deck north to south to reach it; the only way from the German bank to (1356,-226) in the game is the deck. Evidence: `rheinquerung.js:25-28`.
- **A3** [med] After the ride the car is parked on the Murger Weg at 1046.0 / -696.0, th -0.0895, and the player walks the 30 m to it. Rejected: teleporting the walker into the car (abrupt, the ride's end view is lost); leaving the car in the valley (it is on the Swiss bank, no way over the river). Evidence: way 108784140 points above; `parkCarAt` `game.js:4841`; the top station spans z -742..-710 (`cablecar.js:33-38`, station d 32), so the car stands 14 m clear of it. The spot must be verified in a browser (Task 4).
- **A4** [med] The Murger Weg meets the bridge's north approach (they cross at z ≈ -721), so it is a drivable chain. Rejected: a new connector. Evidence: world file geometry above; `crossingCorridor` makes the approach a road corridor. Verify by driving (Task 4).
- **A5** [high] Station 4 keeps the text `tourHintSisseln` (the user decided). It says "planned here", which is where the car arrives from the north; no edit.
- **A6** [med] New string `tourHintDrueben` for the leg after the ride, not `tourDriveTo` alone, because the player is on foot with no road known. Rejected: reusing `tourDriveTo` (it does not say to walk to the car). Evidence: `game.js:7121` shows the same car-target idea in the tutorial.
- **A7** [med] No toast or pip change at the ride's arrival: the pip is counted on reaching the cable-car station, as today. Rejected: a second toast `Station 3/4` (a duplicate).
- **A8** [low] The result overlay waits `max(6 s, hint time)` after the last station. The user may prefer to read the text and see the result at once. Rejected: cutting the text at 6 s.

## Consequences

- The end text `tourEndCableCar` ("The cable car over the Rhine was studied in 2023 and dropped...") now appears after a bridge, not a ride. Still true; the ride just happened earlier. Not changed.
- A player who skips the car (walks to the bridge) cannot reach station 4 on foot: stations count only when driving (`game.js:7150`, `!FOOT.on`).
- `tests/test_future_mode.py`, `tests/test_cablecar.py` and `tests/future.test.mjs` assume the old order and are rewritten.
- The tour never offers the ride twice (`rideDone`).
- The cabin shows back in the valley station right after arrival (as `endFoot` does today).

## Acceptance criteria

- [ ] `TOUR_DEFS.hochrhein.stations.map(s => s.id)` is `['suedspange','bachem','seilbahn','sisseln']`; `tourDone` is true only for index 3.
- [ ] Reaching the cable-car station does not end anything; E at the cabin boards only while the ride is awaited; after the ride no second boarding is offered.
- [ ] After arrival the player is on foot at the top station, the car stands at the Murger Weg point, the target arrow points at the car; `getIn` there works.
- [ ] Driving the car from the Murger Weg point east to x = 1352 and south over the deck ends at station 4 within 120 s of play; toast `Station 4/4`; the Sisseln text shows; the result overlay appears after `max(6, hint)` s.
- [ ] A new tour starts fresh (`rideDone` false, car and cabin reset).
- [ ] German and English strings exist; no console errors.
