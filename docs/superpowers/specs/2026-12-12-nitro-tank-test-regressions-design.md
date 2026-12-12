# Nitro tank regressions in the full Tests run (#1734)

## Intent

Issue #1734 lists 21 browser tests that were red on the Linux GPU pool in two full Tests runs
(48521703904, 48549637867, both on `67c87c0a`). Re-reading the failed job logs and reproducing on the GPU browser
(2026-12-12) splits them into three groups:

1. **Already tracked**: their own open `test:` issue exists. They stay there.
2. **One shared, deterministic cause, not tracked anywhere**: the limited nitro tank (#657, `3625fe0d`, merged
   2026-12-09, between the green nightly 47813923487 and the red runs). This spec fixes this group.
3. **Flaky or unclear, not tracked**: reported as follow-ups, not fixed here.

## Measured cause (group 2)

`R.mode` is `'trial'` after `#startbtn`, and `nitroLimited('trial')` is true (`nitro.js:6-15`, `game.js:6738`), so
since #657:

- **The tank row grows the mission plate.** `#nitrorow` (`index.html:628`) is a full `.cps` row in the flex column
  `#tl`. On a phone in the time trial it adds 28 px: `#tl` ends at y=136 instead of 108 (390x844) and overlaps the
  checkpoint arrow (`tc>arrow`, top 127); in landscape (844x390) it ends at 127 and overlaps `#tMenu`, which is placed
  at the fixed `--tlbottom: 102px` + 8 (`index.html:429-430`). With `#nitrorow{display:none}` injected, both
  layouts have no overlap (measured). Red: `test_phone_hud.py` `test_phone_controls_sit_in_the_corners_and_nothing_overlaps`
  [390-844], [360-640], [844-390], [640-360], `test_time_trial_phone_hud_nothing_overlaps`,
  `test_time_trial_phone_hud_long_names_still_clear`.
- **Physics tests hold N for longer than a full tank.** A full tank is 4 s of boost (`NITRO.drain = 0.25`). Tests
  that measure the drive model hold N for 6-40 s in `__mm.sim` after `#startbtn`:
  - `test_truck_speed.py` (mixer/tanker): `n40` = 86 km/h, needs 95-115. With `NITRO.drain = 0` injected: mixer 99.98.
  - `test_underwater.py::test_nitro_works_on_the_bed_and_shows_its_flames`: boost 6.05 vs plain 6.02 m/s, needs
    x1.15. Started with `#cruisebtn` instead: 10.72 vs 6.02, flames visible.
  - `test_tanker.py::test_nitro_flames_sit_at_the_trailers_tail_and_swing_with_it` (red on the Windows pool,
    `visible: False`): 8 s of N after `#startbtn`, same pattern; not reproduced here.

Started with `#cruisebtn`, `__mm.nitroTank().on` is false and the mixer gives the same `s5/s40/s20` as before plus
`n40` 99.98: the cruise start does not change the drive model, it only takes away the tank.

## Goals

- The phone HUD in the time trial has no overlap again, and the tank level stays visible on phones.
- The three nitro physics tests measure the drive model again, not the tank.

## Non-goals

- The tank rules themselves (drain, refill, modes) — #657's decision, unchanged.
- Group 1 and group 3 tests.
- The flaky tanker swap (see below).

## Anti-goals

- Widening test tolerances or moving the phone layout constants until the overlap check passes.
- Turning the tank off in the time trial.

## Approaches

**Phone HUD**

- **A (chosen): a slim tank strip on touch screens.** Under `@media (pointer:coarse)` the `#nitrorow` leaves the
  flex flow: absolutely positioned along the inside bottom edge of `#tl` (which is `position:fixed`, `index.html:18`),
  4 px high, full width, the "Nitro" label hidden, the fill as the bar. Zero layout height, so `#tl` keeps its
  pre-#657 box and the fixed `--tlbottom` stays right. `.low` dimming and the `hidden` attribute keep working.
- B: measure `#tl`'s bottom in JS and feed `--tlbottom` and `#tc`'s top, like `--trbottom` (`game.js:7945`).
  Robust for any row, but moves the arrow, the toast and the touch buttons on every phone and touches several
  constants other tests pin down.
- C: put the bar inline next to the checkpoint count. No width for it in 360/390 portrait (`#tl` max 210 px).

**Physics tests**

- **A (chosen): start those three tests with `#cruisebtn`.** Cruise has no tank (`nitro.js` `LIMITED_MODES`), the
  tests teleport with `__mm.sim` anyway and assert no checkpoint behaviour.
- B: a test hook that disables the tank. New product surface for tests only.
- C: shorten the N holds to under 4 s. Changes what the truck test measures (top speed with nitro after 40 s).

## Design

- `index.html`: one `@media (pointer:coarse)` block for `#tl #nitrorow` (strip) — see the plan for the CSS.
- `tests/test_phone_hud.py`: new test that the strip is shown inside `#tl` in the time trial and adds no height.
- `tests/test_truck_speed.py` (`measure`), `tests/test_underwater.py`, `tests/test_tanker.py`: `#startbtn` →
  `#cruisebtn` in the nitro measurements, with a comment naming #657.
- `CHANGELOG.md`: one `Fixed` entry for the phone HUD.

## Out of scope — routing of the other red tests

| test | where it lives |
|---|---|
| `test_house_facades.py::test_each_gable_house_has_one_door_on_the_ground` | #1211 |
| `test_navi.py::test_the_navi_does_not_touch_the_race_the_car_or_the_turn_signals` | #1491 |
| `test_road_scan.py::test_no_new_grass_over_road_spots` | #1274 |
| `test_road_underpass.py::test_deck_seats_stay` | #1363 |
| `test_road_underpass.py::test_every_road_underpass_has_headroom` | #1216 |
| `test_road_profiles.py::test_road_stays_over_the_ground_in_yield_ramps` | #1290 |
| `test_road_profiles.py::test_cost_within_budget` | #1189 |
| `test_smoke.py::test_grass_and_fields_stay_below_the_road[osm]` | #1292 |

Untracked follow-ups (no issue yet; each one red once, or timing-bound):

- `test_truck_speed.py[tanker]` sometimes measures the compact (`s20` 154.48 = `COMPACT_20S_KMH`): the tanker swap
  in `pick` did not take. Seen in CI run 1 and twice locally; independent of the tank.
- `test_tumbler_model.py::test_start_waits_for_the_tumbler_from_the_url_and_then_drives_the_real_model`: 180 s
  timeout in both runs.
- `test_road_underpass.py::test_junctions_in_a_road_underpass_follow_the_floor` (road 31970306, both runs).
- `test_on_foot.py::test_n_held_on_foot_doubles_the_walking_speed` (9.35 vs 2 x 4.32, tolerance 0.5).
- `test_postauto_debug.py::test_f3_url_init_combines_patime_and_pasp` (944 s drift, limit 600).
- `test_radio.py::test_pause_pauses_and_resumes_the_radio`, `test_wreck.py::test_wreck_and_respawn_leave_gpu_memory_flat`:
  red once, green once.

## Left to the builder

- Exact strip colours: reuse `--sun` fill on the `#2a2e38` track, as the desktop bar does.
