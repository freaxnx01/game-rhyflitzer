# Zürich cutting ends fade into the ground everywhere - Implementation Plan (#2404)

**Goal:** the run-in of PR#2387 applies to every cutting's free ends, dead ends stay plain, and a patrol check keeps cutting
ends from stepping. Spec: `docs/superpowers/specs/2026-12-22-zuerich-cutting-ends-design.md`.

**Prerequisite - do not start before PR#2387 is merged.** This plan edits PR#2387's code (`CUTTING.runIn`, `CUTTING.runInCuttings`,
`fadeIn`, the `grounds` array in `cuttingsOnSide`, `buildCuttings({ runInCuttings })`), which is not on main before that. Rebase
first, then check `grep -n "fadeIn\|runInCuttings" poc/webgpu-zuerich/js/zuerich-cuttings.js` finds them.

**Global constraints:** no edits to `poc/webgpu-zuerich/js/main.js` (#2419 edits it). Tests first, never bend a test to green. Run
node tests for the touched files only, plus `tests/poc-zuerich-milchbuck-cutting.test.mjs`. Memory-heavy node runs under
`systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`. Screenshots only on the GPU browser (`PW_CDP_ENDPOINT`), never
SwiftShader; if it is unreachable stop and say so. German CHANGELOG entry, hand-written, timestamped
(`TZ=Europe/Zurich date '+%F %H:%M'`).

## Task 1 - Patrol check `cuttingEnd` (red first)

**Files:** `poc/webgpu-zuerich/js/zuerich-patrol-checks.js`, `tests/poc-zuerich-patrol-checks.test.mjs`

- Add `THRESHOLDS.cuttingEnd: 1.0` (m of bench top over ground per m, along the first `CUTTING_END_WINDOW = 12` m of a free end).
- Add `export function checkCuttingEnd(cutting, end, ground)` -> finding or null. `end` is 0 or 1; samples run from that end
  inward (`cutting.pts`, `[x, z, floor, top]`). The end is **free** when its end sample's `top - ground(wallPoint)` is at most
  0.3 m (the bake sets the end top to the ground there); a dead end is skipped (null). Rise at a sample = `top - ground`
  at `wallPoint(cutting, k)` (import from `zuerich-cuttings.js`); take the steepest `|rise[k+1] - rise[k]| / sample` inside the
  window. Finding `{ kind: 'cuttingEnd', id: 'cuttingEnd:<x>,<z>' (1 decimal, the end sample), x, z, value: slope, text }`
  with `text` German, e.g. `Einschnitt endet mit Stufe: 3.5 m pro m, 7.0 m Wand auf 2 m`.
- Add `KIND_LABELS.cuttingEnd = 'Einschnitt endet mit Stufe'` as the **last** entry (a test checks `tunnelRoad`, `lamp` stay adjacent).
- In `scanEntriesSteps` add a `'cuttings'` stage after `lamps`: for each `view.cuttings.cuttings` whose middle sample lies in `box`
  (`insideBox`), push two entries `{ x, z, check: () => [checkCuttingEnd(cutting, end, ground)] }`, one per end, at the end sample.
  `count()` per cutting, `yield flush('cuttings')` at the end. `view.cuttings` exists for the page's world and for `viewFromSlice`
  (empty index -> no entries).
- Tests: a trench fixture (reuse `TRENCH`/`SEVEN` helpers of `tests/poc-zuerich-cuttings.test.mjs` style: `buildCuttings` with a
  7 m trench, `runInCuttings: []`) -> plain free end gives a finding with value near 3.5; the same with `runInCuttings` listing it
  -> null (red until Task 2); a dead end (tunnel stub next to the end, like `buildCuttings_tunnelSamples_skipped`) -> null;
  `KIND_LABELS` order test; `scanEntriesSteps` yields a `cuttings` stage and entries carry one `check`.
- Measure and write into the commit message: the number of findings the check gives over all 470 baked cuttings on PR#2387's data
  (main's committed `data/cuttings.json`). Expected: most free ends (about 700 ends).

## Task 2 - The run-in at every free end

**Files:** `poc/webgpu-zuerich/js/zuerich-cuttings.js`, `tests/poc-zuerich-cuttings.test.mjs`

- `cuttingsOnSide`: return `free: [from < start, to > end]` next to `grounds` (both stay out of the baked output as today).
- `CUTTING`: add `runInSkip: Object.freeze([])` (ids kept plain); keep `runIn: 12`. Rename the comment of `runInCuttings`: "cuttings
  whose dead ends fade as well (the Wasserwerkstrasse one, #2123)".
- `fadeIn(cutting)`: per end `e` the fade is on when `cutting.free[e]` or the id is in `runInCuttings`; off when the id is in
  `runInSkip`. Distance per end `D = min(CUTTING.runIn, length / (both ends fade ? 2 : 1))`, `length = (n - 1) * CUTTING.sample`.
  Per sample `f = min(1, min over fading ends of (distance to that end) / D)`; `faded = max(floor, ground + (top - ground) * f)`
  (same form as PR#2387's, so the listed cutting's bytes stay equal when `D = 12`).
- `buildCuttings`: call `fadeIn` for every cutting (it returns at once when no end fades); keep the `runInCuttings` parameter.
- Tests: rewrite `buildCuttings_runInList_onlyListedCuttingsFadeIn` (its premise changes on purpose) as: free ends fade, a dead end
  (tunnel stub) keeps its full top, a listed id fades its dead ends, a skip-listed id stays plain; a 16 m two-free-end cutting
  reaches full only at its middle with `top >= floor` everywhere; update the plain-top test (`runInCuttings: []`, free ends still
  fade, so assert on a dead-end fixture). The Task 1 check on the fixture now gives null.
- Output has no `free`/`grounds` fields (data tests compare the bake to a rebuild).

## Task 3 - Rebake and data tests

**Files:** `poc/webgpu-zuerich/data/cuttings.json`, `tests/poc-zuerich-cuttings-data.test.mjs`, `tests/poc-zuerich-milchbuck-cutting.test.mjs`

- `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 node poc/webgpu-zuerich/tools/cuttings.mjs` (rebake).
- Data test: run `checkCuttingEnd` over every baked cutting and both ends against the bake's own `heightAt` (`bakeHeightAt` from
  `tools/cuttings.mjs`); zero findings. Another: the Wasserwerkstrasse cutting `25956729:-1:0` equals the pre-change baked
  points (read them from the test's constant, copied from PR#2387's file before the rebake, ends only: first and last 7 samples).
  Another: all cuttings with two dead ends (42) are byte-equal to their plain build (`buildCuttings` with `runInCuttings: []`).
- Report the real numbers (cuttings changed, expected 428 +-10; findings before/after) in the commit message.
- Run `node --test tests/poc-zuerich-cuttings*.test.mjs tests/poc-zuerich-milchbuck-cutting.test.mjs tests/poc-zuerich-portals*.test.mjs
  tests/poc-zuerich-patrol*.test.mjs`. If the milchbuck seam checks (#2391, `SEAM_AT`) fail because the run-in moved pieces
  elsewhere: stop, do not widen `SEAM_AT`, leave a comment on the PR.

## Task 4 - Look gate on the GPU browser

**Files:** `poc/webgpu-zuerich/tools/cutting-end-spots.mjs`, `poc/webgpu-zuerich/tools/cutting_ends_shots.py`

- `cutting-end-spots.mjs`: prints JSON of ~14 ends picked from the bake: 3 free ends with a house within 15 m, 3 with a lamp
  spot within 6 m (`lampSpots`, `lampRoads` from `zuerich-geom.js`), 3 beside another road, 2 near a tunnel, plus the ends of
  `4687956:1:0` and of `25956729:-1:0`. Each `{ id, end, x, z, th, kind }` with the car pose looking along the cutting.
- `cutting_ends_shots.py` (model on `tools/patrol_shots.py`: its `open_browser`, `serve`, `open_page`, `SETTLE_MS`): per spot,
  `__poc.setPose`, `__poc.waitTiles()`, 1920x1080 screenshot, once with the committed `data/cuttings.json` and once with the
  pre-change file (`--before <path>`, answered through `page.route` for `**/data/cuttings.json`). Writes `<out>/<id>-<end>-{before,after}.png`
  and one contact sheet per spot. `--out` must be a `mktemp -d` dir. Refuse without `PW_CDP_ENDPOINT`.
- Run it **in the foreground**, generous timeout; look at every pair. Decide per case: fade or plain. Put each rejected id into
  `CUTTING.runInSkip`, rebake (Task 3 command), rerun Task 3's tests and re-shoot only those spots. This task changes no code
  unless a case is rejected. Post the contact sheets' summary (kept/skipped per category) as a PR comment.

## Task 5 - Changelog and wrap-up

**Files:** `poc/webgpu-zuerich/CHANGELOG.md`

- One hand-written German entry under `[Unreleased]`, newest first: **Einschnitte** enden überall sanft im Boden statt mit einer
  Stufe; Enden an Tunnel, Haus oder Seitenstrasse bleiben wie sie waren. Bold 1-3 keywords, local timestamp.
- Final run of the Task 3 test command. PR title `feat(poc): Zürich cutting ends fade into the ground (run-in for all cuttings, with a patrol check) (#2404)`;
  body `Closes #2404`, links PR#2387, #2391.
