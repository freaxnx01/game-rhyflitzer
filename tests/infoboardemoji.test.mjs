// #2753: the pixel emoji set of the Sisseln info boards -- 16 hand-drawn 9x9 one-bit sprites, parsed out of a
// line's text. Pure: no DOM, no three.js, so node --test can import it.
// node --test tests/infoboardemoji.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EMOJI, parseLine, spriteFor, stripUnknown } from '../infoboardemoji.js';

// the heart a child picks or types, with and without the variation selector U+FE0F
test('parseLine_HeartInText_SplitsIntoThreeSegments', () => {
  for (const heart of ['❤️', '❤']) {
    assert.deepEqual(parseLine(`Hi ${heart} du`), [{ text: 'Hi ' }, { emoji: 'heart' }, { text: ' du' }], heart);
  }
});

// an emoji outside the set is dropped, no tofu segment and the text around it joins up again
test('parseLine_UnknownEmoji_Dropped', () => {
  assert.deepEqual(parseLine('a🦖b'), [{ text: 'ab' }]);
  assert.deepEqual(parseLine('🦖'), []);
});

test('parseLine_PlainText_OneSegment', () => {
  assert.deepEqual(parseLine('Klasse 4'), [{ text: 'Klasse 4' }]);
  assert.deepEqual(parseLine(''), []);
});

// two emojis in a row are two sprite segments, and one alone is a valid line
test('parseLine_EmojiOnlyAndRuns_EmojiSegmentsOnly', () => {
  assert.deepEqual(parseLine('❤️❤️'), [{ emoji: 'heart' }, { emoji: 'heart' }]);
  assert.deepEqual(parseLine('⭐'), [{ emoji: 'star' }]);
});

test('EMOJI_AllSprites_NineByNineAndLit', () => {
  assert.equal(EMOJI.length, 16);
  assert.equal(new Set(EMOJI.map((e) => e.id)).size, 16, 'unique ids');
  assert.equal(new Set(EMOJI.flatMap((e) => e.chars)).size, 16, 'unique chars');
  assert.deepEqual(EMOJI.map((e) => e.id), [
    'heart', 'smile', 'wink', 'star', 'sun', 'flower', 'tree', 'car', 'train', 'fish',
    'ball', 'thumbsup', 'rocket', 'cat', 'snowflake', 'musicnote',
  ]);
  for (const e of EMOJI) {
    assert.equal(e.rows.length, 9, e.id);
    for (const row of e.rows) {
      assert.equal(row.length, 9, `${e.id}: "${row}"`);
      assert.ok(/^[#.]+$/.test(row), `${e.id}: "${row}"`);
    }
    assert.ok(e.rows.join('').split('').filter((c) => c === '#').length >= 8, `${e.id} has lit cells`);
  }
});

test('spriteFor_ReturnsTheSpritesRows', () => {
  const heart = EMOJI.find((e) => e.id === 'heart');
  assert.deepEqual(spriteFor('heart'), heart.rows);
  assert.equal(spriteFor('no-such-emoji'), null);
});

// #2753: Senden removes an emoji outside the set, so nothing unknown reaches the boards or the inputs
test('stripUnknown_KeepsTheSetDropsTheRest', () => {
  assert.equal(stripUnknown('a🦖b'), 'ab');
  assert.equal(stripUnknown('Klasse ❤️ war hier'), 'Klasse ❤️ war hier');
  assert.equal(stripUnknown('❤️❤️'), '❤️❤️');
  assert.equal(stripUnknown(''), '');
});
