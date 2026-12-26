// #2691: the Hunter's numbers -- pure, `node --test tests/hunter.test.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { HUNTER, HUNTER_JET, HUNTER_EYE, HUNTER_COCKPIT, HUNTER_FLYER } from '../hunter.js';
import { JET, JET_STAND, JET_CAMS, JET_SIDE, jetCams, jetSide } from '../jet.js';
import { cockpitAt, JET_GAUGE } from '../jetcockpit.js';
import { STRINGS } from '../strings.js';
import { kmh5 } from '../pedia.js';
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
test('jetCams_atTheVenomsScale_areTheVenomsOwnCamerasAndSide', () => {
  assert.deepEqual(jetCams(1.4, 0.03), JET_CAMS);
  assert.deepEqual(jetSide(1.4), JET_SIDE);
  assert.ok(jetCams(1.9, 0.024).chase.camDist > JET_CAMS.chase.camDist);
});
test('HUNTER_sizes_makeAHunterAndNotAVenom', () => {
  assert.ok(HUNTER.length > HUNTER.span, 'longer than wide');
  close(HUNTER.length, 14, 1e-9);
  close(HUNTER.span, 10.38, 1e-9);
  assert.ok(HUNTER.length > 9.7 && HUNTER.span < 12.7, 'a longer, narrower jet than the Venom');
  assert.ok(HUNTER_JET.topH >= HUNTER.top, 'the fin tip is inside the plane\'s own height');
  assert.ok(HUNTER.flame.x < -HUNTER.length / 2 + 0.3 && HUNTER.flame.x > -HUNTER.length / 2 - 1, 'the flame starts at the tail');
  assert.ok(HUNTER.exhaust.x > HUNTER.flame.x && HUNTER.exhaust.r > 0);
});
test('HUNTER_EYE_sitsInTheCanopyAndTheCabinInsideTheNose', () => {
  assert.equal(HUNTER_EYE.z, 0);
  assert.ok(HUNTER_EYE.x > HUNTER.canopy.x0 && HUNTER_EYE.x < HUNTER.canopy.x1, 'under the glass');
  close(HUNTER_EYE.x, HUNTER.head[0], 0.1);
  close(HUNTER_EYE.y, HUNTER.head[1], 0.1);
  assert.ok(HUNTER_COCKPIT.noseDeck.x1 < HUNTER.length / 2);
  assert.ok(HUNTER_COCKPIT.screen.hoop.x < HUNTER.canopy.x1, 'the windscreen stands inside the glass');
});
test('HUNTER_COCKPIT_wingTops_standWhereTheModelsWingIs', () => {
  const { wing } = HUNTER;
  for (const w of HUNTER_COCKPIT.wingTops) {
    close(w.x1, wing.lead, 1e-9, 'leading edge');
    close(w.x0, wing.trail, 1e-9, 'trailing edge');
    close((w.y0 + w.y1) / 2, wing.top, 0.06, 'top surface');
    close(w.sweep, wing.sweep, 1e-9);
  }
});
test('cockpitAt_withoutAWing_keepsTheVenomsWingTops', () => {
  const eye = { x: 2, y: 1, z: 0 }, [w] = cockpitAt(eye).wingTops;
  close(w.x0, eye.x - 3.00, 1e-9); close(w.x1, eye.x - 0.50, 1e-9); close(w.sweep, 0.68, 1e-9);
  close(w.y0, eye.y - 0.80, 1e-9); close(w.y1, eye.y - 0.74, 1e-9);
});
test('HUNTER_GAUGE_isTheJetsDialWithAWiderAirspeedScale', () => {
  assert.deepEqual({ ...HUNTER_FLYER.gauge, vMax: JET_GAUGE.vMax }, JET_GAUGE);
});

const ROOT = new URL('../', import.meta.url);
const text = (f) => readFileSync(new URL(f, ROOT), 'utf8');
test('hunterModules_noStaticImport_reachesThemFromTheStart', () => {
  for (const f of readdirSync(ROOT).filter((n) => n.endsWith('.js') && n !== 'huntermesh.js'))
    assert.doesNotMatch(text(f), /^\s*(import|export)\b[^;(]*from\s*['"]\.\/hunter(mesh)?\.js['"]/m, f);
  assert.doesNotMatch(text('index.html'), /hunter(mesh)?\.(js|glb)/i, 'index.html names no Hunter module or file');   // its About credit line is static text
});
test('hunterModel_nothingAtTheStart_namesTheFile', () => {
  // the start's own lists: the page, the early data requests, the manifest. Only huntermesh.js asks for the model.
  for (const f of ['earlyfetch.js', 'manifest.webmanifest', 'loading.js', 'preupload.js', 'datacache.js'])
    assert.doesNotMatch(text(f), /hunter/i, f);
  assert.doesNotMatch(text('index.html'), /hunter(mesh)?\.(js|glb)|preload[^>]*hunter/i);
  const askers = readdirSync(ROOT).filter((n) => n.endsWith('.js') && n !== 'hunter.js' && /hunter\.glb/.test(text(n)));   // hunter.js only names it in a comment
  assert.deepEqual(askers, ['huntermesh.js']);
});
test('hunterModules_together_staySmall', () => {
  assert.ok(text('hunter.js').length + text('huntermesh.js').length < 20000);
  assert.match(text('huntermesh.js'), /export \{ HUNTER_FLYER \} from '\.\/hunter\.js'/);
});
test('hunterGlb_nodesAndFrame_areTheContractTheMeshReads', () => {
  const b = readFileSync(new URL('assets/hunter.glb', ROOT)), json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)));
  const names = json.nodes.map((n) => n.name);
  for (const n of ['hunter', 'body', 'canopy', 'gear', 'gear_nose', 'gear_left', 'gear_right']) assert.ok(names.includes(n), n);
  for (const n of json.nodes) for (const k of ['translation', 'rotation', 'scale', 'matrix']) assert.equal(n[k], undefined, `${n.name} has no ${k}`);
  assert.deepEqual(json.nodes.find((n) => n.name === 'gear').children.map((i) => json.nodes[i].name), ['gear_nose', 'gear_left', 'gear_right']);
  assert.ok(json.materials.some((m) => m.extras?.glass), 'the canopy is the glass material');
});
test('jetFlame_andJetCockpit_takeTheirPlaceFromTheCaller', () => {
  assert.match(text('venommesh.js'), /export function jetFlame\(\{ x, y \}\)/);
  assert.match(text('venommesh.js'), /jetFlame\(\{ x: cfg\.pod\.x0, y: cfg\.belly \+ cfg\.pod\.h \/ 2 \}\)/);
  assert.match(text('venomcockpit.js'), /export function buildJetCockpit\(cfg = VENOM, cabinAt = cockpitAt\(JET_EYE\)\)/);
});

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
