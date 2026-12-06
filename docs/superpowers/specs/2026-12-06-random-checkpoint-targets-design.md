# More random checkpoint targets (#1417)

Playtest 2026-12-06: five places should be able to come up as random checkpoints (#1117).

## Cause (measured 2026-12-06 on `data/world_hochrhein.json`, today's road graph, start 1882.9 / -292.2)

The pool (`randomPool`, `game.js:6134`) is the jump entries without ramp/wreck/depot whose jump spot snaps to the main road network within 60 m. `sixApart` (`courses.js:70`) then drops everything beyond `RANDOM.radius` = 4000 m of the start.

| Target | Where | Why it never comes up |
|---|---|---|
| A3 bridge Mumpf | -3385 / 692, 5.4 km | not an entry; beyond 4 km. Snaps to Ankengasse (road 25858955) at 1.4 m |
| Flugplatz Schupfart | anchor -1219 / 4634, 5.8 km | beyond 4 km, **and** the anchor is 131 m from the nearest service road (223083965), which is not in the main network: nearest main-network road is Staffelweg at 220 m. Fails the 60 m snap |
| LANDI-Turm | 1833 / 628, 0.9 km | **already in the pool and in radius**: 35 of 150 simulated seeds contain it. No change needed |
| Chapel Sisseln | Fridolinskapelle, OSM w171822707, world building 171822707, centre about 1744 / -419 | not an entry. Snaps to Friedweg (residential) at 12 m |
| Rhine spot Sisseln | see below | not an entry |

Course 1 is 13 337 m long, so a random course must be 10 003..16 672 m (`lo`/`hi`).

## Design

1. **Drop `RANDOM.radius`** and its check in `sixApart`. Every pool target is possible; only the course length (`lo`..`hi` of course 1) limits how far a target may be. Far targets then show up in courses that fit the length.
2. **Four landmark entries** in `landmarks.js` (`LANDMARK_INFO`):
   - `A3-Brücke Mumpf`, Mumpf, `at: [-3385, 692]`, `modern: true`.
   - `Fridolinskapelle`, Sisseln, `building: 171822707`.
   - `Rhein-Ufer Sisseln`, Sisseln, `at: [1404.4, -425.5]`, `look: [1401.4, -443.5]`.
   - `Flugplatz Schupfart` (existing): add `jump: [-1014.6, 4716.9]`.
3. **Rhine spot chosen:** the bend of Innermattstrasse at the north edge of Sisseln. Road 1238810907 / 1238810651 (`unclassified` / `residential`, drivable, in the main network, snaps at 0.6 m), route 618 m from the start. The road ends 18.3 m from the Rhine bank (nearest bank point 1401.4 / -443.5, from the Rhine water polygons); `look` points the car at the water. Other candidates: Hinterdorfstrasse end (32 m from the bank, only 106 m from the chapel, so it would rarely pair with it); Murger Weg (11-29 m from the bank, but OSM has removable bollards with `motor_vehicle=no` at about 2418 / -776, and the route is 9.4 km round).
4. **Schupfart jump spot:** `-1014.6 / 4716.9` is the end of the non-modern road 26009140 where Staffelweg starts. It is on the main network, 288 m from the airfield centre and about 90 m from its buildings, and not a gone road in the 1952 layer. J now lands there, facing the airfield, instead of on the unconnected apron service road.

## Measured effect (150 seeds, same start, cached real route lengths)

| | found | with a target farther than 4 km | average length | A3 Mumpf | Schupfart | chapel | Rhine | LANDI |
|---|---|---|---|---|---|---|---|---|
| now | 150 | 0 | 13 677 m | 0 | 0 | 0 | 0 | 35 |
| after | 150 | 81 | 14 211 m | 17 | 4 | 19 | 26 | 29 |

Schupfart is rare (route 7.3 km from the start, only fits courses that otherwise stay near it), which is the length rule working.

## Acceptance criteria

- `RANDOM` has no `radius`; `randomCourse` accepts a pool whose points are all farther than 4000 m from the start when the length fits.
- The pool contains the A3 bridge Mumpf, Flugplatz Schupfart, LANDI-Turm, Fridolinskapelle and Rhein-Ufer Sisseln, each snapping within 60 m on today's road graph.
- `LANDMARK_INFO` has the three new entries (50 total); Schupfart carries the jump spot.
- A real-world-file test proves the five pool memberships.
- The changelog has one player-facing entry.

## Assumptions

Accept-low policy: not set.

- **A1** [confirmed] Targets outside the 4 km radius: answer "Radius weg, Länge zählt": drop RANDOM.radius as a pool filter; every target in the world is possible, only the course length must fit RANDOM.lo..hi. Far targets then appear in longer courses.
- **A2** [confirmed] Rhine spot: answer "Anreicherung wählt": pick a bank access or viewpoint at Sisseln that a car reaches on a road or track; the spec names and justifies the choice (coordinates, road it snaps to). Chosen above: Innermattstrasse bend 1404.4 / -425.5.
- **A3** [high] The field and its check are removed, not set to `Infinity`. Rejected: keeping a dead `radius` key. `courses.js:43,70` are its only uses; `tests/courses.test.mjs:95` asserts it and changes.
- **A4** [high] LANDI-Turm needs no code change. Rejected: forcing it into the pool. It is already pooled and in range (simulation above; `landmarks.js:40`).
- **A5** [high] The chapel is the Fridolinskapelle (OSM w171822707, `building:` entry like the other Sisseln buildings, `landmarks.js` Gemeindehaus entry). It is the only chapel in Sisseln in `pipeline/cache/osm/hochrhein.osm.pbf` (Herz-Jesu-Kapelle w162190497 is in Murg, far north).
- **A6** [med] Schupfart gets a `jump` on the main network, which moves its J landing from the nearest road (the apron service road) to the Staffelweg start. Rejected: a pool-only override (two positions per entry) or a larger snap radius (would let a checkpoint sit off the route network). `game.js:4714` shows J already honours `j`.
- **A7** [med] `A3-Brücke Mumpf` is `modern: true` like the Hallenbad (`landmarks.js` Hallenbad entry, #1240): the A3 bridge road 137682787 is `modern` in the world file, so the entry is hidden in the 1952 layer. Rejected: leaving it visible in 1952 where the bridge does not exist.
- **A8** [med] Names: `A3-Brücke Mumpf` and `Rhein-Ufer Sisseln`, plain German strings in `landmarks.js` like every other entry; no i18n key.
- **A9** [high] `minGap`, `lo`, `hi`, `tries` stay. Rejected: widening the length window; the simulation finds a course for 150/150 seeds.

## Consequences

- Courses with far targets are now common (81 of 150 seeds have one). The average length moves from 13.7 km to 14.2 km, still inside 10.0..16.7 km.
- Every previously drawn seed now yields a different course (larger pool, no radius). Random courses have no stored best time (`courseBestKey`), so no records are lost. Both players of a race use the same build, so the seed still matches.
- J for Flugplatz Schupfart lands about 290 m from the airfield instead of beside the apron.
- The pool grows from 40 to 44 targets.
