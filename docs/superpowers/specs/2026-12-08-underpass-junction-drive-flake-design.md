# Underpass junction drive flake at 1792/1023 (#1232) — design

## Intent

`tests/test_road_underpass.py::test_junctions_in_a_road_underpass_follow_the_floor` fails now and then since PR#1225
(#1202). The drive at the service road's junction (1792.7, 1023.5) ends with a "roll" of 0.41-0.43 > 0.2. The goal is
a test that gives the same answer on every run and still checks what it claims: a car driving **through** a junction
disc on a lowered road neither tips nor brakes.

## What was measured (headless, agent-jobs, 2026-12-08)

Reproduced with the test's own drive (same start `(1766.998, 1035.667)`, `th = -0.928`, `y0 = 20.796`):

- **The car never passes the junction.** The drive is a straight chord from 30 m before to 30 m after the junction
  along `through(arm, x, z)`. Here the disc is the end cap of the service road w1238831069 (4 m wide, runs from
  (1792.7, 1023.5) to (1797.9, 994.0)), which leaves the joined road at a sharp angle. The chord misses the disc by
  **13.3 m** (disc radius 2.3 m). The car crosses the cut's side, climbs to y 23.2 and **launches off a ~4 m drop**
  (ground 19.2) about 24 m past the junction. The speed then stays flat (28.53, 28.53, 28.53): the car is airborne.
- **The failing number is the airborne pitch, not a roll.** `carPose().rot[2]` = `atan(slope) * 0.8 - P.vy * 0.03`
  in the air (`game.js:6144`). The first airborne step reads 0.22-0.25, the next 0.38-0.41.
- **Which steps count is a matter of luck.** The test keeps steps within 30 m of the junction. Stepped clean, the
  first airborne step lands at 30.4 m (outside, so it passes with 0.104). One live run put it at 31.0 m, another
  went airborne on a different trajectory. A few centimetres decide pass or fail.
- **The live loop moves the car between steps.** `__mm.step` runs in one `page.evaluate`. Between two calls the
  page's real `requestAnimationFrame` loop keeps stepping the car with wall-clock `dt` and no keys held. With 300 ms
  and 1000 ms pauses between steps, the same start gave different trajectories (start step 2: 21.17 vs 21.33 m/s,
  end positions differ by ~0.7 m). With `__mm.stepped(true)` (#875, `game.js:9148`; the loop returns at once,
  `game.js:9139`) five drives with and without pauses were bit-identical. How many live frames fit between two
  evaluates depends on the machine and on how heavy a frame is, which is how PR#1225 (it redraws the embankment's
  fine cells after `buildCuts`) could tip the balance without changing anything near the spot.
- Ruled out: Postauto traffic (no bus within 80 m of the car on any drive, clock swept 06:00-10:15), async data
  (`FINE_BANKS`, cuts, world and terrain are all built before start), the start vehicle (fixed `hatchback`).
- Six full runs of the test on agent-jobs (slow swiftshader: hardly any live frames fit) all passed.

## Goals

- The junction drives are deterministic: the same world gives the same steps on every machine.
- Every drive that is judged actually passes over its junction disc.
- No threshold of the test is loosened.

## Non-goals

- No change to `game.js`, `world.js` or any debug hook. The game is not wrong here: a car taking a sharp corner
  straight at 100 km/h leaves the road.
- No new steering hook, no pytest rerun plugin.
- The other site that flies inside its window (w31970306 at (-876.8, 1120.3): airborne 3.4 m, pitch 0.174 < 0.2)
  passes stepped and is left alone. Noted as a consequence.

## Approaches

1. **Stepped clock + drive only junctions the chord passes over (chosen).** `__mm.stepped(true)` before the drives
   removes the live-loop jitter. A drive whose ±30 m chord misses the disc (distance from the junction to the chord
   > disc radius) is skipped, and the skipped set is pinned to a named constant, so a new skip fails the test instead
   of disappearing silently. The floor-point checks still run at every disc, the skipped one included. The skipped
   drive never tested its junction (13.3 m off), so no coverage is lost.
2. **Shorter chords at sharp corners** (rejected). Measured for every disc at ±20, ±15 and ±10 m: at 1792/1023 the
   ±20 m chord still misses by 6.5 m and the ±15 m one brakes; at w25858955 (-3381.3, 722.0) the ±20/±15 m drives
   fly 16 m (pitch 0.47-0.51), at w319322076 the ±10 m drive flies 5.7 m. Trades one flake for others.
3. **Aim at the junction instead of along the chord** (rejected). At 1792/1023 the car passes the disc (1.8 m) but
   runs on past the service road's end into the cut wall: 40 steps, never reaches 60 m, brakes.
4. **Steer along the route** (rejected). Needs a new pursuit hook or a re-place per step (`__mm.sim` resets `vy`);
   out of proportion for a test fix.

Stepped clock alone (without the skip) would make the test deterministic, but it would pass by 0.4 m of luck
(30.4 m vs the 30 m window) and keep judging a drive that misses its junction.

## Design

All in `tests/test_road_underpass.py`:

- Constant next to `DROPPED`: `CHORD_MISSES = {(1792.7, 1023.5): 1238831069}` with a comment: the service road's end
  cap, the straight ±30 m chord along `through()` misses it by 13.3 m (disc 2.3 m), #1232.
- In `script(page)` of the test, before the first drive: `page.evaluate("() => window.__mm.stepped(true)")`, with a
  comment that the live loop must not move the car between `__mm.step` calls (#1232).
- For each found disc, after the floor points: compute the chord `(sx, sz)-(ex, ez)` as now; if
  `seg_dist(x, z, (sx, sz), (ex, ez)) > rad`, append `[road, round(x, 1), round(z, 1), round(miss, 1)]` to
  `out["skipped"]` and do not drive.
- After `run`: print the skipped list and assert `{(s[1], s[2]): s[0] for s in r["skipped"]} == CHORD_MISSES`.
- Every other assertion stays as it is.

## Left to the builder

- Exact wording of comments; placement of the constant.

## Verification

- The test passes, and prints `drives skipped` with exactly the one site.
- Determinism: run it 3 times; the printed drive lines (speeds, roll/pitch max) are identical across runs.
- On a machine with fast frames (a GPU browser or a dev box), run it 5 times: 5 passes.
