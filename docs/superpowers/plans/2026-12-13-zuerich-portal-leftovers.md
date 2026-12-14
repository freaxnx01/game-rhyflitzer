# Zürich tunnel portal leftovers (#2043) — implementation plan

Spec: `docs/superpowers/specs/2026-12-13-zuerich-portal-leftovers-design.md`. Stack: vanilla JS ES modules, tests run with `node --test tests/poc-zuerich-*.test.mjs`. Work test-first. Never change a test to turn it green; fix the code.

## Global constraints

- Commit and push the branch before any browser check. Run Playwright and look checks in the foreground, never `run_in_background`.
- `data/portals.json` is baked: after any change to `zuerich-portals.js` run `node poc/webgpu-zuerich/tools/portals.mjs` and commit the file (the data test rebuilds it and fails when stale).
- Add one hand-written line per visible change under `[Unreleased]` in `poc/webgpu-zuerich/CHANGELOG.md`, German with an indented `- en:` line, local time from `TZ=Europe/Zurich date '+%F %H:%M'`.
- Do not touch `index.html` bundles or add dependencies.

### Task 1: The cutting's front looks at the flared width

**Files:** `poc/webgpu-zuerich/js/zuerich-portals.js`, `poc/webgpu-zuerich/data/portals.json`, `tests/poc-zuerich-portals.test.mjs`, `tests/poc-zuerich-portals-data.test.mjs`

- [ ] Write the failing test: a synthetic height function with a bank rising only outside ±(opening) at the front; the baked `front` must lie where the ground at both ring corners is within `toeStep` of the floor, or equal `-toeReach`.
- [ ] Data test: for every `hill` portal, ground at both front ring corners `<= floor + toeStep` or `front === -PORTAL.toeReach`.
- [ ] Change `frontAt(frame, lats, floorTop, heightAt)` to take `face`, `left`, `right` and sample `spread(left - flare(d), right + flare(d), PORTAL.sample)` at each `d`; update `hillShape`'s call.
- [ ] Re-bake, run the full suite.

### Task 2: A ceiling between diverging twin tubes

**Files:** `poc/webgpu-zuerich/js/zuerich-tunnel-mesh.js`, `poc/webgpu-zuerich/js/zuerich-tunnels.js`, `tests/poc-zuerich-tunnel-mesh.test.mjs`

- [ ] Measure first: for tunnels 64 and 66 (portal 42) print the axis distance along `s`; confirm the strip opens where it exceeds 2·`hw`. If the cause is another, note it in the PR and fix that.
- [ ] Failing test: two synthetic twin tubes diverging from 5.66 m to 9 m; sample the ceiling quads along the line across the gap at several `s`; every point between the axes is covered by a downward-facing quad at the ceiling height.
- [ ] Add the gap quad in `addTube`/a new small function, using the partner lookup of `insideTwin`; check the floor strip the same way and close it if open.

### Task 3: A footpath tube is not a free box

**Files:** `poc/webgpu-zuerich/js/zuerich-portals.js`, `poc/webgpu-zuerich/data/portals.json`, `tests/poc-zuerich-portals.test.mjs`, `tests/poc-zuerich-portals-data.test.mjs`

- [ ] Update the frozen `PORTAL` expectation in the test (`faceReach: 40`) and add a test: a slope that reaches crown + `faceCover` only at 30 m gives a `hill` portal with `face` near 30.
- [ ] Set `PORTAL.faceReach = 40`, re-bake, print the class counts before/after. Portal 33 must become `hill`; 7, 32, 37, 39, 46 stay `open`. If another portal flips, check its terrain with a probe and note it in the PR.
- [ ] Data test: no `open` road portal has ground below its crown over the whole first 20 m of its tube.

### Task 4: The terrain cut ends at the head wall

**Sequencing:** implement this task only after #1984 is merged. #1984 rewrites the same `drops` rule in `tubeShapes` (`KEEP.road` 4.5 m). Rebase on `main`, re-read `drops`, keep the face rule on top of it; if #1984 already leaves the terrain closed behind portal 38's face, only add the test. Tasks 1-3 do not touch `zuerich-tunnels.js` and can go first.

**Files:** `poc/webgpu-zuerich/js/zuerich-tunnels.js`, `tests/poc-zuerich-tunnels.test.mjs`

- [ ] Failing test: a tube with a `hill` portal whose ground behind the face lies 1.6 m over the ceiling, with a 4 m triangle that dips to 1.4 m; `shapesAt` over that point must not drop it (before the face it still drops).
- [ ] In `tubeShapes`, for an end with a `hill` portal (`byEnd.get(...)`), make `drops` return false when `toLocal(portal, x, z).d >= portal.face` (the import cycle with `zuerich-portals.js` already resolves at call time).
- [ ] Run the full suite.

### Task 5: Look check and changelog

**Files:** `poc/webgpu-zuerich/CHANGELOG.md`

- [ ] Commit and push, then run the existing portal look check (foreground, generous timeout) for Ulmberg West from 20 m and 40 m, the east portal, the chase camera at the entry and Milchbuck portal 38. Check: closed hill, no sky in the ceiling, no free black box, no road-textured bank at the left wing.
- [ ] Add the CHANGELOG entries, one per visible change.
