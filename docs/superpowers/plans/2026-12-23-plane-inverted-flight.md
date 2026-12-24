# Inverted Flight Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Letting go of the bank key while a plane is upside down keeps it on its back, in the Super Cub and the Venom (#2580).

**Architecture:** One optional state field `inverted` in the pure flight model `plane.js`, decided once per air step by a query `keepsInverted`. The pitch, roll-rate and roll-break rules read the flag. `jet.js` inherits the new constant through `...PLANE`; `game.js` needs no change.

**Tech Stack:** Vanilla ES modules, `node --test`, Playwright (pytest) for one browser test. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-23-plane-inverted-flight-design.md`

## Global Constraints

- `invertedBand: 1.0` (rad around 180°) is the only new constant. Do not change any other value in `PLANE` or `JET`.
- Every roll-rate change stays limited by `rollAccel` (at most 0.1 rad/s per 1/60 s step in the tests, #2224). Never set the roll directly.
- Loop behaviour is unchanged: letting go on top of a loop still half-rolls upright (#2374). A pitch key during a roll with the bank key held still breaks the roll (#2421).
- Only the two existing roll samples named in Task 1 and the `PLANE` constants test may be edited; the issue changes what they specify. Any other red test is a bug in the implementation.
- Player texts exist in `de` and `en`. German addresses the player with capital `Du`, uses real umlauts, and `ss` instead of `ß`.
- Do not run browser tests or start Chromium in the pipeline (`AGENT-NOTES.md`, "No SwiftShader"). The PR's `Tests` workflow runs them; say so in the PR.

## Review Focus

- The right key on a plane resting at +179° and the left key at -179°: both must roll at once. Today's soft limit would block one of them (Task 1).
- An early release (110°) that coasts past 123°: levels, is not caught (Task 1).
- The world's edge reached upside down: rolled upright and turned home, never stuck flying outwards (Task 1).
- A touch stick springing back through 0.5 to 0 on release: caught like a key release (Task 1).
- A stall on the back: rolls upright and stays upright after the speed is back (Task 1).

---

### Task 1: Inverted flight in the flight model

**Files:** `plane.js`, `tests/plane.test.mjs`, `tests/jet.test.mjs`

- Modify: `plane.js`
- Test: `tests/plane.test.mjs`, `tests/jet.test.mjs`

**Interfaces:**
- Consumes: the existing `looping`, `rolling`, `breaksRoll`, `nextPitch`, `nextRollState`, `rollRateTarget`, `stepAir`, `wrap`, `clamp` in `plane.js`.
- Produces: `PLANE.invertedBand` (number, 1.0); the air state field `inverted` (`true` or `undefined`). No new export.

- [ ] **Step 1: Adjust the three existing tests the issue changes**

In `tests/plane.test.mjs`:

- `PLANE: the agreed flight constants (#1430 spec)`: expect `rudderYaw: 0.35, invertedBand: 1.0`.
- `stepPlane: letting go mid-roll levels the wings by the shortest way`: the samples become `[0.2, 0.4, 0.8, 2.0]` (1.2 released at about 160°, now inverted flight).
- `stepPlane: released mid-roll the wings level by the shortest way, no latch left (#2174)`: the holds become `[2.0, 2.4, 3.5, 3.7]` (3.0 released at about -174°, now inverted flight). Add `// #2580: 2.5-3.4 s releases on its back and stays there` above the loop.

- [ ] **Step 2: Write the failing tests**

Append to `tests/plane.test.mjs` (`run`, `air`, `trace`, `rateSteps`, `IDLE`, `PULL`, `PUSH`, `ROLL_R`, `ROLL_L` already exist there; `PULL`, `PUSH` and the `ROLL_*` inputs are module constants):

```js
// #2580: a bank key let go upside down keeps the plane on its back
const offBack = (s) => Math.abs(Math.PI - Math.abs(s.roll));   // rad away from exactly inverted
const onBack = (o) => air({ v: 40, throttle: 0.8, roll: Math.PI - 0.02, inverted: true, ...o });

test('stepPlane: a bank key released upside down stays inverted, both ways and on both sides of 180° (#2580)', () => {
  for (const key of [ROLL_R, ROLL_L]) for (const hold of [2.6, 2.9, 3.2]) {
    const s = run(run(air({ v: 40, throttle: 0.8 }), key, hold), IDLE, 10);
    assert.ok(s.inverted && offBack(s) < 0.05, `bank ${key.bank}, ${hold} s: ${s.roll}`);
    assert.ok(Math.abs(s.pitch - PLANE.trim) < 0.05 && Math.abs(s.y - 300) < 30, `holds its height: ${s.y}`);
  }
});

test('stepPlane: an early release that coasts towards 180° still levels (#2580)', () => {
  const s = run(run(air({ v: 40 }), ROLL_R, 2.4), IDLE, 6);
  assert.ok(!s.inverted && Math.abs(s.roll) < 0.05, `level: ${s.roll}`);
});

test('stepPlane: a touch stick springing back through half way is a release too (#2580)', () => {
  const half = run(run(air({ v: 40, throttle: 0.8 }), ROLL_R, 2.8), { ...IDLE, bank: 0.5 }, 0.05);
  const s = run(half, IDLE, 6);
  assert.ok(s.inverted && offBack(s) < 0.05, `on its back: ${s.roll}`);
});

test('stepPlane: settling on its back keeps the roll acceleration bounded (#2580)', () => {
  const rates = rateSteps(trace(air({ v: 50, throttle: 0.7 }), [[3.2, ROLL_R], [5, IDLE]]).rolls);
  for (let i = 1; i < rates.length; i++) assert.ok(Math.abs(rates[i] - rates[i - 1]) <= 0.1 + 1e-9, `jump at step ${i}`);
});

test('stepPlane: inverted, a pull lowers the nose and a push raises it, within the usual limits (#2580)', () => {
  const pulled = run(onBack(), PULL, 0.5), pushed = run(onBack(), PUSH, 0.3);
  assert.ok(pulled.inverted && pulled.pitch < PLANE.trim - 0.3, `towards the ground: ${pulled.pitch}`);
  assert.ok(pushed.inverted && pushed.pitch > PLANE.trim + 0.15, `towards the sky: ${pushed.pitch}`);
  assert.ok(run(onBack({ y: 550 }), PULL, 3).pitch >= -PLANE.pitchDownMax - 1e-9);
  const climb = run(onBack({ v: 60, throttle: 1 }), PUSH, 3);   // longer than loopHoldS, above vLoop
  assert.ok(climb.inverted && climb.pitch <= PLANE.pitchMax + 1e-9 && !looping(climb), `no loop: ${climb.pitch}`);
});

test('stepPlane: from its back either bank key rolls at once, from both sides of 180° (#2580)', () => {
  for (const roll of [Math.PI - 0.02, -Math.PI + 0.02]) for (const key of [ROLL_R, ROLL_L]) {
    const rates = rateSteps(trace(onBack({ roll }), [[0.4, key]]).rolls);
    assert.ok(rates.at(-1) * key.bank > 0.8, `roll ${roll}, bank ${key.bank}: ${rates.at(-1)} rad/s`);
    const s = run(run(onBack({ roll }), key, 1.3), IDLE, 6);
    assert.ok(!s.inverted && Math.abs(s.roll) < 0.05, `upright: ${s.roll}`);
  }
});

test('stepPlane: a short tap on its back settles there again (#2580)', () => {
  const s = run(run(onBack(), ROLL_R, 0.15), IDLE, 6);
  assert.ok(s.inverted && offBack(s) < 0.05, `on its back: ${s.roll}`);
});

test('stepPlane: rolling out with the pull held ends upright (#2580)', () => {
  const s = run(run(onBack({ v: 45 }), { ...PULL, bank: 1 }, 1.4), IDLE, 6);
  assert.ok(!s.inverted && Math.abs(s.roll) < 0.05, `upright: ${s.roll}`);
});

test('stepPlane: a stall ends inverted flight, and it does not come back with the speed (#2580)', () => {
  const s0 = onBack({ v: PLANE.vStall - 1, throttle: 1, y: 500 });
  assert.equal(stepPlane(s0, IDLE, DT, 0).inverted, undefined);
  const s = run(s0, IDLE, 8);
  assert.ok(s.v > PLANE.vStall && !s.inverted && Math.abs(s.roll) < 0.05, `recovered: v ${s.v}, roll ${s.roll}`);
});

test('stepPlane: the edge turn rolls an inverted plane upright and turns it (#2580)', () => {
  const turned = run(onBack(), { ...IDLE, bank: 1, bankTo: 1 }, 5);
  assert.ok(!turned.inverted && turned.roll > 0.4 && turned.roll < PLANE.rollMax + 0.05 && turned.th > 0.1, `roll ${turned.roll}, th ${turned.th}`);
  const level = run(onBack(), { ...IDLE, bankTo: 0 }, 6);   // the nose already points home: bank 0 is no release
  assert.ok(!level.inverted && Math.abs(level.roll) < 0.05, `level: ${level.roll}`);
});

test('stepPlane: no turn and no rudder on its back; touching down there is a crash (#2580)', () => {
  const s = run(onBack(), { ...IDLE, rudder: 1 }, 1);
  assert.equal(s.th, 0);
  assert.equal(touchdown({ ...s, vy: -1 }, true), 'crash');
});
```

`PUSH` is defined further up in the file as the nose-down counterpart of `PULL`; reuse it, do not declare it again.

Append to `tests/jet.test.mjs` (`stepPlane`, `JET` and `DT` are already there):

```js
test('JET: a bank key released upside down stays inverted, a pull there lowers the nose (#2580)', () => {
  assert.equal(JET.invertedBand, PLANE.invertedBand);
  let s = { x: 0, z: 0, y: 400, th: 0, v: 100, vy: 0, pitch: JET.trim, roll: 0, throttle: 0.6, ground: false, stalled: false };
  const fly = (input, secs) => { for (let i = 0; i < Math.round(secs * 60); i++) s = stepPlane(s, input, DT, 0, JET); };
  fly({ throttle: 0, bank: 1, pitch: 0 }, 2.9);
  fly({ throttle: 0, bank: 0, pitch: 0 }, 6);
  assert.ok(s.inverted && Math.PI - Math.abs(s.roll) < 0.05, `on its back: ${s.roll}`);
  fly({ throttle: 0, bank: 0, pitch: 1 }, 0.5);
  assert.ok(s.inverted && s.pitch < JET.trim - 0.3, `towards the ground: ${s.pitch}`);
});
```

- [ ] **Step 3: Run the tests to see them fail**

Run: `node --test tests/plane.test.mjs tests/jet.test.mjs`
Expected: FAIL in the constants test and in the new #2580 tests (a few, such as the early release and the touchdown, may already pass). No syntax or reference error.

- [ ] **Step 4: Implement it in `plane.js`**

1. Add `invertedBand: 1.0` to `PLANE` after `rudderYaw`, with a `#2580` comment: rad around 180° in which letting go of the bank key keeps the plane on its back.
2. Add two unexported queries next to `breaksRoll`:

```js
// #2580: a bank key let go upside down keeps the plane on its back. Only the angle at the release counts (the hold is
// still set on that step and 0 after it), so a roll that merely coasts past 180° levels. A stall, the edge turn
// (bankTo) and a bank key that rolls it out of the band end it.
const onItsBack = (s, cfg) => Math.abs(wrap(s.roll)) >= Math.PI - cfg.invertedBand;
function keepsInverted(s, input, stalled, cfg) {
  if (stalled || input.bankTo !== undefined || looping(s, cfg) || s.leaving || s.rollOut) return false;
  if (s.inverted) return input.bank === 0 || onItsBack(s, cfg);
  return (s.hold ?? 0) > 0 && Math.abs(input.bank) < 0.9 && onItsBack(s, cfg);
}
```

3. `stepAir`: after `s1` is known, decide the flag once with `keepsInverted(s1, input, stalled, cfg)` and carry it as `inverted: true` or `undefined` in the state the later rules get and in the returned state. This must happen **before** `breaksRoll`, which gains `!s.inverted`, so a pitch key pressed in the very step of the release does not break the roll.
4. `nextPitch`: use `s.inverted ? -input.pitch : input.pitch` wherever the function reads the pitch input after the stall and loop lines, and let the "rolling ignores the pitch key" branch pass when `s.inverted`. The clamp stays in world terms (`-pitchDownMax` to `pitchMax`).
5. `nextRollState` passes `s.inverted` to `rollRateTarget(roll, aileron, rate0, hold, v, inverted, cfg)`. There, while inverted:
   - no aileron (`|aileron| < 0.01`): the target is `-clamp(wrap(roll - Math.PI) / cfg.rollMax, -1, 1) * cfg.recoverRate`, the levelling rule around 180° instead of 0;
   - with aileron: `soft` is 1, because the soft bank limit belongs to upright flight.
6. Update the comments that say a release always levels: above `rollRateTarget`, and the "release levels" note at `aileronSlew` in `PLANE`.

- [ ] **Step 5: Run the node tests**

Run: `node --test tests/*.test.mjs`
Expected: all pass, 0 fail.

- [ ] **Step 6: Commit**

```bash
git add plane.js tests/plane.test.mjs tests/jet.test.mjs
git commit -m "feat(plane): stay inverted when the bank key is released upside down (#2580)"
```

### Task 2: Help text, browser test and changelog

**Files:** `strings.js`, `pedia.js`, `tests/pedia.test.mjs`, `tests/test_plane.py`, `CHANGELOG.md`

- Modify: `strings.js`, `pedia.js`, `CHANGELOG.md`
- Test: `tests/pedia.test.mjs`, `tests/test_plane.py`

**Interfaces:**
- Consumes: Task 1's behaviour through `window.__mm.planeSim(secs, keys)` and `planePose`.
- Produces: string key `pediaStunts4` in `en` and `de`.

- [ ] **Step 1: Write the failing help test**

In `tests/pedia.test.mjs`, inside `pediaEntries_flying_numbersComeFromTheFlightConfigs`, add:

```js
  assert.deepEqual(paras('stunts').slice(2), [['pediaStunts3'], ['pediaStunts4']]);   // #2580
```

Run: `node --test tests/pedia.test.mjs`
Expected: FAIL, `pediaStunts4` is missing.

- [ ] **Step 2: Add the texts**

In `pedia.js` append `['pediaStunts4']` to the `stunts` entry's `paras`. In `strings.js` use exactly:

| key | en | de |
|---|---|---|
| `pediaStunts3` | `Let go of the key on the way round and the wings level by themselves. Leave plenty of height for both.` | `Lässt Du die Taste unterwegs los, richten sich die Flügel von selbst auf. Nimm für beides genug Höhe mit.` |
| `pediaStunts4` | `Inverted flight: let go of the key while she is upside down, and she stays on her back. There ↓ points the nose at the ground and ↑ at the sky. Hold A or D to roll upright again.` | `Rückenflug: Lass die Taste los, wenn sie kopfüber liegt, dann bleibt sie auf dem Rücken. Dort zeigt die Nase mit ↓ zum Boden und mit ↑ zum Himmel. Halte A oder D, um sie wieder aufzurichten.` |

Run: `node --test tests/*.test.mjs`
Expected: all pass.

- [ ] **Step 3: Add the browser test (do not run it in the pipeline)**

In `tests/test_plane.py`, after `test_a_held_pull_loops_and_a_held_bank_key_rolls_the_cub`:

```python
@needs_world
def test_releasing_the_bank_key_upside_down_keeps_the_cub_inverted(server):
    """#2580: → let go on its back stays there, ↓ then lowers the nose, → again rolls it upright."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        board(page)
        x, z = strip(250)
        plane_pose(page, x=x, z=z, agl=300, v=45, throttle=0.8)
        plane_sim(page, 2.9, ["ArrowRight"])           # about 173° of roll
        inverted = plane_sim(page, 5)
        pulled = plane_sim(page, 0.5, ["ArrowDown"])
        plane_sim(page, 1.3, ["ArrowRight"])
        upright = plane_sim(page, 5)
        b.close()
    assert abs(abs(inverted["roll"]) - math.pi) < 0.1, inverted
    assert inverted["ground"] is False and inverted["agl"] > 200, inverted
    assert pulled["pitch"] < inverted["pitch"] - 0.2, pulled
    assert abs(upright["roll"]) < 0.1, upright
    assert errors == []
```

Run: `python3 -m py_compile tests/test_plane.py`
Expected: no output. The PR's `Tests` workflow runs the test on a GPU runner.

- [ ] **Step 4: Changelog**

Newest first under `## [Unreleased]` → `### Added`, with the time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `YYYY-MM-DD HH:MM` **Rückenflug**: Lass in der Rolle <kbd>A</kbd> oder <kbd>D</kbd> los, wenn die Super Cub oder die Venom **kopfüber** liegt, und sie bleibt auf dem Rücken. Nochmals halten rollt sie weiter oder zurück.
  - en: **Inverted flight**: let go of <kbd>A</kbd> or <kbd>D</kbd> in a roll while the Super Cub or the Venom is **upside down**, and she stays on her back. Hold a key again to roll on or back.
```

- [ ] **Step 5: Commit**

```bash
git add strings.js pedia.js tests/pedia.test.mjs tests/test_plane.py CHANGELOG.md
git commit -m "feat(plane): help text and browser test for inverted flight (#2580)"
```
