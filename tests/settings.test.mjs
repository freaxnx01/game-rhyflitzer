// tests/settings.test.mjs — #842: the settings dialog's pure rules
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SETTINGS_STORE, SOUND_VOLUME, soundOnFrom, soundVolFrom, soundGain, settingsKeyAction, musicCaptionKey, musicShownOn,
  levelFrom, QUALITY_TIERS, qualityFrom, qualityLook, MOUSE_SENS, mouseSensFrom, mouseFactor } from '../settings.js';

const key = (code) => ({ code, shiftKey: false, repeat: false });

test('store keys and defaults', () => {
  assert.deepEqual(SETTINGS_STORE, { sound: 'mm.sound', soundVol: 'mm.soundVol', engineVol: 'mm.engineVol', fxVol: 'mm.fxVol', gfx: 'mm.gfx', mouse: 'mm.mouseSens' });
  assert.equal(soundOnFrom(null), true);
  assert.equal(soundOnFrom('0'), false);
  assert.equal(soundVolFrom(null), SOUND_VOLUME.start);
  assert.equal(soundVolFrom('7'), 7);
  assert.equal(soundVolFrom('x'), 10);
  assert.equal(soundVolFrom('11'), 10);
});

test('soundGain: square law, 0 when off', () => {
  assert.equal(soundGain(true, 10), 1);
  assert.equal(soundGain(true, 5), 0.25);
  assert.equal(soundGain(false, 10), 0);
});

test('keys: Esc back, native keys pass, game keys ignored', () => {
  assert.equal(settingsKeyAction(key('Escape')), 'back');
  for (const c of ['Tab', 'Enter', 'NumpadEnter', 'Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']) assert.equal(settingsKeyAction(key(c)), 'pass', c);
  for (const c of ['KeyM', 'Digit5', 'Digit9', 'Digit0', 'KeyW', 'KeyP']) assert.equal(settingsKeyAction(key(c)), 'ignore', c);
});

test('music caption: menu music on the start screen, car radio in a run', () => {
  assert.equal(musicCaptionKey(false), 'setMusicMenu');
  assert.equal(musicCaptionKey(true), 'setMusicRadio');
});

test('musicShownOn_InRunOrNot_ReadsTheSwitchTheControlsFlip', () => {
  assert.equal(musicShownOn({ inRun: true, on: false, menuOn: true }), false);    // result screen, radio off
  assert.equal(musicShownOn({ inRun: true, on: true, menuOn: false }), true);
  assert.equal(musicShownOn({ inRun: false, on: false, menuOn: true }), true);    // start screen: the menu music
  assert.equal(musicShownOn({ inRun: false, on: true, menuOn: false }), false);
});

// ---------- #546: the rest of the dialog -- split volume, graphics quality, mouse sensitivity ----------

test('levelFrom_MissingKey_SeedsFromOldSoundVolume', () => {
  assert.equal(levelFrom(null, '4'), 4);
  assert.equal(levelFrom(null, null), 10);
  assert.equal(levelFrom('7', '4'), 7);
  assert.equal(levelFrom('11', '4'), 4);
  assert.equal(levelFrom('x', null), 10);
  assert.equal(levelFrom('0', '9'), 0);
});

test('qualityFrom_UnknownValue_FallsBackToHigh', () => {
  assert.deepEqual(QUALITY_TIERS, ['high', 'medium', 'low']);
  assert.equal(qualityFrom(null), 'high');
  assert.equal(qualityFrom('ultra'), 'high');
  assert.equal(qualityFrom('low'), 'low');
});

test('qualityLook_High_IsTheStyleUnchanged', () => {
  const smooth = { pixel: 2, shadows: true, trees: 'cone' }, original = { pixel: 1.5, shadows: false, trees: 'bill' };
  assert.deepEqual(qualityLook(smooth, 'high'), { pixel: 2, shadows: true, shadowMap: 2048, far: 4200, trees: 'cone', minDensity: 0 });
  assert.deepEqual(qualityLook(original, 'high'), { pixel: 1.5, shadows: false, shadowMap: 2048, far: 4200, trees: 'bill', minDensity: 0 });
});

test('qualityLook_MediumAndLow_CapTheStyle', () => {
  const smooth = { pixel: 2, shadows: true, trees: 'cone' };
  assert.deepEqual(qualityLook(smooth, 'medium'), { pixel: 1, shadows: true, shadowMap: 1024, far: 2500, trees: 'cone', minDensity: 0 });
  assert.deepEqual(qualityLook(smooth, 'low'), { pixel: 0.75, shadows: false, shadowMap: 1024, far: 1500, trees: 'none', minDensity: 0.0016 });
  assert.equal(qualityLook({ pixel: 0.5, shadows: false, trees: 'bill' }, 'medium').pixel, 0.5);   // a cap never raises
});

test('mouse sensitivity: 5 is today, garbage falls back', () => {
  assert.deepEqual(MOUSE_SENS, { min: 1, max: 10, start: 5 });
  assert.equal(mouseSensFrom(null), 5);
  assert.equal(mouseSensFrom('0'), 5);
  assert.equal(mouseSensFrom('10'), 10);
  assert.equal(mouseSensFrom('11'), 5);
  assert.equal(mouseSensFrom('x'), 5);
  assert.equal(mouseFactor(0.0025, 5), 0.0025);
  assert.equal(mouseFactor(0.0025, 10), 0.005);
});
