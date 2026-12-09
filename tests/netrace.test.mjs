// #834: the lobby state of the multiplayer race. Pure module, so node --test can import it without a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLobby, addPlayer, removePlayer, setClass, pickCar, setReady, canStart, carFits, lobbyMessage, admitHello, raceGrid, RACE, createRace, acceptCp, acceptFinish, dropRacer, tickRace, standings, boardRows, nextCheckpoint, standingsRows, nearPoint, finishHeld, raceLocksSwitch, formatMetres } from '../netrace.js';
import { CP_MAX } from '../netcodec.js';

const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);

const DEFS = { fast: { drive: { top: 75, accel: 20, grip: 9, steerRate: 2.6 }, mass: 1 }, slow: { drive: { top: 11, accel: 4, grip: 9, steerRate: 2 }, mass: 2 } };

test('addPlayer_upToFour_thenNull', () => {
  let l = createLobby('hochrhein', 'Host');
  for (const n of ['B', 'C', 'D']) ({ lobby: l } = addPlayer(l, n));
  assert.deepEqual(l.players.map(p => p.id), [0, 1, 2, 3]);
  assert.equal(addPlayer(l, 'E'), null);
  assert.deepEqual(removePlayer(l, 2).players.map(p => p.id), [0, 1, 3]);
});

test('pickCar_setClass_classFilter', () => {
  assert.deepEqual([carFits('A', DEFS.fast), carFits('A', DEFS.slow), carFits('all', DEFS.slow)], [true, false, true]);
  const a = setClass(createLobby('hochrhein', 'Host'), 'A', DEFS);
  assert.equal(pickCar(a, 0, 'slow', 'navy', DEFS).reason, 'class');
  assert.equal(pickCar(a, 0, 'fast', 'navy', DEFS).lobby.players[0].car, 'fast');
  let l = setReady(pickCar(createLobby('hochrhein', 'Host'), 0, 'slow', 'navy', DEFS).lobby, 0, true);
  l = setClass(l, 'A', DEFS);   // the car no longer fits: car and ready cleared
  assert.deepEqual([l.players[0].car, l.players[0].ready], [null, false]);
});

test('setReady_canStart_needsCarTwoPlayersAllReady', () => {
  assert.equal(setReady(createLobby('hochrhein', 'Host'), 0, true).players[0].ready, false);
  let l = pickCar(createLobby('hochrhein', 'Host'), 0, 'fast', 'navy', DEFS).lobby;
  l = setReady(l, 0, true); assert.equal(canStart(l), false);
  l = addPlayer(l, 'B').lobby; l = pickCar(l, 1, 'slow', 'signal', DEFS).lobby; assert.equal(canStart(l), false);
  l = setReady(l, 1, true); assert.equal(canStart(l), true);
});

test('lobbyMessage_perPeer_carriesYou', () => {
  const m = lobbyMessage(addPlayer(createLobby('hochrhein', 'Host'), 'B').lobby, 1);
  assert.deepEqual([m.type, m.you, m.region, m.cls, m.players.length], ['lobby', 1, 'hochrhein', 'all', 2]);
});

test('lobbyMessage_courseArg_carriedAndDefaultsToTurn', () => {
  const lobby = createLobby('hochrhein', 'Host');
  assert.equal(lobbyMessage(lobby, 0).course, 'turn');
  assert.equal(lobbyMessage(lobby, 0, 'random').course, 'random');
});

// #657: the host's nitro choice travels in the lobby message too — 'tank' unless the host says otherwise
test('lobbyMessage_nitro_defaultTankAndPassedThrough', () => {
  const lobby = createLobby('hochrhein', 'Host');
  assert.equal(lobbyMessage(lobby, 0).nitro, 'tank');
  assert.equal(lobbyMessage(lobby, 0, 'turn', 'endless').nitro, 'endless');
});

test('admitHello_sessionRunning_deniesStarted', () => {
  const l = createLobby('hochrhein', 'Host');
  assert.deepEqual(admitHello(l, 'B', true), { deny: 'started' });
  assert.equal(admitHello(l, 'B', false).id, 1);
  let f = l; for (const n of ['B', 'C', 'D']) ({ lobby: f } = addPlayer(f, n));
  assert.deepEqual(admitHello(f, 'E', false), { deny: 'full' });
});

// #979: a generated name that collides gets another one; a typed name stays
const POOL = ['Turbo Tony', 'Pedal Pete', 'Idle Ida'];
test('admitHello_autoNameCollides_hostGivesAnotherPoolName', () => {
  const l = createLobby('hochrhein', 'Turbo Tony');
  const added = admitHello(l, 'turbo tony', false, { custom: false, pool: POOL });
  const name = added.lobby.players[1].name;
  assert.ok(POOL.includes(name) && name !== 'Turbo Tony', name);
});

test('admitHello_typedNameCollides_nameStays', () => {
  const l = createLobby('hochrhein', 'Anna');
  assert.equal(admitHello(l, 'Anna', false, { custom: true, pool: POOL }).lobby.players[1].name, 'Anna');
  assert.equal(admitHello(l, 'Anna', false).lobby.players[1].name, 'Anna', 'no policy: unchanged');
});

test('admitHello_autoNameFree_unchanged', () => {
  const l = createLobby('hochrhein', 'Anna');
  assert.equal(admitHello(l, 'Idle Ida', false, { custom: false, pool: POOL }).lobby.players[1].name, 'Idle Ida');
});

// #837 part a: the pure race rules — grid, checkpoints, standings, board rows.
test('raceGrid_twoAbreast_rowsBack', () => {
  [[0, -2], [0, 2], [-8, -2], [-8, 2]].forEach(([x, z], slot) => assert.ok(near(raceGrid([0, 0, 0], slot), [x, z, 0])));
});

const lobby2 = { region: 'hochrhein', cls: 'all', players: [{ id: 0, name: 'A' }, { id: 1, name: 'B' }] };
test('acceptCp_onlyNewRealNearAndRunning', () => {
  let r = createRace(lobby2, 3);
  for (const a of [[1, 0, 5000, false], [1, 3, 5000, true], [9, 0, 5000, true]]) assert.equal(acceptCp(r, ...a).ok, false);   // far, no cp 3, no racer 9
  r = acceptCp(r, 1, 2, 5000, true).race;                            // any order
  assert.equal(acceptCp(r, 1, 2, 6000, true).ok, false);            // already passed
  r = acceptCp(r, 1, 0, 4000, true).race;                            // earlier t is clamped up
  assert.deepEqual(r.racers[1].times, [5000, 5000]);
});
test('acceptFinish_needsAllCps_thenFin', () => {
  let r = createRace(lobby2, 1);
  assert.equal(acceptFinish(r, 0, 9000, true, 100).ok, false);
  r = acceptCp(r, 0, 0, 3000, true).race;
  r = acceptFinish(r, 0, 9000, true, 100).race;
  assert.deepEqual([r.racers[0].st, r.racers[0].times, r.firstFin, r.over], ['fin', [3000, 9000], 100, false]);
  r = dropRacer(r, 1);
  assert.deepEqual([r.racers[1].st, r.over], ['dnf', true]);
});
test('tickRace_dnfSixtySecondsAfterFirstFinish', () => {
  let r = acceptFinish(acceptCp(createRace(lobby2, 1), 0, 0, 1, true).race, 0, 2, true, 1000).race;
  assert.equal(tickRace(r, 60999).over, false);
  r = tickRace(r, 61000);
  assert.deepEqual([r.racers[1].st, r.over], ['dnf', true]);
});

test('standings_order_ties_gaps', () => {
  const rows = [
    { id: 0, name: 'A', times: [1000], st: 'run' },
    { id: 1, name: 'B', times: [900, 2000], st: 'run' },
    { id: 2, name: 'C', times: [800, 1900, 5000], st: 'fin' },
    { id: 3, name: 'D', times: [1000], st: 'run' },
  ];
  const s = standings(rows);
  assert.deepEqual(s.map((r) => r.id), [2, 1, 0, 3]);              // fin, more passes, tie → lower id
  assert.deepEqual(s.map((r) => r.pos), [1, 2, 3, 4]);
  assert.deepEqual(s.map((r) => r.gap), [-100, 100, 100, 0]);      // B 2000 vs C 1900; A 1000 vs B 900; D vs A
  assert.equal(standings([{ id: 0, name: 'A', times: [], st: 'run' }])[0].gap, null);
  assert.deepEqual(standings([{ id: 0, name: 'A', times: [], st: 'dnf' }, { id: 1, name: 'B', times: [], st: 'run' }]).map((r) => r.id), [1, 0]);
});
test('boardRows_carriesMask', () => assert.deepEqual(boardRows(createRace(lobby2, 1))[0], { id: 0, name: 'A', times: [], st: 'run', mask: 0 }));
test('boardRows_includesMask', () => {
  const r = createRace(addPlayer(createLobby('hochrhein', 'A'), 'B').lobby, 4);
  const a = acceptCp(r, 0, 2, 1000, true).race;
  assert.equal(boardRows(a)[0].mask, 4);   // bit 2
  assert.equal(boardRows(a)[1].mask, 0);
});

// #1119: the next checkpoint is the nearest unpassed one (any order). CPS3 is shared with the standings tests below.
const CPS3 = [{ x: 0, z: 0 }, { x: 100, z: 0 }, { x: 300, z: 0 }];
test('nextCheckpoint_nearestUnpassed', () => {
  assert.equal(nextCheckpoint(0b001, CPS3, { x: 290, z: 0 }), 2);   // 0 is passed, 2 is nearer than 1
  assert.equal(nextCheckpoint(0b111, CPS3, { x: 0, z: 0 }), -1);    // all passed
});

// #1281: the standings panel — every player in standings order, the own row marked, with gap and checkpoint progress
test('standingsRows_orderPlaceYouAndProgress', () => {
  const rows = [{ id: 0, name: 'Me', times: [1], st: 'run', mask: 1 }, { id: 1, name: 'B', times: [1, 2], st: 'run', mask: 3 },
    { id: 2, name: 'C', times: [], st: 'dnf', mask: 0 }];
  const posOf = (id) => (id === 0 ? { x: 0, z: 0 } : { x: 0, z: 20 });
  const out = standingsRows(rows, 0, CPS3, { x: 0, z: 50 }, posOf);
  assert.deepEqual(out.map((r) => [r.pos, r.id, r.you]), [[1, 1, false], [2, 0, true], [3, 2, false]]);
  assert.deepEqual(out.map((r) => [r.done, r.total]), [[2, 3], [1, 3], [0, 3]]);
  assert.equal(out[1].gap, standings(rows)[1].gap);
  assert.equal(typeof out[0].dist, 'number'); assert.equal(out[2].dist, null);
});
test('standingsRows_single_isYouFirst', () => {
  const out = standingsRows([{ id: 3, name: 'Solo', times: [], st: 'run', mask: 0 }], 3, CPS3, { x: 0, z: 0 }, () => null);
  assert.deepEqual([out.length, out[0].pos, out[0].you, out[0].dist], [1, 1, true, null]);
});

test('nearPoint_xzOnly_withinRadiusSlack_trueBeyondFalse', () => {
  const pt = { x: 0, z: 0 };
  assert.equal(nearPoint([{ x: 0, y: 0, z: 0 }], pt), true);                          // on point
  assert.equal(nearPoint([{ x: RACE.radius + RACE.slack, y: 0, z: 0 }], pt), true);   // exactly radius + slack (<=)
  assert.equal(nearPoint([{ x: RACE.radius + RACE.slack + 1, y: 0, z: 0 }], pt), false); // beyond radius + slack
  assert.equal(nearPoint([{ x: 0, y: 9999, z: 0 }], pt), true);                       // y ignored — x/z on point
  assert.equal(nearPoint([{ x: 50, y: 0, z: 50 }, { x: 0, y: 0, z: 0 }], pt), true);   // any pose near
});

test('createRace_clampsCpsToCodecMax', () => {
  assert.equal(createRace(lobby2, 32).cps, CP_MAX);  // clamped to netcodec's CP_MAX so the wire-layer cp/cpno validators agree
  assert.equal(createRace(lobby2, 3).cps, 3);          // an in-range count is unchanged
});

test('acceptFinish_succeedsAtClampedCps', () => {
  let r = createRace(lobby2, CP_MAX);
  for (let i = 0; i < CP_MAX; i++) r = acceptCp(r, 0, i, 1000 * (i + 1), true).race;
  const fin = acceptFinish(r, 0, 90000, true, 100000);
  assert.equal(fin.ok, true);
  assert.equal(fin.race.racers[0].st, 'fin');
});

test('raceLocksSwitch_noRace_false', () => {
  assert.equal(raceLocksSwitch(null), false);
});

test('raceLocksSwitch_runningRace_true', () => {
  assert.equal(raceLocksSwitch({ go: false, over: false }), true);   // the countdown counts
  assert.equal(raceLocksSwitch({ go: true }), true);                 // over not set yet
});

test('raceLocksSwitch_raceOver_false', () => {
  assert.equal(raceLocksSwitch({ go: true, over: true }), false);
});

// #1169: after a refused finish the gate stays shut for this car until it has left the finish radius once
test('finishHeld_heldInsideRadius_staysHeld_leavingReleases', () => {
  assert.equal(finishHeld(true, 0), true);                    // parked in the gate after a refusal
  assert.equal(finishHeld(true, RACE.radius - 0.01), true);   // still inside
  assert.equal(finishHeld(true, RACE.radius), false);         // left the radius: the gate opens again
  assert.equal(finishHeld(true, 50), false);
  assert.equal(finishHeld(false, 0), false);                  // never held: nothing to hold
});

// #1337: metres with the thousands separator of the OS region; German without a region counts the Swiss way
test('formatMetres_regionDecidesTheSeparator_notTheUiLanguage', () => {
  const ch = new Intl.NumberFormat('de-CH').format(1250), gb = new Intl.NumberFormat('en-GB').format(1250);
  assert.equal(formatMetres(1250, 'de', 'de'), `${ch} m`);          // de without a region -> de-CH
  assert.equal(formatMetres(1250, 'de', 'de-CH'), `${ch} m`);
  assert.equal(formatMetres(1250, 'en', 'en-GB'), `${gb} m`);
  assert.equal(formatMetres(1250, 'de', 'en-GB'), `${gb} m`);       // the OS region wins over the UI language
  assert.notEqual(ch, gb);
});

test('formatMetres_smallAndLargeValues', () => {
  assert.equal(formatMetres(0, 'en', 'en-GB'), '0 m');
  assert.equal(formatMetres(310, 'en', 'en-GB'), '310 m');
  assert.equal(formatMetres(12345, 'en', 'en-GB'), '12,345 m');
  assert.equal(formatMetres(310.6, 'en', 'en-GB'), '311 m');        // whole metres, as progress() rounds
});
