# Loops and rolls in the Super Cub and the Venom (#1939) Implementation Plan

> Revised 2026-12-15 after #1955 and the Q/E rudder decision (second revision: a hold time separates turns from rolls). **For agentic workers:** implement task by task, TDD: write the failing test, watch it fail, implement, watch it pass, commit.

**Goal:** At ≥ 38 m/s a held ↓/S carries the Super Cub through a full loop; ←/→ (A/D) work as today (a turn at every speed), but held at full bank for 0.6 s at ≥ 24 m/s they roll the plane all the way round; letting go levels the wings. The Venom does both from its own speeds (loop 80 m/s, roll from 45 m/s). Below those speeds, or with a shorter hold, the plane behaves exactly as today.

**Architecture:** Pure flight-model change in `plane.js` (`stepAir` split into `nextPitch` / `nextRoll` helpers; pitch runs past `pitchMax` up to 2π in a loop, roll is unclamped once the key has been held `rollHoldS` at full bank above `vRoll`, and wrapped to (-π, π] each step; one optional state field `hold`), five new `PLANE` constants, two jet overrides in `jet.js`, and a "Looping!" toast in `game.js`/`strings.js`. `planeInput`, `controls.js` and rendering do not change: the plane groups already use `rotation.order = 'YZX'` (`planemesh.js:221`, `venommesh.js:300`). No Q key: Q/E are the rudder in #2134.

**Tech Stack:** vanilla ES modules, `node --test` for pure modules, pytest + Playwright for the browser test.

**Spec:** `docs/superpowers/specs/2026-12-13-plane-loops-rolls-design.md`

## Global Constraints

- `plane.js` stays pure: no three.js, no DOM.
- Below `vLoop`, below `vRoll` and for any bank hold shorter than `rollHoldS`, every existing number in `tests/plane.test.mjs` must stay green unchanged. The only existing assertion that changes is the `PLANE` constants `deepEqual` (gains five keys: a deliberate spec change).
- Key mapping is #1955's: Space / Alt throttle, ↓ S pitch +1 (nose up), ↑ W pitch -1, A D ← → bank. In tests, `pitch: 1` is the pull, `bank: ±1` the roll key. `planeInput` gains nothing.
- Do not touch `PLANE_BLOCKED` (Q stays blocked until #2134), `controls.js` or the help.
- Run the full node suite after each task: `node --test tests/`.
- CHANGELOG: German entry with an indented `  - en:` line, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, keys in `<kbd>`, 1–3 bold keywords.

## Review Focus

- Normal turns (any speed, hold < 0.6 s or speed < `vRoll`) and normal pitching below `vLoop` are bit-identical to today (the extra `hold` field aside).
- The roll is wrapped: after a release at any angle the plane levels by the shortest way and never ends inverted.
- Yaw is 0 while `|roll| > rollMax` and in a loop; the heading is unchanged through both.
- The existing ceiling test (`plane.test.mjs`, v 45, pull held, 30 s) still holds `y <= maxAgl` now that it loops.

---

### Task 1: Constants, the loop

**Files:** `plane.js`, `tests/plane.test.mjs`

- [ ] **Step 1: Write the failing tests.** Import `looping` from `../plane.js`. In the `PLANE: the agreed flight constants` test append to the expected object (after `hitCooldown: 0.5`): `vLoop: 38, loopRate: 1.0, vRoll: 24, rollHoldS: 0.6, rollSpin: 4`. New tests (`IDLE`, `run`, `air`, `DT` exist; `PULL = { ...IDLE, pitch: 1 }` is the held ↓/S):

```js
const PULL = { ...IDLE, pitch: 1 };   // #1955: ↓ / S held = pitch +1 = nose up

// #1939: a held pull at or above vLoop is a committed loop that comes out level on the entry heading
test('stepPlane: from vLoop a held pull flies a full loop and comes out level, heading unchanged', () => {
  let s = run(air({ v: 40, throttle: 0.6 }), PULL, 0.6);
  assert.ok(looping(s), `loop started: pitch ${s.pitch}`);
  let top = 0, minV = Infinity;
  for (let i = 0; i < 7 * 60; i++) { s = stepPlane(s, IDLE, DT, 0); top = Math.max(top, s.pitch); minV = Math.min(minV, s.v); }
  assert.ok(top > 1.5 * Math.PI, `went over the top: ${top}`);
  assert.ok(minV > PLANE.vStall, `never stalled: ${minV}`);
  assert.ok(!looping(s) && Math.abs(s.pitch) <= PLANE.pitchMax, `out of the loop: ${s.pitch}`);
  close(s.th, 0, 1e-9, 'heading');
  assert.equal(s.stalled, false);
});

test('stepPlane: the loop is committed -- letting go mid-loop does not stop it', () => {
  let s = run(air({ v: 40, throttle: 0.6 }), PULL, 1.5);
  s = run(s, IDLE, 1.5);
  assert.ok(s.pitch > Math.PI / 2, `on its back: ${s.pitch}`);
});

test('stepPlane: below vLoop the pull stays clamped at pitchMax, as before', () => {
  const s = run(air({ v: 30, throttle: 0.6 }), PULL, 3);
  assert.ok(s.pitch <= PLANE.pitchMax + 1e-12, `clamped: ${s.pitch}`);
});

test('stepPlane: in a loop the plane moves back over the top and ignores the bank', () => {
  const s0 = air({ v: 38, pitch: Math.PI * 0.9 });
  const s = stepPlane(s0, { ...IDLE, bank: 1 }, DT, 0);
  assert.ok(s.x < s0.x, `backwards over the top: ${s.x}`);
  assert.equal(s.th, s0.th);
});

test('stepPlane: a cfg without vLoop never loops', () => {
  const { vLoop, ...noLoop } = PLANE;
  let s = air({ v: 45, throttle: 1 });
  for (let i = 0; i < 180; i++) s = stepPlane(s, PULL, DT, 0, noLoop);
  assert.ok(s.pitch <= PLANE.pitchMax + 1e-12, `no loop without vLoop: ${s.pitch}`);
});

test('stepPlane: a stall mid-loop falls out -- pitch back under pitchMax, wings level, stalled', () => {
  const heavy = { ...PLANE, gravPath: 3 };
  let s = air({ v: 38, throttle: 0, pitch: 1.2 });
  for (let i = 0; i < 600 && !s.stalled; i++) s = stepPlane(s, IDLE, DT, 0, heavy);
  assert.equal(s.stalled, true);
  assert.ok(s.pitch <= PLANE.pitchMax && s.pitch >= -Math.PI / 2, `fell out: ${s.pitch}`);
  assert.equal(s.roll, 0);
});
```

In the `touchdown` test add: `assert.equal(touchdown(down({ vy: -1, pitch: 2 }), true), 'crash');   // #1939: touching down inside a loop`.

- [ ] **Step 2: Run** `node --test tests/plane.test.mjs` -- the new tests and the constants test fail (`looping` is not exported).
- [ ] **Step 3: Implement** in `plane.js`. Append to `PLANE` after `hitCooldown: 0.5`: `, vLoop: 38, loopRate: 1.0, vRoll: 24, rollHoldS: 0.6, rollSpin: 4 };` with the comment `// #1939: a pull past pitchMax from vLoop is a loop (loopRate rad/s); a bank key held rollHoldS s at full bank from vRoll rolls through (rollSpin rad/s)`. Move `const wrap = ...` (line 98) above `stepAir`. Add after `approach`:

```js
const TAU = 2 * Math.PI;
// #1939: a loop runs the pitch from pitchMax round to 2π (committed); a roll turns the bank past rollMax while the key is held
export const looping = (s, cfg = PLANE) => s.pitch > cfg.pitchMax;
export const rolling = (s, cfg = PLANE) => Math.abs(s.roll) > cfg.rollMax;
// a stall inside a loop: the attitude folded back into the normal band (on its back → turned round), wings level
function fallOut(s, cfg) {
  const back = s.pitch > Math.PI / 2 && s.pitch < 1.5 * Math.PI;
  const pitch = back ? Math.PI - s.pitch : s.pitch >= 1.5 * Math.PI ? s.pitch - TAU : s.pitch;
  return { ...s, th: back ? s.th + Math.PI : s.th, pitch: Math.min(pitch, cfg.pitchMax), roll: 0 };
}
// the stall's nose-down, a loop's next step, the pull (into a loop from vLoop), or the settle to trim
function nextPitch(s, input, stalled, dt, cfg) {
  if (stalled) return settle(s.pitch, cfg.stallNose, cfg.levelRate, dt);
  if (looping(s, cfg)) { const p = s.pitch + cfg.loopRate * dt; return p >= TAU ? p - TAU : p; }
  if (input.pitch === 0 || rolling(s, cfg)) return settle(s.pitch, cfg.trim, cfg.levelRate, dt);
  const p = s.pitch + input.pitch * cfg.pitchRate * dt;
  if (p > cfg.pitchMax && input.pitch > 0 && s.v >= (cfg.vLoop ?? Infinity)) return p;
  return clamp(p, -cfg.pitchMax, cfg.pitchMax);
}
```

Replace the top of `stepAir`:

```js
function stepAir(s0, input, throttle, dt, ground, cfg) {
  const stalled = s0.v < cfg.vStall;
  const s = stalled && looping(s0, cfg) ? fallOut(s0, cfg) : s0;
  const pitch = nextPitch(s, input, stalled, dt, cfg);
  const roll = settle(s.roll, looping(s, cfg) ? 0 : input.bank * cfg.rollMax, cfg.rollRate, dt);
  // #1946: a cfg with yawV turns as tightly as it would at that speed -- without it (the Cub) the clamp is the stall speed alone
  // #1939: no turn inside a loop
  const yaw = looping(s, cfg) ? 0 : clamp(G * Math.tan(s.roll) / clamp(s.v, cfg.vStall, cfg.yawV ?? Infinity), -cfg.yawMax, cfg.yawMax);
  const th = s.th + yaw * dt;
  const v = Math.max(0, s.v + (throttle * cfg.accel - cfg.drag * s.v - cfg.gravPath * G * Math.sin(pitch)) * dt);
  const lift = clamp((v - cfg.vStall) / (cfg.vFull - cfg.vStall), 0, 1);
  const loop = looping({ pitch }, cfg);
  // in a loop the path follows the nose (full lift: a loop starts well above vFull); below vFull the missing lift sinks
  // the plane, up to the stall's sink rate at vStall, so a throttle-0 glide settles onto the ground
  let vy = loop ? v * Math.sin(pitch) : stalled ? settle(s.vy, -cfg.stallSink, STALL_EASE, dt) : v * Math.sin(pitch) * lift - (1 - lift) * cfg.stallSink;
  let y = s.y + vy * dt;
  if (y > ground + cfg.maxAgl) { y = ground + cfg.maxAgl; vy = Math.min(vy, 0); }
  const touched = y <= ground;   // the step that reaches the ground keeps vy, roll and pitch for touchdown()
  return { ...moved(s, th, loop ? v * Math.cos(pitch) : v, dt), y: touched ? ground : y, th, v, vy, pitch, roll, throttle, ground: touched, stalled: stalled && !touched };
}
```

`touchdown`: add `|| s.pitch > cfg.pitchMax` to the crash condition; comment `…, nose down or inside a loop (#1939)`.
- [ ] **Step 4: Run** `node --test tests/` -- all green (check the ceiling test).
- [ ] **Step 5: Commit** `feat(plane): fly a loop from 38 m/s with the nose held up`

---

### Task 2: The roll (a bank key held at full bank above vRoll)

**Files:** `plane.js`, `tests/plane.test.mjs`

- [ ] **Step 1: Write the failing tests** (import `rolling`; `ROLL_R = { ...IDLE, bank: 1 }` is →/D held, `ROLL_L = { ...IDLE, bank: -1 }`; `hold(s, input, secs)` = `run` that keeps the key down):

```js
const ROLL_R = { ...IDLE, bank: 1 };   // #1939: → / D held at full bank for rollHoldS rolls through
const ROLL_L = { ...IDLE, bank: -1 };
const FULL_BANK_S = 1.15 + PLANE.rollHoldS;   // the bank needs ~1.15 s to reach 0.9·rollMax, then the hold counts

test('stepPlane: a held → rolls right through after the hold and wraps the roll to (-π, π]', () => {
  let s = air({ v: 35, throttle: 0.7 }), turned = 0, last = 0, rolledAt = null;
  for (let i = 0; i < 4 * 60; i++) {
    s = stepPlane(s, ROLL_R, DT, 0);
    let d = s.roll - last; if (d < -Math.PI) d += 2 * Math.PI; if (d > Math.PI) d -= 2 * Math.PI; turned += d; last = s.roll;
    assert.ok(Math.abs(s.roll) <= Math.PI + 1e-9, `wrapped: ${s.roll}`);
    if (rolledAt === null && rolling(s)) rolledAt = (i + 1) / 60;
  }
  assert.ok(rolledAt !== null && rolledAt > FULL_BANK_S - 0.2, `starts only after the hold: ${rolledAt}`);
  assert.ok(turned > 1.8 * Math.PI, `all the way round: ${turned}`);
});

test('stepPlane: a held ← rolls the other way', () => {
  const s = run(air({ v: 35, throttle: 0.7 }), ROLL_L, FULL_BANK_S + 0.4);
  assert.ok(rolling(s) && s.roll < 0, `rolling left: ${s.roll}`);
});

test('stepPlane: a bank key held less than rollHoldS at full bank stays a turn, at any speed', () => {
  for (const v of [30, 60]) {
    const s = run(air({ v }), ROLL_R, 1.15 + PLANE.rollHoldS - 0.35);
    assert.ok(!rolling(s) && s.roll <= PLANE.rollMax + 1e-9, `v ${v}: a turn, roll ${s.roll}`);
  }
});

test('stepPlane: below vRoll a held bank key never rolls', () => {
  const s = run(air({ v: 22, throttle: 0.5 }), ROLL_R, 3);
  assert.ok(!rolling(s), `no roll: ${s.roll}`);
});

test('stepPlane: letting go mid-roll levels the wings by the shortest way', () => {
  for (const extra of [0.1, 0.4, 0.8, 1.2]) {
    const s = run(run(air({ v: 40 }), ROLL_R, FULL_BANK_S + extra), IDLE, 5);
    assert.ok(Math.abs(s.roll) < 0.05, `level after +${extra} s: ${s.roll}`);
  }
});

test('stepPlane: no turn while rolling', () => {
  const s0 = air({ v: 45, roll: 1.4, hold: 2 });
  assert.equal(stepPlane(s0, ROLL_R, DT, 0).th, s0.th);
});

test('stepPlane: releasing the key resets the hold, so a second press starts a fresh turn', () => {
  const s = run(run(air({ v: 40 }), ROLL_R, 1.5), IDLE, 0.1);
  assert.equal(s.hold, 0);
});

test('stepPlane: a pull while rolling is ignored (no loop out of a roll)', () => {
  const s = run(air({ v: 45, roll: 2, hold: 2 }), { ...PULL, bank: 1 }, 0.2);
  assert.ok(!looping(s), `pitch ${s.pitch}`);
});

test('stepPlane: in a loop the wings level themselves, whatever the bank key', () => {
  const s = run(air({ v: 40, pitch: 1, roll: 0.5 }), ROLL_R, 1);
  assert.ok(Math.abs(s.roll) < 0.1, `wings level in the loop: ${s.roll}`);
});
```

- [ ] **Step 2: Run** `node --test tests/plane.test.mjs` -- the new tests fail.
- [ ] **Step 3: Implement** in `plane.js`, next to `nextPitch`:

```js
// #1939: seconds a bank key has been held at full bank (|bank| >= 0.9, roll at 0.9·rollMax on that side, or already rolling);
// 0 otherwise, on a stall and in a loop. `hold` is an optional state field, absent = 0.
function nextHold(s, input, stalled, dt, cfg) {
  const full = Math.abs(input.bank) >= 0.9 && (input.bank * wrap(s.roll) >= 0.9 * cfg.rollMax || rolling(s, cfg));
  return full && !stalled && !looping(s, cfg) ? (s.hold ?? 0) + dt : 0;
}
// above vRoll, after rollHoldS at full bank, the bank input turns the wings unclamped (wrapped to (-π, π]); otherwise the
// usual settle to the bank target from the wrapped angle, so a release at any attitude levels by the shortest way.
// A loop levels the wings. A turn is untouched at every speed.
function nextRoll(s, input, hold, stalled, dt, cfg) {
  const roll = wrap(s.roll);
  if (looping(s, cfg)) return settle(roll, 0, cfg.rollRate, dt);
  if (!stalled && hold >= cfg.rollHoldS && input.bank !== 0 && s.v >= (cfg.vRoll ?? Infinity)) return wrap(roll + Math.sign(input.bank) * cfg.rollSpin * dt);
  return settle(roll, input.bank * cfg.rollMax, cfg.rollRate, dt);
}
```

In `stepAir` add `const hold = nextHold(s, input, stalled, dt, cfg);`, replace the `roll` line with `const roll = nextRoll(s, input, hold, stalled, dt, cfg);`, add `hold` to the returned state, and replace the yaw guard with `looping(s, cfg) || rolling(s, cfg) ? 0 : …` (comment: `no turn inside a loop or a roll`). `nextPitch` already settles to trim while rolling. A key held below `vRoll` keeps counting `hold`, so crossing `vRoll` while held at full bank rolls at once -- intended.
- [ ] **Step 4: Run** `node --test tests/` -- all green (the `v 150, roll 0.6` yawV test is one step with roll ≤ rollMax and still yaws).
- [ ] **Step 5: Commit** `feat(plane): a bank key held at full bank rolls the plane through`

---

### Task 3: The Venom's own numbers

**Files:** `jet.js`, `tests/jet.test.mjs`

- [ ] **Step 1: Write the failing tests** in `tests/jet.test.mjs` (import `looping`, `rolling` from `../plane.js`; `run(s, input, secs, cfg)` exists):

```js
// #1939: the jet loops and rolls too, from its own speeds, with a slower, bigger loop
test('JET: loops from 80 m/s at 0.8 rad/s, rolls from its vFull 45 m/s after the 0.6 s hold', () => {
  assert.equal(JET.vLoop, 80);
  assert.equal(JET.loopRate, 0.8);
  assert.equal(JET.vRoll, JET.vFull);
  assert.equal(JET.vRoll, 45);
  assert.ok(JET.vLoop > JET.vFull);
});

test('JET: a held pull at 85 m/s loops and comes out level; a bank key held past the hold rolls, a short one turns', () => {
  const air = (o) => ({ x: 0, z: 0, y: 400, th: 0, v: 85, vy: 0, pitch: JET.trim, roll: 0, throttle: 0.6, ground: false, stalled: false, ...o });
  let s = run(air(), { throttle: 0, bank: 0, pitch: 1 }, 0.8, JET);
  assert.ok(looping(s, JET), `looping: ${s.pitch}`);
  let minV = Infinity;
  for (let i = 0; i < 9 * 60; i++) { s = stepPlane(s, { throttle: 0, bank: 0, pitch: 0 }, DT, 0, JET); minV = Math.min(minV, s.v); }
  assert.ok(!looping(s, JET) && minV > JET.vStall, `out level: pitch ${s.pitch}, slowest ${minV}`);
  const R = { throttle: 0, bank: 1, pitch: 0 };
  assert.ok(rolling(run(air({ v: 100 }), R, 2.8, JET), JET), 'held long: rolling');
  assert.ok(!rolling(run(air({ v: 100 }), R, 1.2, JET), JET), 'held short: a turn');
  assert.ok(!rolling(run(air({ v: 40, throttle: 0.3 }), R, 3, JET), JET), 'below vRoll: never');
});
```

- [ ] **Step 2: Run** `node --test tests/jet.test.mjs` -- fails (the jet inherits 38 / 1.0 / 24).
- [ ] **Step 3: Implement:** in `JET` add `vLoop: 80, loopRate: 0.8, vRoll: 45`, with a comment above: `// #1939: a ~7 s, ~160 m loop from 80 m/s (probe: slowest 51 m/s at throttle 0); a bank key held 0.6 s at full bank rolls from 45 m/s (its vFull)`. If the 9 s loop test shows a different duration, tune only the test's wait, not the constants.
- [ ] **Step 4: Run** `node --test tests/` -- all green.
- [ ] **Step 5: Commit** `feat(plane): give the Venom its own loop and roll speeds`

---

### Task 4: The "Looping!" toast

**Files:** `game.js`, `strings.js`

- [ ] **Step 1:** nothing unit-testable (game.js is not importable in node); the browser test in Task 5 asserts the toast.
- [ ] **Step 2: Implement.** `strings.js`: `planeLoop: 'Looping!'` in `en` (next to `planeStall`, line ~363) and `planeLoop: 'Looping!'` in `de` (line ~1502). `game.js`: add `looping` to the `./plane.js` import (line 17, keep the trailing comment, append `; #1939: looping`), and in `stepPlaneMode` after the stall toast (line ~9186): `if (looping(s, cfg) && !looping(prev, cfg)) toast(tr('planeLoop'));   // #1939`.
- [ ] **Step 3: Run** `node --test tests/` -- all green (strings tests check en/de parity).
- [ ] **Step 4: Commit** `feat(plane): a Looping! toast when a loop starts`

---

### Task 5: Browser test and changelog

**Files:** `tests/test_plane.py`, `CHANGELOG.md`

- [ ] **Step 1: Write the browser test** in `tests/test_plane.py` (a plain function with `@needs_world` like its neighbours; `plane_pose`/`plane_sim`/`board`/`strip` exist; keys are `KeyCodes`, ↓ = `ArrowDown`). Extend this file, no new Playwright file, no `shard_durations.json` entry. Look at how `test_n_boosts_the_cub_endlessly_with_a_flame` opens a page and boards, and copy that opening:

```python
@needs_world
def test_a_held_pull_loops_and_a_held_bank_key_rolls_the_cub(server):
    """#1939: at 40 m/s a held ↓ carries the Cub over the top and out level, with the Looping! toast; a held → rolls it through."""
    errors = []
    with sync_playwright() as p:
        b, page = open_page(p, server, errors)
        board(page)
        x, z = strip(250)
        plane_pose(page, x=x, z=z, agl=250, v=40, throttle=0.6)
        pulled = plane_sim(page, 1.0, ["ArrowDown"])
        toast = text(page, "#toast")
        over = plane_sim(page, 1.5)                  # let go: the loop is committed
        out = plane_sim(page, 4)
        plane_pose(page, x=x, z=z, agl=250, v=45, throttle=0.6)
        rolling = plane_sim(page, 2.4, ["ArrowRight"])   # ~1.75 s to the roll, then it spins
        released = plane_sim(page, 4)
        b.close()
    assert pulled["pitch"] > 0.35, pulled                      # past pitchMax: in the loop
    assert "Looping" in toast, toast
    assert over["pitch"] > math.pi / 2, over                   # on its back over the top
    assert abs(out["pitch"]) <= 0.35, out
    assert abs(rolling["roll"]) > 0.7, rolling               # past the usual bank clamp
    assert abs(released["roll"]) < 0.1, released               # level again after the release
    assert errors == []
```

Adapt the exact `plane_pose`/`planeSim` keys (`th`, `agl`, whether `planeSim` returns `pitch`/`roll`) to what `__mm.planePose` / `__mm.planeSim` return (`game.js:9205-9220`); the `#toast` selector to what the neighbouring tests read.
- [ ] **Step 2: Run** `python3 -m pytest tests/test_plane.py -k loops -x` (foreground, generous timeout, page tests via `PW_CDP_ENDPOINT` GPU browser). Only this test, not the ~2 h suite.
- [ ] **Step 3: CHANGELOG** under `## [Unreleased]` → `### Added` (create the section above `### Changed` if missing; newest first), timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `YYYY-MM-DD HH:MM` **Loopings** und **Rollen** im Flugzeug: mit genug Tempo (Super Cub ab 137 km/h) trägt <kbd>↓</kbd> die Maschine durch einen ganzen Looping. Wer <kbd>←</kbd> oder <kbd>→</kbd> bei vollem Einschlag länger als eine halbe Sekunde hält (Cub ab 86 km/h, Venom ab 162 km/h), macht eine **Rolle**; loslassen richtet sie wieder auf. Normale Kurven bleiben, wie sie sind.
  - en: **Loops** and **rolls** in the plane: with enough speed (Super Cub from 137 km/h) a held <kbd>↓</kbd> carries it through a full loop. Hold <kbd>←</kbd> or <kbd>→</kbd> at full bank for more than half a second (Cub from 86 km/h, Venom from 162 km/h) and it **rolls**; let go and it levels again. Normal turns stay as they are.
```

- [ ] **Step 4: Run** `node --test tests/` -- all green.
- [ ] **Step 5: Commit** `test(plane): loop and roll in the browser; changelog`
