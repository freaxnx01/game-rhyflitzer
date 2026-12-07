# #579 — the rest of "scheduled Tests run on main green again"

Issue: #579. Written by `/enrich --quick --headless --accept-low`, so every call
below is the agent's, listed with its confidence in the issue's Assumptions.

## Intent

The nightly `Tests` run on `main` should be green and no shard should run into its
time limit. The issue asks the enrichment to evaluate a full run on current `main`
first and to plan only the real rest.

## What the latest full run shows

Scheduled run 47639497630 on `fea35a4` (2026-12-06): all 12 browser shards red,
**35 red tests**. Every one of them already has its own open issue, filed by the
nightly job (`tests.yml:252`, #389) or by hand:

| test | issue |
|---|---|
| test_about::pause_menu_opens_about… | #1088 |
| test_carselect::choose_car_opens… | #1423 |
| test_debug::panel_with_the_legend_open… [desktop], [phone] | #1083 |
| test_delorean_model::lamps_follow_the_lights | #1423 |
| test_field_depth::no_meadow_through_the_cereal_field… | #925 |
| test_food_truck::truck_stops_the_car | #1238 |
| test_hideout::t1_fades_between_day_and_cave… | #1319 |
| test_house_facades::each_gable_house_has_one_door… | #1211 |
| test_hunt::time_trial…no_confetti | #1424 |
| test_jump::sprungschanze_run_up… | #1322 |
| test_plattform_car::walker_walks_through_the_door… | #1212 |
| test_plattform_stair::e_at_the_door_jumps… | #1213 |
| test_plattform_verein::deck_hop_band… | #1215 |
| test_postauto_debug::f3_url_init… | #1425 |
| test_radio::pause_pauses_and_resumes_the_radio | #1136 |
| test_road_profiles::cost_within_budget | #1189 |
| test_road_profiles::road_stays_over_the_ground_in_yield_ramps | #1290 |
| test_road_scan::no_new_grass_over_road_spots | #1274 |
| test_road_underpass::deck_seats_stay | #1363 |
| test_road_underpass::every_road_underpass_has_headroom | #1216 |
| test_road_underpass::junctions_in_a_road_underpass… | #1232 |
| test_road_underpass::rutistrasse_stays_level… | #1291 |
| test_row_houses::pitched_row_houses… | #1220 |
| test_row_houses::row_houses_carry_the_facade_role… | #1221 |
| test_smoke::grass_and_fields_stay_below_the_road[osm] | #1292 |
| test_smoke::smile_kreisel_fits… | #1222 |
| test_smoke::wheels_do_not_sink_into_the_road[osm] | #1293 |
| test_suedspange::real_route_names… | #1253 |
| test_tanker::reversing_folds_the_trailer… | #1426 |
| test_tlm_heights::rail_deck_ends_meet_the_ground | #1295 |
| test_tlm_heights::untouched_crossings_unchanged | #1296 |
| test_tree_collision::driveAtAForestTree… | #1223 |
| test_tumbler_model::start_waits_for_the_tumbler… | #1427 |
| test_underpass::every_underpass_has_headroom | #996 |

**Shard time.** The nightly limit is 150 min per shard, set on purpose in #746
(`tests.yml:137-139`). Measured per shard (junit sum, minutes): cirrus shards
30–38, odroid 48–72, futro 57–119. The five nightlies before it peaked at 60–83
min, none cancelled. So the limit holds, but the planner's estimates are off:
`SHARD_TARGET_MIN: 20` against ~35 min real on the fastest runner. The durations
in `tests/shard_durations.json` were measured 2026-11-12 (run 43184764450) and
the suite has grown and slowed since. A third runner, `gpu-futro`, now takes
shards too and is not mentioned anywhere in `shard_plan.py` or `tests.yml`.

## Goals

- #579 becomes the tracker for the 35 child issues and closes on the first
  green nightly.
- Refresh the shard estimates so the split balances on today's runtimes.

## Non-goals

- Fixing any of the 35 red tests here. They are planned in their own issues;
  doing them twice would collide with those runs.
- Changing the 150-min limit, the shard count cap, or the runner pool.
- Making slow tests faster (#303, #1292, #1293).

## Anti-goals

- Weakening a test to get green (AC3).
- A PR that says `Closes #579` while main is still red.

## Approaches

1. **Tracker + estimate refresh (picked).** Fresh durations from the cirrus
   shards of the latest nightly, merged over the old file so files that ran
   on other runners keep their old value. Small, data-driven, no overlap.
2. Fix all 35 tests under #579. Rejected: each has its own issue; one giant PR
   would race the child runs.
3. Per-test weights in `shard_plan.py` so a 50-min single test is placed on its
   own. Rejected for now: bigger change, and the real fix for those outliers is
   #303 / #1292 / #1293.

## Design

- `shard_plan.py learn` gets `--onto FILE`: start from that durations file and
  overwrite only the test files present in the given junits. `default` is
  recomputed as the median of the merged table.
- Refresh with the cirrus shards' junits of the latest scheduled run (the
  docstring says the file is "measured on gpu-cirrus"). Runner per shard via
  `gh api repos/{owner}/{repo}/actions/runs/<id>/jobs` (`runner_name`).
- Update the docstring's run id and date; mention `gpu-futro` next to cirrus
  and odroid.
- PR body uses `Refs #579`, not `Closes`.

## Left to the builder

The exact run id (latest scheduled run whose junit artifacts still exist,
7-day retention).
