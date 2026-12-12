# Fly the Venom J-1648 — phase 1 (#1946)

**Goal:** fly the Venom from the Schupfart strip with the Cub's controls, about 3.5× faster, a jet voice and an endless
afterburner on N. Spec: `docs/superpowers/specs/2026-12-12-venom-jet-flight-design.md`.

**Precondition:** #1948 is merged (`planeBoost` in planenitro.js). Rebase on main first. If #1942 has landed, keep its
venommesh.js changes when splitting the file.

**Global constraints:**

- node tests for pure logic; one Playwright file, on the GPU browser (`PW_CDP_ENDPOINT`).
- Name every new three.js object.
- No change to the Cub's numbers, sound or views.

### Task 1: jet numbers and the flyer table (pure)

**Files:** `plane.js`, `jet.js`, `tests/jet.test.mjs`, `tests/plane.test.mjs`

1. RED, `tests/plane.test.mjs`: with `{ ...PLANE, yawV: 60 }` at v 150 and roll 0.6, one air step turns
   `th` by `9.81*tan(0.6)/60*dt` (±1e-9). Without `yawV` the Cub's turn is unchanged (`/max(v, vStall)`).
2. GREEN, `plane.js:66`: `Math.max(s.v, cfg.vStall)` becomes `clamp(s.v, cfg.vStall, cfg.yawV ?? Infinity)`.
3. RED, `tests/jet.test.mjs`:
   - `JET.accel/JET.drag` is between 3× and 4× `PLANE.accel/PLANE.drag`.
   - `onStrip(JET_STAND.x, JET_STAND.z)` is true, and `runwayFrame(...).along` is `len - 30` (±0.5).
   - `JET_STAND.th` points from b to a (±1e-6).
   - From `planeStart(JET_STAND, 0, JET)`, 600 steps of 1/60 s with throttle and pitch input 1 leave `ground` false.
   - From an airborne state at v 100 and y 300, 2400 steps at throttle 1 reach v > 150.
   - `JET_EYE.y > 1.5`.
   - `FLYERS.cub.cfg === PLANE`, and `FLYERS.venom.board` equals `VENOM.at` as `{ x, z }`.
4. GREEN, new `jet.js` (pure; it imports plane.js, cubshape.js and venom.js):

```js
export const JET = { ...PLANE, accel: 10.5, drag: 0.06, brake: 8, vRotate: 38, vLiftAuto: 48, vStall: 32, vFull: 45,
  groundPitch: 0, rollMax: 1.0, rollRate: 2.5, yawV: 60, stallSink: 9, softSink: 4, crashSink: 8, reachCar: 15, reachFoot: 8 };
export const JET_LIFT = VENOM.gear.wheelY - VENOM.gear.main.r;          // 1.15: the display gear's height over the grass
export function standOnRunway(inset) { /* along = len - inset on the centreline, th = atan2(a - b) */ }
export const JET_STAND = standOnRunway(30);
const axisY = VENOM.belly + VENOM.pod.h / 2;
export const JET_EYE = { x: 2.1, y: axisY + podRadius(2.1) * VENOM.pod.h / VENOM.pod.w + 0.2 - JET_LIFT, z: 0 };
const scale = (c, k) => ({ ...c, camDist: c.camDist * k, camH: c.camH * k, camAhead: c.camAhead * k, camUp: c.camUp * k });
export const JET_CAMS = Object.fromEntries(Object.entries(PLANE_CAMS).map(([k, c]) => [k, scale(c, 1.4)]));
export const JET_SIDE = { ...PLANE_SIDE, off: PLANE_SIDE.off * 1.4, up: PLANE_SIDE.up * 1.4, aimUp: PLANE_SIDE.aimUp * 1.4 };
export const FLYERS = {
  cub: { cfg: PLANE, stand: STAND, cams: PLANE_CAMS, side: PLANE_SIDE, eye: CUB_EYE },
  venom: { cfg: JET, stand: JET_STAND, cams: JET_CAMS, side: JET_SIDE, eye: JET_EYE, board: { x: VENOM.at[0], z: VENOM.at[1] } },
};
```

5. Run `node --test tests/*.test.mjs`.

### Task 2: the flying twin mesh

**Files:** `venommesh.js`

1. Split `airframe(cfg)`: sections 1–6 stay in `airframe`. Sections 7–8 (the mount, the stones, the plaque post and
   plate) move into `displayParts(cfg)`, returning geometries. Move the plaque quad out of `decals(cfg)` into
   `plaqueDecal(cfg)` the same way. `buildVenom` merges both again, so it still has 2 meshes and the same triangle
   count (test_venom.py stays green).
2. `export function buildVenomJet(cfg = VENOM)` builds this tree. Every object is named.
   - Group `venomjet` (`rotation.order = 'YZX'`) holds:
     - Group `venomjet-frame` at `y = -JET_LIFT`, holding:
       - Mesh `venomjet-body`: airframe only, the Lambert vertex colours as in buildVenom.
       - Mesh `venomjet-paint`: the decals without the plaque.
       - Group `jetflame`, hidden: at `(cfg.pod.x0, cfg.belly + cfg.pod.h / 2, 0)`, `rotation.z = Math.PI / 2`. It holds:
         - Mesh `jetflame-outer`: a ConeGeometry of r 0.32 and length 2.6, `translate(0, 1.3, 0)`, MeshBasicMaterial
           `#ff8a2a`, opacity 0.8, `depthWrite: false`.
         - Mesh `jetflame-core`: r 0.18, length 1.4, `#6ab8ff`, opacity 0.95.
     - Group `venomjet-cockpit`, empty.
   - userData: `{ flame, cockpit, exterior: [body, paint], tris }`.

### Task 3: the jet voice

**Files:** `sound.js`, `tests/sound.test.mjs`

1. RED:
   - `jetMix` is silent (all gains 0) without `jet`, and when `dead`.
   - With jet at throttle 1, `whineF` and `roarGain` are above their throttle-0 values.
   - `boost` multiplies `roarGain` by `JET_SOUND.burnGain`, and `rumbleGain` goes from 0 to above 0.
   - `propMix(IN({ plane: true, jet: true, fly: true, throttle: 1 })).gain === 0`.
2. GREEN:
   - Add `JET_SOUND = { whineIdle: 900, whinePerThrottle: 1500, whineGain: 0.015, whineGainPerThrottle: 0.03,
     roarCut: 350, roarCutPerThrottle: 1100, roarGain: 0.05, roarGainPerThrottle: 0.12, burnGain: 1.8, burnCut: 500,
     rumbleGain: 0.12, rumbleCut: 140, spool: 1.2 }`.
   - Add `jetMix(input)` returning `{ whineF, whineGain, roarCut, roarGain, rumbleGain }`.
   - Make `propMix` return its silent mix when `input.jet`.
   - `buildJet(ac, dest)`: two oscillators (sawtooth plus a triangle detuned 9 cents) into a band-pass Q 2, a looped
     `noiseBuffer` into a low-pass for the roar, and a second noise into a 140 Hz low-pass for the rumble. Each layer
     has its own gain into `out`.
   - `applyJet(n, mix, t)`: whine and roar with `setTargetAtTime(…, t, JET_SOUND.spool)`, the rumble with 0.15.
3. Run `node --test tests/*.test.mjs`.

### Task 4: wire it in game.js

**Files:** `game.js`, `strings.js`

1. Imports: `FLYERS` from jet.js, `buildVenomJet` from venommesh.js, and `jetMix, buildJet, applyJet` from sound.js.
2. Set up the state:
   - `PLANE` gains `kind: 'cub', groups: {}`.
   - `buildPlane` sets `PLANE.groups.cub = PLANE.group`.
   - Add `const flyer = () => FLYERS[PLANE.kind];`.
3. In the boarded-plane code, read the flyer table instead of the Cub's constants. That code is `planeCamera`,
   `planeEyeCamera`, `planeSideCamera`, `planeToStand`, `stepPlaneMode`, `planeCrash`, `__mm.planePose` and
   `__mm.plane`.
   - `PLANE_CFG` becomes `flyer().cfg`.
   - `PLANE_STAND` becomes `flyer().stand`.
   - `PLANE_CAMS[v.k]` becomes `flyer().cams[v.k]`.
   - `PLANE_SIDE` becomes `flyer().side`.
   - `CUB_EYE` becomes `flyer().eye`.
   - `planeStart(stand, ground)` also gets `flyer().cfg`.
   - `planeNear()` and `buildPlane` keep the Cub's constants.
4. `jetNear()` has `planeNear`'s guards, measured to `FLYERS.venom.board` with `JET.reachCar` / `reachFoot`. Wire it in
   three places:
   - `contextAction` (game.js:5545): `… || planeNear() || jetNear() ? 'board'`.
   - The board dispatch: `else if (jetNear()) boardPlane('venom')`.
   - The prompt (game.js:5669): `tr('jetPrompt')`.
5. `boardPlane(kind = 'cub')`:
   - Check the near function for that kind.
   - For the venom, `PLANE.groups.venom ??= buildVenomJet()`, added to `ERA.group` on the first build.
   - Set `PLANE.kind = kind`, `PLANE.group = PLANE.groups[kind]`, and `PLANE.group.visible = true`.
   - Toast `tr(kind === 'venom' ? 'jetIn' : 'planeIn')`.
6. `endPlane`, before it redraws the Cub:
   - If `PLANE.kind === 'venom'`: `PLANE.group.visible = false`.
   - Then `PLANE.kind = 'cub'` and `PLANE.group = PLANE.groups.cub`.
7. Make the step and the camera kind-safe:
   - In `stepPlaneMode`, `userData.prop?.rotation`.
   - In `planeCamera`, toggle the `cockpit` plate class only when `PLANE.kind === 'cub'`.
8. Sound:
   - The engine input gets `jet: PLANE.on && PLANE.kind === 'venom'`.
   - In the SFX `engine()`, build `jt = buildJet(a, a.master)`.
   - In `update`, run `jmix = jetMix(input); applyJet(jt, jmix, t)`.
   - `state()` adds `jet: jmix && { ...jmix }`.
9. `__mm.plane()` adds `kind: PLANE.kind`.
10. strings.js, in both the de and en tables, add `jetPrompt` and `jetIn` with the texts in the spec's A14.
11. Run `node --test tests/*.test.mjs`.

### Task 5: browser test and changelog

**Files:** `tests/test_venom_flight.py`, `CHANGELOG.md`

1. Write `tests/test_venom_flight.py`. Copy `open_page` from `tests/test_venom.py` and the `plane_sim` / `plane_pose`
   helpers from `tests/test_plane.py`. Use one page for one test,
   `test_e_by_the_venom_flies_the_jet_with_afterburner_and_back_out`:
   - `__mm.place(-1020, 4712, Math.PI / 2)`, wait frames, press E. Assert `plane()` has `on` True, `kind`
     `"venom"`, and `ground` True, and `venom()` is still `visible`.
   - `plane_sim(page, 10, ["KeyW", "Space"])`: `ground` False.
   - `plane_pose(x=-1300, z=4200, agl=300, v=100, throttle=1)` then `plane_sim(page, 40, ["KeyW"])`: `v > 150`.
   - `audio()["jet"]["gain"]`: `whineGain` + `roarGain` > 0, and `audio()["prop"]["gain"] == 0`.
   - `plane_sim(page, 10, ["KeyW", "KeyN"])`: `planeNitro()["boost"]` and `["flame"]` are True. Record `roarGain`
     before and after N; after is at least 1.5× before.
   - `plane_pose` back on `JET_STAND` with v 0 and agl 0, then press E: `plane()["on"]` is False and `kind` is
     `"cub"`.
   - `pageerror` stays empty.
2. Run only this file: `PW_CDP_ENDPOINT=http://192.168.1.120:9223 pytest tests/test_venom_flight.py -x`. Then run
   `tests/test_plane.py` and `tests/test_venom.py` once, since the shared code changed.
3. CHANGELOG under `[Unreleased]` → `### Added`. Get the timestamp with `TZ=Europe/Zurich date '+%F %H:%M'`. German
   first, then an indented `  - en:` line:
   `` - `<ts>` Die **Venom J-1648** fliegt: <kbd>E</kbd> beim Denkmal in Schupfart, mit **Düsenlärm** und
   **Nachbrenner** auf <kbd>N</kbd>. `` / `` - en: The **Venom J-1648** flies: <kbd>E</kbd> by the display at
   Schupfart, with a **jet roar** and an **afterburner** on <kbd>N</kbd>. ``

### Task 6: verify

**Files:** none (verification only)

- `node --test tests/*.test.mjs` passes.
- The three browser files above pass.
- `git diff --stat` touches only Tasks 1–5's files.
