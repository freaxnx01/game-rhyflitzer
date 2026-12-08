# Fahnenklau Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A third multiplayer mode, Fahnenklau: one car carries a flag, bumping the carrier steals it, first to 60 s held wins.

**Architecture:** A pure `netflag.js` holds the rules (state, steal, tick, drop, contact pick, rows, arrow target). `netcodec.js` gains the `'flag'` start mode and a host-only `flag` message. `game.js` wires it like the race (#837): the host detects carrier contacts from the poses it already has, owns the state and broadcasts it; every device renders the roof flag, the standings plate, the arrow and the result.

**Tech Stack:** Vanilla ES modules, three.js (already loaded), `node --test`, pytest + Playwright for the two-page check.

**Spec:** `docs/superpowers/specs/2026-12-08-fahnenklau-design.md`

## Global Constraints

- Buildless; no new dependency, no `package.json` change.
- Game code goes in `game.js`, never in `index.html` beyond the one lobby button (AGENT-NOTES "Game code lives in game.js").
- `FLAG = { win: 60000, guard: 2500, countdown: 4000 }` (ms), exported from `netflag.js`, the only source of these numbers.
- `CODE_VERSION` becomes `8`.
- A guest never sends anything flag-related; a `flag` message received by the host is `NET.bad++` and ignored.
- Every user-facing string in `strings.js`, both `en` and `de`; names from peers via `textContent` / `esc`.
- Test names `function_state_expected` as in `tests/netrace.test.mjs`.
- CHANGELOG entry under `[Unreleased]` → `### Added`, timestamped `TZ=Europe/Zurich date '+%F %H:%M'`, written for the player.
- Playwright runs in the foreground, never backgrounded; push the branch before running it.

## Review Focus

- Holder disconnects mid-game → the flag passes to the player with the least time, nobody is left holding a ghost flag (Task 1 `dropFlagPlayer_holderLeaves_passesToLeastTime`).
- Only one opponent left after a drop → the game ends at once with the most-time player winning (Task 1 `dropFlagPlayer_oneLeft_over`).
- A steal attempt during the 2.5 s guard, including right after T0 → refused (Task 1 `stealFlag_duringGuard_refused`, `createFlag_guardFromStart`).
- Carrier above another car on a bridge (height difference > `BUMP_DY`) → no steal (Task 1 `flagTaker_farAboveOrBelow_null`).
- A forged `flag` message with ms > 60000, duplicate ids or a holder not in the rows → refused by the validator (Task 2).

---

### Task 1: Pure rules module `netflag.js`

**Files:**
- Create: `netflag.js`
- Test: `tests/netflag.test.mjs`

**Interfaces:**
- Consumes: `carContact(own, other)` and `BUMP_DY` from `netbump.js`.
- Produces:
  - `FLAG` `{ win: 60000, guard: 2500, countdown: 4000 }`
  - `createFlag(lobby, holder, now) → flag` with `flag = { holder, guardUntil, last, times: {id: ms}, names: {id: name}, over: false, winner: null }`; `guardUntil = now + FLAG.guard`, `last = now`.
  - `tickFlag(flag, now) → flag` — adds `now - last` to `times[holder]`, clamped at `FLAG.win`; reaching it sets `over: true, winner: holder`. Over → returned unchanged.
  - `stealFlag(flag, to, now) → { ok, flag }` — refused when over, `now < guardUntil`, `to === holder`, or `to` not in `times`. On ok: ticks first, then `holder = to`, `guardUntil = now + FLAG.guard`.
  - `dropFlagPlayer(flag, id, now) → flag` — ticks, removes `id`; if it held the flag, the remaining player with the least time (tie: lower id) takes it with a fresh guard; fewer than 2 left → `over: true`, `winner` = most time (tie: lower id).
  - `flagTaker(holderShape, others) → id | null` — `others: [{ id, shape, dy }]`; skips `Math.abs(dy) > BUMP_DY`; returns the id with the deepest `carContact(holderShape, shape).pen`.
  - `flagRows(flag) → [{ id, name, ms, holder }]` sorted ms desc, tie lower id.
  - `flagTarget(you, holder, positions) → { id, x, z } | null` — `positions: Map<id, {x, z}>`; not the holder → the holder's position; the holder → the nearest other position; missing → null.
  - `pickFirstHolder(lobby, rng) → id` — `lobby.players[Math.floor(rng() * n)].id`.
  - `flagLocksSwitch(flag) → boolean` — `!!flag && !flag.view?.over`.
  - `flagMessage(flag, now) → { type: 'flag', holder, guard, over, rows: [{ id, name, ms }] }` — `guard = max(0, guardUntil - now)` rounded; rows from `flagRows` without `holder`.

- [ ] **Step 1: Write the failing tests**

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FLAG, createFlag, tickFlag, stealFlag, dropFlagPlayer, flagTaker, flagRows, flagTarget, pickFirstHolder, flagLocksSwitch, flagMessage } from '../netflag.js';
import { carShape } from '../netbump.js';
const LOBBY = { players: [{ id: 0, name: 'Anna' }, { id: 1, name: 'Ben' }, { id: 2, name: 'Cleo' }] };
const CIRCLE = { shape: 'circle', r: 1.3 };

test('FLAG_values', () => assert.deepEqual(FLAG, { win: 60000, guard: 2500, countdown: 4000 }));
test('createFlag_guardFromStart', () => { const f = createFlag(LOBBY, 1, 1000); assert.equal(f.holder, 1); assert.equal(f.guardUntil, 3500); assert.deepEqual(f.times, { 0: 0, 1: 0, 2: 0 }); assert.equal(stealFlag(f, 0, 2000).ok, false); });
test('tickFlag_addsToHolderOnly', () => { const f = tickFlag(createFlag(LOBBY, 1, 0), 1500); assert.deepEqual(f.times, { 0: 0, 1: 1500, 2: 0 }); });
test('tickFlag_reachesWin_overWithWinner', () => { const f = tickFlag(createFlag(LOBBY, 2, 0), 61000); assert.equal(f.times[2], 60000); assert.equal(f.over, true); assert.equal(f.winner, 2); });
test('stealFlag_afterGuard_movesFlagAndRestartsGuard', () => { const r = stealFlag(createFlag(LOBBY, 0, 0), 1, 3000); assert.equal(r.ok, true); assert.equal(r.flag.holder, 1); assert.equal(r.flag.times[0], 3000); assert.equal(r.flag.guardUntil, 5500); });
test('stealFlag_duringGuard_refused', () => { const a = stealFlag(createFlag(LOBBY, 0, 0), 1, 3000).flag; assert.equal(stealFlag(a, 0, 4000).ok, false); assert.equal(stealFlag(a, 0, 5500).ok, true); });
test('stealFlag_toHolderOrStranger_refused', () => { const f = createFlag(LOBBY, 0, 0); assert.equal(stealFlag(f, 0, 9000).ok, false); assert.equal(stealFlag(f, 3, 9000).ok, false); });
test('stealFlag_whenOver_refused', () => { const f = tickFlag(createFlag(LOBBY, 0, 0), 60000); assert.equal(stealFlag(f, 1, 60001).ok, false); });
test('dropFlagPlayer_holderLeaves_passesToLeastTime', () => { let f = createFlag(LOBBY, 1, 0); f = stealFlag(f, 2, 4000).flag; f = stealFlag(f, 0, 9000).flag; f = dropFlagPlayer(f, 0, 10000); assert.equal(f.holder, 1); assert.equal(f.times[0], undefined); assert.equal(f.guardUntil, 12500); });
test('dropFlagPlayer_oneLeft_over', () => { let f = createFlag({ players: LOBBY.players.slice(0, 2) }, 0, 0); f = dropFlagPlayer(f, 1, 5000); assert.equal(f.over, true); assert.equal(f.winner, 0); });
test('flagTaker_overlap_returnsDeepest', () => { const h = carShape(0, 0, 0, CIRCLE, 1); assert.equal(flagTaker(h, [{ id: 1, shape: carShape(2.4, 0, 0, CIRCLE, 1), dy: 0 }, { id: 2, shape: carShape(1.5, 0, 0, CIRCLE, 1), dy: 0 }]), 2); });
test('flagTaker_apart_null', () => assert.equal(flagTaker(carShape(0, 0, 0, CIRCLE, 1), [{ id: 1, shape: carShape(5, 0, 0, CIRCLE, 1), dy: 0 }]), null));
test('flagTaker_farAboveOrBelow_null', () => assert.equal(flagTaker(carShape(0, 0, 0, CIRCLE, 1), [{ id: 1, shape: carShape(1, 0, 0, CIRCLE, 1), dy: 3 }]), null));
test('flagRows_sortedByTimeThenId', () => { let f = tickFlag(createFlag(LOBBY, 2, 0), 4000); f = stealFlag(f, 0, 4000).flag; assert.deepEqual(flagRows(f).map((r) => [r.id, r.ms, r.holder]), [[2, 4000, false], [0, 0, true], [1, 0, false]]); });
test('flagTarget_chaserPointsAtHolder_holderAtNearest', () => { const pos = new Map([[0, { x: 0, z: 0 }], [1, { x: 10, z: 0 }], [2, { x: 3, z: 0 }]]); assert.deepEqual(flagTarget(1, 0, pos), { id: 0, x: 0, z: 0 }); assert.deepEqual(flagTarget(0, 0, pos), { id: 2, x: 3, z: 0 }); assert.equal(flagTarget(1, 0, new Map()), null); });
test('pickFirstHolder_usesRng', () => { assert.equal(pickFirstHolder(LOBBY, () => 0), 0); assert.equal(pickFirstHolder(LOBBY, () => 0.99), 2); });
test('flagLocksSwitch_runningOnly', () => { assert.equal(flagLocksSwitch(null), false); assert.equal(flagLocksSwitch({ view: null }), true); assert.equal(flagLocksSwitch({ view: { over: true } }), false); });
test('flagMessage_shape', () => { const m = flagMessage(createFlag(LOBBY, 1, 0), 1000); assert.deepEqual(m, { type: 'flag', holder: 1, guard: 1500, over: false, rows: [{ id: 0, name: 'Anna', ms: 0 }, { id: 1, name: 'Ben', ms: 0 }, { id: 2, name: 'Cleo', ms: 0 }] }); });
```

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/netflag.test.mjs`
Expected: FAIL, `Cannot find module '../netflag.js'`

- [ ] **Step 3: Implement `netflag.js`** per the Interfaces block. Pure: no DOM, no three.js; every function returns a new object (spread, like `netrace.js`), never mutates.

- [ ] **Step 4: Run to verify they pass**

Run: `node --test tests/netflag.test.mjs tests/netbump.test.mjs`
Expected: all PASS

- [ ] **Step 5: Commit**

```bash
git add netflag.js tests/netflag.test.mjs
git commit -m "feat(multiplayer): Fahnenklau rules module (#1164)"
```

### Task 2: Wire format — `'flag'` start mode and `flag` message

**Files:**
- Modify: `netcodec.js` (`CODE_VERSION`, `START_MODES`, `parseStart`, `VALIDATORS`)
- Test: `tests/netcodec.test.mjs` (update `codeVersion_is7` → `codeVersion_is8`, add the tests below)

**Interfaces:**
- Consumes: `FLAG` from `netflag.js`.
- Produces: `parseMessage` accepts `{ type: 'start', mode: 'flag', t0, now, holder }` → same fields; `{ type: 'flag', holder, guard, over, rows }` → normalised copy. `START_MODES = ['cruise', 'race', 'flag']`.

- [ ] **Step 1: Write the failing tests** (`CTX` = the context object the file's existing `parseMessage` tests already use)

```js
test('codeVersion_is8', () => assert.equal(CODE_VERSION, 8));
test('parseMessage_flagStart_valid', () => assert.deepEqual(parseMessage(JSON.stringify({ type: 'start', mode: 'flag', t0: 5000, now: 1000, holder: 2 }), CTX), { type: 'start', mode: 'flag', t0: 5000, now: 1000, holder: 2 }));
test('parseMessage_flagStart_badHolder_null', () => { for (const holder of [4, -1, 1.5, undefined]) assert.equal(parseMessage(JSON.stringify({ type: 'start', mode: 'flag', t0: 5000, now: 1000, holder }), CTX), null); });
const FMSG = { type: 'flag', holder: 1, guard: 1200, over: false, rows: [{ id: 0, name: 'Anna', ms: 3000 }, { id: 1, name: 'Ben', ms: 0 }] };
test('parseMessage_flag_valid', () => assert.deepEqual(parseMessage(JSON.stringify(FMSG), CTX), FMSG));
test('parseMessage_flag_msOverWin_null', () => assert.equal(parseMessage(JSON.stringify({ ...FMSG, rows: [{ id: 0, name: 'Anna', ms: 60001 }, FMSG.rows[1]] }), CTX), null));
test('parseMessage_flag_duplicateIds_null', () => assert.equal(parseMessage(JSON.stringify({ ...FMSG, rows: [FMSG.rows[0], FMSG.rows[0]] }), CTX), null));
test('parseMessage_flag_holderNotInRows_null', () => assert.equal(parseMessage(JSON.stringify({ ...FMSG, holder: 3 }), CTX), null));
test('parseMessage_flag_guardOutOfRange_null', () => { for (const guard of [-1, 2501, NaN]) assert.equal(parseMessage(JSON.stringify({ ...FMSG, guard }), CTX), null); });
test('parseMessage_flag_overNotBoolean_null', () => assert.equal(parseMessage(JSON.stringify({ ...FMSG, over: 1 }), CTX), null));
test('parseMessage_flag_extraFieldsDropped', () => assert.deepEqual(parseMessage(JSON.stringify({ ...FMSG, evil: 1, rows: FMSG.rows.map((r) => ({ ...r, x: 1 })) }), CTX), FMSG));
```

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/netcodec.test.mjs`
Expected: FAIL on `codeVersion_is8` and the new flag tests

- [ ] **Step 3: Implement.** `CODE_VERSION = 8` (extend its comment: `#1164: the flag mode`). `parseStart`: `mode === 'flag'` needs finite `t0`, `now` and an integer `holder` in `0..MAX_PLAYERS-1`. New `parseFlag(m)`: `holder` integer 0..3, `guard` finite 0..`FLAG.guard`, `over` boolean, `rows` array 1..`MAX_PLAYERS`, each `{ id` integer 0..3, `name` via `cleanName`, `ms` finite 0..`FLAG.win }`, unique ids, `holder` among the ids; returns a fresh object with only those fields. Add `flag: parseFlag` to `VALIDATORS`.

- [ ] **Step 4: Run to verify they pass**

Run: `node --test tests/netcodec.test.mjs tests/netflag.test.mjs tests/netrace.test.mjs`
Expected: all PASS

- [ ] **Step 5: Commit**

```bash
git add netcodec.js tests/netcodec.test.mjs
git commit -m "feat(multiplayer): flag start mode and flag message on the wire (#1164)"
```

### Task 3: Game wiring — lobby button, start, host authority, HUD, result

**Files:**
- Modify: `index.html:1063` (one button after `#mprace`)
- Modify: `game.js` — imports (line ~30), `renderLobby` (`game.js:7245-7248`), `netHostMessage` / `netGuestMessage` (`game.js:7126-7195`), `netHostDrop` (`game.js:7166`), `stepNetRace` neighbourhood (`game.js:7331-7350`), `renderNetBoard` (`game.js:7375`), `showNetResult` (`game.js:7398`), `netStartSession` / `netEndSession` (`game.js:7437-7465`), `netRematch` (`game.js:7780`), lobby button handlers (`game.js:7865-7872`), `raceBlocksSwitch` (`game.js:5132`), cruise branch of `stepRace` (`game.js:6325`), the `cpname` label in `hud` (`game.js:8874`), test hooks (`game.js:7901-7909`)
- Modify: `strings.js` (en + de)
- Modify: `CHANGELOG.md`
- Test: `tests/test_multiplayer_flag.py`

**Interfaces:**
- Consumes: everything Task 1 produces; Task 2's wire shapes.
- Produces: `NET.flag = { t0, go, shown, state, view, sentAt }` (state host-only, view = last applied `flag` message), `NET.lastMode` ∈ `'race' | 'flag'`; `netStartSession(mode, t0, course, holder)`; `window.__mm.netFlag() → { go, holder, guard, over, rows, flagOn, result }` where `flagOn` is the id of the car carrying the roof flag mesh (or null) and `result` the `#mpresult` row texts or null; `window.__mm.netFlagFinish()` — host-only test hook that sets the holder's time to `FLAG.win` via `tickFlag(state, state.last + FLAG.win)` and runs the normal broadcast, so the result path is reachable without waiting 60 s.

- [ ] **Step 1: Write the failing two-page test** `tests/test_multiplayer_flag.py`, reusing the `pair` fixture, `connect`, `ready_both`, `net`, `T` exactly as `tests/test_multiplayer_bump.py` imports them.

```python
"""#1164: Fahnenklau — the host starts the flag mode, a bump steals the flag, the guard holds, the result shows."""
from test_multiplayer_cruise import pair_fixture, ready_both  # noqa: F401
from test_multiplayer_lobby import T, connect, net

FLAG = "() => window.__mm.netFlag()"


def test_flag_mode_steal_guard_and_result(pair):
    host, guest, errors = pair
    connect(host, guest)
    ready_both(host, guest)
    host.click("#mpflag")
    for page in (host, guest):
        page.wait_for_function("() => window.__mm.netFlag()?.go === true", timeout=T)
    first = host.evaluate(FLAG)["holder"]
    other = 1 - first
    # both devices agree on the holder and see the roof flag on that car
    guest.wait_for_function("(h) => window.__mm.netFlag().holder === h && window.__mm.netFlag().flagOn === h", arg=first, timeout=T)
    # a forced overlap after the start guard steals the flag on the host, and the guest learns it
    host.wait_for_timeout(2600)
    for page in (host, guest):
        page.evaluate("() => window.__mm.stepped(true)")
    hx, _, hz = host.evaluate("() => window.__mm.carPose().pos")
    th = -host.evaluate("() => window.__mm.carPose().rot[1]")
    guest.evaluate("([x, z, th]) => { window.__mm.place(x, z, th); window.__mm.tick(1 / 60); }", [hx + 1.0, hz, th])
    host.wait_for_function("(id) => window.__mm.netContacts().some(c => c.id === id)", arg=1, polling=100, timeout=T)
    for _ in range(5):
        for page in (host, guest):
            page.evaluate("() => window.__mm.tick(1 / 60)")
    for page in (host, guest):
        page.wait_for_function("(h) => window.__mm.netFlag().holder === h", arg=other, timeout=T)
    # the guard: staying in contact does not hand it straight back
    for _ in range(20):
        for page in (host, guest):
            page.evaluate("() => window.__mm.tick(1 / 60)")
    assert host.evaluate(FLAG)["holder"] == other
    assert host.evaluate(FLAG)["guard"] > 0
    for page in (host, guest):
        page.evaluate("() => window.__mm.stepped(false)")
    # the plate lists both players and the result appears when someone reaches 60 s
    assert len(guest.evaluate(FLAG)["rows"]) == 2
    host.evaluate("() => window.__mm.netFlagFinish()")
    for page in (host, guest):
        page.wait_for_function("() => window.__mm.netFlag().result !== null", timeout=T)
    assert host.is_visible("#mprematch") and not guest.is_visible("#mprematch")
    assert net(host)["bad"] == 0 and net(guest)["bad"] == 0
    assert errors == []
```

- [ ] **Step 2: Run it to verify it fails**

Run: `pytest tests/test_multiplayer_flag.py -x` (foreground)
Expected: FAIL — `#mpflag` not found

- [ ] **Step 3: Lobby button + start.** `index.html`: `<button id="mpflag" class="btn primary" type="button" hidden data-i18n="mpFlag">Steal the flag</button>` after `#mprace`. `renderLobby`: same `hidden`/`disabled` as `#mprace`. Handler: guard as `#mprace`; `holder = pickFirstHolder(NET.lobby, Math.random)`, `t0 = now + FLAG.countdown`, broadcast `{ type: 'start', mode: 'flag', t0, now, holder }`, `NET.lastMode = 'flag'`, `netStartSession('flag', t0, null, holder)`. `#mprace` handler sets `NET.lastMode = 'race'`. Guest `start` handler: the offset line applies to `'flag'` too; pass `msg.holder`. `netStartSession`: `mode === 'flag'` → `startRace('cruise', …)`, place on `raceGrid` slot `NET.you`, `NET.flag = { t0, go: false, shown: null, view: null, sentAt: 0 }`, host also `state = createFlag(NET.lobby, holder, t0)` and an immediate broadcast; guests set `view` from a local `{ holder, guard: FLAG.guard, over: false, rows }` built from the lobby until the first `flag` message arrives. `netRematch`: when `NET.lastMode === 'flag'` restart the flag mode (fresh random holder) instead of a race.

- [ ] **Step 4: Countdown and host step.** Extend `netHeld` to `NET.flag` (same `t0` rule). `stepNetFlag(dt)` called from the loop next to `stepNetRace`: countdown toasts and "Go!" like `stepNetRace`; host after `go` and not over: `tickFlag`; when `hostNow() >= state.guardUntil`, build `others` from the own car (if a guest holds) and every `NETCARS` entry with a visible pose (`sampleRemote(entry.track, hostNow())`, shape via `carShape(pose.x, pose.z, -pose.ry, def.collision, def.scale)`, `dy = pose.y - holderY`), holder shape from `P` or the holder's sampled pose; skip when the own car is `FOOT.on`/`FLY.on`. A taker → `stealFlag`. Broadcast `flagMessage(state, hostNow())` and apply it locally on a steal, on game over, and otherwise every 250 ms. `netHostDrop`: `dropFlagPlayer` + broadcast. Host receiving `flag`: `NET.bad++`.

- [ ] **Step 5: Everyone applies a `flag` message** (`netApplyFlag(msg)`): store `view`; holder changed → toast (`flagYouHave` / `flagHas` with the name / `flagYouLost`) and `SFX.checkpoint()`; move the roof flag; `renderFlagBoard()`; `over` → `closePause()` and the result. Roof flag: one `THREE.Group` (thin pole + triangular cloth, bright colour) built once, added to the own car's group or the holder's `NETCARS` entry mesh at `entry.roof` height; while `view.guard > 0` (counted down locally) toggle `visible` at ~6 Hz.

- [ ] **Step 6: HUD.** `renderFlagBoard()` reuses `#netboard`/`#netpos` and the `nb-row` markup: `nb-pos` = rank, `nb-name` = name (textContent) with ` 🚩` on the holder, `nb-cp` empty, `nb-right` = `tr('flagHeld', seconds)` (one decimal, OS locale via `formatMetres`'s locale helper `numberLocale`). `#netpos` = `flagYouHave` or `tr('flagChase', holderName)`. Arrow: cruise branch of `stepRace` sets `R.target = NET.flag?.go ? { ...flagTarget(NET.you, holder, positions), flag: true, n: name } : null` (positions: own `P` + last NETCARS poses); `hud`'s `cpname` shows `flagTarget` / `flagChaserTarget` for `R.target.flag`. `raceBlocksSwitch` also returns true for `flagLocksSwitch(NET.flag)`. `netEndSession`: `NET.flag = null`, remove the roof flag. Result: `showNetResult` variant fed by `flagRows` → `<h3>flagResultTitle</h3>` plus `1. Anna — 60.0 s` rows; buttons as the race.

- [ ] **Step 7: Strings** (en / de): `mpFlag` "Steal the flag" / "Fahnenklau"; `flagYouHave` "You have the flag!" / "Du hast die Fahne!"; `flagHas` "{name} has the flag" / "{name} hat die Fahne"; `flagYouLost` "{name} stole your flag!" / "{name} hat Dir die Fahne geklaut!"; `flagChase` "Chase {name}" / "Jag {name}"; `flagTarget` "Flag: {name}" / "Fahne: {name}"; `flagChaserTarget` "Nearest chaser: {name}" / "Nächster Jäger: {name}"; `flagResultTitle` "Steal the flag — result" / "Fahnenklau — Ergebnis"; `flagHeld` "{s} / 60 s" / "{s} / 60 s". Use the placeholder style `strings.js` already uses for parameters.

- [ ] **Step 8: Test hooks** `__mm.netFlag`, `__mm.netFlagFinish` per the Interfaces block.

- [ ] **Step 9: CHANGELOG** under `[Unreleased]` → `### Added`: `` `<timestamp>` New multiplayer mode **Fahnenklau**: bump the car with the **flag** to steal it, first to hold it 60 s wins. ``

- [ ] **Step 10: Unit suite and commit, then push before the browser check**

Run: `node --test tests/*.test.mjs`
Expected: all PASS

```bash
git add index.html game.js strings.js CHANGELOG.md tests/test_multiplayer_flag.py
git commit -m "feat(multiplayer): Fahnenklau mode, steal the flag by bumping the carrier (#1164)"
git push -u origin HEAD
```

- [ ] **Step 11: Run the two-page test and the neighbouring multiplayer tests** (foreground, generous timeout)

Run: `pytest tests/test_multiplayer_flag.py tests/test_multiplayer_bump.py tests/test_multiplayer_race_start.py tests/test_multiplayer_race_result.py -x`
Expected: all PASS; commit and push any fix.
