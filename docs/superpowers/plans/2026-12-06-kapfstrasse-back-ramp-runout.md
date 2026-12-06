# Kapfstrasse back-ramp run-out (#147) Implementation Plan

**Goal:** A main underpass cut whose ramp ends on its budget still below the ground runs out to the ground, as side-road arms already do, so the road behind the Kapfstrasse rail deck has no 1.47 m step.

**Architecture:** `world.js` gets one pure exported helper, `budgetRunOut`, extracted from `cutNetwork`'s inline `arm.out`. `cutNetwork` and `makeCut` (`game.js`) both call it. `cutFloorAt`, `armSpan`, `cutBounds` and the trough walls already honour `out` on every `ARMS` entry, and the main cut is one (`game.js:1006`).

**Spec:** `docs/superpowers/specs/2026-12-06-kapfstrasse-back-ramp-runout-design.md`

**Constraints:** buildless, no new packages, no new files. Never change an existing test to green it. Run every check in the **foreground**, never `run_in_background`; commit and push before the Playwright check. Run Chromium under a memory cap if the box asks for one.

---

### Task 1: `budgetRunOut` helper (TDD)

**Files:** `world.js` (`cutNetwork`, `world.js:425-431`; new helper right after `armReach`, `world.js:328-335`, before `roadwayGround`), `tests/world.test.mjs` (import line 6, new tests after the `cutNetwork ... runs out` test at line 1012)

**Interfaces:** `export function budgetRunOut(c, reach, groundAt, u = UNDERPASS)` → `[sideMinus, sidePlus]`, each `null` or `{ d, len }`. `c` has `f0`, `flat`, optional `grade`. `reach` is `armReach`'s `[{ s, why }, { s, why }]`. `groundAt(s)` takes the signed arc length from the anchor (`-reach[0].s` for side 0).

- [ ] **Step 1: Write the failing tests.** Add `budgetRunOut` to the `world.js` import in `tests/world.test.mjs` line 6, and add after the test `cutNetwork: an arm ending on its budget runs out ...`:

```js
test('budgetRunOut_sideOnItsBudgetBelowTheGround_runsOutTheDepthLeftAtRunout', () => {
  const c = { t: 100, flat: 6, f0: 10, grade: 0.08 };
  const reach = [{ s: 30, why: 'ground' }, { s: 81, why: 'budget' }];
  const seen = [];
  const out = budgetRunOut(c, reach, (s) => { seen.push(s); return 10 + 0.1 * Math.abs(s); });   // ground 18.1 at s = 81, floor 16
  assert.equal(out[0], null);                                                                    // stopped on the ground
  assert.ok(Math.abs(out[1].d - 2.1) < 1e-9 && Math.abs(out[1].len - 2.1 / UNDERPASS.runout) < 1e-9, JSON.stringify(out[1]));
  assert.deepEqual(seen, [81]);                                                                  // asks the ground at the budget end only
});

test('budgetRunOut_budgetOnTheMinusSide_readsTheGroundAtNegativeS', () => {
  const c = { t: 100, flat: 6, f0: 10 };
  const out = budgetRunOut(c, [{ s: 81, why: 'budget' }, { s: 20, why: 'end' }], (s) => (s < 0 ? 17 : 100));
  assert.ok(Math.abs(out[0].d - 1) < 1e-9, JSON.stringify(out[0]));                               // 17 - (10 + 0.08 * 75)
  assert.equal(out[1], null);                                                                    // a piece end gets none
});

test('budgetRunOut_budgetEndAtOrAboveTheGround_hasNoRunOut', () => {
  const c = { t: 100, flat: 6, f0: 10 };
  assert.deepEqual(budgetRunOut(c, [{ s: 81, why: 'budget' }, { s: 81, why: 'budget' }], () => 16), [null, null]);
});
```

- [ ] **Step 2: Run and see them fail.** `node --test tests/world.test.mjs` → fails with `budgetRunOut` not exported.

- [ ] **Step 3: Implement.** In `world.js`, right after `armReach`:

```js
// review of #156, #147: a cut or arm still below the ground at its budget ends there (capping it instead lifts the floor above
// the deck's underside and loses the underpass); past that end its floor runs out to the ground, losing the depth d left there
// over d / u.runout m, so the road has no step. groundAt(s): the ground at arc length s, signed from the anchor
export function budgetRunOut(c, reach, groundAt, u = UNDERPASS) {
  return reach.map((p, k) => {
    if (p.why !== 'budget') return null;
    const s = k ? p.s : -p.s, d = groundAt(s) - cutFloor(c, s, u);
    return d > 0 ? { d, len: d / u.runout } : null;
  });
}
```

In `cutNetwork`, replace the comment block and the `arm.out = r.map(...)` statement (`world.js:425-431`) with:

```js
        arm.out = budgetRunOut(arm, r, (s) => ground(...pointAtLength(o.pts, t + s)), u);   // an arm out of budget runs out to the ground
```

- [ ] **Step 4: Run.** `node --test tests/world.test.mjs` → all pass, including the unchanged `cutNetwork: an arm ending on its budget runs out ...` test.

- [ ] **Step 5: Commit.** `refactor(world): extract budgetRunOut from cutNetwork (#147)`

### Task 2: the main cut runs out too

**Files:** `game.js` (import on line 6; `makeCut`, `game.js:899`), `tests/test_underpass.py` (new test after `test_stein_south_corner_has_no_wall_stub`)

- [ ] **Step 1: Write the failing Playwright test.** In `tests/test_underpass.py` add:

```python
# #147: Kapfstrasse (OSM w165734589) climbs ~8.5 % away from its rail deck (crossing at t ~659 of 680). The main cut's back ramp
# ends on its budget at t ~576, still 1.25 m under the ground: measured 2026-12-06, the terrain dropped 1.47 m in 1 m there.
KAPF_ROAD = 165734589
KAPF_BACK = (560, 620)          # arc length along the road, 40-100 m behind the deck, the ramp's end inside


@needs_world
def test_kapfstrasse_back_ramp_runs_out_without_a_step(server):
    pts = next(r["pts"] for r in json.loads(WORLD.read_text(encoding="utf-8"))["roads"] if r["id"] == KAPF_ROAD)

    def script(page):
        return page.evaluate("""([pts, t0, t1]) => {
            const segs = []; let acc = 0;
            for (let i = 0; i < pts.length - 1; i++) { const l = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); segs.push([acc, l, i]); acc += l; }
            const at = (t) => { for (const [s0, l, i] of segs) if (t <= s0 + l) { const f = (t - s0) / l; return [pts[i][0] + f * (pts[i + 1][0] - pts[i][0]), pts[i][1] + f * (pts[i + 1][1] - pts[i][1])]; } return pts[pts.length - 1]; };
            const out = [];
            for (let t = t0; t <= t1; t += 1) { const [x, z] = at(t); out.push([t, window.__mm.terrainAt(x, z), window.__mm.cutDepth(x, z)]); }
            return out; }""", [pts, *KAPF_BACK])

    prof = run(server, script)
    steps = [(a[0], round(b[1] - a[1], 2)) for a, b in zip(prof, prof[1:]) if abs(b[1] - a[1]) > 0.6]
    assert not steps, steps
    assert max(d for _, _, d in prof if d is not None) > 1.0, prof          # the cut still reaches the old ramp end
    assert abs(prof[0][2] or 0) < 0.05, prof[:15]                           # and ends on the ground before t 560
```

- [ ] **Step 2: Run and see it fail.** `python3 -m pytest tests/test_underpass.py -k kapfstrasse_back_ramp -x -s` → fails, `steps` holds `(575, -1.47)` or close.

- [ ] **Step 3: Implement.** Add `budgetRunOut` to the `./world.js` import on `game.js` line 6 (next to `armTail`). In `makeCut`, in the `settleCut` callback, extend the reach line:

```js
    const r = armReach(c, groundAt, len); c.reach = r.map((p) => p.s); c.stop = r.map((p) => p.why); c.out = budgetRunOut(c, r, groundAt);   // #147: a side out of budget runs out to the ground, as an arm's does
```

- [ ] **Step 4: Run.** `python3 -m pytest tests/test_underpass.py -k kapfstrasse_back_ramp -x -s` → passes.

- [ ] **Step 5: Commit and push.** `fix(world): main underpass cut runs out to the ground past its budget (#147)`, then push the branch before the full checks.

### Task 3: full checks, changelog

**Files:** `CHANGELOG.md`

- [ ] **Step 1:** `node --test tests/*.test.mjs` → all pass.
- [ ] **Step 2:** `python3 -m pytest tests/test_underpass.py tests/test_road_underpass.py tests/test_tlm_heights.py -x` → all pass, including `test_stein_south_corner_has_no_wall_stub` (`KAPF_KEEP` walls). If another underpass test fails, re-run it on `main` first. A failure that also happens on `main` is not this change. A new one is a real regression: report it, do not edit the test.
- [ ] **Step 3:** Under `## [Unreleased]` → `### Fixed` (create the heading if missing) add, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `YYYY-MM-DD HH:MM` Behind the **Kapfstrasse** railway underpass the road no longer drops over a **1.5 m step** where the cut ends; it now ramps back up to the ground.
```

- [ ] **Step 4: Commit and push.** `docs(changelog): Kapfstrasse underpass step (#147)`
