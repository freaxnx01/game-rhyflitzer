# The future tour starts at the Smile-Kreisel (#1750)

## Intent

Future mode „Sisslerfeld morgen" today drops the player on the Südspange's K295 leg
(`future.js:13`, x 1510.8 / z 424.0). The user wants the tour to start at the Sissler
**Smile-Kreisel** instead (`courses.js:13`, x 1270 / z −148), so the drive begins at a
landmark everybody knows and leads from the roundabout onto the Südspange. The existing
stations (Südspange straight, Bachem, Seilbahn) stay unchanged.

## Goals / non-goals

- Goal: `TOUR_DEFS.hochrhein.start` sits on the road just out of the Smile-Kreisel,
  facing the exit that leads to the Südspange.
- Non-goal: new stations, new hints, new strings, any change to the tour logic in `game.js`.
- Anti-goal: a start pose inside the roundabout's island or off the road.

## Road probe (data/world_hochrhein.json)

- The roundabout ring is way 190288657 (oneway, centre ≈ 1265 / −146, radius ≈ 11.5 m).
- Its south exit is Laufenburgerstrasse way 1382560057 (oneway, outbound):
  (1258.4, −135.0) → (1264.6, −123.6) → (1270.3, −106.7). It continues as
  1238813628 / 1238813629 / 1382560058 / 1382560059 / 1238813630 / 4803544 south-east
  to the Südspange's east end (1528.2 / 409.2, way −42001), ≈ 615 m of road.
- From there the Südspange runs west to station 1 (1230.0 / 573.5), ≈ 340 m.
  Whole drive to station 1: ≈ 950 m.

## Approaches

1. **Move only the start pose** onto the roundabout's south exit leg (chosen). One data
   edit; the yellow arrow to station 1 does the rest.
2. Start pose plus an extra first station at the Laufenburgerstrasse/Südspange junction,
   so the arrow follows the road. Rejected: changes the station count (3 → 4), adds a
   hint string in two languages and touches the Playwright tour test; the issue says the
   stations stay.
3. Start on the ring itself. Rejected: a pose on a 11 m-radius curve is fiddly and risks
   the island; the exit leg is straight.

## Design

- `start: { x: 1265.4, z: -121.2, th: 1.246 }` — on way 1382560057's second segment,
  ≈ 27 m from `SMILE`, heading = atan2(16.9, 5.7) toward (1270.3, −106.7), i.e. south
  down Laufenburgerstrasse (x east, z south, forward = (cos th, sin th)).
- Update the comment above `TOUR_DEFS` and the trailing comment on `start` to say where
  the tour starts now; update the `startPose` comment in `game.js` (#582 note) only if it
  names the K295 leg — it does (`game.js:6773`), so reword that comment.
- Tests (`tests/future.test.mjs`): the old invariant "starts within 400 m of station 1"
  described the old design; replace it with "starts at the Smile-Kreisel": within 35 m of
  the `Smile-Kreisel` checkpoint in `HOCHRHEIN_COURSES`, and still within 1000 m (straight
  line) of station 1. Plus a heading check: forward vector points south (sin th > 0.9).
- `tests/test_future_mode.py` is data-driven (reads `TOUR_DEFS.hochrhein.start`), no edit.
- CHANGELOG entry under `[Unreleased]`.

## Left to the builder

Nothing structural. If the car spawns visibly off the road in the browser check, nudge
the pose along the same segment, never onto the ring.
