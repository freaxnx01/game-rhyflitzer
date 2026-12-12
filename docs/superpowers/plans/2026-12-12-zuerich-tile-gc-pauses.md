# Zürich Tiles Without GC Pauses Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Halve the main-thread allocation of a teleport leg in the Zürich PoC so `test_teleport_zoo_then_altstetten` passes 3 of 3 on the GPU browser with unchanged limits.

**Architecture:** Profile-guided allocation diet. A GPU-browser test samples the allocation of the Zoo → Altstetten leg (947 MB measured). The streamer stops building arrays every tick and gains two cheap accessors (`busy()`, `tileState(id)`) that `main.js` uses instead of `stats()` in per-frame paths; the rail bed's cell keys become small integers; `isPaved` drops `Math.hypot`.

**Tech Stack:** vanilla ES modules, `node --test`, pytest + Playwright over CDP on the GPU browser (`PW_CDP_ENDPOINT`).

**Spec:** `docs/superpowers/specs/2026-12-12-zuerich-tile-gc-pauses-design.md`

## Global Constraints

- PoC only: nothing outside `poc/webgpu-zuerich/` and `tests/`. The game and `CHANGELOG.md` stay untouched.
- No change to tile data (`poc/webgpu-zuerich/data/**`), the pipeline, `STEP_WORK`, the build budget or `MAX_BUILD_MS = 25`.
- Every geometry stays identical: all existing `tests/poc-zuerich-*.test.mjs` must stay green unchanged.
- `ALLOC_LEG_MAX_MB = 500` (sampled, Zoo → Altstetten, from 947 MB measured 2026-12-12).
- Rail bed key: `CELL_ROW = 4096`, `CELL_OFFSET = 2048`.
- GPU-browser tests run in the foreground; commit and push before starting them.

## Review Focus

- A tile whose fetch failed during a teleport: expected the car still goes down (`tilesSettled` treats `failed` as settled, `anyFailed` true) — test in Task 2 (`tileState_failedFetch_isFailed`) plus the existing streamer failure tests.
- A tile that is fading out (`hiding`) when the teleport checks it: expected it still counts as loaded, as `stats().loaded` did — test in Task 2 (`tileState_fadingOut_isHiding`).
- Two queued layers at the same distance: expected the build order unchanged (detail before buildings, first seen first) — the existing `tests/poc-zuerich-streamer.test.mjs` order tests, run in Task 2.
- A focus that does not move for many frames, then moves: expected distances re-measured on the move (no stale plan) — test in Task 2 (`update_sameFocusThenMove_replansOnMove`).
- Bed cells at negative indices near the tile's west/north edge: expected keys round-trip and stay below 2³⁰ — test in Task 3.

---

### Task 1: Allocation test for the teleport leg (GPU browser)

**Files:** `tests/test_poc_webgpu_zuerich_shots.py`

**Interfaces:**
- Produces: `sampled_allocation_mb(page, run) -> dict[str, float]` (MB by owner file) and `teleport_to(page, label)`, used by Task 4.

- [ ] **Step 1: Write the failing test** (next to `test_teleport_zoo_then_altstetten`; add `import collections`)

```python
ALLOC_LEG_MAX_MB = 500   # #1748: sampled allocation of the Zoo -> Altstetten leg; 947 MB measured 2026-12-12 before the fix


def teleport_to(page, label):
    page.evaluate("(pose) => window.__poc.setPose(pose)", jump_pose(label))
    page.evaluate("() => window.__poc.waitTiles()")


def sampled_allocation_mb(page, run):
    """MB allocated while `run()` runs (CDP sampling heap profiler, garbage included), by the nearest zuerich-*.js / main.js frame."""
    cdp = page.context.new_cdp_session(page)
    cdp.send("HeapProfiler.enable")
    cdp.send("HeapProfiler.startSampling", {"samplingInterval": 16384, "includeObjectsCollectedByMajorGC": True,
                                            "includeObjectsCollectedByMinorGC": True})
    run()
    profile = cdp.send("HeapProfiler.stopSampling")["profile"]
    by_owner = collections.Counter()
    stack = [(profile["head"], "(other)")]
    while stack:
        node, owner = stack.pop()
        name = node["callFrame"]["url"].rsplit("/", 1)[-1]
        owner = name if name.startswith("zuerich-") or name == "main.js" else owner
        by_owner[owner] += node["selfSize"]
        stack.extend((child, owner) for child in node.get("children", []))
    return {owner: size / 1e6 for owner, size in by_owner.items()}


def test_teleport_allocation(gpu_browser):
    page = open_gpu_page(gpu_browser)
    teleport_to(page, "Zoo Zürich")
    page.wait_for_timeout(3000)
    by_owner = sampled_allocation_mb(page, lambda: teleport_to(page, "Zürich Altstetten"))
    total = sum(by_owner.values())
    print(f"\nALLOC Zoo -> Altstetten {total:.0f} MB: " +
          ", ".join(f"{owner} {mb:.0f}" for owner, mb in sorted(by_owner.items(), key=lambda kv: -kv[1])[:10]))
    assert total <= ALLOC_LEG_MAX_MB, f"{total:.0f} MB > {ALLOC_LEG_MAX_MB} MB: {by_owner}"
```

Also replace the two inline `setPose`/`waitTiles` lines of `test_teleport_zoo_then_altstetten` with `teleport_to(page, label.replace(" (again)", ""))`.

- [ ] **Step 2: Commit and push, then run it (foreground) and confirm it fails at ~950 MB**

Run: `python3 -m pytest tests/test_poc_webgpu_zuerich_shots.py::test_teleport_allocation -x -s` (needs `PW_CDP_ENDPOINT`; skipped without it — then note "not run, no GPU browser" in the PR)
Expected: FAIL, `ALLOC` line around 900–1000 MB with `zuerich-rail.js`, `main.js`, `zuerich-pavement.js`, `zuerich-streamer.js` on top.

- [ ] **Step 3: Commit**

```bash
git add tests/test_poc_webgpu_zuerich_shots.py
git commit -m "test(poc): measure the allocation of a Zürich teleport leg (#1748)"
```

### Task 2: Streamer without per-tick arrays, plus `busy()` and `tileState(id)`

**Files:** `poc/webgpu-zuerich/js/zuerich-streamer.js`, `poc/webgpu-zuerich/js/main.js`, `tests/poc-zuerich-streamer.test.mjs`

**Interfaces:**
- Produces: `streamer.busy() -> number` (equals `stats().queued + (stats().building ? 1 : 0)`), `streamer.tileState(id) -> 'wait'|'fetching'|'queued'|'building'|'shown'|'hiding'|'failed'|null` (the detail layer's state).

- [ ] **Step 1: Write the failing tests** (use the file's `setup`, `settle`, `flush`, `LINE`, `gridIds`)

```js
test('busy_matchesStatsWhileBuilding', async () => {
  const s = setup({ steps: 10 });
  const expected = () => { const st = s.streamer.stats(); return st.queued + (st.building ? 1 : 0); };
  assert.equal(s.streamer.busy(), 0);
  s.streamer.update({ x: 250, z: 250 });
  assert.equal(s.streamer.busy(), expected());
  await flush();
  for (let k = 0; k < 20; k++) {
    s.streamer.tick(3);
    assert.equal(s.streamer.busy(), expected());
  }
  await settle(s);
  assert.equal(s.streamer.busy(), 0);
});

test('tileState_followsTheDetailLayer', async () => {
  const s = setup();
  assert.equal(s.streamer.tileState('0_0'), null);
  s.streamer.update({ x: 250, z: 250 });
  assert.ok(['wait', 'fetching'].includes(s.streamer.tileState('0_0')));
  await settle(s);
  assert.equal(s.streamer.tileState('0_0'), 'shown');
});

test('tileState_failedFetch_isFailed', async () => {
  const s = setup({ failFetch: ['1_0'] });
  s.streamer.update({ x: 250, z: 250 });
  await settle(s);
  assert.equal(s.streamer.tileState('1_0'), 'failed');
  assert.ok(s.streamer.stats().failed.includes('1_0'));
});

test('tileState_fadingOut_isHiding', async () => {
  const near = { load: 300, unload: 400, buildingsLoad: 300, buildingsUnload: 400 };
  const s = setup({ distances: near });
  s.streamer.update({ x: 250, z: 250 });
  await settle(s);
  s.streamer.update({ x: 2250, z: 250 });   // 0_0 leaves the unload distance and starts its fade-out
  assert.equal(s.streamer.tileState('0_0'), 'hiding');
  assert.ok(s.streamer.stats().loaded.includes('0_0'));
});

test('update_sameFocusThenMove_replansOnMove', async () => {
  const near = { load: 300, unload: 400, buildingsLoad: 300, buildingsUnload: 400 };
  const s = setup({ distances: near });
  for (let k = 0; k < 5; k++) s.streamer.update({ x: 250, z: 250 });
  await settle(s);
  s.streamer.update({ x: 2250, z: 250 });
  await settle(s);
  assert.equal(s.streamer.tileState('4_0'), 'shown');
  assert.equal(s.streamer.tileState('0_0'), null);
});
```

(If the fake setup's `REACH` floor keeps `0_0` loaded at `x: 2250`, move the focus further along a `LINE(9)` grid; the assertions stay the same.)

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/poc-zuerich-streamer.test.mjs`
Expected: FAIL — `s.streamer.busy is not a function` / `tileState is not a function`.

- [ ] **Step 3: Implement in `zuerich-streamer.js`**

- Add `busy()` and `tileState(id)` to the returned object (`tileState`: `detail.get(id)?.state ?? null`).
- Keep `const maps = [detail, buildings];` once in the closure; `advanceFades`, `isIdle`, `busy` loop over `maps` and `map.values()` — no spread arrays.
- `removeFaded`: create the `faded` array only when the first faded-out layer is found (`(faded ??= []).push(layer)`), return early if none; sort and removal logic unchanged.
- `nextJob`: one pass keeping the best queued layer by `ahead(a, b) || kindRank(a) - kindRank(b)` (detail = 0, buildings = 1), replacing only on `< 0`, detail map walked first — the same order the stable sort gave.
- `pumpFetches`: pick the nearest `'wait'` layer with one pass over `detail.values()` (replace only on `ahead < 0`); drop the `nearest` helper if unused.
- `measure()`: the grid's `{ id, box }` list is built once at creation; `measure` returns at once when `focus.x`/`focus.z` equal the last measured ones.

- [ ] **Step 4: Use the accessors in `main.js`**

- `stepTeleport`: `do streamer.tick(buildBudget.budgetMs()); while (performance.now() < until && streamer.busy() > 0);`
- `tilesSettled(ids)`: `ids.every((id) => { const state = streamer.tileState(id); return state === 'failed' || ((state === 'shown' || state === 'hiding') && world.tile(id)); })`
- `anyFailed(ids)`: `ids.some((id) => streamer.tileState(id) === 'failed')`

- [ ] **Step 5: Run the whole node suite**

Run: `node --test tests/*.test.mjs`
Expected: all pass (the existing streamer tests guard build order, fades, removals, failures).

- [ ] **Step 6: Commit**

```bash
git add poc/webgpu-zuerich/js/zuerich-streamer.js poc/webgpu-zuerich/js/main.js tests/poc-zuerich-streamer.test.mjs
git commit -m "perf(poc): streamer ticks without per-frame arrays (#1748)"
```

### Task 3: Small-integer rail bed keys and `isPaved` without `Math.hypot`

**Files:** `poc/webgpu-zuerich/js/zuerich-rail.js`, `poc/webgpu-zuerich/js/zuerich-pavement.js`, `tests/poc-zuerich-rail.test.mjs`, `tests/poc-zuerich-pavement.test.mjs`

**Interfaces:**
- Produces: `export const bedKey(i, j)`, `export const bedCellI(key)`, `export const bedCellJ(key)` from `zuerich-rail.js` (exported for the test only; behaviour unchanged).

- [ ] **Step 1: Write the failing tests**

```js
// tests/poc-zuerich-rail.test.mjs (add bedKey, bedCellI, bedCellJ to the import from zuerich-rail.js)
test('bedKey_roundTripsAndStaysASmallInteger', () => {
  for (const i of [-2047, -400, -1, 0, 1, 400, 2047]) {
    for (const j of [-2047, -400, -1, 0, 1, 400, 2047]) {
      const key = bedKey(i, j);
      assert.equal(bedCellI(key), i);
      assert.equal(bedCellJ(key), j);
      assert.ok(Number.isInteger(key) && key >= 0 && key * 9 + 8 < 2 ** 30, `key ${key} of (${i}, ${j})`);
    }
  }
});
```

```js
// tests/poc-zuerich-pavement.test.mjs
test('isPaved_agreesWithDistanceToPavementSource', () => {
  for (let x = -40; x <= 140; x += 0.7) {
    for (let z = -60; z <= 160; z += 1.3) {
      assert.equal(isPaved(index, x, z), distanceToPavementSource(index, x, z) !== Infinity, `(${x}, ${z})`);
    }
  }
});
```

- [ ] **Step 2: Run to verify the rail test fails**

Run: `node --test tests/poc-zuerich-rail.test.mjs tests/poc-zuerich-pavement.test.mjs`
Expected: rail FAIL (`bedKey` not exported; after exporting, `key * 9 + 8 < 2 ** 30` fails with today's 65536/32768). The pavement test passes today — it pins behaviour for Step 3.

- [ ] **Step 3: Implement**

- `zuerich-rail.js`: `CELL_ROW = 4096`, `CELL_OFFSET = 2048`; export `bedKey`, `bedCellI`, `bedCellJ`; update the comment (keys stay small integers: a key above 2³⁰ is a heap number in every Map that holds it).
- `zuerich-pavement.js`: a `distanceSquaredToSegment(px, pz, segment)` next to `distanceToSegment` (same projection, returns `ex * ex + ez * ez`); `isPaved` compares it with `PAVE_RADIUS_SQUARED = PAVE_RADIUS * PAVE_RADIUS`. `distanceToSegment` uses `Math.sqrt(distanceSquaredToSegment(...))` instead of `Math.hypot`.

- [ ] **Step 4: Run the whole node suite**

Run: `node --test tests/*.test.mjs`
Expected: all pass (the bed-surface and ground tests pin the geometry).

- [ ] **Step 5: Commit**

```bash
git add poc/webgpu-zuerich/js/zuerich-rail.js poc/webgpu-zuerich/js/zuerich-pavement.js tests/poc-zuerich-rail.test.mjs tests/poc-zuerich-pavement.test.mjs
git commit -m "perf(poc): rail bed keys and paved test without heap numbers (#1748)"
```

### Task 4: Verify on the GPU browser and drop the `xfail`

**Files:** `tests/test_poc_webgpu_zuerich_shots.py`

- [ ] **Step 1: Push, then run the allocation test (foreground)**

Run: `python3 -m pytest tests/test_poc_webgpu_zuerich_shots.py::test_teleport_allocation -x -s`
Expected: PASS, `ALLOC` ≤ 500 MB.

- [ ] **Step 2: Run the teleport test three times with the CI runners idle**

Run: `for n in 1 2 3; do python3 -m pytest tests/test_poc_webgpu_zuerich_shots.py::test_teleport_zoo_then_altstetten -x -s --runxfail || break; done`
Expected: 3 passes.

- [ ] **Step 3a: If 3 of 3 passed** — remove `@pytest.mark.xfail(strict=False, reason="#1748: GC pauses after a teleport")` from `test_teleport_zoo_then_altstetten` and the words "the teleport test is an expected failure until #1748." from the module docstring. Put the three runs' `worst` dicts and the ALLOC line in the PR body.

- [ ] **Step 3b: If not** — keep the `xfail`, put the ALLOC table and the failing `worst` dicts in the PR body, and state in the PR that the follow-up is the Web Worker build of the rail bed (spec, Approaches 3). Do not change any limit.

- [ ] **Step 4: Commit**

```bash
git add tests/test_poc_webgpu_zuerich_shots.py
git commit -m "test(poc): teleport Zoo -> Altstetten holds the step limit (#1748)"
```
