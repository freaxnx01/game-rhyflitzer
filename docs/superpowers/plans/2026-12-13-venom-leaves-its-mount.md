# The Venom retracts its gear in flight — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Scope cut 2026-12-13:** the display Venom stays on its mount while the jet flies. Do **not** hide its airframe,
> add material groups to it, or add `showVenomAirframe` / `__mm.venom().airframe`. Only the gear is in scope.

**Goal:** The flying Venom J-1648 twin retracts its gear in the air and lowers it again for landing (#1994, phase 3 of
#1946). The display Venom on its mount is unchanged.

**Architecture:** `venommesh.js` splits the gear out of `airframe()` into `gearParts()`. The display Venom merges
`[...airframe, ...gearParts, ...displayParts]`, the same vertex order as today, so the world fingerprint is unchanged.
The flying twin gets its own gear mesh inside a `venomjet-gearbay` group. A pure `gearDown()` in `jet.js` decides
retraction, and `game.js` wires it into `syncPlaneP`.

**Tech Stack:** Vanilla ES modules, three.js, `node --test` for pure code, Playwright (pytest) for browser checks.

**Spec:** `docs/superpowers/specs/2026-12-13-venom-leaves-its-mount-design.md`

## Global Constraints

- The world fingerprint baselines (`tests/world_fingerprint/*.json`) must stay **unchanged**. Do not re-record them. The
  display Venom keeps exactly 2 child meshes and the same vertex order: `[...airframe, ...gearParts, ...displayParts]`
  for the body; the paint mesh is unchanged.
- The display Venom is not otherwise touched: `__mm.venom().drawCalls` stays `2` (tests/test_venom.py:45), no
  material groups, no hiding.
- Gear hysteresis: `GEAR = { up: 15, down: 10 }` (m AGL). The switch is instant (visible on or off), with no animation.
- The flying twin is still built lazily on the first boarding (`buildVenomJet`, game.js:8931).
- The Cub is unchanged: no gear group, and `__mm.plane().gear === null`.
- CHANGELOG entries go under `[Unreleased]`: German, with an indented `- en:` line, a timestamp from
  `TZ=Europe/Zurich date '+%F %H:%M'`, and 1–3 bold keywords.
- Run Playwright tests in the foreground. Commit and push before slow browser verification.

## Review Focus

1. **The cockpit view in the air, then back to chase:** the gear must stay hidden while the bay is retracted, and
   `showCockpit(false)` must not bring it back. This is pinned in Task 3 by setting the cockpit view in the air.
2. **A crash in the jet:** `planeToStand` must bring the gear down. This is pinned in Task 3.
3. **A low pass between 10 and 15 m:** the gear keeps its previous state (hysteresis). This is pinned in Task 1.
4. **A second boarding after getting out:** the twin's gear starts down. This is pinned in Task 3.
5. **The display Venom's vertices:** unchanged, so no fingerprint re-recording. This is pinned in Task 4.

---

### Task 1: `gearDown` and `GEAR` in jet.js

**Files:** `jet.js`, `tests/jet.test.mjs`

**Interfaces:**
- Produces: `export const GEAR = { up: 15, down: 10 }` and
  `export function gearDown(wasDown: boolean, ground: boolean, agl: number, cfg = GEAR): boolean` in `jet.js`.

- [ ] **Step 1: Write the failing tests** in `tests/jet.test.mjs` (add `GEAR, gearDown` to the jet.js import):

```js
test('gearDown_OnTheGround_AlwaysDown', () => {
  assert.equal(gearDown(false, true, 0), true);
  assert.equal(gearDown(true, true, 0), true);
});
test('gearDown_ClimbingOut_RetractsAboveUp', () => {
  assert.equal(gearDown(true, false, GEAR.up), true, 'still down at exactly 15 m');
  assert.equal(gearDown(true, false, GEAR.up + 0.1), false);
});
test('gearDown_Descending_ExtendsBelowDown', () => {
  assert.equal(gearDown(false, false, GEAR.down), false, 'still up at exactly 10 m');
  assert.equal(gearDown(false, false, GEAR.down - 0.1), true);
});
test('gearDown_BetweenDownAndUp_KeepsItsState', () => {
  assert.equal(gearDown(true, false, 12), true);
  assert.equal(gearDown(false, false, 12), false);
});
test('GEAR_Hysteresis_15Up10Down', () => { assert.deepEqual(GEAR, { up: 15, down: 10 }); });
```

- [ ] **Step 2: Run them and check that they fail**

Run: `node --test tests/jet.test.mjs`
Expected: FAIL, because `gearDown` is not exported.

- [ ] **Step 3: Implement `GEAR` and `gearDown` in `jet.js`**, as the spec gives it (§3): ground means down; when it
  was down, it stays down while `agl <= cfg.up`; when it was up, it comes down when `agl < cfg.down`. Add a comment
  naming #1994.

- [ ] **Step 4: Run all the node tests**

Run: `node --test tests/*.test.mjs`
Expected: everything passes.

- [ ] **Step 5: Commit**

```bash
git add jet.js tests/jet.test.mjs
git commit -m "feat(plane): gear up/down hysteresis for the Venom (#1994)"
```

### Task 2: Split the gear out of the airframe in venommesh.js

**Files:** `venommesh.js`

**Interfaces:**
- Produces from `buildVenom(cfg)`: unchanged — 2 mesh children, same vertices in the same order.
- Produces from `buildVenomJet(cfg)`: `group.userData.gear` is a `THREE.Group` named `venomjet-gearbay` (inside
  `venomjet-frame`) holding one mesh `venomjet-gear`; `userData.aroundEye` is `[body, gear, paint]`.

- [ ] **Step 1: Move section 6 (the gear) out of `airframe(cfg)` into `function gearParts(cfg)`**, which returns the
  painted parts the same way. `airframe()` keeps sections 1–5.

- [ ] **Step 2: Keep `buildVenom` byte-identical**: merge the body from `[...airframe(cfg), ...gearParts(cfg),
  ...displayParts(cfg)]` (the gear sits exactly where it was). Nothing else in `buildVenom` changes.

- [ ] **Step 3: Give the twin its gear bay in `buildVenomJet`**: `venomjet-body` comes from `airframe(cfg)` only. A new
  mesh `venomjet-gear` comes from `mergeFrame(gearParts(cfg))` with the body's material, inside a group
  `venomjet-gearbay` that is added to `frame`. Set `userData.gear = bay` and `userData.aroundEye = [body, gear, paint]`,
  and add the gear's triangles to `userData.tris`. Leave the #2015 afterburner plume/glow code in this function as it
  is.

- [ ] **Step 4: Check that the pure tests and the module still load**

Run: `node --test tests/*.test.mjs`
Expected: everything passes. venommesh.js is covered by the browser tests in Task 3.

- [ ] **Step 5: Commit**

```bash
git add venommesh.js
git commit -m "feat(plane): give the flying Venom its own gear mesh (#1994)"
```

### Task 3: Wire the gear into game.js and pin it in the browser test

**Files:** `game.js`, `tests/test_venom_flight.py`, `CHANGELOG.md`

> game.js and test_venom_flight.py changed in #2015 (PR#2027); the line numbers below are from before that merge.
> Find the named functions by name.

**Interfaces:**
- Consumes: `gearDown` (Task 1), `group.userData.gear` (Task 2).
- Produces: `__mm.plane().gear: boolean | null` (`g.userData.gear ? g.userData.gear.visible : null`);
  `__mm.planeCrash()` test hook.

- [ ] **Step 1: Write the failing browser test** in `tests/test_venom_flight.py`, as a new test
  `test_the_venom_folds_its_gear_in_flight(server)` that uses the existing helpers (`open_page`, `board_at`,
  `plane`, `plane_pose`, `wait_frames`, `CAM_STEP`):

```python
        before = page.evaluate("() => window.__mm.venom()")
        board_at(page, VENOM_AT[0], VENOM_AT[1] + 12)
        boarded = plane(page)
        plane_pose(page, x=-1300, z=4200, th=-math.pi / 2, agl=300, v=100, throttle=1)
        high = plane(page)
        page.keyboard.press("KeyC"); page.keyboard.press("KeyC")          # chase -> near -> cockpit
        page.evaluate(CAM_STEP, 2)
        seat = plane(page)
        for _ in range(3): page.keyboard.press("KeyC")                     # -> drone -> side -> chase
        page.evaluate(CAM_STEP, 2)
        chase_high = plane(page)
        plane_pose(page, x=-1300, z=4200, th=-math.pi / 2, agl=12, v=60, vy=-2)
        low_from_up = plane(page)
        plane_pose(page, x=-1300, z=4200, th=-math.pi / 2, agl=5, v=60, vy=-2)
        near_ground = plane(page)
        page.evaluate("() => window.__mm.planePose({ x: -1300, z: 4200, agl: 300, v: 100 })")
        page.evaluate("() => window.__mm.planeCrash()")  # hook added in Step 3
        crashed = plane(page)
        page.keyboard.press("KeyR"); wait_frames(page, 2)
        board_at(page, VENOM_AT[0], VENOM_AT[1] + 12)
        again = plane(page)
        after = page.evaluate("() => window.__mm.venom()")
    ...
    assert before["drawCalls"] == 2 and before["visible"], before
    assert boarded["kind"] == "venom" and boarded["gear"] is True, boarded
    assert high["gear"] is False, high
    assert seat["cockpit"] and seat["drawCalls"] == 0, seat
    assert chase_high["view"] == "chase" and chase_high["gear"] is False and chase_high["drawCalls"] == 2, chase_high
    assert low_from_up["gear"] is False, low_from_up        # 12 m: between 10 and 15, it keeps its state
    assert near_ground["gear"] is True, near_ground
    assert crashed["on"] and crashed["ground"] and crashed["gear"] is True, crashed
    assert again["gear"] is True, again
    assert after["drawCalls"] == 2 and after["visible"], after  # the display Venom stays on its mount
    assert not errors, errors
```

  If `chase_high["drawCalls"]` counts the #2015 afterburner glow/plume meshes, adjust the expected number to
  "on-ground count minus one" rather than a literal; the point is that the gear mesh is not drawn.

  In the existing `test_e_by_the_venom_flies_the_jet_with_afterburner_and_back_out`, the on-ground chase and drone
  draw-call assertion (`views[0]["drawCalls"] == 2 and views[3]["drawCalls"] == 2` before #2015) goes up by one, because
  on the ground the gear is its own mesh now. The Cub has no gear group, so `__mm.plane().gear` is `None` there by
  construction; `tests/test_plane.py` is only run, not changed.

- [ ] **Step 2: Run it and check that it fails**

Run: `python -m pytest tests/test_venom_flight.py -q` (foreground, with a generous timeout)
Expected: FAIL on the missing `gear` key / `planeCrash` hook.

- [ ] **Step 3: Implement it in `game.js`**
  - Import `gearDown` from `./jet.js` beside `FLYERS`.
  - `syncPlaneP`: after `drawPlane(s)`, set
    `const bay = PLANE.group?.userData.gear; if (bay) bay.visible = gearDown(bay.visible, s.ground, s.y - planeGround(s.x, s.z));`
  - `__mm.plane()`: add `gear: g?.userData.gear ? g.userData.gear.visible : null`.
  - Add the test hook `window.__mm.planeCrash = () => { if (PLANE.on) planeCrash(); }` beside `__mm.planeSim`
    (none exists yet). The test in Step 1 calls it.
  - On a fresh boarding the bay must start down: `boardPlane` goes through `planeToStand()` → `syncPlaneP` with
    `ground: true`, which already sets it. Do not add a separate reset.
  - Do **not** touch `buildVenom`, `venomBuild`, `boardPlane`'s display handling or `endPlane` beyond what the gear needs.

- [ ] **Step 4: Run the tests**

Run: `node --test tests/*.test.mjs && python -m pytest tests/test_venom_flight.py tests/test_venom.py tests/test_plane.py -q`
Expected: everything passes.

- [ ] **Step 5: Add the CHANGELOG entry** under `[Unreleased]` → `### Added`, with a timestamp from
  `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<timestamp>` Die **Venom** zieht in der Luft ihr **Fahrwerk** ein und fährt es zur Landung wieder aus.
  - en: The **Venom** retracts her **gear** in the air and lowers it again for landing.
```

- [ ] **Step 6: Commit and push**

```bash
git add game.js tests/test_venom_flight.py CHANGELOG.md
git commit -m "feat(plane): the Venom retracts its gear in flight (#1994)"
git push
```

### Task 4: World fingerprint stays unchanged

**Files:** none (verification only)

- [ ] **Step 1: Run the fingerprint and the display Venom test** (foreground, slow, `timeout` ≥ 20 min)

Run: `python -m pytest tests/test_world_fingerprint.py tests/test_venom.py -q`
Expected: PASS with **no** re-recording. If a `geo/...` key for the Venom differs, the vertex order in Task 2 Step 2
changed: fix `buildVenom`, never the baselines.
