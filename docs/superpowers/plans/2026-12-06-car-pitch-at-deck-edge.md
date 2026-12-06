# Car Pitch at a Deck Edge (#347) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a car standing against a deck wall (Holzbrücke chapel bay or anywhere else) stays level instead of tipping 46° nose-down towards the river.

**Architecture:** the body pitch at `game.js:6058` samples the ground 2 m ahead and 2 m behind. A new pure `bodySlope(centre, fore, aft, reach)` in `bodypitch.js` drops a sample that steps more than 1 m from the ground under the car (a deck edge, quay or kerb). It uses the one-sided slope to the other sample, or 0 if both are out. `game.js` calls it instead of the inline expression.

**Tech Stack:** vanilla JS ES modules, `node --test` for pure modules, pytest + Playwright (swiftshader) for the browser check.

**Spec:** `docs/superpowers/specs/2026-12-06-car-pitch-at-deck-edge-design.md`

## Global Constraints

- Only the pitch changes. The 2 m sample distance, the 0.8 factor, the airborne branch (`slope = 0`, `-P.vy * 0.03`), the roll and every physics value (`P.y`, `gh2`, colliders, `onBridge`) stay as they are.
- The shadow keeps reading `slope` (`game.js:6063`); it follows the corrected value. Don't touch `shadow.js`.
- Threshold 1 m, the same "kerb or deck edge" rule as `lift > 1` at `game.js:6051`. Not `SHADOW.step`.
- No new packages. Never edit an existing test to make it pass.
- Playwright is slow (each page loads the whole world, minutes). Run it in the **foreground** with a generous timeout. Run only `tests/test_holzbruecke.py`, not the whole browser suite.
- Commit and push the branch before running the slow browser verification.

## Review Focus

- A real slope just under 1 m over 2 m (about 26°) must still pitch the body.
- One-sided: a drop ahead uses `centre - aft`, not `fore`.

---

### Task 1: `bodySlope`, pure and unit-tested

**Files:**
- Create: `bodypitch.js`
- Create: `tests/bodypitch.test.mjs`

**Interfaces:**
- `export const BODY_PITCH = { reach: 2, step: 1 }`
- `export function bodySlope(centre, fore, aft, reach)` → rise per metre along the car's heading (positive = nose up)

- [ ] **Step 1: Write the failing test**

`tests/bodypitch.test.mjs`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BODY_PITCH, bodySlope } from '../bodypitch.js';

const close = (a, b, eps, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} vs ${b}`);

test('BODY_PITCH: samples 2 m out; a step over 1 m is a kerb or a deck edge (game.js lift > 1)', () => {
  assert.deepEqual(BODY_PITCH, { reach: 2, step: 1 });
});

test('bodySlope: flat is zero; a ramp is its rise over the 4 m between the samples', () => {
  assert.equal(bodySlope(0.3, 0.3, 0.3, 2), 0);
  close(bodySlope(1.0, 1.27, 0.73, 2), 0.54 / 4, 1e-12, 'bridge ramp, nose up');
  close(bodySlope(1.0, 0.73, 1.27, 2), -0.54 / 4, 1e-12, 'bridge ramp, nose down');
});

test('bodySlope: #347 -- the deck edge ahead (the riverbed 6.3 m below) is left out; the car stays level on a flat deck', () => {
  assert.equal(bodySlope(0.3, -6, 0.3, 2), 0);
  assert.equal(bodySlope(0.3, 0.3, -6, 2), 0, 'the edge behind, reversed against the wall');
});

test('bodySlope: one sample out -> the one-sided slope from the centre to the other', () => {
  close(bodySlope(1.0, -5, 0.8, 2), (1.0 - 0.8) / 2, 1e-12, 'drop ahead: centre minus aft');
  close(bodySlope(1.0, 1.2, -5, 2), (1.2 - 1.0) / 2, 1e-12, 'drop behind: fore minus centre');
  close(bodySlope(1.0, 2.5, 0.9, 2), (1.0 - 0.9) / 2, 1e-12, 'a wall rising ahead is left out too');
});

test('bodySlope: both samples out -> level', () => {
  assert.equal(bodySlope(5, 0, 0, 2), 0);
  assert.equal(bodySlope(5, 10, 0, 2), 0);
});

test('bodySlope: exactly 1 m is still a slope; just over is an edge', () => {
  close(bodySlope(5, 6, 4, 2), 2 / 4, 1e-12, 'exactly the step both ways');
  close(bodySlope(5, 6.01, 4.2, 2), (5 - 4.2) / 2, 1e-12, 'just over ahead');
});

test('bodySlope: a real slope steeper than the shadow step (0.5 m) still pitches the body', () => {
  close(bodySlope(5, 5.9, 4.1, 2), 1.8 / 4, 1e-12, 'about 24 deg of terrain');
});
```

- [ ] **Step 2: Run it, expect failure**

Run: `node --test tests/bodypitch.test.mjs`
Expected: FAIL, `Cannot find module '.../bodypitch.js'`.

- [ ] **Step 3: Write the minimal implementation**

`bodypitch.js`:

```js
// #347: the car body's pitch from two ground samples, reach m ahead of and behind its centre -- pure, no three.js, no DOM.
// A sample further than step from the ground under the car is a deck edge, a quay or a kerb (the same 1 m as the landing code's
// lift > 1 in game.js), not the slope the car stands on: it is left out, and the slope runs one-sided from the centre to the
// other sample, or is level if both are out. Without this a car against the Holzbruecke wall sampled the riverbed 6 m below the
// deck and tipped 46 deg nose-down towards the river.
export const BODY_PITCH = { reach: 2, step: 1 };

const onSurface = (centre, h) => Math.abs(h - centre) <= BODY_PITCH.step;

// rise per metre along the heading, positive = nose up
export function bodySlope(centre, fore, aft, reach) {
  const ahead = onSurface(centre, fore), behind = onSurface(centre, aft);
  if (ahead && behind) return (fore - aft) / (2 * reach);
  if (behind) return (centre - aft) / reach;
  if (ahead) return (fore - centre) / reach;
  return 0;
}
```

- [ ] **Step 4: Run it, expect pass**

Run: `node --test tests/bodypitch.test.mjs`
Expected: PASS, 7 tests.

- [ ] **Step 5: Commit**

```bash
git add bodypitch.js tests/bodypitch.test.mjs
git commit -m "feat(physics): body pitch leaves out a sample past a deck edge (#347)"
```

### Task 2: Use `bodySlope` for the car's pitch

**Files:**
- Modify: `game.js` (the import block near `game.js:109`; the pitch line at `game.js:6058`)

- [ ] **Step 1: Import**

Next to the `shadow.js` import (`game.js:109`):

```js
import { BODY_PITCH, bodySlope } from './bodypitch.js';
```

- [ ] **Step 2: Replace the inline slope at `game.js:6058`**

Before:

```js
  const slope = air ? 0 : (groundH(P.x + fx * 2, P.z + fz * 2, P.y) - groundH(P.x - fx * 2, P.z - fz * 2, P.y)) / 4; car.rotation.z = ...
```

After (the rest of the line, from `car.rotation.z =` on, unchanged):

```js
  const reach = BODY_PITCH.reach, slope = air ? 0 : bodySlope(gh2, groundH(P.x + fx * reach, P.z + fz * reach, P.y), groundH(P.x - fx * reach, P.z - fz * reach, P.y), reach); car.rotation.z = ...
```

Check that `gh2` is in scope at that line (it is set in the same `stepCar` before the landing code at `game.js:6051` and used at `game.js:6063`). Update the `#163` comment above `game.js:6063`: "groundTilt of gh2 ± 2 * slope is atan(slope) exactly" still holds for the corrected `slope`, so no change is needed unless the wording claims the raw samples.

- [ ] **Step 3: Run the unit suite**

Run: `node --test tests/*.test.mjs`
Expected: all PASS (`shadow.test.mjs` included, unchanged).

- [ ] **Step 4: Commit**

```bash
git add game.js
git commit -m "fix(world): the car no longer tips towards the river at a Holzbruecke wall (#347)"
```

### Task 3: Browser regression at the chapel bay

**Files:**
- Modify: `tests/test_holzbruecke.py` (a new test after `test_no_console_errors`, its own browser; leave the module fixture alone, since #336 also edits this file)

- [ ] **Step 1: Write the test**

```python
def test_a_car_against_the_wall_does_not_tip_towards_the_river(server):
    """#347, playtest 2026-10-16: at the chapel the car "tips nose-forward towards the river, as if it were falling off the bridge".
    Driven head-on into the wall at the pier-4 chapel bay (both sides) and at a plain bay, it stops level: its pitch sample 2 m ahead
    lies past the deck, over the riverbed, and is left out (bodypitch.js). Before the fix: -46.1 deg each time."""
    pts = bridge_line(); length = sum(math.dist(a, b) for a, b in zip(pts, pts[1:]))
    cases = [(0.6820 * length, 1), (0.6820 * length, -1), ((0.5384 + 0.6820) / 2 * length, 1)]
    out = []
    with sync_playwright() as p:
        br = p.chromium.launch(args=ARGS); page = br.new_page(viewport={"width": 480, "height": 270})
        page.route(MMH_ROUTE, lambda r: r.fulfill(status=404, body=""))
        page.goto(f"{server}/index.html")
        page.wait_for_function("() => window.__mm && window.__mm.sim && document.querySelector('#worldstatus')?.textContent", timeout=180000)
        for t, side in cases:
            (x, z), h = at(pts, t); ux, uz = math.cos(h), math.sin(h)
            th = math.atan2(-ux * side, uz * side)   # across the deck, towards side (at(): +side is (uz, -ux))
            page.evaluate(f"() => window.__mm.sim({x}, {z}, {th}, 3, 3)")
            car, pose = page.evaluate("() => window.__mm.car()"), page.evaluate("() => window.__mm.carPose()")
            out.append((round(t, 1), side, car["bridge"], math.degrees(pose["rot"][2])))
        br.close()
    for t, side, on_deck, pitch in out:
        assert on_deck, (t, side)                       # still on the deck, against the wall, not over it
        assert abs(pitch) < 2, (t, side, pitch)
```

- [ ] **Step 2: Commit and push the branch before the slow run**

```bash
git add tests/test_holzbruecke.py
git commit -m "test(world): a car against the Holzbruecke wall stays level (#347)"
git push -u origin HEAD
```

- [ ] **Step 3: Run the Holzbrücke browser tests (foreground, about 10 min)**

Run: `python3 -m pytest tests/test_holzbruecke.py -x -q` with a 900 s timeout, in the foreground.
Expected: all PASS. The new test fails on `main`; check with `git stash` only if it passes for a suspicious reason.

### Task 4: Changelog

**Files:**
- Modify: `CHANGELOG.md` (`[Unreleased]`, a `### Fixed` subsection; create it below `### Added` if missing)

- [ ] **Step 1: Add the entry, newest first**

Timestamp: `TZ=Europe/Zurich date '+%F %H:%M'`.

```markdown
- `<timestamp>` On the **Holzbrücke** the car no longer **tips towards the river** when it stops against the wall or a **chapel**; it stays level on the deck.
```

- [ ] **Step 2: Commit and push**

```bash
git add CHANGELOG.md
git commit -m "docs(changelog): car stays level against the Holzbruecke wall (#347)"
git push
```
