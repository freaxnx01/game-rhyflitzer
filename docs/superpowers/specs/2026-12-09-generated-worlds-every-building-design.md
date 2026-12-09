# Generated worlds keep every building (#1620)

Issue: freaxnx01/game-rhyflitzer#1620. Plan: `docs/superpowers/plans/2026-12-09-generated-worlds-every-building.md`.

## Goal

A generated world (`pipeline/region.build_world`, used by the API worker and `osm.py world`) keeps every building that
passes the area and type rules, with no "within 30 m of a street" rule. `PIPELINE_VERSION` goes `"1"` to `"2"` so
worlds are rebuilt under new ids.

## What exists

- `world_buildings.build` already keeps every building when `house_dist is None` (`pipeline/world_buildings.py:184`, `kept_all`, #1555).
- `region.build_world` and `region._world` default `house_dist=30.0` (`pipeline/region.py:123,140`); the service worker calls `region.build_world` without it (`service/rhyflitzer_api/build.py:91`), so every API world gets the 30 m rule.
- `osm.py world` passes `None` only with `--all-buildings`, else `30.0` (`pipeline/osm.py:224,268`).
- The < 20 m² rule (`world_buildings.py:176`) and the `SKIP` types (`:171`) apply before the street rule and stay.

## Design

- `region.build_world` and `region._world`: default `house_dist=None`. The parameter stays so a caller can opt back into a rule.
- `osm.py world`: passes `None` by default. `--all-buildings` stays accepted as a no-op so existing commands (the Zürich PoC README) do not break.
- `region.PIPELINE_VERSION = "2"`.
- No change to `world_buildings.build`, the client, or the service code.

## Measured cost (world `fe94e085be67`, bbox LV95 2601500,1194750,2605500,1198750)

Method: `osm_cut.cut` of `switzerland-latest.osm.pbf` (2026-09-29) under `ulimit -v 2500000`, then `osm_read` + `world_roads.build` +
`world_buildings.build` with `NEAR_GENERATED`, once per rule, in a scratch dir (no terrain, no DSM).

| | with 30 m rule | every building |
|---|---|---|
| buildings kept | 5092 (5078 near, 9 big, 5 public) | **5558** |
| footprint ring vertices | 43,864 | 47,152 (+7.5 %) |
| skipped < 20 m² / SKIP types | 1787 / 446 | 1787 / 446 (unchanged) |

- Delta **+466 buildings (+9.2 %)**. The served world file has 5094 buildings (the extract here is older than the live one by a few edits), 2.9 MB in all, buildings 1.56 MB: expect about **+0.14 MB** (+5 %) on `world.json`.
- The issue's 461 matches the delta; no big surprise from relations or the < 20 m² rule.
- **Client needs no change.** `game.js` builds all buildings into per-role merged meshes (`roleMesh`/`mergeRole`, `game.js:3180-3192`; one mesh per role, plus the era groups), so draw calls do not grow with the building count; only triangles (about +9 %) and vertex memory do. House-number plates and height labels use a 60 m grid pool (`game.js:2921,9172`), unaffected by count. A phone fps measurement was not run (no GPU/phone here, and Cost rules forbid trial runs); the tester checks Belp on a phone after the rebuild.
- **Complexity guard.** `service/rhyflitzer_api/build.py:34` refuses a world over `--max-buildings` (default 20,000) after the build. With every building the count rises by roughly 9 % in a suburb and more in a dense centre; a 4 × 4 km city frame could now hit the cap where it did not before. Not changed here (see A5).

## Pipeline version and how the server picks it up

`world_id = sha256(snapped frame + PIPELINE_VERSION)[:12]` (`pipeline/frame.py`). `app.py:161,333` compute the id from `region.PIPELINE_VERSION`
of the running image, so after the API and worker images are rebuilt and restarted, a request for the same frame has a new id, is not in the
store, and queues a normal build (rate limits and the human check apply as for any new world). Nothing else switches; no migration. Old
ids stay served and expire by the normal retention, so existing `?world=<id>` links keep working with the old content.
Gallery-pinned worlds stay on their old ids; the operator re-queues or re-adds them (A4).

## Landing order and dependencies

**This issue bumps `PIPELINE_VERSION` to `"2"`.** #1624 (J list) and #1619 (stations) also change the pipeline; they must **not**
bump it themselves. Either they land before this one (their world changes are then included in the same version-2 rebuild)
or they rebase onto it. If one of them lands first and has already bumped to `"2"`, this issue's bump is a no-op and the plan's
"set `"2"`" step is skipped. Only the test expectations in `pipeline/tests/test_region.py` can collide (rebase them by hand).

## Acceptance criteria

- `region.build_world(...)` without `house_dist` keeps every building (`params.houseDist` is `null` in `world.json`).
- `osm.py world` without a flag does the same; `--all-buildings` still works.
- Buildings < 20 m² and `SKIP` types are still dropped.
- `PIPELINE_VERSION == "2"`; a frame's world id differs from its version-1 id.
- `docs/11-pipeline-osm.md` and `docs/12-project-glossary.md` describe generated worlds as keeping every building.

## Assumptions

- **A1** [confirmed] Street rule off for generated worlds. Maintainer 2026-12-09: "ich habe gedacht, dass nun für generierte welten nun alle Gebäude gemacht werden und dieses 'weiter als 30 m von Hauptstrasse' komplett ausgeschaltet ist." So `house_dist=None` (as #1555 did for the Zürich PoC); the < 20 m² and SKIP rules stay.
- **A2** [high] The default changes in `region.build_world`, not in the service caller. Rejected: passing `house_dist=None` from `service/rhyflitzer_api/build.py:91`, which would leave the CLI and tests on the old default.
- **A3** [high] The measured +9.2 % buildings does not justify a cap, a size limit or a client change. Rejected: keeping a distance rule beyond 60 m: the data show 330 of the 461 missing are >= 60 m² and 207 are dwellings.
- **A4** [med] The bump follows the issue ("Bump `PIPELINE_VERSION` so worlds are rebuilt"). The service README (`service/README.md:153`) describes in-place gallery rebuilds with unchanged ids; with a bump, pinned gallery worlds keep the old content until the operator re-adds them under the new ids or re-queues them in place. Rejected: no bump (the issue asks for one).
- **A5** [med] The `--max-buildings` 20,000 guard stays unchanged. Rejected: raising it here; dense 4 × 4 km frames may now be refused as too complex, to be handled when a real case shows up.
- **A6** [med] `osm.py world --all-buildings` stays as an accepted no-op instead of being removed. Rejected: deleting it (it would break the documented Zürich PoC command and `docs/superpowers/specs/2026-12-08-zuerich-tram-design.md`).

## Consequences

- World files grow about 5 % and the building meshes about 9 % in triangles; load time and GPU memory rise slightly.
- Every frame gets a new id: all cached generated worlds are rebuilt on next request, the build queue sees a burst if many players reopen the same frames.
- The preview/status endpoint (`/api/worlds/{wid}`) reports old frames as not built until they are rebuilt.
- Footpath and back-row houses appear in residential quarters; scenes get denser (more collision solids, more plates).
