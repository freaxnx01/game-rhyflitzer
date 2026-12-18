# Lighter light profile (#2203) Implementation Plan

**Goal:** the light profile gets no shadow map, a shorter view, half the forest trees and half the street props, deterministically; full profile and world fingerprint unchanged.
**Spec:** `docs/superpowers/specs/2026-12-18-lighter-light-profile-design.md` (read the Collisions section first).
**Global constraints:** buildless game, no new packages; pure logic tested with `node --test tests/<file>.test.mjs`; `tests/test_world_fingerprint.py` must not change; in full, every new code path must be a no-op (`keep >= 1` returns the input list untouched, `view` 1, `treeCull` Infinity). Landing: independent of #2191; whichever lands second rebases (CHANGELOG `[Unreleased]`, nearby `game.js`). No dry runs; no full Playwright suite (about 2 h).

### Task 1: Pure thinning and the profile fields

**Files:** `thin.js`, `gfxprofile.js`, `tests/thin.test.mjs`, `tests/gfxprofile.test.mjs`

- [ ] **Step 1: write the failing tests.** `tests/thin.test.mjs`: `unitHash(x, z, salt)` is in [0, 1), is stable for equal input, differs for another salt; `keepAt(x, z, 1, s)` is always true without hashing; over a 200 x 200 grid at 3 m steps `keepAt(..., 0.5, s)` keeps 45-55 %; `thinList(list, 1, s)` returns the same array object; `thinList(list, 0.5, s)` keeps a subset in original order, and the same call twice gives equal results. In `tests/gfxprofile.test.mjs` update the two `profileSettings_*` expectations to the new objects below.
- [ ] **Step 2: implement** `thin.js` (no DOM):

```js
export function unitHash(x, z, salt = 0) {
  let h = Math.imul(Math.round(x * 16) | 0, 0x27d4eb2d) ^ Math.imul(Math.round(z * 16) | 0, 0x165667b1) ^ Math.imul(salt | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export const keepAt = (x, z, keep, salt) => keep >= 1 || unitHash(x, z, salt) < keep;
export const thinList = (list, keep, salt, xz = (t) => [t[0], t[1]]) => keep >= 1 ? list : list.filter((t) => { const [x, z] = xz(t); return keepAt(x, z, keep, salt); });
export const THIN_SALT = Object.freeze({ forestEdge: 11, forestFill: 12, single: 13, prop: 14 });
```

In `gfxprofile.js` set light `{ fitN: 2, fieldRefine: false, shadows: false, shadowMap: 1024, pixelRatio: 1, view: 0.6, treeCull: 1000, treeKeep: 0.5, propKeep: 0.5 }` and full `{ fitN: 4, fieldRefine: true, shadows: true, shadowMap: 2048, pixelRatio: null, view: 1, treeCull: Infinity, treeKeep: 1, propKeep: 1 }`.
- [ ] **Step 3:** `node --test tests/thin.test.mjs tests/gfxprofile.test.mjs`; all pass. Commit.

### Task 2: Thin the trees

**Files:** `game.js`, `trees.js`, `tests/trees.test.mjs`

- [ ] **Step 1: failing test** in `tests/trees.test.mjs`: `lodTier(dist, tier, cull = Infinity)` returns `'gone'` above `cull`, leaves `'gone'` only below `cull - 50` (hysteresis), and behaves exactly as today when `cull` is omitted.
- [ ] **Step 2:** `import { thinList, THIN_SALT } from './thin.js'` in `game.js`. After the scatter loop (`game.js:3174`) and before the collider loop (`:3177`): `TREES.splice(0, TREES.length, ...thinList(TREES, GFX.treeKeep, THIN_SALT.single))`. In the OSM-woods block (`:3183`) wrap `placed.edge` and `placed.fill` with `thinList(..., GFX.treeKeep, THIN_SALT.forestEdge / forestFill)` before the `free()` loop; add `dropped` (edge + fill lengths before minus after) to `window.__mm.counts.forest`. Trunk colliders are registered from the kept lists only, so none is left behind.
- [ ] **Step 3:** `lodTier` gets the `cull` argument and the `'gone'` tier (`trees.js:86`). In `stepTreeLod` (`game.js:3630`) pass `GFX.treeCull`; guard `f.fine` (`for (const im of f.fine || [])`: a tile may go coarse to gone before its fine tier was ever built); set `f.bill.visible` to false while the tier is `'gone'`. The early return on `!TREES_ON.solid` must not skip the cull when `GFX.treeCull` is finite: the billboard style has no solid tiers but still needs `f.bill.visible = bill && tier !== 'gone'`, which `treesVisible` (`game.js:4147`) must respect too.
- [ ] **Step 4:** `node --test tests/trees.test.mjs`; commit.

### Task 3: Thin the props, keep knock sync correct

**Files:** `game.js`, `knock.js`, `tests/knock.test.mjs`

- [ ] **Step 1: failing test** in `tests/knock.test.mjs` for a new pure `propWire(p, i)` exported from `knock.js`: returns `p.n` when it is a number, else `i`.
- [ ] **Step 2:** in `propMeshes` (`game.js:2406`), replace the plain `for (const p of props) (byKind[p.kind] ||= []).push(p)` by a loop that counts `n` per kind over the unthinned list, sets `p.n = n`, and skips the push when `!p.yard && !keepAt(p.x, p.z, GFX.propKeep, THIN_SALT.prop)`. Thin the `past` (modern) list the same way. Add `window.__mm.counts.propsDropped`.
- [ ] **Step 3:** `knock.js`: `all.push({ kind, i, wire: propWire(p, i), p, g, ... })`; key `byKind` by `a.wire` (`:310`); send `i: a.wire` in `knocked?.()` (`:384`). Instance matrices keep using `a.i`. Do not change `knockRemote`'s signature.
- [ ] **Step 4:** `node --test tests/knock.test.mjs`; commit.

### Task 4: No shadow map, shorter view, debug hook

**Files:** `game.js`, `tests/test_gfx_profile.py`

- [ ] **Step 1: extend** `tests/test_gfx_profile.py::test_query_light_and_full` (hand-traced layout, SwiftShader, fast): `gfx()` returns `shadows` false / true, `view` 0.6 / 1, `treeKeep`, `propKeep`, `treeCull`; light: `window.__mm.sunlight().shadows` is false and `scene.fog` far is 840 (linear) or density about 0.00158 (exp2, switch the style with the existing style hook); full: 2048 map, shadows true, fog 1400 / 0.00095.
- [ ] **Step 2:** `game.js`: `const shadowsOn = (St) => St.shadows && GFX.shadows;` used in `applyStyle` (`:4145`) and `setCave` (`:4170-4171`) for `renderer.shadowMap.enabled` and `sun.castShadow`. Scale the two fog factories (`:4131` `new THREE.Fog(c, 320 * GFX.view, 1400 * GFX.view)`, `:4137` density `/ GFX.view`) and `DAY_FOG_DENSITY` (`:4156`, `/ GFX.view`). Leave `camera.far` (4200), `drawShadow` and the AO strip alone. Extend `window.__mm.gfx()` (`:7660`).
- [ ] **Step 3:** run only `tests/test_gfx_profile.py` (foreground); commit.

### Task 5: Real-world check on the GPU browser and changelog

**Files:** `tests/test_gfx_light_thin.py`, `CHANGELOG.md`

- [ ] **Step 1:** new `tests/test_gfx_light_thin.py`, real world (no route stubs), `PW_CDP_ENDPOINT=http://192.168.1.120:9223`, one light load and one full load: `counts.forest` solid in light is 45-55 % of full and `dropped` > 0 in light, 0 in full; `counts.props` per kind in light is 40-60 % of full, `lamp` and `hydrant` included; `window.__mm.knockProps('bench')` entries in light all carry a `n` that exists in full (same x, z at that index in full: record the full list first, compare); after `?gfx=light` the pause/start flow still reaches driveable. Foreground only; commit and push before running.
- [ ] **Step 2:** `CHANGELOG.md` under `[Unreleased]`, German with an indented `- en:` line, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`: light profile has **no shadows**, a **shorter view**, and **half the trees and street props**.
- [ ] **Step 3:** do not run the full suite; do not commit `tests/test_world_fingerprint.py` changes. Open the PR; the GPU-browser before/after measurement (`tools/load_peak.py`, normal and 4x throttled) is added in an interactive session.
