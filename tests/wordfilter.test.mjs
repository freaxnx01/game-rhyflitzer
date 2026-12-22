// #2129: the word filter for the SisselnOS "Infotafel" app -- blocklisted stems (de, Swiss German, en) are masked
// as ***, leetspeak, separators between letters and repeated letters are normalised away, harmless words stay
// untouched. Pure: no DOM, so node --test can import it. Spec: docs/superpowers/specs/2026-12-22-info-board-computer-design.md
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterText, cleanLines, MAX_LINES, MAX_CHARS, BLOCKLIST } from '../wordfilter.js';

test('filterText_BlocklistedWords_MaskedAsStars', () => {
  assert.equal(filterText('Arschloch'), '***');
  assert.equal(filterText('ARSCHLOCH'), '***');
  assert.equal(filterText('hurensohn'), '***');
  assert.equal(filterText('bitch'), '***');
});

test('filterText_LeetspeakAndSeparators_Masked', () => {
  assert.equal(filterText('sch31sse'), '***');          // 3 -> e, 1 -> i
  assert.equal(filterText('sch.e.i.s.s.e'), '***');     // dots between letters are removed
  assert.equal(filterText('s c h e i s s e'), '***');   // spaces between letters are removed too
  assert.equal(filterText('f_u-c.k'), '***');
  assert.equal(filterText('@rsch'), '***');             // @ -> a
  assert.equal(filterText('$h1t'), '***');              // $ -> s, 1 -> i
});

test('filterText_RepeatedLetters_Masked', () => {
  assert.equal(filterText('fuuuuck'), '***');
  assert.equal(filterText('aaarsch'), '***');
});

test('filterText_HarmlessWords_Untouched', () => {
  assert.equal(filterText('Kühe'), 'Kühe');
  assert.equal(filterText('Klasse 4 war hier!'), 'Klasse 4 war hier!');
  assert.equal(filterText('Willkommen in Sisseln'), 'Willkommen in Sisseln');
});

test('filterText_OnlyTheBlocklistedWordIsMasked', () => {
  assert.equal(filterText('Du Arsch!'), 'Du ***!');
  assert.equal(filterText('Klasse 4 war hier, Arschloch'), 'Klasse 4 war hier, ***');
  // the Scunthorpe problem: a stem never matches inside a word, only at its start -- "Klasse" keeps its "ass"
  assert.equal(filterText('Klasse'), 'Klasse');
  assert.equal(filterText('eine Scheibefreude'), 'eine Scheibefreude');
});

test('filterText_SharpS_EqualsSS', () => {
  assert.equal(filterText('Scheiße'), '***');
  assert.equal(filterText('Scheisse'), '***');
});

test('filterText_Umlauts_BothFormsMatch', () => {
  assert.equal(filterText('krüppel'), '***');   // ü -> ue and -> u
  assert.equal(filterText('krueppel'), '***');
});

test('cleanLines_CapsToThreeLinesOfTwentyChars', () => {
  const lines = cleanLines(['  a'.repeat(9), 'b', 'c', 'd']);   // 27 chars, then three more lines
  assert.equal(lines.length, MAX_LINES);
  assert.ok(lines.every((l) => l.length <= MAX_CHARS), JSON.stringify(lines));
  assert.deepEqual(lines, ['a  a  a  a  a  a  a', 'b', 'c']);   // cut at 20, the trailing space dropped
});

test('cleanLines_TrailingEmptyLines_Dropped', () => {
  assert.deepEqual(cleanLines(['hi', '', '']), ['hi']);
  assert.deepEqual(cleanLines(['', '']), []);
  assert.deepEqual(cleanLines([]), []);
});

test('cleanLines_MiddleEmptyLine_Kept', () => {
  assert.deepEqual(cleanLines(['a', '', 'b']), ['a', '', 'b']);
});

test('cleanLines_FiltersAndTrims', () => {
  assert.deepEqual(cleanLines(['  Arschloch  ']), ['***']);
  assert.deepEqual(cleanLines(['Kühe']), ['Kühe']);
});

test('BLOCKLIST_AboutSixtyStems_NormalisedForms', () => {
  assert.ok(BLOCKLIST.length >= 50 && BLOCKLIST.length <= 80, String(BLOCKLIST.length));
  assert.ok(BLOCKLIST.every((w) => w.length >= 3), 'every stem has at least three letters');
  assert.equal(MAX_LINES, 3);
  assert.equal(MAX_CHARS, 20);
});
