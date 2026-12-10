# Sprungschanze wooden ramp (#1728) Implementation Plan

**Goal:** the Sprungschanze is a 9 m wide plank deck with side boards on an open timber frame, looking built from every side; the J run-up, the lip and the kick are unchanged.

**Spec:** `docs/superpowers/specs/2026-12-10-sprungschanze-wooden-ramp-design.md`

**Files:** modify `landmarks.js` (pure `rampPosts`), `game.js` (`RAMP_HW`, both `RAMP` literals, `rampMesh()`, `__mm.rampGap`, `__mm.counts.rampPosts`), `tests/landmarks.test.mjs`, `tests/test_jump.py`, `CHANGELOG.md`. No new files, no packages.

**Global constraints:** vanilla ES modules, `const`/`let`, small functions. Do not touch `groundH`'s ramp branch (`game.js:1158`), `RAMP_RUNUP`, `rampApproach`, `crossesLip`/`rampKick` or the kick call (`game.js:6326`). Commit and push before the browser check; run it in the foreground with only `tests/test_jump.py -k sprungschanze` (GPU browser via `PW_CDP_ENDPOINT`), never the full suite.

## Task 1: `rampPosts` (pure, TDD)

**Files:** `landmarks.js`, `tests/landmarks.test.mjs`

- [ ] **Step 1: failing test** (append; add `rampPosts` to the import on line 4)

```js
test('rampPosts: two posts per station, 0.3 m in from the edges, tops rising with the deck, none at the low edge', () => {
  const r = { x0: 100, x1: 125.4, z0: 10, z1: 19, h: 3.4 }, p = rampPosts(r, 6);
  assert.equal(p.length, 12);
  assert.deepEqual(p.map(q => q.z).sort((a, b) => a - b).filter((z, i, a) => a.indexOf(z) === i), [10.3, 18.7]);
  for (const q of p) { assert.ok(q.x > r.x0 && q.x <= r.x1 + 1e-9); assert.ok(Math.abs(q.top - r.h * (q.x - r.x0) / (r.x1 - r.x0)) < 1e-9); }
  assert.ok(Math.abs(p[p.length - 1].x - r.x1) < 1e-9, 'the last station is at the lip');
});
```

- [ ] **Step 2: run, expect FAIL:** `node --test tests/landmarks.test.mjs`
- [ ] **Step 3: implement** in `landmarks.js` after `rampApproach`:

```js
// #1728: the Sprungschanze's support frame -- `bays` stations along the deck from the first bay to the lip, a post 0.3 m
// in from each edge; `top` is the deck's rise above the ground there (none at x0: the deck lies on the ground)
export function rampPosts(ramp, bays) {
  const out = [];
  for (let k = 1; k <= bays; k++) {
    const x = ramp.x0 + (ramp.x1 - ramp.x0) * k / bays, top = ramp.h * k / bays;
    out.push({ x, z: ramp.z0 + 0.3, top }, { x, z: ramp.z1 - 0.3, top });
  }
  return out;
}
```

- [ ] **Step 4: run, expect PASS.** **Step 5: commit** `feat(world): the Sprungschanze's post stations (#1728)`

## Task 2: footprint and mesh

**Files:** `game.js`

- [ ] **Step 1:** import `rampPosts` from `./landmarks.js` (line 16; check no top-level name collision, see memory).
- [ ] **Step 2: width.** Add `const RAMP_HW = 4.5;   // #1728: half the deck width -- a 9 m plank deck, not a 35.6 m wedge` above line 525. Hand layout (525): `z0: W(0, 567)[1] - RAMP_HW, z1: W(0, 567)[1] + RAMP_HW`. OSM (1180): `z0: r.z - RAMP_HW, z1: r.z + RAMP_HW`; update the trailing comment.
- [ ] **Step 3: rewrite `rampMesh()`** (`game.js:2888-2894`), keeping `NX = 12`:

```js
  // #1728: a wooden ramp on a support frame: plank deck (both windings, seen from below), side boards, lip board, posts
  // and cross beams under the deck -- role 'wood', the Holzbrücke's timber. A grid, not four corners: the ground is not planar (#98)
  function rampMesh() { const { x0, x1, z0, z1, h } = RAMP, NX = 12, timber = col('#c8a880'), dark = col('#b08a60');
    const deckY = (x, z) => terrainH(x, z) + h * (x - x0) / (x1 - x0), at = (i) => x0 + (x1 - x0) * i / NX;
    const both = (A, B, C, D, c, tu, tv) => {   // one quad, both windings with their normals (as heroWood's quad, game.js:2624)
      const e1 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], e2 = [D[0] - A[0], D[1] - A[1], D[2] - A[2]], n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], l = Math.hypot(...n) || 1, pos = [], nrm = [];
      for (const v of [A, B, C, A, C, D]) { pos.push(...v); nrm.push(n[0] / l, n[1] / l, n[2] / l); }
      for (const v of [A, C, B, A, D, C]) { pos.push(...v); nrm.push(-n[0] / l, -n[1] / l, -n[2] / l); }
      rawGeo(pos, nrm, [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1].map((u, k) => u * (k % 2 ? tv : tu)), 0, 0, 0, c, 'wood'); };
    for (let i = 0; i < NX; i++) { const xa = at(i), xb = at(i + 1);
      both([xa, deckY(xa, z0), z0], [xb, deckY(xb, z0), z0], [xb, deckY(xb, z1), z1], [xa, deckY(xa, z1), z1], timber, 1, (z1 - z0) / 2);   // deck planks
      for (const z of [z0, z1]) both([xa, deckY(xa, z), z], [xb, deckY(xb, z), z], [xb, deckY(xb, z) + 0.5, z], [xa, deckY(xa, z) + 0.5, z], dark, 1, 0.5); }   // side boards
    both([x1, deckY(x1, z0) - 0.3, z0], [x1, deckY(x1, z1) - 0.3, z1], [x1, deckY(x1, z1), z1], [x1, deckY(x1, z0), z0], dark, (z1 - z0) / 2, 0.3);   // lip board
    const posts = rampPosts(RAMP, 6); for (const p of posts) box(0.3, Math.max(0.2, p.top - 0.1), 0.3, p.x, terrainH(p.x, p.z), p.z, 0, dark, 'wood', [1, 1], 0);
    for (const p of posts.filter((_, k) => k % 2 === 0)) box(0.25, 0.25, z1 - z0 - 0.6, p.x, deckY(p.x, (z0 + z1) / 2) - 0.35, (z0 + z1) / 2, 0, dark, 'wood', [1, 1], 0);   // cross beams
    window.__mm.counts.ramp = 1; window.__mm.counts.rampPosts = posts.length; }
```

  `rawGeo(pos, nrm, uv, rot, x, z, c, role)` (`game.js:1194`) needs explicit normals, hence the cross product. Keep the `if (RAMP) rampMesh();` call (line 2916) and its comment.
- [ ] **Step 4: hook.** In `window.__mm.rampGap` (`game.js:5879`) replace both `MESH.gravel` with `MESH.wood`.
- [ ] **Step 5:** `node --check game.js`; commit `fix(world): the Sprungschanze is a wooden ramp on a support frame (#1728)`.

## Task 3: browser test and changelog

**Files:** `tests/test_jump.py`, `CHANGELOG.md`

- [ ] **Step 1:** in `test_sprungschanze_puts_the_ramp_right_ahead` (after the `counts.ramp` assert) add:

```python
        assert 8 < r["z1"] - r["z0"] < 10, f"the deck is {r['z1'] - r['z0']:.1f} m wide: not a 9 m ramp (#1728)"
        assert page.evaluate("() => window.__mm.counts.rampPosts") >= 10, "the support frame is missing (#1728)"
```

  Leave `test_sprungschanze_run_up_launches_the_car` untouched.
- [ ] **Step 2:** `CHANGELOG.md` under `[Unreleased]` / `### Fixed`, newest first, timestamp `TZ=Europe/Zurich date '+%F %H:%M'`: "The **Sprungschanze** is a **wooden ramp** now: a 9 m plank deck with side boards on an open timber frame, built-looking from every side (#1728)."
- [ ] **Step 3:** commit `test(jump): the Sprungschanze is 9 m wide with a frame (#1728)`; push the branch.
- [ ] **Step 4 (foreground):** `python3 -m pytest tests/test_jump.py -k sprungschanze -x -q` with the GPU browser. All four `sprungschanze` tests green; if the measured-terrain ones are skipped locally, say so in the PR.

## Task 4: verification

**Files:** none (verification only)

- [ ] `node --test tests/landmarks.test.mjs` green; the browser run above green; `git diff main --stat` touches only the files listed. Open the PR with the test output in **Testing**.
