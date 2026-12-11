# Hatchback damage zones Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Hits land in a damage zone (front/rear/left/right); on the hatchback, front damage pops the hood, makes the front bumper hang and then fall off as debris (#1386).

**Architecture:** Pure zone and part-pose logic in `carzones.js`, a pure triangle splitter in `carparts.js`, the region boxes in `hatchback.js`. `game.js` carves the parts once when the hatchback model loads, passes the hit direction from the crash call sites, poses the parts every frame and drops the bumper as debris via `wreck.js`.

**Tech Stack:** Vanilla ES modules, three.js (already vendored via importmap), `node --test` for pure modules, pytest + Playwright for browser checks.

**Spec:** `docs/superpowers/specs/2026-12-11-hatchback-damage-zones-design.md`

## Global Constraints

- No new packages, no build step; pure modules have no three.js and no DOM.
- `assets/hatchback.glb` is **not** changed; `tests/hatchback_asset.test.mjs` must stay green unchanged.
- `P.dmg`, the HUD plate and the wreck at 100 % behave exactly as before (all of `tests/test_wreck.py` stays green).
- Game code goes in `game.js`, never in `index.html` (AGENT-NOTES #631).
- Zone thresholds: hood from front 0.40 (4° → 22° at 1.0), bumper hangs from 0.25 (tilt 14°), falls off from 0.75.
- Car frame as `wreck.js`: forward `(cos th, sin th)`, right `(-sin th, cos th)`, model +x forward, +y up, +z right.
- Playwright checks run in the foreground; commit and push before running them.
- CHANGELOG entry under `[Unreleased]`, timestamped with `TZ=Europe/Zurich date '+%F %H:%M'`, written for the player.

## Review Focus

- A landing or tip-over hit (no direction) must raise `P.dmg` but no zone — pinned in Task 4's Playwright test via `setDamage` (no zone) and in Task 1 (`zoneDamage(z, null, 0.3)` unchanged).
- A car change while the bumper lies on the road: the debris group must be freed / given back, not leak or reattach to the old car — pinned in Task 5 (`test_changing_the_car_drops_the_loose_bumper`).
- Sumo mode and an active wreck ignore hits (`hurt` returns early) — the zones must not move either; covered because `zoneDamage` is called inside `hurt` after the early return (Task 4 step 3).
- A non-hatchback car (no `parts`) must build and crash without errors — pinned in Task 4 (`test_compact_without_parts_still_takes_zone_damage`).
- `R` without a wreck keeps damage, zones and the popped hood — pinned in Task 5.

---

### Task 1: Zone and part-pose logic (`carzones.js`)

**Files:** `carzones.js`, `tests/carzones.test.mjs`

**Interfaces:**
- Produces: `ZONES: string[]`, `PARTS: { hoodFrom, hoodMin, hoodMax, bumperHang, bumperOff, hangTilt }` (angles in radians), `emptyZones(): {front, rear, left, right}`, `zoneOf(dirX: number, dirZ: number, th: number): 'front'|'rear'|'left'|'right'|null`, `zoneDamage(zones, zone|null, amount: number): zones` (new object), `partPose(zones, cfg = PARTS): { hood: number /*rad*/, bumper: 'on'|'hang'|'off', tilt: number /*rad, + = right end drops*/ }`.

- [ ] **Step 1: Write the failing tests** in `tests/carzones.test.mjs` (`node:test`, `assert/strict`, header comment like `tests/wreck.test.mjs`):

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PARTS, emptyZones, zoneOf, zoneDamage, partPose } from '../carzones.js';
const deg = (d) => d * Math.PI / 180;

test('zoneOf_HitAheadOfCarFacingEast_IsFront', () => assert.equal(zoneOf(1, 0, 0), 'front'));
test('zoneOf_HitBehind_IsRear', () => assert.equal(zoneOf(-1, 0, 0), 'rear'));
test('zoneOf_HitSouthOfCarFacingEast_IsRight', () => assert.equal(zoneOf(0, 1, 0), 'right'));
test('zoneOf_HitNorthOfCarFacingEast_IsLeft', () => assert.equal(zoneOf(0, -1, 0), 'left'));
test('zoneOf_CarFacingWestHitFromWest_IsFront', () => assert.equal(zoneOf(-1, 0, Math.PI), 'front'));
test('zoneOf_DiagonalTie_GoesToFrontOrRear', () => assert.equal(zoneOf(1, 1, 0), 'front'));
test('zoneOf_ZeroVector_IsNull', () => assert.equal(zoneOf(0, 0, 1), null));
test('zoneOf_NaN_IsNull', () => assert.equal(zoneOf(NaN, 0, 0), null));
test('zoneDamage_AddsAndClamps', () => {
  const z = zoneDamage(zoneDamage(emptyZones(), 'front', 0.7), 'front', 0.6);
  assert.deepEqual(z, { front: 1, rear: 0, left: 0, right: 0 });
});
test('zoneDamage_NullZoneOrNoAmount_Unchanged', () => {
  const z = emptyZones();
  assert.equal(zoneDamage(z, null, 0.3), z);
  assert.equal(zoneDamage(z, 'left', 0), z);
});
test('zoneDamage_DoesNotMutateInput', () => { const z = emptyZones(); zoneDamage(z, 'rear', 0.2); assert.equal(z.rear, 0); });
test('partPose_Pristine_HoodShutBumperOn', () => assert.deepEqual(partPose(emptyZones()), { hood: 0, bumper: 'on', tilt: 0 }));
test('partPose_FrontJustBelowHang_BumperOn', () => assert.equal(partPose({ ...emptyZones(), front: 0.249 }).bumper, 'on'));
test('partPose_FrontAtHang_BumperHangsRightEndDown', () => {
  const p = partPose({ ...emptyZones(), front: 0.25 });
  assert.equal(p.bumper, 'hang'); assert.equal(p.tilt, PARTS.hangTilt); assert.equal(p.hood, 0);
});
test('partPose_LeftTookMore_LeftEndDrops', () => assert.equal(partPose({ front: 0.3, rear: 0, left: 0.2, right: 0.1 }).tilt, -PARTS.hangTilt));
test('partPose_FrontAtHoodFrom_HoodAtMin', () => assert.equal(partPose({ ...emptyZones(), front: 0.4 }).hood, PARTS.hoodMin));
test('partPose_FrontFull_HoodAtMaxBumperOffNoTilt', () => {
  const p = partPose({ ...emptyZones(), front: 1 });
  assert.equal(p.hood, PARTS.hoodMax); assert.equal(p.bumper, 'off'); assert.equal(p.tilt, 0);
});
test('partPose_HoodRisesMonotonically', () => {
  const a = partPose({ ...emptyZones(), front: 0.5 }).hood, b = partPose({ ...emptyZones(), front: 0.8 }).hood;
  assert.ok(a > PARTS.hoodMin && b > a && b < PARTS.hoodMax);
});
test('PARTS_Values_FromTheSpec', () => assert.deepEqual(PARTS, { hoodFrom: 0.4, hoodMin: deg(4), hoodMax: deg(22), bumperHang: 0.25, bumperOff: 0.75, hangTilt: deg(14) }));
```

- [ ] **Step 2: Run** `node --test tests/carzones.test.mjs` — expected: FAIL, module not found.

- [ ] **Step 3: Implement `carzones.js`** (header comment `// #1386: damage per zone -- pure, no three.js, no DOM.`). `zoneOf`: `along = dirX*cos th + dirZ*sin th`, `side = -dirX*sin th + dirZ*cos th`; `|along| >= |side|` → front/rear by sign of `along`, else right/left by sign of `side`; `null` unless `Math.hypot(dirX, dirZ) > 1e-9`. `partPose`: hood linear from `hoodMin` at `hoodFrom` to `hoodMax` at 1; tilt `+hangTilt` unless `left > right`.

- [ ] **Step 4: Run** `node --test tests/carzones.test.mjs` — expected: all PASS.

- [ ] **Step 5: Commit** `feat(vehicles): damage zones and part poses as pure functions (#1386)`.

### Task 2: Region boxes and the triangle splitter (`carparts.js`, `hatchback.js`)

**Files:** `carparts.js`, `hatchback.js`, `tests/carparts.test.mjs`, `tests/hatchback.test.mjs`

**Interfaces:**
- Produces: `HATCHBACK.parts = { hood: { materials: ['Paint'], box: { x: [1.12, 2.25], y: [0.78, 1.20], z: [-0.92, 0.92] }, up: 0.5 }, bumper_front: { materials: ['Paint', 'Trim'], box: { x: [1.90, 2.35], y: [0.15, 0.60], z: [-1.06, 1.06] } } }` (model metres; first guesses from the accessor bounds, tuned in Task 3).
- Produces: `splitTriangles(positions: ArrayLike<number> /*xyz*/, index: ArrayLike<number>, parts: object, materialName: string): { rest: number[], [partName]: number[] }` — every part name is a key (empty array when nothing matched); a triangle goes to the first part (object key order) whose `materials` includes `materialName`, whose `box` contains its centroid (inclusive) and, when `up` is set, whose unit face normal (counter-clockwise winding, `(b-a)×(c-a)`) has `ny >= up`; otherwise to `rest`. Index order inside each array is kept.

- [ ] **Step 1: Write the failing tests** in `tests/carparts.test.mjs`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitTriangles } from '../carparts.js';
const PARTS = { hood: { materials: ['Paint'], box: { x: [1, 2], y: [0, 2], z: [-1, 1] }, up: 0.5 },
                bumper_front: { materials: ['Paint', 'Trim'], box: { x: [1.5, 3], y: [0, 0.5], z: [-1, 1] } } };
// tri 0: flat, normal (b-a)x(c-a) = +y, centroid (1.33, 1, 0.67) -> hood
// tri 1: same place, facing down -> rest (up check)
// tri 2: degenerate (no up check on the bumper), centroid (2.33, 0.2, 0.33) -> bumper_front
// tri 3: centroid (-1, 1, 0) -> rest
const POS = [1,1,0, 1,1,1, 2,1,1,   1,1,0, 2,1,1, 1,1,1,   2,0.2,0, 3,0.2,1, 2,0.2,0,   -1,1,0, -1,1,1, -1,1,-1];
const IDX = [0,1,2, 3,4,5, 6,7,8, 9,10,11];

test('splitTriangles_PaintMesh_SortsByBoxAndNormal', () => {
  assert.deepEqual(splitTriangles(POS, IDX, PARTS, 'Paint'), { rest: [3,4,5, 9,10,11], hood: [0,1,2], bumper_front: [6,7,8] });
});
test('splitTriangles_TrimMesh_OnlyPartsListingTrim', () => {
  assert.deepEqual(splitTriangles(POS, IDX, PARTS, 'Trim'), { rest: [0,1,2, 3,4,5, 9,10,11], hood: [], bumper_front: [6,7,8] });
});
test('splitTriangles_OtherMaterial_AllRest', () => {
  assert.deepEqual(splitTriangles(POS, IDX, PARTS, 'Glass'), { rest: IDX, hood: [], bumper_front: [] });
});
```

Add to `tests/hatchback.test.mjs`:

```js
test('hatchbackParts_HoodAndFrontBumper_InFrontOfTheWindscreen', () => {
  assert.deepEqual(Object.keys(HATCHBACK.parts), ['hood', 'bumper_front']);
  assert.deepEqual(HATCHBACK.parts.hood.materials, ['Paint']);
  assert.ok(HATCHBACK.parts.hood.box.x[0] >= 1.07);           // the glass ends at x 1.07: the windscreen stays in the body
  assert.ok(HATCHBACK.parts.bumper_front.box.y[1] <= 0.61);   // below the head lamps (LampHead min y 0.61)
});
```

- [ ] **Step 2: Run** `node --test tests/carparts.test.mjs tests/hatchback.test.mjs` — expected: FAIL.
- [ ] **Step 3: Implement** `carparts.js` (pure, header comment with #1386) and add `parts` to `HATCHBACK` in `hatchback.js` with the values above.
- [ ] **Step 4: Run** `node --test tests/*.test.mjs` — expected: all PASS (including the untouched `hatchback_asset.test.mjs`).
- [ ] **Step 5: Commit** `feat(vehicles): carve regions for hood and front bumper (#1386)`.

### Task 3: Carve the parts when the hatchback loads

**Files:** `game.js`, `tests/test_damage_zones.py`

**Interfaces:**
- Consumes: `splitTriangles` (Task 2), `VEHICLES.hatchback.parts`.
- Produces in `game.js`: `carveParts(root, parts)` (called at the end of `prepareGltfScene` when `def.parts`); groups named `hood` and `bumper_front` under the model root, `userData = { home: Vector3, halfWidth: number, tris: number }`; in `buildGltfVehicle`: `g.userData.parts = { hood, bumper, bumperHome: { parent, position, quaternion }, debris: null }` or `null` when the model has no parts. `__mm.damage()` gains `parts: { hood: number, bumper: 'on'|'hang'|'off', bumperOnCar: boolean, hoodTris: number, bumperTris: number } | null`.

- [ ] **Step 1: Write the failing Playwright test** `tests/test_damage_zones.py` (copy `open_hand`, `dmg`, `ARGS`, routes from `tests/test_wreck.py`; select the hatchback the way `tests/test_hatchback.py::use_hatchback` does after `await window.__mm.loadVehicle('hatchback')`):

```python
def test_hatchback_has_carved_hood_and_bumper(server):
    with sync_playwright() as p:
        b, page, errors = open_hand(p, server)
        use_hatchback(page)
        parts = dmg(page)["parts"]
        stats = page.evaluate("() => window.__mm.gltfVehicle()")
        b.close()
    assert parts["hoodTris"] >= 100 and parts["bumperTris"] >= 100, parts
    assert parts["hood"] == 0 and parts["bumper"] == "on" and parts["bumperOnCar"], parts
    assert 15000 <= stats["tris"] <= 25000, stats   # carving moves triangles, it adds none worth counting
    assert not errors, errors
```

- [ ] **Step 2: Commit and push**, then run `pytest tests/test_damage_zones.py -k carved -x` in the foreground — expected: FAIL (`parts` missing).
- [ ] **Step 3: Implement `carveParts`**: for each mesh under the `body` node whose material name is listed by some part, call `splitTriangles` with the mesh's position array and index, `setIndex(rest)` on the mesh's geometry; for every non-empty part list, clone the geometry, `setIndex(list)`, translate by `-pivot`, mesh with the same material, `userData.sharedGeo = true`, into the part's `Group` (create once per part, `position = pivot`, added to the model root). Pivots from the part's carved vertices (Box3 over the used indices): hood `(min.x, max.y, 0)`, bumper box centre; `halfWidth = (max.z - min.z) / 2`; `tris` = triangle count. Re-count `e.tris` unchanged. Extend `__mm.damage()` with `parts` (Task 5 fills `hood`/`bumper` from the pose; until then report `0`/`'on'`).
- [ ] **Step 4: Tune the boxes** in `hatchback.js`: render the hatchback with the hood and bumper groups hidden (`page.evaluate` toggling `.visible`) from front-three-quarter, compare with them shown; the hood must be the panel between windscreen and grille, the bumper the cover below the lamps. Adjust only the numbers in `HATCHBACK.parts`; keep Task 2's `hatchback.test.mjs` bounds true.
- [ ] **Step 5: Run** `pytest tests/test_damage_zones.py -k carved -x` and `pytest tests/test_hatchback.py -x` — expected: PASS. **Commit** `feat(vehicles): split the hatchback's hood and bumper at load (#1386)`.

### Task 4: Hit direction at the call sites, zones on `P`, one repair

**Files:** `game.js`, `tests/test_damage_zones.py`

**Interfaces:**
- Consumes: `emptyZones`, `zoneOf`, `zoneDamage` (Task 1).
- Produces in `game.js`: `P.zones` (init `emptyZones()`), `crashHit(strength, dirX = 0, dirZ = 0)`, `hurt(amount, zone = null)`, `repairCar()` (sets `P.dmg = 0`, `P.zones = emptyZones()`, calls `restoreParts()` — a no-op stub until Task 5), `__mm.damage().zones`, `__mm.slideSim(x, z, th, vx, vz, secs)` (places the car like `__mm.sim` with no keys, then sets `P.vx/P.vz` and steps `stepCar(1/60)` `secs*60` times; returns `__mm.damage()`).

- [ ] **Step 1: Write the failing tests** (append to `tests/test_damage_zones.py`; `HEAD_ON = "(v) => window.__mm.sim(1236.5, -127, Math.PI, v, 1.6, [])"` from `test_wreck.py`):

```python
def test_head_on_wall_hit_goes_to_the_front_zone(server):
    ...  # use_hatchback, setDamage(0), page.evaluate(HEAD_ON, 15)
    assert z["front"] == pytest.approx(d["dmg"]) and d["dmg"] > 0.05
    assert z["rear"] == z["left"] == z["right"] == 0

def test_side_hit_goes_to_a_side_zone_and_spares_the_front(server):
    ...  # setDamage(0); slideSim(x just east of the island, -127, -Math.PI / 2, -15, 0, 0.5) -- car faces north, slides west into it
    assert z["left"] > 0.05 and z["front"] == 0 and z["rear"] == 0, z

def test_set_damage_without_direction_moves_no_zone(server):
    ...  # setDamage(0.5)
    assert d["dmg"] == pytest.approx(0.5) and all(v == 0 for v in d["zones"].values())

def test_compact_without_parts_still_takes_zone_damage(server):
    ...  # default start car is NOT switched (or switch to the compact): HEAD_ON(15)
    assert d["zones"]["front"] > 0 and d["parts"] is None and not errors

def test_wreck_respawn_clears_the_zones(server):
    ...  # HEAD_ON at 25 m/s until wrecked (loop ≤ 8), wait for the respawn (as test_wreck_sequence does)
    assert d["dmg"] == 0 and all(v == 0 for v in d["zones"].values())
```

Tune the side-hit spot so the car is within ~1 m of the island when it starts (grip kills a sideways slide within a fraction of a second).

- [ ] **Step 2: Commit and push**, run `pytest tests/test_damage_zones.py -x` — expected: the new tests FAIL.
- [ ] **Step 3: Implement**: `hurt` keeps its early return (`NET.sumo || WRECK_S.on || !(amount > 0)`), then `P.dmg = …; P.zones = zoneDamage(P.zones, zone, amount);`. `crashHit` passes `zoneOf(dirX, dirZ, P.th)`. In `collide()` call `crashHit(s, -wx, -wz)`; in `netBump()` the relayed hit `crashHit(s, -n.x, -n.z)` (use whatever field names `hitNormal` returns), the own contact `crashHit(s, -hit.nx, -hit.nz)`. `landHit` and `stepTipping` stay without direction. Replace the game-side `P.dmg = 0` writes in the repair gift (`startGift`), `startRace`, `applySurprise`'s repair branch, the delivery start and `endWreck` with `repairCar()`; leave `pushAt`, `spotBlocked`, `raceNow` and `setDamage` as they are except that `setDamage` also resets the zones (`P.zones = emptyZones()` before `hurt(d)`).
- [ ] **Step 4: Run** `pytest tests/test_damage_zones.py tests/test_wreck.py -x` and `node --test tests/*.test.mjs` — expected: PASS. **Commit** `feat(vehicles): every directional hit lands in a damage zone (#1386)`.

### Task 5: Pose the parts, drop the bumper, restore on repair

**Files:** `game.js`, `wreck.js`, `tests/wreck.test.mjs`, `tests/test_damage_zones.py`

**Interfaces:**
- Consumes: `partPose` (Task 1), `g.userData.parts` (Task 3), `repairCar` (Task 4), `stepDebris` (existing).
- Produces: `detachPart({ lx, ly, lz, r }, car: { x, y, z, th, vx, vz, scale })` in `wreck.js` → debris state like `detachWheels`' (`{ x, y, z, vx, vy, vz, r, spin: 0, still: false }`) with world position from the model-local point, velocity `car + 1.5 m/s forward`, `vy = 2`, `r = scale * r`; in `game.js`: `drawParts()`, `stepPartDebris(dt)`, `restoreParts()`.

- [ ] **Step 1: Write the failing tests.** In `tests/wreck.test.mjs`:

```js
test('detachPart_FrontPointOfCarFacingEast_InFrontMovingForwardAndUp', () => {
  const d = detachPart({ lx: 2, ly: 0.4, lz: 0, r: 0.2 }, { x: 10, y: 1, z: 5, th: 0, vx: 3, vz: 0, scale: 1 });
  assert.deepEqual([d.x, d.y, d.z, d.vx, d.vy, d.vz, d.r, d.spin, d.still], [12, 1.4, 5, 4.5, 2, 0, 0.2, 0, false]);
});
test('detachPart_RightPointOfCarFacingSouth_LandsWest', () => {
  const d = detachPart({ lx: 0, ly: 0, lz: 1, r: 0.2 }, { x: 0, y: 0, z: 0, th: Math.PI / 2, vx: 0, vz: 0, scale: 2 });
  assert.ok(Math.abs(d.x + 2) < 1e-9 && Math.abs(d.z) < 1e-9 && d.r === 0.4);
});
```

In `tests/test_damage_zones.py`:

```python
def test_rising_head_on_crashes_pop_the_hood_hang_then_drop_the_bumper(server):
    # use_hatchback; setDamage(0); HEAD_ON at 12, 15, 18, 21, 24 m/s ... (repeat the last speed) until bumper == 'off',
    # recording parts after each crash; stop early if wrecked (then fail with the recorded list)
    assert seen_hang_before_off and hood_max > 0 and final["bumper"] == "off" and not final["bumperOnCar"]
    assert hood values never decrease along the run

def test_side_hit_leaves_hood_and_bumper_untouched(server):
    ...  # slideSim as in Task 4
    assert parts["hood"] == 0 and parts["bumper"] == "on" and parts["bumperOnCar"]

def test_wreck_respawn_restores_hood_and_bumper(server):
    ...  # crash until bumper off, then on to the wreck and the respawn
    assert parts["hood"] == 0 and parts["bumper"] == "on" and parts["bumperOnCar"]

def test_r_without_a_wreck_keeps_the_popped_hood(server):
    ...  # front damage ≥ 0.4 via HEAD_ON, press KeyR (as test_wreck.py::test_r_without_a_wreck_keeps_the_damage)
    assert parts["hood"] > 0

def test_changing_the_car_drops_the_loose_bumper(server):
    ...  # bumper off, setVehicle(compact), setVehicle(hatchback) ; no page errors
    assert d["parts"]["bumper"] == "off" and not d["parts"]["bumperOnCar"] and not errors
```

- [ ] **Step 2: Commit and push**, run `node --test tests/wreck.test.mjs` and `pytest tests/test_damage_zones.py -x` — expected: new tests FAIL.
- [ ] **Step 3: Implement.** `drawParts()` next to the per-frame `drawWheels()` call in the loop: no-op without `car.userData.parts`; `pose = partPose(P.zones)`; `hood.rotation.z = pose.hood`; bumper on the car: `rotation.x = pose.tilt`, `position.y = home.y - Math.sin(Math.abs(pose.tilt)) * halfWidth`; when `pose.bumper === 'off'` and the bumper is still on the car: if this car took the hit (`debris === null` and the frame is live) `scene.attach(bumper)` and `debris = detachPart(...)` from the bumper's home (`r` = 0.12), else (fresh build already 'off') `bumper.visible = false`. `stepPartDebris(dt)` (called from `stepWreck` outside its `if`): `stepDebris` without applying `spin`, write the position. `restoreParts()` (from `repairCar()` and `endWreck()`): put the bumper back into `bumperHome.parent` with its home position/quaternion, `visible = true`, hood rotation 0, `debris = null`. `buildCar` → `freeCar`: if the old car's bumper lies in the scene, remove it from the scene before the clear (its geometry is shared, do not dispose). Fill `__mm.damage().parts` from the live pose and `bumperOnCar = bumper.parent !== scene && bumper.visible`.
- [ ] **Step 4: Run** `node --test tests/*.test.mjs`, `pytest tests/test_damage_zones.py tests/test_wreck.py tests/test_hatchback.py -x` — expected: PASS. **Commit** `feat(vehicles): the hatchback's hood pops and its bumper hangs, then falls off (#1386)`.

### Task 6: Changelog, screenshots, follow-ups

**Files:** `CHANGELOG.md`

- [ ] **Step 1:** Add under `[Unreleased]` (newest first), timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:
  ``- `<timestamp>` Crash the **Hatchback** nose-first: the **hood** pops up and the **front bumper** hangs, then falls off. Side hits leave the front alone.``
- [ ] **Step 2:** Take before/after screenshots (pristine, hood popped + bumper hanging, bumper on the road) in the Original and Smooth looks with Playwright; attach them to the PR body.
- [ ] **Step 3:** In the PR body, list the follow-ups from the spec's non-goals (dents, glass, headlights, handling per zone, multiplayer sync of zones and parts, the other cars).
- [ ] **Step 4:** Run `node --test tests/*.test.mjs` once more — expected: PASS. **Commit** `docs(changelog): hatchback crash damage (#1386)`.
