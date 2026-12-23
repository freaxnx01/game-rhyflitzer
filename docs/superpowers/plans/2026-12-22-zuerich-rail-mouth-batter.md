# Zürich rail mouth batter (#2502) — plan

Spec: `docs/superpowers/specs/2026-12-22-zuerich-rail-mouth-batter-design.md`. TDD, node `--test`, no browser. Only the portal files, one test file and `data/portals.json` change.

### Task 1: Red corridor test on the committed data
**Files:** `tests/poc-zuerich-rail-mouth-corridor.test.mjs`

Model it on `tests/poc-zuerich-portals-data.test.mjs` (reads `data/portals.json`, `data/index.json`, tiles via `tileHeightAt` from `js/zuerich-portal-heights.js`; see its top 15 lines for the reads). For every `portal.kind === 'rail'` with `portal.batter?.length`: `lattice = { x0: index.tile.x0, z0: index.tile.z0, step: index.step }`, `raw = tileHeightAt(index, readTile)`, `graded = gradedHeightAt(raw, lattice, portal.batter)` (from `js/zuerich-portal-batter.js`). Sample `lat` from `openings[0][0] - 1` to `openings.at(-1)[1] + 1` and `d` from -10 to 0 (front of the mouth is negative d, as `batterOfMouth` uses `toLocal(...).d < 0`) both on a 0.5 m grid; world point `toWorld(portal, d, lat)` (from `js/zuerich-portals.js`). Skip samples where `raw` is not finite. Assert `graded - raw <= 0.5` for all, and on failure name the portal id and the worst value. Name: `railMouths_batter_neverRaisesTheGroundInFrontOfTheMouth`.
Run: `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 node --test tests/poc-zuerich-rail-mouth-corridor.test.mjs`. Expect red (portal 19 about 5.3 m). Commit and push.

### Task 2: Drop the straddling points for rail portals
**Files:** `poc/webgpu-zuerich/js/zuerich-portal-batter.js`, `poc/webgpu-zuerich/js/zuerich-portals.js`, `tests/poc-zuerich-portals.test.mjs`

In `batterOfMouth(portal, heightAt, lattice, clearCorridor = false)` (`zuerich-portal-batter.js`): after `batterOf(...)` returns, if `clearCorridor`, filter out points where `const { d, lat } = toLocal(portal, x, z); d < lattice.step && lat >= from - 1 - lattice.step && lat <= to + 1 + lattice.step` is true (`from`/`to` are the existing locals: openings' outer edges minus/plus `PORTAL.close`, so use `portal.openings[0][0]` and `portal.openings.at(-1)[1]` instead for the corridor edges). Keep the docstring in step: say the points that straddle the mouth line are dropped for a rail corridor because `gradedHeightAt` interpolates them forward.
In `zuerich-portals.js`: `openShape(frame, openings, heightAt, lattice, kind)` passes `kind === 'rail'` as the 4th argument to `batterOfMouth`; `portalOf` (line ~295) passes `kind`.
Add a unit test in `tests/poc-zuerich-portals.test.mjs` next to `buildPortals_openPortal_bakesABatterAroundItsMouth`: a `kind: 'rail'` tube (override `kind` via the `tube` helper's `over`) on the `rise` ground gives no batter point with `toLocal(...).d < 4` inside the corridor, while the road tube in the existing test still keeps its batter.
Run: `node --test tests/poc-zuerich-portals.test.mjs` (same systemd-run prefix). Green.

### Task 3: Rebake and verify
**Files:** `poc/webgpu-zuerich/data/portals.json`

Run `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 node poc/webgpu-zuerich/tools/portals.mjs` (rewrites `data/portals.json`, runs in seconds). Then run the Task 1 test (now green), `tests/poc-zuerich-portals-data.test.mjs`, `tests/poc-zuerich-portals.test.mjs` and `tests/poc-zuerich-milchbuck-cutting.test.mjs`, all green. `git diff --stat` must show only `portals.json` for data, with road portals 44/45 `batter` unchanged. Add a `CHANGELOG.md` entry under `[Unreleased]` per repo convention (timestamp `TZ=Europe/Zurich date '+%F %H:%M'`, bold 1-3 keywords): rail tunnel mouths are open again, the tracks run into the tunnel. Commit and push; open the draft PR after Task 1.
