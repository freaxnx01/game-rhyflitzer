# Computer opponents in the checkpoint race — design (#1105)

Written 2026-12-12 by `/enrich --quick --headless --accept-low`. No human answered questions for this spec;
every unaided decision is listed under *Assumptions* in issue #1105.

## Intent

The single-player checkpoint race (`R.mode === 'trial'`) is a solo time trial. Midtown Madness lives from
computer opponents that take their own lines and shortcuts through an open city. This adds **1–5 computer
opponents** to that race. The audience is a 10-year-old: *easy* must be beatable, and nobody should feel cheated.

**Success:** the player picks a number of opponents and a difficulty in the settings, starts a checkpoint race,
sees the opponents start beside them, drive their own lines to the checkpoints, finish, and the result shows the
finishing order. On *easy* a child who knows the course wins most races.

## Goals

- 0–5 opponents in the single-player checkpoint race (`trial`), set in the settings dialog. Default **0**, so the
  race is unchanged until the player turns them on.
- Difficulty *easy / normal / hard* in the settings dialog.
- Each opponent drives a physics car (velocity, acceleration, braking, grip, ground height from `WV`) with inputs
  from a race driver built on `route.js`.
- Route choice: A\* from target to target with **travel time** as cost and a per-driver random weight per edge,
  so opponents do not all take the same line.
- Personality per driver: grip `mu`, reaction delay, look-ahead, top-speed share.
- Light rubber banding on *easy* and *normal*, off on *hard*.
- Recovery: stuck → reverse and replan; off route → replan; far behind and out of sight → respawn ahead on its
  route.
- HUD: race position `2/4`, opponents as dots on the minimap, the finishing order in the result.
- Opponents collide with the world's colliders and with the player (ramming, both ways).

## Non-goals

- Ambient traffic (#364), police (#562), opponents in a multiplayer race, opponents in Blitz / Hunt / Cruise /
  Delivery / Tutorial / Tour / View.
- A cheaper kinematic step for far-away opponents (deferred; five opponents with the light model below are cheap).
- New vehicle models for opponents.
- Medals (#545 is open); best times keep their current rule.

## Anti-goals

- Opponents that visibly cheat: teleporting in view, driving through walls in view, impossible speeds.
- A second road graph: everything goes through `AUTOP.graph` (`buildGraph`, `game.js:5073`).
- Changing the player's physics (`stepCar`, `game.js:6574`) or the autopilot's behaviour.

## Constraints

- Buildless; pure logic in root ES modules importable by `node --test` (like `route.js`, `netrace.js`).
- World queries only through `WV` (AGENT-NOTES, #1802); a pure module takes the queries it needs as arguments.
- Strings in `strings.js`, `en` and `de`.
- Game code lives in `game.js`, not `index.html` (#631); markup in `index.html`.

## What exists (reuse)

| Piece | Where | Use |
|---|---|---|
| Road graph, A\*, route tracking, pure pursuit, bend speed | `route.js:114`, `:172`, `:256`, `:266`, `:287` | the driver's route and steering |
| Autopilot step (status `drive/arrived/off-route/stuck`) | `route.js:307` | model for `driverStep` |
| Player physics | `game.js:6574` `stepCar` | **not** reused: bound to `P`, `keys`, the player mesh, HUD, tipping, water, cave |
| Race state, checkpoints, any-order nearest-first | `game.js:6747` `R`, `:6846` `stepRace`, `courses.js:48` | opponents visit checkpoints nearest-first, as the arrow guides the player |
| Grid slots | `netrace.js:83` `raceGrid` | opponents start in slots 1..n, the player in slot 0 |
| Standings | `netrace.js:151` `standings` | the position and the result order |
| Car meshes for others | `game.js:8438` `buildNetCar` / `cloneStageVehicle` | opponent meshes |
| Car-car impulse | `netbump.js:13` `carShape`, `:19` `carContact`, `:32` `bumpImpulse` | ramming |
| Power classes | `carselect.js` `powerClass`, `netrace.js:11` `carFits` | opponent cars in the player's class |
| Settings select pattern | `game.js:7290`, `:7304` (`setcourse`) | `setrivals`, `setrivallevel` |

The Holzbrücke Stein–Säckingen is a footbridge in the OSM data; `NOT_ROUTABLE` (`route.js:6`) keeps footways out
of the graph, so opponents never route over it.

## Approaches

1. **Reuse `stepCar` per opponent** by refactoring it to take a car state. Most faithful physics, but `stepCar`
   reads and writes `P`, `keys`, `touch`, `car` (the mesh), `HUD`, `TIP_S`, `NITRO_S`, `WRECK_S`, water and cave
   state; a refactor touches the hottest code in the game and every player-physics test. Rejected for v1.
2. **A light physics model in a new pure module `rivals.js`** (chosen). Forward/side velocity like `stepCar`'s
   first lines (`vf`, `vs`), acceleration and top speed from the vehicle's `drive` values, braking, drag, lateral
   grip `mu · g`, yaw from steer and speed, ground height from an injected `groundAt`. World collisions with an
   injected collider query and the existing `colliderPush`. Cheap, testable in node, and the player's physics
   stays untouched.
3. **Kinematic opponents** that slide along the route at `targetSpeed`. Cheapest, but they cannot be rammed or
   get stuck, and they look on rails. Rejected: fails "nobody should feel cheated".

## Design

### Module `rivals.js` (pure)

- `RIVAL` constants and `LEVELS = { easy, normal, hard }`, each with ranges for `mu` (lateral grip factor),
  `react` (s), `look` (look-ahead factor), `top` (share of the vehicle's top speed) and `band` (rubber band on/off).
  Starting values (the builder may tune them against the playtest; easy must stay beatable):
  - easy: `mu` 0.55–0.65, `react` 0.35–0.5 s, `top` 0.78–0.85, `band` on
  - normal: `mu` 0.7–0.8, `react` 0.2–0.3 s, `top` 0.88–0.94, `band` on
  - hard: `mu` 0.85–0.95, `react` 0.1–0.15 s, `top` 0.96–1.0, `band` off
- `makeDriver(level, rng)` → a personality drawn from the level's ranges, plus `jitter` (edge-weight spread,
  0.1–0.25).
- `edgeCost(edge, jitterOf)` → travel time `len / (CLASS_KMH / 3.6) · (1 + jitter)`; `jitterOf(edgeId)` is
  deterministic per driver (seeded hash), so a driver's line is stable within a race.
- `route.js` gains an optional `cost` argument on `findRoute(g, start, goals, cost = (e) => e.len)`; the heuristic
  is scaled so it stays admissible for a time cost (`dist / vmax`). The default keeps the autopilot's results
  byte-identical.
- `nextTarget(done, cps, finish, x, z)` → nearest open checkpoint, else the finish (same rule as `stepRace`).
- `bendSpeed(route, s, mu)` → like `targetSpeed` but without class caps, with `v = sqrt(mu · g · r)` from the
  bend radius (`r = chord / turn`) and braking look-ahead; also slows to `AUTO.uturnSpeed` when the target is
  behind.
- `driverStep(st, car, dt, ctx)` → `{ status, gas, brake, steer }` with status `drive | arrived | off-route |
  stuck`, built like `autoStep` but using `bendSpeed`, the driver's look-ahead, and a reaction delay (the inputs
  it returns are the ones computed `react` seconds ago, via a small ring buffer in `st`).
- `rubberBand(gapM, level)` → a factor on top speed: behind the player by more than 150 m up to `+8 %`, ahead by
  more than 150 m down to `-8 %`; `1` when the level's `band` is off.
- `stepRival(car, inp, dt, q)` → the light physics: updates `x, z, y, th, vx, vz, vy` from inputs. `q` carries
  `groundAt(x, z, y)` and `drive` (`accel`, `top`, `brake`, `reverse`, `reverseMax`). Gravity and ground snap like
  `stepCar`'s non-water branch, without kerb launch, tipping, nitro or water (an opponent that ends in water
  counts as stuck and respawns).
- `rivalStandings(player, rivals)` → rows for `standings()`: `{ id, name, times, st }` with `st` `run`/`fin`.
- `RIVAL_NAMES` → a fixed list of short, language-neutral names (`Rüebli-Rolf`, `Turbo-Trudi`, …), drawn without
  repeats.

### Wiring in `game.js`

- `RIVALS = { list: [], level }`; each rival `{ id, name, def, paint, car (state), st (driver state), drv
  (personality), done (bitmask), times, finT, mesh, stuck }`.
- `startRace` (`game.js:6838`): for `mode === 'trial'`, no `NET.race`, and a count > 0, spawn rivals in
  `raceGrid` slots 1..n behind the player's start pose (player stays slot 0). Cars: random distinct vehicles from
  the player's power class (`carFits`), random distinct paints. Every other mode clears `RIVALS.list`.
- Rivals start driving when `R.state` turns `racing` (the player moves), so a player who waits on the line does not
  lose.
- `stepRivals(dt)` in the frame loop after `stepRace`: per rival, route if needed (A\* from its snap point to the
  next target's snap point with the driver's `edgeCost`), `driverStep`, `stepRival`, world push via the collider
  query + `colliderPush`, player contact via `carContact` / `bumpImpulse` (masses from the defs), checkpoint pass
  within `RACE.radius` (7 m, same as the player), finish. Rivals step only while `R.state === 'racing'` and the
  game is not paused.
- Recovery: `stuck` → 1.5 s reverse with opposite steer, then replan; `off-route` → replan; more than 600 m behind
  the player's progress **and** farther than 250 m from the player → respawn at the point on its route 200 m
  ahead of its own position, but never within 250 m of the player.
- When the player finishes, `finish()` freezes the rivals' order: rivals still running are ranked by `standings()`
  (passes, then last pass time) and shown without a time.
- Meshes through `cloneStageVehicle(def, paint)` like `buildNetCar`, one build per frame; removed on race end,
  main menu, and mode change.

### HUD

- `#racepos` next to the checkpoint counter: `2/4` (`tr('racePos', pos, n)`), hidden with 0 rivals.
- Minimap: one dot per rival in its paint colour.
- Result (`resultHtml`, `game.js:7014`): under the time, an ordered list `1. Turbo-Trudi 3:12.4 · 2. You 3:15.0 ·
  3. Rüebli-Rolf —`. Header `tr('racePlace', pos)` (“You finished 2nd”) when rivals raced.

### Settings

- `#setrivals` select: `0, 1, 2, 3, 4, 5` (label `tr('setRivals')`), stored as `mm.rivals`.
- `#setrivallevel` select: `easy / normal / hard`, stored as `mm.rivalLevel`, default `easy`.

### Best times

The player's time still sets the best time under the existing `clean` rule; opponents neither help nor exclude
it.

## Left to the builder

- Exact tuning numbers inside the ranges above, after a headless sim of a few rivals on course 1.
- Dot size and colour contrast on the minimap.
- Where exactly `#racepos` sits in the HUD row.

## Testing

- `tests/rivals.test.mjs` (node): personality ranges per level, seeded determinism, `edgeCost` ordering,
  `findRoute` with a cost picks the faster road and stays identical without one, `bendSpeed` grows with `mu`,
  `driverStep` reaction delay, `rubberBand` bounds, `stepRival` accelerates to its top and stops when braking,
  `nextTarget` order, `rivalStandings`.
- `tests/test_race_rivals.py` (Playwright, OSM world): with 3 rivals on easy, a race spawns 3 meshes, a
  `__mm.rivalSim(secs)` hook advances them and they pass at least one checkpoint, the HUD shows a position, and
  `finishNow()` shows a result list with 4 rows; with 0 rivals nothing changes.
