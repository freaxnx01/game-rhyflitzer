# Super Cub look-back (B) Implementation Plan (#1675)

**Goal:** Holding B in the Super Cub puts the plane chase camera in front of the plane, looking back.
**Architecture:** `planeCamera` takes `s` / `snap` from `stepCamera` (already computed) and turns the chase
heading by PI with the heli helpers from PR#1667. Spec: `docs/superpowers/specs/2026-12-10-plane-look-back-design.md`.
**Global constraints:** buildless vanilla JS; keep the change minimal (sibling #1676 edits the same lines and
lands after this); changelog entry by hand; run only the affected tests (`node --test tests/plane.test.mjs
tests/heli.test.mjs tests/controls.test.mjs`, one Playwright file `tests/test_plane.py`).

### Task 1: helpers from PR#1667 (verify first)

**Files:** `heli.js`, `tests/heli.test.mjs`
- [ ] `grep -n "chaseHeading\|heliChaseSnap" heli.js`. If both exist (PR#1667 merged), skip to Task 2.
- [ ] Otherwise add, next to `heliChaseStep`, exactly as PR#1667 has them:

```js
// #762: B in flight -- the chase cam in front, looking back; snapped on the frame B changes
export const chaseHeading = (th, back) => back ? th + Math.PI : th;
export function heliChaseSnap(p, th, v, cfg = HELI) {
  const g = chaseGoal(th, Math.abs(v), cfg), base = p.y, n = { ox: g.ox, oy: g.oy, oz: g.oz, lx: g.lx, ly: g.ly, lz: g.lz, base, speed: Math.abs(v) };
  return { ...n, pos: { x: p.x + n.ox, y: base + n.oy, z: p.z + n.oz }, look: { x: p.x + n.lx, y: base + n.ly, z: p.z + n.lz } };
}
```

- [ ] Tests (also in `tests/heli.test.mjs`, import both): `chaseHeading(1, false) === 1`, `chaseHeading(1, true) === 1 + Math.PI`;
  `heliChaseSnap({x:0,y:50,z:0}, 0, 0)` has `pos.x === -HELI.camDist` and `look.x > 0`; with `chaseHeading(0, true)` it has
  `pos.x === HELI.camDist` and `look.x < 0`; and with `PLANE_CAM` as cfg `pos.y - p.y === PLANE_CAM.camH`.

### Task 2: plane key action (failing test first)

**Files:** `plane.js`, `tests/plane.test.mjs`
- [ ] In `tests/plane.test.mjs` test `planeKeyAction: E leaves, R resets, ...` add
  `assert.equal(planeKeyAction('KeyB'), 'pass'); assert.ok(!PLANE_BLOCKED.includes('KeyB'));`. Run, expect FAIL.
- [ ] `plane.js:128`: remove `'KeyB', ` from `PLANE_BLOCKED`. Run, expect PASS.

### Task 3: key help entry (failing test first)

**Files:** `controls.js`, `tests/controls.test.mjs`
- [ ] In the test `plane context (#1430)` (`tests/controls.test.mjs:243`) add
  `assert.equal(actionFor('plane', 'KeyB'), 'lookBack');` and
  `assert.ok(!menuEntries('plane').some(e => e.action === 'lookBack'));` (as `tests/controls.test.mjs` does for the heli; check how that file imports `menuEntries`). Expect FAIL.
- [ ] In `controls.js` `plane:` list (line ~72), before `...radio()`, add
  `entry('lookBack', ['KeyB'], { hold: true, label: 'keyLookBack' }),`. The string `keyLookBack` exists in `strings.js` (en and de). Expect PASS.

### Task 4: the camera

**Files:** `game.js`
- [ ] Import `chaseHeading, heliChaseSnap` from `./heli.js` (line 98) if not already imported.
- [ ] Replace `planeCamera` (`game.js:6291`):

```js
// #1675: s = -1 while B is held -- the plane's chase cam in front of it looking back; snap on the change so it never swings through the plane
function planeCamera(dt, s, snap) { const th = chaseHeading(P.th, s < 0);
  if (!PLANE.cam) PLANE.cam = heliChaseFrom(camPos, P, th, PLANE_CAM); else if (snap) PLANE.cam = heliChaseSnap(P, th, PLANE.st.v, PLANE_CAM);
  const c = PLANE.cam = heliChaseStep(PLANE.cam, P, th, PLANE.st.v, dt, PLANE_CAM);
  camPos.set(c.pos.x, Math.max(c.pos.y, groundH(c.pos.x, c.pos.z, 1e4) + 3), c.pos.z); camera.position.copy(camPos); camera.lookAt(c.look.x, c.look.y, c.look.z); }
```

- [ ] In `stepCamera` (`game.js:6311`) change `planeCamera(dt)` to `planeCamera(dt, s, snap)`. Update the comment above
  `planeCamera` to say B looks back.

### Task 5: browser test, changelog, run

**Files:** `tests/test_plane.py`, `CHANGELOG.md`
- [ ] Add `test_b_looks_back_in_the_plane(server)` to `tests/test_plane.py`, in the style of the other tests (open_page, `board`):
  after `board(page)` and a few frames, read `window.__mm.cam()` (`d` is camera minus player). Note `d` projected on the heading
  `(cos th, sin th)` with `th` from `window.__mm.plane()` is negative behind. Hold `KeyB` (`page.keyboard.down`), call
  `window.__mm.camStep(dt)` repeatedly (one snap frame, then several), and assert the projection is `> 0` (in front) and `look`
  points back (dot with heading `< 0`); release, step again, assert `< 0`. Use the same `th` field name the existing plane tests read.
- [ ] `CHANGELOG.md` under `[Unreleased]`, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:
  `- \`<ts>\` Hold <kbd>B</kbd> in the **Super Cub** to **look back**, like in the car and the helicopter.`
- [ ] Run `node --test tests/plane.test.mjs tests/heli.test.mjs tests/controls.test.mjs` and `python -m pytest tests/test_plane.py -k look_back`. All green.
- [ ] Commit `feat(plane): hold B to look back in the Super Cub (#1675)`.
