# F/A-18 Hornet Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A flyable F/A-18 Hornet, picked in the J list after the Hunter, that catches the wires and uses the catapult of the Rhine carrier (#2692).

**Architecture:** `hornet.js` (pure numbers and the flyer row) and `hornetmesh.js` (three.js) are reached only through one `import('./hornetmesh.js')` in `game.js`. The Hunter's loader becomes a table with one entry per lazily loaded jet. A `hook: true` flag in the flyer row replaces `kind === 'venom'` in the arrester-hook code.

**Tech Stack:** Vanilla ES modules, three.js 0.187, `node --test`, Playwright (pytest). No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-26-hornet-jet-design.md`

## Global Constraints

- **Requires #2691 (Hunter) on `main`.** Before Task 1 check that these exist: `hunter.js`, `huntermesh.js`, `jetCams` and `jetSide` in `jet.js`, `cockpitAt(eye, wing)` in `jetcockpit.js`, an exported `jetFlame({ x, y })` in `venommesh.js`, `buildJetCockpit(cfg, cabinAt)` in `venomcockpit.js`, `HUNTER_S`, `loadHunter`, `jumpToHunter`, `flyingJet`, `PLANE_ROWS` and `PLANE_IN` in `game.js`. If one was merged under another name, use that name. If the Hunter is not merged, stop and say so; do not build its parts here.
- No static import of `hornet.js` or `hornetmesh.js` from any other root module; only `hornetmesh.js` imports `hornet.js`. No `modulepreload`. Neither module imports `hunter.js` or `huntermesh.js`.
- `hornet.js` is pure: no three.js, no DOM.
- The Cub, the Venom and the Hunter keep their numbers, meshes, draw calls and behaviour. The Hunter gets no hook. `carrier.js` and `carriermesh.js` stay unchanged.
- `Object.keys(FLYERS)` in `jet.js` stays `['cub', 'venom']`.
- The player-facing name is "F/A-18 Hornet". No manufacturer name or logo, no asset file, no CREDITS entry.
- German text uses real umlauts, `ss` instead of `ß`, and capital `Du`.
- Do not run browser tests or start Chromium in the pipeline (`AGENT-NOTES.md`, "No SwiftShader"). The PR's `Tests` workflow runs them; say so in the PR body.
- Find code by the quoted names, not by line number.

## Review Focus

- The player picks the Hunter, then the Hornet while the Hunter still loads: only the Hornet is boarded (Task 4, `last_pick_wins` test).
- The hook flag must not leak to the Hunter or the Cub (Task 4, `hunter_still_rolls_out` test; Task 1, flag test).
- The boosted airspeed must stay on the 1200 km/h dials (Task 1, dial test).
- Both flames flicker along the jet, not upwards, and the Venom's and Hunter's flame is unchanged (Task 2).
- The hook is not drawn at the airfield or in the cruise, only near the carrier (Task 4, `hook_shows` test).

---

### Task 1: The Hornet's numbers and the hook flag

**Files:** `hornet.js`, `jet.js`, `tests/hornet.test.mjs`, `tests/jet.test.mjs`

- Create: `hornet.js`, `tests/hornet.test.mjs`
- Modify: `jet.js`
- Test: `tests/hornet.test.mjs`, `tests/jet.test.mjs`

**Interfaces:**
- Consumes: `JET`, `JET_STAND`, `jetCams`, `jetSide` (`jet.js`); `JET_GAUGE`, `cockpitAt` (`jetcockpit.js`).
- Produces in `jet.js`: `FLYERS.venom` gains `hook: true`.
- Produces in `hornet.js`: `HORNET`, `HORNET_JET`, `HORNET_EYE`, `HORNET_COCKPIT`, `HORNET_FLYER`, `HORNET_ATLAS`, `bodySection(x) -> { hw, hh, y }`, `panelOutline(panel, side) -> [x, z][]`, `tileUV(name) -> { u0, v0, u1, v1 }`.

- [ ] **Step 1: Write the failing tests.** `tests/hornet.test.mjs`:

```js
// #2692: the Hornet's numbers -- pure, `node --test tests/hornet.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HORNET, HORNET_JET, HORNET_EYE, HORNET_COCKPIT, HORNET_FLYER, HORNET_ATLAS, bodySection, panelOutline, tileUV } from '../hornet.js';
import { HUNTER_JET, HUNTER_FLYER } from '../hunter.js';
import { JET, JET_STAND, FLYERS } from '../jet.js';
import { planeStart, stepPlane, looping } from '../plane.js';
import { PLANE_NITRO } from '../planenitro.js';
import { CARRIER, catapultAccel, catapultStart, deckPoint, deckY, onDeck, wireCaught } from '../carrier.js';

const DT = 1 / 60, DECK = deckY();
const close = (a, b, eps, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} vs ${b}`);
const run = (s, input, secs, cfg) => { for (let i = 0; i < Math.round(secs * 60); i++) s = stepPlane(s, input, DT, 0, cfg); return s; };
const air = (o) => ({ x: 0, z: 0, y: 400, th: 0, v: 100, vy: 0, pitch: JET.trim, roll: 0, throttle: 1, ground: false, stalled: false, ...o });
const FULL = { throttle: 1, bank: 0, pitch: 0 };

test('HORNET_JET_levelFullThrottle_isTheFastestOfTheJets', () => {
  const [hornet, hunter] = [HORNET_JET, HUNTER_JET].map((cfg) => run(air(), FULL, 60, cfg).v);
  assert.ok(hornet > hunter + 5, `${hornet} vs ${hunter}`);
  close(hornet, 212.5, 3);
});
test('HORNET_JET_from60To150_acceleratesQuickerThanTheHunter', () => {
  const secs = (cfg) => { let s = air({ v: 60 }), t = 0; while (s.v < 150 && t < 60) { s = stepPlane(s, FULL, DT, 0, cfg); t += DT; } return t; };
  assert.ok(secs(HORNET_JET) < secs(HUNTER_JET) - 2);
});
test('HORNET_JET_fullRoll_isQuickerThanTheHunter', () => {
  const secs = (cfg) => { let s = air({ v: 120 }), t = 0, turned = 0; while (turned < 2 * Math.PI && t < 20) { s = stepPlane(s, { throttle: 1, bank: 1, pitch: 0 }, DT, 0, cfg); turned += s.rollRate * DT; t += DT; } return t; };
  assert.ok(secs(HORNET_JET) < secs(HUNTER_JET) - 0.25);
});
test('HORNET_JET_fromItsStand_liftsOffWellInsideTheStrip', () => {
  let s = planeStart({ x: 0, z: 0, th: 0 }, 0, HORNET_JET), t = 0;
  while (s.ground && t < 20) { s = stepPlane(s, { throttle: 1, bank: 0, pitch: 1 }, DT, 0, HORNET_JET); t += DT; }
  assert.ok(!s.ground && s.x < 120, `${s.x} m`);
});
test('HORNET_JET_speeds_areInOrder', () => {
  const { vStall, vRotate, vFull, vLiftAuto, vLoop } = HORNET_JET;
  assert.ok(vStall < vRotate && vRotate < vFull && vFull < vLiftAuto && vLiftAuto < vLoop);
  assert.ok(vStall < HUNTER_JET.vStall, 'she flies slower than the Hunter before she stalls');
});
test('HORNET_JET_pullHeldAt90_loopsWithoutStalling', () => {
  let s = air({ v: 90, throttle: 0.6 }), slowest = Infinity, looped = false;
  for (let i = 0; i < 12 * 60; i++) { s = stepPlane(s, { throttle: 0, bank: 0, pitch: 1 }, DT, 0, HORNET_JET); looped ||= looping(s, HORNET_JET); slowest = Math.min(slowest, s.v); }
  assert.ok(looped && slowest > HORNET_JET.vFull, `slowest ${slowest}`);
});
test('HORNET_FLYER_boostedTopSpeed_staysOnTheAirspeedDial', () => {
  const top = HORNET_JET.accel * PLANE_NITRO.thrustMul / HORNET_JET.drag * 3.6;
  assert.equal(HORNET_FLYER.gauge.vMax, 1200);
  assert.ok(top < HORNET_FLYER.gauge.vMax, `${top} km/h`);
});
test('HORNET_JET_onTheCatapult_fliesOffTheDeckWithoutSinking', () => {
  let s = planeStart(catapultStart(), DECK, HORNET_JET), t = 0;
  while (s.ground && onDeck(s.x, s.z) && t < 10) { s = stepPlane({ ...s, v: s.v + catapultAccel(HORNET_JET) * DT }, FULL, DT, DECK, HORNET_JET); t += DT; }
  assert.ok(s.v >= HORNET_JET.vLiftAuto - 0.5, `${s.v} m/s`);
  s = { ...s, ground: false };
  for (let i = 0; i < 240; i++) { s = stepPlane(s, FULL, DT, CARRIER.water, HORNET_JET); assert.ok(s.y > DECK - 0.5, `${s.y}`); }
});
test('HORNET_JET_touchdownAheadOfTheWires_catchesOne', () => {
  let s = air({ ...deckPoint(33 + CARRIER.hookBack, 0), y: DECK + 0.1, v: 50, vy: -1, throttle: 0, pitch: -0.02 }), wire = null;
  for (let i = 0; i < 120 && wire === null; i++) { const prev = s; s = stepPlane(s, { throttle: 0, bank: 0, pitch: 0 }, DT, DECK, HORNET_JET); wire = wireCaught(prev, s); }
  assert.notEqual(wire, null);
});
test('HORNET_FLYER_row_isAJetWithAHookAndNoBoardingPoint', () => {
  assert.equal(HORNET_FLYER.jet, true);
  assert.equal(HORNET_FLYER.hook, true);
  assert.equal(HORNET_FLYER.board, undefined);
  assert.equal(HORNET_FLYER.cfg, HORNET_JET);
  assert.equal(HORNET_FLYER.stand, JET_STAND);
  assert.equal(HORNET_FLYER.eye, HORNET_EYE);
  assert.deepEqual(Object.keys(HORNET_FLYER.probe), ['panelTop', 'topRail', 'sight', 'noseEnd']);
  assert.deepEqual(Object.keys(HORNET_FLYER.cams), ['chase', 'near', 'drone']);
  assert.ok(HORNET_FLYER.cams.near.camDist > HORNET.length / 2 + 4, 'the near camera stays clear of the tail');
});
test('flyerRows_onlyTheVenomAndTheHornet_haveAHook', () => {
  assert.equal(FLYERS.venom.hook, true);
  assert.equal(FLYERS.cub.hook, undefined);
  assert.equal(HUNTER_FLYER.hook, undefined);
});
test('HORNET_sizes_makeAHornet', () => {
  const { wing, fin, gear, sections, hook } = HORNET;
  close((Math.atan2(wing.root[0] - wing.tip[0], wing.half - wing.inner) * 180) / Math.PI, 20, 0.5, 'leading-edge sweep');
  assert.ok(sections[0][0] <= -7 && sections.at(-1)[0] === HORNET.length / 2);
  close(fin.y + Math.max(...fin.outline.map(([, up]) => up)) * Math.cos(fin.cant), HORNET.top, 0.02);
  assert.ok(HORNET_JET.topH >= HORNET.top);
  assert.ok(gear.main.x < 0 && gear.nose.x > 0, 'the weight sits between the wheels');
  assert.equal(hook.tip[0], -CARRIER.hookBack, 'the drawn hook touches where the wire is judged');
  assert.ok(hook.tip[1] > 0 && hook.tip[1] < 0.2);
});
test('bodySection_alongTheFuselage_interpolatesAndClampsAtItsEnds', () => {
  const S = HORNET.sections, mid = (S[1][0] + S[2][0]) / 2;
  close(bodySection(mid).hw, (S[1][1] + S[2][1]) / 2, 1e-9);
  assert.deepEqual(bodySection(99), { hw: S.at(-1)[1], hh: S.at(-1)[2], y: S.at(-1)[3] });
  assert.deepEqual(bodySection(-99), { hw: S[0][1], hh: S[0][2], y: S[0][3] });
});
test('panelOutline_bothSides_mirrorEachOther', () => {
  const right = panelOutline(HORNET.wing, 1), left = panelOutline(HORNET.wing, -1);
  assert.equal(right.length, 4);
  assert.deepEqual(left, right.map(([x, z]) => [x, -z]));
  assert.equal(Math.max(...right.map(([, z]) => z)), HORNET.wing.half);
});
test('HORNET_EYE_sitsInTheCanopyAndTheCabinInsideTheNose', () => {
  assert.equal(HORNET_EYE.z, 0);
  assert.ok(Math.abs(HORNET_EYE.x - HORNET.canopy.x) < HORNET.canopy.len / 2);
  const s = bodySection(HORNET_EYE.x);
  assert.ok(HORNET_EYE.y > s.y + s.hh);
  assert.ok(HORNET_COCKPIT.noseDeck.x1 < HORNET.length / 2);
});
test('tileUV_everyTile_liesInsideTheAtlas', () => {
  for (const name of Object.keys(HORNET_ATLAS.tiles)) { const t = tileUV(name); assert.ok(t.u0 >= 0 && t.u0 < t.u1 && t.u1 <= 1 && t.v0 >= 0 && t.v0 < t.v1 && t.v1 <= 1, name); }
});
```

In `tests/jet.test.mjs`, next to the assertions about `FLYERS.venom.jet`:

```js
  assert.equal(FLYERS.venom.hook, true);   // #2692: who traps on the carrier is asked of this flag
  assert.equal(FLYERS.cub.hook, undefined);
```

- [ ] **Step 2: Run** `node --test tests/hornet.test.mjs tests/jet.test.mjs` — expected: FAIL, `hornet.js` not found and `FLYERS.venom.hook` undefined.
- [ ] **Step 3: Add `hook: true`** to the `venom` row in `jet.js` and one line to the comment above `FLYERS`: `hook` marks the jets the carrier's wires can catch.
- [ ] **Step 4: Write `hornet.js`** with exactly these values. The frame: +x to the nose, y up from the ground under the wheels, z across the span, origin mid-length.

```js
export const HORNET = {
  length: 17.1, top: 4.7,
  // the fuselage's rings, tail to nose: [x, half width, half height, centre y]
  sections: [[-7.4, 0.95, 0.5, 2.1], [-6.2, 1.05, 0.6, 2.1], [-3, 1.15, 0.68, 2.1], [0.5, 0.95, 0.72, 2.1], [3, 0.62, 0.78, 2.12],
    [4.6, 0.58, 0.72, 2.12], [6.2, 0.5, 0.55, 2.05], [7.6, 0.32, 0.34, 1.97], [8.55, 0.03, 0.03, 1.95]],
  canopy: { x: 4.4, len: 3.2, w: 0.85, h: 0.62 },
  wing: { y: 2.35, t: 0.16, inner: 0.9, half: 5.72, root: [0.9, -3.0], tip: [-0.85, -2.7] },          // [leading x, trailing x]; 20 degrees of sweep
  stabilator: { y: 2.0, t: 0.1, inner: 0.9, half: 3.3, root: [-5.7, -8.0], tip: [-7.5, -8.5] },
  extension: { y: 2.4, t: 0.1, outline: [[5.2, 0], [3.2, 0.95], [1.2, 1.5], [0, 1.5], [0, -1.5], [1.2, -1.5], [3.2, -0.95]] },   // leading-edge extensions, both sides in one [x, z] outline
  fin: { y: 2.5, z: 0.95, t: 0.1, cant: 20 * Math.PI / 180, outline: [[-3.9, 0], [-5.7, 2.34], [-6.9, 2.34], [-6.5, 0]] },         // [x, up the fin]; leaning outwards
  intake: { x0: -3, x1: 1.6, y0: 1.45, y1: 2.35, z0: 0.6, z1: 1.45, lip: 0.04 },                        // one per side
  nozzle: { x0: -8.05, x1: -7.3, y: 2.1, z: 0.55, r0: 0.38, r1: 0.48 },                                // one per engine, r0 at the rear
  gear: { nose: { x: 5.4, z: 0.14, r: 0.28 }, main: { x: -1.1, z: 1.55, r: 0.38 } },                   // the nose leg carries two wheels
  hook: { pivot: [-4.2, 1.45], tip: [-6, 0.08], r: 0.05 },                                             // [x, y]; the tip at CARRIER.hookBack
  roundel: { x: -1.5, z: 3.7, size: 1.2 }, flash: { x: -5.75, up: 1.3, size: 0.6 }, reg: { x: -0.7, y: 1.9, w: 1.7, h: 0.28, text: 'J-5099' },
  colours: { body: '#9aa4ad', dark: '#7f8a94', red: '#c8302a', white: '#f4f2ea', canopy: '#a9c4d2', black: '#15161a', mount: '#d5d9dc', tyre: '#1c1c1c' },
};
export const HORNET_JET = { ...JET, accel: 16, drag: 0.074, vRotate: 40, vLiftAuto: 50, vStall: 33, vFull: 47,
  rollRateMax: 2.2, rollSpin: 3.6, vLoop: 85, loopRate: 0.95, vRoll: 45, topH: 4.7 };
export const HORNET_ATLAS = { w: 512, h: 256, tiles: { roundel: [0, 0, 192, 192], flash: [192, 0, 192, 192], reg: [0, 192, 384, 64] } };   // [x, y, w, h]
```

  - `bodySection(x)`: linear between the rings, clamped at both ends.
  - `panelOutline(panel, side)`: `[[root[0], inner], [tip[0], half], [tip[1], half], [root[1], inner]]` with z times `side`. For the wing and the stabilator.
  - `tileUV(name)`: as in `venom.js`, on `HORNET_ATLAS`.
  - `HORNET_EYE = { x: 4.5, y: s.y + s.hh + 0.2, z: 0 }` with `s = bodySection(4.5)`.
  - `HORNET_COCKPIT = cockpitAt(HORNET_EYE, { dx0: -7.5, dx1: -3.6, sweep: 0.96 })`: the wing tops stand where the real wing root is.
  - `HORNET_FLYER = { cfg: HORNET_JET, stand: JET_STAND, cams: jetCams(2.1, 0.024), side: jetSide(2.1), eye: HORNET_EYE, gauge: { ...JET_GAUGE, vMax: 1200 }, probe: HORNET_COCKPIT.probe, jet: true, hook: true }`.

- [ ] **Step 5: Run** `node --test tests/hornet.test.mjs tests/jet.test.mjs tests/hunter.test.mjs tests/carrier.test.mjs` — expected: PASS.
- [ ] **Step 6: Commit** `feat(plane): the Hornet's numbers and the hook flag (#2692)`.

### Task 2: The Hornet's mesh, hook and cockpit

**Files:** `hornetmesh.js`, `venommesh.js`, `tests/hornet.test.mjs`

- Create: `hornetmesh.js`
- Modify: `venommesh.js`
- Test: `tests/hornet.test.mjs` (source checks); Task 4's browser tests check the meshes.

**Interfaces:**
- Consumes: everything Task 1 produces; `box, bar, slab, painted, merged` from `planemesh.js`; `buildJetCockpit(cfg, cabinAt)` from `venomcockpit.js`.
- Produces: `jetFlame({ x, y, zs = [0] })` in `venommesh.js`; `hornetmesh.js` exports `buildHornetJet() -> THREE.Group` and re-exports `HORNET_FLYER`.

- [ ] **Step 1: Write the failing test** in `tests/hornet.test.mjs` (add `readFileSync`, `readdirSync` from `node:fs`):

```js
const ROOT = new URL('../', import.meta.url);
const text = (f) => readFileSync(new URL(f, ROOT), 'utf8');
test('hornetModules_noStaticImport_reachesThemFromTheStart', () => {
  for (const f of readdirSync(ROOT).filter((n) => n.endsWith('.js') && n !== 'hornetmesh.js'))
    assert.doesNotMatch(text(f), /^\s*(import|export)\b[^;(]*from\s*['"]\.\/hornet(mesh)?\.js['"]/m, f);
  assert.doesNotMatch(text('index.html'), /hornet(mesh)?\.js/);
});
test('hornetModules_together_staySmallAndLeaveTheHunterAlone', () => {
  assert.ok(text('hornet.js').length + text('hornetmesh.js').length < 40000);
  assert.match(text('hornetmesh.js'), /export \{ HORNET_FLYER \} from '\.\/hornet\.js'/);
  for (const f of ['hornet.js', 'hornetmesh.js']) assert.doesNotMatch(text(f), /from\s*['"]\.\/hunter/, f);
});
```

- [ ] **Step 2: Run** `node --test tests/hornet.test.mjs` — expected: FAIL, `hornetmesh.js` not found.
- [ ] **Step 3: Extend `jetFlame`** with `zs`. It stays **one** group at `(x, y, 0)` turned by `rotation.z = π/2`, because `showPlaneFlame` in `game.js` flickers that group's `scale.y`, which is the jet's length only inside that turn. For each z in `zs` add the outer cone, the core and the glow with `position.z = z`; the names stay `jetflame-outer`, `jetflame-core`, `jetflame-glow`. Set `renderOrder = 1` on every core, not only the first one found by name. With the default the result is what it was.
- [ ] **Step 4: Write `hornetmesh.js`.** Group contract, the same as `buildVenomJet`, because `game.js` reads it:
  - group `name = 'hornetjet'`, `rotation.order = 'YZX'`, origin on the ground under the wheels. No sunk frame.
  - children: mesh `hornetjet-body` (casts a shadow), group `hornetjet-gearbay` holding mesh `hornetjet-gear` (casts a shadow), mesh `hornetjet-paint`, mesh `hornetjet-hook` (hidden), the flame, and group `hornetjet-cockpit` (hidden) holding `buildJetCockpit(HORNET, HORNET_COCKPIT).group`.
  - `userData`: `role: 'hornetjet'`, `flame`, `cockpit`, `needles`, `gear` (the bay group), `hook` (the hook mesh), `aroundEye: [body, paint]`, `tris`. No `prop`.
  - Outside views draw exactly 3 meshes with the gear down and the hook hidden; the cockpit view draws 7.

  Body, one merged vertex-coloured geometry on `MeshLambertMaterial({ vertexColors: true, side: DoubleSide })`:
  - fuselage: a loft through `HORNET.sections`, 16 points per ring on the ellipse `(y + hh·sin a, hw·cos a)`, indexed so the normals average, a flat cap at the tail; `body`.
  - wing and stabilator: `panelOutline` per side, extruded by `t` and centred on `y`; the extension the same way from its outline; wing and extension `body`, stabilator `dark`.
  - Extruding: build the `THREE.Shape` from `(x, -z)`, extrude along +z, then `rotateX(-π/2)`, so the outline's z ends up as the jet's z.
  - fins: the outline as `(x, up)` extruded by `t` and centred on z 0, turned about x by `side * cant` so the top leans outwards, moved to `(0, fin.y, side * fin.z)`; `dark`.
  - intakes: one box per side from the `intake` numbers, `body`, with a `black` slab `lip` deep on the front face.
  - nozzles: one open cylinder per engine tapering from `r1` to `r0`, `black`, with a `black` disc closing it 0.2 m inside the rear end.
  - canopy: the upper half of a sphere scaled to `len`, `h`, `w`, its base 0.1 m under the fuselage's top at `canopy.x`; `canopy`.

  Gear, same material: nose leg from the wheel's centre up to `bodySection(5.4)`'s underside plus 0.1 with two wheels at `±z`, 0.12 wide; main legs up to the intake's underside `y0` at z 1.3, leaning out to the wheels at z 1.55, 0.25 wide; legs radius 0.07, `mount`; wheels `tyre`.

  Hook: a `bar` from `pivot` to `tip` on the centre line, radius `hook.r`, plus a `box` shoe 0.25 long, 0.08 high and 0.2 wide whose underside is at y 0.02; `mount`.

  Paint, each quad 0.01 m off its surface, atlas material with `alphaTest: 0.5` and `side: DoubleSide`:
  - roundels on the top and the underside of both wings;
  - the flash on the outer face of each fin: placed in the fin's own frame at `(flash.x, flash.up)` before the cant is applied;
  - the registration on the outer face of each intake, turned by π on the port side so it reads left to right on both.

  Atlas canvas, drawn once in `buildHornetJet`, sRGB, anisotropy 4: `roundel` a red disc with a white cross, `flash` a red square with a white cross, `reg` is `HORNET.reg.text` in `#3b434a` on transparent.

- [ ] **Step 5: Run** `node --test tests/hornet.test.mjs tests/hunter.test.mjs tests/venom.test.mjs tests/jetcockpit.test.mjs` and `node --check hornetmesh.js` — expected: PASS.
- [ ] **Step 6: Commit** `feat(plane): the Hornet's mesh, hook and cockpit (#2692)`.

### Task 3: Boarding, the hook on the carrier and the strings

**Files:** `game.js`, `pedia.js`, `strings.js`, `tests/hornet.test.mjs`, `tests/pedia.test.mjs`, `tests/strings.test.mjs`

- Modify: `game.js`, `pedia.js`, `strings.js`
- Test: `tests/hornet.test.mjs`, `tests/pedia.test.mjs`, `tests/strings.test.mjs`

**Interfaces:**
- Consumes: `buildHornetJet`, `HORNET_FLYER` from `hornetmesh.js`; `FLYERS.*.hook`.
- Produces: J rows with `plane: 'hornet'`; `window.__mm.hornet() -> { loaded, loading }`, the shape of `__mm.hunter()`, which stays; `window.__mm.carrier()` gains `hookShown: boolean`.

- [ ] **Step 1: Write the failing tests.**

`tests/pedia.test.mjs`, in `pediaStart_flying_opensAtTheAircraftsEntry`: `assert.equal(pediaStart({ kind: 'hornet', last: 'blitz', ids }), 'venomhud');`

`tests/strings.test.mjs`: in `plane hints name the flight-sim keys (#1955)` add `'hornetIn'` to both lists.

`tests/hornet.test.mjs` (import `STRINGS` from `../strings.js`, `kmh5` from `../pedia.js`):

```js
test('hornetStrings_boardingHint_namesTheRealLiftOffSpeed', () => {
  for (const l of ['de', 'en']) {
    assert.ok(STRINGS[l].hornetIn.includes(`${kmh5(HORNET_JET.vRotate)} km/h`), l);
    for (const k of ['jumpHornet', 'hornetLoading', 'hornetFailed']) assert.match(STRINGS[l][k], /Hornet/, `${l} ${k}`);
    for (const k of ['jumpHornet', 'hornetIn', 'hornetLoading', 'hornetFailed']) assert.doesNotMatch(STRINGS[l][k], /McDonnell|Douglas|Boeing/);
  }
});
test('game_loadsTheHornet_onlyThroughOneDynamicImport', () => {
  assert.equal(text('game.js').match(/import\('\.\/hornetmesh\.js'\)/g)?.length, 1);
});
test('game_theHook_isAskedOfTheFlagAndNotOfTheVenom', () => {
  const game = text('game.js');
  assert.doesNotMatch(game, /PLANE\.landing = PLANE\.kind === 'venom'/);
  assert.doesNotMatch(game, /PLANE\.kind === 'venom' && carrierActive\(\)/);
  assert.doesNotMatch(game, /hook: PLANE\.kind === 'venom'/);
});
```

- [ ] **Step 2: Run** `node --test tests/hornet.test.mjs tests/pedia.test.mjs tests/strings.test.mjs` — expected: FAIL on the new assertions.
- [ ] **Step 3: Strings and Pedia.** Put them next to the Hunter's. `pediaStart` returns `'venomhud'` for `'hornet'` too.

| key | de | en |
|---|---|---|
| `jumpHornet` | `F/A-18 Hornet (startbereit)` | `F/A-18 Hornet (ready for take-off)` |
| `hornetIn` | `Leertaste gibt Schub, ↓ hebt ab 145 km/h ab, N zündet die Nachbrenner` | `Space opens the throttle, ↓ lifts her off from 145 km/h, N lights the afterburners` |
| `hornetLoading` | `Die Hornet rollt an …` | `The Hornet is rolling out …` |
| `hornetFailed` | `Die Hornet liess sich nicht laden. Versuch es nochmals oder lade die Seite neu.` | `The Hornet could not be loaded. Try again or reload the page.` |

- [ ] **Step 4: One loader for both jets.** Replace `HUNTER_S`, `loadHunter` and `jumpToHunter` in `game.js`; `playerDoes` stays as it is:

```js
// #2691/#2692: each of these jets is one dynamic import, fetched on its first pick -- nothing of them is in the start
const LAZY_JETS = {
  hunter: { name: 'Hunter', get: () => import('./huntermesh.js'), row: (m) => m.HUNTER_FLYER, build: (m) => m.buildHunterJet(), loading: 'hunterLoading', failed: 'hunterFailed', mod: null, load: null },
  hornet: { name: 'Hornet', get: () => import('./hornetmesh.js'), row: (m) => m.HORNET_FLYER, build: (m) => m.buildHornetJet(), loading: 'hornetLoading', failed: 'hornetFailed', mod: null, load: null },
};
let lazyAsk = 0;   // the latest pick: an older one that is still loading never seats
function loadLazyJet(kind) {
  const jet = LAZY_JETS[kind];
  jet.load ??= jet.get()
    .then((mod) => { jet.mod = mod; FLYERS[kind] = jet.row(mod); })
    .finally(() => { jet.load = null; });   // a failed load may be tried again
  return jet.load;
}
// the pick waits for the download; whatever the player did in the meantime wins over a late seat
async function jumpToLazyJet(r) {
  const jet = LAZY_JETS[r.plane], ask = ++lazyAsk, before = playerDoes();
  closeJump(); toast(tr(jet.loading));
  console.info(`Loading the ${jet.name} on its first boarding.`);
  try { await loadLazyJet(r.plane); } catch (e) {
    console.warn(`The ${jet.name} could not be loaded:`, e);
    if (ask === lazyAsk) toast(tr(jet.failed));
    return;
  }
  console.info(`The ${jet.name} is loaded.`);
  if (ask !== lazyAsk || playerDoes() !== before) return;
  jumpToPlane(r);
}
const lazyJetState = (kind) => ({ loaded: !!LAZY_JETS[kind].mod, loading: !!LAZY_JETS[kind].load });
window.__mm.hunter = () => lazyJetState('hunter'); window.__mm.hornet = () => lazyJetState('hornet');   // #2691/#2692 test hooks
```

  - `jumpToPlane(r)`: the guard becomes `const lazy = LAZY_JETS[r.plane]; if (lazy && !lazy.mod && !NET.session && !deliveryActive()) { jumpToLazyJet(r); return; }`, and `HUNTER_S.ask++` becomes `lazyAsk++`.
  - `seatInPlaneAt`: the Hunter's build line becomes `const lazy = LAZY_JETS[kind]; if (lazy && !PLANE.groups[kind]) ERA.group.add(PLANE.groups[kind] = lazy.build(lazy.mod));`
  - J rows: `['cub', 'venom', 'hunter', 'hornet']`, with `hornet: 'jumpHornet'` in `PLANE_ROWS` and `hornet: 'hornetIn'` in `PLANE_IN`. Extend the `PLANE` comment's kinds.
  - If the merged Hunter code differs from its plan, keep its behaviour and move it into this shape.

- [ ] **Step 5: The hook.** Three places ask the flag instead of the kind:
  - `PLANE.landing = !!flyer().hook && carrierActive() && onDeck(s.x, s.z);`
  - `if (flyer().hook && carrierActive()) carrierHook(prev, s);`
  - in `__mm.carrier()`: `hook: !!flyer().hook && !!PLANE.st && hookDown(PLANE.st)`, and new beside it `hookShown: !!PLANE.group?.userData.hook?.visible`.

  In `syncPlaneP`, after the gear bay's line: `const hook = PLANE.group?.userData.hook; if (hook) hook.visible = carrierActive() && hookDown(s) && !PLANE.cat;   // #2692: the Hornet's drawn hook, up again on the catapult`. The comment above `TRAP_S` that begins "the Venom's hook" now says "the hook of the Venom and the Hornet".

- [ ] **Step 6: Run** `node --test tests/*.test.mjs` — expected: PASS, the Hunter's tests included.
- [ ] **Step 7: Commit** `feat(plane): board the Hornet from the J list and trap on the carrier (#2692)`.

### Task 4: Browser tests and the changelog

**Files:** `tests/test_hornet.py`, `tests/test_jump.py`, `CHANGELOG.md`

- Create: `tests/test_hornet.py`
- Modify: `tests/test_jump.py`, `CHANGELOG.md`

**Interfaces:**
- Consumes: `open_page`, `plane`, `plane_sim`, `plane_pose`, `jump_into`, `needs_world`, `FRAMES` from `test_plane.py`; `carrier`, `toast_text`, `on_deck_pose`, `STERN_X`, `STERN_Z` from `test_carrier.py`; hooks `__mm.hornet()`, `__mm.hunter()`, `plane()`, `carrier()`, `cockpitNdc()`, `jetHud()`, `planeNitro()`.

Rows are picked with the query `Hornet (`. After a pick wait for `() => window.__mm.plane().kind === 'hornet'`. Hold a download back as `tests/test_hunter.py` does.

- [ ] **Step 1: Write the tests.** Each one collects page errors and asserts there are none.
  - `test_nothing_of_the_hornet_loads_before_it_is_picked`: listen to request URLs from before `goto`. After the start, after boarding the Venom and after boarding the Hunter no URL contains `/hornet`. After the Hornet pick exactly one `/hornetmesh.js` and one `/hornet.js`.
  - `test_the_hornet_boards_flies_and_shows_its_cockpit`: after the pick `on`, `ground`, `v == 0`, `gear is True`, `drawCalls == 3`, within 1 m of `stand`. In the cockpit view `cockpit`, `drawCalls == 7`, `jetHud().on`, `topRail` NDC in 0.5..1 and `panelTop` in -1..0. `plane_sim(10, ["Space", "KeyS"])` leaves the ground; posed at 300 m and 100 m/s, 40 s of `Space` exceed 200 m/s with `gear is False`. With `KeyN` held the nitro reports `boost` and `flame` in the chase view.
  - `test_last_pick_wins_while_the_hunter_loads`: hold `huntermesh.js` back, pick the Hunter, then the Hornet; wait until the Hornet is boarded, release, wait for `hunter().loaded` and `FRAMES`: the kind is still `hornet`.
  - `test_the_hornet_catches_a_wire_and_stops`: `on_deck_pose(page, 33, agl=0.1, v=45, vy=-1, throttle=0)`, `plane_sim(1.3)`: the toast matches `Wire [1-4] caught!`, `v < 0.5`, `ground`; after 0.7 s more `trap` is None, `bolter` False, no new crash, and she moved less than 35 m.
  - `test_the_hornet_past_the_wires_is_a_bolter_and_goes_around`: pose at 100 m, v 45: the toast is `Bolter – go around!`; then `plane_sim(4, ["Space", "ArrowDown"])` leaves her airborne past the bow without a crash.
  - `test_the_catapult_launches_the_hornet`: after the trap, `KeyK`, `carrier().cat` is True and `hookShown` is False after `FRAMES`; `plane_sim(6, ["Space"])` ends airborne with `x > STERN_X + 267`, `v >= 50`, no crash.
  - `test_the_hook_shows_only_near_the_carrier`: `hookShown` is False on the runway stand; posed at x 300, z -524.5, agl 60, v 60 and after `FRAMES` it is True; posed at agl 300 it is False again.
  - `test_the_hunter_still_rolls_out_on_the_deck`: board the Hunter, pose as in the wire test: after 1.3 s `trap` is None, `bolter` and `hook` are False and `v > 5`.
- [ ] **Step 2: `tests/test_jump.py`.** One more row than the Hunter left: raise `ALL_ROWS`'s last addend by 1 and name the Hornet in its comment. In `test_flugplatz_schupfart_is_listed_and_jumpable` insert after the Hunter's entry:

```python
{"n": "F/A-18 Hornet (ready for take-off)", "g": "Schupfart", "modern": True},
```

- [ ] **Step 3: `CHANGELOG.md`**, newest first under `[Unreleased]` → `### Added`, with the time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<timestamp>` Die Schweizer Luftwaffe bekommt Verstärkung: Du kannst jetzt die **F/A-18 Hornet** fliegen. Drück <kbd>J</kbd> und wähl **F/A-18 Hornet (startbereit)**. Sie beschleunigt und rollt schneller als alle anderen Jets, <kbd>N</kbd> zündet beide Nachbrenner, und auf dem **Flugzeugträger** im Rhein fängt ihr Haken das Seil. Mit <kbd>K</kbd> geht es aufs Katapult.
  - en: The Swiss Air Force gets reinforcements: you can now fly the **F/A-18 Hornet**. Press <kbd>J</kbd> and pick **F/A-18 Hornet (ready for take-off)**. She accelerates and rolls faster than any other jet, <kbd>N</kbd> lights both afterburners, and on the **aircraft carrier** in the Rhine her hook catches the wire. <kbd>K</kbd> puts her on the catapult.
```

- [ ] **Step 4: Check** `python3 -m py_compile tests/test_hornet.py tests/test_jump.py` and `node --test tests/*.test.mjs` — expected: both clean. Do not run the browser tests here.
- [ ] **Step 5: Commit** `test(plane): the Hornet in the browser, changelog (#2692)`, push, and open the draft PR. The PR's `Tests` run is the evidence for the browser tests; fix red shards in the PR. In the PR body ask the maintainer to look at the jet from all five views, since no test judges its shape.
