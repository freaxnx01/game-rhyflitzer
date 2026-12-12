# Zürich rail deck gap and dry tunnel floor (#1983) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** No blue holes between the two tracks of a rail bridge, and no mirror puddles on the tunnel floor or on "trocken" roads.

**Architecture:** Two raised tracks at most `TRACK.deckJoin` (7 m) apart share one ballast bed and one slab (pure geometry in
`zuerich-rail.js`). The tunnel floor gets its own road material with wetness fixed at 0, and "trocken" caps the preset's wetness
at 0.08 (Zürich `poc-look.js`).

**Tech Stack:** vanilla ES modules, three.js TSL node materials, `node --test`, Playwright on the GPU browser.

**Spec:** `docs/superpowers/specs/2026-12-13-zuerich-rail-deck-gap-and-dry-tunnel-floor-design.md` (read first: the
measurements and every number).

## Global Constraints

- Scope: `poc/webgpu-zuerich/` and `tests/`. The game, `data/tiles/` and the tiler stay as they are. No tiles are regenerated.
- The New York (`poc/webgpu/`) and Sisseln (`poc/webgpu-sisseln/`) copies of `poc-look.js` are not touched; `tests/poc-look.test.mjs` stays as it is.
- `TRACK.deckJoin = 7` (m). `DRY_ROAD_WETNESS = 0.08`. `WET_ROAD_WETNESS` stays 0.9. Slab overlap past the midline: 0.05 m.
- Ground (non-raised) tracks behave exactly as today.
- Pure modules stay pure: `zuerich-rail.js` and `poc-look.js` import no three.js and no DOM.
- Clean code: no flag arguments. The wetness is passed as a node, not a boolean.
- TDD, failing test first. `node --test tests/<file>` per task, `node --test tests/*.test.mjs` at the end.
- Browser: one test in `tests/test_poc_webgpu_zuerich.py`, run in the foreground on the GPU browser (`PW_CDP_ENDPOINT`), never `run_in_background`.
- Changelog: `poc/webgpu-zuerich/CHANGELOG.md` (not the root one), under `[Unreleased]` → `### Fixed`, German line, then an indented `- en:` line. Time: `TZ=Europe/Zurich date '+%F %H:%M'`.
- Do not touch the portal / cutting work of #1940 beyond the one material line of Task 4.

## Review Focus

1. Three raised tracks side by side (a yard on a viaduct): every gap ≤ 7 m closes, the bed never covers a cell twice — Task 1 test `bedSurface_threeRaisedTracks_noCellCoveredTwice`.
2. A raised track beside a ground track 5.4 m away (the ramp onto a bridge): the gap stays open, no deck hangs over the ground track — Task 1 test `bedSurface_raisedBesideGround_gapStaysOpen`.
3. Two raised tracks at different seat heights (Stadelhofen lies on a slope): the join interpolates, no step and nothing under the ground — Task 1 test asserts the midpoint height.
4. A single raised track: its slab keeps `bedHalf` on both sides — Task 2 test.
5. Shift+R pressed twice ("nass" then "trocken") at Golden Hour: back to 0.08, not 0.28 — Task 3 test `roadWetness_dryAfterWet_capsAgain`.

---

### Task 1: Two raised tracks close together share one bed

**Files:** `poc/webgpu-zuerich/js/zuerich-rail.js`, `tests/poc-zuerich-rail.test.mjs`

**Interfaces:**
- Produces: `TRACK.deckJoin = 7`; `segmentIndexSteps` records carry `track` (the track object) and its `near` returns `hit` with `{ d, y, raised, track }`; new `index.near2(x, z)` returns the nearest **raised** segment of a track other than the last `near` hit's track, as `{ d, y }` or null. Task 2 uses `near2`.

- [ ] **Step 1: Write the failing tests** (synthetic, no fixture). Two straight parallel tracks 40 m long along x, at z = 0 and z = `gap`, samples every 2 m, `ys` 25, `raised` all true unless stated, `hidden` all false; `groundAt = () => 19.6`; `ORIGIN = { x0: -100, z0: -100 }`. Helper `pair(gap, { raisedA = true, raisedB = true, yA = 25, yB = 25 } = {})` returns
`[trackA, trackB]`, each `{ kind: raised ? 'bridge' : 'ground', index, pts, ys, raised, hidden }`. Helper `coveredAt(bed, x, z)`: some triangle of `bed` contains (x, z) in xz; `heightAt(bed, x, z)`: barycentric y of that triangle.

```js
test('bedSurface_raisedPair5_4m_closesTheGap', () => {
  const bed = bedSurface(pair(5.4), () => 19.6, ORIGIN);
  for (const x of [5, 13, 21, 29]) {
    assert.equal(coveredAt(bed, x, 2.7), true, `hole between the tracks at x ${x}`);
    assert.ok(Math.abs(heightAt(bed, x, 2.7) - (25 + TRACK.bedLift)) < 0.01);
  }
});
test('bedSurface_raisedPair8m_keepsTheGap', () => {
  assert.equal(coveredAt(bedSurface(pair(8), () => 19.6, ORIGIN), 20, 4), false);
});
test('bedSurface_raisedBesideGround_gapStaysOpen', () => {
  assert.equal(coveredAt(bedSurface(pair(5.4, { raisedB: false }), () => 19.6, ORIGIN), 20, 2.7), false);
});
test('bedSurface_groundPair5_4m_unchanged', () => {
  assert.equal(coveredAt(bedSurface(pair(5.4, { raisedA: false, raisedB: false }), () => 19.6, ORIGIN), 20, 2.7), false);
});
test('bedSurface_raisedPair_outerEdgeStaysAtBedHalf', () => {
  const bed = bedSurface(pair(5.4), () => 19.6, ORIGIN);
  assert.equal(coveredAt(bed, 20, -(TRACK.bedHalf + 0.3)), false);
  assert.equal(coveredAt(bed, 20, 5.4 + TRACK.bedHalf + 0.3), false);
});
test('bedSurface_raisedPairOnASlope_interpolatesTheSeat', () => {
  const bed = bedSurface(pair(5.4, { yA: 25, yB: 26 }), () => 19.6, ORIGIN);
  assert.ok(Math.abs(heightAt(bed, 20, 2.7) - (25.5 + TRACK.bedLift)) < 0.05);
});
test('bedSurface_threeRaisedTracks_noCellCoveredTwice', () => {
  const [a, b] = pair(5.4);
  const c = { ...b, pts: b.pts.map(([x, z]) => [x, z + 5.4]) };
  const bed = bedSurface([a, b, c], () => 19.6, ORIGIN);
  assert.equal(coveredAt(bed, 20, 2.7), true);
  assert.equal(coveredAt(bed, 20, 8.1), true);
  const perCell = new Map();
  for (const tri of triangles(bed)) {
    const cx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3, cz = (tri[0][2] + tri[1][2] + tri[2][2]) / 3;
    const key = `${Math.floor((cx - ORIGIN.x0) / TRACK.bedCell)},${Math.floor((cz - ORIGIN.z0) / TRACK.bedCell)}`;
    perCell.set(key, (perCell.get(key) || 0) + areaXZ(tri));
  }
  for (const [key, area] of perCell) assert.ok(area <= TRACK.bedCell ** 2 + 1e-6, `cell ${key} covered ${area} m2`);
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `node --test tests/poc-zuerich-rail.test.mjs`
Expected: `raisedPair5_4m_closesTheGap`, `onASlope` and `threeRaisedTracks` (coverage) FAIL; the other three already pass (they pin today's behaviour).

- [ ] **Step 3: Implement in `zuerich-rail.js`**
  - `TRACK.deckJoin: 7` with a comment (m: two raised tracks this close share one deck, #1983).
  - `segmentIndexSteps` (`:650`): record `track`; reach `Math.max(TRACK.bedHalf + 2 * TRACK.bedCell, TRACK.deckJoin)`; `near` fills `hit.track`; add `near2` as in Interfaces (its own reused hit object).
  - `bedSurfaceSteps` (`:765`): `insideAt(x, z)` = `bedHalf - d1`, and where `hit.raised` and `near2` finds one: `max(bedHalf - d1, (deckJoin - d1 - d2) / 2)`. `bedHeight`: in the join (`d1 > bedHalf` or a second raised hit within `deckJoin - d1`), `max(ground, (y1 * d2 + y2 * d1) / (d1 + d2))`; else as today.
  - `bedCellSteps` (`:695`): reach `TRACK.deckJoin / 2` for a raised segment, `bedHalf` otherwise.
  - Fixture test `'the ballast bed is one surface …'` (`tests/poc-zuerich-rail.test.mjs:337`): a vertex may lie up to `TRACK.deckJoin / 2 + 0.05` from a track when it is between two raised tracks; the rest of its assertions stay. This is the spec's intended change, not a test bent to pass.

- [ ] **Step 4: Run to verify they pass**

Run: `node --test tests/poc-zuerich-rail.test.mjs`
Expected: all PASS, including `railTile_bedInsideBox` and `railTile_bedUnionCoversWhole`.

- [ ] **Step 5: Commit** — `fix(poc): Zürich rail bridge tracks close together share one ballast bed (#1983)`

### Task 2: The slab reaches the neighbouring raised track

**Files:** `poc/webgpu-zuerich/js/zuerich-rail.js`, `tests/poc-zuerich-rail.test.mjs`

**Interfaces:**
- Consumes: `TRACK.deckJoin`, the segment index of Task 1.
- Produces: `deckSlabs(tracks, out)` unchanged in signature; each side's offset per point is `max(bedHalf, spacing / 2 + 0.05)` where a raised stretch of another track lies within `deckJoin` on that side, else `bedHalf`.

- [ ] **Step 1: Write the failing tests** (same synthetic `pair`):

```js
test('deckSlabs_raisedPair5_4m_undersideCoversTheMidline', () => {
  const slabs = deckSlabs(pair(5.4));
  assert.equal(coveredAt(slabs, 20, 2.7), true);   // any slab triangle over (20, 2.7), underside included
});
test('deckSlabs_singleRaisedTrack_isBedHalfBothSides', () => {
  const slabs = deckSlabs([pair(5.4)[0]]);
  const zs = []; for (let v = 2; v < slabs.positions.length; v += 3) zs.push(slabs.positions[v]);
  assert.ok(Math.abs(Math.max(...zs) - TRACK.bedHalf) < 1e-3 && Math.abs(Math.min(...zs) + TRACK.bedHalf) < 1e-3);
});
test('deckSlabs_raisedPair8m_keepsTheGap', () => {
  assert.equal(coveredAt(deckSlabs(pair(8)), 20, 4), false);
});
```

- [ ] **Step 2: Run to verify** — `node --test tests/poc-zuerich-rail.test.mjs`; the first FAILS, the others pass.

- [ ] **Step 3: Implement** in `deckSlabs` (`zuerich-rail.js:897`): build one segment index over all raised segments of `tracks`; per run point find the nearest raised segment of another track within `deckJoin` and its side (sign of its offset along the point's unit normal `m` from `offsetPolyline`'s function form, `world.js:104`); pass per-side offsets through `offsetPolyline(run.pts, (s, p, m) => …)`. Fixture test `'a slab carries every raised stretch'` (`:395`): reach `TRACK.deckJoin / 2 + 0.05` instead of `bedHalf + 0.6`.

- [ ] **Step 4: Run** — `node --test tests/poc-zuerich-rail.test.mjs`, all PASS.

- [ ] **Step 5: Commit** — `fix(poc): Zürich rail slabs close the gap between two bridge tracks (#1983)`

### Task 3: "trocken" means no standing water

**Files:** `poc/webgpu-zuerich/js/poc-look.js`, `tests/poc-zuerich-look.test.mjs`

**Interfaces:**
- Produces: `export const DRY_ROAD_WETNESS = 0.08`; `roadWetness(presetWetness, wet)` returns `wet ? Math.max(presetWetness, WET_ROAD_WETNESS) : Math.min(presetWetness, DRY_ROAD_WETNESS)`. `main.js:325` already calls it; no change there.

- [ ] **Step 1: Write the failing tests** in `tests/poc-zuerich-look.test.mjs` (import from `../poc/webgpu-zuerich/js/poc-look.js`):

```js
test('roadWetness_dry_capsEveryPresetAtMidday', () => {
  for (const preset of [0.28, 0.08, 0.55, 0.62]) assert.equal(roadWetness(preset, false), Math.min(preset, 0.08));
});
test('roadWetness_wet_staysAtTheFloor', () => {
  for (const preset of [0.28, 0.08, 0.55, 0.62]) assert.equal(roadWetness(preset, true), 0.9);
});
test('roadWetness_dryAfterWet_capsAgain', () => {
  assert.equal(roadWetness(0.28, false), 0.08);   // Golden Hour, Shift+R twice
});
```

- [ ] **Step 2: Run** — `node --test tests/poc-zuerich-look.test.mjs`; `dry_caps` and `dryAfterWet` FAIL.
- [ ] **Step 3: Implement** as in Interfaces; extend the file's header comment with one line on #1983.
- [ ] **Step 4: Run** — PASS; also `node --test tests/poc-look.test.mjs` (New York copy) stays green.
- [ ] **Step 5: Commit** — `fix(poc): Zürich roads stay dry when the HUD says trocken (#1983)`

### Task 4: The tunnel floor never gets wet

**Files:** `poc/webgpu-zuerich/js/zuerich-materials.js`, `poc/webgpu-zuerich/js/zuerich-tunnel-mesh.js`, `tests/poc-zuerich-tunnel-mesh.test.mjs`

**Interfaces:**
- Produces: `roadWetMasks(field, drainage = 0.0, wetness = cityUniforms.uRoadWetness)`; `createRoadSurfaceMaterial(wetness = cityUniforms.uRoadWetness)`; new export `createTunnelFloorMaterial()` = `createRoadSurfaceMaterial(float(0))`. `zuerich-tunnel-mesh.js` exports `PARTS`; its `tunnel-floor` part calls `materials.get('tunnel/floor', 'detail', () => city.createTunnelFloorMaterial())`.

- [ ] **Step 1: Write the failing test**

```js
test('tunnelParts_floor_usesTheShelteredFloorMaterial', () => {
  const keys = [];
  const materials = { get: (key) => { keys.push(key); return {}; } };
  PARTS.find((part) => part.name === 'tunnel-floor').material(materials, {});
  assert.deepEqual(keys, ['tunnel/floor']);
});
```

- [ ] **Step 2: Run** — `node --test tests/poc-zuerich-tunnel-mesh.test.mjs`; FAILS (`PARTS` not exported).
- [ ] **Step 3: Implement**: thread `wetness` through `roadWetMasks` (`zuerich-materials.js:116`) and `createRoadSurfaceMaterial` (`:129`, every `cityUniforms.uRoadWetness` read inside it uses the parameter); add and export `createTunnelFloorMaterial`; export `PARTS` and change the floor part (`zuerich-tunnel-mesh.js:231`). Other callers of `createRoadSurfaceMaterial` (`zuerich-roads.js:135`) stay unchanged.
- [ ] **Step 4: Run** — `node --test tests/*.test.mjs`, all PASS.
- [ ] **Step 5: Commit** — `fix(poc): Zürich tunnel floor has no puddles (#1983)`

### Task 5: Browser check and changelog

**Files:** `tests/test_poc_webgpu_zuerich.py`, `poc/webgpu-zuerich/CHANGELOG.md`

- [ ] **Step 1: Add the test** after `test_look_keys_switch_time_and_wetness`:

```python
def test_dry_roads_have_no_standing_water_at_golden_hour(poc_page):
    # #1983: "trocken" caps the preset's wetness at Mittag's 0.08 (no puddles); Shift+R still makes it 0.9
    errors = watch_console_errors(poc_page)
    open_rendered_page(poc_page)
    state = poc_page.evaluate("window.__poc.state()")
    assert state["time"] == "golden" and state["wet"] is False and state["roadWetness"] == 0.08
    poc_page.keyboard.press("Shift+KeyR")
    assert poc_page.evaluate("window.__poc.state().roadWetness") == 0.9
    poc_page.keyboard.press("Shift+KeyR")
    assert poc_page.evaluate("window.__poc.state().roadWetness") == 0.08
    assert errors == []
```

- [ ] **Step 2: Changelog** under `[Unreleased]` → `### Fixed` (create the heading if missing):

```markdown
- `<TZ=Europe/Zurich date '+%F %H:%M'>` Auf der **Bahnbrücke über die Tunnelstrasse** liegen keine **blauen Splitter** mehr zwischen den Gleisen, und der **Tunnelboden** und die Strassen bei **trocken** haben keine spiegelnden **Pfützen** mehr.
  - en: No more **blue slivers** between the tracks of the **rail bridge over Tunnelstrasse**, and the **tunnel floor** and the roads set to **dry** no longer show mirror-like **puddles**.
```

- [ ] **Step 3: Commit and push the branch**, then run in the foreground on the GPU browser:

Run: `python3 -m pytest tests/test_poc_webgpu_zuerich.py -k "dry_roads_have_no_standing_water or look_keys_switch_time_and_wetness or car_drives_through_ulmbergtunnel" -q`
Expected: 3 passed.

### Task 6: Look check by hand on the GPU browser

**Files:** none (verification only)

- [ ] With `__poc.lookFrom` (Golden Hour and Mittag): eye `{x:-1000, y:34, z:390}` → target `{x:-1010.6, y:22, z:398.4}` shows one continuous ballast bed between the two tracks, no blue triangles; eye `{x:-990, y:21.2, z:429}` → target `{x:-972, y:19.8, z:447}` shows no puddle on the tunnel floor. Attach both screenshots to the PR description; the PNGs are not committed.
