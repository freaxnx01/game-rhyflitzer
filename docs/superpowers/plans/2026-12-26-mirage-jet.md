# Mirage III S Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A flyable Mirage III S in camouflage, picked in the J list after the Tiger: the fastest aircraft, with the highest landing speed and the nose up on approach (#2695).

**Architecture:** `mirage.js` (pure numbers, the nose rule and the flyer row) and `miragemesh.js` (three.js) are reached only through one `import('./miragemesh.js')` in `game.js`'s table of lazily loaded aircraft. A new optional row field `nose` gives an angle that `game.js` adds to the drawn pitch outside the cockpit view; the flight state never sees it.

**Tech Stack:** Vanilla ES modules, three.js 0.187, `node --test`, Playwright (pytest). No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-26-mirage-jet-design.md`

## Global Constraints

- **Requires #2694 (Tiger), and with it #2693 (PC-7), #2692 (Hornet) and #2691 (Hunter), on `main`.** Before Task 1 check that these exist: `jetCams` and `jetSide` in `jet.js`, `cockpitAt(eye, wing)` in `jetcockpit.js`, `jetFlame({ x, y, zs })` in `venommesh.js`, `buildJetCockpit(cfg, cabinAt)` in `venomcockpit.js`, `DIALS.trainer` in `speedo.js`, `LAZY_FLYERS`, `lazyFlyerState`, `flyingJet`, `PLANE_ROWS`, `PLANE_IN` and a `hudDial` that reads `flyer().dial` in `game.js`. If one was merged under another name, use that name. If one of the aircraft is not merged, stop and say so; do not build its parts here.
- No static import of `mirage.js` or `miragemesh.js` from any other root module; only `miragemesh.js` imports `mirage.js`. No `modulepreload`. Neither module imports a `hunter*`, `hornet*`, `pc7*` or `tiger*` module.
- `mirage.js` is pure: no three.js, no DOM. `plane.js` stays unchanged.
- All other aircraft keep their numbers, meshes, draw calls, dials, drawn pitch and behaviour. No `hook` flag for the Mirage.
- `Object.keys(FLYERS)` in `jet.js` stays `['cub', 'venom']`.
- The player-facing name is "Mirage III S". No manufacturer name, logo or badge, no asset file, no CREDITS entry.
- German text uses real umlauts, `ss` instead of `ß`, and capital `Du`.
- Do not run browser tests or start Chromium in the pipeline (`AGENT-NOTES.md`, "No SwiftShader"). The PR's `Tests` workflow runs them; say so in the PR body.
- Find code by the quoted names, not by line number.

## Review Focus

- The nose angle must not reach `PLANE.st.pitch`: it would change the flight path and the landing verdict (Task 3; Task 4, approach test).
- It must not tilt the cockpit view, and must be gone after changing the aircraft (Task 4, cockpit and `switch` tests).
- The HUD dial must not stick on 1500 after leaving the Mirage, and the other jets keep 1200 (Task 4, dial test).
- The camouflage must not smear into vertical stripes on the fin (Task 2, the fin has its own side view).
- The serial reads left to right on both sides (Task 2).


> **Changed on 2026-12-26:** built in session right after the Hunter, from a prepared model file instead of code. The spec's section
> "Changed on 2026-12-26" overrides this plan: no code-built mesh, no atlas or camouflage functions, no imports from `hornet.js` or
> `tiger.js`; `miragemesh.js` wraps `assets/mirage.glb` like `huntermesh.js` does. Flight numbers, nose rule, dial and strings are as planned.

---

### Task 1: The Mirage's numbers, the nose rule and the 1500 km/h dial

**Files:** `mirage.js`, `speedo.js`, `tests/mirage.test.mjs`, `tests/speedo.test.mjs`

- Create: `mirage.js`, `tests/mirage.test.mjs`
- Modify: `speedo.js`
- Test: `tests/mirage.test.mjs`, `tests/speedo.test.mjs`

**Interfaces:**
- Consumes: `JET`, `JET_STAND`, `jetCams`, `jetSide` (`jet.js`); `JET_GAUGE`, `cockpitAt` (`jetcockpit.js`); `looping`, `rolling` (`plane.js`).
- Produces in `speedo.js`: `DIALS.fast = { max: 1500, step: 250 }`.
- Produces in `mirage.js`: `MIRAGE`, `MIRAGE_JET`, `MIRAGE_NOSE`, `MIRAGE_EYE`, `MIRAGE_COCKPIT`, `MIRAGE_FLYER`, `MIRAGE_ATLAS`, `stepNose(was, s, dt) -> rad`, `bodySection(x) -> { hw, hh, y }`, `panelOutline(panel, side) -> [x, z][]`, `topUV(x, z) -> { u, v }`, `finUV(x, y) -> { u, v }`, `tileUV(name) -> { u0, v0, u1, v1 }`.
- New optional flyer-row field: `nose`, a function `(was, s, dt) -> rad`.

- [ ] **Step 1: Write the failing tests.** `tests/mirage.test.mjs`:

```js
// #2695: the Mirage's numbers -- pure, `node --test tests/mirage.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MIRAGE, MIRAGE_JET, MIRAGE_NOSE, MIRAGE_EYE, MIRAGE_COCKPIT, MIRAGE_FLYER, MIRAGE_ATLAS, stepNose, bodySection, panelOutline, topUV, finUV, tileUV } from '../mirage.js';
import { HUNTER_JET } from '../hunter.js';
import { HORNET_JET } from '../hornet.js';
import { TIGER_JET } from '../tiger.js';
import { JET, JET_STAND } from '../jet.js';
import { planeStart, stepPlane, looping, touchdown } from '../plane.js';
import { PLANE_NITRO } from '../planenitro.js';
import { DIALS } from '../speedo.js';
import { CARRIER, catapultAccel, catapultStart, deckY, onDeck } from '../carrier.js';

const DT = 1 / 60, DECK = deckY(), JETS = [JET, HUNTER_JET, HORNET_JET, TIGER_JET];
const close = (a, b, eps, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} vs ${b}`);
const run = (s, input, secs, cfg) => { for (let i = 0; i < Math.round(secs * 60); i++) s = stepPlane(s, input, DT, 0, cfg); return s; };
const air = (o) => ({ x: 0, z: 0, y: 400, th: 0, v: 100, vy: 0, pitch: JET.trim, roll: 0, throttle: 1, ground: false, stalled: false, ...o });
const FULL = { throttle: 1, bank: 0, pitch: 0 };
const boosted = { ...MIRAGE_JET, accel: MIRAGE_JET.accel * PLANE_NITRO.thrustMul };
const settled = (s) => stepNose(0, s, Infinity);

// a simple pilot: 3.4 degrees down at a steady speed, then throttle off and nose level
function approach() {
  const speed = MIRAGE_JET.vFull * 1.15;
  let s = air({ y: 40, v: speed, pitch: -0.05, throttle: 0.4 }), nose = 0, t = 0;
  while (!s.ground && t < 60) {
    const low = s.y < 2, off = (low ? 0 : -0.06) - s.pitch;
    s = stepPlane(s, { throttle: !low && s.v < speed ? 1 : -1, bank: 0, pitch: Math.abs(off) < 0.012 ? 0 : Math.sign(off) }, DT, 0, MIRAGE_JET);
    nose = stepNose(nose, s, DT); t += DT;
  }
  return { s, nose };
}

test('MIRAGE_JET_levelFullThrottle_isClearlyTheFastest', () => {
  const v = run(air(), FULL, 60, MIRAGE_JET).v;
  for (const other of JETS) assert.ok(v > run(air(), FULL, 60, other).v + 15);
  close(v, 234, 3);
});
test('MIRAGE_JET_boosted_passesMach1AndStaysOnItsDials', () => {
  assert.ok(run(air(), FULL, 60, boosted).v * 3.6 > 1225);
  const top = boosted.accel / boosted.drag * 3.6;
  assert.equal(DIALS[MIRAGE_FLYER.dial].max, 1500);
  assert.equal(MIRAGE_FLYER.gauge.vMax, 1500);
  assert.ok(top < 1500, `${top} km/h`);
});
test('MIRAGE_JET_from60To150_leavesTheHornetTheQuickest', () => {
  const secs = (cfg) => { let s = air({ v: 60 }), t = 0; while (s.v < 150 && t < 60) { s = stepPlane(s, FULL, DT, 0, cfg); t += DT; } return t; };
  assert.ok(secs(MIRAGE_JET) > secs(HORNET_JET));
  assert.ok(secs(MIRAGE_JET) < secs(HUNTER_JET));
});
test('MIRAGE_JET_fullRoll_isSlowerThanTheTiger', () => {
  const secs = (cfg) => { let s = air({ v: 120 }), t = 0, turned = 0; while (turned < 2 * Math.PI && t < 20) { s = stepPlane(s, { throttle: 1, bank: 1, pitch: 0 }, DT, 0, cfg); turned += s.rollRate * DT; t += DT; } return t; };
  assert.ok(secs(MIRAGE_JET) > secs(TIGER_JET) + 0.1);
});
test('MIRAGE_JET_deltaWing_needsMoreSpeedThanEveryOtherJet', () => {
  for (const k of ['vRotate', 'vLiftAuto', 'vStall', 'vFull', 'vLoop']) for (const other of JETS) assert.ok(MIRAGE_JET[k] > other[k], k);
  const { vStall, vRotate, vFull, vLiftAuto, vLoop } = MIRAGE_JET;
  assert.ok(vStall < vRotate && vRotate < vFull && vFull < vLiftAuto && vLiftAuto < vLoop);
});
test('MIRAGE_JET_fromItsStand_isAirborneWellInsideTheStrip', () => {
  let s = planeStart({ x: 0, z: 0, th: 0 }, 0, MIRAGE_JET), t = 0;
  while (s.y < 3 && t < 20) { s = stepPlane(s, { throttle: 1, bank: 0, pitch: 1 }, DT, 0, MIRAGE_JET); t += DT; }
  assert.ok(s.y >= 3 && s.x < 250, `${s.x} m`);
});
test('MIRAGE_JET_pullHeldAt106_loopsWithoutStalling', () => {
  let s = air({ v: 106, throttle: 0.6 }), slowest = Infinity, looped = false;
  for (let i = 0; i < 12 * 60; i++) { s = stepPlane(s, { throttle: 0, bank: 0, pitch: 1 }, DT, 0, MIRAGE_JET); looped ||= looping(s, MIRAGE_JET); slowest = Math.min(slowest, s.v); }
  assert.ok(looped && slowest > MIRAGE_JET.vFull, `slowest ${slowest}`);
});
test('MIRAGE_JET_simpleApproach_landsNoseUpLowersItAndStops', () => {
  let { s, nose } = approach();
  assert.ok(s.ground, 'she comes down by herself');
  assert.equal(touchdown(s, true, MIRAGE_JET), 'landed');
  assert.ok(nose > 0.17, `nose ${nose} at the touchdown`);
  const x = s.x; let held = 0;
  while (s.v > 0) {
    s = stepPlane(s, { throttle: -1, bank: 0, pitch: 0 }, DT, 0, MIRAGE_JET); nose = stepNose(nose, s, DT);
    assert.ok(s.ground, 'she stays down');
    if (nose > 0.1) held += DT;
  }
  assert.ok(held > 0.8, `held up for ${held} s`);
  assert.equal(nose, 0);
  assert.ok(s.x - x < 250, `${s.x - x} m`);
});
test('MIRAGE_JET_onTheCatapult_fliesOffTheDeckWithoutSinking', () => {
  let s = planeStart(catapultStart(), DECK, MIRAGE_JET), t = 0;
  while (s.ground && onDeck(s.x, s.z) && t < 10) { s = stepPlane({ ...s, v: s.v + catapultAccel(MIRAGE_JET) * DT }, FULL, DT, DECK, MIRAGE_JET); t += DT; }
  assert.ok(s.v >= MIRAGE_JET.vLiftAuto - 0.5, `${s.v} m/s`);
  s = { ...s, ground: false };
  for (let i = 0; i < 240; i++) { s = stepPlane(s, FULL, DT, CARRIER.water, MIRAGE_JET); assert.ok(s.y > DECK - 0.5, `${s.y}`); }
});
test('stepNose_bySpeed_isUpWhenSlowAndLevelInTheCruise', () => {
  const { max, slow, fast, down, up } = MIRAGE_NOSE;
  close(settled(air({ v: slow, pitch: 0 })), max, 1e-9);
  assert.equal(settled(air({ v: fast, pitch: 0 })), 0);
  assert.equal(settled(air({ v: down, pitch: 0, ground: true })), 0);
  close(settled(air({ v: up, pitch: 0, ground: true })), max, 1e-9);
});
test('stepNose_stallLoopRollOrClimb_addsNothing', () => {
  assert.equal(settled(air({ v: 40, pitch: 0, stalled: true })), 0);
  assert.equal(settled(air({ v: 60, pitch: 1 })), 0);
  assert.equal(settled(air({ v: 60, pitch: 0, roll: 2 })), 0);
  assert.equal(settled(air({ v: 60, pitch: 0.3 })), 0);
  close(settled(air({ v: 60, pitch: 0.05 })), MIRAGE_NOSE.max - 0.05, 1e-9);
});
test('stepNose_oneStep_easesAtItsRate', () => {
  close(stepNose(0, air({ v: 60, pitch: 0 }), 0.1), MIRAGE_NOSE.rate * 0.1, 1e-9);
  close(stepNose(0.2, air({ v: 200, pitch: 0 }), 0.1), 0.2 - MIRAGE_NOSE.rate * 0.1, 1e-9);
});
test('MIRAGE_fullNoseUpOnTheGround_keepsTheTailOffTheGrass', () => {
  const c = Math.cos(MIRAGE_NOSE.max), s = Math.sin(MIRAGE_NOSE.max), over = (x, y) => y * c + x * s;
  const { nozzle, wing, sections } = MIRAGE;
  assert.ok(over(nozzle.x0, nozzle.y - nozzle.r0) > 0.1);
  assert.ok(over(wing.root[1], wing.y - wing.t / 2) > 0.1);
  for (const [x, , hh, y] of sections) assert.ok(over(x, y - hh) > 0.1, `x ${x}`);
});
test('MIRAGE_FLYER_row_isAJetWithoutHookOrBoardingPoint', () => {
  assert.equal(MIRAGE_FLYER.jet, true);
  for (const k of ['hook', 'board']) assert.equal(MIRAGE_FLYER[k], undefined, k);
  assert.equal(MIRAGE_FLYER.cfg, MIRAGE_JET);
  assert.equal(MIRAGE_FLYER.nose, stepNose);
  assert.equal(MIRAGE_FLYER.stand, JET_STAND);
  assert.equal(MIRAGE_FLYER.eye, MIRAGE_EYE);
  assert.deepEqual(Object.keys(MIRAGE_FLYER.probe), ['panelTop', 'topRail', 'sight', 'noseEnd']);
  assert.deepEqual(Object.keys(MIRAGE_FLYER.cams), ['chase', 'near', 'drone']);
  assert.ok(MIRAGE_FLYER.cams.near.camDist > 4 - MIRAGE.tail, 'the near camera stays clear of the tail');
});
test('MIRAGE_sizes_makeADelta', () => {
  const { length, top, tail, wing, fin, gear, probe } = MIRAGE;
  assert.deepEqual([length, top, 2 * wing.half], [15.03, 4.5, 8.22]);
  close(probe.x1 - tail, length, 1e-9);
  close((Math.atan2(wing.root[0] - wing.tip[0], wing.half - wing.inner) * 180) / Math.PI, 60, 0.5, 'leading-edge sweep');
  assert.ok(wing.root[0] - wing.root[1] > 6 && wing.tip[0] - wing.tip[1] < 1, 'a triangle');
  close(Math.max(...fin.outline.map(([, y]) => y)), top, 1e-9);
  assert.ok(gear.main.x < 0 && gear.main.x > -0.5, 'she turns about the main wheels');
  close(gear.nose.x - gear.main.x, 4.87, 0.01, 'wheelbase');
  assert.ok(MIRAGE_JET.topH >= top);
});
test('bodySection_alongTheFuselage_interpolatesAndClampsAtItsEnds', () => {
  const S = MIRAGE.sections, mid = (S[1][0] + S[2][0]) / 2;
  close(bodySection(mid).hw, (S[1][1] + S[2][1]) / 2, 1e-9);
  assert.deepEqual(bodySection(99), { hw: S.at(-1)[1], hh: S.at(-1)[2], y: S.at(-1)[3] });
  assert.deepEqual(bodySection(-99), { hw: S[0][1], hh: S[0][2], y: S[0][3] });
});
test('panelOutline_bothSides_mirrorEachOther', () => {
  const right = panelOutline(MIRAGE.wing, 1), left = panelOutline(MIRAGE.wing, -1);
  assert.equal(right.length, 4);
  assert.deepEqual(left, right.map(([x, z]) => [x, -z]));
  assert.equal(Math.max(...right.map(([, z]) => z)), MIRAGE.wing.half);
});
test('MIRAGE_EYE_sitsInTheCanopyAndTheCabinInsideTheNose', () => {
  assert.equal(MIRAGE_EYE.z, 0);
  assert.ok(Math.abs(MIRAGE_EYE.x - MIRAGE.canopy.x) < MIRAGE.canopy.len / 2);
  const s = bodySection(MIRAGE_EYE.x);
  assert.ok(MIRAGE_EYE.y > s.y + s.hh);
  assert.ok(MIRAGE_COCKPIT.noseDeck.x1 < MIRAGE.probe.x1);
});
test('MIRAGE_ATLAS_everyPointOfTheJet_landsInItsOwnRegion', () => {
  const v = (y) => 1 - y / MIRAGE_ATLAS.h, { top, fin } = MIRAGE_ATLAS.regions;
  const inside = (p, r) => p.u >= r[0] / MIRAGE_ATLAS.w - 1e-9 && p.u <= (r[0] + r[2]) / MIRAGE_ATLAS.w + 1e-9 && p.v <= v(r[1]) + 1e-9 && p.v >= v(r[1] + r[3]) - 1e-9;
  for (const x of [MIRAGE.tail, 0, MIRAGE.probe.x1]) for (const z of [-MIRAGE.wing.half, 0, MIRAGE.wing.half]) assert.ok(inside(topUV(x, z), top), `top ${x} ${z}`);
  for (const [x, y] of MIRAGE.fin.outline) assert.ok(inside(finUV(x, y), fin), `fin ${x} ${y}`);
  assert.ok(finUV(-4, 4).v > finUV(-4, 3).v, 'up on the jet is up in the picture');
  for (const name of Object.keys(MIRAGE_ATLAS.tiles)) { const t = tileUV(name); assert.ok(t.u0 >= 0 && t.u0 < t.u1 && t.u1 <= 1 && t.v0 >= 0 && t.v0 < t.v1 && t.v1 <= v(576) + 1e-9, name); }
});
```

In `tests/speedo.test.mjs`, in the `dialLabels` test:

```js
  assert.deepEqual(dialLabels(DIALS.fast), ['0', '250', '500', '750', '1000', '1250', '1500']);   // #2695: the Mirage's
```

- [ ] **Step 2: Run** `node --test tests/mirage.test.mjs tests/speedo.test.mjs` — expected: FAIL, `mirage.js` not found and `DIALS.fast` undefined.
- [ ] **Step 3: Add the dial** `fast: { max: 1500, step: 250 }` to `DIALS` in `speedo.js` and name it in the comment above.
- [ ] **Step 4: Write `mirage.js`** with exactly these values. The frame: +x to the nose, y up from the ground under the wheels, z across the span. **The origin is 0.3 m ahead of the main wheels, not mid-length**, because the nose angle turns the jet about it.

```js
export const MIRAGE = {
  length: 15.03, top: 4.5, tail: -6.26,                                                               // tail: the rearmost x, the chute housing's end
  // the fuselage's rings, tail to nose: [x, half width, half height, centre y]
  sections: [[-5.7, 0.62, 0.62, 1.95], [-4.4, 0.72, 0.69, 1.9], [-2.5, 0.8, 0.74, 1.79], [-0.8, 0.82, 0.74, 1.74], [1.2, 0.74, 0.73, 1.73],
    [3.2, 0.52, 0.7, 1.71], [4.8, 0.44, 0.5, 1.5], [6.1, 0.38, 0.4, 1.4], [6.74, 0.28, 0.29, 1.34], [7.8, 0.03, 0.03, 1.24]],
  probe: { x0: 7.7, x1: 8.77, y: 1.24, r: 0.03 },
  canopy: { x: 4.8, len: 2.6, w: 0.75, h: 0.5 },
  wing: { y: 1.2, t: 0.14, inner: 0.6, half: 4.11, root: [2.4, -4.6], tip: [-3.68, -4.5] },            // [leading x, trailing x]; 60 degrees of sweep
  canard: { y: 2.05, t: 0.05, inner: 0.7, half: 1.9, root: [3.3, 2.3], tip: [2.2, 1.8] },
  fin: { t: 0.1, outline: [[-0.6, 2.42], [-2.05, 2.87], [-5.15, 4.48], [-6.06, 4.5], [-5.35, 2.4]] },  // [x, y], the fillet first
  chute: { x0: -6.26, x1: -5.2, y: 2.5, r: 0.11 },                                                     // the brake-chute housing under the fin
  intake: { z: 0.5, rings: [[-0.5, 0.3, 0.6, 1.72], [2.2, 0.34, 0.6, 1.72], [4.3, 0.31, 0.48, 1.72]], lip: 0.04,   // one per side, rings as the fuselage's
    cone: { x0: 4.2, x1: 4.65, r: 0.2 } },                                                             // the half-buried shock cone, tip forward
  nozzle: { x0: -6, x1: -5.7, y: 1.95, r0: 0.52, r1: 0.6 },                                            // r0 at the rear
  gear: { nose: { x: 4.57, r: 0.25, w: 0.16 }, main: { x: -0.3, z: 1.57, r: 0.38, w: 0.2 }, legR: 0.07, top: 1.3 },   // top: the main leg's z under the wing
  roundel: { x: -3.3, z: 2.9, size: 1 }, finRoundel: { x: -5, y: 3.45, size: 0.7 },
  reg: { x: -4.2, y: 1.95, z: 0.755, w: 1.7, h: 0.36, turn: 0.056, text: 'J-2399' },
  // the camouflage: grey patches on the green, metres, [x, z or y, rx, ry, angle]
  camo: { top: [[7, 0, 0.9, 0.8, 0], [4.6, 0.1, 1, 0.9, 0.3], [1.6, -0.6, 1.2, 1, -0.4], [-1.2, 0.4, 1.6, 0.9, 0.3], [-4.6, -0.3, 1, 1.1, 0],
    [-0.6, 2.2, 1.3, 0.8, -1], [-3.2, 3.3, 0.9, 0.9, 0], [-1.4, -2.4, 1.2, 0.9, 0.9], [-4, -3.4, 0.8, 0.8, 0]],
    fin: [[-2.6, 2.7, 0.8, 0.6, 0.4], [-5, 4, 0.9, 0.5, 0.5]] },
  colours: { body: '#5b5f3a', green: '#5b5f3a', grey: '#80837a', belly: '#a3a8a6', red: '#c8302a', white: '#f4f2ea', canopy: '#a9c4d2', black: '#15161a', steel: '#6f7478', mount: '#a9b7c6', tyre: '#1c1c1c' },
};
export const MIRAGE_JET = { ...JET, accel: 14, drag: 0.058, vRotate: 52, vLiftAuto: 63, vStall: 44, vFull: 60,
  rollRateMax: 2.4, rollSpin: 4, vLoop: 100, loopRate: 0.8, vRoll: 58, topH: 4.5 };
// how far the nose stands over the flight path (rad), eased at `rate` rad/s: in the air `max` up to `slow` m/s and 0 from
// `fast`; on the ground 0 up to `down` and `max` from `up`
export const MIRAGE_NOSE = { max: 0.2, rate: 0.25, slow: 65, fast: 110, down: 32, up: 48 };
// one 1024 x 1024 canvas: the jet from above, the fin from the side, then the small tiles; all [x, y, w, h]
export const MIRAGE_ATLAS = { w: 1024, h: 1024, regions: { top: [0, 0, 1024, 560], fin: [0, 576, 384, 160] }, topX: [-6.3, 8.8], topZ: 4.15, finX: [-6.2, -0.5], finY: [2.3, 4.6],
  tiles: { roundel: [400, 576, 160, 160], reg: [576, 576, 384, 96], white: [960, 960, 64, 64] } };

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// what the nose settles at: together with a climbing flight path never over `max`, so the tail stays off the grass
function noseTarget(s) {
  const N = MIRAGE_NOSE, room = Math.max(0, N.max - Math.max(0, s.pitch));
  if (s.ground) return Math.min(room, N.max * smooth(N.down, N.up, s.v));
  if (s.stalled || looping(s, MIRAGE_JET) || rolling(s, MIRAGE_JET)) return 0;
  return Math.min(room, N.max * (1 - smooth(N.slow, N.fast, s.v)));
}
export const stepNose = (was, s, dt) => was + clamp(noseTarget(s) - was, -MIRAGE_NOSE.rate * dt, MIRAGE_NOSE.rate * dt);
```

  - `bodySection(x)`: linear between the rings, clamped at both ends.
  - `panelOutline(panel, side)`: `[[root[0], inner], [tip[0], half], [tip[1], half], [root[1], inner]]` with z times `side`. For the wing and the canard.
  - `topUV(x, z)`: x `topX[0]`..`topX[1]` maps to the top region's width, z -`topZ`..`topZ` to its height; `v = 1 - pixelY / h`.
  - `finUV(x, y)`: x `finX[0]`..`finX[1]` to the fin region's width, `finY[1]`..`finY[0]` to its height from top to bottom.
  - `tileUV(name)`: as in `venom.js`, on `MIRAGE_ATLAS`.
  - `MIRAGE_EYE = { x: 4.9, y: s.y + s.hh + 0.2, z: 0 }` with `s = bodySection(4.9)`.
  - `MIRAGE_COCKPIT = cockpitAt(MIRAGE_EYE, { dx0: -7, dx1: -2.5, sweep: 4.59 })`: the wing tops stand where the real wing root is.
  - `MIRAGE_FLYER = { cfg: MIRAGE_JET, stand: JET_STAND, cams: jetCams(1.9, 0.021), side: jetSide(1.9), eye: MIRAGE_EYE, gauge: { ...JET_GAUGE, vMax: 1500 }, probe: MIRAGE_COCKPIT.probe, jet: true, dial: 'fast', nose: stepNose }`.

- [ ] **Step 5: Run** `node --test tests/mirage.test.mjs tests/speedo.test.mjs tests/jet.test.mjs tests/tiger.test.mjs tests/hornet.test.mjs` — expected: PASS.
- [ ] **Step 6: Commit** `feat(plane): the Mirage's numbers, nose rule and 1500 km/h dial (#2695)`.

### Task 2: The Mirage's mesh, camouflage and cockpit

**Files:** `miragemesh.js`, `tests/mirage.test.mjs`

- Create: `miragemesh.js`
- Test: `tests/mirage.test.mjs` (source checks); Task 4's browser tests check the meshes.

**Interfaces:**
- Consumes: everything Task 1 produces; `box, bar, slab` from `planemesh.js`; `jetFlame({ x, y })` from `venommesh.js`; `buildJetCockpit(cfg, cabinAt)` from `venomcockpit.js`; `mergeGeometries` from `three/addons/utils/BufferGeometryUtils.js`, since `planemesh.js`'s `merged` drops the uv.
- Produces: `miragemesh.js` exports `buildMirageJet() -> THREE.Group` and re-exports `MIRAGE_FLYER`.

- [ ] **Step 1: Write the failing test** in `tests/mirage.test.mjs` (add `readFileSync`, `readdirSync` from `node:fs`):

```js
const ROOT = new URL('../', import.meta.url);
const text = (f) => readFileSync(new URL(f, ROOT), 'utf8');
test('mirageModules_noStaticImport_reachesThemFromTheStart', () => {
  for (const f of readdirSync(ROOT).filter((n) => n.endsWith('.js') && n !== 'miragemesh.js'))
    assert.doesNotMatch(text(f), /^\s*(import|export)\b[^;(]*from\s*['"]\.\/mirage(mesh)?\.js['"]/m, f);
  assert.doesNotMatch(text('index.html'), /mirage(mesh)?\.js/);
});
test('mirageModules_together_staySmallAndPullInNoOtherLazyAircraft', () => {
  assert.ok(text('mirage.js').length + text('miragemesh.js').length < 40000);
  assert.match(text('miragemesh.js'), /export \{ MIRAGE_FLYER \} from '\.\/mirage\.js'/);
  for (const f of ['mirage.js', 'miragemesh.js']) assert.doesNotMatch(text(f), /from\s*['"]\.\/(hunter|hornet|pc7|tiger)/, f);
});
```

- [ ] **Step 2: Run** `node --test tests/mirage.test.mjs` — expected: FAIL, `miragemesh.js` not found.
- [ ] **Step 3: Write `miragemesh.js`.** Group contract, the same as `buildVenomJet`, because `game.js` reads it:
  - group `name = 'miragejet'`, `rotation.order = 'YZX'`, origin as in Task 1. No sunk frame.
  - children: mesh `miragejet-body` (casts a shadow), group `miragejet-gearbay` holding mesh `miragejet-gear` (casts a shadow), mesh `miragejet-paint`, the flame `jetFlame({ x: nozzle.x0, y: nozzle.y })`, and group `miragejet-cockpit` (hidden) holding `buildJetCockpit(MIRAGE, MIRAGE_COCKPIT).group`.
  - `userData`: `role: 'miragejet'`, `flame`, `cockpit`, `needles`, `gear` (the bay group), `aroundEye: [body, paint]`, `tris`. No `prop`, no `hook`.
  - Outside views draw exactly 3 meshes with the gear down; the cockpit view draws 7.

  Body, one merged non-indexed geometry with `position, normal, uv, color` on one `MeshLambertMaterial({ map, vertexColors: true, side: DoubleSide })`. Each part is one of two kinds:
  - **skinned**: fuselage, wing, canards, intakes, fin. Per triangle, from its **face** normal, and all three corners the same way:
    - the fin always takes `finUV(x, y)`, vertex colour white;
    - otherwise `ny < -0.35` is the light underside: uv at the centre of the `white` tile, vertex colour `belly`;
    - otherwise `topUV(x, z)`, vertex colour white.
  - **plain** (uv at the centre of the `white` tile, vertex colour from `MIRAGE.colours`): everything else.

  Parts:
  - fuselage: a loft through `sections`, 16 points per ring on the ellipse `(y + hh·sin a, hw·cos a)`. Compute the averaged normals on the indexed loft first, then make it non-indexed. A flat cap at the tail in `steel`, plain.
  - intakes: the same loft per side through `intake.rings`, moved to z `±intake.z`, with a plain `black` ellipse disc `lip` behind the front ring, and the cone (12 segments, tip forward, on the line z `±intake.z`, y 1.72) in `steel`.
  - wing and canards: `panelOutline` per side, extruded by `t` and centred on `y`. Build the `THREE.Shape` from `(x, -z)`, extrude along +z, then `rotateX(-π/2)`, so the outline's z ends up as the jet's z.
  - fin: the outline as `(x, y)` extruded by `t`, centred on z 0.
  - chute housing: a `bar` from `x0` to `x1`, `green`. Probe: a `bar`, `black`.
  - nozzle: one open cylinder tapering from `r1` to `r0`, `steel`, with a `black` disc closing it 0.2 m inside the rear end.
  - canopy: the upper half of a sphere scaled to `len`, `h`, `w`, its base 0.1 m under the fuselage's top at `canopy.x`; `canopy`.

  Gear, vertex colours only, same material as the Venom's: nose leg from the wheel's centre up to the fuselage's underside at x 4.57 plus 0.1; main legs from the wheels at z `main.z` up to the wing's underside at z `gear.top`; legs `mount`, wheels `tyre`.

  Paint, each quad 0.01 m off its surface, atlas material with `alphaTest: 0.5` and `side: DoubleSide`:
  - a roundel of `roundel.size` on the top and the underside of each wing at `(roundel.x, ±roundel.z)`;
  - a roundel of `finRoundel.size` on both faces of the fin;
  - the serial on both sides of the rear fuselage at `(reg.x, reg.y, ±reg.z)`, turned with the taper: `ry = -reg.turn` on the +z side, `Math.PI + reg.turn` on the -z side. Check that the end towards the wing stands further out than the end towards the nozzle. It reads left to right on both sides.

  Atlas canvas, drawn once in `buildMirageJet`, sRGB, anisotropy 4. Clip each region and scale the context so that you draw in metres:
  - `top` and `fin`: fill `green`, then the `grey` patches from `camo.top` and `camo.fin` as ellipses. Soft edges, as sprayed: draw each patch three times, at 1.12 of its size with alpha 0.3, at 1.06 with alpha 0.5, and at 1 opaque. No canvas `filter`, Safari does not have it.
  - tiles: `roundel` a red disc with a white cross; `reg` is `MIRAGE.reg.text` in `white` on transparent; `white` is plain `#ffffff`.

- [ ] **Step 4: Run** `node --test tests/mirage.test.mjs tests/venom.test.mjs tests/jetcockpit.test.mjs` and `node --check miragemesh.js` — expected: PASS.
- [ ] **Step 5: Commit** `feat(plane): the Mirage's mesh, camouflage and cockpit (#2695)`.

### Task 3: Boarding, the drawn nose, the dial and strings

**Files:** `game.js`, `pedia.js`, `strings.js`, `tests/mirage.test.mjs`, `tests/pedia.test.mjs`, `tests/strings.test.mjs`

- Modify: `game.js`, `pedia.js`, `strings.js`
- Test: `tests/mirage.test.mjs`, `tests/pedia.test.mjs`, `tests/strings.test.mjs`

**Interfaces:**
- Consumes: `buildMirageJet`, `MIRAGE_FLYER` from `miragemesh.js`; `LAZY_FLYERS`, `lazyFlyerState`; the row fields `dial` and `nose`.
- Produces: J rows with `plane: 'mirage'`; `PLANE.nose` (rad); `window.__mm.mirage() -> { loaded, loading, nose, drawnPitch }`.

- [ ] **Step 1: Write the failing tests.**

`tests/pedia.test.mjs`, in `pediaStart_flying_opensAtTheAircraftsEntry`: `assert.equal(pediaStart({ kind: 'mirage', last: 'blitz', ids }), 'venomhud');`

`tests/strings.test.mjs`: in `plane hints name the flight-sim keys (#1955)` add `'mirageIn'` to both lists.

`tests/mirage.test.mjs` (import `STRINGS` from `../strings.js`, `kmh5` from `../pedia.js`):

```js
test('mirageStrings_boardingHint_namesTheRealLiftOffSpeed', () => {
  for (const l of ['de', 'en']) {
    assert.ok(STRINGS[l].mirageIn.includes(`${kmh5(MIRAGE_JET.vRotate)} km/h`), l);
    for (const k of ['jumpMirage', 'mirageLoading', 'mirageFailed']) assert.match(STRINGS[l][k], /Mirage/, `${l} ${k}`);
    for (const k of ['jumpMirage', 'mirageIn', 'mirageLoading', 'mirageFailed']) assert.doesNotMatch(STRINGS[l][k], /Dassault/);
  }
});
test('game_loadsTheMirage_onlyThroughOneDynamicImport', () => {
  assert.equal(text('game.js').match(/import\('\.\/miragemesh\.js'\)/g)?.length, 1);
});
```

- [ ] **Step 2: Run** `node --test tests/mirage.test.mjs tests/pedia.test.mjs tests/strings.test.mjs` — expected: FAIL on the new assertions.
- [ ] **Step 3: Strings and Pedia.** Put them next to the Tiger's. `pediaStart` returns `'venomhud'` for `'mirage'` as for the other jets.

| key | de | en |
|---|---|---|
| `jumpMirage` | `Mirage III S (startbereit)` | `Mirage III S (ready for take-off)` |
| `mirageIn` | `Leertaste gibt Schub, ↓ hebt ab 190 km/h ab, N zündet den Nachbrenner` | `Space opens the throttle, ↓ lifts her off from 190 km/h, N lights the afterburner` |
| `mirageLoading` | `Die Mirage rollt an …` | `The Mirage is rolling out …` |
| `mirageFailed` | `Die Mirage liess sich nicht laden. Versuch es nochmals oder lade die Seite neu.` | `The Mirage could not be loaded. Try again or reload the page.` |

- [ ] **Step 4: Boarding in `game.js`.** Add the entry to `LAZY_FLYERS`; the loader itself does not change:

```js
  mirage: { name: 'Mirage', get: () => import('./miragemesh.js'), row: (m) => m.MIRAGE_FLYER, build: (m) => m.buildMirageJet(), loading: 'mirageLoading', failed: 'mirageFailed', mod: null, load: null },
```

  J rows: `['cub', 'venom', 'hunter', 'hornet', 'pc7', 'tiger', 'mirage']`, with `mirage: 'jumpMirage'` in `PLANE_ROWS` and `mirage: 'mirageIn'` in `PLANE_IN`. Extend the `PLANE` comment's kinds.

- [ ] **Step 5: The drawn nose.** `PLANE` gains `nose: 0`, named in its comment: how far the drawn nose stands over the flight path (#2695), 0 for every aircraft without a `nose` row field.
  - `drawPlane(s, nose = 0)` sets `g.rotation.set(s.roll, -s.th, s.pitch + nose)`. Its other callers stay as they are.
  - `const nextNose = (dt) => flyer().nose?.(PLANE.nose, PLANE.st, dt) ?? 0;` next to `drawPlane`.
  - `syncPlaneP` calls `drawPlane(s, PLANE_VIEWS[PLANE.view].eye ? 0 : PLANE.nose)`: from the seat the view stays on the flight path, where the HUD's symbol is.
  - `stepPlaneMode`: `PLANE.nose = nextNose(dt);` directly before its `syncPlaneP()`.
  - `planeToStand`: `PLANE.nose = 0` with the other resets, before its `syncPlaneP()`. Boarding, a crash and `R` all run through it.
  - `beamPlane`, `takeOverPlane` and the test hook `planePose` set `PLANE.nose = nextNose(Infinity)` before their `syncPlaneP()`: a new pose starts with the nose where it belongs. The Infinity step returns the target itself.
  - Nothing writes the angle into `PLANE.st`.

- [ ] **Step 6: The dial and the test hook.** In `hudDial` a row's own `dial` now comes before the jets' scale; the result for every other aircraft stays the same:

```js
function hudDial() {
  if (!PLANE.on) return DIALS.road;
  const { dial, jet } = flyer();
  return dial ? DIALS[dial] : jet ? DIALS.jet : DIALS.road;
}
```

```js
window.__mm.mirage = () => ({ ...lazyFlyerState('mirage'), nose: PLANE.nose, drawnPitch: PLANE.group?.rotation.z ?? null });   // #2695 test hook
```

- [ ] **Step 7: Run** `node --test tests/*.test.mjs` — expected: PASS, the other aircraft's tests included.
- [ ] **Step 8: Commit** `feat(plane): board the Mirage from the J list, nose up when slow (#2695)`.

### Task 4: Browser tests and the changelog

**Files:** `tests/test_mirage.py`, `tests/test_jump.py`, `CHANGELOG.md`

- Create: `tests/test_mirage.py`
- Modify: `tests/test_jump.py`, `CHANGELOG.md`

**Interfaces:**
- Consumes: `open_page`, `plane`, `plane_sim`, `plane_pose`, `jump_into`, `needs_world`, `FRAMES` from `test_plane.py`; hooks `__mm.mirage()`, `plane()`, `cockpitNdc()`, `jetHud()`, `planeNitro()`.

Rows are picked with the query `Mirage III S (`. After a pick wait for `() => window.__mm.plane().kind === 'mirage'`.

- [ ] **Step 1: Write the tests.** Each one collects page errors and asserts there are none.
  - `test_nothing_of_the_mirage_loads_before_it_is_picked`: listen to request URLs from before `goto`. After the start and after boarding the Venom no URL contains `/mirage`. After the Mirage pick exactly one `/miragemesh.js` and one `/mirage.js`, and no `/hunter`, `/hornet`, `/pc7` or `/tiger`.
  - `test_the_mirage_boards_flies_and_shows_its_cockpit`: after the pick `on`, `ground`, `v == 0`, `gear is True`, `drawCalls == 3`, within 1 m of `stand`. In the cockpit view `cockpit`, `drawCalls == 7`, `jetHud().on`, `topRail` NDC in 0.5..1 and `panelTop` in -1..0. `plane_sim(12, ["Space", "KeyS"])` leaves the ground; posed at 300 m and 100 m/s, 40 s of `Space` exceed 210 m/s with `gear is False` and no crash.
  - `test_the_nose_stands_up_on_a_slow_approach_and_not_in_the_cruise`: posed at 200 m, `v=62`, `vy=-3`, chase view: `mirage().nose > 0.15`, and `drawnPitch - plane().pitch` equals `nose` within 1e-6. Posed at 300 m and 200 m/s: `nose == 0` and `drawnPitch` equals `pitch`.
  - `test_the_cockpit_view_stays_on_the_flight_path`: the slow pose again, cockpit view, `plane_sim(0.1)`: `nose > 0.15`, but `drawnPitch` equals `plane().pitch` within 1e-6.
  - `test_the_nose_angle_is_gone_after_a_switch`: the slow pose, then pick the Venom: `mirage().nose == 0`; the Venom posed at 200 m and 40 m/s has `drawnPitch` equal to `pitch`.
  - `test_the_mirage_reads_its_own_dial`: after `FRAMES` the texts in `#speedolabels` are 0 to 1500 in steps of 250. After picking the Venom they run to 1200, and after leaving it with `KeyE` on the ground to 240.
  - `test_n_lights_the_mirages_flame`: with `KeyN` held, `planeNitro()` reports `boost` and `flame` in the chase view.
- [ ] **Step 2: `tests/test_jump.py`.** One more row than the Tiger left: raise `ALL_ROWS`'s last addend by 1 and name the Mirage in its comment. In `test_flugplatz_schupfart_is_listed_and_jumpable` insert after the Tiger's entry:

```python
{"n": "Mirage III S (ready for take-off)", "g": "Schupfart", "modern": True},
```

- [ ] **Step 3: `CHANGELOG.md`**, newest first under `[Unreleased]` → `### Added`, with the time from `TZ=Europe/Zurich date '+%F %H:%M'`:

```markdown
- `<timestamp>` Schneller fliegt hier niemand: die **Mirage III S** mit Deltaflügel und Tarnanstrich. Drück <kbd>J</kbd> und wähl **Mirage III S (startbereit)**. Mit <kbd>N</kbd> fliegt sie schneller als der **Schall**. Dafür landet sie auch am schnellsten, mit hoch erhobener Nase.
  - en: Nothing here flies faster: the **Mirage III S** with her delta wing and camouflage. Press <kbd>J</kbd> and pick **Mirage III S (ready for take-off)**. With <kbd>N</kbd> she flies faster than **sound**. In return she also lands the fastest, with her nose held high.
```

- [ ] **Step 4: Check** `python3 -m py_compile tests/test_mirage.py tests/test_jump.py` and `node --test tests/*.test.mjs` — expected: both clean. Do not run the browser tests here.
- [ ] **Step 5: Commit** `test(plane): the Mirage in the browser, changelog (#2695)`, push, and open the draft PR. The PR's `Tests` run is the evidence for the browser tests; fix red shards in the PR. In the PR body ask the maintainer to look at the jet from all five views and to fly one approach in the side view, since no test judges her shape or camouflage.
