// #2695: the Mirage's numbers -- pure, `node --test tests/mirage.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { MIRAGE, MIRAGE_JET, MIRAGE_NOSE, MIRAGE_EYE, MIRAGE_COCKPIT, MIRAGE_FLYER, stepNose } from '../mirage.js';
import { HUNTER_JET } from '../hunter.js';
import { JET, JET_STAND } from '../jet.js';
import { planeStart, stepPlane, looping, touchdown } from '../plane.js';
import { PLANE_NITRO } from '../planenitro.js';
import { DIALS } from '../speedo.js';
import { STRINGS } from '../strings.js';
import { kmh5 } from '../pedia.js';
import { CARRIER, catapultAccel, catapultStart, deckY, onDeck } from '../carrier.js';

const DT = 1 / 60, DECK = deckY(), JETS = [JET, HUNTER_JET];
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
test('MIRAGE_FLYER_row_isAJetWithoutHookOrBoardingPoint', () => {
  assert.equal(MIRAGE_FLYER.jet, true);
  for (const k of ['hook', 'board']) assert.equal(MIRAGE_FLYER[k], undefined, k);
  assert.equal(MIRAGE_FLYER.cfg, MIRAGE_JET);
  assert.equal(MIRAGE_FLYER.nose, stepNose);
  assert.equal(MIRAGE_FLYER.stand, JET_STAND);
  assert.equal(MIRAGE_FLYER.eye, MIRAGE_EYE);
  assert.deepEqual(Object.keys(MIRAGE_FLYER.probe), ['panelTop', 'topRail', 'sight', 'noseEnd']);
  assert.deepEqual(Object.keys(MIRAGE_FLYER.cams), ['chase', 'near', 'drone']);
});
test('MIRAGE_JET_from60To150_isQuickerThanTheHunter', () => {
  const secs = (cfg) => { let s = air({ v: 60 }), t = 0; while (s.v < 150 && t < 60) { s = stepPlane(s, FULL, DT, 0, cfg); t += DT; } return t; };
  assert.ok(secs(MIRAGE_JET) < secs(HUNTER_JET));
});

const ROOT = new URL('../', import.meta.url);
const text = (f) => readFileSync(new URL(f, ROOT), 'utf8');
test('mirageModules_noStaticImport_reachesThemFromTheStart', () => {
  for (const f of readdirSync(ROOT).filter((n) => n.endsWith('.js') && n !== 'miragemesh.js'))
    assert.doesNotMatch(text(f), /^\s*(import|export)\b[^;(]*from\s*['"]\.\/mirage(mesh)?\.js['"]/m, f);
  for (const f of ['index.html', 'earlyfetch.js', 'manifest.webmanifest', 'loading.js', 'preupload.js', 'datacache.js'])
    assert.doesNotMatch(text(f), /mirage(mesh)?\.(js|glb)/i, f);
  assert.equal(text('game.js').match(/import\('\.\/miragemesh\.js'\)/g)?.length, 1);
});
test('mirageModules_theirImports_leaveTheOtherLazyJetsAlone', () => {
  for (const f of ['mirage.js', 'miragemesh.js']) assert.doesNotMatch(text(f), /['"]\.\/hunter(mesh)?\.js['"]/, f);
});
test('mirageStrings_boardingHint_namesTheRealLiftOffSpeed', () => {
  for (const l of ['de', 'en']) {
    assert.ok(STRINGS[l].mirageIn.includes(`${kmh5(MIRAGE_JET.vRotate)} km/h`), l);
    for (const k of ['jumpMirage', 'mirageLoading', 'mirageFailed']) assert.match(STRINGS[l][k], /Mirage/, `${l} ${k}`);
    for (const k of ['jumpMirage', 'mirageIn', 'mirageLoading', 'mirageFailed']) assert.doesNotMatch(STRINGS[l][k], /Dassault/);
  }
});
test('mirageGlb_nodesAndFrame_areTheContractTheMeshReads', () => {
  const b = readFileSync(new URL('assets/mirage.glb', ROOT)), json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)));
  const names = json.nodes.map((n) => n.name);
  for (const n of ['mirage', 'body', 'canopy', 'gear', 'gear_nose', 'gear_left', 'gear_right']) assert.ok(names.includes(n), n);
  for (const n of json.nodes) for (const k of ['translation', 'rotation', 'scale', 'matrix']) assert.equal(n[k], undefined, `${n.name} has no ${k}`);
  assert.deepEqual(json.nodes.find((n) => n.name === 'gear').children.map((i) => json.nodes[i].name), ['gear_nose', 'gear_left', 'gear_right']);
  assert.ok(json.materials.some((m) => m.extras?.glass), 'the canopy is the glass material');
});
test('MIRAGE_sizes_makeADeltaTurningAheadOfHerMainWheels', () => {
  close(MIRAGE.nose - MIRAGE.tail, MIRAGE.length, 0.01);
  assert.ok(MIRAGE.length > 1.7 * MIRAGE.span, 'long and narrow');
  assert.ok(MIRAGE.flame.x < MIRAGE.exhaust.x && MIRAGE.flame.x > MIRAGE.tail - 1, 'the flame starts at the nozzle');
});
test('MIRAGE_noseFullyUpOnTheGround_nozzleClearsIt', () => {
  const { x, y, r } = MIRAGE.exhaust, a = MIRAGE_NOSE.max;
  assert.ok((x - 0.3) * Math.sin(a) + (y - r) * Math.cos(a) > 0.1);   // the nozzle's rear rim, 0.3 m behind its centre
});
test('MIRAGE_EYE_sitsUnderTheGlass', () => {
  assert.ok(MIRAGE_EYE.x > MIRAGE.canopy.x0 && MIRAGE_EYE.x < MIRAGE.canopy.x1);
  assert.equal(MIRAGE_EYE.z, 0);
  assert.equal(MIRAGE_FLYER.eye, MIRAGE_EYE);
  assert.ok(MIRAGE_FLYER.cams.near.camDist > -MIRAGE.tail + 4, 'the near camera stays clear of the tail');
});
test('MIRAGE_sizes_makeADeltaTurningAheadOfHerMainWheels', () => {
  assert.ok(Math.abs(MIRAGE.nose - MIRAGE.tail - MIRAGE.length) < 0.01);
  assert.ok(MIRAGE.length > 1.7 * MIRAGE.span, 'long and narrow');
  assert.ok(MIRAGE.flame.x < MIRAGE.exhaust.x && MIRAGE.flame.x > MIRAGE.tail - 1, 'the flame starts at the nozzle');
});
test('MIRAGE_noseFullyUpOnTheGround_nozzleClearsIt', () => {
  const { x, y, r } = MIRAGE.exhaust, a = MIRAGE_NOSE.max;
  assert.ok((x - 0.3) * Math.sin(a) + (y - r) * Math.cos(a) > 0.1);   // the nozzle's rear rim, 0.3 m behind its centre
});
test('MIRAGE_EYE_sitsUnderTheGlass', () => {
  assert.ok(MIRAGE_EYE.x > MIRAGE.canopy.x0 && MIRAGE_EYE.x < MIRAGE.canopy.x1);
  assert.equal(MIRAGE_EYE.z, 0);
  assert.equal(MIRAGE_FLYER.eye, MIRAGE_EYE);
  assert.ok(MIRAGE_FLYER.cams.near.camDist > -MIRAGE.tail + 4, 'the near camera stays clear of the tail');
});
test('MIRAGE_sizes_makeADeltaTurningAheadOfHerMainWheels', () => {
  assert.ok(Math.abs(MIRAGE.nose - MIRAGE.tail - MIRAGE.length) < 0.01);
  assert.ok(MIRAGE.length > 1.7 * MIRAGE.span, 'long and narrow');
  assert.ok(MIRAGE.flame.x < MIRAGE.exhaust.x && MIRAGE.flame.x > MIRAGE.tail - 1, 'the flame starts at the nozzle');
});
test('MIRAGE_noseFullyUpOnTheGround_nozzleClearsIt', () => {
  const { x, y, r } = MIRAGE.exhaust, a = MIRAGE_NOSE.max;
  assert.ok((x - 0.3) * Math.sin(a) + (y - r) * Math.cos(a) > 0.1);   // the nozzle's rear rim, 0.3 m behind its centre
});
test('MIRAGE_EYE_sitsUnderTheGlass', () => {
  assert.ok(MIRAGE_EYE.x > MIRAGE.canopy.x0 && MIRAGE_EYE.x < MIRAGE.canopy.x1);
  assert.equal(MIRAGE_EYE.z, 0);
  assert.equal(MIRAGE_FLYER.eye, MIRAGE_EYE);
  assert.ok(MIRAGE_FLYER.cams.near.camDist > -MIRAGE.tail + 4, 'the near camera stays clear of the tail');
});
