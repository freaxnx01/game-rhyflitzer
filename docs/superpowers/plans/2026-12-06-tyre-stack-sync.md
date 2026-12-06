# Tyre stack sync Implementation Plan (#1418)

> **For agentic workers:** use superpowers:subagent-driven-development or executing-plans. Steps use `[ ]` checkboxes.

**Goal:** a tyre stack one player knocks over falls over for every player in the session.

**Architecture:** `tyres.js` reports the first wake-up of each stack and can shove a sleeping stack; `netcodec.js` gets a `tyres` message; `game.js` sends it, relays it through the host and applies it (queued until the stacks exist).

**Tech Stack:** vanilla JS, vendored crashcat, `node --test`, pytest + Playwright.

**Spec:** `docs/superpowers/specs/2026-12-06-tyre-stack-sync-design.md`.

## Global Constraints

- Game code is in `game.js`, not `index.html`. Locate by symbol: `createTyreStacks`, `ensureTyres`, `stepTyres`, `netSendKnock`, `netFallKnock`.
- Bump `CODE_VERSION` in `netcodec.js` by 1 (new message type).
- Wire: `{ type:'tyres', i, a, v, id? }`; `i` int 0..63, `a` finite |a| <= pi, `v` finite 0..60; `id` stamped by the host only (like `knock`).
- Never edit an existing test to pass. Run `node --test tests/` and only the one new Playwright test, foreground (full browser suite is about 2 h).
- `CHANGELOG.md`: one hand-written `[Unreleased]` entry (time from `TZ=Europe/Zurich date '+%F %H:%M'`, 1-3 bold keywords).

## Files

- Modify: `tyres.js`, `netcodec.js`, `game.js`, `CHANGELOG.md`
- Test: `tests/tyres.test.mjs`, `tests/netcodec.test.mjs`, `tests/test_multiplayer_cruise.py`

## Task 1: physics core reports and applies shoves (`tyres.js`, `createTyrePhysics`)

**Interfaces:** `step(dt, car)` result gains `stacks = [{ stack, a, v }]`, one entry per stack the first time one of its tyres is awake since the last `reset`. New `pushStack(stack, a, v)` returns true if applied, false if the index is unknown, the stack was already reported, or a tyre of it is awake.

- [ ] **Step 1: failing tests** in `tests/tyres.test.mjs` (it imports `C` and `createTyrePhysics`):

```js
test('step_CarHitsOneStack_ReportsThatStackOnce', () => {
  const P = createTyrePhysics(C, [{ x: 0, z: 0, n: 5 }, { x: 5, z: 0, n: 5 }], 0), seen = [];
  for (let k = 0; k < 120; k++) seen.push(...P.step(1 / 60, { x: -3 + k * 0.1, y: 0, z: 0, th: 0, vx: 6, vz: 0, l: 4, w: 1.8, h: 1.4 }).stacks);
  const first = seen.filter(e => e.stack === 0);
  assert.equal(first.length, 1); assert.ok(Math.abs(first[0].a) < 0.5 && first[0].v > 1);
});
test('pushStack_SleepingStack_FallsOnceAndIsNotEchoed', () => {
  const P = createTyrePhysics(C, [{ x: 0, z: 0, n: 8 }], 0), echoed = [];
  assert.equal(P.pushStack(0, 0, 8), true);
  for (let k = 0; k < 240; k++) echoed.push(...P.step(1 / 60, null).stacks);
  assert.ok(P.state().displaced >= 4); assert.equal(echoed.length, 0); assert.equal(P.pushStack(0, 0, 8), false);
});
test('pushStack_UnknownStack_IsRefused_AndResetRearms', () => {
  const P = createTyrePhysics(C, [{ x: 0, z: 0, n: 3 }], 0);
  assert.equal(P.pushStack(7, 0, 5), false); assert.equal(P.pushStack(-1, 0, 5), false);
  assert.equal(P.pushStack(0, 1, 6), true); P.reset(); assert.equal(P.pushStack(0, 1, 6), true);
});
```

- [ ] **Step 2:** `node --test tests/tyres.test.mjs` fails.
- [ ] **Step 3: implement.** Add `const reported = new Set()` and `hit.stacks = []`. In `step` empty `hit.stacks` at the top; in the per-tyre loop, after `v` is read for an awake tyre `i`, if `!reported.has(slots[i].stack)` add it and push `{ stack, a, v }` with `a = close ? atan2(c.vz, c.vx) : atan2(v[2], v[0])` and `v = min(60, close ? hypot(c.vx, c.vz) : hypot(v[0], v[2]))`. `pushStack`: refuse as in the interface; else `reported.add(stack)` and for each tyre of the stack with `top = level / max(1, levels - 1)` call `C.rigidBody.wake(world, b)` then `C.rigidBody.setLinearVelocity(world, b, [cos(a) * v * (0.4 + 0.6 * top), 0, sin(a) * v * (0.4 + 0.6 * top)])`, and set that tyre's `prevV` to the same vector so no false impact fires. `reset()` ends with `reported.clear()`. Return `pushStack` from `createTyrePhysics`.
- [ ] **Step 4:** the new tests and the whole file pass.

## Task 2: `createTyreStacks` exposes events and a queued push (`tyres.js`)

**Interfaces:** `opts.onStack({ stack, a, v })` is called from `step` for each reported stack. The returned object gains `pushStack(i, a, v)`: applies at once if `S.phys` exists, else stores in `S.pending` (Map, last write wins per stack) and applies in the `ready` handler right after `createTyrePhysics`; returns false only if `S.failed`.

- [ ] **Step 1: failing tests** using the file's existing `createTyreStacks` setup (injected `engine: () => Promise.resolve(C)`; reuse its scene/THREE stub factory):

```js
test('createTyreStacks_PushBeforeEngineLoads_AppliesWhenReady', async () => {
  const T = make({ engine: () => Promise.resolve(C) });
  assert.equal(T.pushStack(0, 0, 8), true); await T.ready;
  for (let k = 0; k < 200; k++) T.step(1 / 60, null);
  assert.ok(T.state().displaced > 0);
});
test('createTyreStacks_PushedStack_IsNotSentToOnStack', async () => {
  const got = [], T = make({ engine: () => Promise.resolve(C), onStack: (e) => got.push(e) }); await T.ready;
  T.pushStack(0, 0, 8); for (let k = 0; k < 60; k++) T.step(1 / 60, null);
  assert.equal(got.length, 0);
});
```

- [ ] **Step 2:** fails. **Step 3:** implement; in `step`, `for (const e of r.stacks) opts.onStack?.(e)`.
- [ ] **Step 4:** `node --test tests/tyres.test.mjs` passes.

## Task 3: the `tyres` message (`netcodec.js`)

- [ ] **Step 1: failing test** in `tests/netcodec.test.mjs`:

```js
test('parseMessage_tyres_validated', () => {
  assert.deepEqual(parseMessage('{"type":"tyres","i":2,"a":-1.2,"v":8}', CTX), { type: 'tyres', i: 2, a: -1.2, v: 8 });
  assert.deepEqual(parseMessage('{"type":"tyres","i":0,"a":3,"v":0,"id":1}', CTX), { type: 'tyres', i: 0, a: 3, v: 0, id: 1 });
  for (const m of ['{"type":"tyres","i":-1,"a":0,"v":1}', '{"type":"tyres","i":64,"a":0,"v":1}', '{"type":"tyres","i":1.5,"a":0,"v":1}',
    '{"type":"tyres","i":1,"a":4,"v":1}', '{"type":"tyres","i":1,"a":0,"v":61}', '{"type":"tyres","i":1,"a":0}', '{"type":"tyres","i":1,"a":0,"v":1,"id":4}'])
    assert.equal(parseMessage(m, CTX), null, m);
});
```

- [ ] **Step 2:** fails. **Step 3:** add `parseTyres` beside `parseKnock` (reuse `finite` and its `id` check; no `id` key when undefined), register `tyres: parseTyres` in the parser table, bump `CODE_VERSION`. If an existing test pins the version number literally, update only that constant reference and say so in the PR.
- [ ] **Step 4:** `node --test tests/netcodec.test.mjs` passes.

## Task 4: send, relay, apply (`game.js`)

- [ ] **Step 1:** next to `netSendKnock` add:

```js
const TYRES_PENDING = new Map();   // #1418: a shove that arrived before the stacks exist on this device
function netSendTyres(e) {
  if (!NET.session || !NET.link) return;
  const msg = { type: 'tyres', i: e.stack, a: e.a, v: e.v };
  if (NET.role === 'H') { for (const peerId of NET.slots.keys()) NET.link.send(peerId, { ...msg, id: NET.you }); }
  else NET.link.send(HOST_ID, msg);
}
function netFallTyres(msg) { if (TYRES) TYRES.pushStack(msg.i, msg.a, msg.v); else TYRES_PENDING.set(msg.i, msg); }
```

- [ ] **Step 2:** `ensureTyres` passes `onStack: netSendTyres` (hoisted declaration, like `netSendKnock`), and right after `createTyreStacks` replays `TYRES_PENDING` through `pushStack` and clears it. `resetProps` also clears `TYRES_PENDING`.
- [ ] **Step 3:** host receive branch beside the `knock` one: `if (msg.type === 'tyres') { if (!knockAllowed(knockSeen, id, 'tyres#' + msg.i, performance.now())) { NET.bad++; return; } netFallTyres(msg); for (const other of NET.slots.keys()) if (other !== peerId) NET.link.send(other, { type: 'tyres', i: msg.i, a: msg.a, v: msg.v, id }); return; }`. Guest branch beside its `knock` one: accept only when `msg.id !== undefined && msg.id !== NET.you && NET.lobby?.players.some((p) => p.id === msg.id)`, then `netFallTyres(msg)`; else `NET.bad++`.

## Task 5: browser test, changelog, run

- [ ] **Step 1:** in `tests/test_multiplayer_cruise.py` add `test_a_tyre_stack_knocked_over_falls_for_the_other_player(pair_world)`, modelled on `test_a_prop_knocked_over_falls_for_the_other_player` (same fixture and join helpers): both pages `jump_to_yard` and wait for `tyreState().engine === 'ready'` (helpers in `tests/test_knock.py` and `tests/test_tyres.py`); the sender runs `drive_into_stacks`; the receiver waits (`timeout=120000`) for `window.__mm.tyreState().displaced > 0`.
- [ ] **Step 2:** run foreground: `python -m pytest tests/test_multiplayer_cruise.py -k tyre_stack -x`, then `node --test tests/`.
- [ ] **Step 3:** `CHANGELOG.md` `[Unreleased]`, newest first: tyre stacks you knock over on the Crash-Platz now **fall for everyone** in a **multiplayer** session.

## Review Focus

- No echo: a pushed stack never sends; `reported` is cleared only by `reset`.
- A message never builds the stacks on a device far from the yard.
- `parseTyres` bounds every field; `pushStack` refuses a forged index.
