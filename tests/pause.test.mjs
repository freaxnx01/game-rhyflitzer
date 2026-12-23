// #83: the pause menu's key and focus rules. Pure module, so node --test can import it without a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAUSE_BUTTONS, ABANDON_BUTTONS, canPause, needsAbandonConfirm, pauseKeyAction, nextFocus, pauseButtonsFor, withLobbyButton, withoutRestartInNetRace, leaveRule, loopMode, menuHoldInput } from '../pause.js';

const key = (code, extra = {}) => ({ code, shiftKey: false, repeat: false, ...extra });
const RUN = { paused: false, canPause: true };
const PAUSED = { paused: true, canPause: true, confirm: false };
const CONFIRM = { ...PAUSED, confirm: true };

test('canPause: only with the start / result screen hidden and the race armed or running', () => {
  assert.equal(canPause(true, 'armed'), true);
  assert.equal(canPause(true, 'racing'), true);
  assert.equal(canPause(true, 'ready'), false);
  assert.equal(canPause(true, 'finished'), false);
  assert.equal(canPause(false, 'racing'), false);
});

test('canPause: a delivery shift pauses like a run (#107)', () => {
  assert.equal(canPause(true, 'delivery'), true);
  assert.equal(canPause(false, 'delivery'), false);
});

test('Esc and P pause a run; other keys pass to the game', () => {
  assert.equal(pauseKeyAction(key('Escape'), RUN), 'pause');
  assert.equal(pauseKeyAction(key('KeyP'), RUN), 'pause');
  for (const c of ['KeyW', 'Space', 'Tab', 'KeyF', 'F3', 'Enter', 'ArrowDown']) assert.equal(pauseKeyAction(key(c), RUN), 'pass', c);
});

test('no pause outside a run or on a key repeat', () => {
  assert.equal(pauseKeyAction(key('Escape'), { ...RUN, canPause: false }), 'pass');
  assert.equal(pauseKeyAction(key('KeyP'), { ...RUN, canPause: false }), 'pass');
  assert.equal(pauseKeyAction(key('KeyP', { repeat: true }), RUN), 'pass');
});

test('while paused: Esc / P resume, a held P does not flicker', () => {
  assert.equal(pauseKeyAction(key('Escape'), PAUSED), 'resume');
  assert.equal(pauseKeyAction(key('KeyP'), PAUSED), 'resume');
  assert.equal(pauseKeyAction(key('KeyP', { repeat: true }), PAUSED), 'ignore');
});

test('while paused: arrows and Tab move the focus, F3 stays, every other key is swallowed', () => {
  assert.equal(pauseKeyAction(key('ArrowDown'), PAUSED), 'next');
  assert.equal(pauseKeyAction(key('ArrowRight'), PAUSED), 'next');
  assert.equal(pauseKeyAction(key('ArrowUp'), PAUSED), 'prev');
  assert.equal(pauseKeyAction(key('ArrowLeft'), PAUSED), 'prev');
  assert.equal(pauseKeyAction(key('Tab'), PAUSED), 'next');
  assert.equal(pauseKeyAction(key('Tab', { shiftKey: true }), PAUSED), 'prev');
  assert.equal(pauseKeyAction(key('F3'), PAUSED), 'debug');
  for (const c of ['Enter', 'NumpadEnter', 'Space', 'KeyW', 'KeyH', 'KeyJ', 'KeyF', 'KeyM', 'KeyT', 'F1', 'KeyR']) assert.equal(pauseKeyAction(key(c), PAUSED), 'ignore', c);
});

test('X photographs the frozen scene from the pause menu, but not from behind the abandon question (#113)', () => {
  assert.equal(pauseKeyAction(key('KeyX'), PAUSED), 'photo');
  assert.equal(pauseKeyAction(key('KeyX', { repeat: true }), PAUSED), 'ignore');
  assert.equal(pauseKeyAction(key('KeyX'), CONFIRM), 'ignore');
  assert.equal(pauseKeyAction(key('KeyX'), RUN), 'pass');
});

test('§ records from the pause menu (stopping a running one), but not from behind the abandon question (#749)', () => {
  assert.equal(pauseKeyAction(key('Backquote'), PAUSED), 'record');
  assert.equal(pauseKeyAction(key('Backquote', { repeat: true }), PAUSED), 'ignore');
  assert.equal(pauseKeyAction(key('Backquote'), CONFIRM), 'ignore');
});

test('nextFocus wraps both ways and starts at the first button from anywhere else', () => {
  assert.deepEqual(PAUSE_BUTTONS, ['pauseresume', 'pausevehicle', 'pausestyle', 'pausetimetable', 'pauseabout', 'pausesettings', 'pausepedia', 'pausestudio', 'pauserestart', 'pausemenu']);   // #2074: the video studio after Settings; #509: About after Change vehicle; #842: Settings after About; #535: the key bar toggle after About; #773: the style switch after Change vehicle; #801: Timetable after Style
  assert.equal(nextFocus(PAUSE_BUTTONS, 'pauseresume', 1), 'pausevehicle');
  assert.equal(nextFocus(PAUSE_BUTTONS, 'pausemenu', 1), 'pauseresume');
  assert.equal(nextFocus(PAUSE_BUTTONS, 'pauseresume', -1), 'pausemenu');
  assert.equal(nextFocus(PAUSE_BUTTONS, '', 1), 'pauseresume');
  assert.equal(nextFocus(PAUSE_BUTTONS, 'gl', -1), 'pauseresume');
});

test('leaveRule: a session always asks the leave question', () => {
  assert.equal(leaveRule(true, 'finished'), 'leave');
  assert.equal(leaveRule(true, 'armed'), 'leave');
  assert.equal(leaveRule(true, 'racing'), 'leave');
});

test('leaveRule: outside a session the old abandon rule holds', () => {
  assert.equal(leaveRule(false, 'racing'), 'abandon');
  assert.equal(leaveRule(false, 'delivery'), 'abandon');
  assert.equal(leaveRule(false, 'armed'), 'none');
  assert.equal(leaveRule(false, 'finished'), 'none');
});

test('the abandon question only while the race clock runs (A3)', () => {
  assert.equal(needsAbandonConfirm('racing'), true);
  assert.equal(needsAbandonConfirm('armed'), false);
  assert.equal(needsAbandonConfirm('ready'), false);
  assert.equal(needsAbandonConfirm('finished'), false);
});

test('the abandon question during a delivery shift too: orders and the tip are lost (#107)', () => {
  assert.equal(needsAbandonConfirm('delivery'), true);
});

test('in the abandon question: Esc cancels, P is ignored, arrows and Tab move the focus, F3 stays', () => {
  assert.equal(pauseKeyAction(key('Escape'), CONFIRM), 'cancel');
  assert.equal(pauseKeyAction(key('Escape', { repeat: true }), CONFIRM), 'ignore');
  assert.equal(pauseKeyAction(key('KeyP'), CONFIRM), 'ignore');
  assert.equal(pauseKeyAction(key('ArrowDown'), CONFIRM), 'next');
  assert.equal(pauseKeyAction(key('ArrowUp'), CONFIRM), 'prev');
  assert.equal(pauseKeyAction(key('Tab'), CONFIRM), 'next');
  assert.equal(pauseKeyAction(key('Tab', { shiftKey: true }), CONFIRM), 'prev');
  assert.equal(pauseKeyAction(key('F3'), CONFIRM), 'debug');
  for (const c of ['Enter', 'Space', 'KeyW', 'KeyH', 'F1']) assert.equal(pauseKeyAction(key(c), CONFIRM), 'ignore', c);
});

test('the abandon question focuses Cancel first and wraps', () => {
  assert.deepEqual(ABANDON_BUTTONS, ['abandoncancel', 'abandonok']);
  assert.equal(nextFocus(ABANDON_BUTTONS, 'abandoncancel', 1), 'abandonok');
  assert.equal(nextFocus(ABANDON_BUTTONS, 'abandonok', 1), 'abandoncancel');
  assert.equal(nextFocus(ABANDON_BUTTONS, 'abandoncancel', -1), 'abandonok');
  assert.equal(nextFocus(ABANDON_BUTTONS, 'pausemenu', 1), 'abandoncancel');
});

test('Ctrl+D is the debug key in the pause menu and the abandon question too; a bare D is swallowed', () => {
  assert.equal(pauseKeyAction(key('KeyD', { ctrlKey: true }), PAUSED), 'debug');
  assert.equal(pauseKeyAction(key('KeyD', { ctrlKey: true }), CONFIRM), 'debug');
  assert.equal(pauseKeyAction(key('KeyD'), PAUSED), 'ignore');
});

test('pauseButtonsFor_Cruise_HasNoRestart', () => {
  assert.deepEqual(pauseButtonsFor('cruise'), ['pauseresume', 'pausevehicle', 'pausestyle', 'pausetimetable', 'pauseabout', 'pausesettings', 'pausepedia', 'pausestudio', 'pausemenu']);
});

test('pauseButtonsFor_RaceModes_AreTheFullMenu', () => {
  for (const m of ['trial', 'blitz', 'hunt']) assert.deepEqual(pauseButtonsFor(m), PAUSE_BUTTONS, m);
});

test('pauseButtonsFor_Tutorial_EndsTheTutorialInsteadOfRestartOrMainMenu', () => {
  assert.deepEqual(pauseButtonsFor('tutorial'), ['pauseresume', 'pausevehicle', 'pausestyle', 'pausetimetable', 'pauseabout', 'pausesettings', 'pausepedia', 'pausetutorial']);
  assert.ok(!PAUSE_BUTTONS.includes('pausetutorial'), 'the other modes never show it');
});

test('pauseButtonsFor_FutureTour_EndsTheTourInsteadOfRestartOrMainMenu', () => {   // #582
  assert.deepEqual(pauseButtonsFor('future'), ['pauseresume', 'pausevehicle', 'pausestyle', 'pausetimetable', 'pauseabout', 'pausesettings', 'pausepedia', 'pausetour']);
  assert.ok(!PAUSE_BUTTONS.includes('pausetour'), 'the other modes never show it');
});

test('withLobbyButton_WithMainMenu_InsertsChangeModeBeforeIt', () => {
  assert.deepEqual(withLobbyButton(pauseButtonsFor('cruise')),
    ['pauseresume', 'pausevehicle', 'pausestyle', 'pausetimetable', 'pauseabout', 'pausesettings', 'pausepedia', 'pausestudio', 'pauselobby', 'pausemenu']);
  const race = withLobbyButton(PAUSE_BUTTONS);
  assert.equal(race[race.indexOf('pausemenu') - 1], 'pauselobby');
});

test('withLobbyButton_WithoutMainMenu_LeavesTheListAlone', () => {
  assert.deepEqual(withLobbyButton(pauseButtonsFor('tutorial')), pauseButtonsFor('tutorial'));
});

test('withLobbyButton_DoesNotChangeItsInput', () => {
  const ids = pauseButtonsFor('cruise');
  withLobbyButton(ids);
  assert.ok(!ids.includes('pauselobby'));
  assert.ok(!PAUSE_BUTTONS.includes('pauselobby'), 'single player never shows it');
});

test('withoutRestartInNetRace_RaceRunning_DropsRestart', () => {
  const ids = pauseButtonsFor('trial');
  const out = withoutRestartInNetRace(ids, { over: false });
  assert.ok(!out.includes('pauserestart'));
  assert.deepEqual(out, ids.filter(id => id !== 'pauserestart'));
});

test('withoutRestartInNetRace_RaceOver_KeepsRestart', () => {
  const ids = pauseButtonsFor('trial');
  assert.deepEqual(withoutRestartInNetRace(ids, { over: true }), ids);
});

test('withoutRestartInNetRace_NoNetRace_KeepsRestart', () => {
  const ids = pauseButtonsFor('trial');
  assert.deepEqual(withoutRestartInNetRace(ids, null), ids);
});

test('withoutRestartInNetRace_DoesNotChangeItsInput', () => {
  const ids = [...pauseButtonsFor('trial')];
  withoutRestartInNetRace(ids, { over: false });
  assert.deepEqual(ids, pauseButtonsFor('trial'));
});

test('canPause_FinishedInRunningNetRace_True', () => {
  assert.equal(canPause(true, 'finished', { over: false }), true);
});

test('canPause_FinishedInOverNetRace_False', () => {
  assert.equal(canPause(true, 'finished', { over: true }), false);
});

test('canPause_FinishedWithoutNetRace_False', () => {
  assert.equal(canPause(true, 'finished', null), false);
  assert.equal(canPause(true, 'finished'), false);
});

test('canPause_FinishedInNetRaceBehindAnOverlay_False', () => {
  assert.equal(canPause(false, 'finished', { over: false }), false);
});

test('canPause_ReadyInNetRace_StillFalse', () => {
  assert.equal(canPause(true, 'ready', { over: false }), false);
});

// #1391: in a multiplayer session the pause menu is only an overlay -- the world keeps running under it
const LM = { paused: false, dialog: false, carsel: false, inSession: false };

test('loopMode_NothingHolds_Run', () => {
  assert.equal(loopMode(LM), 'run');
  assert.equal(loopMode({ ...LM, carsel: true }), 'run');                 // the start screen's car select is not a hold
  assert.equal(loopMode({ ...LM, inSession: true, carsel: true }), 'run');
});

test('loopMode_SinglePlayerHold_Frozen', () => {
  assert.equal(loopMode({ ...LM, paused: true }), 'frozen');
  assert.equal(loopMode({ ...LM, dialog: true }), 'frozen');
  assert.equal(loopMode({ ...LM, paused: true, carsel: true }), 'frozen');
});

test('loopMode_SessionHold_Run', () => {
  assert.equal(loopMode({ ...LM, inSession: true, paused: true }), 'run');
  assert.equal(loopMode({ ...LM, inSession: true, dialog: true }), 'run');
  assert.equal(loopMode({ ...LM, inSession: true, paused: true, dialog: true }), 'run');
});

test('loopMode_SessionVehicleChange_Net', () => {
  assert.equal(loopMode({ ...LM, inSession: true, paused: true, carsel: true }), 'net');
});

// #1391: the own car under the menu in a session brakes to a standstill
test('menuHoldInput_RollingForward_Brakes', () => {
  assert.deepEqual(menuHoldInput(12), { gas: 0, brake: 1, stopped: false });
});

test('menuHoldInput_RollingBackward_GasStopsIt', () => {
  assert.deepEqual(menuHoldInput(-3), { gas: 1, brake: 0, stopped: false });
});

test('menuHoldInput_Slow_Stopped', () => {
  for (const vf of [0, 0.5, -0.5, 0.2]) assert.deepEqual(menuHoldInput(vf), { gas: 0, brake: 0, stopped: true }, String(vf));
});
