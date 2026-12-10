# Solid Rhine crossing decks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The two future-mode Rhine crossings (#1686) look like solid bridges from the side and from below. Each gets a closed box girder and upright parapet walls in place of the flat, up-facing strips.

**Architecture:** A pure function `deckShell(d, hAt, cfg)` goes in `rheinquerung.js`. It sweeps three rectangular cross-sections (the girder and two parapets) along the deck profile. It returns flat position and normal arrays with outward normals and CCW winding. `futureCrossings()` in `game.js` turns them into meshes with `rawGeo` and drops the girder strip and the parapet strips. The carriageway strip, colliders, piers and `pontoonSurfaceAt` stay as they are.

**Tech Stack:** Vanilla JS ES modules, three.js (vendored), `node --test`, Playwright (pytest).

**Spec:** [`docs/superpowers/specs/2026-12-10-future-crossing-solid-deck-design.md`](../specs/2026-12-10-future-crossing-solid-deck-design.md)

## Global Constraints

- `rheinquerung.js` stays pure: no DOM, no three.js, no import of `pontoon.js` (the surface comes in as `hAt(t)`).
- New `CROSSING_CFG` keys, exact values: `shellStep: 5, girderOver: 0.7, girderDepth: 1.3, parapetH: 1.0, parapetT: 0.4`.
- Lateral convention, as `futureCrossings`' `off(s)`: lateral `l` at station `t` is the point `(a.x + ux*t - uz*l, a.z + uz*t + ux*l)`.
- Do not change `crossingParapets`, `crossingDeck`, `pierStations`, `pontoonSurfaceAt`, the piers or the approaches.
- Leave `heroBridge` / `heroWood` alone.
- Buildless: no package.json, no new dependency.
- CHANGELOG entry under `[Unreleased]` → `### Fixed`, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, 1–3 bold keywords, written for the player.

## Review Focus

- **Ramps:** on the 6 % ramp the side faces must still be closed with no gaps, and the normals must tilt with the slope rather than be hard-coded. Task 1 tests the triangle normals against the edge cross-products on a deck that has ramps.
- **Bends at the ramp ends:** the stations must include `rampNear` and `len - rampFar`, or the girder top cuts below or floats above the road at the knee. Task 1 asserts both stations.
- **Girder bottom vs pier top:** they must meet at `hAt(t) - 1.3`. Task 1 asserts the underside height.
- **Short deck (ramps scaled down, `rampNear + rampFar == len`):** the stations must not repeat or collapse into degenerate triangles. Task 1 tests a short deck for zero-area triangles.
- **Road vs girder top:** the girder top must stay below the road strip (y + 0.06), with no z-fighting. Task 1 asserts that the top equals `hAt(t)` exactly, not `+0.06`.

---

### Task 1: `deckShell` geometry in `rheinquerung.js`

**Files:** `rheinquerung.js`, `tests/rheinquerung.test.mjs`

**Interfaces:**
- Consumes: a deck from `crossingDeck(c, env, cfg)` (`a, len, ux, uz, hw, rampNear, rampFar`); `hAt(t) -> number`, the deck surface height at `t` metres along the deck.
- Produces:
  - `export function shellStations(d, cfg = CROSSING_CFG) -> number[]`: sorted unique stations. They are `0`, every `cfg.shellStep`, `d.rampNear`, `d.len - d.rampFar`, `d.len`, all clamped to `[0, len]`, with stations closer together than 1e-6 merged.
  - `export function deckShell(d, hAt, cfg = CROSSING_CFG) -> { girder: { pos: number[], nrm: number[] }, parapets: { pos: number[], nrm: number[] } }`: non-indexed triangles, 3 numbers per vertex, CCW seen from outside, unit normals pointing out.
  - `CROSSING_CFG` gains `shellStep: 5, girderOver: 0.7, girderDepth: 1.3, parapetH: 1.0, parapetT: 0.4`.

Cross-sections as `[lateral, vertical offset from hAt(t)]` corners:
- girder: lateral `±(hw + girderOver)`, vertical `0` (top) to `-girderDepth` (bottom). Faces: top, both sides, underside, and end caps at `t = 0` and `t = len`.
- parapet `s ∈ {-1, 1}`: centre lateral `s*(hw + 0.4)`, half-thickness `parapetT/2`, vertical `0` to `parapetH`. Faces: top, both sides, bottom, and end caps.

Per face, compute the normal from the quad's own edges (along-deck edge × cross-section edge). Orient it away from the prism's centre at that station, and set the triangle winding to match. One small internal helper, `prism(d, hAt, stations, corners)`, may serve all three prisms.

- [ ] **Step 1: Write the failing tests** (append to `tests/rheinquerung.test.mjs`, and import `deckShell, shellStations`)

```js
// a synthetic deck with ramps: 200 m, hw 4, ramps 40 / 30 m, flat at 12 between, banks at 6 and 8
const shellDeck = { a: [0, 0], b: [200, 0], len: 200, ux: 1, uz: 0, hw: 4, deckH: 12, hNear: 6, hFar: 8, rampNear: 40, rampFar: 30 };
const shellH = (t) => (t < 40 ? 6 + 6 * t / 40 : t > 170 ? 8 + 4 * (200 - t) / 30 : 12);
const tris = (pos) => { const out = []; for (let i = 0; i < pos.length; i += 9) out.push([pos.slice(i, i + 3), pos.slice(i + 3, i + 6), pos.slice(i + 6, i + 9)]); return out; };
const sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];

test('shellStations_DeckWithRamps_IncludesBothRampEndsAndEnds', () => {
  const s = shellStations(shellDeck);
  for (const t of [0, 40, 170, 200]) assert.ok(s.some((u) => Math.abs(u - t) < 1e-9), `missing ${t}`);
  for (let i = 1; i < s.length; i++) { assert.ok(s[i] > s[i - 1]); assert.ok(s[i] - s[i - 1] <= CROSSING_CFG.shellStep + 1e-9); }
});

test('deckShell_EveryTriangle_WindingMatchesOutwardNormal', () => {
  const sh = deckShell(shellDeck, shellH);
  for (const part of [sh.girder, sh.parapets]) {
    assert.equal(part.pos.length, part.nrm.length);
    tris(part.pos).forEach(([A, B, C], i) => {
      const g = cross(sub(B, A), sub(C, A)), n = part.nrm.slice(i * 9, i * 9 + 3);
      assert.ok(Math.hypot(...g) > 1e-9, `degenerate triangle ${i}`);
      assert.ok(dot(g, n) > 0, `triangle ${i} winds against its normal`);
      assert.ok(Math.abs(Math.hypot(...n) - 1) < 1e-6);
    });
  }
});

test('deckShell_GirderSides_PointOutwardAndHorizontalOnFlat', () => {
  const sh = deckShell(shellDeck, shellH), ys = [];
  tris(sh.girder.pos).forEach(([A, B, C], i) => {
    const n = sh.girder.nrm.slice(i * 9, i * 9 + 3), mz = (A[2] + B[2] + C[2]) / 3, mx = (A[0] + B[0] + C[0]) / 3;
    if (mx < 50 || mx > 160) return;                                    // flat part only
    if (Math.abs(n[2]) > 0.99) { assert.equal(Math.sign(n[2]), Math.sign(mz)); assert.ok(Math.abs(n[1]) < 1e-6); assert.ok(Math.abs(n[0]) < 1e-6); }
    if (n[1] < -0.99) ys.push(A[1], B[1], C[1]);
  });
  assert.ok(ys.length > 0, 'no underside');
  for (const y of ys) assert.ok(Math.abs(y - (12 - 1.3)) < 1e-9, `underside at ${y}`);
});

test('deckShell_GirderUnderside_MeetsPierTopOnRamps', () => {
  const sh = deckShell(shellDeck, shellH);
  tris(sh.girder.pos).forEach(([A, B, C], i) => {
    const n = sh.girder.nrm.slice(i * 9, i * 9 + 3);
    if (n[1] > -0.9) return;
    for (const v of [A, B, C]) assert.ok(Math.abs(v[1] - (shellH(v[0]) - 1.3)) < 1e-9);
  });
});

test('deckShell_GirderTop_SitsOnSurfaceUnderRoadStrip', () => {
  const sh = deckShell(shellDeck, shellH); let n0 = 0;
  tris(sh.girder.pos).forEach(([A, B, C], i) => {
    if (sh.girder.nrm[i * 9 + 1] < 0.9) return; n0++;
    for (const v of [A, B, C]) { assert.ok(Math.abs(v[1] - shellH(v[0])) < 1e-9); assert.ok(Math.abs(Math.abs(v[2]) - 4.7) < 1e-9); }
  });
  assert.ok(n0 > 0, 'no girder top');
});

test('deckShell_Parapets_UprightWallsOnColliderLine', () => {
  const sh = deckShell(shellDeck, shellH), inner = new Set();
  tris(sh.parapets.pos).forEach(([A, B, C], i) => {
    const n = sh.parapets.nrm.slice(i * 9, i * 9 + 3), mz = (A[2] + B[2] + C[2]) / 3;
    if (n[1] > 0.9) for (const v of [A, B, C]) assert.ok(Math.abs(v[1] - (shellH(v[0]) + 1.0)) < 1e-9);   // top
    if (Math.abs(n[2]) > 0.99 && Math.sign(n[2]) !== Math.sign(mz)) for (const v of [A, B, C]) inner.add(Math.abs(v[2]).toFixed(6));
  });
  assert.deepEqual([...inner], ['4.200000']);                           // hw + 0.4 - parapetT / 2
});

test('deckShell_ShortDeckRampsMeet_NoDegenerateTriangles', () => {
  const d = { ...shellDeck, len: 12, b: [12, 0], rampNear: 6, rampFar: 6 };
  const h = (t) => 6 + Math.min(t, 12 - t);
  for (const part of Object.values(deckShell(d, h))) tris(part.pos).forEach(([A, B, C]) => assert.ok(Math.hypot(...cross(sub(B, A), sub(C, A))) > 1e-9));
});
```

- [ ] **Step 2: Run the tests and check they fail**

Run: `node --test tests/rheinquerung.test.mjs`
Expected: FAIL. `deckShell` / `shellStations` are not exported (SyntaxError on the import).

- [ ] **Step 3: Implement `shellStations`, `deckShell` and the five `CROSSING_CFG` keys in `rheinquerung.js`**

Write it as described in the Interfaces block. Point position: `[a.x + ux*t - uz*l, hAt(t) + v, a.z + uz*t + ux*l]`. Add a header comment naming #1754 and why: flat strips are invisible from the side and from below.

- [ ] **Step 4: Run the tests and check they pass**

Run: `node --test tests/rheinquerung.test.mjs`
Expected: PASS, all tests, the old ones included.

- [ ] **Step 5: Commit**

```bash
git add rheinquerung.js tests/rheinquerung.test.mjs
git commit -m "feat(future): closed girder and parapet geometry for the Rhine crossings (#1754)"
```

### Task 2: Build the crossings from `deckShell` in `game.js`

**Files:** `game.js`, `CHANGELOG.md`

**Interfaces:**
- Consumes: `deckShell(d, hAt, cfg)` from Task 1; `rawGeo(pos, nrm, uv, rot, x, z, c, role)` (`game.js:1206`); `pontoonSurfaceAt(d, t)`.

- [ ] **Step 1: Import `deckShell` with the other `rheinquerung.js` imports in `game.js`.**

- [ ] **Step 2: In `futureCrossings()` (`game.js:1998`), replace the girder strip and the parapet strip loop.**

These two lines go:
- `strip(line, d.hw * 2 + 1.4, -1.2, 'stone', concrete, 4, hf);`
- `for (const s of [-1, 1]) strip(off(s * (d.hw + 0.4)), 0.5, 1.0, 'stone', kerb, 4, hf);`

In their place, build `const sh = deckShell(d, (t) => pontoonSurfaceAt(d, t));` and emit `rawGeo(sh.girder.pos, sh.girder.nrm, uv(sh.girder.pos), 0, 0, 0, concrete, 'stone')`, plus the same for `sh.parapets` with `kerb`. `uv` is a small local planar map: `u` = (x·ux + z·uz) / 4, `v` = y / 4, two numbers per vertex. Keep the carriageway strip, `crossingParapets(d)`, the piers and the approaches unchanged. If `off` becomes unused, remove it.

- [ ] **Step 3: CHANGELOG.** Under `## [Unreleased]` → `### Fixed` (create the heading if missing), newest first:

`` - `<TZ=Europe/Zurich date '+%F %H:%M'>` Future mode: the new **Rhine crossings** at Sisseln and Stein now show as **solid bridges** from the bank and from the side, not just their piers. ``

- [ ] **Step 4: Run the full unit suite**

Run: `node --test tests/*.test.mjs`
Expected: PASS, 0 failures.

- [ ] **Step 5: Commit and push the branch before the slow checks**

```bash
git add game.js CHANGELOG.md
git commit -m "fix(future): the new Rhine crossings are solid from the side and below (#1754)"
git push -u origin HEAD
```

- [ ] **Step 6: Run the crossing Playwright test in the foreground (it is slow, so give it a long timeout)**

Run: `python3 -m pytest tests/test_future_rhine_crossings.py -v`
Expected: PASS, or SKIPPED if `data/world_hochrhein.json` is absent. No new page errors.

### Task 3: Visual check from the bank

**Files:** none (verification only)

- [ ] **Step 1:** Serve the game (`python3 -m http.server 8000`). In headless Chromium (swiftshader args as in `tests/test_future_rhine_crossings.py`), boot the OSM world, switch future mode on and place the walker or camera on the Sisseln bank near x 1350 / z −300, looking north. Take a screenshot. Do the same at the Stein crossing.
- [ ] **Step 2:** Confirm in the screenshots that the girder sides and underside and the parapet walls are visible as a continuous bridge, not just piers, and that the console has no errors. Attach the screenshots to the PR description.
