# Beam (J) the Super Cub to a target, in the air — Implementation Plan (#1945)

**Goal:** While flying the Super Cub, J (and the other teleports) puts the plane about 150 m above the target at cruise speed, heading towards it, and the flight goes on.

**Spec:** `docs/superpowers/specs/2026-12-12-plane-beam-in-air-design.md`

**Rules:** TDD, node tests for the pure rules, one targeted Playwright test (run only that test, in the foreground, GPU browser). Do not touch `planenitro.js` or the plane step (`stepPlaneMode`): #1948 edits them.

### Task 1: the pure beam rules in plane.js

**Files:** `plane.js`, `tests/plane.test.mjs`

1. RED: in `tests/plane.test.mjs` import `BEAM, beamState, beamHeading` and add:
   - `beamState: 150 m above the ground, airborne, level, at cruise`: `beamState(10, 20, 1.2, 300)` equals `{ x: 10, z: 20, y: 450, th: 1.2, v: 28, vy: 0, pitch: PLANE.trim, roll: 0, throttle: 0.6, ground: false, stalled: false }`.
   - `beamState: flies on by itself for 10 s`: run `stepPlane` on it with `IDLE` input and ground 300 for 10 s; assert `ground === false`, `stalled === false`, `v > PLANE.vFull`, and `y - 300 > 100`.
   - `beamHeading: the bearing from the plane to the target`: from `{ x: 0, z: 0, th: 3 }` to `(100, 0)` is 0; to `(0, 100)` is `Math.PI / 2`.
   - `beamHeading: closer than minRun keeps the heading`: from `{ x: 0, z: 0, th: 3 }` to `(5, 5)` is 3.
   - `BEAM: the agreed constants`: `deepEqual(BEAM, { agl: 150, v: 28, throttle: 0.6, minRun: 20 })`.
   Run `node --test tests/plane.test.mjs`, see them fail.
2. GREEN, in `plane.js`, after `planeStart`:
   ```js
   // #1945: J in the plane puts it in the air over the target, at cruise (28 m/s is steady at throttle 0.6: above vFull, far from the stall)
   export const BEAM = { agl: 150, v: 28, throttle: 0.6, minRun: 20 };
   export function beamState(x, z, th, ground, cfg = PLANE, beam = BEAM) {
     return { x, z, y: ground + beam.agl, th, v: beam.v, vy: 0, pitch: cfg.trim, roll: 0, throttle: beam.throttle, ground: false, stalled: false };
   }
   // the bearing from where the plane was to the target; closer than minRun it keeps its heading
   export function beamHeading(from, x, z, beam = BEAM) {
     return Math.hypot(x - from.x, z - from.z) < beam.minRun ? from.th : Math.atan2(z - from.z, x - from.x);
   }
   ```
3. Run `node --test tests/*.test.mjs`: all green. Do not edit the `PLANE` constants test.

### Task 2: the teleport keeps the plane flying (game.js)

**Files:** `game.js`

1. In the `plane.js` import at line 17, add `beamState, beamHeading` (append them at the end of the list; leave the `planenitro.js` import on line 71 alone).
2. Directly above `placeOnRoad` (about line 4988) add:
   ```js
   // #1945: a teleport while flying keeps the plane flying: 150 m over the spot, at cruise, facing th; the car stays parked
   function beamPlane(x, z, th, name, kind) {
     umamiTrack('jump', jumpData(name, kind)); LAST_JUMP = [x, z]; clearNavi();
     PLANE.st = beamState(x, z, th, planeGround(x, z)); PLANE.cam = null; PLANE.edge = false; PLANE.last = null; PLANE.airT = PLANE_HOP;
     syncPlaneP();
     if (R.state === 'racing' || R.state === 'armed') R.jumped = true;
     closeJump(); toast(name);
   }
   ```
3. In `placeOnRoad`, right after the `deliveryActive()` guard: `if (PLANE.on) { beamPlane(x, z, th, name, kind); return; }`.
4. In `jumpTo` (about line 4990), as the first statement: `if (PLANE.on) { const [tx, tz] = p.j || [p.x, p.z]; placeOnRoad(tx, tz, beamHeading(PLANE.st, tx, tz), p.n, entryKind(p)); return; }` with a short comment (#1945: the real target, not the nearest road point).
5. In `jumpToWreck` (about line 4998), as the first statement: `if (PLANE.on) { const c = UWS.counts; if (!c || !c.wreck) return; placeOnRoad(c.wreck[0], c.wreck[1], beamHeading(PLANE.st, c.wreck[0], c.wreck[1]), name); return; }`.
6. `PLANE_HOP` and `planeGround` are declared lower in the file (a `const` and a function declaration). `beamPlane` only runs on a keypress, long after load, so the temporal dead zone is not hit. Check that with `grep -n "PLANE_HOP" game.js` and keep the use inside the function.
7. Ramp, yard and depot need no change: they call `placeOnRoad` with their own spot and facing.
8. Run `node --test tests/*.test.mjs`.

**Verify:** `grep -n "if (PLANE.on)" game.js` shows the three new branches; no other line of `stepPlaneMode` or the nitro code changed (`git diff --stat` shows `game.js` hunks only near lines 17, 4988-5000).

### Task 3: one targeted browser test

**Files:** `tests/test_plane.py`

1. Append one test at the end of the file (do not touch the nitro test):
   ```python
   @needs_world
   def test_j_in_the_plane_beams_it_into_the_air_over_the_target(server):
       """#1945: J while flying keeps the plane flying, 150 m over the target, at cruise, facing it."""
       errors = []
       with sync_playwright() as p:
           b, page = open_page(p, server, errors)
           board(page)
           parked = plane(page)["car"]
           page.keyboard.press("KeyJ")
           page.keyboard.type("münst")
           page.keyboard.press("Enter")
           after = plane(page)
           flown = page.evaluate("() => window.__mm.planeSim(5)")
           b.close()
       assert after["on"] is True and after["ground"] is False, after
       assert 140 <= after["agl"] <= 160, after
       assert abs(after["v"] - 28) < 1, after
       assert flown["on"] is True and flown["ground"] is False and flown["stalled"] is False, flown
       assert flown["agl"] > 100, flown
       assert after["car"] == parked
       assert errors == []
   ```
2. Run only this test, in the foreground, on the GPU browser: `pytest tests/test_plane.py -k beams_it_into_the_air` (the `server` fixture in `tests/conftest.py` serves on 0.0.0.0 and the GPU browser is reached via `connect_over_cdp("http://192.168.1.120:9223")` at 192.168.1.108). Never run the whole suite, never in the background.
3. If "münst" is not in the test world's J list, pick another landmark name that `tests/test_jump.py` types (for example "bodenacker") and say so in the PR.

### Task 4: changelog

**Files:** `CHANGELOG.md`

1. Under `## [Unreleased]` / `### Added`, newest first, with the local time from `TZ=Europe/Zurich date '+%F %H:%M'`, German first, then the indented English line:
   ```markdown
   - `<timestamp>` Mit <kbd>J</kbd> im **Flugzeug** springst Du jetzt **in die Luft** über das Ziel: die Super Cub erscheint rund 150 m darüber und fliegt gleich weiter.
     - en: <kbd>J</kbd> in the **plane** now beams you **into the air** above the target: the Super Cub appears about 150 m over it and flies on at once.
   ```
2. Keys in `<kbd>`, 1-3 bold keywords. Do not regenerate the file with git-cliff.

### Task 5: finish

**Files:** none (verification only)

1. Re-run `node --test tests/*.test.mjs` and confirm green.
2. Open the PR: title `feat(plane): beam (J) the Super Cub to a target in the air`, body with `Closes #1945`, a note that #1948 touches other lines of `game.js`, and the single browser test run.
