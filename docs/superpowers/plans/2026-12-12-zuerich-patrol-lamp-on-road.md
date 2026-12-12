# Zürich patrol: street lamps on the road (#1870) Implementation Plan

Spec: `docs/superpowers/specs/2026-12-12-zuerich-patrol-lamp-on-road-design.md`. Read it first (measured counts, assumptions A1-A6).

**Do not dispatch together with #1941** (it also edits `zuerich-patrol-checks.js`, `tests/poc-zuerich-patrol-checks.test.mjs`, `zuerich-patrol.js`). Keep the lamp kind in its own function and its own `KIND_LABELS` / `THRESHOLDS` lines so a merge is mechanical. Related: #1903 (real lamp positions) - do not change `lampSpots` placement here.

Rules: TDD (failing test first, never edit a test to go green), no dry runs, no Playwright except Task 4, foreground only. Node tests: `node --test tests/poc-zuerich-patrol-checks.test.mjs`, then `node --test tests/` at the end.

### Task 1: lampRoads and LAMP_SPACING into the pure geom module

**Files:** `poc/webgpu-zuerich/js/zuerich-geom.js`, `poc/webgpu-zuerich/js/zuerich-roads.js`

- Move `LAMP_OFFSET_ROOM` and `lampRoads(roads, bridges)` (`zuerich-roads.js:117-125`) and export `LAMP_SPACING = 30` (`zuerich-roads.js:16`) into `zuerich-geom.js`; `zuerich-roads.js` imports them. No behaviour change: the page draws the same lamps. The existing node suite must stay green.

### Task 2: checkLamp (pure)

**Files:** `poc/webgpu-zuerich/js/zuerich-patrol-checks.js`, `tests/poc-zuerich-patrol-checks.test.mjs`

- Add `lamp: 0.3` to `THRESHOLDS` (comment: post foot radius 0.13 m, #1870) and `lamp: 'Laterne auf der Strasse'` to `KIND_LABELS` right after `tunnelRoad`.
- `export function checkLamp(spot, roads)`: for each road not `road.bridge` and not in `UNDRIVABLE` (`road.cls`), depth = `Math.max(road.w || 4, 2.5) / 2 - distance(spot, road.pts polyline)` (point-to-segment distance helper, local to the file). Worst road wins; null when worst <= `THRESHOLDS.lamp`. Finding `{ kind: 'lamp', id: 'lamp:' + x.toFixed(1) + ',' + z.toFixed(1), x, z, value: depth, text }`, text `Laterne ${m1(depth)} m auf der Fahrbahn` plus ` (${road.n})` when the road has a name.
- Tests (write first, hand-made roads): lamp 4.7 m from the centre line of a 7 m road (own offset) -> null; the same lamp with a second 8 m road crossing at that point -> finding with value about 4 - distance; lamp on a footway only -> null; lamp 0.2 m inside the edge -> null, 0.5 m -> finding; road with no `w` uses 4 m; two overlapping roads -> the deeper one is reported; `road.bridge` road ignored; name appears in the text. One fixture test: `lampSpots(lampRoads(world.roads, bridges), LAMP_SPACING)` over `tests/fixtures/poc-zuerich/world.json` (as the other tests load it) gives more than 500 findings with `roadsNear` from `viewFromSlice`, and each lamp id is unique. State the measured count in the PR (spec: 747 at 0.3 m).

### Task 3: scan entries in scanEntriesSteps

**Files:** `poc/webgpu-zuerich/js/zuerich-patrol-checks.js`, `tests/poc-zuerich-patrol-checks.test.mjs`

- In `scanEntriesSteps` (`zuerich-patrol-checks.js:534`), after the `rail` stage add a `lamps` stage: `lampSpots(lampRoads(data.roads, view.bridges), LAMP_SPACING)`; one entry per spot `{ x, z, check: () => [checkLamp(spot, view.roadsNear(spot.x, spot.z, 12))] }`, `count()` per spot, `yield flush('lamps')` at the end. Import `lampSpots`, `lampRoads`, `LAMP_SPACING` from `zuerich-geom.js`. Entries still go through `whereDetailed`.
- Tests: `scanEntriesForTile` on a fixture tile (as the existing tests do) returns the old entries unchanged plus lamp entries; running the lamp entries' checks on a hand-made tile with a crossing road gives the expected finding; a tile with only a bridge road gives no lamp finding. If an existing test counts all entries or all findings over the fixture, update only that count and say why in the PR.
- Run the full node suite: `node --test tests/`. Fix nothing outside this scope.

### Task 4: one browser check (GPU browser)

**Files:** `tests/test_poc_webgpu_zuerich.py`

- One test `test_patrol_has_lamp_counter`: open the page via the GPU browser (`PW_CDP_ENDPOINT`, never SwiftShader), start `__poc.patrol` over the slice as the existing patrol tests do, assert the panel has `.patrol-count[data-kind=lamp]` with the label `Laterne auf der Strasse` and (after the walk) a count > 0. Commit and push the branch before running; run only this test, foreground, generous timeout.

### Task 5: changelog

**Files:** `poc/webgpu-zuerich/CHANGELOG.md`

Under `[Unreleased]` / `### Added` (create the heading if missing), newest first, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`:

```
- `<ts>` Die **Patrouille** meldet jetzt **Laternen, die auf der Strasse stehen**.
  - en: The **patrol** now reports **street lamps that stand on the road**.
```

Finish: PR title `feat(poc): Zürich patrol flags street lamps standing on the road (#1870)`, body `Closes #1870`; report the measured finding count and the worst crossing road classes, and file a follow-up issue `fix(poc): Zürich street lamps must not land on a road ribbon` (with #1903 noted) - do not fix placement here.
