// #547: when the start screen says "best played on a keyboard". Pure, no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isTouchOnly, shouldShowKeyboardHint, KB_HINT_KEY } from '../keyboardhint.js';
import { STRINGS } from '../strings.js';

const phone = { coarse: true, anyFine: false, dismissed: false, keyboardSeen: false };

test('isTouchOnly: coarse without any fine pointer', () => {
  assert.equal(isTouchOnly({ coarse: true, anyFine: false }), true);
  assert.equal(isTouchOnly({ coarse: true, anyFine: true }), false);    // touchscreen laptop / tablet with trackpad
  assert.equal(isTouchOnly({ coarse: false, anyFine: true }), false);   // desktop
  assert.equal(isTouchOnly({}), false);
});

test('shouldShowKeyboardHint: phone until dismissed or a real key is pressed', () => {
  assert.equal(shouldShowKeyboardHint(phone), true);
  assert.equal(shouldShowKeyboardHint({ ...phone, dismissed: true }), false);
  assert.equal(shouldShowKeyboardHint({ ...phone, keyboardSeen: true }), false);
  assert.equal(shouldShowKeyboardHint({ ...phone, anyFine: true }), false);
  assert.equal(shouldShowKeyboardHint({ ...phone, coarse: false }), false);
});

test('KB_HINT_KEY is the dismissal key', () => {
  assert.equal(KB_HINT_KEY, 'mm.kbHintDismissed');
});

test('strings: the hint texts exist in en and de', () => {
  assert.equal(STRINGS.en.kbHint, 'Best played on a computer with a keyboard. You can still play here.');
  assert.equal(STRINGS.de.kbHint, 'Am besten am Computer mit Tastatur spielen. Du kannst trotzdem hier spielen.');
  assert.equal(STRINGS.en.kbHintShare, 'Share link'); assert.equal(STRINGS.de.kbHintShare, 'Link teilen');
  assert.equal(STRINGS.en.kbHintCopied, 'Link copied'); assert.equal(STRINGS.de.kbHintCopied, 'Link kopiert');
  assert.equal(STRINGS.en.kbHintClose, 'Dismiss'); assert.equal(STRINGS.de.kbHintClose, 'Schliessen');
});
