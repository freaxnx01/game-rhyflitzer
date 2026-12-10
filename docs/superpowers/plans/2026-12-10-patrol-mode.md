# Patrol mode in the game (#1698) Implementation Plan

> **For agentic workers:** use superpowers:subagent-driven-development or superpowers:executing-plans, task by task.

**Goal:** `?patrol=1` drives the car in loops round the start, lists anomalies in a panel kept in `localStorage`, with copy/clear.

**Architecture:** Three pure, node-tested modules; `game.js` wires them onto the existing `autoStep`/`autoInputs`, `autoGraph` and #1248 probes (`rolesTopAt`, `roadProbes`).

**Tech Stack:** vanilla JS modules, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-10-patrol-mode-design.md`

## Global Constraints

- Buildless; no new packages. No new key binding (all letters are taken, `pause.js` owns P).
- Before each new import into `game.js`: `grep -nw '<name>' game.js` for every imported name — a collision kills the module and every browser test times out.
- Port from `poc/webgpu-zuerich/js/zuerich-patrol-*.js`; never import PoC files.
- Pure modules: no DOM, no three.js. Tests in `tests/<module>.test.mjs`, run `node --test tests/`.
- One targeted Playwright check, foreground, after commit+push.

---

### Task 1: `patrolroute.js` — params and loop route

**Files:** Create `patrolroute.js`, `tests/patrolroute.test.mjs`

**Interfaces:**
- `patrolParams(search) → { on, cx, cz, r }` (`patrol=1`, `pcx`, `pcz`, `pr`; bad/missing centre → null, bad r → 600)
- `patrolRoute(g, { cx, cz, r }) → { pts, cum, road, len, joints, ring, rings } | null` — `g` from `route.js buildGraph`

- [ ] Write the failing tests:

```js
import test from 'node:test'; import assert from 'node:assert/strict';
import { buildGraph } from '../route.js';
import { patrolParams, patrolRoute } from '../patrolroute.js';
const grid = () => { const roads = []; for (let i = -4; i <= 4; i++) { roads.push({ cls: 'residential', w: 6, pts: [[-400, i * 100], [400, i * 100]] }); roads.push({ cls: 'residential', w: 6, pts: [[i * 100, -400], [i * 100, 400]] }); } return roads; };
test('patrolParams_defaultsAndOverrides', () => {
  assert.deepEqual(patrolParams('?patrol=1'), { on: true, cx: null, cz: null, r: 600 });
  assert.deepEqual(patrolParams('?patrol=1&pcx=10&pcz=-5&pr=300'), { on: true, cx: 10, cz: -5, r: 300 });
  assert.equal(patrolParams('?pr=-3').r, 600); assert.equal(patrolParams('').on, false);
});
test('patrolRoute_gridLoops_coversRingsDeterministically', () => {
  const g = buildGraph(grid()), a = patrolRoute(g, { cx: 0, cz: 0, r: 300 }), b = patrolRoute(g, { cx: 0, cz: 0, r: 300 });
  assert.equal(a.rings, 3); assert.deepEqual(a.pts, b.pts);
  assert.equal(a.cum.length, a.pts.length); assert.equal(a.road.length, a.pts.length - 1); assert.equal(a.ring.length, a.pts.length);
  assert.ok(a.len > 2 * Math.PI * 300); assert.ok(Math.max(...a.pts.map(([x, z]) => Math.hypot(x, z))) <= 300 * 1.5);
});
test('patrolRoute_noRoadNearCentre_null', () => { assert.equal(patrolRoute(buildGraph(grid()), { cx: 5000, cz: 5000, r: 300 }), null); });
```

- [ ] Run `node --test tests/patrolroute.test.mjs` → fails (module missing).
- [ ] Implement: ring radii every 100 m up to `r` (last = `r`); per ring `max(6, ceil(2πR/80))` waypoints from due east, each `snapToGraph(g, x, z, max(30, 0.35R))`, skip null/repeat; chain `findRoute(g, current, [wp])`, skip a leg with `len > 2.5·straight + 120`; join legs: drop each leg's first point, offset `joints[].s` by the running length, recompute `cum` with `cumulative`, push `ring` per point. Start = `snapToGraph(g, cx, cz)`; null → return null.
- [ ] Tests pass; commit `feat(patrol): loop route on the road graph (#1698)`.

### Task 2: `patrolchecks.js` — checks, findings, scanner

**Files:** Create `patrolchecks.js`, `tests/patrolchecks.test.mjs`

**Interfaces:** `PATROL_LIMITS = { house: 0.5, water: 0.3, deck: 0.4, road: SCAN.tol, fall: 1, sunk: 0.25 }`, `PATROL_KINDS` (order: house, water, deck, road, fall, sunk, stuck), all returning a finding `{ kind, id, x, z, value }` or null:
- `checkHouse(b, terrainAt)` — base = min `terrainAt` over `b.ring`; low = min `terrainAt` along the 4 edges of `b.rect` (`[cx,cz,w,d,rot]`) every 1 m; value = base − low
- `checkWater(x, z, { terrainAt, waterAt, roadAt })` — `waterAt` null or `roadAt > -Infinity` → null; value = terrain − level
- `checkDeck(end)` — `{ id, x, z, drop }`
- `checkRoadProbe(p, roadAt, greenAt)` — via `scanProbes([p], …)`
- `checkCarBody({ x, z, y, th, pitch }, groundAt)` — corners ±2 m along `th`, ±0.9 m aside, y along body by `pitch`; value = max(ground − cornerY)
- `createFallWatch()` → `step({ x, z, y, air })` returns a `fall` finding on landing ≥ 1 m below take-off
- `stuckFinding({ x, z })`; `cellId(x, z)` (24 m) is the id for water/fall/sunk/stuck
- `createFindings(initial = [])` → `{ add(f) → bool (first per kind:id), list() newest first, counts() }`
- `createScanner(entries, radius)` → `near(x, z, visit)` calls `visit` once per entry ever within `radius` (32 m grid)

- [ ] Write failing tests, one fail + one clean case per check, e.g.:

```js
import test from 'node:test'; import assert from 'node:assert/strict';
import { checkHouse, checkCarBody, createFallWatch, createFindings, createScanner } from '../patrolchecks.js';
const house = { id: 7, rect: [0, 0, 10, 10, 0], ring: [[-3, -3], [3, -3], [3, 3], [-3, 3]] };
test('checkHouse_rectOverSlope_finding', () => {
  const f = checkHouse(house, (x) => (x < -4 ? -1 : 0)); assert.equal(f.kind, 'house'); assert.equal(f.value, 1);
  assert.equal(checkHouse(house, () => 0), null);
});
test('checkCarBody_noseInHill_sunk', () => {
  assert.equal(checkCarBody({ x: 0, z: 0, y: 0, th: 0, pitch: 0 }, (x) => (x > 1.5 ? 0.5 : 0)).kind, 'sunk');
  assert.equal(checkCarBody({ x: 0, z: 0, y: 0, th: 0, pitch: 0 }, () => 0), null);
});
test('fallWatch_dropOver1m_onLanding', () => {
  const w = createFallWatch(); assert.equal(w.step({ x: 0, z: 0, y: 5, air: true }), null);
  assert.equal(w.step({ x: 0, z: 0, y: 3, air: false }).kind, 'fall');
});
test('findings_onePerKindAndId_newestFirst', () => {
  const f = createFindings(); assert.ok(f.add({ kind: 'house', id: 1 })); assert.ok(!f.add({ kind: 'house', id: 1 }));
  f.add({ kind: 'deck', id: 2 }); assert.equal(f.list()[0].kind, 'deck'); assert.equal(f.counts().house, 1);
});
test('scanner_visitsEachEntryOnce', () => {
  const s = createScanner([{ x: 0, z: 0 }, { x: 500, z: 0 }], 60), seen = [];
  s.near(10, 0, (e) => seen.push(e.x)); s.near(10, 0, (e) => seen.push(e.x)); assert.deepEqual(seen, [0]);
});
```
  plus fail/clean cases for `checkWater`, `checkDeck`, `checkRoadProbe`.
- [ ] Run → fail; implement (port `createFindings`/`createScanner`/`createFallWatch` from the PoC); pass; commit `feat(patrol): anomaly checks (#1698)`.

### Task 3: `patrolreport.js` — storage and clipboard text

**Files:** Create `patrolreport.js`, `tests/patrolreport.test.mjs`

**Interfaces:** `PATROL_STORE = 'mm.patrolFindings'`, `PATROL_STORED_MAX = 500`, `findingLine(f, label)`, `findingsReport({ findings, labels, version, date, run })`, `storedFindings(findings) → string`, `restoredFindings(text) → array` (bad JSON/entries → `[]`/dropped). Port from `zuerich-patrol-report.js` without facade `mode`.

- [ ] Failing tests: line format `Haus schwebt · 0.8 m · x 12.0 z -40.5 · id 4711 @12.0,-40.5 id=4711 kind=house`; report header has version, centre, radius, counts and lists oldest first; store keeps the newest 500; restore of `'{'` and of `[{kind:1}]` gives `[]`.
- [ ] Implement; pass; commit `feat(patrol): findings report and storage (#1698)`.

### Task 4: Wire into `game.js`, panel, strings

**Files:** Modify `game.js` (imports `:69-70`, `autoInputs` `:5237`, hooks near `:5904`), `index.html` (panel markup + CSS), `strings.js` (en+de), `CHANGELOG.md`

- [ ] `grep -nw` every new imported name in `game.js` → no hits (rename on a hit, e.g. `cellId` → `patrolCell`).
- [ ] `const PATROL = { on: false, st: null, findings: createFindings(restore()), fall: null, scanners: null, t: 0, opts: null };`
- [ ] `startPatrol(opts)`: `autoGraph()`; centre defaults to `P.x/P.z`; `patrolRoute` null → toast `patrolNoRoute`; else `PATROL.st = { route, s: 0, signals: routeSignals(route), stuckT: 0 }`, build scanners (houses from `L.buildings` without landmark replacements, water 6 m grid samples inside `waterPolys`, deck ends from the `deckEndDiscDrops` logic, `roadProbes(ROADS)`), `rolesTopAt` for road/green once. 
- [ ] `autoInputs`: when `PATROL.on`, run `autoStep(PATROL.st, car, dt)`; `stuck` → add `stuckFinding`, place car 10 m ahead (`pointAt(route.pts, route.cum, s+10)`, heading along route, velocity 0), `stuckT = 0`; `off-route` → place at `st.s`; `arrived` → `stopPatrol('done')`.
- [ ] Take-over keys stop the patrol in the keydown handler (beside the `AUTOP.on` branch).
- [ ] `stepPatrol(dt)` from the main loop: every 0.25 s run scanners within 60 m and the car checks (`groundH`, fall watch on `P.y` vs ground); a new finding → `renderPatrol()` + `localStorage` write (try/catch).
- [ ] Panel `#patrol` top right: progress, counters, list (max 50 rows shown), buttons copy (`navigator.clipboard.writeText(findingsReport(…))` as `copyDebug` `game.js:9388` does, toast), clear (confirm), end. Strings (kinds, buttons, `patrolNoRoute`, `patrolDone`) in en and de.
- [ ] `?patrol=1` read with `patrolParams(location.search)` once the world is ready (`__mm.sim` set).
- [ ] `window.__mm.patrol = { get running(), get progress(), get findings(), get counts(), start, stop, report, copy, clear }`.
- [ ] `node --test tests/` green; commit; push the branch.
- [ ] One Playwright check (foreground, new `tests/test_patrol_mode.py`): load `?patrol=1&pr=200`, wait for `__mm.patrol.running`, `__mm.autoSim`-style stepping 30 s, assert progress > 0 and `report()` starts with the header; reload → findings restored.
- [ ] CHANGELOG (stamp `TZ=Europe/Zurich date '+%F %H:%M'`): `` `<stamp>` Add `?patrol=1`: the car **patrols** the roads on its own and lists what looks wrong. ``; commit `feat(patrol): patrol mode with findings panel (#1698)`.
