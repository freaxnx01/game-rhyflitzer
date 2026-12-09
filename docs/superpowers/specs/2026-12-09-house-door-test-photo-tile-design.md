# House door test: photo-tile walls count as walls (#1211) — design

Short design (small change). Written headless by `/enrich 1211 --quick --headless --accept-low`.

## Intent

`tests/test_house_facades.py::test_each_gable_house_has_one_door_on_the_ground` was red in every nightly
browser run from 2026-12-04 to 2026-12-07. It should be green on `main` again, and still catch what #901 built it
to catch: one door per gable house at street level, never a second door one storey up.

## What was measured (2026-12-09, SwiftShader, terrain `.mmh` routed to 404 as the test does)

1. **The reported failure (`199700571: grass at the door`) is already fixed on `main`.**
   At `cb3bb18` (the 12-07 nightly) the fallback terrain carried a road-profile ridge of ~16.0 m between the door
   (y 14.92) and the probe point 6 m out, so the ray at door + 1 m hit `grass`. Probing `e44b84e^` → `grass`,
   `e44b84e` → `wallDoor`: commit e44b84e, "road profiles only on the real heightmap (#1579) (#1628)", removed the
   ridge. On `main` the terrain along that ray is flat (12.93–13.02 m), and with the real heightmap it is flat too
   (20.64–20.88 m), so the game was fine there before the test was.
2. **Now a second assertion fails on `main`:**
   `AssertionError: 171822842: fac_farm_1 one storey up -- a door must never repeat`.
   Same result through the GPU browser (`PW_CDP_ENDPOINT`) and local SwiftShader, so it is deterministic.
   With the ridge gone, house 171822842's door dropped from y 7.89 (1 storey, the upper ray hit the gable
   `plaster`) to y 12.80 (2 storeys, sh 2.74 m), so the upper ray now hits the upper-storey wall. That wall is drawn
   with the photo facade tile role `fac_farm_1` (#1399, `game.js:1564`; `facadetiles.js:10` — farm tiles have
   `door: false`, so the house's door stays `wallDoor`). The test's allowed set `("wall", "plaster")`
   (`tests/test_house_facades.py:82`) predates #1399 and does not know photo-tile wall roles.

Per-house on `main`: 171822842 ground `wallDoor` / upper `fac_farm_1`; 171822922 `wallDoor` / `plaster`;
199700571 `wallDoor` / `plaster`.

## Approaches

- **A (chosen): teach the test that a photo-tile wall role is a wall.** Accept `wall`, `plaster`, or a role of the
  form `fac_<type>_<n>` (no `Door` suffix) one storey up. Keeps the #901 intent — a door role there still fails,
  both `wallDoor` and a tile's `fac_<type>_<n>Door`. The game is correct; only the test's vocabulary is stale.
- B: change the game so gable-house upper storeys never use the photo tile. Rejected: undoes #1399 for no
  player-visible reason.
- C: pick another house / skip 171822842. Rejected: weakens the check for one of the three reported houses.

## Design

- Add a small helper in `tests/test_house_facades.py`, `is_wall_role(role)`: true for `"wall"`, `"plaster"`, and
  `re.fullmatch(r"fac_[a-z]+_\d+", role)`.
- The upper-storey assertion uses it; its message stays "a door must never repeat".
- The ground assertion is left as `== "wallDoor"` (no tile type has `door: true` drawn on these three houses).
- No game code, no data, no CHANGELOG entry (test-only; the changelog is written for players).

## Non-goals

- `tests/test_baked_ao.py` shares `DOOR_IDS`; not touched unless it fails for the same reason.
- Windows-runner differences (#1566) are out of scope.
