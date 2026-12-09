// #1164: the rules of Fahnenklau -- one car carries the flag, bumping the carrier steals it, first to hold it
// 60 s wins. Pure netflag.js, node --test only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FLAG, createFlag, tickFlag, stealFlag, dropFlagPlayer, flagTaker, flagRows, flagTarget, pickFirstHolder, flagLocksSwitch, flagMessage } from '../netflag.js';
import { carShape, BUMP_DY } from '../netbump.js';

const L = { players: [{ id: 0, name: 'Anna' }, { id: 1, name: 'Ben' }, { id: 2, name: 'Cleo' }] };
const L2 = { players: [{ id: 0, name: 'Anna' }, { id: 1, name: 'Ben' }] };
const F = (h, t = 0) => createFlag(L, h, t);
const sh = (x) => carShape(x, 0, 0, { shape: 'circle', r: 1.3 }, 1);

test('FLAG_values', () => {
  assert.deepEqual(FLAG, { win: 60000, guard: 2500, countdown: 4000 });
});

test('createFlag_guardFromStart', () => {
  const f = F(1, 1000);
  assert.equal(f.holder, 1);
  assert.equal(f.guardUntil, 3500);
  assert.deepEqual(f.times, { 0: 0, 1: 0, 2: 0 });
  assert.deepEqual(f.names, { 0: 'Anna', 1: 'Ben', 2: 'Cleo' });
  assert.equal(f.last, 1000);
  assert.equal(f.over, false);
  assert.equal(f.winner, null);
  assert.equal(stealFlag(f, 0, 2000).ok, false);   // still protected
});

test('tickFlag_addsToHolderOnly', () => {
  assert.deepEqual(tickFlag(F(1), 1500).times, { 0: 0, 1: 1500, 2: 0 });
});

test('tickFlag_reachesWin_overWithWinner', () => {
  const f = tickFlag(F(2), 61000);
  assert.equal(f.times[2], 60000);   // clamped at the win
  assert.equal(f.over, true);
  assert.equal(f.winner, 2);
});

test('stealFlag_afterGuard_movesFlagAndRestartsGuard', () => {
  const r = stealFlag(F(0), 1, 3000);
  assert.equal(r.ok, true);
  assert.equal(r.flag.holder, 1);
  assert.equal(r.flag.times[0], 3000);   // the old holder keeps what it held up to the steal
  assert.equal(r.flag.guardUntil, 5500);
  assert.equal(r.flag.last, 3000);
});

test('stealFlag_duringGuard_refused', () => {
  const f = stealFlag(F(0), 1, 3000).flag;
  assert.equal(stealFlag(f, 0, 4000).ok, false);
  assert.equal(stealFlag(f, 0, 5500).ok, true);   // the guard ends at guardUntil, not one tick later
});

test('stealFlag_toHolderOrStranger_refused', () => {
  assert.equal(stealFlag(F(0), 0, 9000).ok, false);   // the holder itself
  assert.equal(stealFlag(F(0), 3, 9000).ok, false);    // nobody in the game
});

test('stealFlag_whenOver_refused', () => {
  const f = tickFlag(F(0), 60000);
  assert.equal(stealFlag(f, 1, 60001).ok, false);
});

test('dropFlagPlayer_holderLeaves_passesToLeastTime', () => {
  let f = stealFlag(F(1), 2, 4000).flag;   // Ben 4000 ms, Cleo holds
  f = stealFlag(f, 0, 9000).flag;          // Cleo 5000 ms, Anna holds
  f = dropFlagPlayer(f, 0, 10000);         // the holder leaves: Ben has the least time
  assert.equal(f.holder, 1);
  assert.equal(f.times[0], undefined);     // the row is gone
  assert.equal(f.guardUntil, 12500);       // a fresh guard on the handover
  assert.equal(f.over, false);
});

test('dropFlagPlayer_oneLeft_over', () => {
  const f = dropFlagPlayer(createFlag(L2, 0, 0), 1, 5000);
  assert.equal(f.over, true);
  assert.equal(f.winner, 0);
});

test('flagTaker_overlap_returnsDeepest', () => {
  assert.equal(flagTaker(sh(0), [{ id: 1, shape: sh(2.4), dy: 0 }, { id: 2, shape: sh(1.5), dy: 0 }]), 2);
});

test('flagTaker_apart_null', () => {
  assert.equal(flagTaker(sh(5), [{ id: 1, shape: sh(0), dy: 0 }]), null);
});

test('flagTaker_farAboveOrBelow_null', () => {
  assert.equal(BUMP_DY, 2.5);
  assert.equal(flagTaker(sh(1), [{ id: 1, shape: sh(0), dy: 3 }]), null);
  assert.equal(flagTaker(sh(1), [{ id: 1, shape: sh(0), dy: -3 }]), null);
});

test('flagRows_sortedByTimeThenId', () => {
  let f = tickFlag(F(2), 4000);
  f = stealFlag(f, 0, 4000).flag;
  assert.deepEqual(flagRows(f), [
    { id: 2, name: 'Cleo', ms: 4000, holder: false },
    { id: 0, name: 'Anna', ms: 0, holder: true },
    { id: 1, name: 'Ben', ms: 0, holder: false },
  ]);
});

test('flagTarget_chaserPointsAtHolder_holderAtNearest', () => {
  const p = new Map([[0, { x: 0, z: 0 }], [1, { x: 10, z: 0 }], [2, { x: 3, z: 0 }]]);
  assert.deepEqual(flagTarget(1, 0, p), { id: 0, x: 0, z: 0 });   // a chaser points at the carrier
  assert.deepEqual(flagTarget(0, 0, p), { id: 2, x: 3, z: 0 });   // the carrier points at the nearest chaser
  assert.equal(flagTarget(1, 0, new Map()), null);
});

test('pickFirstHolder_usesRng', () => {
  assert.equal(pickFirstHolder(L, () => 0), 0);
  assert.equal(pickFirstHolder(L, () => 0.99), 2);
});

test('flagLocksSwitch_runningOnly', () => {
  assert.equal(flagLocksSwitch(null), false);
  assert.equal(flagLocksSwitch({ view: null }), true);
  assert.equal(flagLocksSwitch({ view: { over: true } }), false);
});

test('flagMessage_shape', () => {
  assert.deepEqual(flagMessage(F(1), 1000), {
    type: 'flag',
    holder: 1,
    guard: 1500,
    over: false,
    rows: [{ id: 0, name: 'Anna', ms: 0 }, { id: 1, name: 'Ben', ms: 0 }, { id: 2, name: 'Cleo', ms: 0 }],
  });
});
