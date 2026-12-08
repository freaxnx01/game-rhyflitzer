# Speed limits on every road, CH/DE place and speed signs (#797)

Status: approved in headless quick mode (`/enrich 797 --quick --headless --accept-low`), 2026-12-08.

## Intent

The maintainer asked: "Outside, e.g. between Sisseln and Laufenburg, 80 km/h is allowed. Do we have speed data?
Can we put up traffic signs (also CH/DE place signs)?" Today the world file has no speed data at all; PostAutos and
the autopilot drive by a per-class table (`route.js:18` `CLASS_KMH`, "not a traffic rule"). Ortstafeln exist only on
the hand-made fallback path (`game.js` `if (!L) { sign(...) }`, comment "OSM city-limit signs are a follow-up").

Goal: the Hochrhein world knows the posted limit of every road, shows the signs a driver would see (place signs at
village entrances/exits, round speed signs where the limit changes), and PostAutos keep to it. #208 (autopilot at the
posted limit) can then build on the same data.

## Goals

- Every road in `data/world_hochrhein.json` carries `vmax` (km/h) and `vsrc` (`"tag"` or `"default"`).
- The world carries `roadSigns`: place signs (CH blue / DE yellow) and speed signs, each with position and heading.
- The game draws them on the OSM world, readable from the driving direction (FrontSide faces, #795).
- PostAutos aim at the posted limit (curves and junctions still slow them, as today).

## Non-goals

- The autopilot (#208) keeps `CLASS_KMH`. Only the PostAuto switches in this issue.
- HUD limit sign next to the speedo (issue says optional; follow-up together with #773's fade).
- Zone-30 entrance signs on residential streets, motorway signage, "next place" text on the DE exit sign.
- Speed data for the Ehrendingen world and editor/generated worlds (`region.build_world`). They keep working
  without `vmax` (the game falls back to `CLASS_KMH`).
- Enforcement, fines, or any player speed rule.

## Anti-goals

- Real logos or official fonts on signs (generic, "Barlow Condensed" like the existing Ortstafeln).
- A mirrored sign face from behind (#795).
- A rebuild of the world from the OSM extract: CI has no extract.

## Constraints found in the repo

- **CI has no OSM extract** (`docs/11-pipeline-osm.md`: "a CI runner has no OSM extract"). Speed data must reach the
  world through a **retrofit** over the committed world file, like `road_profiles.py`, `era_1952.py`, `cap_ridges.py`.
- World road `id` is the OSM way id (game-only roads are negative, `world_extra_roads`).
- `ch_outline.geojson` (LV95) decides the country; game → LV95 is `E = origin.E + x`, `N = origin.N - z`
  (`pipeline/tests/test_terrain_shipped.py`).
- Gemeinde boundary lines are in `world["boundaries"]`; `places.gemeinde_at(x, z, lines)` names the Gemeinde around a
  point. The world's Gemeinden: Bad Säckingen, Eiken, Frick, Kaisten, Münchwilen, Murg, Sisseln, Stein, Wallbach, …
- `era_roads.py` writes `modern` as the **last key** of a road, `road_profiles.py` writes `zp` right after `pts`.

## Measured (data probe on `cache/osm/hochrhein.osm.pbf`, 2026-12-08)

- Of the world's 3,568 OSM road ways, **2,068 carry a speed tag**. Main roads are almost fully tagged:
  primary 399/399, secondary 176/178, tertiary 208/246, trunk 18/18, motorway 62/62. Untagged are mostly
  `residential` (512), `service` (695), `unclassified` (176), `living_street` (56).
- Values: 30, 50, 80, 60, 120, 100, 70, 20, a few 7/10/40, one `CH:rural`, one `walk`.
- **61 `traffic_sign=city_limit` nodes**, almost all on the German side (Bad Säckingen, Murg, Wallbach, Rippolingen,
  Harpolingen, Rhina, Niederhof, Öflingen …); on the Swiss side only Frick/Oeschgen/Gipf-Oberfrick (south edge).
  Swiss Ortstafeln therefore have to be **derived**.
- Test anchors: way **232342876** (tertiary Hauptstrasse east of Sisseln towards Kaisten/Laufenburg, game ≈ 2928,−292)
  is tagged 80; way **1239353383** (Sisseln Hauptstrasse in the village, ≈ 1819,−286) is tagged 50.

The probe's output is committed as **`pipeline/speeds_hochrhein.json`** (90 KB):

```json
{"about": "...ODbL...",
 "ways": {"<way id>": {"maxspeed": "80", "source:maxspeed": "CH:rural", ...}},
 "cityLimits": [{"id": 1861720439, "name": "Bad Säckingen", "dir": "", "lon": 7.9283929, "lat": 47.5561763}]}
```

`ways` holds only ways of the world that carry at least one of `maxspeed`, `maxspeed:forward`, `maxspeed:backward`,
`source:maxspeed`, `maxspeed:type`, `zone:maxspeed`, `zone:traffic`. It is the retrofit's only OSM input.

## Approaches considered

1. **Rebuild through `osm.py build`** with `maxspeed` read in `world_roads.build`. Cleanest data path, but CI cannot
   run it (no extract), and a rebuild would move every golden number. Rejected.
2. **Retrofit from a committed sidecar (chosen).** `pipeline/speeds_hochrhein.json` + a pure `road_speeds.py` retrofit
   over the committed world: resolves `vmax`/`vsrc`, derives the sign list, writes both into the world. Runs in CI,
   idempotent, follows the repo's retrofit pattern. A `speeds_osm.py extract` reproduces the sidecar where an extract
   exists.
3. **Everything in the game at load time** (defaults and signs computed in JS). No world change, but the game has no
   OSM tags, so the measured 2,068 tagged limits would be lost. Rejected.

## Design

### 1. Speed resolution (`pipeline/road_speeds.py`, pure)

Per road (`id > 0`; game-only roads use the defaults too):

1. A sidecar entry with `maxspeed` → parse it: digits → that number; `CH:urban`/`DE:urban` 50, `CH:rural` 80,
   `DE:rural` 100, `CH:motorway` 120, `CH:trunk` 100, `walk` 6, `none` → country motorway default. Only
   `maxspeed:forward`/`:backward` → the lower of the two. Parsed → `vsrc: "tag"`.
2. Otherwise the legal default, `vsrc: "default"`:
   - `living_street` 20.
   - `motorway`/`motorway_link`: CH 120, DE 130 (advisory; Germany has no limit).
   - `trunk`/`trunk_link` in CH (Autostrasse) 100.
   - **urban** → 50; **rural** → CH 80, DE 100.
   - A source/type tag alone (`source:maxspeed` or `maxspeed:type` = `CH:urban`, `DE:zone30`, …) decides urban/rural
     and, for `*:zone30`, gives 30.
3. **Urban vs rural** for an untagged road: `residential`, `service`, `pedestrian`, `living_street` are urban; any other
   class is urban when its midpoint has ≥ 5 building centroids within 40 m (`URBAN_BUILDINGS`, `URBAN_REACH`),
   else rural.
4. **Country**: road midpoint inside `ch_outline.geojson` → CH, else DE.

Keys are written right before `pts` (`..., "vmax": 80, "vsrc": "tag", "pts": [...]`) so `modern` stays last and `zp`
stays after `pts`.

### 2. Sign derivation (`road_speeds.py`, pure)

Signs are placed on **main chains**: roads of class `primary`, `secondary`, `tertiary`, `trunk`, `unclassified`,
excluding bridges and roads flagged `modern` (hidden in 1952 mode they would float). A **transition** is a shared
endpoint (within 0.5 m) of exactly two main-chain road ends (degree 2, so side-road junctions never count) whose
`vmax` differ.

- **Speed sign** at every transition: one per travel direction that enters the new limit (a one-way road only in its
  travel direction). Position: `SIGN_BACK` = 3 m before the transition point along the road the driver is coming from,
  offset to the right kerb by `w/2 + 1.0` m. Heading: the face looks against the travel direction. Value: the limit of
  the road being entered.
- **CH place sign** at a transition between urban (`vmax ≤ 60`) and rural (`vmax ≥ 70`) with both midpoints in CH.
  Name: `gemeinde_at` of a point 60 m into the urban side. Two faces on one post: the **entry face** (blue, white name)
  towards traffic entering the village, the **exit face** (blue, name struck through by a red diagonal) towards traffic
  leaving. The pole stands at the right kerb of the entering direction. When a place sign stands at a transition whose
  urban limit is exactly 50, the entering speed sign is dropped (the CH Ortstafel implies 50); a 60 or 30 stays.
- **DE place sign** from each `cityLimits` node in the world clip that lies within 25 m of a main-chain road: snapped to
  the nearest road point. The entry face looks towards the side with the **lower mean `vmax`** over the 150 m of road on
  either side (that side is the village); on a tie the entry face looks along decreasing arc length. Entry face:
  yellow, black name. Exit face: yellow, name with a red diagonal bar. No "next place" line.
- Duplicates: two place signs of the same name within 30 m merge into one (OSM often has both directions as nodes).
  A speed sign within 5 m of a place sign that already implies its value is dropped.

World key (after `boundaries`, before `anchors`):

```json
"roadSigns": [
  {"k": "speed", "kmh": 80, "x": 2850.1, "z": -290.4, "th": 3.11},
  {"k": "place", "cc": "ch", "t": "Sisseln", "x": 2210.3, "z": -305.0, "th": 3.09},
  {"k": "place", "cc": "de", "t": "Murg", "x": 3990.0, "z": -362.0, "th": 0.21}
]
```

`th` is the heading the **entry face looks along** (`atan2(dz, dx)` convention, like `route.js`): a driver moving with
heading `th + π` reads it. Place signs show the exit face on the back.

### 3. Retrofit CLI

```bash
cd pipeline
.venv/bin/python road_speeds.py --world ../data/world_hochrhein.json --speeds speeds_hochrhein.json
```

Idempotent: re-running replaces `vmax`/`vsrc` and `roadSigns`. Logs counts (tagged, default, signs per kind) to
stderr. Documented in `docs/11-pipeline-osm.md` next to `road_profiles.py`; the `world_hochrhein.json` key list in
that doc gains `vmax`, `vsrc`, `roadSigns`.

`pipeline/speeds_osm.py extract --pbf … --world … --out …` reproduces the sidecar (pyosmium, one pass); it needs an
extract, so it runs on a dev box, never in CI.

### 4. Game

- New pure module **`roadsigns.js`**: `signFaces(sign)` → the faces to draw (entry/exit for place signs, one for speed)
  with their local rotation; `speedSignTexKey(kmh)`; no three.js import, so `node --test` covers it.
- `game.js`, in the `signs` load stage, OSM world only (`if (L && L.roadSigns)`): one group per sign on a grey pole
  (`signpole.js` `poleTop`, `signPanelZ`), panel meshes `FrontSide`, textures shared via `sharedTex`:
  - speed: disc Ø 0.6 m, white with red ring, black number;
  - CH place: 2.4 × 1.2 m like `signW`'s `ch` board, exit face with a red diagonal;
  - DE place: same size, yellow, exit face with a red diagonal bar.
  Shared geometry and one material per distinct texture (≈ 100–200 signs; no InstancedMesh needed). Signs are solid
  like the existing poles only if the existing hand-path signs are (they are not today → not solid).
- `window.__mm.roadSigns()` debug hook: `[{k, t|kmh, x, z, faces: [{nx, nz, side}]}]` (read-only), like
  `__mm.stopSignFaces` (#795).
- The hand path (`!L`) keeps its nine hand-placed Ortstafeln unchanged.

### 5. PostAuto

- `route.js`: `export const postedKmh = (r) => r.vmax ?? CLASS_KMH[r.cls] ?? AUTO.defaultKmh;` and
  `targetSpeed(route, s, kmhOf = roadKmh)` — the per-road speed source becomes a parameter; the autopilot's call is
  unchanged (still `CLASS_KMH`, #208 decides later).
- `postauto.js`: `busTarget` calls `targetSpeed(route, s, postedKmh)`; `PA.topKmh` 60 → 80 (the bus may now do the
  Landstrasse's 80; curves still limit it via `AUTO.latAccel`, which is the "a bit below on bends").

## Acceptance criteria (from the issue, made testable)

- Every road in `data/world_hochrhein.json` has an integer `vmax` and `vsrc ∈ {tag, default}`; pytest on the shipped
  world asserts way 232342876 → 80 and way 1239353383 → 50.
- `roadSigns` holds CH place signs at the village entrances along the main roads: pytest on the shipped world asserts
  a CH place sign named **Sisseln** and CH place signs for at least three distinct Gemeinden; DE place signs named
  **Bad Säckingen** and **Murg**; at least one speed sign with `kmh` 80 and one with 50 or 60.
- PostAutos keep to the limit: node test — on a straight road with `vmax: 50` `busTarget` never exceeds 50/3.6, with
  `vmax: 80` it reaches 80/3.6 away from junctions and stops, and without `vmax` a primary stays at 60/3.6.
- Signs are generic and readable: node test on `signFaces` (entry face normal opposite to the entering travel
  direction, exit face opposite to that); Playwright check of `__mm.roadSigns()` that every face is `FrontSide` (0)
  and its normal points against the travel direction it serves.

## Left to the builder

- Exact canvas texture drawing (ring thickness, font size), within "generic, readable".
- Exact constants (`SIGN_BACK`, kerb offset, merge radii) may be tuned if the shipped-world test shows a sign in a
  junction or on a bridge; record any change in the doc.
