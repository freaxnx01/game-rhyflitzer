// #2051: the NEW / NEU label's rules -- a vehicle or mode is "new" until picked, at most 30 days after its since date.
// Pure module, node --test only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NEW_DAYS, NEW_MODES, seenFrom, markSeen, isNew, dayKey, validSince } from '../newlabel.js';
import { BOXER } from '../boxer.js';
import { WEDGE } from '../wedge.js';
import { PONY } from '../pony.js';
import { TOURER } from '../tourer.js';
const none = seenFrom(null);

test('isNew_UnseenAndWithin30Days_IsTrue', () => {
  assert.equal(isNew('2026-12-13', none, 'v', 'boxer', '2026-12-13'), true);
  assert.equal(isNew('2026-12-13', none, 'v', 'boxer', '2027-01-12'), true, 'day 30 still shows');
});
test('isNew_Day31OrBeforeSince_IsFalse', () => {
  assert.equal(isNew('2026-12-13', none, 'v', 'boxer', '2027-01-13'), false);
  assert.equal(isNew('2026-12-13', none, 'v', 'boxer', '2026-12-12'), false);
});
test('isNew_AfterMarkSeen_IsFalseForThatIdOnly', () => {
  const s = markSeen(none, 'v', 'boxer');
  assert.equal(isNew('2026-12-13', s, 'v', 'boxer', '2026-12-14'), false);
  assert.equal(isNew('2026-12-13', s, 'v', 'wedge', '2026-12-14'), true);
  assert.equal(isNew('2026-12-13', s, 'm', 'boxer', '2026-12-14'), true, 'vehicles and modes are separate');
});
test('isNew_NoSinceBadSinceOrNoStore_IsFalse', () => {
  assert.equal(isNew(undefined, none, 'v', 'x', '2026-12-14'), false);
  assert.equal(isNew('13.12.2026', none, 'v', 'x', '2026-12-14'), false);
  assert.equal(isNew('2026-12-13', null, 'v', 'x', '2026-12-14'), false, 'blocked storage: nobody is nagged');
});
test('seenFrom_GarbageOrRoundTrip', () => {
  for (const raw of [null, '', 'x', '[]', '{"v":5}']) assert.deepEqual(seenFrom(raw), { v: {}, m: {} });
  assert.equal(seenFrom(JSON.stringify(markSeen(none, 'm', 'future'))).m.future, 1);
});
test('NEW_MODES_AllValid_AndDayKeyIsLocalDate', () => {
  assert.equal(NEW_DAYS, 30);
  for (const since of Object.values(NEW_MODES)) assert.equal(validSince(since), true);
  assert.equal(dayKey(new Date(2026, 11, 3)), '2026-12-03');
});
test('Vehicles_BoxerWedgePony_CarrySince2026_12_13', () => {
  for (const v of [BOXER, WEDGE, PONY]) {
    assert.equal(v.since, '2026-12-13');
    assert.equal(validSince(v.since), true);
  }
});
test('Tourer_LandedOnMain2026_12_14_CarriesSince', () => {
  assert.equal(TOURER.since, '2026-12-14');   // its merge date (3116a2c)
  assert.equal(validSince(TOURER.since), true);
});
