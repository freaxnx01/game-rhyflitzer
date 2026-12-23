# Road Bake From The Exact Terrain Implementation Plan (#2246)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every road, rail, marking and disc height in the shipped bake is within 1 cm of the live build (`?nobake=1`).

**Architecture:** `pipeline/bake_roads.mjs` computes all its sections on one live-built world instead of on the decoded, cm-rounded terrain bake. The file format and the game code stay as they are. The Node drift test gets a gate against an independent live build; the browser tests take `?nobake=1` as the reference.

**Tech Stack:** Vanilla ES modules, `node --test`, pytest + Playwright on the GPU runners.

**Spec:** `docs/superpowers/specs/2026-12-23-road-bake-live-terrain-design.md`

## Global Constraints

- No change to `game.js`, `world.js`, `hochrhein-*.js`, `roadbake.js` or `terrainbake.js`. `ROAD_BAKE_VERSION` stays 3.
- Tolerance is 0.01 m per height, both profiles.
- Do not run Playwright in the pipeline (AGENT-NOTES.md, "No SwiftShader"). The PR's `Tests` run is the evidence for browser tests.
- Never edit `tests/world_fingerprint/*.json` by hand. `tests/test_world_fingerprint.py` (Hochrhein variants) and `tests/test_world_fingerprint_light.py` are **expected to be red** until Task 4 is done. Say so in the PR body and do not try to fix them.
- If another PR changed the world or a terrain bake since (e.g. #2242), rebase first, then re-run the bake.

## Review Focus

- Terrain bake older than the inputs: `bakeRoads` must throw, not write a road file under a key the terrain file lacks. Pinned in Task 1.
- Rails, not only roads: they were up to 11.6 cm off. Pinned in Task 1.
- OSM ways that share an id: ribbons are matched by road index, never by `r.id`. Pinned in Task 1 (the test walks `L.roads` in order).
- One road with a wrong sample count: only that road builds live, the rest stay baked. Pinned in Task 2.

---

### Task 1: Bake all road heights from the live terrain

**Files:** `pipeline/bake_roads.mjs`, `pipeline/hochrhein-node.mjs`, `tests/roadbake-drift.test.mjs`, `data/bake_hochrhein_full_roads.bin`, `data/bake_hochrhein_light_roads.bin`

**Interfaces:**
- Produces: `bakeRoads(profile)` with the same return value as today; `assertTerrainBake(profile, key, path?)`, exported from `pipeline/bake_roads.mjs`, throws on a mismatch.
- Keeps: `ribbonHeightsFor(ribbons)` and `loadHochrheinNode`'s `heightsFor` option (Task 4 uses both).

- [ ] **Step 1: Write the failing tests** in `tests/roadbake-drift.test.mjs`

Bake each profile once per file, because a bake now contains a live build:

```js
const bakes = new Map();
const bakeOnce = (profile) => { if (!bakes.has(profile)) bakes.set(profile, bakeRoads(profile)); return bakes.get(profile); };
```

Use `bakeOnce` in the existing "road bake drift" test. Replace the test "ribbon heights are Math.fround of the live buildRoadSurfaces output" with the one below. Its old reference, live roads on the *baked* terrain, is the defect of #2246, so this is a change of the specification.

```js
// #2246: the committed file against an independent live build -- what ?nobake=1 draws (part 1 design, G6)
for (const [fitN, profile] of [[4, 'full'], [2, 'light']]) {
  test(`road bake (#2246): every committed height is within 1 cm of the live build (${profile})`, async () => {
    const committed = decodeRoadBake(new Uint8Array(readFileSync(fileFor(profile))));
    const { HDATA, HW, RB, ROAD_SURF } = await loadHochrheinNode({ fitN, roads: true });
    const L = HDATA.layout, terrainH = HW.terrain.terrainH;
    const off = [];   // every item over 1 cm, listed together
    const compare = (label, got, want) => {
      assert.equal(got.length, want.length, `${label}: sample count`);
      let worst = 0; for (let k = 0; k < want.length; k++) worst = Math.max(worst, Math.abs(got[k] - want[k]));
      if (!(worst <= 0.01)) off.push(`${label}: ${(worst * 100).toFixed(2)} cm`);
    };
    const roads = L.roads.filter((r) => !r.bridge);
    assert.equal(committed.ribbons.length, roads.length);
    roads.forEach((r, i) => {
      const hFn = RB.onProfile(r) ? RB.roadHeightFn(r) : null;
      const { hl, hr } = ribbonHeights(ribbonFrame(r.pts, r.w / 2, true, RB.roadClipFn(r)), (p, t) => (hFn ? hFn(p, t) : terrainH(p[0], p[1])) + 0.04, true);
      compare(`ribbon ${i} (way ${r.id})`, [...committed.ribbons[i].hl, ...committed.ribbons[i].hr], [...hl, ...hr]);
    });
    for (const [part, kind, lines] of [['rails', 'rail', L.rail], ['bounds', 'boundary', L.boundaries.map((b) => b.pts)]]) {
      assert.equal(committed[part].length, lines.length);
      lines.forEach((pts, i) => { const { hl, hr } = RB.lineHeights(kind, pts); compare(`${kind} ${i}`, [...committed[part][i].hl, ...committed[part][i].hr], [...hl, ...hr]); });
    }
    const { runs } = RB.markingRuns(L.roads, ROAD_SURF);
    assert.equal(committed.marks.length, runs.length);
    runs.forEach(({ data }, i) => { const m = committed.marks[i]; compare(`mark ${i}`, stripData(m.left, m.right, m.hl, m.hr, m.dist, m.tileLen).pos, data.pos); });
    const discs = [...RB.endDiscs(L.roads), ...RB.junctionDiscs()];
    assert.equal(committed.discs.length, discs.length);
    committed.discs.forEach((d, i) => compare(`disc ${i}`, d.y, ringXZ(d.x, d.z, d.r).map(([x, z]) => RB.discY(x, z, 0.05))));
    assert.deepEqual(off, []);
  });
}

test('bakeRoads (#2246): refuses a terrain bake whose key is not the live one', () => {
  assert.throws(() => assertTerrainBake('light', 'not-the-key'), /terrain bake key mismatch/);
});
```

Import `stripData` from `../hochrhein-roadbuild.js`, `ringXZ` from `../pipeline/hochrhein-node.mjs`, `assertTerrainBake` from `../pipeline/bake_roads.mjs`.

- [ ] **Step 2: Run them and see them fail**

Run: `node --test tests/roadbake-drift.test.mjs`
Expected: first a missing export `assertTerrainBake`. After adding a stub that does nothing: the key test fails, and both 1 cm tests list items, among them `way 25858953: 49.05 cm` (full) and `way 175813492: 7.73 cm` (both).

- [ ] **Step 3: Implement in `pipeline/bake_roads.mjs`**

`assertTerrainBake(profile, key, path = ROOT + 'data/bake_hochrhein_<profile>_terrain.bin')` decodes the committed terrain bake with `decodeTerrainBake` and throws `terrain bake key mismatch (bake <committed>, expected <key>) -- run node pipeline/bake_terrain.mjs first` when the keys differ.

The start of `bakeRoads`, in place of pass 1 and pass 2:

```js
  // #2246: every section on the live terrain, full precision; only the values written are rounded (part 1 design, C3). On the
  // decoded, cm-rounded terrain ribbonLift's 0.1 mm test flips, and a road lost its whole lift (Ankengasse, 49 cm)
  const { HDATA, HW, RB, ROAD_SURF } = await loadHochrheinNode({ fitN, roads: true });
  const L = HDATA.layout;
  const terrainKey = bakeKey({ worldHash: HDATA.worldHash, terrainHash: HDATA.terrainHash, fitN });
  assertTerrainBake(profile, terrainKey);   // C4: the browser loads the roads only with that terrain bake
  const ribbons = captureRibbons(L, RB, HW.terrain.terrainH);
```

The rest of the function (marks, discs, rails, bounds, encoding) stays. Remove what is now unused: the `makeRoadBuild` import, `clamp` and `segDist`. Correct the comments that speak of pass 1, pass 2 or "just-quantised" heights, here (`captureLines`, `ribbonHeightsFor`) and at `opts.heightsFor` in `pipeline/hochrhein-node.mjs`: that option now rebuilds the browser's combination of baked terrain and baked ribbons, for tests.

- [ ] **Step 4: Rebuild the two files**

Run: `node pipeline/bake_roads.mjs`
Expected: one line per profile with `ribbons=3667 rails=208 bounds=41 marks=1073 discs=10308` and about 3.64 MB raw.
Run: `git status --short data`
Expected: only the two `*_roads.bin` files changed.

- [ ] **Step 5: Run the checks**

Run: `node pipeline/bake_roads.mjs --check`, then `node --test tests/*.test.mjs`
Expected: both profiles match, all tests pass. `tests/roadbuild.test.mjs` stays green here; it builds its roads itself.

- [ ] **Step 6: Commit**

`fix(bake): compute the baked road heights on the exact terrain (#2246)`

### Task 2: Browser tests compare with the live build

**Files:** `tests/test_bake_roads.py`

- [ ] **Step 1: `test_baked_roads_match_live`**

`same_terrain` stays only for the fallback assertions it has (`source`, `reason`, the unbaked lines). The height comparisons use `live` (`&nobake=1`):

```python
    baked_digest, live_digest = baked["roadGeomDigest"], live["roadGeomDigest"]
    assert baked_digest, "no road role geometry found"
    assert set(baked_digest) == set(live_digest), (sorted(baked_digest), sorted(live_digest))
    for key in baked_digest:
        (n, x, y, z), (ln, lx, ly, lz) = baked_digest[key][:4], live_digest[key][:4]
        assert n == ln, f"{key}: vertex count differs ({n} vs {ln})"
        assert abs(x - lx) <= 0.01 and abs(z - lz) <= 0.01, (key, baked_digest[key], live_digest[key])
        # the road roles also hold deck pads and a gravel yard laid on the terrain itself, rounded to 1 cm in the bake: the
        # mean height is bounded here, every single road height in tests/roadbake-drift.test.mjs
        assert abs(y - ly) <= 0.01 * n, f"{key}: mean height differs by {abs(y - ly) / n:.4f} m"
```

and at the end:

```python
    worst, at = max_diff(baked["markPos"], live["markPos"])
    assert worst <= 0.01, f"baked marking vertex {at} is {worst:.3f} m off the live build (?nobake=1)"
```

- [ ] **Step 2: `test_ribbon_sample_count_mismatch_falls_back_to_live`**

Its reference becomes a normal baked load: `intact, errors = load_road_bake(p, server, "gfx=light")` in place of `same_terrain`. Keep the 0.01 comparison of all sums. It holds because the road the helper picks, the longest one (index 0, 629 samples), has the same heights on both terrains (measured: sum difference 0.000 m). Add `assert intact["ribbons"]["live"] == 0`.

- [ ] **Step 3: Rewrite the module docstring's third paragraph**: the baked load is compared with `&nobake=1` (#2246); before, the bake was built on the rounded terrain and differed from it by up to 0.49 m. Drop the sentences that explain why `&nobake=1` cannot be the reference; keep the note on float32 rounding.

- [ ] **Step 4: Check and commit**

Run: `python3 -m py_compile tests/test_bake_roads.py`
Expected: no output. The PR's `Tests` run is the evidence for the tests themselves.
Commit: `test(bake): compare the baked roads with the live build (#2246)`

### Task 3: Design note and changelog

**Files:** `docs/superpowers/specs/2026-12-18-pipeline-bake-design.md`, `CHANGELOG.md`

- [ ] **Step 1: Add to G6 in the design doc**

```markdown
  The road bake missed this until #2246 (up to 49 cm): it was computed on the rounded terrain, against C3. Since then every road height is
  computed on the live terrain, and `tests/roadbake-drift.test.mjs` compares the committed files with a live build.
```

- [ ] **Step 2: Add under `[Unreleased]` / `### Fixed`, newest first**, with the time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<time>` An einigen Stellen lag die **Strasse** unter dem Boden, am stärksten in der **Ankengasse** (bis 49 cm). Strassen, Gleise und Markierungen liegen jetzt überall auf der richtigen Höhe.
  - en: In a few places the **road** lay under the ground, worst in the **Ankengasse** (up to 49 cm). Roads, tracks and markings now lie at the right height everywhere.
```

- [ ] **Step 3: Commit** `docs(bake): note the road bake fix (#2246)`

### Task 4: Hand-off, record the fingerprint

**Files:** none (maintainer hand-off, needs the GPU browser)

The pipeline stops before this task and lists it in the PR body as open. A person does it on the PR branch, before the merge.

- [ ] Look at the Ankengasse (-3385, 793) and the Fricktalstrasse (-1536, 434) in the full profile: no ground through the Ankengasse, no visible step where the road rises.
- [ ] Run `tests/test_bake_roads.py` and the regression list in `docs/superpowers/specs/2026-12-19-road-bake-design.md` ("No regressions", guard 3). No test may be red that is green on `main`.
- [ ] Run `RECORD_WORLD_FINGERPRINT=1 python -m pytest tests/test_world_fingerprint.py tests/test_world_fingerprint_light.py -q`, the same with `=2`, then without the variable (all pass). Report the largest probe difference in the PR; no discrete value may change.
- [ ] In the same commit, let `tests/roadbuild.test.mjs`'s "fingerprint's roadTopH" test build what the browser draws: pass `heightsFor: ribbonHeightsFor(decodeRoadBake(<committed full roads.bin>).ribbons)` to `loadHochrheinNode`. Without it the test differs from the new baseline by up to 0.5 cm (its limit is 1e-4 m).
