# Super Cub cockpit Implementation Plan (#1866)

**Goal:** a low cream panel with four live gauges, a yellow cowl and spinner ahead, a fabric cabin and a skylight with the yellow wing roots overhead. Spec: `docs/superpowers/specs/2026-12-11-super-cub-cockpit-design.md` (all numbers and colours live there; this plan names the pieces).

**Architecture:** numbers and the gauge mapping in `cubshape.js` (pure, node-tested), geometry in `planemesh.js`, wiring in `game.js`. Buildless, no new files, no textures, no new strings or keys.

**Test policy:** `node --test tests/cubshape.test.mjs` and `pytest tests/test_plane.py -k cockpit` (foreground, generous timeout). Not the full suite. Commit and push before the Playwright run.

### Task 1: numbers and gauge mapping in cubshape.js

**Files:** `cubshape.js`, `tests/cubshape.test.mjs`

- [ ] Failing tests in `tests/cubshape.test.mjs` (import `GAUGE`, `gaugeAngles`, `ROOF` too):
  - `COCKPIT_lowPanel_sitsWellUnderTheEye`: `COCKPIT.coaming.y1 <= 1.42`, `COCKPIT.panel.y1 <= 1.38`, `(CUB_EYE.y - COCKPIT.coaming.y1) / (COCKPIT.coaming.x0 - CUB_EYE.x) > 0.25` (more than 14° under the eye line).
  - `COCKPIT_skylight_isOpenOverTheCabin`: `ROOF > CUB_EYE.y + 0.25`; `COCKPIT.wing.z0 >= 0.38` (both roots start outside the cabin); `COCKPIT.skylight` spans `x0 <= -0.7`, `x1 >= 0.5`, `y === ROOF`; every `COCKPIT.ribs` entry has `|z| >= COCKPIT.wing.z0`; `COCKPIT.spars.length === 2`, both at `y > ROOF`; no entry of `cowl`, `floor`, `walls`, `panel`, `coaming` reaches `y > ROOF - 0.1`.
  - `COCKPIT_cowl_endsUnderTheSpinner`: `COCKPIT.cowl.x1 <= CUB.propX`, `COCKPIT.cowl.topFront < 1.28 + 0.17` (the spinner top shows), `COCKPIT.cowl.topFront < COCKPIT.cowl.topBack`.
  - `COCKPIT_fourGauges_onThePanelFace`: `gauges.map(g => g.k)` is `['airspeed', 'altitude', 'rpm', 'compass']`; keep the existing inside-the-panel loop.
  - `COCKPIT_struts_meetTheLiftedWing`: every strut's upper end `y` is within 1e-9 of `CUB.wingY - 0.08 + 0.10`.
  - `gaugeAngles_scales`: `v: 0` → airspeed -135; `v: 200/3.6` → 135; `v: 100` clamps to 135; `altitude: 0` → 0, `250` → 90, `1250` → 90, `-250` → 270, `NaN` → 0; `throttle: 0` → rpm -81 (±1e-9), `throttle: 1` → 99; `th: -Math.PI/2` (north) → compass 0, `th: 0` (east) → -90, `th: Math.PI/2` → -180.
  - Update `CUB_EYE_pilotsSeat_...` and `COCKPIT_strutsAndWing_...` to the new keys (`wing.z0` replaces `wing.w`; `wing.y0 === ROOF`). Run: fails.
- [ ] In `cubshape.js`: add `export const ROOF_LIFT = 0.10, ROOF = CUB.wingY - WING.t / 2 + ROOF_LIFT;` and rewrite `COCKPIT` to the spec's table: `panel`, `coaming`, `cowl { x0, x1, topBack, topFront, y0, wBack, wFront }`, `floor`, `walls` (one `{ x0, x1, y0, y1, z0, z1 }` per side), `bars`, `spars`, `wing { x0, x1, y0, y1, z0, z1 }`, `ribs` (array of `{ x0, x1, y0, y1, z, w }`, both sides), `skylight`, `gauges` (with `k`), `barR`, `struts` (lift the upper end by `ROOF_LIFT` after `strutAbove`). Add `COLOURS = { panel: 0xe6d9b4, dark: 0x2b2a26, fabric: 0xcdb97a, rib: 0xd9a90f, dial: 0x15161a, tick: 0xf4f4f0, needle: 0xf4f4f0, north: 0xe0322d, glass: 0x9fc3d6 }` exported as `COCKPIT_PAINT`.
- [ ] Add `GAUGE` and `gaugeAngles` exactly as the spec's formulas (small helpers `sweep(frac)` and `bearing(th)`; guard non-finite altitude). `node --test tests/cubshape.test.mjs` passes. Commit.

### Task 2: the cabin, the glass and the needles in planemesh.js

**Files:** `planemesh.js`

- [ ] Replace `cockpit()` with `cockpitCabin()` returning the merged opaque geometry from `COCKPIT` + `COCKPIT_PAINT`: panel, coaming, cowl (a `box` whose front vertices are moved to `topFront` / `wFront` the way `halfPanel` moves its tips), floor, walls, bars (`bar(a, b, barR)`), spars, wing roots, ribs, struts, and per gauge the bezel disc, face disc and eight ticks (a `disc(x0, x1, r)` helper from `CylinderGeometry` rotated `Math.PI / 2` about z; ticks as `box` rotated about x by `k * Math.PI / 4` around the gauge centre).
- [ ] `cockpitGlass()`: the skylight pane box, material per spec (transparent, `depthWrite: false`, `DoubleSide`).
- [ ] `needle(g)`: `BoxGeometry(0.004, 0.06, 0.006)` translated `(0, 0.03, 0)`, `MeshBasicMaterial` in `needle` colour (`north` for `compass`), mesh at `(0.740, g.y, g.z)`.
- [ ] In `buildCub`: `const cabin = new THREE.Group()` holding the opaque mesh (`mat({ vertexColors: true })`), the glass mesh and the four needles; `cabin.visible = false`; `g.userData.cockpit = cabin`, `g.userData.needles = { airspeed: mesh, ... }`. `showCockpit` is unchanged (it toggles `userData.cockpit`).
- [ ] `export function tickCockpit(group, angles)`: for each `k` in `group?.userData.needles`, `rotation.x = angles[k] * Math.PI / 180`. No node test (three.js); Task 4 covers it. Commit.

### Task 3: wiring in game.js

**Files:** `game.js`

- [ ] Imports: `tickCockpit` from `./planemesh.js`; `gaugeAngles`, `ROOF` from `./cubshape.js` (check for name collisions at the top level first: a clash kills the module and every browser test times out).
- [ ] `CAM_NEAR`: add `cockpit: 0.2` with a comment (the roof is 28 cm over the eye). In `planeCamera` before the `v.eye` branch: `setCameraNear(v.eye ? CAM_NEAR.cockpit : CAM_NEAR.out);`. In `endPlane` next to `showCockpit(PLANE.group, false)`: `setCameraNear(CAM_NEAR.out);`.
- [ ] `stepPlaneMode`, after the propeller spin: `tickCockpit(PLANE.group, gaugeAngles({ v: s.v, altitude: altitudeAsl(s.y, REAL?.hdr.base) ?? heliAltitude(s.y, planeGround(s.x, s.z)).agl, throttle: s.throttle, th: s.th }));` (use `PLANE.st`, the step may have replaced `s`).
- [ ] `__mm.plane()`: add `gauges: g ? Object.fromEntries(Object.entries(g.userData.needles).map(([k, m]) => [k, m.rotation.x * 180 / Math.PI])) : null`.
- [ ] `window.__mm.cockpitNdc = () => { const g = PLANE.group; if (!g) return null; g.updateMatrixWorld(true); const ndc = (x, y) => g.localToWorld(new THREE.Vector3(x, y, 0)).project(camera).y; return { panelTop: ndc(0.55, 1.42), topRail: ndc(0.5, ROOF), cowlEnd: ndc(2, 1.36) }; };` next to `__mm.plane`. Commit.

### Task 4: Playwright test and changelog

**Files:** `tests/test_plane.py`, `CHANGELOG.md`

- [ ] In `test_c_cycles_the_plane_views_and_the_cockpit_hides_the_exterior` change `inside["drawCalls"] == 2` to `== 7` (cabin, glass, four needles, propeller).
- [ ] New `test_the_cockpit_has_a_low_panel_live_gauges_and_a_skylight(server)` (#1866): `board`, press `KeyC` twice (cockpit), `plane_pose` at `strip(250)`, `agl=120`, `th=HEADING_07`, `v=25` (level: no `vy`, no `roll`), `camStep` 2 frames; read `cam = __mm.cam()`, `ndc = __mm.cockpitNdc()`, `g1 = __mm.plane()["gauges"]`; then `planeSim(1, ["KeyW"])` and `plane_pose(..., th=HEADING_07 + 1.0, v=40)`, `camStep` 2, `g2`. Press `KeyC` (drone), `camStep` 2, `near_out = __mm.cam()["near"]`. Assert: `cam["near"] == 0.2`; `ndc["panelTop"] < -0.35`; `0.4 < ndc["topRail"] < 0.75`; `-0.35 < ndc["cowlEnd"] < -0.1`; `set(g1) == {"airspeed", "altitude", "rpm", "compass"}`; `g2["airspeed"] > g1["airspeed"] + 10`; `g2["compass"] != g1["compass"]`; `g2["rpm"] > g1["rpm"]`; `near_out == 0.5`; `errors == []`.
- [ ] `CHANGELOG.md` under `[Unreleased]` → `### Changed`, newest first: `` - `<TZ=Europe/Zurich date '+%F %H:%M'>` The **Super Cub cockpit** (<kbd>C</kbd>) is now a real cabin: a low cream **panel** with four **live gauges** (airspeed, altitude, rpm, compass), the yellow nose and spinner ahead, and a **skylight** with the wing overhead. ``
- [ ] Commit and push the branch.

### Task 5: verify in the foreground

**Files:** none (verification only)

- [ ] `node --test tests/cubshape.test.mjs tests/plane.test.mjs`.
- [ ] `pytest tests/test_plane.py -k cockpit` in the foreground with `timeout` 600000; never `run_in_background`.
- [ ] Take one 1280×720 screenshot of the cockpit view in level flight (`page.screenshot` after the pose in the new test, into a temp dir) and compare it with the spec's "Expected picture": cream panel bottom quarter, dials with needles, yellow cowl and spinner under the horizon, top rail in the upper half, skylight with spar and wing roots in the corners, no bar across the top. Fix numbers in `cubshape.js` if a piece is off, re-run the node tests, re-commit.
- [ ] If a browser test times out at 240 s, check the console for an import error first (Task 3 name collision).
