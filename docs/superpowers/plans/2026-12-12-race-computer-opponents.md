# Computer Opponents in the Checkpoint Race Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add 0–5 computer opponents (easy / normal / hard) to the single-player checkpoint race (`R.mode === 'trial'`), with their own A\* lines, a light physics car each, recovery, ramming, race position, minimap dots and a result order.

**Architecture:** A new pure module `rivals.js` holds personalities, route cost, the race driver, the light car physics, rubber banding and standings rows; `route.js` gains an optional cost on `findRoute`. `game.js` spawns, steps, collides and draws the rivals and wires the HUD, result and two settings selects. The player's `stepCar` is not touched.

**Tech Stack:** Vanilla ES modules, three.js (already vendored), `node --test` for pure modules, Playwright (Python) for the browser test.

**Spec:** `docs/superpowers/specs/2026-12-12-race-computer-opponents-design.md`

## Global Constraints

- Buildless; no new dependency, no `package.json` scripts, no framework.
- Pure modules (`rivals.js`, `route.js`) import no DOM and no three.js; world queries come in as arguments.
- In `game.js`, world queries go through `WV` only (`tests/worldaccess.test.mjs`).
- Game code goes in `game.js`, markup in `index.html` (#631).
- Every new UI string in `strings.js` under both `en` and `de`.
- Opponents only in `R.mode === 'trial'` with no `NET.race`/`NET.session`; every other mode has none.
- Settings: `mm.rivals` (0–5, default 0), `mm.rivalLevel` (`easy|normal|hard`, default `easy`).
- `findRoute` without a cost must return exactly what it returns today (autopilot, Navi, patrol unchanged).
- Rivals start driving when `R.state` becomes `racing`; they never step while paused, on the menu, or after the race ended.
- Checkpoint pass radius for rivals = `RACE.radius` (7 m, `netrace.js:79`).
- Respawn only when > 600 m behind the player's progress **and** > 250 m from the player; the new spot is never within 250 m of the player.
- CHANGELOG: one hand-written entry under `[Unreleased]`, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`, 1–3 bold keywords.

## Review Focus

- **A rival on a course point that does not snap to the graph** (`snapToGraph` null, e.g. a checkpoint 400 m off-road): the rival must not throw; it drives to the nearest snap within 400 m like `autoGoals` (`game.js:5258`), and if there is none it is marked `dnf` — test in Task 1 (`nextTarget` + `rivalStandings` with `dnf`) and Task 4 (`rivalRouteTo` returns null → `st = 'dnf'`).
- **Restart / main menu / mode switch mid-race:** rival meshes and state must be gone; a Cruise after a race shows no rivals — browser test in Task 6.
- **Pause:** rivals must not move while `PAUSE.on` — browser test in Task 6.
- **Zero rivals:** the trial race, HUD and result look exactly as today (`#racepos` hidden, no list) — browser test in Task 6.
- **Rival falling into the Rhine or off a deck** (`WV.waterLevelAt` not null): counts as stuck and respawns instead of driving on the riverbed — unit test in Task 3 (`stepRival` reports `wet`), wiring in Task 4.

---

### Task 1: `rivals.js` — personalities, edge cost, targets, rubber band, standings

**Files:** `rivals.js`, `tests/rivals.test.mjs`

**Interfaces:**
- Produces:
  - `RIVAL = { maxCount: 5, behindM: 600, awayM: 250, respawnAheadM: 200, bandGapM: 150, bandMax: 0.08, reverseS: 1.5, g: 9.81 }`
  - `LEVELS = { easy, normal, hard }`, each `{ mu: [lo, hi], react: [lo, hi], top: [lo, hi], look: [lo, hi], band: boolean }` with the spec's values: easy mu 0.55–0.65, react 0.35–0.5, top 0.78–0.85, band true; normal mu 0.7–0.8, react 0.2–0.3, top 0.88–0.94, band true; hard mu 0.85–0.95, react 0.1–0.15, top 0.96–1.0, band false; look 0.9–1.1 for all.
  - `levelFrom(stored: string|null) -> 'easy'|'normal'|'hard'` (unknown → `'easy'`); `countFrom(stored) -> 0..5` (unknown/out of range → 0)
  - `makeDriver(level, rng) -> { mu, react, top, look, jitter, seed }` (jitter in 0.1–0.25, seed an integer from rng)
  - `edgeJitter(seed: number, edgeId: number, spread: number) -> number` in `[0, spread]`, deterministic hash
  - `edgeCost(edge, jitter: number) -> seconds` = `edge.len / ((CLASS_KMH[edge.road.cls] ?? AUTO.defaultKmh) / 3.6) * (1 + jitter)`
  - `nextTarget(done: number (bitmask), cps: {x,z}[], finish: {x,z}, x, z) -> { i: number (-1 = finish), x, z }`
  - `rubberBand(gapM: number (> 0 = rival behind the player), level) -> factor` in `[1 - bandMax, 1 + bandMax]`, 1 within ±`bandGapM` or when `LEVELS[level].band` is false; linear from `bandGapM` to `2 * bandGapM`, clamped.
  - `pickNames(n, rng) -> string[]` from `RIVAL_NAMES` (≥ 8 entries, e.g. `Rüebli-Rolf`, `Turbo-Trudi`), no repeats
  - `rivalStandings(player: { times, st }, rivals: { id, name, times, st }[]) -> rows` for `standings()` (player id 0, name `''`, `you: true`)

- [ ] **Step 1: Write the failing tests** in `tests/rivals.test.mjs`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RIVAL, LEVELS, levelFrom, countFrom, makeDriver, edgeJitter, edgeCost, nextTarget, rubberBand, pickNames, rivalStandings } from '../rivals.js';
import { standings } from '../netrace.js';

const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };

test('levelFrom_unknown_easy', () => { assert.equal(levelFrom(null), 'easy'); assert.equal(levelFrom('hard'), 'hard'); assert.equal(levelFrom('x'), 'easy'); });
test('countFrom_clampsToZeroToFive', () => { assert.equal(countFrom(null), 0); assert.equal(countFrom('3'), 3); assert.equal(countFrom('6'), 0); assert.equal(countFrom('-1'), 0); assert.equal(countFrom('2.5'), 0); });
test('makeDriver_staysInLevelRanges', () => {
  for (const lv of ['easy', 'normal', 'hard']) for (const r of [0, 0.5, 0.999]) {
    const d = makeDriver(lv, () => r), L = LEVELS[lv];
    for (const k of ['mu', 'react', 'top', 'look']) assert.ok(d[k] >= L[k][0] && d[k] <= L[k][1], `${lv} ${k}`);
    assert.ok(d.jitter >= 0.1 && d.jitter <= 0.25);
  }
});
test('makeDriver_hardIsGrippierThanEasy', () => { assert.ok(makeDriver('hard', () => 0).mu > makeDriver('easy', () => 0.999).mu); });
test('edgeJitter_deterministicAndBounded', () => {
  assert.equal(edgeJitter(7, 42, 0.2), edgeJitter(7, 42, 0.2));
  assert.notEqual(edgeJitter(7, 42, 0.2), edgeJitter(8, 42, 0.2));
  for (let e = 0; e < 200; e++) { const j = edgeJitter(3, e, 0.2); assert.ok(j >= 0 && j <= 0.2); }
});
test('edgeCost_fasterRoadIsCheaper', () => {
  const e = (cls) => ({ len: 1000, road: { cls } });
  assert.ok(edgeCost(e('primary'), 0) < edgeCost(e('residential'), 0));
  assert.ok(Math.abs(edgeCost(e('residential'), 0) - 120) < 1e-9);   // 1000 m at 30 km/h
  assert.ok(Math.abs(edgeCost(e('residential'), 0.25) - 150) < 1e-9);
});
test('nextTarget_nearestOpenThenFinish', () => {
  const cps = [{ x: 100, z: 0 }, { x: 10, z: 0 }], fin = { x: -50, z: 0 };
  assert.equal(nextTarget(0, cps, fin, 0, 0).i, 1);
  assert.equal(nextTarget(0b10, cps, fin, 0, 0).i, 0);
  assert.deepEqual(nextTarget(0b11, cps, fin, 0, 0), { i: -1, x: -50, z: 0 });
});
test('rubberBand_boundsAndOffOnHard', () => {
  assert.equal(rubberBand(100, 'easy'), 1);
  assert.ok(Math.abs(rubberBand(10000, 'easy') - (1 + RIVAL.bandMax)) < 1e-9);
  assert.ok(Math.abs(rubberBand(-10000, 'normal') - (1 - RIVAL.bandMax)) < 1e-9);
  assert.equal(rubberBand(10000, 'hard'), 1);
});
test('pickNames_noRepeats', () => { const n = pickNames(5, seq(0, 0.3, 0.6, 0.9, 0.1)); assert.equal(new Set(n).size, 5); });
test('rivalStandings_feedsStandings', () => {
  const rows = rivalStandings({ times: [10, 20], st: 'run' }, [{ id: 1, name: 'A', times: [5, 9, 30, 40, 50, 60], st: 'fin' }, { id: 2, name: 'B', times: [12], st: 'dnf' }]);
  const s = standings(rows);
  assert.deepEqual(s.map((r) => r.id), [1, 0, 2]);
  assert.equal(rows.find((r) => r.id === 0).you, true);
});
```

- [ ] **Step 2: Run** `node --test tests/rivals.test.mjs` — Expected: FAIL, `Cannot find module '../rivals.js'`.
- [ ] **Step 3: Implement** `rivals.js` with the exports above; import `CLASS_KMH`, `AUTO` from `./route.js`. `edgeJitter`: an integer hash of `(seed, edgeId)` (e.g. `Math.imul` mix) mapped to `[0, 1)` times `spread`. Header comment in the style of `route.js:1-3`.
- [ ] **Step 4: Run** `node --test tests/rivals.test.mjs` — Expected: PASS.
- [ ] **Step 5: Commit** `git add rivals.js tests/rivals.test.mjs && git commit -m "feat(race): rival personalities, route cost and standings rows (#1105)"`

### Task 2: `findRoute` with an optional edge cost

**Files:** `route.js`, `tests/route.test.mjs`

**Interfaces:**
- Produces: `findRoute(g, start, goals, cost = null) -> route|null`. With `cost` a function `(edge, edgeId) -> number`, edges are weighted by it, the start and goal partial edges by `cost(edge, id) * fraction`, and the heuristic by `h(n) * costPerMetreMin`, where `costPerMetreMin = 1 / (100 / 3.6)` (the fastest `CLASS_KMH`) so it stays admissible for a `(1 + jitter ≥ 1)` time cost. With `cost === null` the code path is today's.

- [ ] **Step 1: Write the failing tests** (append to `tests/route.test.mjs`):

```js
test('findRoute_withTimeCost_prefersFasterLongerRoad', () => {
  // two ways from (0,0) to (200,0): a residential straight (200 m) and a primary detour (~283 m)
  const rs = [road([[0, 0], [200, 0]], 'residential'), road([[0, 0], [100, 100], [200, 0]], 'primary')];
  const g = buildGraph(rs), s = snapToGraph(g, 0, 0), gl = snapToGraph(g, 200, 0);
  const byLen = findRoute(g, s, [gl]);
  const byTime = findRoute(g, s, [gl], (e) => e.len / ((CLASS_KMH[e.road.cls] ?? 30) / 3.6));
  assert.ok(Math.abs(byLen.len - 200) < 1);
  assert.ok(byTime.len > 250);
});
test('findRoute_withoutCost_unchanged', () => {
  const g = buildGraph(PLUS), s = snapToGraph(g, -100, 0), gl = snapToGraph(g, 0, 100);
  assert.deepEqual(findRoute(g, s, [gl], null), findRoute(g, s, [gl]));
});
```

Note: if the two roads' shared end points make `snapToGraph` pick the primary edge at (0,0), place the snap points 1 m along the residential road; the assertion is on which route wins.

- [ ] **Step 2: Run** `node --test tests/route.test.mjs` — Expected: the time-cost test FAILS (route length 200).
- [ ] **Step 3: Implement** the optional `cost` in `findRoute` (`route.js:172`): replace `e.len` / `start.along` / `gl.along` cost terms with a `w(edgeId, metres)` helper that returns `metres` when `cost` is null and `cost(edge, id) * metres / edge.len` otherwise; scale `h` as above. Keep the returned geometry assembly unchanged.
- [ ] **Step 4: Run** `node --test tests/route.test.mjs tests/rivals.test.mjs` — Expected: PASS, all existing route tests still green.
- [ ] **Step 5: Commit** `git commit -am "feat(route): optional edge cost for findRoute (#1105)"`

### Task 3: `rivals.js` — race driver and light car physics

**Files:** `rivals.js`, `tests/rivals.test.mjs`

**Interfaces:**
- Consumes: `trackRoute`, `steerToward`, `turnAt`, `pointAt`, `AUTO` from `route.js`; `makeDriver` (Task 1).
- Produces:
  - `bendSpeed(route, s, mu, top) -> m/s`: like `targetSpeed` (`route.js:287`) but no class or bridge caps: start at `top`, for each sample ahead with `|turnAt(route, q, AUTO.chord / 2)| > 0.05` cap at `ahead(sqrt(mu * RIVAL.g * AUTO.chord / turn), q)`; brake to 0 at the route end only when `route.final` is true (a leg to a checkpoint is driven through).
  - `newDriverState(route, drv) -> { route, s: 0, stuckT: 0, buf: [], reverseT: 0 }`
  - `driverStep(st, car, dt, drv, top) -> { status: 'drive'|'arrived'|'off-route'|'stuck', gas, brake, steer }`. Same status rules as `autoStep` (`route.js:307`: `arrived` when `< 2 m` left, `off-route` beyond `AUTO.offRoute`, `stuck` after `AUTO.stuckSecs` below 1 m/s). Look-ahead: `steerToward` on a car whose speed is scaled by `drv.look`. Reaction: the returned `gas/brake/steer` are those computed `drv.react` s earlier (ring buffer of `{ t, inp }` in `st.buf`; until the buffer is that old, return the oldest). While `st.reverseT > 0`: `{ status: 'drive', gas: 0, brake: 1, steer: -lastSteer }` and count down.
  - `stepRival(car, inp, dt, q) -> { wet: boolean }` mutating `car = { x, z, y, th, vx, vz, vy }`; `q = { groundAt(x, z, y), waterAt(x, z, y) -> number|null, drive: { accel, top, brake, reverse, reverseMax }, mu }`. Forward/side split as `stepCar`'s first line (`game.js:6578`); on the ground: gas accelerates with `accel * (1 - max(0, vf) / top)`, brake as `stepCar`, rolling drag `vf -= vf * 0.3 * dt`; side velocity decays to 0 with `exp(-8 dt)`; yaw rate `steer * vf / 6` clamped so `vf * yawRate ≤ mu * g`; gravity 22 m/s² like `stepCar`, snap to `groundAt` when within 0.6 m. `wet` = `waterAt` not null.

- [ ] **Step 1: Write the failing tests** (append):

```js
import { bendSpeed, newDriverState, driverStep, stepRival } from '../rivals.js';
import { buildGraph, snapToGraph, findRoute } from '../route.js';

const flat = { groundAt: () => 0, waterAt: () => null, drive: { accel: 6, top: 40, brake: 12, reverse: 4, reverseMax: 6 }, mu: 0.8 };
const lRoad = [{ n: '', cls: 'residential', w: 6, bridge: false, pts: [[0, 0], [200, 0], [200, 200]] }];
const lRoute = () => { const g = buildGraph(lRoad); return findRoute(g, snapToGraph(g, 0, 0), [snapToGraph(g, 200, 200)]); };

test('bendSpeed_growsWithMu', () => { const r = lRoute(); assert.ok(bendSpeed(r, 150, 0.9, 40) > bendSpeed(r, 150, 0.5, 40)); });
test('bendSpeed_straightIsTop', () => { const r = lRoute(); assert.equal(bendSpeed(r, 0, 0.8, 20), 20); });
test('stepRival_acceleratesTowardTop', () => {
  const c = { x: 0, z: 0, y: 0, th: 0, vx: 0, vz: 0, vy: 0 };
  for (let i = 0; i < 60 * 20; i++) stepRival(c, { gas: 1, brake: 0, steer: 0 }, 1 / 60, flat);
  const v = Math.hypot(c.vx, c.vz); assert.ok(v > 30 && v <= 40);
});
test('stepRival_brakeStops', () => {
  const c = { x: 0, z: 0, y: 0, th: 0, vx: 20, vz: 0, vy: 0 };
  for (let i = 0; i < 60 * 3; i++) stepRival(c, { gas: 0, brake: 1, steer: 0 }, 1 / 60, flat);
  assert.ok(Math.hypot(c.vx, c.vz) < 1);
});
test('stepRival_reportsWet', () => { const c = { x: 0, z: 0, y: 0, th: 0, vx: 0, vz: 0, vy: 0 }; assert.equal(stepRival(c, { gas: 0, brake: 0, steer: 0 }, 1 / 60, { ...flat, waterAt: () => 0 }).wet, true); });
test('driverStep_reactionDelaysInputs', () => {
  const drv = { mu: 0.8, react: 0.5, top: 1, look: 1 }, st = newDriverState(lRoute(), drv), car = { x: 0, z: 0, th: Math.PI, vf: 0, speed: 0 };
  const first = driverStep(st, car, 0.1, drv, 20);   // facing away: the fresh input is a hard steer
  assert.equal(Math.abs(first.steer), 1);             // facing away: full lock
  const early = driverStep(st, { ...car, th: 0 }, 0.1, drv, 20);
  assert.equal(early.steer, first.steer);            // 0.2 s later still the input from t = 0
});
test('driverStep_drivesTheLToTheEnd', () => {
  const drv = { mu: 0.8, react: 0.1, top: 1, look: 1 }, r = lRoute(); r.final = true;
  const st = newDriverState(r, drv), c = { x: 0, z: 0, y: 0, th: 0, vx: 0, vz: 0, vy: 0 };
  let out = null;
  for (let i = 0; i < 60 * 60 && out?.status !== 'arrived'; i++) {
    const fx = Math.cos(c.th), fz = Math.sin(c.th), vf = c.vx * fx + c.vz * fz;
    out = driverStep(st, { x: c.x, z: c.z, th: c.th, vf, speed: Math.hypot(c.vx, c.vz) }, 1 / 60, drv, 20);
    stepRival(c, out, 1 / 60, flat);
  }
  assert.equal(out.status, 'arrived');
});
```

- [ ] **Step 2: Run** `node --test tests/rivals.test.mjs` — Expected: FAIL (missing exports).
- [ ] **Step 3: Implement** the four functions in `rivals.js` as specified in Interfaces.
- [ ] **Step 4: Run** `node --test tests/rivals.test.mjs tests/route.test.mjs` — Expected: PASS. If `driverStep_drivesTheLToTheEnd` fails after 3 attempts, stop and report the trace (status, s, speed per second) instead of loosening the test.
- [ ] **Step 5: Commit** `git commit -am "feat(race): rival driver and light car physics (#1105)"`

### Task 4: Spawn, step, collide and draw rivals in `game.js`

**Files:** `game.js`, `tests/rivals-wiring.test.mjs`

**Interfaces:**
- Consumes: everything from Tasks 1–3; `raceGrid`, `RACE`, `carFits` (`netrace.js`); `carContact`, `carShape`, `bumpImpulse` (`netbump.js`); `cloneStageVehicle`, `paintOnSelect`, `VEHICLES`, `AUTOP.graph` via `autoGraph()`, `snapToGraph`, `WV.groundAt`, `WV.waterLevelAt`, `WV.collidersNear`, `colliderPush`.
- Produces (in `game.js`):
  - `const RIVALS = { list: [], level: 'easy' }`; rival `{ id (1..n), name, def (vehicle key), paint, car: { x, z, y, th, vx, vz, vy }, drv, st (driver state|null), done (bitmask), times: number[], status: 'run'|'fin'|'dnf', finT: number|null, mesh: Object3D|null, color }`
  - `rivalCount()`, `rivalLevel()` reading `mm.rivals` / `mm.rivalLevel` through `countFrom` / `levelFrom`
  - `spawnRivals(rng = Math.random)`, `clearRivals()`, `stepRivals(dt)`, `rivalRouteTo(rv) -> boolean` (false and `rv.status = 'dnf'` when no snap within 400 m)
  - test hooks: `window.__mm.rivals()` → `[{ id, name, def, x, z, done, status, built }]`; `window.__mm.rivalSim(secs)` → steps `stepRivals(1/60)` `secs * 60` times with `R.state` forced to `'racing'` and returns `__mm.rivals()`.

- [ ] **Step 1: Write the failing source-guard test** `tests/rivals-wiring.test.mjs` (reads `tests/source.mjs`'s `PAGE_SOURCE`, like other wiring tests):

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAGE_SOURCE } from './source.mjs';

test('startRace_spawnsOrClearsRivals', () => { assert.match(PAGE_SOURCE, /function startRace[\s\S]*?(spawnRivals|clearRivals)\(/); });
test('frameLoop_stepsRivalsAfterRace', () => { assert.match(PAGE_SOURCE, /stepRace\(dt\);[^\n]*stepRivals\(dt\)/); });
test('toMainMenu_clearsRivals', () => { assert.match(PAGE_SOURCE, /function toMainMenu\(\)[^\n]*clearRivals\(\)/); });
test('rivals_useWorldView', () => { assert.doesNotMatch(PAGE_SOURCE, /function stepRivals[\s\S]{0,4000}?\b(groundH|terrainH|onBridge)\(/); });
```

- [ ] **Step 2: Run** `node --test tests/rivals-wiring.test.mjs` — Expected: FAIL.
- [ ] **Step 3: Implement** in `game.js`:
  - Imports from `./rivals.js`, `carContact`/`carShape`/`bumpImpulse` from `./netbump.js` (extend the existing import line if one exists).
  - `spawnRivals` / `clearRivals` near `startRace` (`game.js:6838`). In `startRace`: `clearRivals()` first; then, when `mode === 'trial' && !NET.session && rivalCount() > 0`, `spawnRivals()` after the player is placed (`resetCar()`). Grid: player pose `P.safe` is slot 0; rivals take `raceGrid(P.safe, k)` for `k = 1..n`, `y = WV.groundAt(x, z, 1e4)`. Cars: distinct random keys from `VEHICLES` with `carFits(powerClass-of-player, def)` and no `gltf` still loading constraint (fall back to the player's own key when the class has fewer cars); paints distinct.
  - `clearRivals()` removes meshes from the scene and empties the list; call it in `toMainMenu` (`game.js:9188`) and at the start of every `startRace`.
  - `stepRivals(dt)`: return unless `RIVALS.list.length && R.state === 'racing' && !PAUSE.on`. Per running rival: build its mesh (one per frame, like `buildNetCar`); route if `!rv.st` (`rivalRouteTo`: next target by `nextTarget`, snap within 400 m, `findRoute(AUTOP.graph, snapToGraph(AUTOP.graph, x, z, 60), [goal], (e, id) => edgeCost(e, edgeJitter(rv.drv.seed, id, rv.drv.jitter)))`, `route.final = target.i < 0`); top speed `def.drive.top * drv.top * rubberBand(playerProgress - rivalProgress, level)` where progress = passed count × 10000 − straight distance to its next target; `driverStep`; on `off-route` replan; on `stuck` set `st.reverseT = RIVAL.reverseS` then replan when it runs out; `stepRival` with `{ groundAt: WV.groundAt, waterAt: WV.waterLevelAt, drive: def.drive, mu: drv.mu }`; `wet` → respawn; world push: for `o` of `WV.collidersNear(x, z, 4)` skip `o.off`, apply `colliderPush(o, x, z, 1.6)` and cancel the inward velocity; player contact: `carContact(carShape(P...), carShape(rival...))` → `bumpImpulse` both ways with masses `VEH.mass` / `def.mass ?? 1` (the player takes the impulse through `P.vx/P.vz`, no extra damage rule); checkpoint: within `RACE.radius` of an open checkpoint → set bit, push `R.t` to `times`, `st = null`; finish (all 5 bits set, within `RACE.radius` of `FINISH`) → `status = 'fin'`, `finT = R.t`, mesh keeps idling. Respawn rule from Global Constraints: point `RIVAL.respawnAheadM` ahead on its route (`pointAt`), heading along the route, velocity 0.
  - Mesh pose: `mesh.position.set(x, y, z); mesh.rotation.set(0, -th, 0)`.
  - Add `stepRivals(dt)` right after `stepRace(dt);` in the frame loop (`game.js:10257`).
  - Test hooks as in Interfaces, next to `__mm.finishNow` (`game.js:9541`).
- [ ] **Step 4: Run** `node --test tests/rivals-wiring.test.mjs tests/worldaccess.test.mjs tests/rivals.test.mjs` — Expected: PASS.
- [ ] **Step 5: Commit** `git add game.js tests/rivals-wiring.test.mjs && git commit -m "feat(race): computer opponents drive the checkpoint race (#1105)"`

### Task 5: Settings, HUD position, minimap dots, result order, strings

**Files:** `index.html`, `game.js`, `strings.js`, `tests/rivals-wiring.test.mjs`, `CHANGELOG.md`

**Interfaces:**
- Consumes: `RIVALS`, `rivalStandings`, `standings`, `countFrom`, `levelFrom`.
- Produces: `#setrivals`, `#setrivallevel` selects in `#settings`; `#racepos` span in the HUD `.cps` row (`index.html:627`); strings `setRivals`, `setRivalLevel`, `rivalEasy`, `rivalNormal`, `rivalHard`, `racePos` (`(p, n) => …`), `racePlace` (`(p) => …`), `raceYou`; `rivalResultHtml() -> string` used by `resultHtml` for `last.mode === 'trial'` when `RIVALS.list.length > 0`.

Exact copy:

| key | en | de |
|---|---|---|
| `setRivals` | `Opponents` | `Gegner` |
| `setRivalLevel` | `Opponent level` | `Gegner-Stärke` |
| `rivalEasy` / `rivalNormal` / `rivalHard` | `Easy` / `Normal` / `Hard` | `Leicht` / `Normal` / `Schwer` |
| `racePos` | `` (p, n) => `Place ${p}/${n}` `` | `` (p, n) => `Platz ${p}/${n}` `` |
| `racePlace` | `` (p) => `You finished ${p}.` `` | `` (p) => `Du bist ${p}. geworden` `` |
| `raceYou` | `You` | `Du` |

- [ ] **Step 1: Write the failing tests** (append to `tests/rivals-wiring.test.mjs`):

```js
import { STRINGS } from '../strings.js';
import { readFileSync } from 'node:fs';
const HTML = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('settings_haveRivalSelects', () => { assert.match(HTML, /id="setrivals"/); assert.match(HTML, /id="setrivallevel"/); assert.match(HTML, /id="racepos"/); });
test('strings_rivalKeysInBothLanguages', () => {
  for (const k of ['setRivals', 'setRivalLevel', 'rivalEasy', 'rivalNormal', 'rivalHard', 'racePos', 'racePlace', 'raceYou']) for (const l of ['en', 'de']) assert.ok(STRINGS[l][k], `${l}.${k}`);
  assert.equal(STRINGS.de.racePos(2, 4), 'Platz 2/4');
});
test('settings_storeRivalKeys', () => { assert.match(PAGE_SOURCE, /'mm\.rivals'/); assert.match(PAGE_SOURCE, /'mm\.rivalLevel'/); });
```

- [ ] **Step 2: Run** `node --test tests/rivals-wiring.test.mjs` — Expected: FAIL.
- [ ] **Step 3: Implement:**
  - `index.html`: the two selects in `#settings`, laid out like `#setcourse`; `<span id="racepos" hidden></span>` in the `.cps` row.
  - `game.js`: fill and wire the selects in `renderSettings` / next to `$('setcourse').onchange` (`game.js:7290`, `:7304`), storing `mm.rivals` / `mm.rivalLevel`. In `hud(dt)` (`game.js:9966`): `#racepos` visible only while `RIVALS.list.length` and `R.mode === 'trial'`, text `tr('racePos', pos, n)` with `pos` = the player's place from `standings(rivalStandings(...))`. In `drawMap` (`game.js:9732`): one dot per rival in its paint colour (same radius as the player marker minus 1 px). In `finish()`: rivals still `run` are left as `run` (ranked by passes); `resultHtml` appends `rivalResultHtml()` for `trial`: an `<ol>` of names (`tr('raceYou')` for the player) with `fmt(finT)` or `—`, and the header uses `tr('racePlace', pos)` when rivals raced. Names go through `esc()`.
  - `strings.js`: the table above in `en` and `de`.
  - `CHANGELOG.md`: under `[Unreleased]`, e.g. `` - `<timestamp>` Race against up to five **computer opponents** in the checkpoint race — set their number and **difficulty** in the settings.``
- [ ] **Step 4: Run** `node --test tests/rivals-wiring.test.mjs tests/rivals.test.mjs` and the existing strings test (`node --test tests/strings.test.mjs` if present) — Expected: PASS.
- [ ] **Step 5: Commit** `git add index.html game.js strings.js tests/rivals-wiring.test.mjs CHANGELOG.md && git commit -m "feat(race): opponent settings, race position and result order (#1105)"`

### Task 6: Browser test on the OSM world

**Files:** `tests/test_race_rivals.py`

**Interfaces:**
- Consumes: `__mm.rivals()`, `__mm.rivalSim(secs)`, `__mm.finishNow()`, `#setrivals`, `#setrivallevel`, `#racepos`, `#result`; the `open_world` helper pattern from `tests/test_race_courses.py:13`.

- [ ] **Step 1: Write the tests** (commit and push the branch first, then run in the foreground with a generous timeout — never in the background):

```python
"""#1105: computer opponents in the checkpoint race. Real OSM world. Slow (Playwright): run in the foreground."""
from playwright.sync_api import sync_playwright
from test_race_courses import open_world, T


def set_rivals(page, n, level="easy"):
    page.evaluate(f"() => {{ localStorage.setItem('mm.rivals', '{n}'); localStorage.setItem('mm.rivalLevel', '{level}'); }}")


def start_trial(page):
    page.click("#startbtn")
    page.wait_for_function("() => document.getElementById('overlay').hidden", timeout=T)


def test_three_rivals_race_and_show_in_result(server):
    with sync_playwright() as p:
        b, page, errors = open_world(p, server)
        set_rivals(page, 3)
        start_trial(page)
        assert len(page.evaluate("() => window.__mm.rivals()")) == 3
        page.wait_for_function("() => window.__mm.rivals().every(r => r.built)", timeout=T)
        before = page.evaluate("() => window.__mm.rivals()")
        after = page.evaluate("() => window.__mm.rivalSim(90)")
        assert any(abs(a["x"] - b0["x"]) + abs(a["z"] - b0["z"]) > 100 for a, b0 in zip(after, before))
        assert any(a["done"] for a in after)                       # at least one checkpoint passed
        assert page.is_visible("#racepos")
        page.evaluate("() => window.__mm.finishNow()")
        page.wait_for_selector("#overlay:not([hidden])", timeout=T)
        assert page.locator("#result ol li").count() == 4
        assert not errors
        b.close()


def test_pause_freezes_and_menu_clears_rivals(server):
    with sync_playwright() as p:
        b, page, errors = open_world(p, server)
        set_rivals(page, 2)
        start_trial(page)
        page.click("#pausebtn")
        before = page.evaluate("() => window.__mm.rivals()")
        page.wait_for_timeout(1500)
        assert page.evaluate("() => window.__mm.rivals()") == before
        page.click("#pausemenu")
        page.wait_for_selector("#overlay:not([hidden])", timeout=T)
        assert page.evaluate("() => window.__mm.rivals()") == []
        assert not errors
        b.close()


def test_zero_rivals_leaves_race_unchanged(server):
    with sync_playwright() as p:
        b, page, errors = open_world(p, server)
        set_rivals(page, 0)
        start_trial(page)
        assert page.evaluate("() => window.__mm.rivals()") == []
        assert not page.is_visible("#racepos")
        page.evaluate("() => window.__mm.finishNow()")
        page.wait_for_selector("#overlay:not([hidden])", timeout=T)
        assert page.locator("#result ol").count() == 0
        assert not errors
        b.close()
```

`#pausemenu` is the pause dialog's main-menu button (`index.html:1196`). If it asks to confirm abandoning the race, click its confirm button too.

- [ ] **Step 2: Run** `python3 -m pytest tests/test_race_rivals.py -x -q` in the foreground (timeout ≥ 20 min) — Expected: PASS. A red rival-movement assertion after 3 attempts: stop and report the `rivalSim` output.
- [ ] **Step 3: Run the full node suite** `node --test tests/*.test.mjs` — Expected: PASS.
- [ ] **Step 4: Commit** `git add tests/test_race_rivals.py && git commit -m "test(race): computer opponents in the browser (#1105)"`

### Task 7: Manual playtest

**Files:** none (verification only)

- [ ] **Step 1:** `python3 -m http.server 8000`, open `http://localhost:8000/`, set 3 opponents on *easy*, race course 1. Checks: empty console; opponents start beside/behind, take at least two different lines, slow for bends, ram and get rammed without passing through the player; `Platz n/4` updates; the result lists 4 rows. On *easy* the playtester (driving normally) wins; on *hard* the opponents are clearly faster.
- [ ] **Step 2:** Record the outcome in the PR description under Testing.
