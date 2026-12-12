# Fields follow the terrain (#1943) — Implementation Plan

**Goal:** Farm fields no longer float over the ground (Staffelweg at Flugplatz Schupfart: up to 1.74 m today).

**Architecture:** A pure `refineDraped` in `world.js` splits the field triangles that do not follow the terrain (two-sided
deviation > 0.3 m, down to 8 m edges, conforming: shared midpoints). `fieldMeshes` in `game.js` calls it before the
existing `meshLift`.

**Spec:** `docs/superpowers/specs/2026-12-12-fields-follow-terrain-design.md`

## Global Constraints

- Buildless: no package or dependency added.
- `FIELD_EDGE` stays 48; `meshLift` stays unchanged and runs after the refinement.
- Constants: `FIELD_TOL = 0.3`, `FIELD_MIN_EDGE = 8`, `FIELD_STEP = 4` (measured in the spec).
- Playwright only on the GPU browser (`PW_CDP_ENDPOINT`), never `run_in_background`. Commit and push before verifying.
- CHANGELOG under `[Unreleased]` → `### Fixed`, time from `TZ=Europe/Zurich date '+%F %H:%M'`, German with `  - en:`.

---

### Task 1: `refineDraped` (pure)

**Files:** `world.js`, `tests/world.test.mjs`

- [ ] Write the failing tests (add `refineDraped` to the import on line 9 of `tests/world.test.mjs`), after the `meshLift` tests:

```js
test('refineDraped leaves a triangle on a plane alone', () => {
  const pts = [[0, 0], [48, 0], [0, 48]], plane = ([x, z]) => 0.1 * x - 0.05 * z;
  assert.deepEqual(refineDraped(pts, [[0, 1, 2]], plane, 0.3, 8, 4).tris, [[0, 1, 2]]);
});

test('refineDraped splits over a trough until the plane is within tol or the edges are short', () => {
  const pts = [[0, 0], [48, 0], [48, 48], [0, 48]], tris = [[0, 1, 2], [0, 2, 3]];
  const trough = ([x]) => Math.abs(x - 24) < 12 ? -(1 + Math.cos(Math.PI * (x - 24) / 12)) / 2 : 0;   // 1 m deep, 24 m wide, along z
  const r = refineDraped(pts, tris, trough, 0.3, 8, 4);
  assert.ok(r.tris.length > 2);
  let area = 0; for (const [a, b, c] of r.tris) {
    const [A, B, C] = [r.pts[a], r.pts[b], r.pts[c]], s = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]);
    assert.ok(s > 0, 'winding kept'); area += s / 2;
    const long = Math.max(...[[A, B], [B, C], [C, A]].map(([p, q]) => Math.hypot(q[0] - p[0], q[1] - p[1])));
    const tri = [A[0], trough(A), A[1], B[0], trough(B), B[1], C[0], trough(C), C[1]];
    let dev = 0; for (let u = 0; u <= 1; u += 0.1) for (let v = 0; u + v <= 1; v += 0.1) {
      const x = A[0] + u * (B[0] - A[0]) + v * (C[0] - A[0]), z = A[1] + u * (B[1] - A[1]) + v * (C[1] - A[1]);
      const d = trisHeightAt(tri, x, z); if (d !== -Infinity) dev = Math.max(dev, Math.abs(trough([x, z]) - d));
    }
    assert.ok(dev <= 0.3 + 0.1 || long <= 8, `dev ${dev} long ${long}`);   // 0.1: the 4 m lattice vs this finer one
  }
  assert.ok(Math.abs(area - 48 * 48) < 1e-6);
});

test('refineDraped leaves no vertex inside another triangle edge (no cracks)', () => {
  const pts = [[0, 0], [48, 0], [48, 48], [0, 48]];
  const bump = ([x, z]) => Math.max(0, 2 - Math.hypot(x - 10, z - 30) / 3);
  const { pts: P, tris } = refineDraped(pts, [[0, 1, 2], [0, 2, 3]], bump, 0.3, 8, 4);
  const used = new Set(tris.flat());
  for (const [a, b, c] of tris) for (const [p, q] of [[a, b], [b, c], [c, a]]) for (const k of used) {
    if (k === p || k === q) continue;
    const [px, pz] = P[p], [qx, qz] = P[q], [kx, kz] = P[k], L = Math.hypot(qx - px, qz - pz);
    const cross = Math.abs((qx - px) * (kz - pz) - (qz - pz) * (kx - px)) / L, t = ((kx - px) * (qx - px) + (kz - pz) * (qz - pz)) / (L * L);
    assert.ok(!(cross < 1e-9 && t > 1e-9 && t < 1 - 1e-9), `vertex ${k} on edge ${p}-${q}`);
  }
});
```

- [ ] Run `node --test tests/world.test.mjs` — the three fail (not exported).
- [ ] Implement in `world.js` right after `meshLift` (`world.js:1576`), exported, ≤ 40 lines, helpers allowed:

```js
// #1943: split the draped triangles that do not follow hAt: corners on hAt, the worst |hAt - plane| on a lattice <= step m
// apart (early out past tol). Over tol and longest edge > minEdge: that edge is split at its midpoint, shared by both
// neighbours, so no T-junction opens a crack. Children are checked again, accepted triangles not. Winding kept.
export function refineDraped(pts, tris, hAt, tol, minEdge, step) { /* … */ }
```

  Split rule per pass: collect the marked edges (`a<b ? a+','+b : b+','+a`); then pop triangles from a work list — one
  with no marked edge is done, else split at its longest marked edge `[p, q, r]` into `[p, m, r]`, `[m, q, r]` and push
  both back (they may still hold another marked edge). Heights of new points are cached as they are made. Stop when a
  pass marks nothing (cap 12 passes).
- [ ] `node --test tests/world.test.mjs` — all green. Commit `feat(world): refineDraped splits draped triangles that miss the ground (#1943)`.

### Task 2: Fields use it

**Files:** `game.js`

- [ ] In `fieldMeshes` (`game.js:1145`), after the depot cut and the `if (!tris.length) return;` line:
  `({ pts, tris } = refineDraped(pts, tris, ([x, z]) => terrainH(x, z), FIELD_TOL, FIELD_MIN_EDGE, FIELD_STEP));`
  Add `refineDraped` to the `world.js` import on line 6. Constants next to `FIELD_LIFT` (`game.js:1144`).
- [ ] Time the whole builder: `const t0 = performance.now()` at the top, `counts.ms = Math.round(performance.now() - t0)`
  before `window.__mm.counts[countsKey] = counts`.
- [ ] Rewrite the comment at `game.js:1139-1143` with the measured numbers (48 m alone: 36.6 % of field area > 0.3 m
  over the ground, worst lift 5.7 m; with the refinement 7.1 % / 0.30 % > 0.6 m, ~831 k triangles).
- [ ] Add a test hook after `window.__mm.geometryDigest` (`game.js:~6330`), same traversal and traffic skip:
  `window.__mm.roleDigestKeys = (roles) => …` returns the digest keys of `MESH[r]`, `ERA.mesh[r]`, `ERA.pastMesh[r]`,
  `FUTURE.mesh[r]` for `r` in `roles`.
- [ ] `node --check game.js`. Commit `fix(world): fields follow the ground instead of floating (#1943)`.

### Task 3: The Staffelweg in the field test

**Files:** `tests/test_fields.py`

- [ ] In `test_fields_are_drawn_on_the_terrain_and_off_the_roads`, in the same page load, before `br.close()`:

```python
        staffelweg = page.evaluate("""() => { const out = [];
          for (const [px, pz] of [[-1011.3, 4713.9], [-1013.3, 4707.4], [-1000, 4694]]) for (let s = 0; s <= 30; s++) {
            const x = px + 0.97 * s, z = pz + 0.24 * s, r = window.__mm.rayHits(x, z), f = Math.max(r.field ?? -1e9, r.meadow ?? -1e9);
            if (f > -1e8) out.push([x, z, f - window.__mm.terrainAt(x, z)]); }
          return out; }""")   # #1943: beside the Staffelweg at Flugplatz Schupfart (was up to 1.74 m)
```

  Assert `staffelweg` is not empty and `max(d for *_, d in staffelweg) <= 0.6`. Change the budget to
  `counts["tris"] < 1000000`. Print `counts` (it now carries `ms`).
- [ ] Run on main first to see it red (1.74), then on the branch green:
  `PW_CDP_ENDPOINT=http://192.168.1.120:9223 python -m pytest tests/test_fields.py -q -s` (foreground).
- [ ] Commit `test(world): fields lie on the ground beside the Staffelweg (#1943)`. Put `counts.fields.ms` on main and
  on the branch into the PR description.

### Task 4: Re-record the world fingerprint

**Files:** `tests/world_fingerprint/hochrhein.json`, `tests/world_fingerprint/hochrhein-era.json`, `tests/world_fingerprint/hochrhein-future.json`

- [ ] Keep the old baselines: `cp -r tests/world_fingerprint "$(mktemp -d)/old"` (note the path).
- [ ] Record twice, foreground (≤ 20 min each):
  `RECORD_WORLD_FINGERPRINT=1 python -m pytest tests/test_world_fingerprint.py -q`, then the same with `=2`.
- [ ] Check that only the field/meadow meshes moved: load the page once (GPU browser) and read
  `window.__mm.roleDigestKeys(['field', 'meadow'])` (prefix each with `geo/`). Then per variant: every key whose value
  differs between old and new must be in that set; every `point/` and `row/` key identical; `hand.json` and
  `ehrendingen.json` byte-identical (`git diff --stat` shows only the three files above). A key outside the set → stop,
  that is a bug, not a baseline.
- [ ] `python -m pytest tests/test_world_fingerprint.py -q` green. Commit
  `test(world): re-record the fingerprint for the refined field meshes (#1943)`, listing the changed keys per variant in
  the body.

### Task 5: Changelog

**Files:** `CHANGELOG.md`

- [ ] Under `## [Unreleased]` → `### Fixed` (create the heading if missing), newest first:

```markdown
- `<TZ=Europe/Zurich date '+%F %H:%M'>` Die **Felder** liegen jetzt auf dem Boden, statt wie beim Staffelweg am **Flugplatz Schupfart** darüber zu schweben.
  - en: **Fields** now lie on the ground instead of floating above it, as they did beside the Staffelweg at **Flugplatz Schupfart**.
```

- [ ] Commit `docs(changelog): fields lie on the ground (#1943)`.
