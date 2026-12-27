// #2448: the encyclopedia's entries, numbers and figure marks. Pure module, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kmh5, pediaEntries, pediaStart, HUD_MARKS, HUD_FIG, markPos } from '../pedia.js';
import { hudLayout } from '../hudtape.js';
import { PLANE } from '../plane.js';
import { JET } from '../jet.js';
import { STRINGS, translate } from '../strings.js';

const FLY = ['venomhud', 'takeoff', 'stunts', 'stall', 'gauges', 'boost'];
const list = (offered = () => true) => pediaEntries({ offered, regionStrings: { intro: 'introWorld' }, num: String });
const paras = (id) => list().find(e => e.id === id).paras;

test('kmh5_flightSpeeds_matchTheToasts', () => {
  assert.equal(kmh5(PLANE.vRotate), 65);
  assert.equal(kmh5(JET.vRotate), 140);
  assert.equal(kmh5(10), 40);   // 36 km/h rounds up
  assert.equal(kmh5(12.5), 45);   // exactly 45 stays
});

test('pediaEntries_everyMode_flyingFirstThenModesInButtonOrder', () => {
  assert.deepEqual(list().map(e => e.id), [...FLY, 'cruise', 'trial', 'blitz', 'hunt', 'view', 'tutorial', 'era', 'future', 'delivery']);
  assert.deepEqual(list().filter(e => e.fig).map(e => e.id), ['venomhud']);
  assert.ok(list().every(e => e.cat === (FLY.includes(e.id) ? 'fly' : 'modes')));
});

test('pediaEntries_racelessWorld_onlyOfferedModes', () => {
  assert.deepEqual(list(m => ['cruise', 'hunt'].includes(m)).map(e => e.id), [...FLY, 'cruise', 'hunt']);
});

test('pediaEntries_modes_reuseTheIntroTexts', () => {
  assert.deepEqual(paras('blitz'), [['blitzIntro']]);
  assert.deepEqual(paras('trial'), [['introWorld']]);
  assert.deepEqual(paras('delivery'), [['deliveryIntro']]);
});

test('pediaEntries_flying_numbersComeFromTheFlightConfigs', () => {
  assert.deepEqual(paras('takeoff')[0], ['pediaTakeoff1', kmh5(PLANE.vRotate), kmh5(JET.vRotate)]);
  assert.deepEqual(paras('stunts')[0], ['pediaStunts1', String(PLANE.loopHoldS), kmh5(PLANE.vLoop), kmh5(JET.vLoop)]);
  assert.deepEqual(paras('stunts')[1], ['pediaStunts2', kmh5(PLANE.vRoll), kmh5(JET.vRoll)]);
  assert.deepEqual(paras('stunts').slice(2), [['pediaStunts3'], ['pediaStunts4']]);   // #2580
  assert.deepEqual(paras('stall')[0], ['pediaStall1', kmh5(PLANE.vStall), kmh5(JET.vStall)]);
});

test('pediaStart_flying_opensAtTheAircraftsEntry', () => {
  const ids = list().map(e => e.id);
  assert.equal(pediaStart({ kind: 'venom', last: 'blitz', ids }), 'venomhud');
  assert.equal(pediaStart({ kind: 'hunter', last: 'blitz', ids }), 'venomhud');   // #2691
  assert.equal(pediaStart({ kind: 'mirage', last: 'blitz', ids }), 'venomhud');   // #2695
  assert.equal(pediaStart({ kind: 'cub', last: 'blitz', ids }), 'takeoff');
  assert.equal(pediaStart({ kind: null, last: 'blitz', ids }), 'blitz');
  assert.equal(pediaStart({ kind: null, last: 'gone', ids }), 'venomhud');
  assert.equal(pediaStart({ kind: null, last: null, ids }), 'venomhud');
});

test('HUD_MARKS_eightPartsInsideTheVisibleBandAndApart', () => {
  assert.deepEqual(HUD_MARKS.map(m => m.id), ['speed', 'alt', 'radar', 'heading', 'symbol', 'g', 'vs', 'thr']);
  assert.deepEqual(HUD_MARKS.map(m => m.n), [1, 2, 3, 4, 5, 6, 7, 8]);
  const at = HUD_MARKS.map(m => markPos(m.id));
  for (const p of at) assert.ok(p.left > 0 && p.left < 100 && p.top > 0 && p.top < 100, JSON.stringify(p));
  for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length; j++)
    assert.ok(Math.abs(at[i].left - at[j].left) >= 5 || Math.abs(at[i].top - at[j].top) >= 12, `${i} ${j}`);
});

test('HUD_FIG_bandHoldsTheWholeLayout', () => {
  for (const [k, r] of Object.entries(hudLayout(1, 1))) assert.ok(r.y >= HUD_FIG.top && r.y + r.h <= HUD_FIG.bottom, k);
});

test('pediaStrings_everyKeyExistsAndTakesItsArguments', () => {
  const uses = [...list().flatMap(e => [[e.title], ...e.paras]), ...HUD_MARKS.flatMap(m => [[m.term], [m.text]]),
    ['pediaBtn'], ['pediaSub'], ['pediaList'], ['pediaCatFly'], ['pediaCatModes'], ['keyPedia'], ['pediaFig']];
  for (const lang of ['en', 'de']) for (const [key, ...args] of uses) {
    const value = STRINGS[lang][key];
    assert.ok(value !== undefined, `${lang} ${key}`);
    assert.equal(typeof value === 'function' ? value.length : 0, args.length, `${lang} ${key}`);
    const text = translate(lang, key, ...args);
    for (const a of args) assert.ok(text.includes(String(a)), `${lang} ${key} shows ${a}`);
  }
});
