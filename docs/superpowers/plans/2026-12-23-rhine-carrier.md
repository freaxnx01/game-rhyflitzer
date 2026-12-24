# Aircraft Carrier on the Rhine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An Essex-class carrier lies in the Rhine at Sisslerfeld while the player flies the Super Cub or the Venom. The Cub lands freely on it. The Venom lands with an automatic hook on four wires, or gets a bolter. A catapult on K launches either plane again.

**Architecture:**
- `carrier.js` is a pure, node-tested module: the deck frame, the deck footprint and height, the solid boxes, the hook trigger, the swept wire catch, the catapult kinematics.
- `carriermesh.js` builds the three.js group lazily from the same numbers.
- `game.js` wires it in around `stepPlane`, as state changes: deck ground, strip check, hit boxes, trap, bolter and catapult. `plane.js` only maps K to `'catapult'`.

**Tech Stack:** Vanilla ES modules, three.js r187, `node --test`, Playwright (pytest) on the GPU browser.

**Spec:** `docs/superpowers/specs/2026-12-23-rhine-carrier-design.md`

## Global Constraints

- Use Test-Driven Development for every task: write a failing test first, watch it fail, implement minimally to pass, verify green.
- Berth: centre `(850, -524.5)`, heading `th = 0` (bow east, landings from the west heading east), water level 5.50, flight deck `16` m above the water. Length `267` m, flight deck `33` m wide, `45` m over all.
- Visible only while `PLANE.on`. Never in 1952 (`ERA.on`) or the future (`FUTURE.on`). No map marker, no J row, no toast announcing it.
- Built lazily on the first boarding, like `buildVenomJet` in `seatInPlane`. Hidden, never rebuilt, after that.
- Everything the player reads is in `strings.js`, in both `en` and `de`. CHANGELOG entry in de with an indented `- en:` line, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, 1–3 bold keywords, keys in `<kbd>`.
- No change to runway or road landing verdicts. No new physics in `plane.js` `stepAir`.
- The catapult key is `KeyK`: in plane mode it is car-only and blocked today (`PLANE_BLOCKED`, `plane.js:296`). In the car it stays the trip reset (`controls.js:42`).
- Browser tests run in the foreground: `direnv exec /home/freax/repos/github/freaxnx01/public systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0 python3 -m pytest -q -p no:cacheprovider <files>`. Node: `node --test tests/<file>.test.mjs`. Run the full node suite (`node --test tests/*.test.mjs`) before the last commit.
- Commits reference `#2140` and end with the session's Co-Authored-By / Claude-Session lines.

## Review Focus

1. **A Venom that lands from the east, sideways, or touches down past the last wire** gets a bolter, never a catch. Pinned in Task 1 (`wireCaught` heading and range tests) and Task 4 (browser bolter test).
2. **Flying into the hull side or the island** at low height is a crash, not a landing. Rolling into a parked Venom is a hit. Pinned in Task 1 (`carrierBoxes`) and Task 3 (browser hull-hit test).
3. **Leaving the plane (E), R to the stand, J, or a crash while on the deck or mid-catapult** leaves no stuck trap or catapult state, and the carrier hides when the plane mode ends. Pinned in Task 5 (reset test).
4. **Pressing K anywhere other than standing on the deck** does nothing harmful: in the air, on the runway, or rolling on the deck. Pinned in Task 5.
5. **Runway and road landings are unchanged** by the deck ground and strip changes. Pinned in Task 3 (existing `tests/test_plane.py` landing tests stay green, plus one node test that `onDeck` is false at the runway).

---

### Task 1: Pure carrier module

**Files:** `carrier.js`, `tests/carrier.test.mjs`

**Interfaces:**
- Produces, all exported from `carrier.js`:
  - `CARRIER = { x: 850, z: -524.5, th: 0, len: 267, deckW: 33, beam: 45, deckAbove: 16, water: 5.5, wires: [40, 52, 64, 76], wireHalf: 12, hookBack: 6, catchHead: 0.35, hookReach: 1500, hookAgl: 150, island: { along: 150, cross: 14, hl: 25, hw: 5, h: 22 }, parked: [{ along: 200, cross: 8 }, { along: 222, cross: 8 }, { along: 244, cross: 8 }], cat: { along: 170, cross: -6, stroke: 90, over: 1.15 } }`. `along` is metres from the stern towards the bow. `cross` is metres to starboard, which is +z when `th = 0`, z being south.
  - `deckFrame(x, z) → { along, cross }`
  - `onDeck(x, z) → boolean`: `0 ≤ along ≤ len` and `|cross| ≤ deckW / 2`
  - `deckY(water = CARRIER.water) → number`: `water + deckAbove`
  - `deckPoint(along, cross) → { x, z }`: the inverse of `deckFrame`
  - `carrierBoxes(water) → Array<{ x, z, hw, hd, c, s, h, carrier: true }>`, in `planeHitBox`'s format (`plane.js:279`, `h` is the absolute top y):
    - the hull, with top `deckY - 0.5`;
    - the island, with top `deckY + island.h`;
    - one box per parked jet (about 6 × 6 m, top `deckY + 4`).
  - `hookDown(s) → boolean`: within `hookReach` of `(x, z)` and `s.y - deckY() < hookAgl`
  - `wireCaught(prev, s) → number | null`: the index of the first wire whose `along` lies between the hook's `along` at prev and at s (hook `along` = plane `along - hookBack`). It requires all of: `s.ground` on the deck, `|cross| ≤ wireHalf`, and `|wrap(s.th - th)| ≤ catchHead`. It returns `null` otherwise, including when the hook has passed every wire.
  - `catapultAccel(cfg) → number`: `(cfg.vLiftAuto * cat.over)² / (2 * cat.stroke)`
  - `catapultStart() → { x, z, th }`: `deckPoint(cat.along, cat.cross)`, `th: CARRIER.th`

- [ ] **Step 1: Write the failing tests** in `tests/carrier.test.mjs`:
  - `deckFrame` and `deckPoint` round-trip. The stern centre `(716.5, -524.5)` gives `{ along: 0, cross: 0 }`.
  - `onDeck`: true at the centre and at `deckPoint(260, 15)`; false at `cross` 17, at `along` -1, at 268, and at the runway centre `(-1269, 4629)`.
  - `deckY()` is `21.5`.
  - `carrierBoxes(5.5)`:
    - `planeHitBox(boxes, 850, -524.5, 21.0)` hits the hull;
    - at `y` 21.5 (on the deck) the centre is clear;
    - `deckPoint(150, 14)` at `y` 30 hits the island;
    - `deckPoint(200, 8)` at `y` 23 hits a parked jet.
  - `hookDown`: true at `(300, -524.5, y: 60)`; false at `y` 200 or at `x` -1000.
  - `wireCaught`:
    - catches wire index 1 when the hook moves from `along` 50 to 54 on the deck heading east;
    - catches index 0 when touching down at hook `along` 30 and rolling over 40;
    - returns `null` for hook `along` 80 → 90 (past the last wire), for heading `th = π` or `0.5`, for `cross` 13, and in the air (`ground: false`).
  - `catapultAccel(JET)` gives about `16.8` (JET `vLiftAuto` 48), and `catapultAccel(PLANE)` matches the formula.
- [ ] **Step 2: Run** `node --test tests/carrier.test.mjs`. Expected: FAIL, the module is not found.
- [ ] **Step 3: Implement** `carrier.js` with the exports above. It is pure: no DOM, no three.js. Import `planeHitBox` only in the test.
- [ ] **Step 4: Run** `node --test tests/carrier.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(carrier): pure deck, boxes, hook, wire catch and catapult math (#2140)`.

### Task 2: Carrier mesh

**Files:** `carriermesh.js`, `tests/test_carrier.py`

**Interfaces:**
- Consumes: `CARRIER`, `deckY`, `deckPoint` (Task 1). `buildVenomJet` (`venommesh.js:331`). The `planemesh.js` helpers (`box`, `merged`, `painted`, `slab`, …).
- Produces: `buildCarrier(water) → THREE.Group`, named `'carrier'`, at world `(x, 0, z)`, rotated `-th`. It has:
  - `userData.wires`: 4 meshes named `'carrier-wire-<i>'`, with rest scale 1.
  - `userData.parked`: 2–3 Venom groups in naval grey.

  The hull is grey, the deck is weathered light wood with white and yellow line markings, and the island and funnel stand to starboard. The group is `visible = false` when returned. Aim for a few draw calls: one vertex-coloured merged mesh for hull, deck and island, plus the wires and the parked jets.

- [ ] **Step 1: Write the failing browser test** `test_carrier_builds_lazily_and_stands_on_the_water` in a new `tests/test_carrier.py`, reusing `open_page`, `needs_world` and `jump_into` from `test_plane.py`:
  - before boarding, `window.__mm.carrier()` is `{ built: false, shown: false }`;
  - after `jump_into(page, "Venom (ready")`, it reports `built: true, shown: true, wires: 4, parked >= 2`, and `deckY ≈ 21.5 ± 0.6` (read from the mesh's deck top);
  - `errors == []`.
- [ ] **Step 2: Run** it. Expected: FAIL, `__mm.carrier` is not a function.
- [ ] **Step 3: Implement** `buildCarrier` in `carriermesh.js`, plus the minimal `game.js` hook `window.__mm.carrier()` and a lazy build in `seatInPlane` (full visibility rules follow in Task 3).
- [ ] **Step 4: Run** the test. Expected: PASS.
- [ ] **Step 5: Commit** `feat(carrier): Essex-style carrier mesh with wires and parked Venoms (#2140)`.

### Task 3: Visibility, deck ground, Cub landing, collisions

**Files:** `game.js`, `tests/test_carrier.py`

**Interfaces:**
- Consumes: `onDeck`, `deckY`, `carrierBoxes` (Task 1), `buildCarrier` (Task 2).
- Produces:
  - `carrierActive() → boolean`: built and `PLANE.on && !ERA.on && !FUTURE.on`.
  - `planeGround(x, z)` returns `deckY()` when `carrierActive() && onDeck(x, z)`, otherwise unchanged (`game.js:9808`).
  - The touchdown strip check in `stepPlaneMode` also accepts `carrierActive() && onDeck(s.x, s.z)`.
  - The hit boxes passed to `planeHitBox` include `carrierBoxes(CARRIER.water)` while it is active.
  - `__mm.carrier()` gains `active`.

- [ ] **Step 1: Write the failing browser tests** in `tests/test_carrier.py`:
  - `test_shown_only_while_flying`:
    - after boarding, `shown` is true;
    - after `planeCrash` → stand → E (leave), `shown` is false;
    - with `Ctrl+Y` (1952) and boarding, it is not shown.
  - `test_cub_lands_freely_on_the_deck`:
    - board the Cub;
    - `planePose({ x: deckPoint(20,0).x, z: -524.5, agl: 6, v: 20, vy: -1.5, th: 0, throttle: 0 })`, with the coordinates computed in the test;
    - `planeSim(12, ['AltLeft'])`;
    - `ground` is true, `last == 'landed'`, `y ≈ 21.5`, the plane is still `onDeck`, and `crashes` is unchanged.
  - `test_flying_into_the_hull_side_is_a_crash`: pose the plane west of the stern at `y` 15, heading east at 40 m/s, sim 3 s; `crashes` goes up by 1.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement** the Produces above in `game.js`:
  - show the carrier in `seatInPlane` when `!ERA.on && !FUTURE.on`;
  - hide it in `endPlane`;
  - add the deck to `planeGround`, to the strip check and to the hit boxes.
- [ ] **Step 4: Run** `tests/test_carrier.py` and `tests/test_plane.py`. Expected: all PASS, with runway and road landings unchanged.
- [ ] **Step 5: Commit** `feat(carrier): the carrier lies in the Rhine while flying, the Cub lands on its deck (#2140)`.

### Task 4: Hook, wire catch with jolt, bolter

**Files:** `game.js`, `strings.js`, `tests/test_carrier.py`

**Interfaces:**
- Consumes: `hookDown`, `wireCaught` (Task 1), `userData.wires` (Task 2), `carrierActive` (Task 3).
- Produces:
  - `PLANE.trap = { wire, t }` while catching, otherwise `null`. Over `TRAP_S = 1.0` s, `v` falls linearly to 0 while the plane stays on its line. The caught wire's mesh stretches forward with the plane, and the camera gets a forward pitch kick that decays within the trap.
  - `PLANE.bolter = true` from a Venom touchdown on the deck that catches no wire, until it is airborne or off the deck. While set, the Venom's `input.throttle` is clamped to `≥ 0` before `stepPlane`, so `stepGround` never brakes (`plane.js:74`).
  - Strings: `wireCaught: n => 'Wire ' + n + ' caught!'` / `'Seil ' + n + ' gefangen!'` (n is 1-based), `bolter: 'Bolter – go around!'` / `'Bolter – durchstarten!'`. Follow the existing parametrised `tr` keys (for example `camera`).
  - `__mm.carrier()` gains `hook` (Venom only: `hookDown(PLANE.st)`), `trap` and `bolter`.
- Only for `PLANE.kind === 'venom'`. The Cub keeps Task 3's free landing.

- [ ] **Step 1: Write the failing browser tests**:
  - `test_venom_catches_a_wire_and_stops_hard`:
    - via J "Venom (ready", then pose at hook `along` 30, on the deck at `agl` 0.3, `v` 45, `vy` -1, heading east;
    - sim 2 s;
    - the toast matches `Wire [1-4] caught!`, `v < 0.5` within 1.3 s of sim time, the plane is still `onDeck`, and `crashes` is unchanged;
    - the stop distance is `< 35` m.
  - `test_venom_past_the_wires_is_a_bolter_and_rolls_off_without_throttle`:
    - pose at hook `along` 100, `v` 40, heading east, throttle 0;
    - sim with `['AltLeft']` held;
    - the toast is `'Bolter – go around!'` and the plane ends in a crash (off the bow into the water). With Space held instead, the plane is airborne past the bow.
  - `test_venom_from_the_east_never_catches`: the same as the first test, but heading `th = π` from the bow end. The result is a bolter.
  - `test_hook_lowers_near_the_carrier`: `hook` is false at the stand and true at `(300, -524.5, agl 60)`.
- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement** the trap, the bolter, the jolt and the strings in `stepPlaneMode` around the touchdown block (`game.js`, the `!prev.ground && s.ground` branch) and after each step for `wireCaught(prev, PLANE.st)`.
- [ ] **Step 4: Run** `tests/test_carrier.py`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(carrier): the Venom's hook catches a wire with a jolt, or it is a bolter (#2140)`.

### Task 5: Catapult on K

**Files:** `plane.js`, `game.js`, `strings.js`, `tests/plane.test.mjs`, `tests/test_carrier.py`

**Interfaces:**
- Consumes: `catapultStart`, `catapultAccel`, `CARRIER.cat` (Task 1); `carrierActive`, `PLANE.trap`, `PLANE.bolter` (Tasks 3–4).
- Produces:
  - `planeKeyAction('KeyK', grounded)` returns `'catapult'`, and `KeyK` leaves `PLANE_BLOCKED`.
  - `pressCatapult()` in `game.js`:
    - it acts only when `carrierActive()`, on the deck, `ground` and `v < 0.5`;
    - it puts the plane at `catapultStart()` and sets `PLANE.cat = { on: true }`.
  - While `PLANE.cat.on` and throttle ≥ 0.9:
    - `v += catapultAccel(cfg) * dt` along `th = 0`, on the catapult line, until the plane passes the bow (`along > len`);
    - then `cat` clears and the normal flight model continues (`v ≥ vLiftAuto`, so it lifts by itself).
    - Below throttle 0.9 it waits on the catapult.
  - Strings: `catReady: 'Catapult: full throttle, then K'` / `'Katapult: Vollgas, dann K'`. It is toasted once each time the plane comes to rest on the deck.
  - `E`, `R`, `J`, a crash and `endPlane` clear `trap`, `bolter` and `cat`.
- The key bar or hint for the plane mentions K only while on the deck. Follow how the plane hints are rendered.

- [ ] **Step 1: Write the failing tests**:
  - in `tests/plane.test.mjs`: `planeKeyAction('KeyK', true) === 'catapult'`, and `'KeyK'` is not in `PLANE_BLOCKED`;
  - in `tests/test_carrier.py`:
    - `test_catapult_launches_the_venom_off_the_bow`: after a caught wire, press K, hold Space, sim 6 s. The plane is airborne east of the bow, `v ≥ 48`, and there is no crash.
    - `test_catapult_launches_the_cub_too`: the same for the Cub after a free landing.
    - `test_k_does_nothing_off_the_deck`: K in the air and on the runway changes nothing, and `cat` stays falsy.
    - `test_leaving_or_resetting_clears_the_carrier_state`: R mid-catapult and E after a trap leave `trap`, `bolter` and `cat` cleared, and the carrier is hidden after E.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** the Produces above.
- [ ] **Step 4: Run** `node --test tests/plane.test.mjs tests/carrier.test.mjs`, then `tests/test_carrier.py`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(carrier): catapult launch on K from the deck (#2140)`.

### Task 6: CHANGELOG, fingerprints, full verification

**Files:** `CHANGELOG.md`; `tests/fingerprints/*` only if the fingerprint test shows a changed key.

- [ ] **Step 1:** Run `tests/test_world_fingerprint.py`. The carrier is built lazily, so no key should move. If one moves because a shared helper changed, re-record only that key, the way PR#2489 did.
- [ ] **Step 2:** Add the CHANGELOG entries under `[Unreleased]`: one under `### Added` for the carrier, and one under `### Fixed` saying planes can now fly under bridges (Task 7). For the carrier entry, written for the player. Mention the carrier at Sisslerfeld while flying, landing the Venom with the hook (<kbd>K</kbd> for the catapult) and the Cub landing freely. Keep the surprise vague: say there is something on the Rhine to find, not where.
- [ ] **Step 3:** Run the full node suite and `tests/test_carrier.py tests/test_plane.py tests/test_venom.py`. Expected: all PASS.
- [ ] **Step 4: Commit** `docs(changelog): aircraft carrier on the Rhine (#2140)`.

### Task 7: Fly under bridges (runs after Task 5, before Task 6)

User report: with the Venom, slow and just above the water between two piers of the Fridolinsbrücke, every attempt crashes. Cause: `planeGround(x, z)` (`game.js`) asks `WV.skyGroundAt`. That is `groundH(x, z, 1e4)` (`hochrhein-ground.js:35`), so a bridge deck counts as the ground beneath it, and a plane below the deck is "in the ground".

**Files:** `game.js`, `plane.js`, `jet.js` (only if a height value is needed there), `tests/plane.test.mjs`, `tests/test_plane.py`

**Interfaces:**
- Consumes: `planeGround` as left by Task 3 (deck branch first).
- Produces:
  - `planeGround(x, z, y = Infinity)`. Off the carrier deck it returns `WV.groundAt(x, z, y)` for a finite `y`, and keeps `WV.skyGroundAt(x, z)` for `y = Infinity`. Every call inside the plane step (`stepPlaneMode`, `planeHitBox` context, touchdown, the HUD's R and the gauges) passes the plane's current `y`. Stand and start poses keep the default.
  - A bridge box blocks the plane from the deck's underside as well. In `plane.js` `solidAt`, a bridge is solid for `y ≥ o.y0 - cfg.topH` up to `o.y0 + cfg.railTop`, where `topH` is the plane's height above its datum (the Cub about 2.0, the Venom about 2.0; use the meshes' real top). A tail or canopy that would strike the deck is then a hit. The outcome comes from `hitOutcome`: bridges only damage, so a deep strike that runs the damage up still ends in a crash.

- [ ] **Step 1: Write the failing tests**:
  - in `tests/plane.test.mjs`:
    - `planeHitBox` with a bridge box `{ bridge: true, y0: 12, … }` hits at `y = 10.5` (the top 2 m strikes the deck) and does not hit at `y = 9` (clear underneath);
    - the existing parapet case still hits at `y = 12.5`.
  - in `tests/test_plane.py`: `test_the_venom_flies_under_the_fridolinsbruecke`.
    - Via J "Venom (ready", `planePose` west of the Fridolinsbrücke landmark `(-1399.9, 480.7)`, between the piers on the river line (find a clear gap from the bridge's road pieces `(-1463, 459)–(-1337, 502)`). Use `agl` about 3 over the water, `v` about 40, and a heading crossing under the deck.
    - Sim 4 s with throttle held.
    - Assert: `crashes` unchanged, the plane is past the bridge line, and it is not on the ground.
    - The same pose 4 m higher, so the canopy would cut the deck, must record a hit or a crash.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** the Produces above.
- [ ] **Step 4: Run** `node --test tests/plane.test.mjs`, then `tests/test_plane.py` and `tests/test_carrier.py`. Expected: all PASS. Landing on a road bridge deck from above still works.
- [ ] **Step 5: Commit** `fix(plane): fly under bridges -- the ground is read at the plane's height (#2140)`.
