# Steam loco camera views Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** C in the steam loco cycles chase → cab → near → high → drone (Shift+C backwards), every view honouring held B.

**Architecture:** A pure view table and target function in `camera.js` (like `sideTarget`, #1106), unit-tested with
`node --test`; `game.js` `trainCamera` only lerps, sways and aims. `TRAIN.cam` stays a key string.

**Tech Stack:** Vanilla ES modules, three.js (already vendored), `node:test`, Playwright via pytest (`tests/test_train.py`).

**Spec:** `docs/superpowers/specs/2026-12-07-steam-loco-camera-views-design.md`

## Global Constraints

- Cycle order exactly: `chase`, `cab`, `near`, `high`, `drone`; wraps both ways (`nextView`, `camera.js:74`).
- `boardTrain` keeps `TRAIN.cam = 'chase'` (`game.js:5238`); `__mm.train().cam` stays the key string.
- `cab` geometry unchanged (`game.js:6093`); `chase` keeps 14 m back, 5 m up, aim 8 m ahead at +2 m, rate 4.
- B (s = -1) mirrors every outside view along the loco's forward vector; drone sway is along the true right vector (not flipped by B).
- No new dependency, no build step; i18n strings in both `en` and `de` blocks of `strings.js`.
- Changelog entry written by hand, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`, keys in `<kbd>`.

## Review Focus

- Switching view while B is held: camera must snap, not swing through the loco → snap on view change (Task 2, Playwright `drone` + B check).
- Drone/high over a hill or bridge: eye must stay ≥ 1.2 m over the ground → `groundH` clamp (Task 2).
- Re-boarding after leaving in the drone view: starts in `chase` again → Playwright test re-boards (Task 2).
- Shift+C from `chase` goes to `drone` (wrap backwards) → Playwright (Task 2).
- Pause/backgrounded tab: drone sway uses `CAM.t` advanced by `dt`, so it freezes with the sim → unit of `droneSway` already covers determinism; no wall clock in `trainCamera`.

---

### Task 1: Train view table and target function

**Files:**
- Modify: `camera.js` (append after `nextView`)
- Test: `tests/camera.test.mjs`

**Interfaces:**
- Produces:
  - `TRAIN_VIEWS: Array<{ k, nameKey, back?, up?, ahead?, aimUp?, rate?, eye?, drone? }>` exactly as below
  - `trainViewIndex(k: string): number` — index of `k`, 0 when unknown
  - `trainViewTarget(pose: {x,y,z,th}, view, s: 1|-1, sway = { side: 0, up: 0 }): { eye: [x,y,z], at: [x,y,z] }`

```js
export const TRAIN_VIEWS = [
  { k: 'chase', nameKey: 'camTrainChase', back: 14, up: 5,  ahead: 8,  aimUp: 2,   rate: 4 },
  { k: 'cab',   nameKey: 'camTrainCab',   eye: true },
  { k: 'near',  nameKey: 'camTrainNear',  back: 9,  up: 3,  ahead: 10, aimUp: 2.2, rate: 6 },
  { k: 'high',  nameKey: 'camTrainHigh',  back: 24, up: 16, ahead: 4,  aimUp: 1,   rate: 3 },
  { k: 'drone', nameKey: 'camTrainDrone', back: 30, up: 20, ahead: 4,  aimUp: 1,   rate: DRONE.rate, drone: true },
];
```

Geometry: f = (cos th, sin th), right = (-sin th, cos th).
`eye = [x - f.x*back*s + right.x*sway.side, y + up + sway.up, z - f.z*back*s + right.z*sway.side]`,
`at = [x + f.x*ahead*s, y + aimUp, z + f.z*ahead*s]`.

- [ ] **Step 1: Write the failing tests** (add `TRAIN_VIEWS, trainViewIndex, trainViewTarget` to the import)

```js
const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);
test('TRAIN_VIEWS: chase, cab, near, high, drone in that order (#501)', () => {
  assert.deepEqual(TRAIN_VIEWS.map(v => v.k), ['chase', 'cab', 'near', 'high', 'drone']);
  assert.ok(TRAIN_VIEWS[1].eye && TRAIN_VIEWS[4].drone);
  assert.equal(TRAIN_VIEWS[4].rate, DRONE.rate);
});
test('TRAIN_VIEWS: chase keeps the old numbers (#462)', () => {
  const c = TRAIN_VIEWS[0];
  assert.deepEqual([c.back, c.up, c.ahead, c.aimUp, c.rate], [14, 5, 8, 2, 4]);
});
test('TRAIN_VIEWS: high and drone sit higher than chase', () => {
  const [chase, , , high, drone] = TRAIN_VIEWS;
  assert.ok(high.up > 10 && high.up > chase.up && drone.up >= high.up);
});
test('trainViewIndex: finds a key, unknown is 0', () => {
  assert.equal(trainViewIndex('high'), 3); assert.equal(trainViewIndex('nope'), 0);
});
test('trainViewTarget: th = 0 puts the eye behind and the aim ahead', () => {
  const t = trainViewTarget({ x: 10, y: 1, z: 5, th: 0 }, TRAIN_VIEWS[3], 1);
  assert.ok(near(t.eye, [-14, 17, 5])); assert.ok(near(t.at, [14, 2, 5]));
});
test('trainViewTarget: th = pi/2 follows the heading', () => {
  const t = trainViewTarget({ x: 0, y: 0, z: 0, th: Math.PI / 2 }, TRAIN_VIEWS[0], 1);
  assert.ok(near(t.eye, [0, 5, -14])); assert.ok(near(t.at, [0, 2, 8]));
});
test('trainViewTarget: B (s = -1) swings the eye in front, the aim behind', () => {
  const t = trainViewTarget({ x: 0, y: 0, z: 0, th: 0 }, TRAIN_VIEWS[4], -1);
  assert.ok(t.eye[0] > 0 && t.at[0] < 0, JSON.stringify(t));
});
test('trainViewTarget: sway moves along the right vector, the same with B', () => {
  const p = { x: 0, y: 0, z: 0, th: 0 }, sw = { side: 0.5, up: 0.3 };
  const a = trainViewTarget(p, TRAIN_VIEWS[4], 1, sw), b = trainViewTarget(p, TRAIN_VIEWS[4], -1, sw);
  assert.ok(Math.abs(a.eye[2] - 0.5) < 1e-9 && Math.abs(b.eye[2] - 0.5) < 1e-9);
  assert.ok(Math.abs(a.eye[1] - 20.3) < 1e-9);
});
```

- [ ] **Step 2: Run** `node --test tests/camera.test.mjs` — Expected: FAIL (`TRAIN_VIEWS` not exported).
- [ ] **Step 3: Implement** `TRAIN_VIEWS`, `trainViewIndex`, `trainViewTarget` in `camera.js` with a `// #501` comment.
- [ ] **Step 4: Run** `node --test tests/*.test.mjs` — Expected: all PASS.
- [ ] **Step 5: Commit** `git commit -m "feat(train): view table and targets for the loco cameras (#501)"`

---

### Task 2: Wire the views into the game, strings, help, changelog

**Files:**
- Modify: `game.js` — import from `./camera.js`; keydown in the loco (`game.js:4486`, the `if (TRAIN.on) { const ta = trainKeyAction(...) }` branch); `trainKey` (`game.js:5245`, drop the `'camera'` branch); `trainCamera` (`game.js:6091-6096`); `TRAIN` object (`game.js:4775`, add `prevCam: null`)
- Modify: `strings.js` — `en` near line 147, `de` near line 1111; `keyTrain` at 316 / 1280
- Modify: `index.html:624` (static `keyTrain` fallback text, same as the `en` string)
- Modify: `CHANGELOG.md` (`[Unreleased]` → `### Added`, newest first)
- Test: `tests/test_train.py`

**Interfaces:**
- Consumes: `TRAIN_VIEWS`, `trainViewIndex`, `trainViewTarget` (Task 1); existing `nextView`, `droneSway`, `DRONE`, `CAM.t`, `CAM.aim`, `groundH(x, z, y)`.
- Produces: `cycleTrainCamera(dir: 1|-1): void` in `game.js`.

- [ ] **Step 1: Write the failing Playwright tests** in `tests/test_train.py` (reuse `open_world`, `board`, `@needs_world`, the `ahead` expression style of `test_hold_b_...`):

```python
@needs_world
def test_c_cycles_five_loco_views_and_shift_c_goes_back(server):
    """#501: chase, cab, near, high, drone, then chase again; Shift+C steps backwards."""
    with sync_playwright() as p:
        b, page, errors = open_world(p, server)
        board(page)
        seen = [page.evaluate("() => window.__mm.train().cam")]
        for _ in range(5):
            page.keyboard.press("c"); seen.append(page.evaluate("() => window.__mm.train().cam"))
        page.keyboard.press("Shift+c"); back = page.evaluate("() => window.__mm.train().cam")
        b.close()
    assert errors == []
    assert seen == ["chase", "cab", "near", "high", "drone", "chase"], seen
    assert back == "drone", back


@needs_world
def test_high_view_is_high_and_drone_with_b_shows_the_loco_from_the_front(server):
    """#501: the high view sits >10 m over the loco; B in the drone view swings it in front of the loco."""
    ahead = "(() => { const t = window.__mm.train(), c = window.__mm.cam(); return c.d[0] * Math.cos(t.th) + c.d[2] * Math.sin(t.th); })()"
    with sync_playwright() as p:
        b, page, errors = open_world(p, server)
        board(page)
        for _ in range(3): page.keyboard.press("c")
        page.wait_for_function("() => window.__mm.train().cam === 'high' && window.__mm.cam().d[1] > 10", timeout=120000)
        page.keyboard.press("c")
        page.keyboard.down("KeyB")
        page.wait_for_function(f"() => window.__mm.cam().back === true && {ahead} > 1", timeout=120000)
        page.keyboard.up("KeyB")
        page.keyboard.press("z")   # leave (loco stands still) -- on foot now, so board() (which starts in the car) does not fit
        page.wait_for_function("() => window.__mm.foot().on && !window.__mm.train().on", timeout=60000)
        t = page.evaluate("() => window.__mm.train()")
        side = t["th"] + math.pi / 2
        page.evaluate("([x, z]) => window.__mm.place(x, z)", [t["x"] + math.cos(side) * 3.0, t["z"] + math.sin(side) * 3.0])
        page.keyboard.press("z"); page.wait_for_function("() => window.__mm.train().on", timeout=60000)
        cam = page.evaluate("() => window.__mm.train().cam")
        b.close()
    assert errors == []
    assert cam == "chase", cam
```


- [ ] **Step 2: Run** `pytest tests/test_train.py -k "five_loco_views or high_view" -v` — Expected: FAIL (`seen` stops at `chase`/`cab`).
- [ ] **Step 3: Implement in `game.js`:**
  - `cycleTrainCamera(dir)`: `TRAIN.cam = TRAIN_VIEWS[nextView(trainViewIndex(TRAIN.cam), dir, TRAIN_VIEWS.length)].k`, then `toast(tr('camera', tr(<view>.nameKey)))`.
  - Loco keydown: `if (ta === 'camera') cycleTrainCamera(e.shiftKey ? -1 : 1); else trainKey(ta);` (still `preventDefault`, still `return`). Remove the `'camera'` line from `trainKey`.
  - `trainCamera(dt, s, snap)`: cab branch unchanged. Otherwise `v = TRAIN_VIEWS[trainViewIndex(TRAIN.cam)]`; for `v.drone` advance `CAM.t += dt` and pass `droneSway(CAM.t)`; `tg = trainViewTarget({ x: P.x, y: P.y, z: P.z, th: P.th }, v, s, sway)`; clamp `tg.eye[1] = Math.max(tg.eye[1], groundH(tg.eye[0], tg.eye[2], tg.eye[1]) + 1.2)`; `jump = snap || TRAIN.prevCam !== TRAIN.cam`; copy on jump else `camPos.lerp(goal, 1 - Math.exp(-v.rate * dt))`; drone: aim through `CAM.aim` (copy on jump, else lerp at `DRONE.aimRate`), others `lookAt(tg.at)`. Set `TRAIN.prevCam = TRAIN.cam` at the end of `trainCamera` (cab branch included).
  - `stepCamera`'s `CAM.aiming = false` line already resets when `!v.drone` for the car; no change needed there.
- [ ] **Step 4: Strings and help:**
  - `en`: `camTrainNear: 'chase near'`, `camTrainHigh: 'high behind'`, `camTrainDrone: 'drone'`; `de`: `camTrainNear: 'Verfolger nah'`, `camTrainHigh: 'von hinten oben'`, `camTrainDrone: 'Drohne'`.
  - `keyTrain` en: replace `C view` with `C view (Shift: backwards)`; de: `C Ansicht` → `C Ansicht (Shift: rückwärts)`; same en text in `index.html:624`.
  - `CHANGELOG.md`: ``- `<TZ=Europe/Zurich date '+%F %H:%M'>` In the **steam loco**, <kbd>C</kbd> now cycles five views: chase, cab, **chase near**, **high behind** and **drone** (<kbd>Shift</kbd>+<kbd>C</kbd> backwards). Holding <kbd>B</kbd> works in all of them.``
- [ ] **Step 5: Run** `node --test tests/*.test.mjs` and `pytest tests/test_train.py -v` — Expected: all PASS, including the existing `test_hold_b_shows_the_loco_from_the_front_and_looks_back_from_the_cab` (one C from chase still gives `cab`).
- [ ] **Step 6: Commit** `git commit -m "feat(train): drone, near and high-behind views in the steam loco (#501)"`
