# Sissle Boat Mode Implementation Plan (#1926)

> **For agentic workers:** Implement task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A start-screen mode "Boat ride" that puts the player in a motorboat on the Sissle at Eiken. The current carries the boat downstream, and reaching the Rhine ends the ride with a time, a bank-bump count and a best time.

**Architecture:** Pure rules in a new `boat.js` (course built from `L.streams`, boat state in course coordinates `s`/`d`/`psi`/`v`, so the boat cannot leave the water and passes under every bridge by construction). A new `boatmesh.js` builds the hull. `game.js` wires it like the Super Cub (`PLANE` / `stepPlaneMode` / `syncPlaneP` / `planeCamera`). `startscreen.js` gets the mode, `index.html` the button, `strings.js` the en/de text.

**Tech Stack:** Vanilla ES modules, three.js (already vendored), `node --test`, Playwright (Python) for the browser test.

**Spec:** `docs/superpowers/specs/2026-12-13-sissle-boat-mode-design.md`

## Global Constraints

- World access goes through `WV` only (`AGENT-NOTES.md`, #1802). `boat.js` takes `heightAt` as a parameter. `game.js` passes `WV.heightAt`. Never name `terrainH`, `streamH` or `STREAM_GRID` outside the world build region. `tests/worldaccess.test.mjs` must stay green.
- `tests/test_world_fingerprint.py` must stay green **without re-recording**. The boat adds nothing to the world build.
- No new packages, no bundler. Game code goes in `game.js`, not `index.html` (#631).
- Run Playwright in the **foreground**. Commit and push the branch before starting browser verification.
- CHANGELOG entries are hand-written for the player, with a timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`.

## File Structure

| File | Change |
|---|---|
| `boat.js` | new: `BOAT`, `sissleCourse`, `courseHeights`, `courseAt`, `startS`, `boatStart`, `boatInput`, `stepBoat`, `boatPose`, `boatResult` |
| `tests/boat.test.mjs` | new: node tests for `boat.js` |
| `startscreen.js` | `'boat'` in `MODES`, the viewpoints gate, never restored, `modeTextKey` |
| `tests/startscreen.test.mjs` | `MODES` order, `?mode=boat`, `lastModeFrom` |
| `strings.js` | en + de: `boat`, `modeBoat`, `boatIntro`, `boatFinishedText`, `boatStart` |
| `index.html` | `#boatbtn` after `#futurebtn` |
| `boatmesh.js` | new: `buildBoat()` |
| `game.js` | `BOAT` state, course build, start/step/camera/finish/reset, the button, debug hooks |
| `tests/test_boat_mode.py` | new: Playwright end-to-end |
| `CHANGELOG.md` | `[Unreleased]` entry |

---

### Task 1: Pure boat rules (`boat.js`)

**Files:** `boat.js`, `tests/boat.test.mjs`

- [ ] **Step 1: Write the failing test**

Create `tests/boat.test.mjs`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOAT, sissleCourse, courseHeights, courseAt, startS, boatStart, boatInput, stepBoat, boatPose, boatResult } from '../boat.js';

const close = (a, b, eps, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} vs ${b}`);
// two Sissle pieces, the second stored upstream-first (reversed), a 10 m culvert gap between them, and a stranger
const STREAMS = [
  { name: 'Sissle', w: 12, pts: [[0, 0], [50, 0], [100, 0]] },
  { name: 'Bach', w: 3, pts: [[0, 50], [10, 50]] },
  { name: 'Sissle', w: 12, pts: [[200, 0], [110, 0]] },
];
const MOUTH = [300, 0];
const flat = (course) => courseHeights(course, () => 0);
const run = (st, input, course, secs) => { for (let i = 0; i < Math.round(secs * 60); i++) st = stepBoat(st, input, course, 1 / 60); return st; };
const IDLE = { throttle: 0, steer: 0 };

test('BOAT: the agreed constants (#1926 spec)', () => {
  assert.deepEqual(BOAT, { current: 1.5, accel: 3, vMax: 9, vBack: -2, drag: 0.4, brake: 4, turnRate: 1.2, psiMax: 1.3,
    halfBeam: 1.0, bankLoss: 0.5, bumpCooldown: 0.6, draft: 0.15, finishBand: 8, gapLift: 0.02 });
});

test('sissleCourse_segmentsOutOfOrder_chainsThemDownstreamToTheMouth', () => {
  const c = sissleCourse(STREAMS, MOUTH);
  assert.deepEqual(c.pts, [[0, 0], [50, 0], [100, 0], [110, 0], [200, 0]]);
  assert.deepEqual(c.cum, [0, 50, 100, 110, 200]);
  assert.equal(c.length, 200);
  assert.equal(c.hw, 6);
  assert.deepEqual(c.gaps, [[100, 110]]);
});

test('sissleCourse_mouthAtTheOtherEnd_reversesTheCourse', () => {
  const c = sissleCourse(STREAMS, [-50, 0]);
  assert.deepEqual(c.pts[0], [200, 0]);
  assert.deepEqual(c.pts[c.pts.length - 1], [0, 0]);
  assert.deepEqual(c.gaps, [[90, 100]]);
});

test('sissleCourse_noSissle_returnsNull', () => {
  assert.equal(sissleCourse([{ name: 'Bach', w: 3, pts: [[0, 0], [1, 0]] }], MOUTH), null);
});

test('courseHeights_culvertGap_runsStraightBetweenTheStreamEnds', () => {
  const embankment = (x) => (x > 100 && x < 110 ? 99 : x / 100);
  const c = courseHeights(sissleCourse(STREAMS, MOUTH), (x) => embankment(x));
  close(courseAt(c, 105).y, (1.0 + 1.1) / 2 + BOAT.gapLift, 1e-9, 'mid-culvert height');
  close(courseAt(c, 0).y, 0 + BOAT.gapLift, 1e-9);
});

test('courseAt_outsideTheCourse_clampsToItsEnds', () => {
  const c = flat(sissleCourse(STREAMS, MOUTH));
  assert.deepEqual([courseAt(c, -10).x, courseAt(c, -10).z], [0, 0]);
  assert.deepEqual([courseAt(c, 999).x, courseAt(c, 999).z], [200, 0]);
  const p = courseAt(c, 25);
  assert.deepEqual([p.x, p.z, p.tx, p.tz], [25, 0, 1, 0]);
});

test('startS_pointBesideTheCourse_isItsProjection', () => {
  const c = flat(sissleCourse(STREAMS, MOUTH));
  close(startS(c, [50, 30]), 50, 1e-9);
  close(startS(c, [150, -20]), 150, 1e-9);
});

test('boatInput_keys_mapToThrottleAndSteer', () => {
  assert.deepEqual(boatInput({}), { throttle: 0, steer: 0 });
  assert.deepEqual(boatInput({ KeyW: true, KeyD: true }), { throttle: 1, steer: 1 });
  assert.deepEqual(boatInput({ ArrowDown: true, ArrowLeft: true }), { throttle: -1, steer: -1 });
});

test('stepBoat_noInput_theCurrentCarriesTheBoat', () => {
  const c = flat(sissleCourse(STREAMS, MOUTH));
  const st = run(boatStart(c, [0, 0]), IDLE, c, 10);
  close(st.s, 15, 1e-6, 's after 10 s');
  assert.equal(st.d, 0);
  close(st.t, 10, 1e-6);
});

test('stepBoat_fullThrottle_reachesTopSpeed', () => {
  const c = flat(sissleCourse(STREAMS, MOUTH));
  const st = run(boatStart(c, [0, 0]), { throttle: 1, steer: 0 }, c, 4);
  close(st.v, BOAT.vMax, 1e-9);
});

test('stepBoat_steeringIntoTheBank_staysInTheChannelAndCountsABump', () => {
  const c = flat(sissleCourse(STREAMS, MOUTH));
  const st = run(boatStart(c, [0, 0]), { throttle: 1, steer: 1 }, c, 5);
  assert.ok(Math.abs(st.d) <= c.hw - BOAT.halfBeam + 1e-9, `d ${st.d}`);
  assert.ok(st.bumps >= 1, `bumps ${st.bumps}`);
});

test('stepBoat_twoHitsWithinTheCooldown_countOnce', () => {
  const c = flat(sissleCourse(STREAMS, MOUTH));
  const atBank = { ...boatStart(c, [0, 0]), d: c.hw - BOAT.halfBeam, psi: 1, v: 5 };
  const once = stepBoat(atBank, { throttle: 1, steer: 1 }, c, 1 / 60);
  assert.equal(once.bumps, 1);
  close(once.v, 5 * BOAT.bankLoss, 0.2);
  const twice = stepBoat(once, { throttle: 1, steer: 1 }, c, 1 / 60);
  assert.equal(twice.bumps, 1);
});

test('stepBoat_reverseAtTheStart_neverGoesUpstreamPastTheCourse', () => {
  const c = flat(sissleCourse(STREAMS, MOUTH));
  const st = run(boatStart(c, [0, 0]), { throttle: -1, steer: 0 }, c, 5);
  assert.equal(st.s, 0);
});

test('stepBoat_nearTheMouth_finishes', () => {
  const c = flat(sissleCourse(STREAMS, MOUTH));
  const near = { ...boatStart(c, [0, 0]), s: c.length - BOAT.finishBand - 1 };
  assert.equal(near.finished, false);
  assert.equal(run(near, IDLE, c, 1).finished, true);
});

test('boatPose_offsetRightOfAnEastwardCourse_isSouth', () => {
  const c = courseHeights(sissleCourse(STREAMS, MOUTH), () => 2);
  const p = boatPose({ ...boatStart(c, [0, 0]), s: 20, d: 2, psi: 0.3 }, c);
  close(p.x, 20, 1e-9); close(p.z, 2, 1e-9);
  close(p.y, 2 + BOAT.gapLift + BOAT.draft, 1e-9);
  close(p.th, 0.3, 1e-9);
});

test('boatResult_fasterThanTheBest_isARecord', () => {
  assert.deepEqual(boatResult({ t: 300, bumps: 2 }, 320), { t: 300, bumps: 2, best: 300, record: true });
  assert.deepEqual(boatResult({ t: 330, bumps: 0 }, 320), { t: 330, bumps: 0, best: 320, record: false });
  assert.deepEqual(boatResult({ t: 330, bumps: 0 }, null), { t: 330, bumps: 0, best: 330, record: true });
});
```

- [ ] **Step 2: Run the test and see it fail**

Run: `node --test tests/boat.test.mjs`
Expected: FAIL, `Cannot find module '../boat.js'`.

- [ ] **Step 3: Write the implementation**

Create `boat.js`:

```js
// #1926: the Sissle boat ride -- the course and the boat's rules, pure (no three.js, no DOM), tested with `node --test tests/boat.test.mjs`.
// Units m, m/s, rad. Same frame as the car: x east, z south, th = heading (0 = +x; steering right makes it grow).
// The boat lives in course coordinates: s along the Sissle's centre line, d across it (+ = right of downstream), psi its
// heading relative to the course. So it cannot leave the water, and it passes under every bridge by construction.
// Spec: docs/superpowers/specs/2026-12-13-sissle-boat-mode-design.md
export const BOAT = { current: 1.5, accel: 3, vMax: 9, vBack: -2, drag: 0.4, brake: 4, turnRate: 1.2, psiMax: 1.3,
  halfBeam: 1.0, bankLoss: 0.5, bumpCooldown: 0.6, draft: 0.15, finishBand: 8, gapLift: 0.02 };

const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const held = (keys, codes) => codes.some(c => keys[c]);
const axis = (plus, minus) => (plus ? 1 : 0) - (minus ? 1 : 0);
const last = (list) => list[list.length - 1];

// the best way to attach `pts` to the chain: at its tail or its head, reversed or not
function bestJoin(chain, rest) {
  const head = chain[0][0], tail = last(last(chain));
  let best = null;
  rest.forEach((pts, i) => {
    for (const [atTail, rev, end] of [[true, false, pts[0]], [true, true, last(pts)], [false, false, last(pts)], [false, true, pts[0]]]) {
      const gap = dist(atTail ? tail : head, end);
      if (!best || gap < best.gap) best = { i, atTail, rev, gap };
    }
  });
  return best;
}

function chainSegments(segments) {
  const rest = segments.map(s => s.pts.map(p => [p[0], p[1]])), chain = [rest.shift()];
  while (rest.length) {
    const join = bestJoin(chain, rest), pts = rest.splice(join.i, 1)[0];
    if (join.rev) pts.reverse();
    if (join.atTail) chain.push(pts); else chain.unshift(pts);
  }
  return chain;
}

/** The Sissle as one course from upstream to the mouth nearest `mouthHint` ([x, z]); null without a Sissle. */
export function sissleCourse(streams, mouthHint) {
  const segments = streams.filter(s => s.name === 'Sissle' && s.pts.length >= 2);
  if (!segments.length) return null;
  let chain = chainSegments(segments);
  if (dist(chain[0][0], mouthHint) < dist(last(last(chain)), mouthHint)) chain = chain.reverse().map(pts => pts.slice().reverse());
  const pts = [], cum = [], gaps = [];
  for (const seg of chain) seg.forEach((p, k) => {
    if (!pts.length) { pts.push(p); cum.push(0); return; }
    const step = dist(last(pts), p);
    if (step === 0) return;
    const s0 = last(cum);
    pts.push(p); cum.push(s0 + step);
    if (k === 0) gaps.push([s0, s0 + step]);   // the straight join between two stream pieces: a culvert
  });
  return { pts, cum, gaps, hw: Math.min(...segments.map(s => s.w)) / 2, length: last(cum) };
}

/** The course with `ys`: the water height at each stream point. A culvert gap has no points, so it runs straight. */
export function courseHeights(course, heightAt) {
  return { ...course, ys: course.pts.map(([x, z]) => heightAt(x, z) + BOAT.gapLift) };
}

function segmentAt(cum, s) {
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= s) lo = mid; else hi = mid; }
  return lo;
}

/** Position, unit tangent and water height at arc length s (clamped to the course). */
export function courseAt(course, s) {
  const { pts, cum, ys } = course, at = clamp(s, 0, course.length), i = segmentAt(cum, at);
  const a = pts[i], b = pts[i + 1], len = cum[i + 1] - cum[i], f = (at - cum[i]) / len;
  const y = ys ? ys[i] + (ys[i + 1] - ys[i]) * f : 0;
  return { x: a[0] + (b[0] - a[0]) * f, z: a[1] + (b[1] - a[1]) * f, tx: (b[0] - a[0]) / len, tz: (b[1] - a[1]) / len, y };
}

/** The arc length of the course point nearest `point` ([x, z]). */
export function startS(course, point) {
  const { pts, cum } = course;
  let best = Infinity, bestS = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], len = cum[i + 1] - cum[i];
    const t = clamp(((point[0] - ax) * (bx - ax) + (point[1] - az) * (bz - az)) / (len * len), 0, 1);
    const gap = Math.hypot(ax + (bx - ax) * t - point[0], az + (bz - az) * t - point[1]);
    if (gap < best) { best = gap; bestS = cum[i] + t * len; }
  }
  return bestS;
}

/** A fresh boat on the centre line at the course point nearest `point`, facing downstream. */
export function boatStart(course, point) {
  return { s: startS(course, point), d: 0, psi: 0, v: 0, t: 0, bumps: 0, bumpT: 0, finished: false };
}

export function boatInput(keys) {
  return {
    throttle: axis(held(keys, ['KeyW', 'ArrowUp']), held(keys, ['KeyS', 'ArrowDown'])),
    steer: axis(held(keys, ['KeyD', 'ArrowRight']), held(keys, ['KeyA', 'ArrowLeft'])),
  };
}

function nextSpeed(v, throttle, dt) {
  if (throttle > 0) return Math.min(BOAT.vMax, v + BOAT.accel * dt);
  if (throttle < 0) return Math.max(BOAT.vBack, v - BOAT.brake * dt);
  return v * Math.max(0, 1 - BOAT.drag * dt);
}

/** One fixed step: speed, heading, the current, the bank. Returns a new state. */
export function stepBoat(st, input, course, dt) {
  const v = nextSpeed(st.v, input.throttle, dt);
  const grip = Math.min(1, (Math.abs(v) + BOAT.current) / 3);
  const psi = clamp(st.psi + input.steer * BOAT.turnRate * grip * dt, -BOAT.psiMax, BOAT.psiMax);
  const s = clamp(st.s + (BOAT.current + v * Math.cos(psi)) * dt, 0, course.length);
  const lim = course.hw - BOAT.halfBeam, rawD = st.d + v * Math.sin(psi) * dt, hit = Math.abs(rawD) > lim;
  const cooling = Math.max(0, st.bumpT - dt), counts = hit && cooling === 0;
  return { ...st, s, v: hit ? v * BOAT.bankLoss : v, psi: hit ? psi * 0.5 : psi, d: clamp(rawD, -lim, lim), t: st.t + dt,
    bumps: st.bumps + (counts ? 1 : 0), bumpT: counts ? BOAT.bumpCooldown : cooling, finished: s >= course.length - BOAT.finishBand };
}

/** World pose of the boat: x, z, the hull's y (water + draft), heading th. */
export function boatPose(st, course) {
  const c = courseAt(course, st.s);
  return { x: c.x - c.tz * st.d, z: c.z + c.tx * st.d, y: c.y + BOAT.draft, th: Math.atan2(c.tz, c.tx) + st.psi };
}

/** The ride's result against the stored best time (null / undefined = none yet). */
export function boatResult(st, best) {
  const previous = Number.isFinite(best) ? best : Infinity;
  return { t: st.t, bumps: st.bumps, best: Math.min(previous, st.t), record: st.t < previous };
}
```

- [ ] **Step 4: Run the test and see it pass**

Run: `node --test tests/boat.test.mjs`
Expected: all tests PASS. If one fails, fix `boat.js`, never the test.

- [ ] **Step 5: Commit**

```bash
git add boat.js tests/boat.test.mjs
git commit -m "feat(boat): pure Sissle course and boat rules (#1926)"
```

---

### Task 2: The mode on the start screen (`startscreen.js`)

**Files:** `startscreen.js`, `tests/startscreen.test.mjs`

- [ ] **Step 1: Write the failing test**

In `tests/startscreen.test.mjs`, change the `MODES` order test (a deliberate spec change for the new mode) to:

```js
test('MODES are cruise, the three race modes, the viewpoint hunt, the tutorial, the future tour and the boat ride in bar order', () => {
  assert.deepEqual(MODES, ['cruise', 'trial', 'blitz', 'hunt', 'view', 'tutorial', 'future', 'boat']);
});
```

Add:

```js
test('startModeFrom_modeBoat_onlyWhereTheWorldHasViewpoints', () => {
  assert.equal(startModeFrom('?mode=boat', false, true), 'boat');
  assert.equal(startModeFrom('?mode=boat', false, false), 'cruise');
  assert.equal(startModeFrom('?mode=boat', true, true), 'cruise');
});

test('lastModeFrom_boat_isNeverRestored', () => {
  assert.equal(lastModeFrom('boat', false, true), 'cruise');
});

test('modeTextKey_boat_isTheBoatIntro', () => {
  assert.equal(modeTextKey('boat', {}), 'boatIntro');
});
```

- [ ] **Step 2: Run the test and see it fail**

Run: `node --test tests/startscreen.test.mjs`
Expected: FAIL on the `MODES` order and the three new tests.

- [ ] **Step 3: Write the implementation**

In `startscreen.js`:

```js
export const MODES = ['cruise', 'trial', 'blitz', 'hunt', 'view', 'tutorial', 'future', 'boat'];
```

Add `'boat'` to `NEEDS_VIEWPOINTS` (comment: `#1926: the Sissle boat ride is Hochrhein's own, so it rides the same gate`) and to `NEVER_RESTORED`. In `modeTextKey`, add `if (mode === 'boat') return 'boatIntro';` next to the `future` line.

- [ ] **Step 4: Run the tests and see them pass**

Run: `node --test tests/startscreen.test.mjs tests/analytics.test.mjs`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add startscreen.js tests/startscreen.test.mjs
git commit -m "feat(boat): boat ride mode on the start screen (#1926)"
```

---

### Task 3: Strings and the button

**Files:** `strings.js`, `index.html`

- [ ] **Step 1: Add the English strings** (next to the `future` / `futureIntro` / `modeFuture` keys, around `strings.js:244`):

```js
  boat: 'Boat ride',
  modeBoat: (r) => `Sissle boat ride · ${r}`,
  boatIntro: 'Start on the Sissle at Eiken and ride the current down to the Rhine, under the bridges and through the culverts. W runs the motor, S brakes, A and D steer, R starts the ride again. Mind the banks.',
  boatStart: 'Cast off! Down the Sissle to the Rhine',
  boatFinishedText: (t, bumps, best, record) => `You reached the Rhine in ${t}, ${bumps === 1 ? '1 bump' : `${bumps} bumps`} against the bank. ${record ? 'New best time!' : `Best: ${best}.`}`,
```

- [ ] **Step 2: Add the German strings** (next to the German `futureIntro`, around `strings.js:1333`):

```js
  boat: 'Bootsfahrt',
  modeBoat: (r) => `Bootsfahrt auf der Sissle · ${r}`,
  boatIntro: 'Start auf der Sissle bei Eiken: Lass Dich von der Strömung bis zum Rhein tragen, unter den Brücken und durch die Durchlässe. W gibt Gas, S bremst, A und D lenken, R startet die Fahrt neu. Pass auf die Ufer auf.',
  boatStart: 'Leinen los! Die Sissle hinunter bis zum Rhein',
  boatFinishedText: (t, bumps, best, record) => `Du hast den Rhein in ${t} erreicht, ${bumps === 1 ? '1 Mal' : `${bumps} Mal`} am Ufer angestossen. ${record ? 'Neue Bestzeit!' : `Bestzeit: ${best}.`}`,
```

- [ ] **Step 3: Add the button** in `index.html` right after line 813 (`#futurebtn`):

```html
        <button id="boatbtn" class="btn" type="button" disabled data-i18n="boat">Boat ride</button>
```

- [ ] **Step 4: Run the string tests**

Run: `node --test tests/*.test.mjs`
Expected: PASS. A strings parity test, if one exists, sees both languages carry the new keys.

- [ ] **Step 5: Commit**

```bash
git add strings.js index.html
git commit -m "feat(boat): boat ride strings and start button (#1926)"
```

---

### Task 4: The boat model (`boatmesh.js`)

**Files:** `boatmesh.js`

- [ ] **Step 1: Write `boatmesh.js`**

```js
// #1926: the Sissle boat -- a small aluminium jon boat with an outboard and a seated figure, from plain primitives.
// Origin at the waterline mid-hull, bow along +x (the game turns it with rotation.y = -th, like the plane).
import * as THREE from 'three';

const ALU = new THREE.MeshStandardMaterial({ color: 0xa9b2b8, metalness: 0.6, roughness: 0.45 });
const PAINT = new THREE.MeshStandardMaterial({ color: 0x2f6a4a, roughness: 0.7 });
const DARK = new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.6 });
const JACKET = new THREE.MeshStandardMaterial({ color: 0xe2572b, roughness: 0.8 });
const SKIN = new THREE.MeshStandardMaterial({ color: 0xe0b48f, roughness: 0.8 });

function box(w, h, d, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z); m.castShadow = true;
  return m;
}

function hull(g) {
  g.add(box(4.2, 0.08, 1.7, ALU, 0, -0.1, 0));                       // flat bottom
  for (const s of [-1, 1]) g.add(box(4.2, 0.5, 0.06, PAINT, 0, 0.15, s * 0.85));   // sides
  g.add(box(0.06, 0.5, 1.7, ALU, -2.1, 0.15, 0));                    // square transom
  const bow = box(0.9, 0.08, 1.7, ALU, 2.45, 0.05, 0); bow.rotation.z = 0.35; g.add(bow);   // raked bow plate
  g.add(box(0.3, 0.06, 1.6, ALU, 0.6, 0.3, 0));                      // front bench
  g.add(box(0.3, 0.06, 1.6, ALU, -1.4, 0.3, 0));                     // rear bench
}

function outboard(g) {
  g.add(box(0.45, 0.45, 0.35, DARK, -2.3, 0.55, 0));                 // cowling
  g.add(box(0.12, 0.6, 0.12, DARK, -2.3, 0.05, 0));                  // leg into the water
}

function figure(g) {
  g.add(box(0.4, 0.55, 0.45, JACKET, -1.4, 0.65, 0));                // torso, life jacket
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 8), SKIN);
  head.position.set(-1.4, 1.08, 0); g.add(head);
  g.add(box(0.5, 0.06, 0.06, DARK, -1.85, 0.7, 0));                  // the tiller arm
}

/** The boat as a hidden group; the game positions it every frame. */
export function buildBoat() {
  const g = new THREE.Group();
  hull(g); outboard(g); figure(g);
  g.visible = false;
  return g;
}
```

Check the import path of three.js against `planemesh.js` (the importmap name) and use the same.

- [ ] **Step 2: Syntax check**

Run: `node --check boatmesh.js`
Expected: no output.

- [ ] **Step 3: Commit**

```bash
git add boatmesh.js
git commit -m "feat(boat): jon boat model (#1926)"
```

---

### Task 5: Wire the ride into the game (`game.js`)

**Files:** `game.js`

Follow the Super Cub's wiring as the template: `PLANE` (`game.js:1262`), `syncPlaneP`/`boardPlane`/`endPlane` (`game.js:8923-8948`), `stepPlaneMode` (`game.js:8960`), `planeCamera` (`game.js:6679`), the hooks `__mm.plane`/`__mm.planeSim` (`game.js:8999-9009`). Line numbers are as of commit `e6b3b67b`. Search by name if they moved.

- [ ] **Step 1: Imports** (next to the plane imports at the top):

```js
import { BOAT as BOAT_CFG, sissleCourse, courseHeights, courseAt, boatStart, boatInput, stepBoat, boatPose, boatResult } from './boat.js';   // #1926: the Sissle boat ride -- pure rules
import { buildBoat } from './boatmesh.js';   // #1926
```

Also import `VILLAGES` from `world.js` if `game.js` does not already import it (check first).

- [ ] **Step 2: The course and the state.** After the world is built and `L` / `WV` exist (next to where `PLANE_ON` is set, `game.js:1260`, or later if `WV` is not ready there), add:

```js
// #1926: the Sissle from upstream to its mouth at Sisseln, water heights from the drawn terrain; null outside Hochrhein
const village = (t) => VILLAGES.find(v => v.t === t);
const BOAT_COURSE = REGION.id === 'hochrhein' && !REGION.generated && L
  ? (() => { const c = sissleCourse(L.streams, [village('SISSELN').x, village('SISSELN').z]); return c && courseHeights(c, WV.heightAt); })()
  : null;
const BOAT_ON = !!BOAT_COURSE;
const BOAT_EIKEN = [village('EIKEN').x, village('EIKEN').z];
const BOAT_BEST_KEY = 'mm.best.boat';
const BOAT = { on: false, st: null, car: null, group: null, cam: null };   // st = the boat state (boat.js) while riding, car = the parked car's pose
```

- [ ] **Step 3: Build the mesh with the world.** Where `if (PLANE_ON) buildPlane();` runs (`game.js:2926`), add `if (BOAT_ON) scene.add(BOAT.group = buildBoat());`.

- [ ] **Step 4: Start, sync, end.** Add next to the plane functions:

```js
function drawBoat(p) { BOAT.group.position.set(p.x, p.y, p.z); BOAT.group.rotation.set(0, -p.th, 0); }
function syncBoatP() { const p = boatPose(BOAT.st, BOAT_COURSE), v = BOAT_CFG.current + BOAT.st.v; P.x = p.x; P.z = p.z; P.y = p.y; P.th = p.th; P.vx = Math.cos(p.th) * v; P.vz = Math.sin(p.th) * v; P.vy = 0; P.splash = 0; drawBoat(p); }
function boatToStart() { BOAT.st = boatStart(BOAT_COURSE, BOAT_EIKEN); BOAT.cam = null; R.t = 0; syncBoatP(); }
function startBoat() {
  if (!BOAT_ON) return;
  BOAT.car = { x: P.x, z: P.z, y: P.y, th: P.th }; BOAT.on = true; BOAT.group.visible = true;
  stopAuto('reset'); boatToStart(); R.state = 'racing'; toast(tr('boatStart'), TOAST_S.event);
}
// leaving to the start screen or a finished ride: the boat out of sight, the car back where it was
function endBoat() {
  if (!BOAT.on) return;
  BOAT.on = false; BOAT.group.visible = false; BOAT.cam = null;
  const c = BOAT.car; BOAT.car = null;
  if (c) { P.x = c.x; P.z = c.z; P.y = c.y; P.th = c.th; } P.vx = P.vz = P.vy = 0;
}
function readBoatBest() { try { const v = parseFloat(localStorage.getItem(BOAT_BEST_KEY)); return Number.isFinite(v) ? v : null; } catch (e) { return null; } }
function finishBoat() {
  const res = boatResult(BOAT.st, readBoatBest());
  try { localStorage.setItem(BOAT_BEST_KEY, String(res.best)); } catch (e) { }
  R.state = 'finished'; SFX.finish(); trackModeEnd('finished'); R.last = { mode: 'boat', t: res.t, bumps: res.bumps, best: res.best, record: res.record };
  endBoat(); $('result').hidden = false; renderOverlay(); $('overlay').hidden = false; $('boatbtn').focus();
}
function stepBoatMode(dt) {
  const before = BOAT.st.bumps;
  BOAT.st = stepBoat(BOAT.st, boatInput(keys), BOAT_COURSE, dt);
  if (BOAT.st.bumps > before) SFX.crash?.();
  syncBoatP();
  if (BOAT.st.finished) finishBoat();
}
```

Use `R.t` the same way the other modes do: if `stepRace(dt)` already advances `R.t` while `R.state === 'racing'`, do not advance it again. Otherwise set `R.t = BOAT.st.t` in `stepBoatMode`. If `SFX.crash` is too loud for a bank bump, use the knock sound the props use.

- [ ] **Step 5: Hook into the loop, camera, car visibility, shadow, keys.**
  - Main loop (`game.js:10305`): `... else if (PLANE.on) stepPlaneMode(dt); else if (BOAT.on) stepBoatMode(dt); else if (FLY.on) ...`
  - `stepCamera` (`game.js:6741`): `... else if (PLANE.on) planeCamera(dt, s, snap); else if (BOAT.on) boatCamera(dt, snap); ...` with:

    ```js
    // #1926: behind and above the boat, looking at the bow, smoothed like the plane's chase view
    function boatCamera(dt, snap) {
      const p = boatPose(BOAT.st, BOAT_COURSE), back = 8, up = 3, k = snap || !BOAT.cam ? 1 : Math.min(1, dt * 3);
      const want = new THREE.Vector3(p.x - Math.cos(p.th) * back, p.y + up, p.z - Math.sin(p.th) * back);
      BOAT.cam = BOAT.cam ? BOAT.cam.lerp(want, k) : want;
      camera.position.copy(BOAT.cam); camera.lookAt(p.x + Math.cos(p.th) * 4, p.y + 0.8, p.z + Math.sin(p.th) * 4);
    }
    ```
  - Car visibility (`game.js:6734`): the car is hidden while `BOAT.on` (it is parked away from the boat). Prepend `!BOAT.on && (...)` to the existing expression.
  - `drawShadow` (`game.js:3905`): add `&& !BOAT.on` next to `!PLANE.on`.
  - Keydown (`game.js:4727`): in boat mode, R calls `boatToStart()` instead of `resetCar()`. E, F (fly), U (pontoon), O, I and J do nothing while `BOAT.on`. Put one guard before the car keys, like the plane's `if (PLANE.on) { ... }` block: `if (BOAT.on && ['KeyR', 'KeyE', 'KeyF', 'KeyU', 'KeyJ', 'KeyO', 'KeyI'].includes(e.code)) { e.preventDefault(); if (e.code === 'KeyR') boatToStart(); return; }`. Esc and pause keep working.

- [ ] **Step 6: The mode.**
  - `startRace` (`game.js:6872`): at its end, `if (mode === 'boat') startBoat();`. At its start, call `endBoat()` so a restart from any mode leaves the boat first.
  - `resetMode` (`game.js:9235`): call `endBoat()` first.
  - `modeKey` (`game.js:6874`): `R.mode === 'boat' ? 'modeBoat' :` before the final fallback.
  - `MODE_BTN` (`game.js:7051`): add `boatbtn: 'boat'`.
  - Next to `if (!FUTURE_ON) $('futurebtn').hidden = true;` (`game.js:7097`): `if (!BOAT_ON) $('boatbtn').hidden = true;   // #1926: the Sissle is Hochrhein's own`.
  - Next to the `futurebtn` click handler (`game.js:7224`): `$('boatbtn').onclick = () => { SFX.start(); startRace('boat'); };`.
  - `renderOverlay`: `$('boatbtn').textContent = tr(done && R.mode === 'boat' ? 'retry' : 'boat');`. Make sure `#boatbtn` gets enabled wherever `#futurebtn` gets `disabled = false` (search `futurebtn`).
  - `modeText` (`game.js:7055-7059`): `if (done && mode === 'boat') return tr('boatFinishedText', fmtPlain(R.last.t), R.last.bumps, fmtPlain(R.last.best), R.last.record);`. `fmt()` returns HTML with `<b>`, so add a small `fmtPlain(t)` that strips the markup (`fmt(t).replace(/<[^>]+>/g, '')`) because `#ovtext` is set via `textContent`.
  - Teleports (`placeOnRoad`, `game.js:5006`): while `BOAT.on`, return without doing anything.

- [ ] **Step 7: Debug hooks** (next to `__mm.planeSim`):

```js
window.__mm.boat = () => {
  if (!BOAT.st) return { on: BOAT.on, available: BOAT_ON, length: BOAT_COURSE?.length ?? 0 };
  const p = boatPose(BOAT.st, BOAT_COURSE), c = courseAt(BOAT_COURSE, BOAT.st.s);
  return { on: BOAT.on, available: BOAT_ON, length: BOAT_COURSE.length, hw: BOAT_COURSE.hw, halfBeam: BOAT_CFG.halfBeam, draft: BOAT_CFG.draft,
    s: BOAT.st.s, d: BOAT.st.d, v: BOAT.st.v, t: BOAT.st.t, bumps: BOAT.st.bumps, finished: BOAT.st.finished,
    x: p.x, z: p.z, y: p.y, water: c.y, last: R.last, state: R.state };
};
window.__mm.boatSim = (secs, hold = []) => { for (const k of hold) keys[k] = true; for (let i = 0; i < secs * 60 && BOAT.on; i++) stepBoatMode(1 / 60); for (const k of hold) keys[k] = false; return window.__mm.boat(); };
```

- [ ] **Step 8: Node checks**

Run: `node --check game.js && node --test tests/*.test.mjs`
Expected: PASS, including `tests/worldaccess.test.mjs` (the boat uses `WV.heightAt` only).

- [ ] **Step 9: Commit and push the branch** (before any browser check)

```bash
git add game.js
git commit -m "feat(boat): ride the Sissle from Eiken to the Rhine (#1926)"
git push -u origin HEAD
```

---

### Task 6: Browser test (`tests/test_boat_mode.py`)

**Files:** `tests/test_boat_mode.py`

- [ ] **Step 1: Write the test** (copy `open_page` from `tests/test_plane.py`, but load `index.html?advent=0&mode=boat` and click `#boatbtn` instead of `#startbtn`):

```python
"""#1926: the Sissle boat ride -- ?mode=boat starts on the Sissle by Eiken, the current carries the boat, the banks hold it,
and the Rhine ends the ride with a result. Slow (Playwright): run in the foreground."""
import json
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

WORLD = Path(__file__).parents[1] / "data" / "world_hochrhein.json"
MMH_ROUTE = "**/data/terrain_hochrhein.mmh"
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
EIKEN_SISSLE = (2076.5, 1896.1)   # the Sissle point nearest the Eiken place node (measured 2026-12-13)
needs_world = pytest.mark.skipif(not WORLD.exists() or not any(s["name"] == "Sissle" for s in json.loads(WORLD.read_text(encoding="utf-8"))["streams"]),
                                 reason="world without the Sissle")


def open_boat(p, server, errors):
    b = p.chromium.launch(args=ARGS)
    page = b.new_page(viewport={"width": 1280, "height": 720})
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
    page.goto(f"{server}/index.html?advent=0&mode=boat")
    page.wait_for_function("() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=240000)
    page.click("#boatbtn", timeout=180000)
    return b, page


def boat(page):
    return page.evaluate("() => window.__mm.boat()")


@needs_world
def test_boat_ride_from_eiken_to_the_rhine(server):
    errors = []
    with sync_playwright() as p:
        b, page = open_boat(p, server, errors)
        try:
            st = boat(page)
            assert st["on"] and st["available"]
            assert ((st["x"] - EIKEN_SISSLE[0]) ** 2 + (st["z"] - EIKEN_SISSLE[1]) ** 2) ** 0.5 < 60, "starts on the Sissle by Eiken"
            s0 = st["s"]

            drift = page.evaluate("() => window.__mm.boatSim(10)")
            assert drift["s"] > s0 + 10, "the current carries the boat"
            assert abs(drift["y"] - (drift["water"] + drift["draft"])) < 0.5, "the hull floats on the water"

            bank = page.evaluate("() => window.__mm.boatSim(10, ['KeyW', 'KeyD'])")
            assert abs(bank["d"]) <= bank["hw"] - bank["halfBeam"] + 1e-6, "the bank holds the boat"
            assert bank["bumps"] >= 1

            done = page.evaluate("() => window.__mm.boatSim(900, ['KeyW'])")
            assert done["on"] is False and done["state"] == "finished"
            assert done["last"]["mode"] == "boat"
            assert page.locator("#overlay").is_visible()
            assert not errors, errors
        finally:
            b.close()
```

Check how `tests/test_plane.py` gets `server` (a conftest fixture) and use the same. If the result dialog uses `#result` rather than `#overlay`, assert on the element `finishBoat` shows.

Note: holding W and D for 10 s can leave `psi` pointing at the bank. The final 900 s run holds only W, so the bank contacts halve `psi` until the boat runs along the course again. If the finish run stalls against a bank (`finished` false after 900 s), that is a bug in `stepBoat`'s bank response, not in the test.

- [ ] **Step 2: Run it in the foreground**

Run: `python3 -m pytest tests/test_boat_mode.py -x -q` (foreground, generous timeout)
Expected: PASS.

- [ ] **Step 3: Commit and push**

```bash
git add tests/test_boat_mode.py
git commit -m "test(boat): Sissle boat ride end to end (#1926)"
git push
```

---

### Task 7: Changelog

**Files:** `CHANGELOG.md`

- [ ] **Step 1:** Under `## [Unreleased]`, newest first (timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`):

```markdown
- `YYYY-MM-DD HH:MM` New mode **Boat ride**: start on the **Sissle** at Eiken and let the current carry you down to the **Rhine**, under the bridges and through the culverts. <kbd>W</kbd> motor, <kbd>S</kbd> brake, <kbd>A</kbd>/<kbd>D</kbd> steer, <kbd>R</kbd> back to the start.
```

- [ ] **Step 2: Commit and push**

```bash
git add CHANGELOG.md
git commit -m "docs(changelog): boat ride on the Sissle (#1926)"
git push
```

---

### Task 8: Verification

**Files:** none (verification only)

- [ ] Run `node --test tests/*.test.mjs`: all green.
- [ ] Run `python3 -m pytest tests/test_world_fingerprint.py tests/test_boat_mode.py tests/test_plane.py -q` in the foreground: all green, and the fingerprint baselines are untouched.
- [ ] In a browser (`python3 -m http.server 8000`, `http://localhost:8000/?mode=boat`):
  - The Boat ride button is there.
  - The boat sits on the water at Eiken.
  - The console is empty.
  - The boat passes under the Sissle bridges.
  - The ride ends at the Rhine with the result text in EN and DE (toggle with the language button).
