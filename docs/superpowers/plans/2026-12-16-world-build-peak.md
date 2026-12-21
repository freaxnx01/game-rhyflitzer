# Lower the world-build memory peak Implementation Plan (#2150)

**Goal:** Merge each role once its last part is pushed. Live memory at the highest stage boundary: 753 -> <= 600 MB. The world stays identical.

**Architecture:** A pure `roleseal.js`, node-tested, seals a role: it builds the merged mesh now and leaves a frozen `SEALED` list in its place. `game.js` calls it at three stage boundaries. The six merge loops take the stored meshes in the unchanged key order.

**Spec:** `docs/superpowers/specs/2026-12-16-world-build-peak-design.md` (measurement, per-role table, cause).

## Global Constraints

- The world must not change. `tests/test_world_fingerprint.py` and `tests/world_fingerprint/*.json` are not edited.
- `mergeRole`, `roleMesh`, `freeCpuCopy` and `pickGeometry` move without any change to their code.
- Browser checks: foreground, GPU browser (`PW_CDP_ENDPOINT=http://192.168.1.120:9223`), one Playwright file, never the full suite.
- CHANGELOG: German, with an indented `- en:` line. Timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`.
- Buildless. Line numbers: main `5140b006`.

---

### Task 1: `roleseal.js` (TDD)

**Files:** `roleseal.js`, `tests/roleseal.test.mjs`

- [ ] **Step 1: Write the failing test**, `tests/roleseal.test.mjs`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEALED, createRoleSeal, assertOpen } from '../roleseal.js';

const setup = () => { const built = []; return { built, seal: createRoleSeal((role, list) => { built.push(role); return { role, n: list.length }; }) }; };

test('seal_listedRole_builtNowAndSealed', () => {
  const { built, seal } = setup(), a = { grass: [1, 2], road: [3] };
  seal.seal([a], ['grass']);
  assert.deepEqual(built, ['grass']); assert.equal(a.grass, SEALED); assert.deepEqual(a.road, [3]);
});
test('seal_keepsKeyOrder', () => {
  const { seal } = setup(), a = { road: [1], grass: [2], wall: [3] };
  seal.seal([a], ['grass']);
  assert.deepEqual(Object.keys(a), ['road', 'grass', 'wall']);
});
test('seal_null_everyRoleOfEveryLayer', () => {
  const { built, seal } = setup(), a = { grass: [1] }, b = { wall: [2], roof: [3] };
  seal.seal([a, b], null);
  assert.deepEqual(built, ['grass', 'wall', 'roof']); assert.equal(b.roof, SEALED);
});
test('seal_twice_buildsOnce', () => { const { built, seal } = setup(), a = { grass: [1] }; seal.seal([a], ['grass']); seal.seal([a], null); assert.deepEqual(built, ['grass']); });
test('take_sealed_storedMeshNoRebuild', () => {
  const { built, seal } = setup(), a = { grass: [1, 2] };
  seal.seal([a], ['grass']);
  assert.deepEqual(seal.take(a, 'grass'), { role: 'grass', n: 2 });
  assert.deepEqual(built, ['grass']); assert.equal('grass' in a, false);
});
test('take_open_buildsNow', () => {
  const { built, seal } = setup(), a = { road: [1, 2, 3] };
  assert.deepEqual(seal.take(a, 'road'), { role: 'road', n: 3 }); assert.deepEqual(built, ['road']); assert.equal('road' in a, false);
});
test('take_sameRoleTwoLayers_keptApart', () => {
  const { seal } = setup(), a = { wall: [1] }, b = { wall: [1, 2] };
  seal.seal([a, b], ['wall']);
  assert.equal(seal.take(b, 'wall').n, 2); assert.equal(seal.take(a, 'wall').n, 1);
});
test('assertOpen_sealed_throwsNamingRole', () => assert.throws(() => assertOpen(SEALED, 'grass'), /grass/));
test('SEALED_directPush_throws', () => assert.throws(() => SEALED.push(1), TypeError));
```

- [ ] **Step 2:** Run `node --test tests/roleseal.test.mjs`. Expected: FAIL (no module).
- [ ] **Step 3: Implement** `roleseal.js`:

```js
// roleseal.js (#2150): merge a role as soon as its last part is pushed, not every role at the end of the build --
// the part lists of all roles held at once were the world-build memory peak. Pure: build(role, list) comes in.
export const SEALED = Object.freeze([]);   // a sealed role's list: a late push throws instead of being lost
export function assertOpen(list, role) {
  if (list === SEALED) throw new Error(`push: the ${role} role was already merged (roleseal.js); move its seal point after this push`);
}
export function createRoleSeal(build) {
  const meshes = new Map();   // layer -> Map(role -> mesh)
  const of = (layer) => meshes.get(layer) || meshes.set(layer, new Map()).get(layer);
  return {
    seal(layers, roles = null) {
      for (const layer of layers) for (const role of roles || Object.keys(layer)) {
        const list = layer[role];
        if (!list || list === SEALED) continue;
        of(layer).set(role, build(role, list));
        layer[role] = SEALED;   // replaced, never deleted: for...in keeps the first-push order
      }
    },
    take(layer, role) {
      const list = layer[role], mesh = list === SEALED ? of(layer).get(role) : build(role, list);
      of(layer).delete(role); delete layer[role];
      return mesh;
    },
  };
}
```

- [ ] **Step 4:** `node --test tests/roleseal.test.mjs`. Expected: PASS. Commit `feat(world): roleseal.js merges a role once its parts are complete (#2150)`.

### Task 2: Seal the roles in `game.js`

**Files:** `game.js`

- [ ] **Step 1:** Next to the other imports, add `import { createRoleSeal, assertOpen } from './roleseal.js';   // #2150`.
- [ ] **Step 2:** After `partsCleared` (`game.js:1127`), add
  `const PART_LAYERS = [parts, partsModern, partsPast, partsFuture, partsPresent, partsCleared];   // #2150: the six part maps, for ROLE_SEAL`.
- [ ] **Step 3:** In `push()` (`game.js:1133`), pull the layer ternary into `const layer = ...;`. Then call
  `assertOpen(layer[role], role);` before `(layer[role] ||= []).push(geo.index ? geo.clone() : geo);`. Keep the trailing comment.
- [ ] **Step 4:** Move the block from the `// #323: the merged roles exist twice` comment through `function roleMesh` (`game.js:3401-3444`), unchanged, to just above `// ---------- build the world ----------` (`game.js:2614`). Its `const`s (`CPU_GEO`, `GPU_VERTEX_BYTES`) would otherwise be in TDZ at the seal points. Below it, add:
  `const ROLE_SEAL = createRoleSeal((role, list) => { const m = roleMesh(role, list); freeCpuCopy(m); return m; });   // #2150`
- [ ] **Step 5:** Add the three seal points, each directly above its `await loadStage(...)` line:
  - above `loadStage('roads'` (`game.js:2703`): `ROLE_SEAL.seal(PART_LAYERS, ['grass', 'meadow', 'water']);   // #2150: complete after the ground stage (130 MB of parts)`
  - above `loadStage('houses'` (`game.js:3048`): `ROLE_SEAL.seal(PART_LAYERS, ['roadOsm', 'rail', 'retaining', 'motorway']);   // #2150: complete after the bridges`
  - above `loadStage('trees')` (`game.js:3103`): `ROLE_SEAL.seal(PART_LAYERS);   // #2150: nothing pushes a role after the props stage`
- [ ] **Step 6:** In the six merge loops (`game.js:3445-3450`), replace `roleMesh(role, X[role])` with `ROLE_SEAL.take(X, role)`. Remove each loop's `freeCpuCopy(m);` and `delete X[role];`, because `take` does both. Every attach and every `MESH`/`ERA.mesh`/... assignment stays as it is.
- [ ] **Step 7:** `node --check game.js` and `node --test tests/roleseal.test.mjs`. Commit `perf(world): merge each role once its parts are complete (#2150)`, then push the branch.

### Task 3: `tools/load_peak.py`

**Files:** `tools/load_peak.py`, `game.js`

- [ ] **Step 1:** As the first line of `loadStage` (`game.js:224`), add `if (window.__loadStageHook) await window.__loadStageHook(stage);   // #2150: tools/load_peak.py reads the heap here`.
- [ ] **Step 2:** Write the script. It takes `--query` (default `gfx=full`) and needs `PW_CDP_ENDPOINT`. It uses async Playwright `connect_over_cdp` and serves the repo root on `0.0.0.0` at the LAN address (`tests/gpu_browser.py:lan_host_for`). It makes two loads, each in a fresh context with `Network.setCacheDisabled`. It polls `Runtime.getHeapUsage` (`usedSize + backingStorageSize`) every 0.1 s.
  - **Plain load:** the overall sampled peak.
  - **Hooked load:** an init script sets `window.__loadStageHook = (s) => new Promise((r) => { window.__lpGo = r; console.info('LOADPEAK ' + s); })`. On each `LOADPEAK` console line, read the heap, send `HeapProfiler.collectGarbage`, read it again, then run `page.evaluate('window.__lpGo()')`.
  - In both loads, wait for `start_ready()` (copied from `tests/conftest.py`, timeout 900 s), then 15 s. Force a GC and read the settled value.
  - Print one row per stage: before GC, then live. Then the overall sampled peak and the settled value.
  - Do not use CDP breakpoints: `collectGarbage` hangs while the page is paused.
- [ ] **Step 3:** Run it on the branch in the foreground, under `systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=0`. Put its table in the PR body next to the "before" table from the spec. Commit `chore(tools): load_peak.py measures the world-build memory per stage (#2150)`.

### Task 4: Verify the world is unchanged

**Files:** none (verification only)

- [ ] **Step 1:** `PW_CDP_ENDPOINT=http://192.168.1.120:9223 python3 -m pytest tests/test_world_fingerprint.py -q` in the foreground, with a timeout of at least 25 min. All 5 variants must pass. If `hand` or `ehrendingen` raises `push: the <role> role was already merged`, take that role out of the S1/S2 list and re-run. Never edit the baselines.
- [ ] **Step 2:** In Task 3's live column, the highest stage must be <= 600 MB (main: 753). If it is not, report it in the PR. Don't tune the seal lists to hit it.

### Task 5: CHANGELOG

**Files:** `CHANGELOG.md`

- [ ] **Step 1:** Under `## [Unreleased]` → `### Changed`, at the top:

```markdown
- `<TZ=Europe/Zurich date '+%F %H:%M'>` Die Welt braucht beim **Laden** weniger **Speicher**: jeder Teil wird gleich zusammengefügt, sobald er fertig ist, statt alle am Schluss. Das hilft iPads, die beim Laden abstürzten.
  - en: Building the world needs less **memory** while **loading**: each part is merged as soon as it is complete instead of all at the end. This helps iPads that crashed while loading.
```

- [ ] **Step 2:** Commit `docs(changelog): world-build memory peak (#2150)` and push.
