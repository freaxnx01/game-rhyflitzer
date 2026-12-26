# Hunter Jet Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A flyable Hunter jet, picked in the J list next to the Venom, whose code and mesh load only when it is boarded (#2691).

**Architecture:** `hunter.js` (pure numbers and the flyer row) and `huntermesh.js` (three.js) are reached only through one `import('./huntermesh.js')` in `game.js`. The loaded module registers `FLYERS.hunter`; from then on the existing plane code flies it. A `jet: true` flag in the flyer row replaces `kind === 'venom'` wherever both jets behave the same.

**Tech Stack:** Vanilla ES modules, three.js 0.187, `node --test`, Playwright (pytest). No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-26-hunter-jet-design.md`

## Global Constraints

- No static import of `hunter.js` or `huntermesh.js` from any other root module; only `huntermesh.js` imports `hunter.js`. No `modulepreload` for them.
- `hunter.js` is pure: no three.js, no DOM.
- The Cub and the Venom keep their numbers, meshes, names and draw calls. Their boarding stays synchronous.
- `Object.keys(FLYERS)` in `jet.js` stays `['cub', 'venom']`; an existing test asserts it.
- The player-facing name is "Hunter". No manufacturer name or logo, no asset file, no CREDITS entry.
- The arrester hook stays Venom-only.
- German text uses real umlauts, `ss` instead of `ß`, and capital `Du`.
- Do not run browser tests or start Chromium in the pipeline (`AGENT-NOTES.md`, "No SwiftShader"). The PR's `Tests` workflow runs them; say so in the PR body.
- **A person merges this PR**, after the measurement in Task 5. Never enable auto-merge.
- Find code by the quoted names, not by line number.

## Review Focus

- The player jumps elsewhere or boards another aircraft while the module loads: no late teleport (Task 4, `superseded` test).
- The download fails on bad school Wi-Fi: a message, the player stays put, the next pick retries or tells the player to reload (Task 4, `failed_load` test).
- Two quick picks of the Hunter: seated once, no second build (Task 4, `twice` test).
- From the flying Venom straight into the Hunter and back: the Venom's group is hidden, the car stays where the airfield jump parks it (Task 4, `switch` test).
- The boosted airspeed pegs the cockpit dial (Task 1, gauge test).

---

### Task 1: The Hunter's numbers

**Files:** `hunter.js`, `jet.js`, `jetcockpit.js`, `tests/hunter.test.mjs`, `tests/jet.test.mjs`

- Create: `hunter.js`, `tests/hunter.test.mjs`
- Modify: `jet.js`, `jetcockpit.js`
- Test: `tests/hunter.test.mjs`, `tests/jet.test.mjs`

**Interfaces:**
- Consumes: `JET`, `JET_STAND` (`jet.js`); `PLANE_CAMS`, `PLANE_SIDE` (`plane.js`); `JET_GAUGE`, `cockpitAt` (`jetcockpit.js`).
- Produces in `jet.js`: `jetCams(scale, camSpeedDist)` and `jetSide(scale)`; `JET_CAMS = jetCams(1.4, 0.03)`, `JET_SIDE = jetSide(1.4)`, values unchanged. `FLYERS.venom` gains `jet: true`.
- Produces in `jetcockpit.js`: `cockpitAt(eye, wing = { dx0: -3.00, dx1: -0.50, sweep: 0.68 })`; only `wingTops` reads `wing`.
- Produces in `hunter.js`: `HUNTER`, `HUNTER_JET`, `HUNTER_EYE`, `HUNTER_COCKPIT`, `HUNTER_FLYER`, `HUNTER_ATLAS`, `bodyRadius(x)`, `wingOutline(panel)`, `skinUV(x, z, up)`, `tileUV(name)`.

- [ ] **Step 1: Write the failing tests.** `tests/hunter.test.mjs`:

```js
// #2691: the Hunter's numbers -- pure, `node --test tests/hunter.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HUNTER, HUNTER_JET, HUNTER_EYE, HUNTER_COCKPIT, HUNTER_FLYER, HUNTER_ATLAS, bodyRadius, wingOutline, skinUV, tileUV } from '../hunter.js';
import { JET, JET_STAND } from '../jet.js';
import { planeStart, stepPlane, looping } from '../plane.js';
import { PLANE_NITRO } from '../planenitro.js';

const DT = 1 / 60;
const close = (a, b, eps, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} vs ${b}`);
const run = (s, input, secs, cfg) => { for (let i = 0; i < Math.round(secs * 60); i++) s = stepPlane(s, input, DT, 0, cfg); return s; };
const air = (o) => ({ x: 0, z: 0, y: 400, th: 0, v: 100, vy: 0, pitch: JET.trim, roll: 0, throttle: 1, ground: false, stalled: false, ...o });
const FULL = { throttle: 1, bank: 0, pitch: 0 };

test('HUNTER_JET_levelFullThrottle_isFasterThanTheVenom', () => {
  const hunter = run(air(), FULL, 60, HUNTER_JET).v, venom = run(air(), FULL, 60, JET).v;
  assert.ok(hunter > venom + 25, `${hunter} vs ${venom}`);
  close(hunter, 203, 3);
});
test('HUNTER_JET_fromItsStand_liftsOffWellInsideTheStrip', () => {
  let s = planeStart({ x: 0, z: 0, th: 0 }, 0, HUNTER_JET), t = 0;
  while (s.ground && t < 20) { s = stepPlane(s, { throttle: 1, bank: 0, pitch: 1 }, DT, 0, HUNTER_JET); t += DT; }
  assert.ok(!s.ground && s.x < 150, `${s.x} m`);
});
test('HUNTER_JET_slowFlight_needsMoreSpeedThanTheVenom', () => {
  for (const k of ['vRotate', 'vLiftAuto', 'vStall', 'vFull', 'vLoop']) assert.ok(HUNTER_JET[k] > JET[k], k);
});
test('HUNTER_JET_fullRoll_isQuickerThanTheVenom', () => {
  const secs = (cfg) => { let s = air({ v: 120 }), t = 0, turned = 0; while (turned < 2 * Math.PI && t < 20) { s = stepPlane(s, { throttle: 1, bank: 1, pitch: 0 }, DT, 0, cfg); turned += s.rollRate * DT; t += DT; } return t; };
  assert.ok(secs(HUNTER_JET) < secs(JET) - 0.5);
});
test('HUNTER_JET_pullHeldAt95_loopsWithoutStalling', () => {
  let s = air({ v: 95, throttle: 0.6 }), slowest = Infinity, looped = false;
  for (let i = 0; i < 12 * 60; i++) { s = stepPlane(s, { throttle: 0, bank: 0, pitch: 1 }, DT, 0, HUNTER_JET); looped ||= looping(s, HUNTER_JET); slowest = Math.min(slowest, s.v); }
  assert.ok(looped && slowest > HUNTER_JET.vFull, `slowest ${slowest}`);
});
test('HUNTER_FLYER_boostedTopSpeed_staysOnTheAirspeedDial', () => {
  const top = HUNTER_JET.accel * PLANE_NITRO.thrustMul / HUNTER_JET.drag * 3.6;
  assert.equal(HUNTER_FLYER.gauge.vMax, 1200);
  assert.ok(top < HUNTER_FLYER.gauge.vMax, `${top} km/h`);
});
test('HUNTER_FLYER_row_isAJetWithoutABoardingPoint', () => {
  assert.equal(HUNTER_FLYER.jet, true);
  assert.equal(HUNTER_FLYER.board, undefined);
  assert.equal(HUNTER_FLYER.cfg, HUNTER_JET);
  assert.equal(HUNTER_FLYER.stand, JET_STAND);
  assert.equal(HUNTER_FLYER.eye, HUNTER_EYE);
  assert.deepEqual(Object.keys(HUNTER_FLYER.probe), ['panelTop', 'topRail', 'sight', 'noseEnd']);
  assert.deepEqual(Object.keys(HUNTER_FLYER.cams), ['chase', 'near', 'drone']);
  assert.ok(HUNTER_FLYER.cams.near.camDist > HUNTER.length / 2 + 4, 'the near camera stays clear of the tail');
});
test('HUNTER_sizes_makeAHunterAndNotAVenom', () => {
  const { wing, body, gear, fin } = HUNTER;
  close((Math.atan2(wing.root[0] - wing.tip[0], wing.half) * 180) / Math.PI, 35, 0.5, 'leading-edge sweep');
  assert.ok(HUNTER.length > 2 * wing.half, 'longer than wide');
  close(body.profile.at(-1)[0] - body.profile[0][0], HUNTER.length, 1e-9);
  close(Math.max(...fin.outline.map(([, y]) => y)), HUNTER.top, 1e-9);
  assert.ok(HUNTER_JET.topH >= HUNTER.top);
  assert.ok(gear.main.x < 0 && gear.nose.x > 0, 'the weight sits between the wheels');
  assert.ok(body.axis - bodyRadius(0) > 0.8, 'the belly is clear of the grass');
});
test('bodyRadius_alongTheFuselage_interpolatesAndEndsAtItsTips', () => {
  assert.equal(bodyRadius(-7.01), 0);
  assert.equal(bodyRadius(7.01), 0);
  close(bodyRadius(0), 0.74, 1e-9);
  close(bodyRadius(1.5), 0.72, 1e-9);
});
test('wingOutline_isSymmetricAndSpansTheWing', () => {
  const pts = wingOutline(HUNTER.wing);
  assert.equal(pts.length, 6);
  for (const [x, z] of pts) assert.ok(pts.some(([a, b]) => a === x && Math.abs(b + z) < 1e-9), `${x},${z}`);
  assert.equal(Math.max(...pts.map(([, z]) => z)), HUNTER.wing.half);
});
test('HUNTER_EYE_sitsInTheCanopyAndTheCabinInsideTheNose', () => {
  assert.equal(HUNTER_EYE.z, 0);
  assert.ok(Math.abs(HUNTER_EYE.x - HUNTER.canopy.x) < HUNTER.canopy.len / 2);
  assert.ok(HUNTER_EYE.y > HUNTER.body.axis + bodyRadius(HUNTER_EYE.x));
  assert.ok(HUNTER_COCKPIT.noseDeck.x1 < HUNTER.length / 2);
});
test('HUNTER_ATLAS_everyPointOfTheJet_landsInItsOwnHalf', () => {
  const v = (y) => 1 - y / HUNTER_ATLAS.h;
  for (const x of [-7, 0, 7]) for (const z of [-5.13, 0, 5.13]) {
    const top = skinUV(x, z, true), belly = skinUV(x, z, false);
    assert.ok(top.u >= 0 && top.u <= 1 && top.v <= 1 && top.v >= v(HUNTER_ATLAS.top[3]) - 1e-9);
    assert.ok(belly.v <= v(HUNTER_ATLAS.belly[1]) + 1e-9 && belly.v >= v(HUNTER_ATLAS.belly[1] + HUNTER_ATLAS.belly[3]) - 1e-9);
  }
  for (const name of ['flash', 'reg', 'white']) { const t = tileUV(name); assert.ok(t.u0 < t.u1 && t.v0 < t.v1 && t.v1 <= v(832) + 1e-9, name); }
});
```

In `tests/jet.test.mjs`, add to the test `FLYERS: the Cub row is the Cub's own constants…`:

```js
  assert.equal(FLYERS.venom.jet, true);   // #2691: what both jets share is asked of this flag
  assert.equal(FLYERS.cub.jet, undefined);
```

- [ ] **Step 2: Run them.** `node --test tests/hunter.test.mjs tests/jet.test.mjs` — expected: FAIL, `hunter.js` not found and `FLYERS.venom.jet` undefined.

- [ ] **Step 3: Refactor `jet.js` and `jetcockpit.js`** as in Interfaces. In `cockpitAt` only the `wingTops` line changes: `side(wing.dx0, wing.dx1, -0.80, -0.74, s * 0.35, s * 3.00)` with `sweep: wing.sweep`.

- [ ] **Step 4: Write `hunter.js`** with exactly these values. The frame: +x to the nose, y up from the ground under the wheels, z across the span, origin mid-length.

```js
export const HUNTER = {
  length: 14, top: 4.0,
  body: { axis: 1.75, profile: [[-7, 0.34], [-5.4, 0.5], [-3, 0.66], [0, 0.74], [3, 0.7], [4.6, 0.58], [5.8, 0.42], [6.6, 0.2], [7, 0.03]] },   // [x, radius], tail to nose
  canopy: { x: 4.1, len: 2.3, w: 0.8, h: 0.55 },
  wing: { y: 1.7, t: 0.2, half: 5.13, root: [2.4, -1.9], tip: [-1.2, -2.7] },          // [leading x, trailing x]; 35 degrees of sweep
  tailplane: { y: 2.75, t: 0.1, half: 1.85, root: [-5.1, -6.3], tip: [-6.3, -6.9] },
  fin: { t: 0.14, outline: [[-3.9, 2.2], [-5.9, 4.0], [-6.9, 4.0], [-6.5, 2.0]] },     // [x, y]
  intake: { x0: 0.6, x1: 2.0, y: 1.7, h: 0.5, z0: 0.55, z1: 1.25, lip: 0.04 },         // one per wing root; lip = the dark mouth's depth
  blister: { x: 2.9, y: 1.15, z: 0.42, len: 1.6, r: 0.22 },
  gear: { nose: { x: 4.3, r: 0.28 }, main: { x: -0.9, z: 2.2, r: 0.38 } },
  flame: { x: -7, y: 1.75 },
  flash: { x: -6.15, y: 3.2, size: 0.55 }, reg: { x: -3.6, y: 1.8, w: 1.3, h: 0.33, text: 'J-4291' },
  roundel: { x: -1.2, z: 3.4, r: 0.55 }, cross: { x: -1, arm: 3.2, thick: 1.4 },       // painted into the atlas, metres
  colours: { grey: '#4c5257', green: '#47523f', red: '#c8302a', white: '#f4f2ea', canopy: '#a9c4d2', dark: '#15161a', mount: '#a9b7c6', tyre: '#1c1c1c', body: '#4c5257' },
};
export const HUNTER_JET = { ...JET, accel: 13, drag: 0.0625, vRotate: 42, vLiftAuto: 52, vStall: 35, vFull: 50,
  rollRateMax: 1.8, rollSpin: 3, vLoop: 90, loopRate: 0.75, vRoll: 50, topH: 4.0 };
// one 1024 x 1024 canvas: the camouflage seen from above, the red belly seen from above, then the small tiles [x, y, w, h]
export const HUNTER_ATLAS = { w: 1024, h: 1024, top: [0, 0, 1024, 416], belly: [0, 416, 1024, 416],
  tiles: { flash: [0, 832, 192, 192], reg: [192, 832, 512, 128], white: [960, 960, 64, 64] } };
```

  - `bodyRadius(x)`: linear between profile points, 0 outside.
  - `wingOutline(panel)`: six `[x, z]` points: port tip leading, root leading, starboard tip leading, starboard tip trailing, root trailing, port tip trailing. Used for the wing and the tailplane.
  - `skinUV(x, z, up)`: planar from above into `top` or `belly`; x −7..7 maps to the region's width, z −`wing.half`..`wing.half` to its height; `v = 1 - pixelY / h`.
  - `tileUV(name)`: `{ u0, v0, u1, v1 }`, as `venom.js` does.
  - `HUNTER_EYE = { x: 3.9, y: HUNTER.body.axis + bodyRadius(3.9) + 0.2, z: 0 }`.
  - `HUNTER_COCKPIT = cockpitAt(HUNTER_EYE, { dx0: -5.8, dx1: -1.7, sweep: 1.86 })`: the wing tops stand where the real wing root is.
  - `HUNTER_FLYER = { cfg: HUNTER_JET, stand: JET_STAND, cams: jetCams(1.9, 0.024), side: jetSide(1.9), eye: HUNTER_EYE, gauge: { ...JET_GAUGE, vMax: 1200 }, probe: HUNTER_COCKPIT.probe, jet: true }`.

- [ ] **Step 5: Run** `node --test tests/hunter.test.mjs tests/jet.test.mjs tests/jetcockpit.test.mjs tests/venom.test.mjs` — expected: PASS.
- [ ] **Step 6: Commit** `feat(plane): the Hunter's numbers and flyer row (#2691)`.

### Task 2: The Hunter's mesh and cockpit

**Files:** `huntermesh.js`, `venommesh.js`, `venomcockpit.js`, `tests/hunter.test.mjs`

- Create: `huntermesh.js`
- Modify: `venommesh.js`, `venomcockpit.js`
- Test: `tests/hunter.test.mjs` (source checks); Task 4's browser tests check the meshes.

**Interfaces:**
- Consumes: everything Task 1 produces; `box, bar, slab` from `planemesh.js`.
- Produces: `venommesh.js` exports `jetFlame({ x, y })`; the Venom calls `jetFlame({ x: cfg.pod.x0, y: cfg.belly + cfg.pod.h / 2 })`. `venomcockpit.js`: `buildJetCockpit(cfg = VENOM, cabinAt = cockpitAt(JET_EYE))`; `cfg` supplies `colours.body` and `colours.red`.
- Produces: `huntermesh.js` exports `buildHunterJet() -> THREE.Group` and re-exports `HUNTER_FLYER`.

- [ ] **Step 1: Write the failing test** in `tests/hunter.test.mjs` (add `readFileSync`, `readdirSync` from `node:fs`):

```js
const ROOT = new URL('../', import.meta.url);
const text = (f) => readFileSync(new URL(f, ROOT), 'utf8');
test('hunterModules_noStaticImport_reachesThemFromTheStart', () => {
  for (const f of readdirSync(ROOT).filter((n) => n.endsWith('.js') && n !== 'huntermesh.js'))
    assert.doesNotMatch(text(f), /^\s*(import|export)\b[^;(]*from\s*['"]\.\/hunter(mesh)?\.js['"]/m, f);
  assert.doesNotMatch(text('index.html'), /hunter(mesh)?\.js/);
});
test('hunterModules_together_staySmall', () => {
  assert.ok(text('hunter.js').length + text('huntermesh.js').length < 40000);
  assert.match(text('huntermesh.js'), /export \{ HUNTER_FLYER \} from '\.\/hunter\.js'/);
});
```

- [ ] **Step 2: Run** `node --test tests/hunter.test.mjs` — expected: FAIL, `huntermesh.js` not found.
- [ ] **Step 3: Parameterise** `jetFlame` and `buildJetCockpit` as in Interfaces. The Venom's result must not change.
- [ ] **Step 4: Write `huntermesh.js`.** Group contract, the same as `buildVenomJet`, because `game.js` reads it:
  - group `name = 'hunterjet'`, `rotation.order = 'YZX'`, origin on the ground under the wheels. No sunk frame: `HUNTER`'s y is already measured from the wheels.
  - children: mesh `hunterjet-body` (casts a shadow), group `hunterjet-gearbay` holding mesh `hunterjet-gear` (casts a shadow), mesh `hunterjet-paint`, the flame, and group `hunterjet-cockpit` (hidden) holding `buildJetCockpit(HUNTER, HUNTER_COCKPIT).group`.
  - `userData`: `role: 'hunterjet'`, `flame`, `cockpit`, `needles`, `gear` (the bay group), `aroundEye: [body, paint]`, `tris`. No `prop`.
  - Outside views draw exactly 3 meshes with the gear down; the cockpit view draws 7.

  Body, one merged geometry with `position, normal, uv, color`, non-indexed, on one `MeshLambertMaterial({ map, vertexColors: true, side: DoubleSide })`:
  - **skinned** parts (vertex colour white, uv from `skinUV`): fuselage lathe (16 segments, one ring per profile point, tail to nose so the normals point out, a flat cap at the tail), wing and tailplane (extruded `wingOutline`, centred on their `y`), fin (extruded outline, centred on z 0), blisters (scaled spheres).
  - Choose the half per triangle from its **face** normal: `up = ny > -0.15`. All three corners use the same half.
  - **plain** parts (uv at the centre of the `white` tile, vertex colour from `HUNTER.colours`): canopy (upper half of a sphere, centred at `bodyTop(canopy.x) - 0.1`, `canopy.h` high), the two intakes (`grey`) each with a `dark` mouth on its front face, a `dark` disc of radius 0.28 on the tail cap.

  Gear: nose leg from the wheel's centre to `axis - bodyRadius(4.3) + 0.1`, main legs up to the wing's underside, radius 0.06, colour `mount`; wheels 0.16 and 0.2 wide, colour `tyre`. Same material type as the Venom's body (vertex colours only).

  Paint: the fin flash on both sides (0.01 m proud), and the registration on both sides of the rear fuselage at `z = ±(bodyRadius(-3.0) + 0.01)`, turned with the taper: `ry = -0.067` starboard, `Math.PI + 0.067` port, so it reads left to right on both sides. Material: the atlas with `alphaTest: 0.5`.

  Atlas canvas, drawn once in `buildHunterJet`, sRGB, anisotropy 4:
  - `top`: fill `grey`; then these `green` ellipses, metres `[x, z, rx, rz, angle]`: `[4.8, 0.2, 1.3, 0.5, 0.4]`, `[1.6, -0.5, 1.5, 0.6, -0.5]`, `[-1.5, 0.5, 1.4, 0.6, 0.6]`, `[-4.6, -0.2, 1.2, 0.5, -0.4]`, `[-0.3, 2.4, 1.4, 0.7, 0.9]`, `[-2.0, 4.6, 1.0, 0.6, 0.7]`, `[-0.3, -2.6, 1.4, 0.7, -0.9]`, `[-2.0, -4.5, 1.0, 0.6, -0.7]`, `[-6.2, 1.2, 0.8, 0.5, 0.5]`, `[-6.2, -1.2, 0.8, 0.5, -0.5]`; then a roundel at z ±3.4 (red disc of radius `roundel.r`, white cross, arm 0.66 r, thickness 0.4 r).
  - `belly`: fill `red`; then a white cross centred on `(cross.x, 0)`, both bars `2 * arm` long and `thick` wide.
  - x and z have different pixels per metre (1024/14 and 416/10.26): scale the context per region so circles come out round on the jet, and clip each region.
  - tiles: `flash` is a red square with a white cross; `reg` is `HUNTER.reg.text` in `#eceae2` on transparent; `white` is plain white.

- [ ] **Step 5: Run** `node --test tests/hunter.test.mjs tests/venom.test.mjs tests/jetcockpit.test.mjs` and `node --check huntermesh.js` — expected: PASS.
- [ ] **Step 6: Commit** `feat(plane): the Hunter's mesh, livery and cockpit (#2691)`.

### Task 3: Boarding on demand, the J row and the shared jet behaviour

**Files:** `game.js`, `pedia.js`, `strings.js`, `tests/hunter.test.mjs`, `tests/pedia.test.mjs`, `tests/strings.test.mjs`

- Modify: `game.js`, `pedia.js`, `strings.js`
- Test: `tests/hunter.test.mjs`, `tests/pedia.test.mjs`, `tests/strings.test.mjs`

**Interfaces:**
- Consumes: `buildHunterJet`, `HUNTER_FLYER` from `huntermesh.js`; `FLYERS.*.jet`.
- Produces: J rows with `plane: 'hunter'`; test hook `window.__mm.hunter() -> { loaded: boolean, loading: boolean }`.

- [ ] **Step 1: Write the failing tests.**

`tests/pedia.test.mjs`, in `pediaStart_flying_opensAtTheAircraftsEntry`: `assert.equal(pediaStart({ kind: 'hunter', last: 'blitz', ids }), 'venomhud');`

`tests/strings.test.mjs`: in `plane hints name the flight-sim keys (#1955)` extend both lists to `['planeIn', 'jetIn', 'hunterIn']`.

`tests/hunter.test.mjs` (import `STRINGS` from `../strings.js`, `kmh5` from `../pedia.js`):

```js
test('hunterStrings_boardingHint_namesTheRealLiftOffSpeed', () => {
  for (const l of ['de', 'en']) {
    assert.ok(STRINGS[l].hunterIn.includes(`${kmh5(HUNTER_JET.vRotate)} km/h`), l);
    for (const k of ['jumpHunter', 'hunterLoading', 'hunterFailed']) assert.match(STRINGS[l][k], /Hunter/, `${l} ${k}`);
    for (const k of ['jumpHunter', 'hunterIn', 'hunterLoading', 'hunterFailed']) assert.doesNotMatch(STRINGS[l][k], /Hawker/);
  }
});
test('game_loadsTheHunter_onlyThroughOneDynamicImport', () => {
  assert.equal(text('game.js').match(/import\('\.\/huntermesh\.js'\)/g)?.length, 1);
});
```

- [ ] **Step 2: Run** `node --test tests/hunter.test.mjs tests/pedia.test.mjs tests/strings.test.mjs` — expected: FAIL on the new assertions.

- [ ] **Step 3: Strings and Pedia.** Put them next to `jumpVenom` / `jetIn`. `pediaStart` returns `'venomhud'` for `'hunter'` too.

| key | de | en |
|---|---|---|
| `jumpHunter` | `Hunter (startbereit)` | `Hunter (ready for take-off)` |
| `hunterIn` | `Leertaste gibt Schub, ↓ hebt ab 155 km/h ab, N gibt Extraschub` | `Space opens the throttle, ↓ lifts her off from 155 km/h, N gives extra thrust` |
| `hunterLoading` | `Der Hunter rollt an …` | `The Hunter is rolling out …` |
| `hunterFailed` | `Der Hunter liess sich nicht laden. Versuch es nochmals oder lade die Seite neu.` | `The Hunter could not be loaded. Try again or reload the page.` |

- [ ] **Step 4: The loader** in `game.js`, next to `jumpToPlane`:

```js
// #2691: the Hunter's numbers and meshes are one dynamic import, fetched on its first pick -- nothing of it is in the start
const HUNTER_S = { mod: null, load: null, ask: 0 };
// what the player is doing: any change while the download runs cancels the late seat
const playerDoes = () => JSON.stringify([LAST_JUMP, PLANE.on, PLANE.kind, FLY.on, TRAIN.on, FOOT.on, R.state, ERA.on, !!NET.session]);
function loadHunter() {
  HUNTER_S.load ??= import('./huntermesh.js')
    .then((mod) => { HUNTER_S.mod = mod; FLYERS.hunter = mod.HUNTER_FLYER; })
    .finally(() => { HUNTER_S.load = null; });   // a failed load may be tried again
  return HUNTER_S.load;
}
// the pick waits for the download; whatever the player did in the meantime wins over a late seat
async function jumpToHunter(r) {
  const ask = ++HUNTER_S.ask, before = playerDoes();
  closeJump(); toast(tr('hunterLoading'));
  console.info('Loading the Hunter on its first boarding.');
  try { await loadHunter(); } catch (e) {
    console.warn('The Hunter could not be loaded:', e);
    if (ask === HUNTER_S.ask) toast(tr('hunterFailed'));
    return;
  }
  console.info('The Hunter is loaded.');
  if (ask !== HUNTER_S.ask || playerDoes() !== before) return;
  jumpToPlane(r);
}
```

  `jumpToPlane(r)` starts with `if (r.plane === 'hunter' && !HUNTER_S.mod && !NET.session && !deliveryActive()) { jumpToHunter(r); return; }`: in a session or a delivery nobody is seated anyway, so nothing is loaded and the pick behaves as the Venom's does there. Then `HUNTER_S.ask++` (a pick of another aircraft cancels a waiting one). Its last line's `r.plane === 'cub' || VENOM_S` becomes `r.plane !== 'venom' || VENOM_S`. Both callers (`pickJump`, `testhubGo`) stay as they are. Add the test hook from Interfaces.

- [ ] **Step 5: The branches on the kind.**
  - J rows: `['cub', 'venom', 'hunter']`, the name from `const PLANE_ROWS = { cub: 'jumpCub', venom: 'jumpVenom', hunter: 'jumpHunter' }`.
  - `seatInPlane`: the toast from `const PLANE_IN = { cub: 'planeIn', venom: 'jetIn', hunter: 'hunterIn' }`.
  - `seatInPlaneAt`: beside the Venom's line, `if (kind === 'hunter' && !PLANE.groups.hunter) ERA.group.add(PLANE.groups.hunter = HUNTER_S.mod.buildHunterJet());`
  - `const flyingJet = () => PLANE.on && !!flyer().jet;` next to `flyer`. It replaces `PLANE.kind === 'venom'` in: the sound input's `jet:`, `syncJetHudClass`, `hudDial`, the `venom` constant in `stepPlanePlate` (rename it `jet`), and the two `say(…)` lines for `venomBurner` and `venomTakeoff`.
  - Unchanged, still Venom-only: `PLANE.landing = …`, the `carrierHook` call, the `hook:` test hook, `jetNear`.
  - Extend the `PLANE` comment's kinds to `'cub' | 'venom' | 'hunter'`.

- [ ] **Step 6: Run** `node --test tests/*.test.mjs` — expected: PASS.
- [ ] **Step 7: Commit** `feat(plane): board the Hunter from the J list, loaded on demand (#2691)`.

### Task 4: Browser tests and the changelog

**Files:** `tests/test_hunter.py`, `tests/test_jump.py`, `CHANGELOG.md`

- Create: `tests/test_hunter.py`
- Modify: `tests/test_jump.py`, `CHANGELOG.md`

**Interfaces:**
- Consumes: `open_page`, `plane`, `plane_sim`, `plane_pose`, `jump_into`, `needs_world`, `FRAMES` from `test_plane.py`; hooks `__mm.hunter()`, `plane()`, `cockpitNdc()`, `jetHud()`, `planeNitro()`.

Rows are picked with the query `Hunter (`. After a pick wait for `() => window.__mm.plane().kind === 'hunter'`. Hold a download back with `page.route("**/huntermesh.js", …)`, keeping the route object and calling `continue_()` later.

- [ ] **Step 1: Write the tests.**
  - `test_nothing_of_the_hunter_loads_before_it_is_picked`: record request URLs from before `goto` (open the page as `test_plane.open_page` does, with the listener attached first). After the start, and after boarding Cub and Venom, no URL contains `/hunter`. After the Hunter pick exactly one `/huntermesh.js` and one `/hunter.js`.
  - `test_the_hunter_boards_flies_and_shows_its_cockpit`: after the pick `on`, `ground`, `v == 0`, `gear is True`, `drawCalls == 3`; on the runway stand (within 1 m of `stand`); `groups.venom` is not true. In the cockpit view: `cockpit`, `drawCalls == 7`, `jetHud().on`, the `topRail` NDC in 0.5..1 and `panelTop` in -1..0. `plane_sim(10, ["Space", "KeyS"])` leaves the ground; posed at 300 m and 100 m/s, 40 s of `Space` exceed 185 m/s with `gear is False`. With `KeyN` held the nitro reports `boost` and `flame` in the chase view. No page errors.
  - `test_switch_from_the_venom_and_back`: Venom, Hunter, Venom. Each time only the boarded group is visible, the car's parked pose is the same (within 1 m), and the second Venom pick needs no new request.
  - `test_picked_twice_while_loading_it_boards_once`: hold the route, pick twice, release. One `huntermesh.js` request, `kind == 'hunter'`, no page errors.
  - `test_a_superseded_pick_never_seats_late`: hold the route, pick the Hunter, then jump to `Volg`; note `car()`, release, wait for `hunter().loaded` and `FRAMES`. The plane is off and the car within 5 m of the noted spot.
  - `test_going_on_foot_while_loading_cancels_the_seat`: hold the route, pick the Hunter, get out of the car the way `tests/test_foot.py` does (or the nearest existing on-foot test), release. After `hunter().loaded` and `FRAMES` the plane is off and the player still on foot.
  - `test_a_failed_load_says_so_and_can_be_retried`: abort the route once. The toast shows `STRINGS.en.hunterFailed`, `plane().on` is false, the car has not moved more than 5 m. Then `unroute` and pick again. Chromium may keep a failed module in its module map: accept either `kind == 'hunter'` or the same toast again, never a page error or a stuck `loading`.
- [ ] **Step 2: `tests/test_jump.py`.** Its expectations are already out of date on `main`: the Cub and Venom rows (added to `game.js` on 2026-12-21) were never counted. `ALL_ROWS` sums to 53, the list has 51 landmarks, the crash yard, the Cub, the Venom and the Random spot = 55, and 56 with the Hunter. Add `+ 3` and "#2691: + the Super Cub, Venom and Hunter ready for take-off" to its comment. In `test_flugplatz_schupfart_is_listed_and_jumpable`, insert between `Venom J-1648` and `Random spot`:

```python
{"n": "Super Cub (ready for take-off)", "g": "Schupfart", "modern": True}, {"n": "Venom (ready for take-off)", "g": "Schupfart", "modern": True}, {"n": "Hunter (ready for take-off)", "g": "Schupfart", "modern": True},
```

  Mention in the PR body that this also repairs the two stale expectations.
- [ ] **Step 3: `CHANGELOG.md`**, newest first under `[Unreleased]` → `### Added`, with the time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<timestamp>` Neben der Venom gibt es jetzt einen zweiten Jet der Schweizer Luftwaffe: den **Hunter**. Drück <kbd>J</kbd> und wähl **Hunter (startbereit)**. Er ist schneller als die Venom, rollt flinker und trägt Tarnfarben mit einem grossen **Schweizerkreuz** auf dem roten Bauch.
  - en: Beside the Venom there is now a second Swiss Air Force jet: the **Hunter**. Press <kbd>J</kbd> and pick **Hunter (ready for take-off)**. She is faster than the Venom, rolls quicker and wears camouflage with a big **Swiss cross** on her red belly.
```

- [ ] **Step 4: Check** `python3 -m py_compile tests/test_hunter.py tests/test_jump.py` and `node --test tests/*.test.mjs` — expected: both clean. Do not run the browser tests here.
- [ ] **Step 5: Commit** `test(plane): the Hunter in the browser, changelog (#2691)`, push, and open the draft PR. The PR's `Tests` run is the evidence for the browser tests; fix red shards in the PR.

### Task 5: Load time and memory against main, before the merge

**Files:** none (verification only)

The pipeline has no GPU browser and must not attempt this. Its part is the PR body: a section "Before the merge" that says **not measured yet**, with the two steps below copied as a checklist for the maintainer.

- [ ] **Step 1 (maintainer): the start, `main` against the branch.** One checkout each, same GPU browser (`PW_CDP_ENDPOINT` from direnv), three runs per side, compare medians:

```bash
python3 tools/load_peak.py                                                   # sampled peak and settled heap
python3 scripts/perfprobe.py --out /tmp/hunter-<side>-<run> --profile phone  # ms to start and world, bytes, heap
```

  Expected: no difference beyond the spread between runs of the same side, and a few KB more source for the loader, the strings and the small `jet.js`/`jetcockpit.js`/`venommesh.js` changes. No request for `hunter.js` or `huntermesh.js`.
- [ ] **Step 2 (maintainer): the boarding.** In one page, read `performance.memory.usedJSHeapSize` after boarding the Venom and again after boarding the Hunter; note the time from the pick to the seat. Look at the jet from all five views.
- [ ] **Step 3 (maintainer):** write the numbers into the PR, then merge.
