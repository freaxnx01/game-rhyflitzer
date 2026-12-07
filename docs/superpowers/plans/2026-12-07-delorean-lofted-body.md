# DeLorean lofted body Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The DeLorean's primitives car gets a lofted steel-and-glass hull from a `DELOREAN` station table, replacing the two flat extrudes.

**Architecture:** A pure station table in `carbody.js` goes through the existing `loftBody` (no change to it). `buildDelorean`'s primitives path in `game.js` builds one hull mesh with two material groups, like `buildCompact`, adds the compact's wheel wells, and re-seats nose/tail detail on the loft's end caps. The glTF path (#831) is untouched.

**Tech Stack:** Vanilla ES modules, three.js (vendored), `node --test` for pure modules, Playwright/pytest for the browser.

**Spec:** [`docs/superpowers/specs/2026-12-07-delorean-lofted-body-design.md`](../specs/2026-12-07-delorean-lofted-body-design.md)

## Global Constraints

- DeLorean primitives car: `meshes <= 56`, `triangles <= 30000` (`window.__mm.carStats()`).
- Measured size (`window.__mm.carSize()`): length 4.27 ± 0.03, width 2.0 ± 0.05 (mirrors), height 1.14 ± 0.05.
- `tests/test_car_look.py`, `tests/test_wheels.py`, `tests/test_vehicles.py` pass **without edits**.
- No change to `loftBody`, `crossSection`, `FILLET`, `COMPACT`, `buildGltfVehicle`, `dressGullwing`.
- Nose/tail detail sits at most 5 mm proud of the loft caps (x = 2.13 / -2.14).
- No new dependency, no build step. Run every Playwright test in the foreground.
- Game code lives in `game.js`, not `index.html` (AGENT-NOTES.md).

## Review Focus

- **Glb load finishing after the primitives build:** swapping primitives → model must still free the hull geometry (covered by the unchanged `test_delorean_rebuilds_free_gpu_memory` and `test_delorean_model_swaps_in_from_the_url`; run both in Task 2).
- **Doors open on the start screen:** the hull is solid under the open gull-wings; the door panels must still move (`test_delorean_doors_open_on_the_start_screen_and_close_for_the_run`, Task 2).
- **Glass hook finds the hull's glass group by index**, not the first door pane (`test_delorean_glass_is_dark_and_opaque`, Task 2).
- **Smooth style:** `applyStyle` flips `carMats.steel.flatShading`; the loft must not error or crack (`test_smoke.py -k "error or style or car"`, Task 2).
- **Shadow quad still shorter than the compact's** (`test_shadow.py::test_delorean_shadow_is_shorter`, Task 2).

---

### Task 1: `DELOREAN` station table

**Files:**
- Modify: `carbody.js` (add `DELOREAN` after `COMPACT`, line ~22)
- Test: `tests/carbody.test.mjs`

**Interfaces:**
- Produces: `export const DELOREAN = { stations: [...] }` in `carbody.js`, same station shape as `COMPACT` (`{ x, floor, belt, roof, wSill, wBelt, wRoof, span: { top, side } }`, last station without `span`).

- [ ] **Step 1: Write the failing tests** (append to `tests/carbody.test.mjs`, add `DELOREAN` to the import)

```js
test('DELOREAN: stations rise in x, tumblehome, span flags, 4.27 long and 1.14 to the roof', () => {
  const st = DELOREAN.stations;
  assert.ok(st.length >= 7);
  for (let i = 1; i < st.length; i++) assert.ok(st[i].x > st[i - 1].x, `x rises at ${i}`);
  for (const s of st) { assert.ok(s.floor < s.belt && s.belt < s.roof, `heights at x=${s.x}`); assert.ok(s.wRoof < s.wBelt && s.wBelt <= s.wSill, `tumblehome at x=${s.x}`); }
  for (let i = 0; i < st.length - 1; i++) assert.ok(typeof st[i].span.top === 'boolean' && typeof st[i].span.side === 'boolean', `span flags at ${i}`);
  close(st[0].x, -2.14, 1e-9); close(st[st.length - 1].x, 2.13, 1e-9);
  close(Math.max(...st.map(s => s.roof)), 1.14, 1e-9);
  assert.ok(Math.max(...st.map(s => s.wSill)) <= 0.95);
});

test('DELOREAN: a wedge -- the nose is lower than the bonnet, the bonnet lower than the roof', () => {
  const st = DELOREAN.stations, nose = st[st.length - 1];
  const bonnet = st.find(s => s.x > 0.5 && s.x < 1.2);
  assert.ok(nose.roof < 0.70, `nose ${nose.roof}`);
  assert.ok(bonnet && nose.roof < bonnet.roof && bonnet.roof < 1.0, JSON.stringify(bonnet));
});

test('loftBody(DELOREAN): watertight, windscreen, rear window and door glass; bodyBox 4.27 x 1.86', () => {
  const L = loftBody(DELOREAN), P = L.positions, n = P.length / 3;
  const canon = new Map(), id = new Array(n);
  for (let i = 0; i < n; i++) { const k = [0, 1, 2].map(j => P[3 * i + j].toFixed(6)).join(','); if (!canon.has(k)) canon.set(k, i); id[i] = canon.get(k); }
  const edges = new Map();
  for (const idx of [L.bodyIndices, L.glassIndices]) for (let i = 0; i < idx.length; i += 3) for (const [a, b] of [[idx[i], idx[i + 1]], [idx[i + 1], idx[i + 2]], [idx[i + 2], idx[i]]]) { const p = id[a], q = id[b], k = p < q ? `${p}-${q}` : `${q}-${p}`; edges.set(k, (edges.get(k) ?? 0) + 1); }
  for (const [k, c] of edges) assert.equal(c, 2, `edge ${k}`);
  const found = { windscreen: 0, rear: 0, door: 0 };
  for (let t = 0; t < L.glassIndices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map(i => L.glassIndices[t + i]);
    const x = (P[3 * a] + P[3 * b] + P[3 * c]) / 3, z = Math.abs(P[3 * a + 2] + P[3 * b + 2] + P[3 * c + 2]) / 3;
    if (z >= 0.77) found.door++; else if (x > 0) found.windscreen++; else if (x < -0.8) found.rear++;
  }
  assert.ok(found.windscreen > 0 && found.rear > 0 && found.door > 0, JSON.stringify(found));
  const b = bodyBox(DELOREAN);
  close(b.l, 4.27, 1e-9); close(b.w, 1.86, 0.02);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/carbody.test.mjs`
Expected: FAIL — `DELOREAN` is not exported (SyntaxError on import).

- [ ] **Step 3: Add `DELOREAN` to `carbody.js`** with the spec's table, verbatim, and a comment line naming each station's role (tail cap, engine deck, rear window, roof, windscreen, bonnet, wedge, nose):

| x | floor | belt | roof | wSill | wBelt | wRoof | span |
|---|---|---|---|---|---|---|---|
| -2.14 | 0.30 | 0.70 | 0.80 | 0.86 | 0.86 | 0.74 | `{ top: false, side: false }` |
| -1.95 | 0.22 | 0.86 | 0.95 | 0.93 | 0.92 | 0.80 | `{ top: false, side: false }` |
| -1.25 | 0.22 | 0.90 | 1.00 | 0.93 | 0.92 | 0.74 | `{ top: true, side: false }` |
| -0.78 | 0.22 | 0.92 | 1.14 | 0.93 | 0.91 | 0.62 | `{ top: false, side: true }` |
| 0.05 | 0.22 | 0.90 | 1.14 | 0.93 | 0.91 | 0.62 | `{ top: true, side: true }` |
| 0.95 | 0.22 | 0.86 | 0.90 | 0.93 | 0.91 | 0.80 | `{ top: false, side: false }` |
| 1.78 | 0.24 | 0.70 | 0.75 | 0.90 | 0.88 | 0.78 | `{ top: false, side: false }` |
| 2.13 | 0.30 | 0.52 | 0.63 | 0.82 | 0.80 | 0.70 | — (last) |

- [ ] **Step 4: Run the full node suite**

Run: `node --test tests/*.test.mjs`
Expected: all pass (the three new tests included).

- [ ] **Step 5: Commit**

```bash
git add carbody.js tests/carbody.test.mjs
git commit -m "feat(vehicles): DELOREAN station table for the loft (#947)"
```

### Task 2: Build the DeLorean primitives car from the loft

**Files:**
- Modify: `game.js:113` (imports), `game.js:115` (add `DELOREAN` to the `carbody.js` import), `game.js:~3441` (module-level loft), `game.js:3499-3523` (`buildDelorean` primitives path)
- Modify: `delorean.js:5-9` (delete `DELOREAN_BODY`, `DELOREAN_GLASS` and their comments; keep `profileSize`)
- Modify: `tests/delorean.test.mjs` (delete the two profile tests, lines 7-17, and the two names from the import)
- Modify: `CHANGELOG.md` (`[Unreleased]` → `### Changed`)

**Interfaces:**
- Consumes: `DELOREAN`, `loftBody`, `archRadius`, `ARCH` from `carbody.js`.
- Produces: `const DELOREAN_LOFT = loftBody(DELOREAN)` at module level next to `LOFT`.

- [ ] **Step 1: Run the existing browser tests on `main` first, to have a baseline** (foreground, generous timeout)

Run: `pytest tests/test_car_look.py tests/test_wheels.py tests/test_vehicles.py -k delorean -v`
Expected: PASS (record meshes = 47 from `test_delorean_stays_within_the_frame_budget_and_size` if printed).

- [ ] **Step 2: Rewrite the primitives path of `buildDelorean`**

  - Drop the `shape` helper and the `bodyG` / `glassG` extrudes.
  - Hull: a `BufferGeometry` from `DELOREAN_LOFT` exactly as `buildCompact` does (`game.js:3474-3482`): position, uv, index `[...bodyIndices, ...glassIndices]`, two groups, `computeVertexNormals()`; `new THREE.Mesh(hull, [carMats.steel, carMats.glass])`, `userData.glass = 1`.
  - Wheel wells and lips: the compact's loop (`game.js:3484-3486`) with `wSide = 0.94`.
  - Re-seat: rear-window louvres `louvreSlots(-1.22, 1.015, -0.82, 1.135, 6)`; deck slats `louvreSlots(-1.90, 0.965, -1.30, 1.005, 5)`; nose lamps `box(0.05, 0.14, 0.3, hl, 2.11, 0.52, s * z)`; tail lamps `box(0.05, 0.18, 0.7, tl, -2.115, 0.66, s * 0.5)`; fascia slit at x = 2.11; plate at x = -2.143; blinker boxes at x = 2.07 (front) and -2.08 (rear).
  - Unchanged: sill band, roof spine, gull-wing doors, mirrors, nitro flames, `buildWheels`, `LOCAL_LAMPS`.
  - Remove `DELOREAN_BODY, DELOREAN_GLASS` from the `delorean.js` import.

- [ ] **Step 3: Delete the orphans** in `delorean.js` and `tests/delorean.test.mjs` (see Files). `grep -rn "DELOREAN_BODY\|DELOREAN_GLASS" --include=*.js --include=*.mjs --include=*.py .` must print nothing outside `docs/`.

- [ ] **Step 4: Node suite**

Run: `node --test tests/*.test.mjs`
Expected: all pass.

- [ ] **Step 5: Commit and push the branch before the browser checks** (so a dying run leaves the work recoverable)

```bash
git add game.js delorean.js tests/delorean.test.mjs
git commit -m "feat(vehicles): lofted steel body for the DeLorean (#947)"
git push -u origin HEAD
```

- [ ] **Step 6: Browser tests, foreground**

Run: `pytest tests/test_car_look.py tests/test_wheels.py tests/test_vehicles.py tests/test_delorean_model.py tests/test_shadow.py -v` then `pytest tests/test_smoke.py -k "error or style or car" -v`
Expected: all pass, no edits to any test file. `test_delorean_stays_within_the_frame_budget_and_size` reports meshes ≤ 56 (expected 54) and length 4.27 ± 0.03. If the length fails, a nose/tail box reaches past the caps: pull it in, do not touch the test.

- [ ] **Step 7: Screenshot for the PR** — the primitives DeLorean on the car select turntable and in chase view, both styles, saved under `docs/ai-notes/screenshots/2026-12-07-delorean-loft/` (as PR #183 did). Look at them: slats and lamps visible, not buried; no cracks in `smooth`.

- [ ] **Step 8: CHANGELOG + commit**

Add under `## [Unreleased]` → `### Changed` (create the heading if missing), timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<timestamp>` While its 3D model loads, the **DeLorean** now shows a **rounded steel body** with a wedge nose and real wheel arches instead of a flat slab.
```

```bash
git add CHANGELOG.md docs/ai-notes/screenshots/2026-12-07-delorean-loft
git commit -m "docs(vehicles): changelog and screenshots for the DeLorean loft (#947)"
git push
```
