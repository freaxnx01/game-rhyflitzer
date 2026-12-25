# Zürich storey datum (#1576) Implementation Plan

> Spec: `docs/superpowers/specs/2026-12-24-zuerich-storey-datum-design.md`. TDD with node tests: `node --test tests/<file>`.
> No browser run needed; the pure functions and the patrol check carry the proof.

### Task 1: streetEdge and streetDatum as pure functions

**Files:** `poc/webgpu-zuerich/js/zuerich-building-facts.js`, `poc/webgpu-zuerich/js/zuerich-buildings.js`, `tests/poc-zuerich-building-facts.test.mjs`

1. Move `pointToSegment`, `distanceToStreet`, `streetEdge` and the `PHOTO_MIN_WALL = 3` constant from `zuerich-buildings.js` (lines 14-16, 108-142) into `zuerich-building-facts.js`; export `streetEdge`. In `zuerich-buildings.js` import it; delete the originals. Behaviour unchanged.
2. Write failing tests first in `tests/poc-zuerich-building-facts.test.mjs`, with `ring = [[0,0],[10,0],[10,10],[0,10]]` and the sloping ground `ground = (x, z) => 10 - z * 0.3` (centre z = 5 gives `base` 8.5):
   - `streetDatum_streetWallLowerThanCentre_isTheLowestGroundAlongThatWall`: street piece along `z = 15` (north wall, ground 7.0): expect datum 7.0.
   - `streetDatum_streetWallHigherThanCentre_isTheCentreHeight`: street at the high side: expect `base`.
   - `streetDatum_noStreetPieces_isTheCentreHeight`.
   - `streetDatum_neverBelowTheLowestGroundUnderTheFootprint`.
   - `streetEdge_nearestWallMiddle_andShortWallsSkipped` (moved behaviour: edge index nearest the street, edges under 3 m skipped, -1 for no pieces).
3. Implement `export function streetDatum({ ring, base, streetPieces, ground })`: `edge = streetEdge(ring, streetPieces)`; if `edge < 0` return `base`; sample `ground` along that edge only (reuse `footprintSamples` on the two-point edge with the default 4 m step plus the end vertex); `lo = min(samples)`; return `Math.max(groundRange(ring, ground).lo, Math.min(base, lo))`.
4. Run `node --test tests/poc-zuerich-building-facts.test.mjs` and `tests/poc-zuerich-facade-rules.test.mjs`; all green.

### Task 2: use the datum for the storey grid and the photo wall

**Files:** `poc/webgpu-zuerich/js/zuerich-buildings.js`, `tests/poc-zuerich-building-facts.test.mjs`

1. Add a real-data test `streetDatum_282514039_lowerThanCentreBy4m` and `streetDatum_75732015_lowerThanCentreBy1_8m` next to the existing world-based tests (load `world.json` and the terrain like `tests/poc-zuerich-patrol-checks.test.mjs:18-30`, build street pieces from `slice.roads` with `!bridge && layer === 0`). Expect `base - datum` to be within 0.3 m of 4.2 and 1.8. Run it red first (function exists from Task 1 but check the numbers; if the lowest-along-edge value differs by more than the tolerance, record the measured value in the test and say so in the PR).
2. In `buildBuildings` (`zuerich-buildings.js` ~line 185-230) build `datumPieces = slice.roads.filter(r => !r.bridge && r.layer === 0).map(r => r.pts)` once, compute `const datum = streetDatum({ ring, base, streetPieces: datumPieces, ground: (x, z) => heightAt(terrain, x, z) })` per house, pass `datum` instead of `base` as the 5th argument (`ground`) of both `wallGeometry` calls (lines 215 and 219), and use `base: datum + band.offset` for `photoWalls`. Leave `eaves = base + height`, `foot`, and `roofOf` untouched.
3. Run all `node --test tests/poc-zuerich-*.test.mjs`; green.

### Task 3: patrol check `streetGap` and README row

**Files:** `poc/webgpu-zuerich/js/zuerich-patrol-checks.js`, `poc/webgpu-zuerich/js/zuerich-patrol.js`, `tests/poc-zuerich-patrol-checks.test.mjs`, `poc/webgpu-zuerich/README.md`

1. Failing tests in `tests/poc-zuerich-patrol-checks.test.mjs` (add `streetPieces` to `world3`, built from `slice.roads` with `!bridge && layer === 0`). Export `streetGap(building, { ground, mesh, streetPieces }, origin)` returning a finding or null, where `origin` is the grid origin height. Test `streetGap_282514039_centreOriginHangsOverTheStreet` passes the old origin (ground at the ring centre) and expects a finding with `value > 3.5`; the same for 75732015 with `value > 1.3`; `streetGap_streetDatumOrigin_isClean` passes `streetDatum(...)` for both and expects null. If the 8 m mesh leaves more than 0.5 m with the datum, report the measured value instead of loosening the test silently.
2. Add `streetGap: 0.5` to `THRESHOLDS` and `streetGap: 'Erdgeschoss über der Strasse'` to `KIND_LABELS` (`zuerich-patrol-checks.js:12-33`; panel counter order follows the label order, put it after `buried`).
3. `streetGap` finds the lowest `mesh` sample along the `streetEdge` wall and returns a `streetGap` finding when `origin - lowest > THRESHOLDS.streetGap` (text `Erdgeschoss ${m1(value)} m über der Strasse`, x/z at the lowest sample). `checkBuilding` takes `streetPieces` in its second argument, computes `datum = streetDatum(...)` and appends `streetGap(building, world, datum)`. Change the `buried` reference from the centre `base` to `datum`. Re-run the existing `checkBuilding_*` tests (they pass `world3`; add `streetPieces` to `world3` in the test file); fix any that change only after reading why, never by loosening thresholds.
4. In `zuerich-patrol.js:30` pass the same datum street pieces (`slice.roads` with `!bridge && layer === 0`) into `checkBuilding`.
5. README `## Patrol` table (`poc/webgpu-zuerich/README.md` ~line 91): add row `| Erdgeschoss über der Strasse | the street datum (storey grid origin) over the lowest drawn ground along the street wall | 0.5 m |` and change the "Gelände an der Fassade" measured text from "(centre)" to "(street datum)".
6. Run all `node --test tests/poc-zuerich-*.test.mjs`; green. CHANGELOG `[Unreleased]` entry in the repo's hand-written style with a Zurich-local timestamp (`TZ=Europe/Zurich date '+%F %H:%M'`): the ground storey of a house on a slope now starts at the pavement.
