# Future Rhine crossings (#1686) Implementation Plan

**Goal:** future mode only: road bridge Sisseln (A), bus/bike/foot bridge Stein–Bad Säckingen (B); today unchanged.

**Architecture:** pure data + deck maths in a new `rheinquerung.js`; decks reuse the pontoon deck shape so `pontoonHit` / `pontoonSurfaceAt` drive them; `onBridge` reads them only while `FUTURE.on`. Meshes in `FUTURE.group`, colliders under `FUTURE_COLLECT`. No terrain edits.

**Spec:** `docs/superpowers/specs/2026-12-10-future-rhine-crossings-design.md` (positions, sources, probe numbers).

**Global constraints**
- Buildless; ES modules; no new packages. `node --test tests/*.test.mjs` for unit tests.
- Playwright: run only the affected files (`tests/test_future_rhine_crossings.py`, `tests/test_future_mode.py`, `tests/test_cablecar.py`), in the foreground. Commit + push before running them.
- Positions are approximate (schematic Zielbild); keep the spec's numbers.
- Do not touch `ROADS`, `OSM_BRIDGES`, terrain or embankment code.

---

## Phase A — module, hook and the Sisseln road bridge

### Task 1: `rheinquerung.js` (pure)

**Files:** create `rheinquerung.js`, `tests/rheinquerung.test.mjs`.

**Interfaces:**
```js
export const CROSSING_CFG = { maxGrade: 0.06, minRamp: 6, pierStep: 45, wallStep: 20, treeClear: 4 };
export const CROSSINGS = [
  { id: 'sisseln', busOnly: false, hw: 4.5, clear: 8, board: 'crossingBoardA',
    approaches: [[[1360, -152], [1352, -300]], [[1352, -700], [1356, -873]]],
    a: [1352, -300], b: [1352, -700] },
  { id: 'stein', busOnly: true, hw: 3.5, clear: 6, board: 'crossingBoardB',
    approaches: [[[-842, -312], [-858, -480]]],
    a: [-858, -480], b: [-904, -808] },
];
// env = { ground(x, z), water(x, z) -> level or null }
export function crossingDeck(c, env, cfg = CROSSING_CFG) // -> pontoon-shaped deck
export function crossingCorridor(c, x, z, pad = 0)       // true within hw + pad of the deck line or any approach
export function pierStations(d, cfg = CROSSING_CFG)      // t values, every pierStep, not within 10 m of an end
```
`crossingDeck`: `len, ux, uz` from a→b; `hNear = ground(a)`, `hFar = ground(b)`; `wl = water(mid)` (fall back to `min(hNear, hFar)`); `deckH = max(hNear, hFar, wl + c.clear)`; `rampNear = max(minRamp, (deckH - hNear) / maxGrade)`, `rampFar` likewise, both clamped so `rampNear + rampFar <= len` (if not, scale both down proportionally); `nBays = ceil(len / 6)`, `built: 1`, `dir: 0`, `hw: c.hw`, `id: c.id`.

**Steps**
- [ ] Write the failing tests:
```js
import { test } from 'node:test'; import assert from 'node:assert/strict';
import { CROSSINGS, crossingDeck, crossingCorridor, pierStations } from '../rheinquerung.js';
import { pontoonHit, pontoonSurfaceAt } from '../pontoon.js';
const flat = { ground: (x, z) => (z > -400 ? 5 : 11), water: () => 5.5 };
test('crossingDeck_flatBanks_deckClearsWaterAndRampsWithinGrade', () => {
  const d = crossingDeck(CROSSINGS[0], flat);
  assert.equal(d.deckH, 13.5); assert.equal(d.hNear, 5); assert.equal(d.hFar, 11);
  assert.ok((d.deckH - d.hNear) / d.rampNear <= 0.0601 && (d.deckH - d.hFar) / d.rampFar <= 0.0601);
  assert.ok(Math.abs(pontoonSurfaceAt(d, 0) - 5) < 1e-9 && Math.abs(pontoonSurfaceAt(d, d.len) - 11) < 1e-9);
});
test('crossingDeck_pontoonHit_onDeckYesBesideNo', () => {
  const d = crossingDeck(CROSSINGS[0], flat);
  assert.ok(pontoonHit(d, 1352, -500)); assert.equal(pontoonHit(d, 1352 + 10, -500), null);
});
test('crossingDeck_shortSpan_rampsScaledToFit', () => {
  const d = crossingDeck({ ...CROSSINGS[1], a: [0, 0], b: [0, -100] }, { ground: () => 0, water: () => 0 });
  assert.ok(d.rampNear + d.rampFar <= d.len + 1e-9);
});
test('crossingCorridor_approachAndDeck_inside_farAway_outside', () => {
  assert.ok(crossingCorridor(CROSSINGS[0], 1356, -200)); assert.ok(crossingCorridor(CROSSINGS[1], -880, -650));
  assert.ok(!crossingCorridor(CROSSINGS[0], 1400, -500));
});
test('pierStations_keepAwayFromEnds', () => {
  const d = crossingDeck(CROSSINGS[0], flat); const s = pierStations(d);
  assert.ok(s.length >= 7 && s.every((t) => t >= 10 && t <= d.len - 10));
});
test('CROSSINGS_againstWorld_clearOfBuildingsAndEndsOnRoads', async () => {
  const { readFile } = await import('node:fs/promises');
  const w = JSON.parse(await readFile(new URL('../data/world_hochrhein.json', import.meta.url)));
  // each approach/deck line >= 8 m from every building ring vertex; outer ends <= 5 m from a non-bridge road
});
```
Fill in the last test (point-segment helper); it must pass with the spec's numbers.
- [ ] Run `node --test tests/rheinquerung.test.mjs` → fails (module missing).
- [ ] Implement `rheinquerung.js` (header: sources, "positions approximate").
- [ ] Run the full `node --test tests/*.test.mjs` → green. Commit `feat(future): pure data and decks for the planned Rhine crossings (#1686)`.

### Task 2: surface hook in `onBridge`

**Files:** `game.js`.
- [ ] Add `decks: []` to `FUTURE` (`game.js:~1169`). `onBridge` runs during world build, so `FUTURE` must be declared before the first call (check order; it is declared next to `ERA`).
- [ ] In `onBridge` (`game.js:~509`) after the pontoon loop: `if (FUTURE.on) for (const d of FUTURE.decks) { const h = pontoonHit(d, x, z, y); if (h) return { ...h, future: true }; }`
- [ ] In `futureBuild(tour)` call a new `futureCrossings()` (Task 3) after `futureCableCar()`; it fills `FUTURE.decks` with `crossingDeck(c, { ground: terrainH, water: (x, z) => WATER ? WATER.levelAt(x, z) : null })`.
- [ ] `window.__mm.futureCrossings = () => FUTURE.decks.map((d) => ({ id: d.id, a: d.a, b: d.b, len: d.len, deckH: d.deckH, hNear: d.hNear, hFar: d.hFar, on: FUTURE.on }))` next to `__mm.future`.

### Task 3: the Sisseln bridge model and colliders

**Files:** `game.js` (new `futureCrossings()` near `futureCableCar`).
- [ ] Under `FUTURE_COLLECT = true`: for each crossing, `hf = (x, z) => pontoonSurfaceAt(d, pontoonLocal(d, x, z)[0])`; deck `strip([d.a, d.b], d.hw * 2, 0.06, 'road', col('#4a4d52'), 8, hf)` (asphalt), girder `strip(..., d.hw * 2 + 1.4, -1.2, 'stone', col('#b9b6ae'), 4, hf)`, parapet strips at ±(hw + 0.4) as `heroBridge` does; round piers (`CylinderGeometry(1.6, 1.8, …)`) at `pierStations(d)` from the deck underside down to `hf − 30` (under the bed); approaches with `ribbon(pts, c.hw, 0.05, 'road', col('#4a4d52'), 8, true)`.
- [ ] Parapet colliders: per `wallStep` piece and side, `pushOBB({ x, z, hw: 0.2, hd: piece/2, c, s, h: 2, bridge: true, y0: minSurfaceOfPiece - 0.5 })`.
- [ ] `FUTURE_COLLECT = false` afterwards. B's board and strings come in Task 6.

### Task 4: trees and forest walls in the corridor

**Files:** `game.js` (tree placement `~2950` and the OSM woods fill after it; `collide` `~6294`; `footBlocks` `~5554`).
- [ ] Where a tree (scatter or OSM wood) is accepted, if `TOUR_DEF && CROSSINGS.some((c) => crossingCorridor(c, x, z, CROSSING_CFG.treeClear))` push it to a new `PRESENT_TREES` list instead of the tile lists.
- [ ] Build `PRESENT_TREES` with `speciesMeshes(PRESENT_TREES, TREE_GEO.single, …)` into one group; add it to `scene` and `FUTURE.present`. Their colliders: `const o = treeCollider(...); o.presentTree = true; addSolid(o)`; keep them in `FUTURE.presentSolids`.
- [ ] `setFuture`: `for (const o of FUTURE.presentSolids) o.off = want;`
- [ ] Forest-edge walls: in `collide` and `footBlocks`, skip `o.forest` walls when `FUTURE.on && FUTURE_CORRIDOR(x, z)` (`CROSSINGS.some((c) => crossingCorridor(c, x, z, 2))`), mirroring the `pontoonCorridor` exemption.

### Task 5: board, strings, About

**Files:** `game.js` (`futureBoard`), `strings.js`, `CHANGELOG.md`.
- [ ] `futureBoard(b, key = 'boardText')`: use `tr(key)`; set `FUTURE.board` only for the default key.
- [ ] A's board 12 m east of the south approach start, facing the road: `futureBoard({ x: 1374, z: -170, rot: … }, 'crossingBoardA')`.
- [ ] `strings.js` EN + DE:
  - `crossingBoardA`: EN "Rhine bridge Sisseln – planned (cantonal structure plan). Position approximate." / DE "Rheinbrücke Sisseln – geplant (kantonaler Richtplan). Lage geschätzt."
  - `crossingBoardB`: EN "Rhine crossing Stein–Bad Säckingen – buses, bikes, pedestrians only. Planned, position approximate." / DE "Rheinquerung Stein–Bad Säckingen – nur Bus, Velo, Fussgänger. Geplant, Lage geschätzt."
  - Append to `creditFutureMore` EN: " Rhine crossings: positions read off the „Zielbild Mobilität“ (Regionaler Sachplan Sisslerfeld 2024) in the same report; no alignment is published yet, so both are approximate." DE: " Rheinquerungen: Lage aus dem „Zielbild Mobilität“ (Regionaler Sachplan Sisslerfeld 2024) im selben Bericht; eine Linienführung ist noch nicht publiziert, beide sind geschätzt."
- [ ] CHANGELOG `[Unreleased]` entry (player-facing).

### Task 6 (Phase B): Stein–Bad Säckingen crossing

- [ ] Activate the `stein` entry; its board at the south approach start (≈ (-830, -318)) with `crossingBoardB`; a "Fahrverbot"-style no-car sign beside it is decoration only, no collider across the lane.

### Task 7: Playwright check

**Files:** create `tests/test_future_rhine_crossings.py`; add `"rheinquerung.js": ["test_future_rhine_crossings.py"]` to `tests/test-map.json`.
- [ ] Test `test_crossings_exist_only_in_the_future_and_carry_the_car`: load, `__mm.setFuture(false)`; for each deck middle assert `__mm.ground(x, z, 1e4)` is at bed level; `setFuture(true)` → ground there equals `deckH` ± 0.1; teleport the car onto A's south approach facing north, drive (hold ArrowUp) ~25 s, assert the car's z passed -700 and its y never dropped below `deckH - 1` while between the water edges (z -435..-647); `setFuture(false)` → ground back to bed level.
- [ ] Test `test_today_world_has_no_crossing_colliders`: with the future off, no solid within 1 m of A's parapet line is `!off`.
- [ ] Run the three affected Playwright files in the foreground. Then one oblique render per crossing and a scan of `__mm.ground` along each deck (no step > 0.3 m at the ends).
