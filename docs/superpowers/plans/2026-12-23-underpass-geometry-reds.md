# Underpass Geometry Reds Implementation Plan (#2242)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The underpass and deck geometry tests that are red on `main` are green again, each for a stated reason.

**Architecture:** Three small fixes in the world build (`hochrhein-patchprep.js`, `world.js`), pinned by Node tests on the real Hochrhein world. Browser test expectations change only where another PR moved the world on purpose. Then the bakes are rebuilt, and a maintainer re-records the fingerprint.

**Tech Stack:** Vanilla ES modules, `node --test`, `pipeline/hochrhein-node.mjs`, pytest + Playwright on the GPU runners.

**Spec:** `docs/superpowers/specs/2026-12-23-underpass-geometry-reds-design.md`

## Global Constraints

- Do not run Playwright in the pipeline (AGENT-NOTES.md, "No SwiftShader"). The PR's `Tests` run is the evidence for browser tests.
- No tolerance in a test gets looser: 0.3 m steps, 0.3 m rail gap, 4.45 m headroom, `SEATS` and its 0.1 m all stay.
- `TWIN_SEAT_GAP = 0.3` and the 8 m sample limit are fixed. If a measured value misses the expected one, stop and report; do not tune.
- Never edit `tests/world_fingerprint/*.json` by hand. The fingerprint tests and `tests/roadbuild.test.mjs` (it reads those baselines) are **expected to be red** from Task 1 until Task 7 is done.
- Out of scope: `test_junctions_in_a_road_underpass_follow_the_floor` (#1232), the `test_bake_roads.py` CDP hang, and the shadow, jump, road profile, road scan and light road ground reds.

## Review Focus

- A twin deck whose end has no continuing road must not give a `NaN` gap and silently skip levelling: Task 1 asserts finite gaps.
- The Kaistenbergstrasse twins must stay levelled, or #1328's raised slab returns: Task 1.
- A road cut that ends at a junction with no continuing arm must keep its level disc (#1044): Task 2.
- Rail cuts must not change with the disc rule: Task 2 pins the Hauptstrasse clearance.
- A stale cached bake must not be mixed with the new cut network: the version bump in Task 6.

---

### Task 1: Level only twin decks that stand apart

**Files:** `hochrhein-patchprep.js`, `tests/underpass_geometry.test.mjs`

**Interfaces:**
- Produces: `prepareTerrainInputs()` also returns `LEVELLED_TWINS: Set<road>` and `TWIN_GAPS: Map<road, [number, number]>`.
- Produces: the test file's shared `world` (one load for all tests) and helper `deck(id)`.

- [ ] **Step 1: Write the failing test** in the new file `tests/underpass_geometry.test.mjs`

```js
// #2242: the underpass geometry the browser tests check, measured on the real world in Node (the numbers agree to a millimetre)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHochrheinNode } from '../pipeline/hochrhein-node.mjs';
import { pointAtLength, nearestOnPolyline, bridgeSurfaceAt, UNDERPASS } from '../world.js';

const world = await loadHochrheinNode({ fitN: 4, roads: true });
const { HW, PREP: P } = world, V = HW.view;
const deck = (id) => P.OSM_BRIDGES.find((b) => b.r.id === id);
const near = (got, want, tol, label) => assert.ok(Math.abs(got - want) <= tol, `${label}: got ${got}, want ${want} ± ${tol}`);

test('twin decks: the A3 pair over the Rütistrasse keeps its seats, the pairs that stand apart are levelled', () => {
  for (const [id, h0, h1] of [[51687867, 21.507, 21.234], [51688069, 21.105, 21.491]]) {
    near(deck(id).h0, h0, 0.01, `${id} h0`); near(deck(id).h1, h1, 0.01, `${id} h1`);
  }
  for (const [id, gaps, levelled] of [[4985554, [1.424, 0.550], true], [49207824, [0.104, 0.392], true], [51687867, [0.093, 0.216], false]]) {
    const g = P.TWIN_GAPS.get(deck(id).r);
    gaps.forEach((want, k) => near(g[k], want, 0.05, `${id} gap ${k}`));   // NaN fails too
    assert.equal(P.LEVELLED_TWINS.has(deck(id).r), levelled, `${id}`);
  }
});
```

- [ ] **Step 2: Run** `node --test tests/underpass_geometry.test.mjs`. Expected: FAIL, `51687867 h0: got 21.679…`.
- [ ] **Step 3: Implement** in `hochrhein-patchprep.js`:
  - `deckEnd(b, k)`: deck `b`'s end point `k`.
  - `endSeat(b, k, surf)`: the lowest `seatEnd` over the roads leaving that end, or `null` when none does. This is the expression now inline in `seatGenericEnds`, which calls it and otherwise behaves as before.
  - `endTop(b, k, surf)`: `seat.h` when `seat.reach > 0`, else `seat.h + DECK_OFFSET`; `surf(...deckEnd(b, k)) + DECK_OFFSET` without a seat.
  - Next to `TWIN_MATCH_MAX`: `TWIN_SEAT_GAP = 0.3`, `LEVELLED_TWINS = new Set()`, `TWIN_GAPS = new Map()`; return the last two.
  - In `matchTwinDecks`, before a pair's ramp loop: for `ka` 0 and 1, the gap is `|endTop(A, ka, terrainH) - endTop(O, kb, terrainH)|`, with `kb` the end of `o` nearest to it (the pairing the loop already uses). Store the gaps for both roads. If both are at most `TWIN_SEAT_GAP`, `done.add(a)` and skip the pair; else add both roads to `LEVELLED_TWINS` and ramp as today.
  - In `shareTwinEnds`, skip a pair whose `d` is not in `LEVELLED_TWINS`.
  - Comment (`#1363`, `#2242`): the Rütistrasse pair already met within 0.22 m, and levelling it moved it up to 0.4 m off its ground.
- [ ] **Step 4: Run** `node --test tests/underpass_geometry.test.mjs tests/ramp_reach.test.mjs tests/patchprep.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(world): level only twin decks that stand apart (#2242)`.

### Task 2: No step where a side arm leaves a cut

**Files:** `world.js`, `hochrhein-patchprep.js`, `tests/underpass_geometry.test.mjs`

**Interfaces:**
- Consumes: `P`, `V`, `near` from Task 1's test file.
- Produces: `beyondEnd(pts, x, z, t) -> number` exported from `world.js` (exists, not exported today).

- [ ] **Step 1: Write the failing tests**

```js
const flatTop = (c) => { let y = -Infinity; for (let s = -c.flat + UNDERPASS.apron; s <= c.flat - UNDERPASS.apron; s++) { const [x, z] = pointAtLength(c.pts, c.t + s); y = Math.max(y, V.roadSurfaceAt(x, z), V.heightAt(x, z)); } return y; };
const clearance = (c) => bridgeSurfaceAt(c.deck, c.tRail) - UNDERPASS.deck - flatTop(c);

test('side arms: no step over 0.3 m in 1 m along any arm of a rail cut', () => {
  const bad = [];
  for (const c of P.CUTS.filter((q) => q.depth > 0)) for (const a of c.arms) [-1, 1].forEach((dir, k) => {
    let prev = null;
    for (let s = 0; s <= a.reach[k]; s++) { const h = V.heightAt(...pointAtLength(a.pts, a.t + dir * s)); if (prev !== null && Math.abs(h - prev) > 0.3) bad.push([a.road.n, a.road.id, dir * s, prev, h]); prev = h; }
  });
  assert.deepEqual(bad, []);
});

test('the disc rule is for road cuts only: the rail cut at the Hauptstrasse keeps its clearance', () => {
  near(clearance(P.CUTS.find((q) => Math.hypot(q.x - 2384.5, q.z - 2646) < 1)), 5.752, 0.01, 'clearance');
});
```

- [ ] **Step 2: Run** the file. Expected: the first test FAILS with four entries, two on way 967940908 (Fricktalstrasse) and two on 1237554894 (In der Au). The second passes and must stay green.
- [ ] **Step 3: Level disc** in `cutFloorMin`. Import `beyondEnd` and replace the loop's last line and the return:

```js
      const h = cutFloorAt(a, x, z, a.u ?? UNDERPASS, gradedH, n); if (h === null) continue;
      // #2242: past its road's end a road cut runs on as a level disc (roundEnds); where the same cut goes on there on another arm, that arm's ramp is the floor
      if (a.roadCut && beyondEnd(a.pts, x, z, n.t) !== 0) { discs.push([a, h]); continue; }
      if (a.roadCut && n.d <= a.hw + UNDERPASS.margin) covered.add(a.deck);
      f = Math.min(f, h); }
    for (const [a, h] of discs) if (!covered.has(a.deck)) f = Math.min(f, h);
    return f;
```

  with `const discs = [], covered = new Set();` beside `let f = Infinity, bank, bleed;`.
- [ ] **Step 4: Crossed corridor** in `world.js`, after `continuedFloor`. In `cutNetwork`, use `crossedFloor(a, o, open, nd, floor, u)` instead of `continuedFloor(a, o.pts, t, floor, u)`:

```js
// #2242: the street going on also crosses the side roads that open at its node; their corridor stays level, so the same rule holds against each of them
function crossedFloor(a, o, open, nd, floor, u) {
  const t = nearestOnPolyline(o.pts, nd.x, nd.z).t;
  return open.filter((q) => q !== o && !sameStreet(q, a.road)).reduce((best, q) => {
    const tq = nearestOnPolyline(q.pts, nd.x, nd.z).t;
    const side = { pts: q.pts, t: tq, hw: q.w / 2, flat: Infinity, f0: floor, grade: u.sideGrade, reach: [tq, polylineLength(q.pts) - tq], roundEnds: true };
    const lev = continuedFloor(side, o.pts, t, floor, u); return lev.flat > best.flat ? lev : best;
  }, continuedFloor(a, o.pts, t, floor, u));
}
```

- [ ] **Step 5: Pin the junctions** (#1044). Add this test; it passes before and after:

```js
test('junction points on a lowered road lie on the cut floor', () => {
  const arms = P.ARMS.filter((a) => a.roadCut), high = [];
  for (const [x, z] of world.HDATA.layout.junctions) {
    const a = arms.find((b) => { const n = nearestOnPolyline(b.pts, x, z); return n.d <= b.hw && n.t >= b.t - b.reach[0] && n.t <= b.t + b.reach[1]; }); if (!a) continue;
    const floor = P.cutFloorMin(x, z); if (floor < Infinity && V.groundAt(x, z, floor + 3) > floor + 0.3) high.push([x, z]);
  }
  assert.deepEqual(high, []);
});
```

- [ ] **Step 6: Run** `node --test tests/underpass_geometry.test.mjs tests/world.test.mjs tests/ramp_reach.test.mjs`. Expected: PASS.
- [ ] **Step 7: Commit** `fix(world): no step where a side road climbs out of a cut (#2242)`.

### Task 3: A rail deck end without a sample meets the ground

**Files:** `hochrhein-patchprep.js`, `tests/underpass_geometry.test.mjs`

- [ ] **Step 1: Write the failing test**

```js
test('rail decks: both ends of the Hauptstrasse tracks meet the ground, the measured ends keep their sample', () => {
  const ends = P.RAIL_DECKS.filter((b) => b.tlm).flatMap((b) => [0, 1].map((k) => ({ b, k, p: k ? b.r.pts[b.r.pts.length - 1] : b.r.pts[0] })));
  const at = (x, z) => ends.find((e) => Math.hypot(e.p[0] - x, e.p[1] - z) < 0.5);
  for (const [x, z, h] of [[2406.8, 2674.3, 47.481], [2414, 2677.3, 47.294]]) {
    const e = at(x, z); near(e.b['h' + e.k], h, 0.01, `end ${x}`); near(V.heightAt(x, z), e.b['h' + e.k], 0.05, `ground ${x}`);
  }
  const m = at(2868.2, 3252.2); near(m.b['h' + m.k], 56.07, 0.01, 'the end 6.4 m from its sample');
});
```

- [ ] **Step 2: Run** it. Expected: FAIL, `end 2406.8: got 47.18`.
- [ ] **Step 3: Implement** in `fillTlmDecks`. A rail end (not a switch end) whose nearest sample is more than `TLM_END_REACH = 8` m of arc length away takes `Math.max(sample, ground)`. `ground` is `smoothedGround(baseH, box, TLM_FINE.r)(x, z)` with `box` = the end ± `TLM_FINE.outer`, exactly as `addFineCentres` builds it. `terrainH` is not enough: the fine patch is not drawn yet and reads 47.17 m. Every other end stays as it is.
- [ ] **Step 4: Run** `node --test tests/underpass_geometry.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `fix(world): a rail deck end without a height sample meets the ground (#2242)`.

### Task 4: Expectations that other changes moved

**Files:** `tests/test_road_underpass.py`, `tests/test_tlm_heights.py`, `tests/fixtures/tlm_hochrhein_crossings.json`, `tests/test_future_rhine_crossings.py`, `tests/underpass_geometry.test.mjs`

- [ ] **Step 1: Pin the kept cuts in Node**

```js
test('14 road cuts are kept, each with full headroom; the Vordermattweg needs none', () => {
  const kept = P.ROAD_CUTS.filter((c) => c.depth > 0);
  assert.equal(kept.length, 14);
  for (const c of kept) assert.ok(clearance(c) >= 4.45, `${c.road.n} ${c.deck.r.id}: ${clearance(c)}`);
  const v = P.ROAD_CUTS.find((c) => c.deck.r.id === 40388838); assert.equal(v.depth, 0); near(clearance(v), 6.16, 0.02, 'Vordermattweg');
});
```

- [ ] **Step 2:** In `tests/test_road_underpass.py` set `EXPECTED = 14` and add to its comment: `#2242: #2476 lifts the bank roads of the Vordermattweg deck w40388838, which now clears its road by 6.16 m without a cut (was 15)`.
- [ ] **Step 3:** In the fixture, replace the `before` block of exactly these eight `road` entries:

| x, z | deck | road | clearance | depth |
|---|---|---|---|---|
| 4304.3, 4478.4 | 69.309 | 63.355 | 4.754 | 2.417 |
| 4297.2, 4487.3 | 69.386 | 63.420 | 4.766 | 1.625 |
| -873.4, 1091.4 | 21.701 | 15.780 | 4.721 | 5.482 |
| -874.8, 1103.1 | 21.633 | 15.591 | 4.841 | 5.464 |
| 4351.6, -1189.9 | 46.132 | 39.738 | 5.195 | 2.485 |
| 4439.9, -1183.5 | 47.193 | 40.573 | 5.419 | 0 |
| 4507.3, -1181.9 | 52.514 | 43.699 | 7.614 | 0 |
| 4522.6, -1181.7 | 53.723 | 44.964 | 7.559 | 0 |

  Before writing, compare each row with the Node world (`bridgeSurfaceAt(c.deck, c.tRail)`, `clearance(c)`, `c.depth`). A difference over 0.01 m means Tasks 1 to 3 differ from the measured fix: stop and report. Add to the comment in `test_untouched_crossings_unchanged`: `#2242 re-baselined eight: #2292 and #2447 corrected the banks these generic decks are seated on, and the Rütistrasse pair is no longer levelled`.
- [ ] **Step 4:** In `test_the_approaches_lie_on_top_of_the_fields`, allow the track, only where it is. Import `json`, reuse the module's `WORLD`:

```python
RAIL_HALF = 2.5   # m, the drawn track ribbon's half width


def rail_dist(rails, x, z):
    """Distance from (x, z) to the nearest track of the world file."""
    def seg(a, b):
        dx, dz = b[0] - a[0], b[1] - a[1]
        t = max(0.0, min(1.0, ((x - a[0]) * dx + (z - a[1]) * dz) / ((dx * dx + dz * dz) or 1)))
        return math.hypot(x - a[0] - t * dx, z - a[1] - t * dz)
    return min(seg(a, b) for pts in rails for a, b in zip(pts, pts[1:]))
```

  Replace the role assertion with one that reports every offender:

```python
    rails = json.loads(WORLD.read_text(encoding="utf-8"))["rail"]
    # #2274: the German main line crosses Sisseln's north approach at grade, so its track is on top there, as at any level crossing
    wrong = [q for q in future if q["role"] not in ROAD_ROLES and not (q["role"] == "rail" and rail_dist(rails, q["x"], q["z"]) <= RAIL_HALF + 0.1)]
    assert not wrong, wrong                             # elsewhere the road is the topmost surface
```

  The field check (`q["field"] <= q["y"] - 0.03`) stays for every spot. Check `RAIL_HALF` against the rail half width in `LINES` (`hochrhein-roadbuild.js`) and use that value.
- [ ] **Step 5: Run** `node --test tests/underpass_geometry.test.mjs` (PASS) and `python3 -m py_compile` on the three Python tests.
- [ ] **Step 6: Commit** `test(world): underpass expectations follow #2274, #2292, #2447 and #2476 (#2242)`.

### Task 5: Two narrow wedges at In der Au count as a shared trough

**Files:** `world.js`, `tests/world.test.mjs`

**Needs the maintainer's yes** (spec, Design 6). If it is refused, drop this task; `test_no_open_cut_faces` then stays red and gets its own issue.

- [ ] **Step 1: Write the failing test** after the existing `sharedTrough` tests:

```js
test('sharedTrough (#2242): a wedge under 4 m wide between roads that meet at 32° is one', () => {
  const A = [{ w: 8, pts: [[3510.1, -499.6], [3485.4, -508]] }, { w: 5, pts: [[3485.4, -508], [3503.7, -485.7]] }];
  const B = [{ w: 5, pts: [[3524.8, -523.3], [3514.2, -509.6]] }, { w: 5, pts: [[3523.3, -506.9], [3524.8, -523.3]] }];
  assert.equal(sharedTrough(3498.6, -497.7, A), true);
  assert.equal(sharedTrough(3520, -510.9, B), true);
});
```

- [ ] **Step 2: Run** `node --test tests/world.test.mjs`. Expected: this test FAILS.
- [ ] **Step 3: Implement.** In `sharedTrough` replace `-Math.cos(Math.PI / 6)` with `-Math.cos(35 * Math.PI / 180)`; update "30 deg" in its comment, naming #2242. The width limit stays. In `test_no_open_cut_faces`' docstring nothing changes: the rule it describes is the width.
- [ ] **Step 4: Run** `node --test tests/world.test.mjs`. Expected: PASS, including the Hauptstrasse / Rohrmatt corner, which must stay `false`.
- [ ] **Step 5: Commit** `test(world): a 32 degree wedge too narrow for a wall is a shared trough (#2242)`.

### Task 6: Rebuild the bakes, changelog

**Files:** `terrainbake.js`, `data/bake_hochrhein_full_terrain.bin`, `data/bake_hochrhein_light_terrain.bin`, `data/bake_hochrhein_light_fine.bin`, `data/bake_hochrhein_full_roads.bin`, `data/bake_hochrhein_light_roads.bin`, `data/bake_hochrhein_light_fields.bin`, `data/bake_hochrhein_light_ground.bin`, `tests/test_world_fingerprint.py`, `tests/test_world_fingerprint_light.py`, `CHANGELOG.md`

- [ ] **Step 1:** In `terrainbake.js` set `BAKE_VERSION = 2`. Its key is part of every other bake's key, so a cached old bake is rejected.
- [ ] **Step 2: Bake, in this order, one at a time:** `node pipeline/bake_terrain.mjs`, `node pipeline/bake_roads.mjs`, `node pipeline/bake_fields.mjs`, `node pipeline/bake_ground.mjs`. The later ones read the terrain bake.
- [ ] **Step 3: Run** `node --test tests/*.test.mjs`. Expected: every `*bake*` test passes. Only `tests/roadbuild.test.mjs` may fail, on `terrainH` or `roadTopH` at points near the Rütistrasse (for example point/1070). Any other red is a bug.
- [ ] **Step 4: Fingerprint docstrings.** Add this sentence to both fingerprint test files, so that the PR runs them: `#2242 moved the ground at four underpass sites (Fricktalstrasse, In der Au, Rütistrasse, Hauptstrasse): the baselines were re-recorded for it.`
- [ ] **Step 5: Changelog**, newest first under `[Unreleased]` → `### Fixed`, time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<YYYY-MM-DD HH:MM>` Aus den **Unterführungen** an der Fricktalstrasse und In der Au fährst Du ohne **Absatz** in der Fahrbahn heraus, und die A3-Brücken über der **Rütistrasse** liegen wieder auf ihrer richtigen Höhe.
  - en: You drive out of the **underpasses** at the Fricktalstrasse and In der Au without a **step** in the road, and the A3 bridges over the **Rütistrasse** are back at their proper height.
```

- [ ] **Step 6: Commit** `fix(world): rebuild the bakes for the underpass fixes (#2242)`, push, open the PR. In the PR body:
  - say that the fingerprint tests and `roadbuild.test.mjs` are red by design until Task 7, and that self-fix must leave them alone;
  - name the reds that are out of scope (Global Constraints);
  - say that Task 1 replaces PR#2096 and covers #1363; the maintainer closes both.

### Task 7: Hand-off, record the fingerprint

**Files:** none (maintainer hand-off, needs the GPU browser)

The pipeline agent skips this task and copies it into the PR body. On the PR branch, in a session with `PW_CDP_ENDPOINT`:

- [ ] Run `tests/test_underpass.py`, `tests/test_road_underpass.py`, `tests/test_tlm_heights.py`, `tests/test_kaistenberg_decks.py` and `tests/test_future_rhine_crossings.py`. Only the junction drive (#1232) may be red.
- [ ] Run `RECORD_WORLD_FINGERPRINT=1 python -m pytest tests/test_world_fingerprint.py tests/test_world_fingerprint_light.py -q`, the same with `=2`, then without the variable (all pass).
- [ ] Run `node --test tests/roadbuild.test.mjs`. If only its `onRoad` count differs, set the new count and name #2242 in the comment.
- [ ] Drive out of the Fricktalstrasse cut (-2314, -110) and the In der Au cut (3495, -446), then commit the baselines.
