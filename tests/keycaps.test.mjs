// #700: key caps as key graphics -- a cap token as <kbd> HTML
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capKeys, capsRow, capsCross, capsInline, stripCaps } from '../keycaps.js';
import { STRINGS } from '../strings.js';

test('capKeys_Clusters_SplitIntoFourKeys', () => {
  assert.deepEqual(capKeys('WASD'), ['W', 'A', 'S', 'D']);
  assert.deepEqual(capKeys('Arrows'), ['↑', '←', '↓', '→']);
});

test('capKeys_SingleKey_IsOneKey', () => {
  assert.deepEqual(capKeys('Shift'), ['Shift']);
  assert.deepEqual(capKeys('Z'), ['Z']);
});

test('capsRow_Wasd_IsFourKbdInARow', () => {
  assert.equal(capsRow('WASD'), '<span class="caps"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></span>');
});

test('capsRow_SingleKey_IsOneKbd', () => {
  assert.equal(capsRow('F1'), '<span class="caps"><kbd>F1</kbd></span>');
});

test('capsCross_Arrows_IsACrossOfFourKbd', () => {
  assert.equal(capsCross('Arrows'), '<span class="caps cross"><kbd>↑</kbd><kbd>←</kbd><kbd>↓</kbd><kbd>→</kbd></span>');
});

test('capsCross_SingleKey_FallsBackToTheRow', () => {
  assert.equal(capsCross('Space'), capsRow('Space'));
});

test('capsRow_MarkupInTheLabel_IsEscaped', () => {
  assert.equal(capsRow('<b>&'), '<span class="caps"><kbd>&lt;b&gt;&amp;</kbd></span>');
});

// #2301: a {KEY} token inside a plain string is rendered as a key cap, same as howHtml's keys
test('capsInline_BraceToken_BecomesACap', () => {
  assert.equal(capsInline('press {E} now'), 'press ' + capsRow('E') + ' now');
});

test('capsInline_SurroundingMarkup_IsEscaped', () => {
  const html = capsInline('a <b> {E}');
  assert.ok(html.includes('&lt;b&gt;'));
  assert.equal((html.match(/<kbd>/g) || []).length, 1);
});

test('capsInline_NoTokens_IsJustEscaped', () => {
  assert.equal(capsInline('no keys'), 'no keys');
});

test('capsInline_UnmatchedBrace_StaysLiteral', () => {
  assert.equal(capsInline('{ open'), '{ open');
});

test('capsInline_MarkupInsideTheToken_IsEscapedInTheCap', () => {
  assert.equal(capsInline('{<x>}'), capsRow('<x>'));
});

test('stripCaps_BraceToken_LeavesThePlainKey', () => {
  assert.equal(stripCaps('press {E} now'), 'press E now');
});

// #2311: the tour-hint templates take the key as a {cap} token (howText), same as the on-foot toast
test('capsInline_TourToCarTemplateWithAToken_IsOneCap', () => {
  const html = capsInline(STRINGS.en.tourToCar('{Z}'));
  assert.equal((html.match(/<kbd>/g) || []).length, 1);
  assert.match(html, /<kbd>Z<\/kbd>/);
  assert.match(html, /Follow the yellow arrow/);   // the surrounding text is escaped, not swallowed
});
