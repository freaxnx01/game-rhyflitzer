# Every building in Stein and the Bad Säckingen Kernstadt — design (#1721)

## Goal

Stein and Bad Säckingen show every OSM building, not only those within 30 m of a main road, the way Sisseln does since
#507. Today they look empty next to Sisseln.

## Measured (hochrhein.osm.pbf, `data/world_hochrhein.json` on main built 2026-11-10, 2026-12-10)

Buildings counted as `world_buildings.build` counts them (not `roof/carport/construction/ruins`, not under 20 m²),
centroid inside the OSM boundary and inside the world bbox:

| Area | OSM | in the world | a keep-all area adds |
|---|---|---|---|
| Sisseln (admin_level 8, control) | 604 | 602 | 2 |
| **Stein** (admin_level 8) | 882 | 178 | **+704** |
| **Säckingen** (admin_level 10, the Kernstadt of Bad Säckingen) | 4313 | 739 | **+3574** |
| Bad Säckingen, whole Stadt incl. Wallbach (admin_level 8, for comparison) | 5261 | 931 | +4330 |

World total 3165 → about **7440** (×2.35). `buildings` is 0.94 MB of the 8.3 MB world JSON today; expect about +1.3 MB.

## Decisions (maintainer, 2026-12-10)

- Areas: **Stein** = the Gemeinde boundary (admin_level 8); **Bad Säckingen** = only the Kernstadt, the OSM boundary
  "Säckingen" (admin_level 10), which in OSM includes the Obersäckingen neighbourhood. Wallbach, Harpolingen and
  Rippolingen stay on the 30 m rule.
- Both in **one rebuild**, measured before and after. If it costs too much (thresholds below), the Kernstadt comes out
  again in the same PR and only Stein ships; the Kernstadt then gets its own issue with the numbers.
- Implemented **locally**, as #507: the rebuild needs `pipeline/cache/osm/hochrhein.osm.pbf` and the swissSURFACE3D
  cache, both git-ignored, so the pipeline cannot do it.

## My calls (not discussed)

- Rings simplified with shapely `simplify(tol, preserve_topology=True)` and rounded to 5 decimals at the coarsest
  tolerance where **no OSM building centroid in the pbf changes side**: Stein tol 0.0007 → 23 points, Säckingen tol
  0.0005 → 63 points. Rings below.
- Area names in `pipeline/anchors.json`: `stein` and `badSaeckingen`, each `{ "lonlat_polygon": …,
  "keep_all_buildings": true, "src": "#1721: …" }`. No game code reads them (the game reads only
  `anchors.areas.sisselnWald`), so they are inert apart from the building filter.
- Too costly means, on the GPU browser, at the same spot and camera before and after: mean frame time
  (`__mm.frameMs(120)`) in the Bad Säckingen Altstadt more than **25 %** higher, or load time to the first driven
  frame more than **20 %** longer. Stein alone is not gated (+22 % buildings, same order as #507's +16 %).

## Rebuild and checks

- `osm.py build --pbf pipeline/cache/osm/hochrhein.osm.pbf --mmh data/terrain_hochrhein.mmh --dsm-heights pipeline/cache`
  under `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0`, defaults otherwise.
- Diff against main's world: buildings grow by ≈4280, all new ones inside the two rings; roads, water, rail, props
  unchanged apart from what newer pipeline code on main already does (name such differences in the PR).
- `pipeline/tests/test_anchors.py` (anchors baked from the spec), the J-list tests (`tests/test_jump.py`), a look
  at Stein and the Altstadt on the GPU browser.

## Stein ring (lon, lat)

```json
[[7.93511, 47.54133], [7.9369, 47.54043], [7.93695, 47.53912], [7.94011, 47.53775], [7.9472, 47.53611], [7.95126, 47.53354], [7.95138, 47.53185], [7.95374, 47.53425], [7.95476, 47.53862], [7.96106, 47.54047], [7.96287, 47.54233], [7.96144, 47.54269], [7.96253, 47.54554], [7.9613, 47.54563], [7.96246, 47.54701], [7.96476, 47.5572], [7.96015, 47.55815], [7.95536, 47.55663], [7.9522, 47.55417], [7.95075, 47.5486], [7.94778, 47.54475], [7.945, 47.54385], [7.93688, 47.54434]]
```

## Säckingen (Kernstadt) ring (lon, lat)

```json
[[7.91256, 47.55031], [7.91897, 47.54728], [7.93253, 47.54692], [7.94141, 47.54426], [7.94557, 47.5439], [7.94758, 47.54461], [7.9498, 47.54688], [7.95247, 47.55456], [7.95659, 47.55717], [7.96104, 47.55815], [7.97043, 47.55583], [7.97902, 47.55522], [7.99913, 47.55648], [7.99988, 47.55861], [7.99409, 47.55862], [7.99403, 47.56007], [7.99803, 47.56216], [7.99842, 47.56314], [7.99995, 47.5626], [8.00024, 47.56338], [7.9984, 47.56416], [7.99606, 47.56672], [7.98927, 47.56918], [7.98686, 47.569], [7.98518, 47.57027], [7.98106, 47.57096], [7.9779, 47.57055], [7.97848, 47.57234], [7.97463, 47.5732], [7.9731, 47.57678], [7.97098, 47.57794], [7.96753, 47.57762], [7.9674, 47.57935], [7.96431, 47.57952], [7.96288, 47.58113], [7.95762, 47.5804], [7.94791, 47.58115], [7.94734, 47.58146], [7.94964, 47.58347], [7.94743, 47.584], [7.94831, 47.58502], [7.94632, 47.58488], [7.94652, 47.58595], [7.94378, 47.58674], [7.94222, 47.58537], [7.94209, 47.58405], [7.94072, 47.584], [7.9357, 47.58118], [7.93239, 47.58092], [7.92793, 47.57764], [7.92726, 47.57555], [7.92231, 47.57367], [7.92297, 47.57178], [7.92229, 47.56953], [7.92393, 47.56629], [7.92252, 47.56569], [7.92583, 47.56095], [7.92254, 47.56077], [7.91883, 47.56191], [7.9185, 47.55857], [7.9152, 47.55847], [7.91535, 47.55579], [7.91691, 47.55397]]
```
