# Sisseln bridge approach over the fields Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** In „Sisslerfeld morgen" the approach roads of the planned Rhine crossings lie on top along their whole length: no field parcel is drawn over them (#2111).

**Architecture:** The field parcels (`fieldMeshes`, `game.js:1172`) are draped up to ~0.3 m over the terrain, the approach ribbons only 0.05 m — and unlike real roads, the planned crossings are not in the world file, so the pipeline never kept the parcels 1 m off them. Each parcel triangle is split exactly along per-crossing bands (`crossingFieldBands`, `rheinquerung.js`) by a pure `splitByBands` (`world.js`); the pieces inside go into a new layer `CLEARED` that is hidden only while the future is on — the same pattern as the cleared trees (#1686) and buildings (#1754).

**Tech Stack:** Vanilla JS ES modules, three.js, `node --test`, Playwright (pytest).

**Spec:** `docs/superpowers/specs/2026-12-15-sisseln-bridge-approach-ground-design.md`

## Measured (before the fix)

South approach `[[1360, -152], [1352, -300]]`, every 2 m (s 0…148) × lateral −4/−2/0/2/4 m = 375 spots, future on:
**302** spots have a field/meadow surface on top (s 16…148, parcels 2781 meadow and 2861 cereal), the field up to
**0.146 m** over the road on the centre line (s 40, z −192) and **0.237 m** at the edge (s 38, l −4). The north
approach `[[1352, -700], [1356, -873]]` crosses cereal parcel 2377 (60 of 87 samples). Stein crosses no parcel.

## Global Constraints

- Today's world (future off) draws the same field surface as now: the split lies in each triangle's plane, no crack, no step.
- No change to `pipeline/`, `data/world_*.json`, the terrain, the car physics, the approach ribbons or the decks.
- The 1952 strips (`L.eraFields`) are never split; today's parcels stay visible in 1952.
- New code asks `WV` for world queries (`AGENT-NOTES.md`, #1802); `fieldMeshes` is inside the world build region and may keep `terrainH`.
- `TOUR_DEF` is declared far below `fieldMeshes` (`game.js:6956`): use `tourFor(REGION)` at build time, never `TOUR_DEF`/`FUTURE_ON` (TDZ stops the page at the loading screen).
- No new imported name may collide with an existing top-level name in `game.js` (a collision kills the module; every browser test then times out).
- Heavy runs on agent-dev under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`. Foreground only. Commit and push before the browser verification.
- Run only the affected Playwright files (see Task 6), not the full suite.

## Review Focus

- `splitByBands`: the outside part is the triangle minus the band, built from the four half-plane complements in turn — no piece counted twice, no gap (area test in Task 1).
- `CLEARED` is wired in every place `PRESENT.mesh` is (merge loop, `scene.add`, `sceneMeshes`, `applyStyle`, and any other `PRESENT.mesh` reader `grep` finds) but toggled only in `setFuture`, not in `toggleEra`.
- Fingerprint re-record: only `field`/`meadow` geometry keys and the new `CLEARED` group's keys may change; any world-query key change is a bug.

---

### Task 1: `splitByBands` in world.js (TDD)

**Files:** `world.js`, `tests/world.test.mjs`

- [ ] **Step 1: Failing tests** in `tests/world.test.mjs` (add `splitByBands` to the `../world.js` import):

```js
const triArea = ([p, q, r]) => ((q[0] - p[0]) * (r[2] - p[2]) - (q[2] - p[2]) * (r[0] - p[0])) / 2;   // signed, xz
const sumArea = (ts) => ts.reduce((s, t) => s + Math.abs(triArea(t)), 0);
const plane = (x, z) => 1 + 0.1 * x + 0.2 * z;
const P = (x, z) => [x, plane(x, z), z];
const square = [[P(0, 0), P(0, 20), P(20, 0)], [P(20, 0), P(0, 20), P(20, 20)]];

test('splitByBands_triangleFarAway_staysUntouched', () => {
  const t = [P(100, 100), P(100, 110), P(110, 100)];
  const { inside, outside } = splitByBands([t], [{ a: [10, -5], b: [10, 25], hw: 2 }]);
  assert.equal(inside.length, 0); assert.equal(outside.length, 1); assert.equal(outside[0], t);
});

test('splitByBands_bandAcrossSquare_splitsAreaExactlyInPlane', () => {
  const { inside, outside } = splitByBands(square, [{ a: [10, -5], b: [10, 25], hw: 2 }]);
  assert.ok(Math.abs(sumArea(inside) - 80) < 1e-6, sumArea(inside));     // 4 m wide x 20 m
  assert.ok(Math.abs(sumArea(outside) - 320) < 1e-6, sumArea(outside));
  for (const t of [...inside, ...outside]) for (const [x, y, z] of t) assert.ok(Math.abs(y - plane(x, z)) < 1e-9);
  const sign = Math.sign(triArea(square[0]));
  for (const t of [...inside, ...outside]) assert.equal(Math.sign(triArea(t)), sign);   // winding kept
  for (const t of inside) for (const [x] of t) assert.ok(x >= 8 - 1e-9 && x <= 12 + 1e-9, x);
});

test('splitByBands_triangleInsideBand_goesInsideWhole', () => {
  const t = [P(9, 5), P(9, 6), P(10, 5)];
  const { inside, outside } = splitByBands([t], [{ a: [10, -5], b: [10, 25], hw: 2 }]);
  assert.equal(outside.length, 0); assert.ok(Math.abs(sumArea(inside) - 0.5) < 1e-9);
});

test('splitByBands_twoOverlappingBands_countUnionOnce', () => {
  const bands = [{ a: [10, -5], b: [10, 25], hw: 2 }, { a: [-5, 10], b: [25, 10], hw: 2 }];   // a cross
  const { inside, outside } = splitByBands(square, bands);
  assert.ok(Math.abs(sumArea(inside) - (80 + 80 - 16)) < 1e-6, sumArea(inside));
  assert.ok(Math.abs(sumArea(inside) + sumArea(outside) - 400) < 1e-6);
});

test('splitByBands_obliqueBand_keepsTotalArea', () => {
  const { inside, outside } = splitByBands(square, [{ a: [-3, -2], b: [24, 21], hw: 1.5 }]);
  assert.ok(Math.abs(sumArea(inside) + sumArea(outside) - 400) < 1e-6);
  assert.ok(sumArea(inside) > 50 && sumArea(inside) < 100, sumArea(inside));
});
```

- [ ] **Step 2:** `node --test tests/world.test.mjs` → the new tests fail (no export).
- [ ] **Step 3: Implement** below `cutRect` in `world.js`:

```js
// #2111: split triangles ([[x, y, z] x 3]) by a union of bands. A band { a, b, hw } is the rectangle from a to b
// ([x, z]), hw either side. Returns { inside, outside }: the winding is kept, and a cut vertex's y is interpolated
// along the cut edge, so both halves lie in the original triangle's plane (a field split this way shows no seam).
// A triangle whose box misses every band goes to `outside` as the same array.
function clipPlane(poly, nx, nz, c, keepIn) {
  const out = [], side = (p) => nx * p[0] + nz * p[2] - c;
  for (let i = 0; i < poly.length; i++) {
    const curr = poly[i], prev = poly[(i - 1 + poly.length) % poly.length], cv = side(curr), pv = side(prev);
    const currIn = keepIn ? cv <= 0 : cv >= 0, prevIn = keepIn ? pv <= 0 : pv >= 0;
    if (currIn !== prevIn) { const t = pv / (pv - cv); out.push([0, 1, 2].map((k) => prev[k] + t * (curr[k] - prev[k]))); }
    if (currIn) out.push(curr);
  }
  return out;
}
function fanInto(poly, into) {
  if (poly.length < 3) return;
  for (let k = 1; k + 1 < poly.length; k++) {
    const t = [poly[0], poly[k], poly[k + 1]];
    if (Math.abs((t[1][0] - t[0][0]) * (t[2][2] - t[0][2]) - (t[1][2] - t[0][2]) * (t[2][0] - t[0][0])) > 1e-9) into.push(t);
  }
}
function bandPlanes({ a, b, hw }) {                     // each [nx, nz, c]: inside the band where nx * x + nz * z <= c
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
  const va = -uz * a[0] + ux * a[1];
  return [[-ux, -uz, -(ux * a[0] + uz * a[1])], [ux, uz, ux * b[0] + uz * b[1]], [-uz, ux, va + hw], [uz, -ux, -va + hw]];
}
export function splitByBands(tris, bands) {
  let outside = tris; const inside = [];
  for (const band of bands) {
    const planes = bandPlanes(band), r = band.hw;
    const x0 = Math.min(band.a[0], band.b[0]) - r, x1 = Math.max(band.a[0], band.b[0]) + r;
    const z0 = Math.min(band.a[1], band.b[1]) - r, z1 = Math.max(band.a[1], band.b[1]) + r;
    const next = [];
    for (const t of outside) {
      if (Math.max(t[0][0], t[1][0], t[2][0]) <= x0 || Math.min(t[0][0], t[1][0], t[2][0]) >= x1
        || Math.max(t[0][2], t[1][2], t[2][2]) <= z0 || Math.min(t[0][2], t[1][2], t[2][2]) >= z1) { next.push(t); continue; }
      let rest = t;
      for (const [nx, nz, c] of planes) {
        fanInto(clipPlane(rest, nx, nz, c, false), next);   // beyond this plane: outside the band
        rest = clipPlane(rest, nx, nz, c, true);
        if (rest.length < 3) break;
      }
      fanInto(rest, inside);
    }
    outside = next;
  }
  return { inside, outside };
}
```

- [ ] **Step 4:** `node --test tests/world.test.mjs` → all pass.
- [ ] **Step 5:** Commit `feat(world): split draped triangles by bands, in their own plane (#2111)`.

### Task 2: `crossingFieldBands` in rheinquerung.js (TDD)

**Files:** `rheinquerung.js`, `tests/rheinquerung.test.mjs`

- [ ] **Step 1: Failing tests** (add `crossingFieldBands` to the import):

```js
test('crossingFieldBands_eachCrossing_approachesAndBothDeckEnds', () => {
  const [sisseln, stein] = CROSSINGS;
  assert.equal(crossingFieldBands(sisseln).length, 4);   // two approaches + two deck ends
  assert.equal(crossingFieldBands(stein).length, 3);     // one approach + two deck ends
  for (const c of CROSSINGS) for (const band of crossingFieldBands(c)) assert.equal(band.hw, c.hw + CROSSING_CFG.fieldClear);
});

// a point is in a band: along its line within [0, len], across within hw
const inBand = ({ a, b, hw }, x, z) => {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
  const s = (x - a[0]) * ux + (z - a[1]) * uz, v = -(x - a[0]) * uz + (z - a[1]) * ux;
  return s >= -1e-9 && s <= len + 1e-9 && Math.abs(v) <= hw + 1e-9;
};

test('crossingFieldBands_wholeApproachRoad_isCoveredWithClearance', () => {
  for (const c of CROSSINGS) {
    const bands = crossingFieldBands(c), reach = c.hw + CROSSING_CFG.fieldClear - 0.01;
    for (const [[ax, az], [bx, bz]] of c.approaches) {
      const len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len;
      for (let s = 0; s <= len; s += 1) for (const l of [-reach, -c.hw, 0, c.hw, reach]) {
        const x = ax + ux * s - uz * l, z = az + uz * s + ux * l;
        assert.ok(bands.some((band) => inBand(band, x, z)), `${c.id} s=${s} l=${l}`);
      }
    }
  }
});

test('crossingFieldBands_deck_onlyItsEndsAreCleared', () => {
  const c = CROSSINGS[0], bands = crossingFieldBands(c);
  assert.ok(bands.some((band) => inBand(band, c.a[0], c.a[1] - CROSSING_CFG.endClear + 0.5)));   // 9.5 m into the deck
  assert.ok(!bands.some((band) => inBand(band, 1352, -500)));                                     // mid-span stays field
});
```

- [ ] **Step 2:** `node --test tests/rheinquerung.test.mjs` → new tests fail.
- [ ] **Step 3: Implement.** Add `fieldClear: 1` to `CROSSING_CFG`, then below `crossingCorridor`:

```js
// #2111: where the field parcels give way to a crossing in the future: every approach segment and endClear m of the
// deck at each end (further out the deck is >= 0.6 m up, over any parcel), hw + fieldClear wide -- the pipeline keeps
// parcels 1 m off every real road, and these roads are not in the world file. Each band runs fieldClear past both of
// its ends, so a slight bend between two of them leaves no wedge.
export function crossingFieldBands(c, cfg = CROSSING_CFG) {
  const len = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]), ux = (c.b[0] - c.a[0]) / len, uz = (c.b[1] - c.a[1]) / len;
  const at = (t) => [c.a[0] + ux * t, c.a[1] + uz * t];
  const lines = [...c.approaches, [c.a, at(Math.min(len, cfg.endClear))], [at(Math.max(0, len - cfg.endClear)), c.b]];
  const out = [];
  for (const line of lines) for (let i = 0; i < line.length - 1; i++) {
    const [ax, az] = line[i], [bx, bz] = line[i + 1], l = Math.hypot(bx - ax, bz - az), vx = (bx - ax) / l, vz = (bz - az) / l, e = cfg.fieldClear;
    out.push({ a: [ax - vx * e, az - vz * e], b: [bx + vx * e, bz + vz * e], hw: c.hw + cfg.fieldClear });
  }
  return out;
}
```

- [ ] **Step 4:** `node --test tests/rheinquerung.test.mjs` → all pass; `node --test tests/*.test.mjs` → all pass.
- [ ] **Step 5:** Commit `feat(future): the field bands of the planned Rhine crossings (#2111)`.

### Task 3: Split today's parcels into a layer the future hides

**Files:** `game.js`

- [ ] **Step 1: Imports.** Add `splitByBands` to the `./world.js` import (line 6) and `crossingFieldBands` to the `./rheinquerung.js` import (line 128). `grep -n "splitByBands\|crossingFieldBands" game.js` first: no existing top-level name may collide.
- [ ] **Step 2: The layer.** Next to `partsPresent` / `PRESENT` (`game.js:1108-1110`):

```js
// #2111: the field parcels a planned Rhine crossing's band covers -- stand today and in 1952, gone while the future is
// on, so the approach road is not drawn under a parcel that floats up to 0.3 m over the ground. Not PRESENT: that also hides in 1952.
const partsCleared = {}; let CLEARED_COLLECT = false;
const CLEARED = { group: new THREE.Group(), mesh: {} };
```

In `push()` (`game.js:1117`) pick `partsCleared` while `CLEARED_COLLECT` is set, before the `FUTURE_COLLECT` branch.

- [ ] **Step 3: The bands.** Directly above `fieldMeshes`:

```js
// #2111: only the Hochrhein world with a tour has the crossings; never the 1952 strips (fieldMeshes' second caller)
const FIELD_BANDS = L && !REGION.generated && tourFor(REGION) ? RHINE_CROSSINGS.flatMap((c) => crossingFieldBands(c)) : [];
```

(Check `tourFor` is imported; it is used at `game.js:3057`. `REGION` and `L` are defined above line 1172.)

- [ ] **Step 4: Split in `fieldMeshes`.** Give it a third parameter `bands = []` and call it as `fieldMeshes(L.fields, 'fields', FIELD_BANDS)` at `game.js:2657` (the `eraFields` call stays without bands). Inside the per-parcel loop, replace the `for (const [a, b, c] of tris) { … }` emission and the single `push` by: build `tri3 = [[x, y, z] × 3]` per triangle with today's winding fix and heights `h[i] + up[i]`; `const { inside, outside } = bands.length ? splitByBands(tri3, bands) : { inside: [], outside: tri3 };` then a helper that turns a triangle list into a geometry exactly as today (position, `fieldUV(x, z, cx, cz, f.dir)`, colour `base`, `computeVertexNormals`) and `push(spec.role, …)` for `outside`; for a non-empty `inside` set `CLEARED_COLLECT = true`, push, reset. `counts.tris` adds both lengths; `counts.n` stays one per parcel. Keep the helper small (≤ 20 lines) and the outer function readable.

- [ ] **Step 5: Wire the layer** wherever `PRESENT.mesh` is wired (`grep -n "PRESENT.mesh\|PRESENT.group" game.js`):
  - after the `partsPresent` merge loop (`game.js:3405`): the same loop for `partsCleared` into `CLEARED.group` / `CLEARED.mesh` with `freeCpuCopy`;
  - `scene.add(…, CLEARED.group)` (`game.js:3406`);
  - `sceneMeshes()` (`game.js:3407`): `...(CLEARED.group.visible ? Object.values(CLEARED.mesh) : [])`;
  - `applyStyle` (`game.js:4080`): add `CLEARED.mesh` to the list of mesh sets;
  - `setFuture` (`game.js:10060`): `CLEARED.group.visible = !want;`. **Not** in `toggleEra`.
  - any other `PRESENT.mesh` reader (CPU/GPU geometry stats, season repaint) gets `CLEARED.mesh` beside it.
- [ ] **Step 6: Test hook.** In `window.__mm.futureCrossings` (`game.js:6379`) add per deck `approaches: RHINE_CROSSINGS.find((c) => c.id === d.id).approaches`, and top-level `fieldsCleared: Object.keys(CLEARED.mesh).length, fieldsShown: CLEARED.group.visible`.
- [ ] **Step 7:** `node --test tests/*.test.mjs` (incl. `tests/worldaccess.test.mjs`) → pass. Commit `fix(future): the fields give way to the Rhine crossing approaches (#2111)` and push.

### Task 4: Pin the measured spots in the browser test

**Files:** `tests/test_future_rhine_crossings.py`

- [ ] **Step 1:** Add the test (extends the existing file — no new shard entry):

```python
ROAD_ROLES = {"road", "roadOsm", "roadPlain"}
# #2111: every 2 m along each approach, five lateral spots across the carriageway (fractions of hw): the topmost drawn
# surface and the highest field/meadow surface of today's merged meshes there
APPROACH_PROBES = """(ds) => { const out = [];
  for (const d of ds) for (const [[ax, az], [bx, bz]] of d.approaches) {
    const len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len;
    for (let s = 0; s <= len; s += 2) for (const f of [-0.9, -0.45, 0, 0.45, 0.9]) {
      const l = f * d.hw, x = ax + ux * s - uz * l, z = az + uz * s + ux * l;
      const top = window.__mm.topAt(x, z), h = window.__mm.rayHits(x, z);
      out.push({ id: d.id, ax, s, f, x, z, role: top && top.role, y: top && top.y,
                 field: Math.max(h.field ?? -1e9, h.meadow ?? -1e9) });
    } }
  return out; }"""


@needs_world
def test_the_approaches_lie_on_top_of_the_fields(server):
    """#2111: in the future no field parcel is drawn over an approach road; today and in 1952 the parcels are still there.
    Measured before the fix: 302 of 375 spots on Sisseln's south approach (s 16..148) had the field on top, up to 0.237 m."""
    with sync_playwright() as p:
        b, page, errors = boot(p, server)
        try:
            ds = list(decks(page).values())
            page.evaluate("() => window.__mm.setFuture(true)")
            future = page.evaluate(APPROACH_PROBES, ds)
            page.evaluate("() => window.__mm.setFuture(false)")
            today = page.evaluate(APPROACH_PROBES, ds)
            shown_today = page.evaluate("() => window.__mm.futureCrossings().fieldsShown")
            page.keyboard.press("Control+y")
            era_shown = page.evaluate("() => window.__mm.futureCrossings().fieldsShown")
            page.keyboard.press("Control+y")
        finally:
            b.close()

    south = [q for q in future if q["id"] == "sisseln" and q["ax"] == 1360]
    assert len(south) == 375, len(south)                    # 75 stations x 5 spots, as measured
    for q in future:
        assert q["role"] in ROAD_ROLES, q                   # the road is the topmost surface everywhere
        assert q["field"] <= q["y"] - 0.03, q               # and no parcel left within 3 cm under it
    # today the cereal parcel 2861 still covers the measured stretch (s 24..148 of the south approach, centre line)
    measured = [q for q in today if q["id"] == "sisseln" and q["ax"] == 1360 and 24 <= q["s"] <= 148 and q["f"] == 0]
    assert sum(1 for q in measured if q["role"] == "field") >= 0.9 * len(measured), measured
    assert shown_today is True and era_shown is True        # the cut-off pieces stand today and in 1952
    assert errors == []
```

  If a spot on the north approach or on Stein's approach reports a non-road role that is not `field`/`meadow` (the measurement covered the south approach only), do not widen `ROAD_ROLES`: report the role and the spot in the PR.
- [ ] **Step 2:** Run it on the GPU browser (`PW_CDP_ENDPOINT`, see `tests/conftest.py`) in the foreground:
  `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 python -m pytest tests/test_future_rhine_crossings.py -q`. All tests in the file pass (`after == off` in the first test must still hold with the new hook fields).
- [ ] **Step 3:** Commit `test(future): the approaches lie on top of the fields (#2111)` and push.

### Task 5: CHANGELOG

**Files:** `CHANGELOG.md`

- [ ] Under `## [Unreleased]` → `### Fixed` (create the section after `### Added`/`### Changed` if missing), newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `YYYY-MM-DD HH:MM` In „Sisslerfeld morgen" verschwindet die **Zufahrt** zur geplanten **Rheinbrücke Sisseln** nicht mehr im **Feld**: Äcker und Wiesen machen der neuen Strasse auf beiden Ufern Platz.
  - en: In „Sisslerfeld morgen" the **approach road** to the planned **Rhine bridge Sisseln** no longer sinks into the **field**: crops and meadows give way to the new road on both banks.
```

- [ ] Commit `docs(changelog): Sisseln bridge approach over the fields (#2111)`.

### Task 6: Fingerprint re-record and visual check

**Files:** `tests/world_fingerprint/hochrhein.json`, `tests/world_fingerprint/hochrhein-era.json`, `tests/world_fingerprint/hochrhein-future.json`

- [ ] **Step 1:** `python -m pytest tests/test_world_fingerprint.py -q` → expect a diff. Read it: only geometry keys of the merged `field`/`meadow` meshes and new keys of the `CLEARED` group may differ; `hand.json` and `ehrendingen.json` must not change; **no world-query key may change** — if one does, stop and fix the code.
- [ ] **Step 2:** Re-record both passes as the test's docstring says (`RECORD_WORLD_FINGERPRINT=1`, then `=2`), rerun without the variable → green. Commit `test(world): re-record the fingerprint for the fields cleared by the Rhine crossings (#2111)`, naming the changed keys in the body.
- [ ] **Step 3:** Run `tests/test_fields.py` and `tests/test_field_depth.py` (field budget and depth) on the GPU browser → green.
- [ ] **Step 4: Screenshots** (GPU browser only): `setFuture(true)`, `__mm.place` at (1359.4, −165, −1.62), (1357, −205, −1.62) and (1353.5, −275, 1.52), chase camera, wait for the frame. Expect a clean dark road with grass shoulders, no cereal texture on it. Attach them to the PR.

## Acceptance criteria

- [ ] Future on: on every approach of both crossings (2 m × 5 lateral spots) the topmost surface is a road role and no field/meadow lies within 3 cm under it — including the 302 measured spots of the south approach.
- [ ] Future off and in 1952: the parcels still cover the band as before.
- [ ] `splitByBands` and `crossingFieldBands` unit tests pass; `node --test tests/*.test.mjs` green.
- [ ] `tests/test_future_rhine_crossings.py`, `tests/test_fields.py`, `tests/test_field_depth.py`, `tests/test_world_fingerprint.py` green; the fingerprint moved only in field/meadow/`CLEARED` geometry keys.
- [ ] CHANGELOG entry under `[Unreleased]` → `Fixed`.
