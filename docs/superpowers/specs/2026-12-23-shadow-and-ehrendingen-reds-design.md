# Shadow Tests and Ehrendingen Woods Red on Main: Design (#2550)

## Intent

Six browser tests fail on main on every run. Find the causes and fix them where they are, so that a red shard on a PR
means the PR broke something.

## What the CI logs show (read 2026-12-23)

Run 51184968004 (main @ 77d78443): 6 failed, 5 passed. Five are in `tests/test_shadow.py`, one is
`tests/test_region.py::test_ehrendingen_has_its_osm_woods`. They are two unrelated defects.

**The 22.12. Intro merges are not the cause.** The "green" nightly of 22.12. 09:17 skipped its browser job (guard success,
plan and browser skipped, 32 s), so it proves nothing. From the code history (inferred, no older green run was found)
the shadow tests broke with #2128 (merged 2026-12-19) and the woods test with #1735 (2026-12-10).

### Cause 1: the menu tour hides the parked car's shadow (test defect)

- `drawShadow` (`game.js:4394`) hides the shadow and returns early while `ATTRACT.on`, on purpose: the parked car is out
  of the tour's shots. The mesh then keeps its last position and rotation.
- `tests/test_shadow.py` measures the car on the start screen without starting a run, exactly where the tour plays.
- Evidence: all five failures report `visible: False` and the same spawn position, even after `place()`/`sim()` moved the
  car. In each one the page fetched `data/attract-hochrhein.json` and then the tour's models (`harvester.glb`,
  `coupe.glb`), which `wantTourModels` asks for only while the tour is on.
- The other tests in the file pass because they start a run, open the car picker, or read values the tour does not touch.

### Cause 2: Hochrhein's Rhine crossings clear trees in Ehrendingen (game defect)

- `crossingNear` and `crossingClears` (`game.js:1932`, `game.js:1937`) apply `RHINE_CROSSINGS` to every world with a
  layout. The crossings are Hochrhein coordinates; in Ehrendingen the same numbers lie in a wood.
- Evidence: the test reports 24172 solid trunks but 24165 trees, so 7 are marked "cleared". The corridor of the Sisseln crossing
  covers about 650 m² of Ehrendingen's OSM woods (measured on `data/world_ehrendingen.json`), and no building.
- `FIELD_BANDS` (`game.js:982`) already has the right gate: only a region with a future tour has crossings (#2111).
- The player sees nothing of it: the future state never turns on there, so the 7 trees stay drawn, only outside the
  tile level of detail. Player-made worlds (`?world=`) have the same leak.

## Approaches

**Shadow**

1. **Keep the tour out of the shared hand-layout helpers (chosen).** Answer `data/attract-hochrhein.json` with 404 in
   `open_hand` and `open_hand_query`. The game already handles that (`ATTRACT.broken`, static menu). It restores the state
   these tests were written for, and they stop downloading the tour's models.
2. Click Start first. Rejected: the loop then steps the car too, which the helpers' docstring forbids.
3. Show the shadow during the tour. Rejected: it would lie alone on the road in the tour's shots.

**Woods**

1. **Gate the crossings by region in the game (chosen).** One constant, used by all three places.
2. Test `solid == trees + cleared`. Rejected: it hides the leak, and the project rule is to fix the code, not the test.

## Design

- `tests/test_vehicles.py`: a constant for the tracks URL and one route in each of the two helpers, before `goto`.
- `game.js`: `REGION_CROSSINGS` is `RHINE_CROSSINGS` where the region has a tour and a layout, else `[]`. `FIELD_BANDS`,
  `crossingNear` and `crossingClears` read it. `futureCrossings` stays: `futureBuild(null)` returns before it.
- `tests/test_region.py`: the woods test also asserts `cleared == 0`. This names the defect, and it makes the PR's CI run
  the file, which a `game.js` change alone does not.
- `tests/world_fingerprint/ehrendingen.json` is re-recorded: the 7 trees return to their tile meshes. This is a bug fix, not a
  refactor, so re-recording is allowed. It needs a GPU browser, so a person does it.

## Non-goals

- No change to the tour, to `shadow.js`, or to the other test files with their own `open_hand` copy.
- No change to the nightly's guard.
- No `CHANGELOG.md` entry: nothing changes for the player.
