// #83: pure rules for the pause menu -- no DOM, no three.js. Unit-tested with `node --test tests/*.test.mjs`.
import { isDebugKey } from './debug.js';

// the menu's buttons, in focus order (ids in index.html)
export const PAUSE_BUTTONS = ['pauseresume', 'pausevehicle', 'pausestyle', 'pausetimetable', 'pauseabout', 'pausesettings', 'pausepedia', 'pausestudio', 'pauserestart', 'pausemenu'];
// the „Abandon this run?" question's buttons, Cancel first (it gets the focus)
export const ABANDON_BUTTONS = ['abandoncancel', 'abandonok'];

// #534: the tutorial has no race to restart and leaves through "End tutorial" instead of Main menu
const TUTORIAL_PAUSE = ['pauseresume', 'pausevehicle', 'pausestyle', 'pausetimetable', 'pauseabout', 'pausesettings', 'pausepedia', 'pausetutorial'];
// #582: the future tour, likewise -- "End tour" takes the place of Main menu and puts the world back to today
const TOUR_PAUSE = ['pauseresume', 'pausevehicle', 'pausestyle', 'pausetimetable', 'pauseabout', 'pausesettings', 'pausepedia', 'pausetour'];

// #551: cruise has no race to restart, so its menu drops "Restart race"
export function pauseButtonsFor(mode) {
  if (mode === 'tutorial') return TUTORIAL_PAUSE;
  if (mode === 'future') return TOUR_PAUSE;
  return mode === 'cruise' ? PAUSE_BUTTONS.filter(id => id !== 'pauserestart') : PAUSE_BUTTONS;
}

// #1110: the multiplayer host's "Change mode" sits just before Main menu; a menu without Main menu (tutorial) has no place for it
export function withLobbyButton(ids) {
  const at = ids.indexOf('pausemenu');
  if (at < 0) return ids;
  return [...ids.slice(0, at), 'pauselobby', ...ids.slice(at)];
}

// #1180: a restart would leave the shared start, so a multiplayer race (grid until the result) has no "Restart race"
export function withoutRestartInNetRace(ids, netRace) {
  if (!netRace || netRace.over) return ids;
  return ids.filter(id => id !== 'pauserestart');
}

// a pause only makes sense during a run: start / result screen hidden, race armed or running, or a delivery shift (#107);
// #1262: and the own finish in a multiplayer race that is not over yet (the car keeps driving, the single-player result screen never opens)
export function canPause(overlayHidden, raceState, netRace = null) {
  if (!overlayHidden) return false;
  if (raceState === 'finished') return !!netRace && !netRace.over;
  return raceState === 'armed' || raceState === 'racing' || raceState === 'delivery';
}

// Main menu asks first only while something is at stake: the race clock (A3), or a shift's orders and tip (#107)
export function needsAbandonConfirm(raceState) {
  return raceState === 'racing' || raceState === 'delivery';
}

// #1284: in a multiplayer session every way out asks the leave question (it also covers a running race); else the old rule
export function leaveRule(inSession, raceState) {
  if (inSession) return 'leave';
  return needsAbandonConfirm(raceState) ? 'abandon' : 'none';
}

// #1391: what loop() runs this frame. A pause / timetable / border info freezes single player; in a multiplayer
// session the world runs on under it ('run'), except the vehicle change's showroom, which only keeps the net steps ('net')
export function loopMode({ paused, dialog, carsel, inSession }) {
  if (!paused && !dialog) return 'run';
  if (!inSession) return 'frozen';
  return carsel ? 'net' : 'run';
}

// #1391: the own car under the menu in a session brakes to a standstill. The brake key would reverse below 0.5 m/s,
// so a car rolling backwards gets gas instead, and at or below 0.5 m/s it is stopped (held at rest by stepCar)
const REST = 0.5;
export function menuHoldInput(vf) {
  return { gas: vf < -REST ? 1 : 0, brake: vf > REST ? 1 : 0, stopped: Math.abs(vf) <= REST };
}

const TOGGLE = new Set(['Escape', 'KeyP']);
const NEXT = new Set(['ArrowDown', 'ArrowRight']);
const PREV = new Set(['ArrowUp', 'ArrowLeft']);

// key = { code, shiftKey, repeat }, state = { paused, canPause, confirm }
// → 'pause' | 'resume' | 'cancel' | 'next' | 'prev' | 'debug' | 'photo' | 'record' | 'ignore' (swallowed, browser default kept) | 'pass' (normal game key handling)
export function pauseKeyAction(key, state) {
  if (state.paused) return state.confirm ? confirmAction(key) : pausedAction(key);
  if (!TOGGLE.has(key.code) || key.repeat || !state.canPause) return 'pass';
  return 'pause';
}

function pausedAction(key) {
  if (TOGGLE.has(key.code)) return key.repeat ? 'ignore' : 'resume';
  // #113: a photo of the frozen scene is harmless here, unlike behind the abandon question
  if (key.code === 'KeyX') return key.repeat ? 'ignore' : 'photo';
  // #749: § only stops a running recording from the pause menu (start makes no sense while held)
  if (key.code === 'Backquote') return key.repeat ? 'ignore' : 'record';
  return menuAction(key);
}

// the abandon question: Esc = Cancel, P does nothing (no resume from behind a question)
function confirmAction(key) {
  if (key.code === 'Escape') return key.repeat ? 'ignore' : 'cancel';
  return menuAction(key);
}

// shared by both dialogs: focus moves, Ctrl+D / F3, every other key swallowed
function menuAction(key) {
  if (NEXT.has(key.code)) return 'next';
  if (PREV.has(key.code)) return 'prev';
  if (key.code === 'Tab') return key.shiftKey ? 'prev' : 'next';
  if (isDebugKey(key)) return 'debug';
  return 'ignore';
}

// the id `step` places after `current` in `ids`, wrapping; an unknown current starts from the first
export function nextFocus(ids, current, step) {
  const i = ids.indexOf(current);
  if (i < 0) return ids[0];
  return ids[(i + step + ids.length) % ids.length];
}
