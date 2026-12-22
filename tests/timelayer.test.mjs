import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isEraKey, eraAvailable, clearExempt, ERA_VILLAGE, hideOutsideVillage, eraShown, roadGoneAt, eraRoads, hallGoneIn, eraLockedBy, ERA_CAR, eraCarIn, eraCarOut, eraCarLost } from '../timelayer.js';
import { translate } from '../strings.js';

test('isEraKey: Ctrl+Y by letter; a US key on QWERTZ does not count', () => {
  assert.equal(isEraKey({ key: 'y', ctrlKey: true }), true);
  assert.equal(isEraKey({ key: 'Y', ctrlKey: true }), true);
  assert.equal(isEraKey({ key: 'y', ctrlKey: false }), false);
  assert.equal(isEraKey({ key: 'z', code: 'KeyY', ctrlKey: true }), false);
});

test('eraAvailable: only a world with an era block', () => {
  assert.equal(eraAvailable({ era: { year: 1952 } }), true);
  assert.equal(eraAvailable({}), false);
  assert.equal(eraAvailable(null), false);
});

test('clearExempt: drops modern where keep holds and counts them', () => {
  const bs = [{ id: 1, modern: true }, { id: 2, modern: true }, { id: 3 }];
  assert.equal(clearExempt(bs, b => b.id === 1), 1);
  assert.equal('modern' in bs[0], false);
  assert.equal(bs[1].modern, true);
});

// #1969: outside Sisseln nothing stands in 1952 -- the GWR flag is only accurate where the 1952 houses are traced
test('hideOutsideVillage: flags buildings whose rect centre is outside, counts them', () => {
  const bs = [{ rect: [1, 1] }, { rect: [9, 9], modern: true }, { rect: [50, 0] }];
  assert.equal(hideOutsideVillage(bs, (x) => x > 20), 1);
  assert.equal(bs[0].modern, undefined);
  assert.equal(bs[2].modern, true);
  assert.equal(bs[2].eraOut, true);   // the flag came from the boundary, not from the register
  assert.equal(bs[1].eraOut, undefined);
  assert.equal(ERA_VILLAGE, 'Sisseln');
});

test('eraShown: a modern entry hides while the layer is on', () => {
  assert.equal(eraShown({ modern: true }, true), false);
  assert.equal(eraShown({ modern: true }, false), true);
  assert.equal(eraShown({}, true), true);
});

test('strings: era texts exist in en and de', () => {
  for (const lang of ['en', 'de']) for (const k of ['eraOn', 'eraOff', 'eraNone', 'eraNoDelivery', 'eraRoadGone', 'keyEra', 'aboutGwr', 'aboutHist']) assert.notEqual(translate(lang, k), k, `${lang}.${k}`);
  assert.match(translate('en', 'eraOn'), /Ctrl\+Y/);
  assert.match(translate('de', 'eraOn'), /Ctrl\+Y/);
  assert.match(translate('en', 'eraOn'), /Ctrl\+B/);   // feedback 2026-11-27: the 1952 notice points to black and white
  assert.match(translate('de', 'eraOn'), /Ctrl\+B/);
});

test('roadGoneAt: gone only when every road under the point is modern', () => {
  assert.equal(roadGoneAt([]), false);
  assert.equal(roadGoneAt([{ modern: true, d: 1, hw: 3 }]), true);
  assert.equal(roadGoneAt([{ modern: true, d: 1, hw: 3 }, { modern: false, d: 2, hw: 3 }]), false);
  assert.equal(roadGoneAt([{ modern: true, d: 5, hw: 3 }]), false);
});

test('eraRoads: off keeps all roads, on drops the modern ones', () => {
  const rs = [{ id: 1, modern: true }, { id: 2 }];
  assert.deepEqual(eraRoads(rs, false).map(r => r.id), [1, 2]);
  assert.deepEqual(eraRoads(rs, true).map(r => r.id), [2]);
});

test('hallGoneIn: only a modern building in 1952', () => {   // #1241
  assert.equal(hallGoneIn(true, { modern: true }), true);
  assert.equal(hallGoneIn(false, { modern: true }), false);
  assert.equal(hallGoneIn(true, {}), false);
  assert.equal(hallGoneIn(true, null), false);
});

// #1149: the tutorial runs in today's layer only -- 'armed' and 'racing' are the live states (not 'finished')
test('eraLockedBy: a running tutorial locks the layer', () => {
  assert.equal(eraLockedBy('tutorial', 'armed'), 'tutorial');
  assert.equal(eraLockedBy('tutorial', 'racing'), 'tutorial');
});

test('eraLockedBy: a finished tutorial and every other mode leave it free', () => {
  assert.equal(eraLockedBy('tutorial', 'finished'), null);
  assert.equal(eraLockedBy('cruise', 'racing'), null);
  assert.equal(eraLockedBy('trial', 'armed'), null);
  assert.equal(eraLockedBy('view', 'racing'), null);
});

test('eraNoTutorial is translated in en and de', () => {
  assert.equal(translate('en', 'eraNoTutorial'), 'Not during the tutorial');
  assert.equal(translate('de', 'eraNoTutorial'), 'Nicht während des Tutorials');
});

// #1968: the car the 1952 mode switches to, and the car it gives back
test('eraCarIn_AnotherCar_PicksTheEnteAndRemembersTheCar', () => {
  assert.deepEqual(eraCarIn({ id: 'beetle', paint: 'swiss' }), { pick: 'duck', remember: { id: 'beetle', paint: 'swiss' } });
});

test('eraCarIn_AlreadyTheEnte_ChangesNothing', () => {
  assert.equal(eraCarIn({ id: ERA_CAR, paint: 'sunflower' }), null);
});

test('eraCarIn_DoesNotShareTheCallersObject', () => {
  const current = { id: 'beetle', paint: 'swiss' };
  const result = eraCarIn(current);
  current.paint = 'navy';
  assert.equal(result.remember.paint, 'swiss');
});

test('eraCarOut_StillTheEnte_GivesTheRememberedCarBack', () => {
  assert.deepEqual(eraCarOut(ERA_CAR, { id: 'beetle', paint: 'swiss' }), { id: 'beetle', paint: 'swiss' });
});

test('eraCarOut_PickedAnotherCarIn1952_KeepsThePick', () => {
  assert.equal(eraCarOut('modelt', { id: 'beetle', paint: 'swiss' }), null);
});

test('eraCarOut_NothingRemembered_ChangesNothing', () => {
  assert.equal(eraCarOut(ERA_CAR, null), null);
});

test('eraCarLost_TheEntesModelFailed_GivesTheRememberedCarBack', () => {
  assert.deepEqual(eraCarLost(ERA_CAR, { id: 'beetle', paint: 'swiss' }), { id: 'beetle', paint: 'swiss' });
});

test('eraCarLost_AnotherCarsModelFailed_LeavesTheFallbackAlone', () => {
  assert.equal(eraCarLost('modelt', { id: 'beetle', paint: 'swiss' }), null);
});

test('eraCarLost_NothingRemembered_LeavesTheFallbackAlone', () => {
  assert.equal(eraCarLost(ERA_CAR, null), null);
});
