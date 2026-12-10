// #1422: the Advent calendar's pure rules -- the date window, the doors, the gift table, the timers and the store.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ADVENT, GIFTS, GIFT_KINDS, ZERO_GIFT, adventFor, seasonYear, doorState, openDoor, storageKey, loadOpened, saveOpened, startGift, tickGifts, activeGifts, giftClock, giftDrive, driveGiftRunning, inAdventSite } from '../advent.js';

const DRIVE = { top: 60, topNitro: 90, accel: 16, accelNitro: 34, grip: 9 };

function fakeStore() {
  const map = new Map();
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)) };
}

test('adventFor_DatesAroundTheWindow_ShowsFromDecemberToSixJanuary', () => {
  assert.equal(adventFor(new Date(2026, 10, 30)).shown, false);
  assert.deepEqual(adventFor(new Date(2026, 11, 1)), { shown: true, day: 1, year: 2026 });
  assert.equal(adventFor(new Date(2026, 11, 6)).day, 6);
  assert.equal(adventFor(new Date(2026, 11, 24)).day, 24);
  assert.deepEqual(adventFor(new Date(2026, 11, 25)), { shown: true, day: 24, year: 2026 });
  assert.deepEqual(adventFor(new Date(2027, 0, 6)), { shown: true, day: 24, year: 2026 });
  assert.equal(adventFor(new Date(2027, 0, 7)).shown, false);
});

test('seasonYear_January_BelongsToThePreviousDecember', () => {
  assert.equal(seasonYear(new Date(2027, 0, 3)), 2026);
  assert.equal(seasonYear(new Date(2026, 11, 3)), 2026);
});

test('adventFor_Param_ForcesADayOrOff_AndIgnoresGarbage', () => {
  const d = new Date(2026, 5, 1);
  assert.deepEqual(adventFor(d, '12'), { shown: true, day: 12, year: 2026 });
  assert.equal(adventFor(d, '0').shown, false);
  assert.equal(adventFor(new Date(2026, 11, 6), '0').shown, false);
  assert.equal(adventFor(new Date(2026, 11, 6), '99').day, 6);
  assert.equal(adventFor(new Date(2026, 11, 6), 'x').day, 6);
  assert.equal(adventFor(d, '99').shown, false);
  assert.equal(adventFor(d, null).shown, false);
});

test('doorState_DayAndOpened_LocksTheFutureAndMarksTheOpened', () => {
  assert.equal(doorState(6, [3], 7), 'locked');
  assert.equal(doorState(6, [3], 3), 'opened');
  assert.equal(doorState(6, [3], 6), 'due');
  assert.equal(doorState(6, [3], 1), 'due');
});

test('openDoor_LockedOrOpenedDoor_ReturnsNull', () => {
  assert.equal(openDoor(6, [3], 7), null);
  assert.equal(openDoor(6, [3], 3), null);
});

test('openDoor_DueDoor_AddsTheDaySortedAndGivesTheGift', () => {
  const r = openDoor(6, [3], 1);
  assert.deepEqual(r.opened, [1, 3]);
  assert.equal(r.gift.kinds[0].kind, 'turbo');
  assert.deepEqual(openDoor(6, [], 6).opened, [6]);
});

test('GIFTS_Table_HasTwentyFourDaysAndAFinale', () => {
  assert.equal(GIFTS.length, 24);
  GIFTS.forEach((g, i) => {
    assert.equal(g.day, i + 1);
    assert.ok(g.kinds.length >= 1, `day ${g.day}`);
    for (const k of g.kinds) assert.ok(GIFT_KINDS.includes(k.kind), `day ${g.day}: ${k.kind}`);
  });
  assert.equal(GIFTS[23].kinds.length, 4);
  assert.equal(GIFT_KINDS.length, 6);
});

test('tickGifts_PastTheEnd_NeverGoesBelowZero', () => {
  assert.equal(tickGifts({ ...ZERO_GIFT, turbo: 1 }, 5).turbo, 0);
  assert.deepEqual(tickGifts(ZERO_GIFT, 1), ZERO_GIFT);
  assert.equal(tickGifts({ ...ZERO_GIFT, grip: 10 }, 4).grip, 6);
});

test('startGift_RunningTimer_KeepsTheLongerOne_AndReportsRepair', () => {
  const a = startGift({ ...ZERO_GIFT, turbo: 200 }, GIFTS[0]);
  assert.equal(a.timers.turbo, 200);
  assert.equal(a.repair, false);
  const b = startGift(ZERO_GIFT, GIFTS[0]);
  assert.equal(b.timers.turbo, 90);
  const c = startGift(ZERO_GIFT, GIFTS[9]);
  assert.equal(c.repair, true);
  assert.ok(c.timers.turbo > 0, 'the repair door is never empty');
  const fin = startGift(ZERO_GIFT, GIFTS[23]);
  for (const k of ['turbo', 'nitro', 'grip', 'sparkle']) assert.equal(fin.timers[k], 300, k);
});

test('giftDrive_NoDriveGift_ReturnsTheSameDrive', () => {
  assert.equal(giftDrive(DRIVE, ZERO_GIFT), DRIVE);
  assert.equal(giftDrive(DRIVE, { ...ZERO_GIFT, sparkle: 9, turbo: 3, moon: 2 }), DRIVE);
});

test('giftDrive_Nitro_RaisesOnlyTheNitroValues', () => {
  const d = giftDrive(DRIVE, startGift(ZERO_GIFT, GIFTS[3]).timers);
  assert.equal(d.topNitro, 112.5);
  assert.equal(d.accelNitro, 42.5);
  assert.equal(d.top, 60);
  assert.equal(d.grip, 9);
});

test('giftDrive_Grip_RaisesOnlyTheGrip', () => {
  const d = giftDrive(DRIVE, startGift(ZERO_GIFT, GIFTS[2]).timers);
  assert.equal(d.grip, 13.5);
  assert.equal(d.topNitro, 90);
});

test('driveGiftRunning_SparkleOnly_IsCosmetic', () => {
  assert.equal(driveGiftRunning({ ...ZERO_GIFT, sparkle: 9 }), false);
  assert.equal(driveGiftRunning(ZERO_GIFT), false);
  for (const k of ['turbo', 'nitro', 'grip', 'moon']) assert.equal(driveGiftRunning({ ...ZERO_GIFT, [k]: 1 }), true, k);
});

test('saveOpened_ThenLoadOpened_RoundTripsSorted', () => {
  const st = fakeStore();
  saveOpened(st, 2026, [3, 1]);
  assert.equal(st.getItem('mm.advent.2026'), '[1,3]');
  assert.deepEqual(loadOpened(st, 2026), [1, 3]);
  assert.equal(storageKey(2026), 'mm.advent.2026');
});

test('loadOpened_GarbageOrABlockedStore_IsEmpty', () => {
  const st = fakeStore();
  st.setItem('mm.advent.2026', '{bad');
  assert.deepEqual(loadOpened(st, 2026), []);
  st.setItem('mm.advent.2026', '[0,3,"x",99,3]');
  assert.deepEqual(loadOpened(st, 2026), [3]);
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.deepEqual(loadOpened(blocked, 2026), []);
  assert.doesNotThrow(() => saveOpened(blocked, 2026, [1]));
  assert.deepEqual(loadOpened(null, 2026), []);
});

test('ADVENT_Site_FitsTheThirtyMetreTree', () => {
  assert.equal(ADVENT.keep, 16); assert.equal(ADVENT.reach, 18); assert.equal(ADVENT.near, 60);
  assert.ok(inAdventSite(ADVENT.x + 15.9, 170)); assert.ok(!inAdventSite(ADVENT.x + 16.1, 170));
});

test('inAdventSite_TheKeepCircle_HoldsTreesAndPropsOff', () => {
  assert.equal(inAdventSite(ADVENT.x, ADVENT.z, 0), true);
  assert.equal(inAdventSite(503, 170, 2), true);
  assert.equal(inAdventSite(520, 170, 0), false);
});

test('activeGifts_NoTimerRunning_IsEmpty', () => {
  assert.deepEqual(activeGifts({ ...ZERO_GIFT }), []);
});

test('activeGifts_SeveralTimers_KeepsTheFixedKindOrder', () => {
  const out = activeGifts({ turbo: 0, nitro: 12.5, grip: 0, moon: 3, sparkle: 0.1 });
  assert.deepEqual(out.map(g => g.kind), ['nitro', 'moon', 'sparkle']);
  assert.equal(out[0].secs, 12.5);
});

test('giftClock_Seconds_RoundsUpAsMinutesAndSeconds', () => {
  assert.equal(giftClock(90), '1:30');
  assert.equal(giftClock(72.4), '1:13');
  assert.equal(giftClock(60), '1:00');
  assert.equal(giftClock(9.01), '0:10');
  assert.equal(giftClock(0.2), '0:01');
  assert.equal(giftClock(300), '5:00');
});
