// #346: pure helpers of the start screen and the Worlds dialog. No DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODES, startModeFrom, lastModeFrom, modeTextKey, timeTravelShown, hasCheckpoints, editionText, worldsKeyAction, bestKeyFor } from '../startscreen.js';

const key = (code) => ({ code, repeat: false });

test('MODES are cruise, the three race modes, the viewpoint hunt, the tutorial and the future tour in bar order', () => {
  assert.deepEqual(MODES, ['cruise', 'trial', 'blitz', 'hunt', 'view', 'tutorial', 'future']);
});

test('startModeFrom: ?mode= picks a known mode, anything else is cruise', () => {
  assert.equal(startModeFrom('', false), 'cruise');
  assert.equal(startModeFrom('?mode=trial', false), 'trial');
  assert.equal(startModeFrom('?region=ehrendingen&mode=blitz', false), 'blitz');
  assert.equal(startModeFrom('?mode=hunt', false), 'hunt');
  assert.equal(startModeFrom('?mode=cruise', false), 'cruise');
  assert.equal(startModeFrom('?mode=<img onerror=1>', false), 'cruise');
});

test('startModeFrom: a raceless world offers only cruise and hunt', () => {
  assert.equal(startModeFrom('?mode=trial', true), 'cruise');
  assert.equal(startModeFrom('?mode=blitz', true), 'cruise');
  assert.equal(startModeFrom('?mode=hunt', true), 'hunt');
  assert.equal(startModeFrom('', true), 'cruise');
});

test('lastModeFrom: a stored mode wins, junk falls back to cruise, a raceless world keeps only cruise or hunt', () => {
  assert.equal(lastModeFrom('blitz', false), 'blitz');
  assert.equal(lastModeFrom('trial', false), 'trial');
  assert.equal(lastModeFrom(null, false), 'cruise');
  assert.equal(lastModeFrom('<img onerror=1>', false), 'cruise');
  assert.equal(lastModeFrom('blitz', true), 'cruise');
  assert.equal(lastModeFrom('hunt', true), 'hunt');
});

test('modeTextKey: cruise and trial use their intros, blitz and hunt their own intro', () => {
  const strings = { intro: 'introEhrendingen' };
  assert.equal(modeTextKey('cruise', strings), 'cruiseIntro');
  assert.equal(modeTextKey('trial', strings), 'introEhrendingen');
  assert.equal(modeTextKey('blitz', strings), 'blitzIntro');
  assert.equal(modeTextKey('hunt', strings), 'huntIntro');
});

test('hasCheckpoints: only the time trial and Blitz race the checkpoints', () => {
  assert.equal(hasCheckpoints('trial'), true);
  assert.equal(hasCheckpoints('blitz'), true);
  assert.equal(hasCheckpoints('hunt'), false);
  assert.equal(hasCheckpoints('cruise'), false);
});

test('editionText: built-in regions get the Edition suffix, generated worlds their plain name', () => {
  const tr = (k, n) => (k === 'edition' ? `${n} Edition` : k);
  assert.equal(editionText({ name: 'Hochrhein' }, tr), 'Hochrhein Edition');
  assert.equal(editionText({ name: 'Testdorf', generated: true }, tr), 'Testdorf');
});

test('worldsKeyAction: Esc backs out, arrows move rows only while on a row, Tab/Enter/Space pass, game keys are ignored', () => {
  assert.equal(worldsKeyAction(key('Escape'), true), 'back');
  assert.equal(worldsKeyAction(key('Escape'), false), 'back');
  assert.equal(worldsKeyAction(key('ArrowDown'), true), 'next');
  assert.equal(worldsKeyAction(key('ArrowUp'), true), 'prev');
  assert.equal(worldsKeyAction(key('ArrowDown'), false), 'ignore');
  for (const c of ['Tab', 'Enter', 'NumpadEnter', 'Space']) assert.equal(worldsKeyAction(key(c), true), 'pass');
  for (const c of ['KeyT', 'KeyC', 'KeyJ', 'F1', 'KeyR']) assert.equal(worldsKeyAction(key(c), true), 'ignore');
});

test('bestKeyFor: regions use their bestKey, worlds the generated key', () => {
  const regions = { hochrhein: { bestKey: 'mm.best2' }, ehrendingen: { bestKey: 'mm.best2.ehrendingen' } };
  assert.equal(bestKeyFor({ kind: 'region', id: 'ehrendingen' }, regions), 'mm.best2.ehrendingen');
  assert.equal(bestKeyFor({ kind: 'region', id: 'hochrhein' }, regions), 'mm.best2');
  assert.equal(bestKeyFor({ kind: 'world', id: 'abc123' }, regions), 'mm.best2.world.abc123');
});

test('startModeFrom: ?mode=view only where the world has viewpoints', () => {
  assert.equal(startModeFrom('?mode=view', false, true), 'view');
  assert.equal(startModeFrom('?mode=view', false, false), 'cruise');
  assert.equal(startModeFrom('?mode=view', false), 'cruise');
  assert.equal(startModeFrom('?mode=view', true, true), 'cruise');
  assert.equal(startModeFrom('?mode=trial', false, true), 'trial');
});

test('lastModeFrom: a stored view needs viewpoints', () => {
  assert.equal(lastModeFrom('view', false, true), 'view');
  assert.equal(lastModeFrom('view', false, false), 'cruise');
  assert.equal(lastModeFrom('hunt', true, true), 'hunt');
});

test('modeTextKey and hasCheckpoints know the viewpoint hunt', () => {
  assert.equal(modeTextKey('view', { intro: 'intro' }), 'viewIntro');
  assert.equal(hasCheckpoints('view'), false);
});

test('startModeFrom_FirstVisit_PreselectsTheTutorialWhereThereAreViewpoints', () => {
  assert.equal(startModeFrom('', false, true, false), 'tutorial');
  assert.equal(startModeFrom('', false, true, true), 'cruise');
  assert.equal(startModeFrom('', false, true), 'cruise', 'done is the default');
  assert.equal(startModeFrom('?mode=blitz', false, true, false), 'blitz', '?mode= wins');
  assert.equal(startModeFrom('', false, false, false), 'cruise', 'no viewpoints, no tutorial');
  assert.equal(startModeFrom('', true, true, false), 'cruise', 'a raceless world has no tutorial');
  assert.equal(startModeFrom('?mode=tutorial', false, true, true), 'tutorial');
  assert.equal(startModeFrom('?mode=tutorial', false, false, false), 'cruise');
});

test('lastModeFrom_NeverReopensTheTutorial', () => {
  assert.equal(lastModeFrom('tutorial', false, true), 'cruise');
  assert.equal(lastModeFrom('view', false, true), 'view');
});

test('modeTextKey_Tutorial_HasItsIntro_AndNoCheckpoints', () => {
  assert.equal(modeTextKey('tutorial', { intro: 'introHochrhein' }), 'tutorialIntro');
  assert.equal(hasCheckpoints('tutorial'), false);
});

// #582: „Sisslerfeld morgen" -- the guided tour of the future, Hochrhein only
test('startModeFrom_ModeFuture_WinsOverTheFirstVisitTutorial_WhereThereAreViewpoints', () => {
  assert.equal(startModeFrom('?mode=future', false, true, false), 'future');
  assert.equal(startModeFrom('?mode=future', false, true, true), 'future');
  assert.equal(startModeFrom('?mode=future', false, false, true), 'cruise', 'no viewpoints, no future tour');
  assert.equal(startModeFrom('?mode=future', true, false), 'cruise', 'a raceless world has no future tour');
  assert.equal(startModeFrom('?mode=future', true, true), 'cruise');
});

test('lastModeFrom_NeverReopensTheFutureTour', () => {
  assert.equal(lastModeFrom('future', false, true), 'cruise');
  assert.equal(lastModeFrom('future', false, false), 'cruise');
});

test('modeTextKey_Future_HasItsIntro_AndNoCheckpoints', () => {
  assert.equal(modeTextKey('future', {}), 'futureIntro');
  assert.equal(modeTextKey('future', { intro: 'introHochrhein' }), 'futureIntro');
  assert.equal(hasCheckpoints('future'), false);
});

// #1969: one Time travel item starts both trips -- 1952 is not a start mode, it only explains itself in the slot
test('modeTextKey: era explains the 1952 trip; timeTravelShown follows the layers', () => {
  assert.equal(modeTextKey('era', { intro: 'x' }), 'eraIntro');
  assert.deepEqual(timeTravelShown(true, true), { group: true, era: true, future: true });
  assert.deepEqual(timeTravelShown(false, true), { group: true, era: false, future: true });
  assert.deepEqual(timeTravelShown(true, false), { group: true, era: true, future: false });
  assert.deepEqual(timeTravelShown(false, false), { group: false, era: false, future: false });
});
