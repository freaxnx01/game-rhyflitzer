# Replace the Rhy Bubble's model (#601) Implementation Plan

**Goal:** Swap `assets/newbeetle.glb` for a clean, credited model (ImperialBlue3D "2003 Volkswagen New Beetle", CC BY 4.0) with the same file, id and output contract; name, colour and driving values stay.

**Architecture:** `tools/prepare-newbeetle.mjs` is rewritten for the new single-mesh, single-atlas source. `newbeetle.js` keeps its driving data and gets re-measured geometry fields. Credits and their tests move to the new author.

**Spec:** `docs/superpowers/specs/2026-12-06-rhy-bubble-model-origin-design.md`

**Constraints:** buildless; no `package.json` in the repo (npm packages only in a `mktemp -d` outside it); run node under `systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0`. Run only `node --test tests/newbeetle.test.mjs`, `python -m pytest tests/test_credits.py` and `tests/test_newbeetle_model.py` (one Playwright file, foreground, never `run_in_background`). The old model stays until Task 4 replaces it. Never delete anything outside your own `mktemp -d`.

---

### Task 1: Download and inspect the source

**Files:** none in the repo.

- [ ] **Step 1:** `SKETCHFAB_API_TOKEN` is in direnv. In a `mktemp -d` dir fetch `https://api.sketchfab.com/v3/models/58ecca8d18774ec5af0f66a7daadcca6/download` (header `Authorization: Token ...`), take `.glb.url`, save `o.glb` (about 204 KB). Never ask the user for the file.
- [ ] **Step 2:** Read it with `@gltf-transform/core`: expect one node, one primitive, 2 168 triangles, one material, one PNG. Dump the atlas to PNG in the temp dir and look at it (colour blocks: body, glass, lamps, tyres, rims, badge area).
- [ ] **Step 3:** Decide the split: wheels as the four triangle clusters whose centres lie low and at the four corners (connected components after `weld`); roles by the atlas pixel at each triangle's UV centroid. If wheels or roles cannot be separated cleanly, switch to the fallback in the spec (97' model, then a model built in code) and say so in the PR.

### Task 2: Rewrite `tools/prepare-newbeetle.mjs`

**Files:** `tools/prepare-newbeetle.mjs`

- [ ] **Step 1:** Replace the header with the new source (title, author ImperialBlue3D, CC BY 4.0, URL, uid) and the usage line; keep the output-contract comment block unchanged (metres, +x forward, +y up, +z right, wheels on y = 0, origin on the axle midpoint, wheelbase 2.51 m, nodes `newbeetle` > `body`, `wheel_FL/FR/RL/RR`, translation = tyre centre).
- [ ] **Step 2:** Keep the helpers that still apply (`boundsOf`, `centreOf`, `mapAttribute`, `joinByMaterial`, `creaseNormals`, `ROLES`). Delete what only fitted the old model: `DROP`, `HATCH_LOGO`, `cutOut`, `isWheel`, `MATERIAL_ROLES`, `NODE_ROLES`, `simplifyTo`, `TARGET_TRIS` (the source is 2 k triangles, no simplifying).
- [ ] **Step 3:** Add `splitByRole(prim, atlas)`: read the UVs and the PNG (decode with a pure-JS decoder installed in the temp dir, e.g. `pngjs`), give each triangle a role from the atlas pixel at its UV centroid (a colour-to-role table; an unknown colour throws, so a wrong export cannot slip through; the badge colour maps to Paint), then drop all UVs and the texture.
- [ ] **Step 4:** Frame: the long axis is raw y, so rotate it to +x forward; scale `k = 2.51 / (front axle x - rear axle x)` from the tyre centres; `y0` = lowest vertex; origin on the axle midpoint. Wheels: sort to FL/FR/RL/RR by quadrant, vertices centred on the tyre centre. Print each wheel's centre and radius.
- [ ] **Step 5:** Run it on the downloaded file to a temp `out.glb`. Verify with a node script: 4 wheel nodes, one LampHead and one LampTail material, a Paint material with `extras.paint`, no images, `EXT_meshopt_compression` only, head lamps at larger x than tail lamps.
- [ ] **Step 6:** Commit `feat(vehicles): rebuild newbeetle.glb tool for the ImperialBlue3D model (#601)`.

### Task 3: Table entry from the measurements (TDD)

**Files:** `newbeetle.js`, `tests/newbeetle.test.mjs`

- [ ] **Step 1: Failing test.** In `tests/newbeetle.test.mjs` change the wheel test (the comment on line 21 and the two asserts) to the numbers printed in Task 2 Step 4: `wheels: [[x, |z|], [-x, |z|]]` and `wheelR`. The name and drive asserts stay untouched.
- [ ] **Step 2:** `node --test tests/newbeetle.test.mjs` fails on the wheel test only.
- [ ] **Step 3: Implement.** In `newbeetle.js` update only `wheels`, `wheelR`, the comment on line 10, `engineAt`, `camera.cockpit.eye`, `camera.bumper.eye` and `blinkers` (front bumper corner and tail lamp positions from the GLB bounds and lamp primitives), and the header comment (a 2003 New Beetle look-alike). Leave `drive`, `mass`, `sound`, `collision`, `type`, `defaultPaint`, `scale`, `paint` as they are.
- [ ] **Step 4:** `node --test tests/newbeetle.test.mjs` passes.

### Task 4: Swap the model and the credits

**Files:** `assets/newbeetle.glb`, `assets/newbeetle.LICENSE.md`, `README.md` (line 135), `CHANGELOG.md`, `strings.js` (`creditNewBeetle`, en line 530, de line 1486), `tests/test_credits.py` (lines 117-123), `tests/test_newbeetle_model.py`

- [ ] **Step 1: Failing tests.** In `tests/test_credits.py` rewrite `test_newbeetle_model_is_credited_everywhere` to assert `ImperialBlue3D`, `CC BY 4.0` and `2003 Volkswagen New Beetle` in README, CHANGELOG and the licence note, and `ddiaz-design` absent from the licence note and `strings.js`. In `tests/test_newbeetle_model.py` replace 4.06 / 1.58 / 1.74 (and the 4.06 in the URL test) with the measured size of the new GLB (same tolerances) and `<= 32000` with `<= 3000`. Run `python -m pytest tests/test_credits.py -k newbeetle`: fails.
- [ ] **Step 2: Implement.** Copy the Task 2 output over `assets/newbeetle.glb`. Rewrite `assets/newbeetle.LICENSE.md` in the layout of `assets/tumbler.LICENSE.md`: title, author, source link, CC BY 4.0, "In the game the car is called Rhy Bubble", and a Modifications list (scaled to the 2.51 m wheelbase, front along +x, wheels split into nodes, texture replaced by plain role materials, body one white paint material, compressed). Update README line 135 and both `creditNewBeetle` strings to the same wording pattern as the tumbler credit; ddiaz-design and NC-SA no longer appear for this car.
- [ ] **Step 3: CHANGELOG.** Under `[Unreleased]`, newest first, one player-facing line stamped with `TZ=Europe/Zurich date '+%F %H:%M'`: the **Rhy Bubble** has a new, simpler **body**; name, colour and driving are unchanged. Put the credit (`2003 Volkswagen New Beetle`, `ImperialBlue3D`, `CC BY 4.0`) in that line so the credits test finds it.
- [ ] **Step 4: Verify.** `node --test tests/newbeetle.test.mjs`; `python -m pytest tests/test_credits.py`; then `python -m pytest tests/test_newbeetle_model.py` in the foreground with `timeout=600000`. All pass, no console errors.
- [ ] **Step 5:** Screenshot the Rhy Bubble in sunflower and ice paint in the car selection (1920x1080, into the temp dir) and look at it: round body, four wheels, lamps, no badge. Commit `feat(vehicles): replace the Rhy Bubble model with a clean CC BY one (#601)`, open a PR against `main` with `Closes #601`. Remove your temp dir.
