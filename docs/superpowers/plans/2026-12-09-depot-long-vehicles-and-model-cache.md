# Depot long vehicles and model cache Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** At the depot, the vehicles that look biggest get real models (long row included), and moving around inside the depot never re-downloads a file or flips a model to a cover and back.

**Architecture:** The pure rules live in `depot.js` (`depotWants` ranks by apparent size with a score margin; new `depotEvictions` decides which cached files go). `game.js` keeps the glue: `stepDepot` stamps when each id was last wanted and evicts only what `depotEvictions` returns; `requestDepotModel` feeds a small download pool instead of one chain.

**Tech Stack:** Vanilla ES modules, three.js (already vendored), `node --test` for pure modules, pytest + Playwright for the browser.

**Spec:** [`docs/superpowers/specs/2026-12-09-depot-long-vehicles-and-model-cache-design.md`](../specs/2026-12-09-depot-long-vehicles-and-model-cache-design.md)

## Global Constraints

- New `DEPOT` keys (in `depot.js:9`, nothing else changes there): `keepRatio: 0.6`, `cacheMax: 12`, `loadMax: 3`.
- `nearMax 6`, `keepMax 8`, `near 100`, `keep 130`, `show 180`, `build 190` stay as they are. Never more than `keepMax` real models alive.
- score = `span / Math.max(d, 1)`, `d` = distance from the player to the slot origin (`s.x`, `s.z`).
- Leaving the depot (`dist > DEPOT.show`) gives back every file the depot fetched (`cached` empty at 600 m, as today).
- Buildless stack: no package, no bundler. Comments follow the file's style (`// #1032: …`).
- CHANGELOG: one entry under `[Unreleased]`, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, written for the player.
- Run Playwright in the foreground, never in the background. Commit and push the branch before the slow e2e run.

## Review Focus

- A slot object without a finite `span` (old fixture, future layout change) — `depotWants` must throw, not rank by `NaN`.
- Player standing exactly on a slot origin (`d = 0`) — score must stay finite (`max(d, 1)`).
- Fewer than `nearMax` candidates within `near` (the west end of the strip, the long row beyond 100 m) — `keep` must still hold everything within `keep` radius up to `keepMax` (cutoff 0).
- A file still in use by something else (driven car, Choose car open, Postauto bus, rally hall) when `depotEvictions` names it — eviction stays guarded by `canEvict`, the id stays owned and is retried next frame.
- A download that finishes after the player walked out of `show` — its file must be given back on the next frame (the owned set is evicted wholesale beyond `show`).

---

### Task 1: `depotWants` ranks by apparent size with a score margin

**Files:**
- Modify: `depot.js:9` (add `keepRatio: 0.6`), `depot.js:62-68` (`depotWants`)
- Test: `tests/depot.test.mjs`

**Interfaces:**
- Consumes: slots from `depotLayout` — `{ id, x, z, span, … }`.
- Produces: `depotWants(x, z, slots, drivenId, cfg = DEPOT) -> { load: string[], keep: Set<string> }` (shape unchanged; `load ⊆ keep`).

- [ ] **Step 1: Give the `row` fixture a span and write the failing tests**

The existing `row` helper (`tests/depot.test.mjs`, `// #807` block) builds slots without `span`; under the new fail-fast rule that throws. Add `span: 4` to every slot it makes (equal spans keep the existing two `depotWants` tests' expectations exactly as they are — do not change their assertions). Add `keepRatio: 0.6` to the test's `cfg` spread (it inherits it from `DEPOT` anyway). Then add:

```js
test('depotWants: a long vehicle far away beats a small car nearer when it looks bigger (#1032)', () => {
  const slots = [{ id: 'car', x: 20, z: 0, span: 2 }, { id: 'bus', x: 50, z: 0, span: 12 }, { id: 'mini', x: 30, z: 0, span: 2 }];
  const w = depotWants(0, 0, slots, null, { ...cfg, nearMax: 2 });
  assert.deepEqual(w.load, ['bus', 'car']);                 // 12/50 = 0.24 > 2/20 = 0.1 > 2/30
});

test('depotWants: keep holds slots within keepRatio of the cutoff score, capped at keepMax (#1032)', () => {
  // scores from x 0: a 4/10 = .4, b 4/20 = .2, c 4/30 = .133, d 4/40 = .1 (cutoff .2 with nearMax 2; .6 × .2 = .12)
  const slots = ['a', 'b', 'c', 'd'].map((id, i) => ({ id, x: 10 * (i + 1), z: 0, span: 4 }));
  const w = depotWants(0, 0, slots, null, { ...cfg, nearMax: 2, keepMax: 8 });
  assert.deepEqual(w.load, ['a', 'b']);
  assert.deepEqual([...w.keep].sort(), ['a', 'b', 'c']);    // d at .1 < .12 is out
  assert.deepEqual([...depotWants(0, 0, slots, null, { ...cfg, nearMax: 2, keepMax: 2 }).keep].sort(), ['a', 'b']);   // c qualifies but the cap is 2
});

test('depotWants: standing on a slot stays finite, a slot without a span throws (#1032)', () => {
  assert.deepEqual(depotWants(0, 0, [{ id: 'a', x: 0, z: 0, span: 3 }], null, cfg).load, ['a']);
  assert.throws(() => depotWants(0, 0, [{ id: 'a', x: 5, z: 0 }], null, cfg), /span/);
});

test('depotWants over the real layout: from the strip centre the long row gets models (#1032)', () => {
  // build defs exactly as the existing layout tests do for bus/tanker, plus four everyday cars; the point is the rule, not the table
  const defs = { compact: car('everyday', 1.3), hyper: car('sport', 1.3, 0.8, 83.3, 21), mini: car('screen', 1.0), bus: car('utility', 1.3, 4.8, 27.8, 4), tanker: TANKER };
  const slots = depotLayout(Object.keys(defs), defs);
  const w = depotWants(DEPOT.x, DEPOT.z, slots, null, { ...DEPOT, nearMax: 2 });
  assert.deepEqual(w.load.sort(), ['bus', 'tanker']);
});
```

- [ ] **Step 2: Run to verify the new tests fail**

Run: `node --test tests/depot.test.mjs`
Expected: the four new tests FAIL (distance ranking, no throw); the existing ones pass.

- [ ] **Step 3: Implement the ranking in `depot.js`**

Rank the non-driven slots within `near` by score (stable sort, descending); throw `Error('depotWants: slot <id> has no span')` when `!Number.isFinite(s.span)`. `load` = first `nearMax`. `cutoff` = score of `load[nearMax-1]` if `load.length === nearMax`, else `0`. `keep` = slots within `keep` radius with score ≥ `cutoff * cfg.keepRatio`, by score, first `keepMax`, as a `Set`. Update the `#807` comment above it to say the ranking is apparent size (#1032).

- [ ] **Step 4: Run the tests**

Run: `node --test tests/depot.test.mjs`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add depot.js tests/depot.test.mjs
git commit -m "fix(depot): rank parked models by apparent size with a score margin (#1032)"
```

---

### Task 2: `depotEvictions` — keep files while at the depot, LRU-capped

**Files:**
- Modify: `depot.js` (add `cacheMax: 12` to `DEPOT`; new export after `depotWants`)
- Test: `tests/depot.test.mjs`

**Interfaces:**
- Produces: `depotEvictions(owned: Iterable<string>, lastWanted: Map<string, number>, keep: Set<string>, dist: number, cfg = DEPOT) -> string[]` — ids whose file to give back, oldest-wanted first. An id missing from `lastWanted` counts as oldest (`-Infinity`).

- [ ] **Step 1: Write the failing tests**

```js
import { depotEvictions } from '../depot.js';   // add to the existing import line

test('depotEvictions: nothing goes while at the depot and under cacheMax (#1032)', () => {
  assert.deepEqual(depotEvictions(['a', 'b'], new Map([['a', 1], ['b', 2]]), new Set(), 50, { ...DEPOT, cacheMax: 2 }), []);
});

test('depotEvictions: over cacheMax the least recently wanted outside keep go (#1032)', () => {
  const last = new Map([['a', 1], ['b', 5], ['c', 3], ['d', 9]]);
  assert.deepEqual(depotEvictions(['a', 'b', 'c', 'd'], last, new Set(['a']), 50, { ...DEPOT, cacheMax: 2 }), ['c', 'b']);   // a is kept even though oldest
});

test('depotEvictions: everything goes once the player is beyond show (#1032)', () => {
  assert.deepEqual(depotEvictions(['a', 'b'], new Map(), new Set(['a']), DEPOT.show + 1).sort(), ['a', 'b']);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/depot.test.mjs`
Expected: FAIL — `depotEvictions` is not exported.

- [ ] **Step 3: Implement `depotEvictions` in `depot.js`**

Beyond `cfg.show`: all of `owned`. Otherwise: if `owned.size <= cacheMax` → `[]`; else the ids not in `keep`, sorted by `lastWanted.get(id) ?? -Infinity` ascending, the first `owned.size - cacheMax` of them (fewer if `keep` covers the rest).

- [ ] **Step 4: Run the tests**

Run: `node --test tests/depot.test.mjs`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add depot.js tests/depot.test.mjs
git commit -m "feat(depot): keep fetched models cached while at the depot, LRU-capped (#1032)"
```

---

### Task 3: Wire the cache and a download pool into `game.js`

**Files:**
- Modify: `game.js:155` (import `depotEvictions`), `game.js:8103-8104` (`DEPOT_S`), `game.js:8217-8232` (`freeDepotSlot`, `requestDepotModel`), `game.js:8240-8253` (`stepDepot`), `game.js:8276-8279` (`window.__mm.depot`), `depot.js:9` (add `loadMax: 3`)
- Test: `tests/test_depot.py`

**Interfaces:**
- Consumes: `depotWants` (Task 1), `depotEvictions(owned, lastWanted, keep, dist)` (Task 2), existing `canEvict(id)`, `evictVehicleModel(id)`, `loadVehicleModel(id) -> Promise<boolean>`, `gltfState(id)`.
- Produces: `window.__mm.depot()` gains `downloads: number` (depot-started downloads since page load) and `loading: number` (in flight now).

- [ ] **Step 1: Write the failing e2e tests** (in `tests/test_depot.py`, after `test_a_depot_evicted_vehicle_loads_again_in_choose_car`)

```python
LONG = ("bus", "fizz", "mixer", "blaze", "tanker", "harvester")


def test_long_row_gets_models_from_the_strip_centre(server):
    """#1032: from the middle of the strip the long vehicles look biggest, so they get real models, not covers."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        page.evaluate(AT_DEPOT)
        page.wait_for_function(NEAR_BUILT, timeout=240000)
        d = depot(page)
        b.close()
    long_real = [s["id"] for s in d["slots"] if s["id"] in LONG and s["model"] == "gltf"]
    assert len(long_real) >= 4, d   # tanker, harvester, fizz, bus rank top (spec table)
    assert not errors, errors


def test_moving_inside_the_depot_never_downloads_twice(server):
    """#1032: west end -> centre -> west end -> centre: every file is fetched once, the models come back without a download."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        west = f"() => window.__mm.sim({DEPOT_X - 62}, {DEPOT_Z}, 0, 0, 0.1, [])"
        page.evaluate(west)
        page.wait_for_function(NEAR_BUILT, timeout=240000)
        page.evaluate(AT_DEPOT)
        page.wait_for_function(NEAR_BUILT + " && window.__mm.depot().loading === 0", timeout=240000)
        first = depot(page)["downloads"]
        for spot in (west, AT_DEPOT):
            page.evaluate(spot)
            page.wait_for_function(NEAR_BUILT, timeout=T)
        d = depot(page)
        b.close()
    assert d["downloads"] == first, (first, d["downloads"])
    assert d["real"] <= 8, d
    assert not errors, errors


def test_downloads_run_in_parallel(server):
    """#1032: arriving at the depot starts more than one download at once."""
    with sync_playwright() as p:
        b, page, errors = open_page(p, server)
        page.evaluate(AT_DEPOT)
        peak = page.evaluate("() => new Promise(r => { let m = 0; const t0 = performance.now(); (function f() { m = Math.max(m, window.__mm.depot().loading); if (performance.now() - t0 > 20000 || window.__mm.depot().real >= 6) r(m); else requestAnimationFrame(f); })(); })")
        b.close()
    assert 2 <= peak <= 3, peak
    assert not errors, errors
```

`NEAR_BUILT` is an arrow-function string; for the combined condition write a separate constant
`NEAR_BUILT_IDLE = "() => { const d = window.__mm.depot(); return d.loading === 0 && d.real === Math.min(6, d.slots.filter(s => s.id !== window.__mm.carsel().id).length) && d.slots.every(s => s.model); }"` instead of string concatenation.

- [ ] **Step 2: Run to verify they fail**

Run: `python3 -m pytest tests/test_depot.py -k "long_row or downloads_twice or parallel" -v` (foreground, timeout ≥ 15 min)
Expected: FAIL — `downloads`/`loading` missing, long row all covers.

- [ ] **Step 3: Implement the glue in `game.js`**

- `DEPOT_S`: drop `loadChain`; add `lastWanted: new Map()`, `loading: 0`, `downloads: 0`. `queued` stays the set of ids waiting.
- `freeDepotSlot(id)`: remove and dispose the parked mesh only — no eviction.
- `requestDepotModel(id)`: same guard as today, add to `queued`, then `pumpDepotLoads()`.
- New `pumpDepotLoads()`: while `loading < DEPOT.loadMax`, take the first id of `DEPOT_S.wants.load` that is in `queued`; drop queued ids no longer in `wants.load` or not `idle`; for the taken id: `queued.delete`, `owned.add`, `loading++`, `downloads++`, `loadVehicleModel(id).finally(() => { loading--; pumpDepotLoads(); })`.
- `stepDepot`: after computing `wants`, stamp `DEPOT_S.lastWanted.set(id, performance.now())` for each id in `wants.keep`; replace the `owned`-eviction line (`game.js:8252`) with: for each id of `depotEvictions(DEPOT_S.owned, DEPOT_S.lastWanted, wants.keep, dist)` that `canEvict(id)` → `evictVehicleModel(id); DEPOT_S.owned.delete(id)`. The early return `if (dist > DEPOT.build) return;` only guards the first layout, so `stepDepot` keeps running out to 600 m — verify the eviction still runs beyond `show` (the 600 m test proves it).
- `window.__mm.depot()`: add `downloads: DEPOT_S.downloads, loading: DEPOT_S.loading`.
- Update the `#807` comments on `DEPOT_S`, `freeDepotSlot`, `requestDepotModel` to describe the new behaviour (#1032).

- [ ] **Step 4: Unit tests, commit, push, then the e2e run**

Run: `node --test tests/depot.test.mjs` → all PASS. Commit and push the branch first:

```bash
git add game.js depot.js tests/test_depot.py
git commit -m "fix(depot): cache depot models while there and download three at once (#1032)"
git push -u origin HEAD
```

Then, in the foreground: `python3 -m pytest tests/test_depot.py -v`
Expected: all PASS, including the existing `test_depot_builds_only_the_nearest_models_and_frees_them` (600 m → `cached == []`) and `test_a_depot_evicted_vehicle_loads_again_in_choose_car`.

- [ ] **Step 5: CHANGELOG and commit**

Add under `[Unreleased]` (timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`), e.g.:
`` - `YYYY-MM-DD HH:MM` At the depot the **long vehicles** show as real models when you look at them, and cars no longer turn back into **grey covers** while you walk around. ``

```bash
git add CHANGELOG.md
git commit -m "docs(changelog): depot long vehicles and model cache (#1032)"
git push
```
