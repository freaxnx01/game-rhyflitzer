# Zürich cutting wall stops at a house at full height: implementation plan (#2707)

**Goal:** a cutting run that ends against a house keeps its own top on the end sample, so `wallEndJump:-97.6,-229.2`
(Oetenbachgasse at the Urania helix) and the other house dead ends stop dropping a storey in 2 m.

**Spec:** `docs/superpowers/specs/2026-12-26-zuerich-cutting-end-at-house-design.md`

**Global constraints**
- Only `cuttingsOnSide` in `poc/webgpu-zuerich/js/zuerich-cuttings.js` changes behaviour. No coordinates or ids in code.
- Do not change any existing test. Road ends, side-road ends and tube ends stay plain.
- Bakes run under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`.
- Hochrhein code untouched.

### Task 1: failing unit test for a house dead end

**Files:** `tests/poc-zuerich-cuttings.test.mjs`

Add after `buildCuttings_buildingAtKerb_dropsItsSamples`:

```js
// #2684 split: a run that stops against a house keeps its top to the house -- the house carries the wall on.
test('buildCuttings_deadEndAtAHouse_keepsItsTopToTheHouse', () => {
  const ring = [[60, 5.6], [80, 5.6], [80, 20], [60, 20]];   // footprint at the side-1 wall line (5.5 m)
  const housed = sideOf(buildCuttings({ roads: ROADS, buildings: [{ ring }], heightAt: SEVEN }), 1);
  const before = housed.find((c) => c.pts.at(-1)[0] < 60);
  assert.ok(before, JSON.stringify(housed.map((c) => [c.id, spanOf(c)])));
  assert.equal(before.free[1], false, 'the end against the house is dead');
  const [, , floor, top] = before.pts.at(-1);
  assert.ok(top - floor > 6.5, `end sample top ${top} over floor ${floor}: the wall reaches the house at full height`);
  // the road's own ends (nothing runs on) stay plain, as buildCuttings_roadInSevenMetreTrench pins
  assert.ok(Math.abs(before.pts[0][3] - before.pts[0][2]) < 0.05);
});
```

Run: `node --test tests/poc-zuerich-cuttings.test.mjs` → the new test fails (end top = floor).

### Task 2: keep the top at a house edge

**Files:** `poc/webgpu-zuerich/js/zuerich-cuttings.js`

In `cuttingsOnSide`:
1. Next to `dropped`, compute `const byHouse = pts.map((_, k) => atAHouse(houses, wall[k]));` and reuse it inside
   `dropped` (no second call).
2. In the run mapping, an edge sample takes the ground only when it is not followed (at `to`) / preceded (at `from`) by
   a house-dropped sample:
   ```js
   const houseEnd = (i) => (i === to && to === end && byHouse[end + 1]) || (i === from && from === start && byHouse[start - 1]);
   const edge = (i === from || i === to) && !houseEnd(i);
   ```
3. Update the comment above `reach` to say a dead end against a house keeps its top.

Run: `node --test tests/poc-zuerich-cuttings.test.mjs` → all green, the new test included.

### Task 3: re-bake and measure

**Files:** `poc/webgpu-zuerich/data/cuttings.json`

1. `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 node poc/webgpu-zuerich/tools/cuttings.mjs`
2. Measure in a scratch script (not committed): over every cutting end with `free[end] === false`,
   `checkWallEndJump(cutting, end, view.heightAt)` with the frame loaded as `tests/poc-zuerich-road-bed-data.test.mjs`
   `frameWith` does. Expect no finding at `-97.6,-229.2` and a total ≤ 33 (37 before).
3. Re-bake the road bed only if its stale-bake test turns red:
   `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 node poc/webgpu-zuerich/tools/road-bed.mjs`
   (expected unchanged: it reads only floors, widths and sides).

### Task 4: full Zürich node suite

**Files:** none (verification only)

`node --test tests/poc-zuerich-*.test.mjs` green, in particular `roadBedJson_isTheRebuildFromTheCommittedTiles` and the
cuttings data tests, with no test edited.

### Task 5: CHANGELOG and README

**Files:** `poc/webgpu-zuerich/CHANGELOG.md`, `poc/webgpu-zuerich/README.md`

- CHANGELOG `[Unreleased]` (timestamp `TZ=Europe/Zurich date '+%F %H:%M'`): a retaining wall that runs into a house now
  reaches it at full height instead of dropping to the ground right in front of it.
- README Patrol table, row **Mauerende springt**: add "(proposed: name what stopped the run - house, road, tube or road
  end)".

Patrol check: `wallEndJump` covers this root cause; the refinement above is the proposed addition.
