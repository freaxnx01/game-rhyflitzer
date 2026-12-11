# Super Cub on roads and motorways (#1868) Implementation Plan

**Goal:** The Super Cub lands on and takes off from every road (tolerance scales with width); buses, bridge parapets and street props damage it like the car.

**Architecture:** Pure rules in `plane.js` (`headTol`, `onRoad`, `planeHitBox`, `hitOutcome`, `hitDamage`), tested with `node --test`. `game.js` wires them into `stepPlaneMode` and gives the plane its own damage. One Playwright file checks a real motorway landing.

**Spec:** `docs/superpowers/specs/2026-12-11-plane-road-landing-design.md`

**Global constraints:** buildless, no new dependencies; run only `tests/plane.test.mjs` and `tests/test_plane_roads.py` (foreground, never in the background); commit and push before the Playwright run; CHANGELOG entry under `[Unreleased]`.

### Task 1: Road touchdown rules

**Files:** `plane.js`, `tests/plane.test.mjs`

- [ ] Write the failing tests (append to `tests/plane.test.mjs`, add the names to its import):

```js
const seg = (w, layer = 0) => ({ r: { pts: [[0, 0], [100, 0]], w, layer }, i: 0 });
test('headTol grows with the road width and is clamped', () => {
  close(headTol(4), 0.11, 1e-9);
  close(headTol(14), 0.26, 1e-9);
  assert.equal(headTol(0.3), ROAD_LAND.headMin);
  assert.equal(headTol(40), ROAD_LAND.headMax);
});
test('onRoad: on the pavement and aligned either way counts', () => {
  assert.ok(onRoad([seg(14)], 50, 6, 0.2));
  assert.ok(onRoad([seg(14)], 50, -6, Math.PI - 0.2));
  assert.equal(onRoad([seg(14)], 50, 8, 0), null);        // off the pavement
  assert.equal(onRoad([seg(14)], 50, 0, 0.4), null);      // too far off its direction
  assert.equal(onRoad([seg(5.5)], 50, 0, 0.2), null);     // a narrow road needs precision
  assert.ok(onRoad([seg(5.5)], 50, 2.5, 0.1));
  assert.equal(onRoad([seg(14, -1)], 50, 0, 0), null);    // a tunnel road never counts
  assert.equal(onRoad([], 50, 0, 0), null);
  assert.equal(onRoad([seg(14)], 120, 0, 0), null);       // past the segment's end
});
```

- [ ] Run `node --test tests/plane.test.mjs`: the new tests fail (`headTol` not exported).
- [ ] Implement in `plane.js` after `onStrip`:

```js
// #1868: every road is a strip; the wider it is, the more heading it forgives
export const ROAD_LAND = { headBase: 0.05, headPerM: 0.015, headMin: 0.08, headMax: 0.35, reach: 2 };
export const headTol = (w, cfg = ROAD_LAND) => clamp(cfg.headBase + cfg.headPerM * w, cfg.headMin, cfg.headMax);
// segs: road-grid entries { r: { pts, w, layer }, i }; the first one the plane's centre is on, aligned within headTol, else null
export function onRoad(segs, x, z, th, cfg = ROAD_LAND) {
  for (const sg of segs) {
    const { r, i } = sg;
    if (r.layer < 0) continue;
    const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], len = Math.hypot(bx - ax, bz - az);
    if (!len) continue;
    const ux = (bx - ax) / len, uz = (bz - az) / len, along = (x - ax) * ux + (z - az) * uz;
    if (along < 0 || along > len) continue;
    if (Math.abs(-(x - ax) * uz + (z - az) * ux) > r.w / 2) continue;
    if (Math.acos(Math.min(1, Math.abs(Math.cos(th) * ux + Math.sin(th) * uz))) <= headTol(r.w, cfg)) return sg;
  }
  return null;
}
```

- [ ] Run `node --test tests/plane.test.mjs`: all pass. Commit `feat(plane): judge a touchdown on any road by its width`.

### Task 2: Obstacle hits that damage

**Files:** `plane.js`, `tests/plane.test.mjs`

- [ ] Write the failing tests:

```js
test('planeHitBox: returns the box; bridge parapets are solid from y0 to y0 + railTop', () => {
  const box = { x: 0, z: 0, hw: 2, hd: 2, c: 1, s: 0, h: 30 };
  assert.equal(planeHitBox([box], 0, 0, 10), box);
  assert.equal(planeHitBox([box], 0, 0, 31), null);
  const rail = { ...box, h: 2, bridge: true, y0: 20 };
  assert.equal(planeHitBox([rail], 0, 0, 21), rail);
  assert.equal(planeHitBox([rail], 0, 0, 19), null);       // under the deck
  assert.equal(planeHitBox([rail], 0, 0, 20 + PLANE.railTop + 0.1), null);
  assert.equal(planeHitBox([{ ...box, bridge: true }], 0, 0, 10), null);   // no y0: ignored as before
});
test('hitOutcome: on the ground everything damages, in the air only road obstacles', () => {
  assert.equal(hitOutcome({}, true), 'damage');
  assert.equal(hitOutcome({ postauto: true }, false), 'damage');
  assert.equal(hitOutcome({ bridge: true }, false), 'damage');
  assert.equal(hitOutcome({ prop: true }, false), 'damage');
  assert.equal(hitOutcome({}, false), 'crash');
});
test('hitDamage: the car formula -- nothing at a walk, perHit at 25 m/s', () => {
  assert.equal(hitDamage(2), 0);
  close(hitDamage(25), 0.3, 1e-9);
});
```

- [ ] Run: fail. Implement in `plane.js` (import `impactStrength` from `./impact.js`, `impactDamage` from `./wreck.js`); add `mass: 1, railTop: 3, hitCooldown: 0.5` to `PLANE`; replace the body of `planeHits`:

```js
const solidAt = (o, y, cfg) => o.bridge ? o.y0 !== undefined && y >= o.y0 && y <= o.y0 + cfg.railTop : y < o.h;
export function planeHitBox(boxes, x, z, y, cfg = PLANE) {
  for (const o of boxes) {
    if (o.off || !solidAt(o, y, cfg)) continue;
    const dx = x - o.x, dz = z - o.z, lx = dx * o.c + dz * o.s, lz = -dx * o.s + dz * o.c;
    if (Math.abs(lx) <= o.hw + cfg.hitMargin && Math.abs(lz) <= o.hd + cfg.hitMargin) return o;
  }
  return null;
}
export const planeHits = (boxes, x, z, y, cfg = PLANE) => !!planeHitBox(boxes, x, z, y, cfg);
// #1868: what the car would take from it -- on the ground any hit, in the air the road's own obstacles; the rest is a crash
export const hitOutcome = (o, ground) => ground || o.postauto || o.bridge || o.prop ? 'damage' : 'crash';
export const hitDamage = (v, cfg = PLANE) => impactDamage(impactStrength(v), cfg.mass);
```

- [ ] Run `node --test tests/plane.test.mjs`: all pass, the existing `planeHits` test unchanged. Commit `feat(plane): obstacles on the road damage the plane`.

### Task 3: Wire it into the game

**Files:** `game.js`

- [ ] Import `ROAD_LAND, onRoad, planeHitBox, hitOutcome, hitDamage` at `game.js:17` (drop `planeHits` if unused; check for name collisions with existing top-level names first).
- [ ] `game.js:1253`: add `dmg: 0, hitT: 0` to `PLANE`. `planeToStand` (`game.js:8868`): reset `PLANE.dmg = 0; PLANE.hitT = 0;`.
- [ ] `game.js:2289`: tag the lamp/hydrant collider: `p.obb = OBB[OBB.length - 1]; p.obb.prop = true;`.
- [ ] `stepPlaneMode`: the touchdown uses `onStrip(s.x, s.z) || !!onRoad(WV.roadSegmentsNear(s.x, s.z, ROAD_LAND.reach), s.x, s.z, s.th)`. Replace the obstacle block with:

```js
  PLANE.hitT = Math.max(0, PLANE.hitT - dt);
  const hit = planeHitBox([...WV.collidersNear(s.x, s.z, PLANE_HIT_REACH), ...POSTAUTO.colliders], s.x, s.z, s.y);
  if (hit) {
    if (hitOutcome(hit, s.ground) === 'crash') { planeCrash(); return; }
    if (PLANE.hitT === 0) { const k = impactStrength(s.v); PLANE.dmg = Math.min(1, PLANE.dmg + hitDamage(s.v)); PLANE.hitT = PLANE_CFG.hitCooldown; if (k > 0) SFX.crash(k); }
    if (PLANE.dmg >= 1) { planeCrash(); return; }
    PLANE.st = { ...s, x: prev.x, z: prev.z, v: s.ground ? 0 : s.v / 2 };   // #1868: a road obstacle stops the roll, or halves the flight
  }
```

- [ ] `showDamage` (`game.js:9875`): `const pct = Math.round((PLANE.on ? PLANE.dmg : P.dmg) * 100);`.
- [ ] `window.__mm.plane()`: add `dmg: PLANE.dmg` to the returned object.
- [ ] Run `node --test tests/plane.test.mjs`. Commit `feat(plane): land on roads, own damage bar`.

### Task 4: Browser test on a real motorway

**Files:** `tests/test_plane_roads.py`

- [ ] Reuse the setup of `tests/test_plane.py` (`open_page`, `board`, the MMH route, `needs_world`). Pick from `data/world_hochrhein.json` the longest straight motorway segment (`cls == "motorway"`, not `bridge`, `layer == 0`) and a residential one (`w == 5.5`), both inside `BOUNDS`; take their midpoint and heading.
- [ ] Tests (each boards, then `window.__mm.planePose({x, z, th, agl: 3, v: 22, vy: -1})` and `window.__mm.planeSim(4)`):
  - `test_an_aligned_touchdown_on_the_motorway_lands`: `last == "landed"`, `crashes == 0`; then `planeSim(20, ["KeyW", "Space"])` leaves the ground (`ground` false).
  - `test_a_touchdown_across_the_motorway_crashes`: `th + 0.8`, `last == "crash"`.
  - `test_a_narrow_road_needs_the_centreline`: residential, 4 m to the side crashes; on the centreline lands.
  - `test_the_plane_starts_undamaged`: `plane()["dmg"] == 0` after boarding.
- [ ] Commit and push, then run in the foreground: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python3 -m pytest tests/test_plane_roads.py -x` (GPU browser via `PW_CDP_ENDPOINT` if set). Also run `tests/test_plane.py -k touchdown` to confirm the strip still behaves.

### Task 5: Changelog

**Files:** `CHANGELOG.md`

- [ ] Under `[Unreleased]` → `Added`, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:
  `` - `<ts>` The **Super Cub** lands and takes off on **every road**, a motorway easily, a narrow lane only on its centreline; buses, bridge rails and lamps **damage** it like the car. `` Commit `docs(changelog): plane on roads (#1868)`.
