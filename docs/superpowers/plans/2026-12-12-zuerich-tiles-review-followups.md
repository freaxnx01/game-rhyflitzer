# Zürich tiles review follow-ups (M4, M5, M6) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Retry failed tile fetches while in range (M4), drop superseded `ensureLoaded` waiters (M5), and stop the loading screen at the start ring (M6).

**Architecture:** M4 lives entirely in the pure streamer (`zuerich-streamer.js`): failed detail layers carry `failedAt`/`tries` and `tick` moves them back to `wait`. M5 adds an optional `AbortSignal` to `world.ensureLoaded` and an `AbortController` per teleport job in `main.js`. M6 adds a pure `startRingProgress` helper to `zuerich-start.js` and rewrites `loadStart` in `main.js` to prioritize the ring and tick in 50 ms slices.

**Tech Stack:** Vanilla ES modules, `node:test` (`node --test tests/*.test.mjs`), no build step.

**Spec:** `docs/superpowers/specs/2026-12-12-zuerich-tiles-review-followups-design.md`

## Global Constraints

- `RETRY_AFTER_MS = 10000`, `RETRY_LIMIT = 3` (retries after the first failure), both exported from `zuerich-streamer.js`.
- Only **fetch** failures are retried; a build that throws (`runStep`) is never retried.
- `tilesSettled` / `anyFailed` in `main.js` stay unchanged: a failed tile still counts as settled.
- `isIdle()` unchanged: a `failed` layer is not pending.
- `START_TICK_MS = 50`, `START_SLICE_MS = 250` in `main.js` next to `START_RADIUS`.
- No new dependencies, no `package.json` changes. ES modules, `const`/`let` only.
- Order: dispatch after #1748 merges (its Task 2 edits the same three files); rebase onto it if it lands first.

## Review Focus

1. A tile that fails, retries, and leaves the plan while its retry fetch is in flight: the late result must be ignored (the existing `detail.get(layer.id) !== layer` guard) — test in Task 1.
2. A tile that keeps failing: after the 3rd retry it stays `failed` forever while in range, no 4th fetch — test in Task 1.
3. A failed tile that leaves range and comes back: it gets a fresh fetch and a fresh retry count — test in Task 1.
4. `ensureLoaded` with an already-aborted signal registers no waiter — test in Task 2.
5. The start counter with buildings-radius smaller than detail radius: `built` never exceeds `total` even when extra layers exist — test in Task 3.

---

### Task 1: Retry failed tile fetches (M4)

**Files:** `poc/webgpu-zuerich/js/zuerich-streamer.js`, `tests/poc-zuerich-streamer.test.mjs`, `poc/webgpu-zuerich/README.md`

**Interfaces:**
- Produces: `export const RETRY_AFTER_MS = 10000`, `export const RETRY_LIMIT = 3` from `zuerich-streamer.js`. Detail layers gain `failedAt: number|undefined`, `tries: number|undefined`. No public method changes.

- [ ] **Step 1: Extend the test helper.** In `setup(...)` in `tests/poc-zuerich-streamer.test.mjs`, add an option `failFetchTimes = {}` (id → number of times the fetch of that id rejects before it succeeds). Keep `failFetch` (always rejects) as is. Count rejections per id inside `fetchTile`; reject with the same `TimeoutError` `DOMException` while the count is below `failFetchTimes[id]`.

- [ ] **Step 2: Write the failing tests** (silence `console.warn`/`console.info` in each with the pattern of `fetchTimesOut_tileFailed_streamerIdle`):

```js
import { createStreamer, FADE_MS, RETRY_AFTER_MS, RETRY_LIMIT } from '../poc/webgpu-zuerich/js/zuerich-streamer.js';

test('failedFetch_retriedAfterDelay_tileShown', async () => {
  const s = setup({ grid: LINE(3), failFetchTimes: { '1_0': 1 } });
  s.streamer.update({ x: 250, z: 250 });
  await settle(s);
  assert.deepEqual(s.streamer.stats().failed, ['1_0']);
  s.clock.t += RETRY_AFTER_MS - 1;
  s.streamer.tick();
  assert.equal(s.log.fetched.filter((id) => id === '1_0').length, 1, 'no retry before the delay');
  s.clock.t += 1;
  s.streamer.tick();
  assert.equal(s.log.fetched.filter((id) => id === '1_0').length, 2, 'retried once the delay is over');
  await settle(s);
  assert.deepEqual(s.streamer.stats().failed, []);
  assert.ok(s.streamer.stats().loaded.includes('1_0'));
  assert.equal(s.coarseMeshes.get('1_0').visible, false);
});

test('failedFetch_givesUpAfterRetryLimit', async () => {
  const s = setup({ grid: LINE(3), failFetch: ['1_0'] });
  s.streamer.update({ x: 250, z: 250 });
  for (let round = 0; round < RETRY_LIMIT + 3; round++) {
    await settle(s);
    s.clock.t += RETRY_AFTER_MS;
    s.streamer.tick();
  }
  await settle(s);
  assert.equal(s.log.fetched.filter((id) => id === '1_0').length, 1 + RETRY_LIMIT);
  assert.deepEqual(s.streamer.stats().failed, ['1_0']);
  assert.equal(s.coarseMeshes.get('1_0').visible, true);
});

test('failedBuild_isNotRetried', async () => {
  const { s } = await failingRun({ detail: '1_0' });
  const fetches = s.log.fetched.filter((id) => id === '1_0').length;
  s.clock.t += RETRY_AFTER_MS * 2;
  s.streamer.tick();
  await settle(s);
  assert.equal(s.log.fetched.filter((id) => id === '1_0').length, fetches);
  assert.deepEqual(s.streamer.stats().failed, ['1_0']);
});

test('failedFetch_leavesAndReturns_freshRetryCount', async () => {
  // grid LINE(5), small distances so that moving to x = 2250 drops 0_0 from the plan
  const near = { load: 600, unload: 900, buildingsLoad: 0, buildingsUnload: 0 };
  const s = setup({ grid: LINE(5), distances: near, failFetch: ['0_0'] });
  s.streamer.update({ x: 250, z: 250 });
  for (let round = 0; round < RETRY_LIMIT + 1; round++) {
    await settle(s);
    s.clock.t += RETRY_AFTER_MS;
    s.streamer.tick();
  }
  const before = s.log.fetched.filter((id) => id === '0_0').length;
  assert.equal(before, 1 + RETRY_LIMIT);
  s.streamer.update({ x: 2250, z: 250 });
  await settle(s);
  s.streamer.update({ x: 250, z: 250 });
  await flush();
  assert.equal(s.log.fetched.filter((id) => id === '0_0').length, before + 1, 'back in range: fetched again');
});

test('retryInFlight_tileLeavesPlan_resultIgnored', async () => {
  const near = { load: 600, unload: 900, buildingsLoad: 0, buildingsUnload: 0 };
  const s = setup({ grid: LINE(5), distances: near, failFetchTimes: { '0_0': 1 }, deferred: true });
  s.streamer.update({ x: 250, z: 250 });
  await flush();
  for (const id of [...s.pending.keys()]) s.resolveFetch(id);
  await settle(s);
  s.clock.t += RETRY_AFTER_MS;
  s.streamer.tick();
  assert.ok(s.pending.has('0_0'), 'the retry fetch is in flight');
  s.streamer.update({ x: 2250, z: 250 });
  s.resolveFetch('0_0');
  await settle(s);
  assert.ok(!s.log.added.includes('0_0'));
  assert.ok(!s.streamer.stats().loaded.includes('0_0'));
});
```

If a test's distances do not drop/restore the tile as the comment says, adjust only the `near` numbers or focus x so the stated condition holds (check with `planLoads` semantics in `zuerich-tile-grid.js`); keep the assertions.

- [ ] **Step 3: Run to verify they fail**

Run: `node --test tests/poc-zuerich-streamer.test.mjs`
Expected: FAIL — `RETRY_AFTER_MS` is undefined / no second fetch.

- [ ] **Step 4: Implement in `zuerich-streamer.js`**
  - Export the two constants.
  - Fetch rejection handler: when `detail.get(layer.id) === layer`, set `state = 'failed'`, `failedAt = now()`, `tries = (layer.tries ?? 0) + 1`. Warning text: when `tries > RETRY_LIMIT` say it "stays coarse", otherwise "will be retried in 10 s".
  - New `function retryFailed(t)`: for each detail layer with `state === 'failed' && layer.failedAt !== undefined && layer.tries <= RETRY_LIMIT && t - layer.failedAt >= RETRY_AFTER_MS`: `console.info(\`Zürich streamer: retrying tile ${id} (retry ${tries} of ${RETRY_LIMIT}).\`)`, set `state = 'wait'`, delete `failedAt`. If any moved, `pumpFetches()`.
  - `tick`: call `retryFailed(now())` first.
  - `runStep` unchanged (it never sets `failedAt`).
  - Update the header comment's life-cycle line to mention `failed -> wait` for fetch failures.

- [ ] **Step 5: Update `poc/webgpu-zuerich/README.md`** "Build budget" paragraph: replace "A tile that fails to load **stays coarse** (the page does not retry in a loop and the car keeps driving on the coarse ground)." with: "A tile that fails to load is **retried three times, 10 s apart**; after that it **stays coarse** until it leaves the unload distance (the car keeps driving on the coarse ground meanwhile)."

- [ ] **Step 6: Run the full node suite**

Run: `node --test tests/*.test.mjs`
Expected: all pass (the existing `fetchTimesOut_tileFailed_streamerIdle` still sees one warning and idle — it does not advance the clock 10 s).

- [ ] **Step 7: Commit**

```bash
git add poc/webgpu-zuerich/js/zuerich-streamer.js tests/poc-zuerich-streamer.test.mjs poc/webgpu-zuerich/README.md
git commit -m "feat(poc): retry a failed Zürich tile fetch while in range (#1765)"
```

### Task 2: Cancellable `ensureLoaded` waiters (M5)

**Files:** `poc/webgpu-zuerich/js/zuerich-tiled-world.js`, `poc/webgpu-zuerich/js/main.js`, `tests/poc-zuerich-tiled-world.test.mjs`

**Interfaces:**
- Produces: `world.ensureLoaded(x, z, r, signal?: AbortSignal) -> Promise<void>`; `world.waiterCount() -> number`.

- [ ] **Step 1: Write the failing tests** (next to `ensureLoaded_resolvesAfterTilesAdded`, same `tiledWith`/`out` helpers):

```js
test('ensureLoaded_aborted_dropsWaiter_neverResolves', async () => {
  const view = tiledWith([]);
  const [x, z] = [10, -100];
  const controller = new AbortController();
  let done = false;
  view.ensureLoaded(x, z, 300, controller.signal).then(() => { done = true; });
  assert.equal(view.waiterCount(), 1);
  controller.abort();
  assert.equal(view.waiterCount(), 0);
  for (const id of view.wanted(x, z, 300)) view.addTile(id, out.tiles.get(id));
  await Promise.resolve();
  assert.equal(done, false);
});

test('ensureLoaded_alreadyAborted_registersNothing', () => {
  const view = tiledWith([]);
  const controller = new AbortController();
  controller.abort();
  view.ensureLoaded(10, -100, 300, controller.signal);
  assert.equal(view.waiterCount(), 0);
});

test('ensureLoaded_resolved_waiterGone', async () => {
  const view = tiledWith([]);
  const [x, z] = [10, -100];
  const loaded = view.ensureLoaded(x, z, 300, new AbortController().signal);
  for (const id of view.wanted(x, z, 300)) view.addTile(id, out.tiles.get(id));
  await loaded;
  assert.equal(view.waiterCount(), 0);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/poc-zuerich-tiled-world.test.mjs`
Expected: FAIL — `view.waiterCount is not a function`.

- [ ] **Step 3: Implement in `zuerich-tiled-world.js`**: `ensureLoaded(x, z, r, signal)`: resolved-already path unchanged; `signal?.aborted` → return `new Promise(() => {})`; otherwise push the waiter and, if `signal`, `signal.addEventListener('abort', () => { waiters = waiters.filter((w) => w !== waiter); }, { once: true })`. Add `waiterCount: () => waiters.length` to the returned object and to the doc comment at line ~93.

- [ ] **Step 4: Wire `main.js` teleport**: in `teleport(...)`, create `const abort = new AbortController()` per job, store it on the job (`job.abort = abort`), pass `abort.signal` to `world.ensureLoaded`. Where `teleporting?.resolve(null)` supersedes the old job, also call `teleporting?.abort.abort()`. In `stepTeleport`, call `job.abort.abort()` when the job finishes (next to `teleporting = null`).

- [ ] **Step 5: Run the full node suite**

Run: `node --test tests/*.test.mjs`
Expected: all pass. Also `node --check poc/webgpu-zuerich/js/main.js` prints nothing.

- [ ] **Step 6: Commit**

```bash
git add poc/webgpu-zuerich/js/zuerich-tiled-world.js poc/webgpu-zuerich/js/main.js tests/poc-zuerich-tiled-world.test.mjs
git commit -m "fix(poc): drop superseded Zürich teleport waiters (#1765)"
```

### Task 3: Loading screen stops at the start ring (M6)

**Files:** `poc/webgpu-zuerich/js/zuerich-start.js`, `poc/webgpu-zuerich/js/main.js`, `tests/poc-zuerich-start.test.mjs`, `CHANGELOG.md`

**Interfaces:**
- Produces: `startRingProgress(needDetail: string[], needBuildings: string[], hasDetail: (id) => boolean, hasBuildings: (id) => boolean) -> { built: number, total: number, done: boolean }` exported from `zuerich-start.js`.

- [ ] **Step 1: Write the failing tests** in `tests/poc-zuerich-start.test.mjs` (extend the import with `startRingProgress`):

```js
test('startRingProgress_countsOnlyTheRing', () => {
  const detail = new Set(['a', 'b', 'x', 'y']);      // x, y are outside the ring
  const buildings = new Set(['a', 'z']);
  const p = startRingProgress(['a', 'b', 'c'], ['a', 'b'], (id) => detail.has(id), (id) => buildings.has(id));
  assert.deepEqual(p, { built: 3, total: 5, done: false });
});

test('startRingProgress_neverPastTotal_doneWhenRingBuilt', () => {
  const all = () => true;
  const p = startRingProgress(['a', 'b'], ['a'], all, all);
  assert.deepEqual(p, { built: 3, total: 3, done: true });
});

test('startRingProgress_emptyRing_isDone', () => {
  assert.deepEqual(startRingProgress([], [], () => false, () => false), { built: 0, total: 0, done: true });
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/poc-zuerich-start.test.mjs`
Expected: FAIL — `startRingProgress` is not exported.

- [ ] **Step 3: Implement `startRingProgress`** in `zuerich-start.js` (pure; `done = built === total`).

- [ ] **Step 4: Rewrite `loadStart` in `main.js`** (around line 280):
  - Add `const START_TICK_MS = 50;` and `const START_SLICE_MS = 250;` next to `START_RADIUS` (line ~65).
  - Import `startRingProgress` alongside `spotPose`.
  - After `streamer.update(at)`: `streamer.prioritize(needDetail)`.
  - Loop body: `const sliceEnd = performance.now() + START_SLICE_MS; do streamer.tick(START_TICK_MS); while (performance.now() < sliceEnd && !progress().done);` where `progress = () => startRingProgress(needDetail, needBuildings, (id) => layers.detail.has(id), (id) => layers.buildings.has(id))`.
  - Exit when `progress().done || (stats.queued === 0 && stats.building === null)`; on exit (use `try/finally`) call `streamer.prioritize(null)` and `streamer.resetMaxBuildMs()`.
  - Status line: `` `Zürich wird geladen … ${p.built} / ${p.total}` ``.

- [ ] **Step 5: CHANGELOG** — under `## [Unreleased]` → `### Changed`, newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:
  `` - `<timestamp>` **Zürich PoC**: a tile that fails to load is now **retried** a few times instead of staying flat, and the **loading screen** only waits for the tiles around the start. ``

- [ ] **Step 6: Run the full node suite and a syntax check**

Run: `node --test tests/*.test.mjs && node --check poc/webgpu-zuerich/js/main.js`
Expected: all pass, no output from `--check`.

- [ ] **Step 7: Commit**

```bash
git add poc/webgpu-zuerich/js/zuerich-start.js poc/webgpu-zuerich/js/main.js tests/poc-zuerich-start.test.mjs CHANGELOG.md
git commit -m "fix(poc): stop the Zürich loading screen at the start ring (#1765)"
```

### Task 4: In-browser smoke check

**Files:** none (verification only)

- [ ] **Step 1: Commit and push the branch first** (see the stack's Tooling & Testing rule).
- [ ] **Step 2: Run the Zürich page test in the foreground** (never `run_in_background`):

Run: `pytest tests/test_poc_webgpu_zuerich.py -x -q` (timeout ≥ 600 s)
Expected: pass. If it is skipped for lack of a browser, say so in the PR; do not claim it passed.
