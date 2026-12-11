# The two dropped road-underpass sites: Gartenstrasse and Lohgerbe (#1613) — Design

## Intent

#1044 cuts roads under low road decks, but it drops a crossing whose cut ends capped and leaves the site as it was.
Two sites are still dropped (`tests/test_road_underpass.py:25-27`, `DROPPED`). The issue asks for one design call
per site. This spec makes both calls from measured numbers, not from the #1044 table, which predates #1196 / #1272.

## What the site looks like today (measured, main @ 96cd893d, headless probe 2026-12-11)

**Gartenstrasse** (A3 decks w107186377 / w107186388, service road w345612508, both TLM-measured):

- Road surface under the decks: 51.57–51.79. Deck surfaces: 55.61–56.49 (`SEATS`, #1272). Clearance by
  `__mm.roadCrossings()`'s rule (surface − `UNDERPASS.deck` 1.2 − road) ≈ 2.95 m.
- The TLM rule (`tlmFloorTarget`, `world.js:298`) wants the floor at `min(yU, surface − 1.2 − TLM_CLEAR_MIN)` with
  `TLM_CLEAR_MIN = 3.0` (`world.js:261`): about 0.1–0.2 m under today's road. The shortfall is therefore
  **centimetres, not metres**. The #1044 table (clearance 2.96 / 3.14, `docs/superpowers/specs/2026-11-17-road-bridge-underpass-design.md:88-89`)
  was taken with the decks 2–3 m too low, before #1272.
- The build log says `road underpass at Gartenstrasse (3908, 4037): capped (bridge), no cut` and the same at
  (3914, 4024). The cap is `cutNetwork`'s `kind: 'bridge'` (`world.js:435`): a node of the cut's road lies within 0.6 m
  of the **path** footbridge w138786586 (cls `path`, layer 0, 28.5 m, seated h0 52.01 / h1 53.10). A bridge cannot
  descend, so its ground caps the floor above the target.

**Lohgerbe, Bad Säckingen** (deck w162987100, service, layer 1; road w162941411):

- The deck's west end joins the 10.2 m bank road w91453296 (ground 6.6). Its **east end (-1546.3, -319.4) joins no
  road** and lies **inside building w91452547** (Schützenstraße 10–18, 64 × 61 m, flat roof, `h` 7.3, `hsrc` dsm).
  That makes the deck a ramp onto the building's roof deck, not a bridge that lands on the ground.
- `fillBridgeHeights` (`game.js:669`) seats every end on `terrainH`, and `seatGenericEnds` (`game.js:618-621`)
  skips an end with no road. So the free end sits on the ground: h0 6.28, h1 3.76. The deck dives towards Lohgerbe
  and its surface over the road is 4.48, with the road at 3.70: **0.65 m** gap. A car on Lohgerbe rides up onto the deck
  (`__mm.ground` reads 4.47 at (-1551.2, -323.1), against 3.69–3.75 around it).
- No cut can fix this. Headroom under that deck needs a floor of 4.48 − 1.2 − 4.5 ≈ −1.2, below the water bound
  (Rhine −1.49 + 1.0 = −0.49). Cutting that deep also sends the network into Werderstraße, which drops the bank road's
  far end (the `bank` cap the log reports).

## Goals

1. **Gartenstrasse becomes a kept road cut.** A **foot bridge** (OSM `cls` in `path`, `footway`, `cycleway`,
   `bridleway`, `steps`, `pedestrian`) no longer caps a **road** cut: `buildCuts` adds those decks' ids to `makeCut`'s
   `skip` set (`game.js:967`, `game.js:971`), next to the cut's own deck and bank roads. Rail cuts (`makeCut(c)`,
   `game.js:961`) keep today's network unchanged. Both Gartenstrasse crossings are then cut to the TLM floor, and they
   get the trough walls and the deck box every other A3 underpass has.
2. **The footbridge follows the road down.** Any end of w138786586 whose surface the cut lowers is re-seated on the
   driven surface, so there is no step of more than 0.3 m between the footbridge and the ground it meets.
3. **Lohgerbe's ramp lands on the roof.** A generic road deck end that joins no road and lies inside a building with
   `roof === 'flat'` is seated at `terrainH(end) + building.h`, the roof top. The rule applies to every deck, but it is
   limited to service-class decks (`cls === 'service'`, the class OSM uses for parking ramps). Over Lohgerbe the
   ramp then clears the road by ≥ 4.45 m with **no cut**, so the water bound stays unused, and Werderstraße and the bank
   road stay as they are.

## Non-goals

- Driving onto the building's roof (roof colliders / a drivable roof deck). The ramp ends at the roof edge as OSM
  draws it.
- Any change at kept cuts: the 15 kept cuts keep their floors, arms, walls and seats (`SEATS`).
- Any world / pipeline rebuild.
- The visible leftovers at kept sites (#1614).

## Anti-goals

- A cut deeper than the measured road at Gartenstrasse just to reach 4.5 m. #1196 made swissTLM3D's road height
  the truth under a measured deck, and the real underpass is about 3 m high.
- Lowering Werderstraße or re-seating the Lohgerbe bank road (w91453296): the deck's west seat (h0 6.28) stays.
- A Lohgerbe floor under the water bound.

## Approaches considered

**Gartenstrasse**

- **Foot bridges don't cap road cuts; the footbridge re-seats (chosen).** It is the smallest change that matches what
  the cap protects: a footbridge is not a road the car can descend on, and a 0.1–0.2 m drop at its end is invisible.
  Kept road cuts are unaffected because none of them touches a footbridge below ground; otherwise it would be capped
  and dropped today.
- *Cut part-way and keep the capped floor:* rejected. The cap sits about 3 m from the crossing, so the capped floor
  is today's road and nothing would change.
- *Leave it dropped and just raise the headroom note:* rejected. It leaves the only A3 underpass without trough walls
  or a deck box.

**Lohgerbe**

- **Seat a free service-deck end on the flat roof it ends in (chosen).** It removes the cause (an end seated on the
  ground inside a building) and the gap together, with no cut, no water bound and no Werderstraße change.
- *Keep the free end level with the west seat (h1 = h0 = 6.28) and cut 3.1 m:* rejected. That gives 1.4 m clearance
  before the cut, and the cut's arms run up Lohgerbe w162941420 towards the Werderstraße junction. It risks the same
  `bank` cap, and the deck would end in mid-air at the building wall.
- *Lower Werderstraße and re-seat the deck end on it (the issue's suggestion):* rejected. The deck needs about
  5 m of headroom, the water bound allows a 4.2 m cut at most, and the bank road and the junction it ends on would
  have to drop about 3.8 m.

## Builder notes

- **Pure helpers go in `world.js`, tested first in `tests/world.test.mjs`:** `FOOT_CLS` (a `Set`),
  `pointInRing(ring, x, z)` (even–odd), and `roofSeat(buildings, x, z)`. `roofSeat` returns the `h` of the first
  `roof === 'flat'` building whose `ring` contains the point, or `null`.
- **Where the roof seat runs:** in `seatGenericEnds` (`game.js:618`), in place of the `if (!roads.length) continue;`
  branch. When `b.r.cls === 'service'` and `roofSeat(L.buildings, …)` is non-null, set `b['h' + k] = terrainH(end) + h`
  and `b['seat' + k] = false`, then continue. The function runs in both seat passes (`game.js:669`, `game.js:2552`),
  so the second pass must give the same value. Use `terrainH` in both passes, not `surf`: the roof is measured from
  the ground, not from a road ribbon.
- **The footbridge's re-seat:** check first whether `seatGenericEnds`' second pass already moves it. `roadsFrom`
  (`game.js:578`) only matches road *ends* within 0.5 m, and w138786586's start (3906.5, 4039.6) is not a
  Gartenstrasse end. If its seat does not follow, seat that end on `roadTopH` at the end point in the second pass.
  Do this only for a foot bridge whose end lies in a road cut's corridor (`hw + UNDERPASS.margin`), not for every
  foot bridge.
- **Test pins:** `EXPECTED` (kept cuts with `depth > 0`) becomes 15 plus the Gartenstrasse crossings that end with
  `depth > 0`. `tlmNoCut` may leave one at depth 0; that is fine and is then pinned at 0. Measure it and pin it with a
  comment, the way the file does for every other site.
- **The headroom rule:** `test_every_road_underpass_has_headroom` asserts `clearance >= 4.45` on every kept cut.
  Gartenstrasse is cut to the TLM rule (about 3.0 m by design). Add an explicit `MEASURED_LOW` dict for these two
  crossings with bound `TLM_CLEAR_MIN − 0.05 = 2.95`. Do not loosen the rule for every TLM crossing.
- **`test_lohgerbe_stays_as_it_was` is replaced** by `test_lohgerbe_ramp_clears_the_road`. That test checks:
  - the deck surface over Lohgerbe minus 1.2 minus the road is ≥ 4.45;
  - `cutDepth` at the crossing and along Werderstraße stays < 1.0 / == 0, as today;
  - the deck seats are h0 ≈ 6.28 and h1 ≈ `terrainH + 7.3`, measured and pinned.

  Lohgerbe leaves `DROPPED`. If `roadBridgeCrossings` still reports it as a depth-0 record, the `depth == 0`
  headroom assertion covers it.
- Run Playwright tests in the foreground. Commit and push before running them.
- **CHANGELOG** (players): one entry under `[Unreleased]`. The Lohgerbe ramp in Bad Säckingen now climbs to the
  rooftop parking instead of blocking the street. The Gartenstrasse underpass under the A3 gets its walls.
