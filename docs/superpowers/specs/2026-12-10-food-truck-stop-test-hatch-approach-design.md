# Food truck stop test: approach from the road side (#1238)

## Why

`tests/test_food_truck.py::test_truck_stops_the_car` was red on `main` in every nightly run from 2026-11-26 to
2026-12-07. Each time it failed with the same numbers (`x = 1925.84`). The red is fixed on `main`, but the test now
passes for the wrong reason. This change makes the test check the truck again.

## What was measured (2026-12-10, swiftshader, `.mmh` routed to 404 as the test does)

- **Reproduced** at `cb3bb18` (the 2026-12-07 nightly head): fails with the nightly's numbers.
- **Bisected:** first green commit is `e44b84e` "road profiles only on the real heightmap (#1579) (#1628)".
  Before it, the road profiles carved the fallback ground under the truck: ground y fell from 99.5 at `x-25` to
  44.97 at `x+5`. The car dropped into that trench and slid past the truck (`x = 1926.3`, `z = 2239.3`,
  speed 11.6 m/s after 3 s). After it, the ground is flat at about 117.
- **The test is vacuous on `main`.** After #205 the truck stands on the Hauptstrasse at heading 39.1°
  (`pipeline/anchors.json:6`, `rot = 0.6824`). The test drives due east from `x-25` and hits a farmhouse 3 m after
  the start: `wallRoleAt(x-25, z, x, z)` and `wallRoleAt(x-15, z, x, z)` both return `fac_farm_1`. The car stops
  at `x = 1902.5`, 19 m before the truck. So `r.x < x` holds no matter whether the truck has a collider.
- **Approach probes on `main`** (start 25 m out, driving at the centre at 12 m/s for 3 s; "along" is the end
  position along the approach axis, where > 0 means past the centre):

  | side | first wall on the line | along | speed |
  |---|---|---|---|
  | hatch (local −z, towards the road) | `hall` | −2.5 m | 0.05 |
  | back (local +z) | `roof` (a house) | −27.6 m | 0.07 |
  | cab end (local +x) | `hall` | −4.8 m | 0.06 |
  | tail end (local −x) | `hall` | −4.8 m | 0.06 |

## Goals

- The test fails if the truck loses its collider, and passes when the truck stops the car.
- The test guards its own precondition: if something new is built between the start point and the truck, it fails
  with a clear message, instead of passing on the wrong obstacle again.

## Non-goals

- No game code change. The root cause (#1579) is already fixed by `e44b84e`.
- No change to `test_truck_is_built_once_and_its_hatch_side_is_painted`.
- No change to the anchor, heading or model of the truck.

## Approaches

1. **Approach from the hatch side (chosen).** Start 25 m along the hatch-side normal, `(sin rot, −cos rot)`,
   which is the side facing the road and the customers, and drive at the centre. The line is clear (`hall` is the
   first wall) and the car stops 2.5 m before the centre. The heading comes from the world anchor, so the test
   still follows if the anchor's heading changes.
2. Keep the due-east approach and move the start point closer. Rejected: houses stand right next to the truck,
   and a start point inside the farmhouse's footprint just moves the problem.
3. Approach along the long axis (cab or tail end). Also clear, but the end faces are narrower (2.4 m), so a small
   lateral drift could slide the car past an end. The hatch side is 7.1 m wide.

## Design

`test_truck_stops_the_car`:

1. Read `rot` from the anchor (`TRUCK.get("rot") or 0`). Normal `n = (sin rot, −cos rot)`. Start
   `S = centre + 25·n`. Heading `th = atan2(−n.z, −n.x)`.
2. Precondition: `wallRoleAt(S.x, S.z, x, z) == "hall"`. Otherwise fail with "something stands between the start
   and the truck".
3. `sim(S.x, S.z, th, 12, 3)`.
4. `along = (r.x − x)·(−n.x) + (r.z − z)·(−n.z)`. Assert `−5 < along < 0`: the car reached the truck and stayed in
   front of its centre. Assert `speed < 1`: the car is stopped.

The docstring states the side and the numbers. No other file changes, and no CHANGELOG entry (test-only).

## Left to the builder

Exact helper names and message wording. The −5 bound leaves 2.5 m margin on the measured −2.5.
