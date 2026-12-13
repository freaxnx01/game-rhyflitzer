# Future tour: the opening ribbon on the Südspange tears — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Driving through the red opening ribbon at tour station 1 (Südspange) tears it: two halves drop and flap down at their posts with a short tear sound; it stays torn for the run and is whole on the next tour start.

**Architecture:** One pure module `ribbontear.js` decides whether a vehicle step crossed the ribbon and how far each half droops over time. `knock.js`'s `soundPlan` gets a `tear` recipe played through the existing `SFX.knock`. `game.js` splits the ribbon box into two pivoted halves in `futureOpening`, steps it from `stepCar`, and resets it in `startTourRun`.

**Tech Stack:** Vanilla ES modules, THREE (already loaded), `node --test`, Playwright (Python). No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-12-future-ribbon-tear-design.md`

## Global Constraints

- Buildless: no package, bundler or dependency added.
- Untorn, the two halves must look exactly like today's single box: red `0xd42a20`, `0.5` high, `0.1` thick, at `y0 + 1.15`, spanning `span * 2` across the road.
- A placement (`__mm.place`, a reset) never tears the ribbon: steps longer than `RIBBON.maxStep` (8 m) are ignored.
- On foot (`FOOT.on`) and while the future is off (`!FUTURE.on`) the ribbon never tears.
- `tear` must not join `KNOCK_SOUNDS` (it is derived from `KINDS`, leave that alone): it is not a network knock.
- CHANGELOG entry under `[Unreleased]` → `### Added`, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`, German with an indented `- en:` line, written for the player.

## Review Focus

- A teleport across the line does not tear — pinned in Task 1 (`maxStep`) and Task 4 (the Playwright test places the car before driving).
- A vehicle above the band (plane, helicopter) does not tear — pinned in Task 1.
- The free end of a half never goes below the road — `halfAngle` never exceeds the hang angle, pinned in Task 1.
- A new tour shows the ribbon whole — pinned in Task 4.

---

### Task 1: The pure ribbon rule

**Files:** `ribbontear.js`, `tests/ribbontear.test.mjs`

**Interfaces:**
- Produces:
  - `export const RIBBON = { height: 1.15, band: 2.5, maxStep: 8, clear: 0.05, fallTau: 0.18, flap: 0.25, flapHz: 2.2, flapDecay: 1.6 }`
  - `export function ribbonLine(x, z, a, span, y0)` → `{ x, z, ux, uz, nx, nz, span, y0 }`
  - `export function ribbonCrossed(rib, prev, cur, r)` → boolean
  - `export function hangAngle(span)` → radians
  - `export function halfAngle(t, span)` → radians, `0` at `t <= 0`
  - `export function tearLevel(speed)` → `[0.4, 1]`

- [ ] **Step 1: Write the failing test** — `tests/ribbontear.test.mjs`:

```js
// #1958: the opening ribbon on the Südspange tears when a vehicle drives through. Pure module, no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RIBBON, ribbonLine, ribbonCrossed, hangAngle, halfAngle, tearLevel } from '../ribbontear.js';

const rib = ribbonLine(100, 200, 0, 5, 10);   // road runs along +x, ribbon across it (along z), 5 m each side
const at = (x, z, y = 10.5) => ({ x, y, z });

test('ribbonLine: along the road and across it, as futureOpening uses them', () => {
  assert.deepEqual([rib.ux, rib.uz], [1, 0]);
  assert.ok(Math.abs(rib.nx) < 1e-12 && rib.nz === 1);
  assert.equal(rib.span, 5); assert.equal(rib.y0, 10);
});

test('ribbonCrossed: driving through the middle tears it, in either direction', () => {
  assert.equal(ribbonCrossed(rib, at(98, 200), at(101, 200), 1), true);
  assert.equal(ribbonCrossed(rib, at(101, 201), at(99.5, 201), 1), true);
});

test('ribbonCrossed: staying on one side, or no previous position, does nothing', () => {
  assert.equal(ribbonCrossed(rib, at(97, 200), at(99, 200), 1), false);
  assert.equal(ribbonCrossed(rib, null, at(101, 200), 1), false);
});

test('ribbonCrossed: past the posts misses, within a car radius of them hits', () => {
  assert.equal(ribbonCrossed(rib, at(99, 207), at(101, 207), 1), false);
  assert.equal(ribbonCrossed(rib, at(99, 205.8), at(101, 205.8), 1), true);
});

test('ribbonCrossed: a placement across the line is not driving', () => {
  assert.equal(ribbonCrossed(rib, at(90, 200), at(110, 200), 1), false);
  assert.ok(RIBBON.maxStep >= 3 && RIBBON.maxStep < 20);
});

test('ribbonCrossed: flying over it does not tear it', () => {
  assert.equal(ribbonCrossed(rib, at(99, 200, 20), at(101, 200, 20), 1), false);
  assert.equal(ribbonCrossed(rib, at(99, 200, 10 + RIBBON.band + 0.1), at(101, 200, 10 + RIBBON.band + 0.1), 1), false);
});

test('halfAngle: starts flat, ends hanging, never sinks the free end into the road', () => {
  const span = 5.6, hang = hangAngle(span);
  assert.equal(halfAngle(0, span), 0);
  assert.ok(Math.abs(Math.sin(hang) * span - (RIBBON.height - RIBBON.clear)) < 1e-9);
  let max = 0;
  for (let t = 0; t <= 4; t += 0.01) max = Math.max(max, halfAngle(t, span));
  assert.ok(max <= hang + 1e-9, max);
  assert.ok(Math.abs(halfAngle(4, span) - hang) < 0.01 * hang, halfAngle(4, span));
  assert.ok(halfAngle(0.3, span) > 0.5 * hang);   // it drops quickly
});

test('halfAngle: it flaps on the way down (not a plain monotone fall)', () => {
  const span = 5.6; let down = false;
  for (let t = 0.3; t < 2; t += 0.01) if (halfAngle(t + 0.01, span) < halfAngle(t, span) - 1e-6) down = true;
  assert.ok(down);
});

test('hangAngle: a short half hangs straight down', () => {
  assert.equal(hangAngle(0.5), Math.PI / 2);
});

test('tearLevel: louder when faster, clamped', () => {
  assert.equal(tearLevel(0), 0.4);
  assert.equal(tearLevel(100), 1);
  assert.ok(tearLevel(10) > tearLevel(5));
});
```

- [ ] **Step 2: Run it, expect failure** — `node --test tests/ribbontear.test.mjs` → fails (module not found).

- [ ] **Step 3: Implement** — `ribbontear.js`:

```js
// ribbontear.js — #1958: the future tour's opening ribbon on the Südspange tears when a vehicle drives through.
// Pure functions (node --test); game.js builds the two halves and poses them with halfAngle.

// height: the ribbon over the road (as futureOpening draws it); band: a vehicle centre higher than this over the
// road passes over it; maxStep: a longer step between frames is a placement, not driving; clear: the free end
// rests this far over the road; fallTau / flap / flapHz / flapDecay: the drop and the flapping after the tear
export const RIBBON = { height: 1.15, band: 2.5, maxStep: 8, clear: 0.05, fallTau: 0.18, flap: 0.25, flapHz: 2.2, flapDecay: 1.6 };

export function ribbonLine(x, z, a, span, y0) {
  return { x, z, ux: Math.cos(a), uz: Math.sin(a), nx: -Math.sin(a), nz: Math.cos(a), span, y0 };
}

const alongOf = (rib, x, z) => (x - rib.x) * rib.ux + (z - rib.z) * rib.uz;
const acrossOf = (rib, x, z) => (x - rib.x) * rib.nx + (z - rib.z) * rib.nz;

// did the vehicle centre pass through the ribbon between prev and cur ({ x, y, z })? r: the vehicle's radius
export function ribbonCrossed(rib, prev, cur, r) {
  if (!prev) return false;
  if (Math.hypot(cur.x - prev.x, cur.z - prev.z) > RIBBON.maxStep) return false;
  const a0 = alongOf(rib, prev.x, prev.z), a1 = alongOf(rib, cur.x, cur.z);
  if (a0 * a1 > 0 || a0 === a1) return false;
  const f = a0 / (a0 - a1);
  const x = prev.x + (cur.x - prev.x) * f, z = prev.z + (cur.z - prev.z) * f, y = prev.y + (cur.y - prev.y) * f;
  if (Math.abs(acrossOf(rib, x, z)) > rib.span + r) return false;
  return y - rib.y0 < RIBBON.band;
}

// the droop at which a half's free end rests just over the road; a half shorter than the height hangs straight down
export function hangAngle(span) {
  return Math.asin(Math.min(1, (RIBBON.height - RIBBON.clear) / span));
}

// a half's droop t seconds after the tear: a quick fall toward the hang angle plus a decaying flap, never past it
export function halfAngle(t, span) {
  if (t <= 0) return 0;
  const hang = hangAngle(span);
  const fall = hang * (1 - Math.exp(-t / RIBBON.fallTau));
  const flap = hang * RIBBON.flap * Math.sin(2 * Math.PI * RIBBON.flapHz * t) * Math.exp(-RIBBON.flapDecay * t);
  return Math.min(hang, Math.max(0, fall - Math.abs(flap)));
}

export const tearLevel = (speed) => Math.min(1, Math.max(0.4, speed / 20));
```

- [ ] **Step 4: Run it, expect pass** — `node --test tests/ribbontear.test.mjs`.

- [ ] **Step 5: Commit** — `feat(future): pure rule for the tearing opening ribbon (#1958)`.

---

### Task 2: The tear sound

**Files:** `knock.js`, `tests/knock.test.mjs`

**Interfaces:**
- Consumes: `noiseEv` (private in `knock.js`).
- Produces: `soundPlan('tear', level, rng)` → non-empty event list.

- [ ] **Step 1: Write the failing test** — add `'tear'` to the list in the test `soundPlan: every recipe has events, gains scale with the level, times stay short` (`tests/knock.test.mjs:150`), and add:

```js
test('soundPlan tear (#1958): a quick rip, then the halves flap down; not a network knock', () => {
  const ev = soundPlan('tear', 1, seq(0.5));
  assert.ok(ev.filter(e => e.noise && e.noise.type === 'bandpass' && e.t < 0.25).length >= 6, 'rip ticks');
  assert.ok(ev.some(e => e.noise && e.noise.type === 'lowpass' && e.t >= 0.15), 'flap whoosh');
  assert.ok(Math.max(...ev.map(e => e.t + e.dur)) < 1, 'short');
  assert.equal(KNOCK_SOUNDS.includes('tear'), false);
});
```

- [ ] **Step 2: Run it, expect failure** — `node --test tests/knock.test.mjs`.

- [ ] **Step 3: Implement** — in `soundPlan` (`knock.js:213`), before `default:`:

```js
    case 'tear': {      // #1958: the opening ribbon rips -- a quick run of fabric ticks, then the two halves flap down
      for (let i = 0; i < 9; i++) ev.push(noiseEv(i * 0.022, 0.03, (0.32 + i * 0.02) * v, 'bandpass', 2400 + rng() * 1600, 3));
      ev.push(noiseEv(0.2, 0.35, 0.22 * v, 'lowpass', 900, 0.6), noiseEv(0.42, 0.25, 0.12 * v, 'lowpass', 700, 0.6));
      break;
    }
```

- [ ] **Step 4: Run it, expect pass** — `node --test tests/knock.test.mjs`.

- [ ] **Step 5: Commit** — `feat(future): a tear sound for the opening ribbon (#1958)`.

---

### Task 3: Two halves, torn on a crossing, whole on a new tour

**Files:** `game.js`

**Interfaces:**
- Consumes: `ribbonLine`, `ribbonCrossed`, `halfAngle`, `tearLevel` from `./ribbontear.js`; `SFX.knock(sound, level)` (`game.js:4795`); `carRadius()`; `FOOT.on`; `FUTURE.on`.
- Produces: `FUTURE.tear = { line, halves, span, torn, t, prev }` (or `null` off the Hochrhein world); `stepRibbon(dt)`, `resetRibbon()`; `__mm.future().ribbonTorn`, `__mm.future().ribbonAxis`; `__mm.tourRestart()`.

- [ ] **Step 1: Import** — next to the `./knock.js` import (`game.js:171`):

```js
import { ribbonLine, ribbonCrossed, halfAngle, tearLevel } from './ribbontear.js';
```

- [ ] **Step 2: Build two halves** — `FUTURE` (`game.js:1069`) gets `tear: null`. In `futureOpening` (`game.js:1836-1837`) replace the single box with:

```js
  const red = new THREE.MeshLambertMaterial({ color: 0xd42a20 }), halves = [];
  for (const s of [-1, 1]) {   // #1958: one half per post, hinged there; untorn they meet in the middle like the one box before
    const pivot = new THREE.Group(); pivot.position.set(x + nx * span * s, y0 + 1.15, z + nz * span * s); pivot.rotation.y = -(a + Math.PI / 2);
    const half = new THREE.Mesh(new THREE.BoxGeometry(span, 0.5, 0.1), red); half.position.x = -s * span / 2; pivot.add(half);
    pivot.userData.side = s; FUTURE.group.add(pivot); halves.push(pivot);
  }
  FUTURE.tear = { line: ribbonLine(x, z, a, span, y0), halves, span, torn: false, t: 0, prev: null };
```

(`rotation.y = -(a + π/2)` maps the pivot's local x onto `(nx, nz)`; the post at side `s` sits at `+s·span`, so its half reaches toward the centre at local `-s·span/2`.)

- [ ] **Step 3: Step and pose** — add near `futureOpening`:

```js
// #1958: a vehicle driving through tears the ribbon; each half then droops and flaps down at its post
function poseRibbon(T) { for (const p of T.halves) p.rotation.z = p.userData.side * halfAngle(T.torn ? T.t : 0, T.span); }
function stepRibbon(dt) {
  const T = FUTURE.tear;
  if (!T) return;
  const cur = { x: P.x, y: P.y, z: P.z };
  if (!T.torn && FUTURE.on && !FOOT.on && ribbonCrossed(T.line, T.prev, cur, carRadius())) { T.torn = true; T.t = 0; SFX.knock('tear', tearLevel(Math.hypot(P.vx, P.vz))); }
  T.prev = cur;
  if (!T.torn) return;
  T.t += dt; poseRibbon(T);
}
function resetRibbon() { const T = FUTURE.tear; if (!T) return; T.torn = false; T.t = 0; T.prev = null; poseRibbon(T); }
```

Positive `rotation.z` lifts local +x; the free end of side `s` is at local `-s·span`, so `side * angle` drops it.

- [ ] **Step 4: Wire it in** — in `stepCar`, right after the `KNOCK.step` line (`game.js:6619`): `stepRibbon(dt);`. In `startTourRun` (`game.js:6965`): `function startTourRun() { TOUR_RUN = { i: 0, endIn: 0 }; resetRibbon(); }`.

- [ ] **Step 5: Debug hooks** — in `window.__mm.future` (`game.js:6221`) add `ribbonTorn: !!FUTURE.tear?.torn, ribbonAxis: FUTURE.tear ? [FUTURE.tear.line.ux, FUTURE.tear.line.uz] : null`. Next to `__mm.tourSetEndIn` (`game.js:6996`): `window.__mm.tourRestart = () => startRace('future');   // #1958: a fresh tour run, for the test`.

- [ ] **Step 6: Run the unit tests** — `node --test tests/*.test.mjs` → all pass. Load the page locally (`python3 -m http.server 8000`, `/?mode=future`), check an empty console.

- [ ] **Step 7: Commit and push the branch** — `feat(future): the opening ribbon tears when you drive through (#1958)`; push before the Playwright check.

---

### Task 4: Playwright — drive through, restart

**Files:** `tests/test_future_mode.py`

**Interfaces:**
- Consumes: `boot`, `start_tour`, `TOUR`, `T` (existing in the file); `__mm.place`, `__mm.driveSim`, `__mm.future()`, `__mm.tourRestart()`.

- [ ] **Step 1: Write the test** — append:

```python
def test_driving_through_the_opening_ribbon_tears_it_until_the_next_tour(server):
    """#1958: the red ribbon at station 1 tears when the car drives through and is whole on a new tour."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server, "?mode=future")
        start_tour(page)
        whole = page.evaluate("() => window.__mm.future()")
        placed = page.evaluate("""() => { const f = window.__mm.future(), [ux, uz] = f.ribbonAxis, [x, z] = f.ribbon;
            window.__mm.place(x - ux * 12, z - uz * 12, Math.atan2(uz, ux)); return window.__mm.future().ribbonTorn; }""")
        page.evaluate("() => window.__mm.driveSim(4, ['KeyW'])")
        torn = page.evaluate("() => window.__mm.future().ribbonTorn")
        page.evaluate("() => window.__mm.tourRestart()")
        again = page.evaluate("() => window.__mm.future().ribbonTorn")
        b.close()
    assert whole["ribbonTorn"] is False and whole["ribbonAxis"] is not None, whole
    assert placed is False, "a placement does not tear it"
    assert torn is True, "driving through tears it"
    assert again is False, "a new tour shows it whole"
    assert errors == []
```

- [ ] **Step 2: Run it in the foreground** — `python3 -m pytest tests/test_future_mode.py -k ribbon -x` (slow; generous timeout, never in the background). If `torn` is false, check with `__mm.car()` that the car passed the ribbon centre within 4 s before touching the code.

- [ ] **Step 3: Commit** — `test(future): the opening ribbon tears and is whole on a new tour (#1958)`.

---

### Task 5: Changelog

**Files:** `CHANGELOG.md`

- [ ] **Step 1:** Under `## [Unreleased]` → `### Added` (newest first), with `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<timestamp>` Im **Zukunfts-Rundgang** reisst das rote **Eröffnungsband** auf der Südspange, wenn Du hindurchfährst: die Hälften fallen flatternd zu den Pfosten. Beim nächsten Rundgang ist es wieder ganz.
  - en: In the **future tour** the red **opening ribbon** on the Südspange tears when you drive through: the halves flap down to the posts. The next tour shows it whole again.
```

- [ ] **Step 2: Commit** — `docs(changelog): the opening ribbon tears (#1958)`.
