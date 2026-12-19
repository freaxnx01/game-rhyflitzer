# A drawn cockpit for the Venom Implementation Plan (#2132)

Spec: `docs/superpowers/specs/2026-12-19-venom-cockpit-design.md`. TDD for the pure parts (`node --test`), one Playwright file on the GPU browser (`PW_CDP_ENDPOINT`), run in the foreground. No new dependency, no new string. The jet's frame: x to the nose, y up, z right, metres; all cockpit numbers eye-relative to `JET_EYE` (`jet.js:44`).

Model hints for the orchestrator: **Tasks 3 and 4 are graphics work, suited to the Fable model** (new geometry and a colour pass, judged by looking at a screenshot). Tasks 1, 2, 5, 6, 7 are code and wiring, suited to Sonnet. Do 3 before 4 (same file). Task 5 can start from Task 2's stub.

### Task 1: Pure cockpit numbers and the jet's gauge scale
**Files:** `jetcockpit.js`, `cubshape.js`, `tests/jetcockpit.test.mjs`, `tests/cubshape.test.mjs`
- `cubshape.js`: `gaugeAngles(input, scale = GAUGE)`; every `GAUGE.*` use inside reads `scale.*`. Add `rpmIdle` support as is; the default call must return exactly today's values.
- New `jetcockpit.js` (pure, no three.js): `export const JET_GAUGE = { ...GAUGE, vMax: 1000, rpmIdle: 0, rpmRange: 100, rpmMax: 100 }`; `export const JET_COCKPIT = { panel, glare, sight, bow, rails, noseDeck, wingTops, gauges }` as eye-relative boxes/bars from the spec table (panel face 0.80 ahead, top 0.26 under the eye line, width 0.62; gauges `{ k, dx: 0.80, dy: -0.40, z, r: 0.06 }` with k/z = airspeed/-0.21, altitude/-0.07, rpm/0.07, compass/0.21; bow 0.50 ahead and +0.20 over the eye; side rails z +-0.34 from the bow to 1.0 behind; sight 0.62 ahead). Export `cockpitAt(eye) -> JET_COCKPIT` with the eye added, and `ndcY(dx, dy)` = -(dy/dx)/0.601 helper for the tests.
- Tests first: default `gaugeAngles` equals the old values for 5 sample inputs; the jet scale gives airspeed `-135 + 270*0.63` at 175 m/s and throttle 1 gives +135 on `rpm`; `ndcY` of panel top is in -0.7..-0.4, bow in 0.5..0.8, sight centre in 0..0.2, nose end in -0.35..-0.1; no opaque box intersects the eye's sight line (|z| < 0.2, dy -0.05..0.2, dx 0..3).

### Task 2: Export the Cub's mesh helpers, flyer table, stub
**Files:** `planemesh.js`, `jet.js`, `tests/jet.test.mjs`
- `planemesh.js`: add `export` to `box`, `bar`, `merged`, `painted`, `disc`, `slab`, `gaugeFace`, `needle` (no body changes).
- `jet.js` `FLYERS`: add `gauge` (Cub `GAUGE`, Venom `JET_GAUGE`) and `probe` (the points `cockpitNdc` projects: Cub `{ panelTop: [0.55, 1.42], topRail: [0.5, ROOF], cowlEnd: [2, 1.36] }`, Venom from `cockpitAt(JET_EYE)`: `panelTop`, `topRail`, `sight`, `noseEnd`).
- Create `venomcockpit.js` exporting `buildJetCockpit(cfg)` that returns `{ group, needles }` with an empty `THREE.Group` and no needles (the stub Tasks 3-4 fill).
- Test: `FLYERS.cub.gauge` is `GAUGE`, `FLYERS.venom.probe` has the four keys, all finite.

### Task 3: Graphics, the cabin (Fable)
**Files:** `venomcockpit.js`
- In `buildJetCockpit`: one vertex-coloured merged mesh for the opaque cabin from `cockpitAt(JET_EYE)`: dark grey panel `0x2b2d2a` with four dials via `gaugeFace` (white ticks; the airspeed dial's last tenth in red), black glareshield with a hood, the nose deck in the body grey `#4b4f47` tapering to the nose, two swept wing-top slabs low at the sides, headrest, side consoles and floor. Four needles from `needle()` stored in `needles`; add them to the group. Build in the Cub's way (`planemesh.js:134-160`): same helpers, `MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })`.
- Look at a GPU-browser screenshot in level flight and fix proportions until the picture matches the spec's NDC targets and reads as a jet. Keep it to one cabin mesh plus the needles.

### Task 4: Graphics, gunsight and canopy frame (Fable)
**Files:** `venomcockpit.js`
- Gunsight: a housing on the glareshield, a tilted reflector glass (`0x9fe0b0`, opacity 0.25, `depthWrite: false`) and an unlit ring-and-dot reticle; raked flat windscreen frame with its bow, two side rails and a rear arch (body grey, bars of r 0.02); thin tinted quarter-light glass (`0x9fc3d6`, opacity 0.18). One glass mesh for all panes.
- The sight and frame must not hide the horizon: nothing opaque inside |z| < 0.2 between NDC -0.3 and +0.4. Check with a screenshot at level flight and at 30 deg bank.

### Task 5: Wire the cockpit into the Venom and the game
**Files:** `venommesh.js`, `game.js`, `index.html`
- `venommesh.js` `buildVenomJet`: add `buildJetCockpit(cfg).group` into the existing `cockpit` group and set `group.userData.needles`; nothing else changes (`aroundEye` stays `[body, paint]`).
- `game.js:8998`: `tickCockpit(PLANE.group, gaugeAngles({ ... }, flyer().gauge))`.
- `game.js:6586`: toggle `cockpit` for both flyers when `v.eye`, plus `jet` when `PLANE.kind === 'venom'` (`classList.toggle('jet', ...)`). Do not touch `stepPlanePlate` (#2133, #2183).
- `game.js` `cockpitNdc` (9041): project `flyer().probe` points through the group (z 0) and return their NDC y by key; the Cub keeps `panelTop`, `topRail`, `cowlEnd`, `shieldFront`, `gaugeTop`.
- `index.html:444`: add `#planeplate.cockpit.jet{bottom:auto;top:14%}` after the Cub rule.

### Task 6: Browser test
**Files:** `tests/test_venom_cockpit.py`, `tests/test_venom_flight.py`
- `tests/test_venom_flight.py` lines 134 and 209: the cockpit `drawCalls` becomes 7 (cabin, glass, four needles, and one more mesh if Task 4 adds a reticle; set it to what `drawnMeshes` counts and name it in a comment).
- New `tests/test_venom_cockpit.py`, GPU browser via `PW_CDP_ENDPOINT`, foreground only: board the Venom, press C twice to the cockpit, assert the `cockpitNdc()` ranges from the spec, `__mm.cam().near == 0.2`, `planeSim` at full throttle changes `gauges.airspeed` and `gauges.rpm`, turning changes `gauges.compass`, the plate rect does not overlap the panel top, and the Cub's cockpit still reports its old `cockpitNdc` keys. Save a screenshot to the test's tmp dir for Task 7.

### Task 7: Check by eye, CHANGELOG
**Files:** `CHANGELOG.md`
- Look at the Task 6 screenshot (level flight, bank, look-around): panel dials readable, sight at the horizon, frame not in the way. Report problems instead of fixing them here.
- `CHANGELOG.md` `[Unreleased]`: one German entry with an indented `- en:` line, timestamp from `TZ=Europe/Zurich date '+%F %H:%M'`, e.g. a **Cockpit** in the **Venom** with gunsight, dials and canopy frame.
- Run `node --test tests/*.test.mjs`, `pytest tests/test_venom_flight.py tests/test_venom_cockpit.py`, `pytest tests/test_plane.py -k cockpit`.
