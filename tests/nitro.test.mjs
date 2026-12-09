// #657: the limited nitro tank — drains while boosting, refills with time and per knocked-over prop, locks empty
// until a re-arm level. Pure module, so node --test can import it without a browser; game.js wires it up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NITRO, LIMITED_MODES, NITRO_MODES, NITRO_STORE, nitroModeFrom, nitroLimited, fullTank, stepTank, addKnockBonus, knockDelta } from '../nitro.js';

test('NITRO_table_values', () => {
  assert.deepEqual(NITRO, { drain: 0.25, refill: 0.04, rearm: 0.2, knockBonus: 0.2 });   // 4 s of boost, 25 s refill, re-arm at 0.2, +0.2 per prop
});

test('nitroLimited_singlePlayer_onlyRaceModes', () => {
  for (const mode of ['trial', 'blitz', 'track']) assert.equal(nitroLimited(mode), true, mode);
  for (const mode of ['cruise', 'hunt', 'delivery', 'tutorial', 'future', 'view']) assert.equal(nitroLimited(mode), false, mode);
});

test('nitroLimited_multiplayer_hostChoiceWinsOverMode', () => {
  assert.equal(nitroLimited('cruise', 'tank'), true);    // a shared cruise with the tank: limited
  assert.equal(nitroLimited('trial', 'endless'), false);  // the host's unlimited beats the mode
});

test('nitroModeFrom_unknown_defaultsToTank', () => {
  assert.equal(nitroModeFrom('endless'), 'endless');
  assert.equal(nitroModeFrom('tank'), 'tank');
  for (const v of [undefined, null, 'turbo', 1]) assert.equal(nitroModeFrom(v), 'tank', String(v));
});

test('the wire tables and the storage key', () => {
  assert.deepEqual(LIMITED_MODES, ['trial', 'blitz', 'track']);
  assert.deepEqual(NITRO_MODES, ['tank', 'endless']);
  assert.equal(NITRO_STORE, 'mm.mpNitro');
  assert.deepEqual(fullTank(), { level: 1, locked: false });
});

test('stepTank_held_drainsAndBoosts', () => {
  const { tank, boost } = stepTank(fullTank(), true, 1);
  assert.equal(boost, true);
  assert.deepEqual(tank, { level: 0.75, locked: false });
});

test('stepTank_fullTank_lastsFourSeconds', () => {
  let { tank } = stepTank(fullTank(), true, 0);
  let boosted = 0;
  for (let i = 0; i < 600; i++) { const r = stepTank(tank, true, 0.01); tank = r.tank; boosted += r.boost ? 0.01 : 0; }
  assert.ok(boosted >= 3.95 && boosted <= 4.05, String(boosted));   // 4 s of boost, then dry
  assert.equal(tank.locked, true);
  assert.ok(tank.level < NITRO.rearm, String(tank.level));   // held on the dry tank it only trickles back, still locked
});

test('stepTank_heldWhileLocked_noBoostAndRefills', () => {
  const { tank, boost } = stepTank({ level: 0, locked: true }, true, 1);
  assert.equal(boost, false);                       // an empty tank gives no nitro, held or not
  assert.deepEqual(tank, { level: NITRO.refill, locked: true });   // but it refills while the key does nothing
});

test('stepTank_reachesRearm_unlocks', () => {
  let tank = { level: 0, locked: true };
  for (let i = 0; i < 500; i++) tank = stepTank(tank, false, 0.01).tank;
  assert.equal(tank.locked, false);
  assert.ok(tank.level >= NITRO.rearm, String(tank.level));   // 25 s from empty to full; the boost is back after 5 s
});

test('stepTank_released_refillsAndClampsAtOne', () => {
  assert.equal(stepTank({ level: 0.5, locked: false }, false, 1).tank.level, 0.54);
  assert.deepEqual(stepTank({ level: 0.99, locked: false }, false, 1).tank, { level: 1, locked: false });
});

test('stepTank_doesNotMutateInput', () => {
  const tank = { level: 0.3, locked: false };
  stepTank(tank, true, 1);
  assert.deepEqual(tank, { level: 0.3, locked: false });
});

test('addKnockBonus_addsPerKnock_clampsAndUnlocks', () => {
  assert.deepEqual(addKnockBonus({ level: 0, locked: true }, 1), { level: 0.2, locked: false });   // one prop clears the lock
  assert.deepEqual(addKnockBonus({ level: 0.9, locked: false }, 3), { level: 1, locked: false });   // capped at full
});

test('knockDelta_countReset_noBonus', () => {
  assert.equal(knockDelta(3, 5), 2);
  assert.equal(knockDelta(5, 0), 0);   // a reset reads as nothing new, never as negative
  assert.equal(knockDelta(4, 4), 0);
});
