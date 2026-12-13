# The Venom leaves its mount — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** While the Venom J-1648 flies, its display airframe is gone from the mount (the empty mount stays), the flying
jet's gear retracts in the air, and the airframe is back on the mount after getting out (#1994, phase 3 of #1946).

**Architecture:** `venommesh.js` splits the gear out of `airframe()`. The display Venom keeps its two meshes and vertex
order, and each mesh gets two draw groups (airframe and mount) with a material array, so hiding the airframe is
`material.visible = false` and the world fingerprint is unchanged. The flying twin gets its own gear mesh inside a
`venomjet-gearbay` group. A pure `gearDown()` in `jet.js` decides retraction, and `game.js` wires both into
`syncPlaneP` / `boardPlane` / `endPlane`.

**Tech Stack:** Vanilla ES modules, three.js, `node --test` for pure code, Playwright (pytest) for browser checks.

**Spec:** `docs/superpowers/specs/2026-12-13-venom-leaves-its-mount-design.md`

## Global Constraints

- The world fingerprint baselines (`tests/world_fingerprint/*.json`) must stay **unchanged**. Do not re-record them. The
  display Venom keeps exactly 2 child meshes and the same vertex order: `[...airframe, ...gearParts, ...displayParts]`
  for the body, `[...decals, ...plaqueDecal]` for the paint.
- `__mm.venom().drawCalls` stays `2` (tests/test_venom.py:45).
- Gear hysteresis: `GEAR = { up: 15, down: 10 }` (m AGL). The switch is instant (visible on or off), with no animation.
- The flying twin is still built lazily on the first boarding (`buildVenomJet`, game.js:8931).
- The Cub is unchanged: no gear group, and `__mm.plane().gear === null`.
- CHANGELOG entries go under `[Unreleased]`: German, with an indented `- en:` line, a timestamp from
  `TZ=Europe/Zurich date '+%F %H:%M'`, and 1–3 bold keywords.
- Run Playwright tests in the foreground. Commit and push before slow browser verification.

## Review Focus

1. **The cockpit view in the air, then back to chase:** the gear must stay hidden while the bay is retracted, and
   `showCockpit(false)` must not bring it back. This is pinned in Task 3 by setting the cockpit view in the air.
2. **A crash in the jet:** `planeToStand` must bring the gear down, and the display airframe must stay hidden because
   the mode is still on. This is pinned in Task 3.
3. **Ctrl+Y or R while flying the jet:** this ends through `endPlane`, and the airframe must be back. This is pinned in
   Task 3 with R.
4. **A low pass between 10 and 15 m:** the gear keeps its previous state (hysteresis). This is pinned in Task 1.
5. **A second boarding after getting out:** the airframe hides again, and the twin's gear starts down. This is pinned
   in Task 3.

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

### Task 2: Split the gear and the mount in venommesh.js

**Files:** `venommesh.js`

**Interfaces:**
- Produces from `buildVenom(cfg)`: the group has still exactly 2 mesh children, and `group.userData.airframe` is an
  array of the 2 materials drawing group 0 (the airframe including the gear, and the decals). Setting their `visible`
  hides or shows the airframe and keeps the mount (group 1: `displayParts`, `plaqueDecal`).
- Produces from `buildVenomJet(cfg)`: `group.userData.gear` is a `THREE.Group` named `venomjet-gearbay` (inside
  `venomjet-frame`) holding one mesh `venomjet-gear`; `userData.aroundEye` is `[body, gear, paint]`.

- [ ] **Step 1: Move section 6 (the gear) out of `airframe(cfg)` into `function gearParts(cfg)`**, which returns the
  painted parts the same way. `airframe()` keeps sections 1–5.

- [ ] **Step 2: Rebuild `buildVenom` with two draw groups per mesh**
  - body geometry = `mergeFrame([...air, ...gear, ...mount])` with `air = airframe(cfg)`, `gear = gearParts(cfg)`, and
    `mount = displayParts(cfg)`. Same order, so the same vertices as today.
  - `geo.clearGroups(); geo.addGroup(0, nAir, 0); geo.addGroup(nAir, Infinity, 1)`, where `nAir` is the vertex count of
    the merged `[...air, ...gear]`. The geometry is non-indexed after `bare`, so count `attributes.position.count`.
  - The body mesh gets `[bodyMaterial(), bodyMaterial()]`. The paint mesh does the same over
    `[...decals(cfg)]` / `[...plaqueDecal(cfg)]`, with two `paintMaterial()`s that share **one** `drawAtlas()` texture
    (draw the atlas once and pass it in).
  - `group.userData.airframe = [bodyMaterials[0], paintMaterials[0]]`. `userData.tris` is unchanged.

- [ ] **Step 3: Give the twin its gear bay in `buildVenomJet`**: `venomjet-body` comes from `airframe(cfg)` only. A new
  mesh `venomjet-gear` comes from `mergeFrame(gearParts(cfg))` with the body's material, inside a group
  `venomjet-gearbay` that is added to `frame`. Set `userData.gear = bay` and `userData.aroundEye = [body, gear, paint]`,
  and add the gear's triangles to `userData.tris`.

- [ ] **Step 4: Check that the pure tests and the module still load**

Run: `node --test tests/*.test.mjs`
Expected: everything passes. venommesh.js is covered by the browser tests in Task 3.

- [ ] **Step 5: Commit**

```bash
git add venommesh.js
git commit -m "feat(plane): split the Venom's gear and mount into their own draw groups (#1994)"
```

### Task 3: Wire it into game.js and pin it in the browser test

**Files:** `game.js`, `tests/test_venom_flight.py`, `CHANGELOG.md`

**Interfaces:**
- Consumes: `gearDown` (Task 1), `group.userData.airframe` and `group.userData.gear` (Task 2).
- Produces: `VENOM_S.group`; `function showVenomAirframe(on: boolean): void`; `__mm.venom().airframe: boolean`
  (`VENOM_S.group.userData.airframe[0].visible`); `__mm.plane().gear: boolean | null` (`g.userData.gear?.visible ?? null`).

- [ ] **Step 1: Write the failing browser test** in `tests/test_venom_flight.py`, as a new test
  `test_the_venom_leaves_its_mount_and_folds_its_gear(server)` that uses the existing helpers (`open_page`, `board_at`,
  `plane`, `plane_pose`, `plane_sim`, `CAM_STEP`):

```python
        before = page.evaluate("() => window.__mm.venom()")
        board_at(page, VENOM_AT[0], VENOM_AT[1] + 12)
        boarded, gone = plane(page), page.evaluate("() => window.__mm.venom()")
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
        crashed, during = plane(page), page.evaluate("() => window.__mm.venom()")
        page.keyboard.press("KeyR"); wait_frames(page, 2)
        after_r = page.evaluate("() => window.__mm.venom()")
        board_at(page, VENOM_AT[0], VENOM_AT[1] + 12)
        again, again_venom = plane(page), page.evaluate("() => window.__mm.venom()")
    ...
    assert before["airframe"] is True and before["drawCalls"] == 2, before
    assert boarded["kind"] == "venom" and boarded["gear"] is True, boarded
    assert gone["airframe"] is False and gone["visible"] and gone["solidsOff"] == 0, gone
    assert high["gear"] is False, high
    assert seat["cockpit"] and seat["drawCalls"] == 0, seat
    assert chase_high["view"] == "chase" and chase_high["gear"] is False and chase_high["drawCalls"] == 2, chase_high
    assert low_from_up["gear"] is False, low_from_up        # 12 m: between 10 and 15, it keeps its state
    assert near_ground["gear"] is True, near_ground
    assert crashed["on"] and crashed["ground"] and crashed["gear"] is True, crashed
    assert during["airframe"] is False, during
    assert after_r["airframe"] is True, after_r
    assert again["gear"] is True and again_venom["airframe"] is False, (again, again_venom)
    assert not errors, errors
```

  The existing `test_e_by_the_venom_flies_the_jet_with_afterburner_and_back_out` changes in two places. Line 134 becomes
  `views[0]["drawCalls"] == 3 and views[3]["drawCalls"] == 3` (on the ground the gear is down: body, gear, paint).
  After getting out, it reads `out_venom = page.evaluate("() => window.__mm.venom()")` right after `out` and
  asserts `out_venom["airframe"] is True`.

- [ ] **Step 2: Run it and check that it fails**

Run: `python -m pytest tests/test_venom_flight.py -q` (foreground, with a generous timeout)
Expected: FAIL on the missing `airframe` / `gear` keys.

- [ ] **Step 3: Implement it in `game.js`**
  - Import `gearDown` from `./jet.js` beside `FLYERS` (game.js:51).
  - `venomBuild()` (game.js:1977): add `group: g` to `VENOM_S`. `__mm.venom` (game.js:4623): add
    `airframe: !!VENOM_S.group.userData.airframe[0].visible`. Leave `group` out of the returned object, because it is
    not serialisable: destructure it away.
  - `function showVenomAirframe(on)`: if there is no `VENOM_S`, do nothing. Otherwise set `visible = on` on each
    material in `VENOM_S.group.userData.airframe`.
  - `boardPlane` (game.js:8927): after `planeToStand()`, call `showVenomAirframe(false)` when `kind === 'venom'`.
  - `endPlane` (game.js:8943): on the `PLANE.kind !== 'cub'` line, also call `showVenomAirframe(true)`, and update the
    comment ("#1994: the twin goes, the Venom is back on its mount").
  - `syncPlaneP` (game.js:8922): after `drawPlane(s)`, set
    `const bay = PLANE.group?.userData.gear; if (bay) bay.visible = gearDown(bay.visible, s.ground, s.y - planeGround(s.x, s.z));`
  - `__mm.plane()` (game.js:9010): add `gear: g?.userData.gear ? g.userData.gear.visible : null`.
  - Add the test hook `window.__mm.planeCrash = () => { if (PLANE.on) planeCrash(); }` beside `__mm.planeSim`
    (none exists yet). The test in Step 1 calls it.

- [ ] **Step 4: Run the tests**

Run: `node --test tests/*.test.mjs && python -m pytest tests/test_venom_flight.py tests/test_venom.py tests/test_plane.py -q`
Expected: everything passes.

- [ ] **Step 5: Add the CHANGELOG entry** under `[Unreleased]` → `### Added`, with a timestamp from
  `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<timestamp>` Wer die **Venom** fliegt, nimmt sie vom Sockel: Das Gestell beim Restaurant steht leer, das **Fahrwerk** fährt in der Luft ein, und nach dem Aussteigen steht der Jet wieder auf seinem Sockel.
  - en: Flying the **Venom** takes her off her mount: the stand by the restaurant is empty, the **gear** retracts in the air, and after getting out the jet is back on its mount.
```

- [ ] **Step 6: Commit and push**

```bash
git add game.js tests/test_venom_flight.py CHANGELOG.md
git commit -m "feat(plane): the Venom leaves its mount when you fly it (#1994)"
git push
```

### Task 4: World fingerprint stays unchanged

**Files:** none (verification only)

- [ ] **Step 1: Run the fingerprint and the display Venom test** (foreground, slow, `timeout` ≥ 20 min)

Run: `python -m pytest tests/test_world_fingerprint.py tests/test_venom.py -q`
Expected: PASS with **no** re-recording. If a `geo/...` key for the Venom differs, the vertex order in Task 2 Step 2
changed: fix `buildVenom`, never the baselines.
