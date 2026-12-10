# Plane camera views Implementation Plan (#1676)

**Goal:** C cycles chase, near, cockpit, drone, side in the Super Cub. Spec: `docs/superpowers/specs/2026-12-10-plane-camera-views-design.md`. Lands after #1675 (both edit `planeCamera` / `PLANE_BLOCKED`): merge origin/main into the branch first if it is merged (never rebase or force-push).

**Architecture:** pure data and rules in `plane.js` / `cubshape.js` (node-tested), meshes in `planemesh.js`, wiring in `game.js`. Buildless, no new files, no new strings.

**Test policy:** run only `node --test tests/plane.test.mjs tests/cubshape.test.mjs tests/controls.test.mjs` and the one new Playwright test in `tests/test_plane.py`, in the foreground. Not the full suite.

## Task 1: pure views in plane.js

**Files:** `plane.js` (`PLANE_BLOCKED` line 128, `PLANE_CAM` line 142), `tests/plane.test.mjs` (line 154).

- [ ] Write the failing tests first in `tests/plane.test.mjs`:

```js
import { PLANE_VIEWS, PLANE_CAMS, PLANE_SIDE } from '../plane.js';
test('PLANE_VIEWS: the car names without the bumper, cockpit is the only eye view', () => {
  assert.deepEqual(PLANE_VIEWS.map(v => v.k), ['chase', 'near', 'cockpit', 'drone', 'side']);
  assert.deepEqual(PLANE_VIEWS.map(v => v.nameKey), ['camChase', 'camNear', 'camCockpit', 'camDrone', 'camSide']);
  assert.deepEqual(PLANE_VIEWS.filter(v => v.eye).map(v => v.k), ['cockpit']);
});
test('PLANE_CAMS: chase is PLANE_CAM, near is closer, drone is higher and further', () => {
  assert.equal(PLANE_CAMS.chase, PLANE_CAM);
  assert.ok(PLANE_CAMS.near.camDist < PLANE_CAM.camDist && PLANE_CAMS.drone.camDist > PLANE_CAM.camDist && PLANE_CAMS.drone.camH > PLANE_CAM.camH);
  assert.ok(PLANE_SIDE.off > 0 && PLANE_SIDE.up > 0 && PLANE_SIDE.rate > 0);
});
```

- [ ] Change line 154 to `for (const k of ['KeyF', 'KeyO', 'KeyI'])` and add `assert.equal(planeKeyAction('KeyC'), 'pass'); assert.ok(!PLANE_BLOCKED.includes('KeyC'));`. Run: fails.
- [ ] In `plane.js` remove `'KeyC'` from `PLANE_BLOCKED` (fix its comment, camera is no longer car-only). Add after `PLANE_CAM`:

```js
// #1676: C cycles these, like the car's CAM_VIEWS minus the bumper; the eye view is the cockpit (code-built, cubshape COCKPIT)
export const PLANE_VIEWS = [{ k: 'chase', nameKey: 'camChase' }, { k: 'near', nameKey: 'camNear' }, { k: 'cockpit', nameKey: 'camCockpit', eye: true }, { k: 'drone', nameKey: 'camDrone' }, { k: 'side', nameKey: 'camSide' }];
// chase-like views as heliChaseFrom/heliChaseStep configs; first guesses, tune by screenshot
export const PLANE_CAMS = { chase: PLANE_CAM,
  near: { camDist: 6, camH: 1.8, camAhead: 4, camUp: 1.6, camRate: 8.5, camSpeedRate: 3 },
  drone: { camDist: 28, camH: 14, camAhead: 6, camUp: 0, camRate: 2.5, camSpeedRate: 3 } };
export const PLANE_SIDE = { off: 13, up: 2.4, aimUp: 1.4, rate: 6 };   // m to the plane's left, m up, aim height, ease rate
```
- [ ] `node --test tests/plane.test.mjs`: passes. Commit.

## Task 2: cockpit numbers in cubshape.js

**Files:** `cubshape.js` (sections helper at line 38), `tests/cubshape.test.mjs`.

- [ ] Failing test: `CUB_EYE.y` is above the deck at `CUB_EYE.x` (the interpolated `y1` of `SECTIONS`; use the exported helper at `cubshape.js:38` or `interpolate`), `|CUB_EYE.z|` is under the half-width there, `CUB_EYE.x < COCKPIT.panel.x0`, and every `COCKPIT.bars` entry is a pair of 3-number points. Second test (A7): every `COCKPIT.struts` entry has both ends `|z| >= 0.25` (beside the eye, not on the centre line) and the upper end above the eye (`y > CUB_EYE.y`); `COCKPIT.wing` lies above the eye (`y0 > CUB_EYE.y`) and its `x0..x1` range does not start in front of the panel (`x0 < COCKPIT.panel.x0`), so nothing sits between the eye and the view ahead on the centre line.
- [ ] Add `export const CUB_EYE = { x: -0.35, y: 1.62, z: 0 }` and `export const COCKPIT = { panel: { x0: 0.7, x1: 0.95, y0: 1.38, y1: 1.7, w: 0.7 }, coaming: { x0: 0.55, x1: 1.0, y0: 1.66, y1: 1.74, w: 0.74 }, wing: { x0: -1.1, x1: 0.5, y0: 1.86, y1: 1.95, w: 1.0 }, barR: 0.03, bars: [...], struts: [...] }`. `bars` holds `[a, b]` pairs in the model frame: windshield posts and top rail, door-frame uprights and rails. `struts` are the two pairs per side of the wing struts as in `planemesh.js` `metal()` (from `[0.3, 0.9, s*0.36]` to `[0.25, wingY - 0.08, s*2.9]`, and `[-0.6, 0.9, s*0.36]` to `[-0.75, ...]`, with `wingY` from `CUB`), cut to the part inside the cockpit view (start at `y` 1.75 near the door frame, end at the wing). `wing` is the wing's edge seen overhead: a strip across the cabin ceiling. Node tests pass. Commit.

## Task 3: cockpit meshes in planemesh.js

**Files:** `planemesh.js` (`buildCub`, line 103).

- [ ] Add `buildCockpit()` with the file's `box`, `bar`, `merged`, `painted` helpers: panel and coaming dark (`PAINT.prop`), frame bars and wing strip yellow (`PAINT.yellow`); the struts as `bar()` pieces in `PAINT.metal`, from `COCKPIT.struts`. Optionally static round gauge discs on the panel face, no needles. Two meshes, `castShadow = false`.
- [ ] In `buildCub` add it to `g` with `visible = false`; set `g.userData.cockpit` and `g.userData.exterior = [frame, glassMesh, metalMesh, tyreMesh]`.
- [ ] Export `showCockpit(group, on)`: `group.userData.cockpit.visible = on; for (const m of group.userData.exterior) m.visible = !on;`. The propeller stays visible. There is no node test (planemesh imports three); Task 6 covers it. Commit.

## Task 4: wiring in game.js

**Files:** `game.js`: import line 17 (add `PLANE_VIEWS, PLANE_CAMS, PLANE_SIDE`), the `planemesh.js` import (add `showCockpit`) and a `cubshape.js` import of `CUB_EYE`, `PLANE` object (line 1353), `cycleCamera` (6282), `planeCamera` (6291), `endPlane` (8485), `__mm.plane()` (8528 area).

- [ ] `PLANE`: add `view: 0`.
- [ ] `cycleCamera`, new first line: `if (PLANE.on) { PLANE.view = nextView(PLANE.view, dir, PLANE_VIEWS.length); PLANE.cam = null; toast(tr('camera', tr(PLANE_VIEWS[PLANE.view].nameKey))); return; }` (`PLANE.cam = null` re-seeds the ease from the current camera, no jump).
- [ ] `planeCamera(dt)`: `const v = PLANE_VIEWS[PLANE.view]; showCockpit(PLANE.group, !!v.eye); if (!v.eye) camera.up.set(0, 1, 0);` then branch:
  - cockpit (helper `planeEyeCamera()`): `const g = PLANE.group; g.updateMatrixWorld(true); const eye = g.localToWorld(new THREE.Vector3(CUB_EYE.x, CUB_EYE.y, CUB_EYE.z)), at = g.localToWorld(new THREE.Vector3(CUB_EYE.x + 40, CUB_EYE.y, 0)); camPos.copy(eye); camera.position.copy(eye); camera.up.set(0, 1, 0).transformDirection(g.matrixWorld); camera.lookAt(at);` No ground clamp.
  - side (helper `planeSideCamera(dt)`): left vector `(fz, -fx)` with `fx = Math.cos(P.th), fz = Math.sin(P.th)` (the car's right is `(-fz, fx)`, `game.js:6302`); goal = `P` + left times `PLANE_SIDE.off`, `y = P.y + PLANE_SIDE.up`, clamped `groundH + 3`; `if (!PLANE.cam) { camPos.copy(goal); PLANE.cam = {}; } else camPos.lerp(goal, 1 - Math.exp(-PLANE_SIDE.rate * dt));` look at `(P.x, P.y + PLANE_SIDE.aimUp, P.z)`.
  - chase, near, drone: the existing code with `PLANE_CAMS[v.k]` instead of `PLANE_CAM` in both `heliChaseFrom` and `heliChaseStep`.
- [ ] `endPlane`: `showCockpit(PLANE.group, false); camera.up.set(0, 1, 0);` before `PLANE.on = false`.
- [ ] `__mm.plane()` result: add `view: PLANE_VIEWS[PLANE.view].k, cockpit: !!PLANE.group?.userData.cockpit.visible`.
- [ ] Update the comment above `planeCamera` (it says "C does nothing in it"). If #1675 is merged, make sure its B look-back still works in chase, near, drone and side. Commit.

## Task 5: key bar entry

**Files:** `controls.js` (plane list, lines 69-72), `tests/controls.test.mjs`.

- [ ] Failing test: `entriesFor('plane').some(e => e.action === 'camera' && e.keys.includes('KeyC'))`.
- [ ] Add `camera()` to the `plane:` list after `...camPath()`. Check the existing touch-button rule (`controls.test.mjs:131`) still passes. Commit.

## Task 6: Playwright test, changelog, tuning

**Files:** `tests/test_plane.py`, `CHANGELOG.md`.

- [ ] Add to `tests/test_plane.py` (helpers `board`, `plane`, `open_page`, `needs_world` exist there; use the sibling tests' frame-wait helper):

```python
@needs_world
def test_c_cycles_the_plane_views_and_the_cockpit_hides_the_exterior(server):
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        board(page)
        seen = [plane(page)["view"]]
        for _ in range(5):
            page.keyboard.press("KeyC"); wait_frames(page)
            seen.append(plane(page)["view"])
        assert seen == ["chase", "near", "cockpit", "drone", "side", "chase"], seen
        for _ in range(2):
            page.keyboard.press("KeyC"); wait_frames(page)
        assert plane(page)["cockpit"] is True
        page.keyboard.press("KeyC"); wait_frames(page)
        assert plane(page)["cockpit"] is False
        assert not errors, errors
        b.close()
```

- [ ] Run only this test in the foreground (`pytest tests/test_plane.py -k cycles_the_plane_views`).
- [ ] CHANGELOG `[Unreleased]`, newest first, under `### Added`, stamped with `TZ=Europe/Zurich date '+%F %H:%M'`: "Press <kbd>C</kbd> in the **Super Cub** to switch the **camera**: chase, near, **cockpit** (pilot's seat with panel and propeller), drone and side."
- [ ] Screenshot each view with `__mm.planePose` at the airfield to tune the A9/A10 numbers; the cockpit picture must show the panel and the propeller. Commit and open the PR.
