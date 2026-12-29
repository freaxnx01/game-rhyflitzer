// #2753: the LED drawing of the Sisseln info boards -- emoji lines, the pixel-art page and the scrolling line, on
// the 480x320 face canvas. Driven by a recording fake 2D context, so the drawing runs without a DOM.
// node --test tests/infoboardled.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutLine, drawLedLines, drawLedArt, drawLedScroll, artFromAscii, artIsEmpty, letterColour } from '../infoboardled.js';
import { parseLine, spriteFor } from '../infoboardemoji.js';

const METHODS = ['save', 'restore', 'translate', 'rotate', 'scale', 'beginPath', 'closePath', 'moveTo', 'lineTo',
  'quadraticCurveTo', 'bezierCurveTo', 'arc', 'ellipse', 'fill', 'stroke', 'clip', 'fillRect', 'strokeRect', 'fillText'];
const PROPS = ['fillStyle', 'strokeStyle', 'font', 'textAlign', 'textBaseline', 'lineWidth', 'globalAlpha', 'lineCap', 'lineJoin'];

function fakeContext() {
  const calls = [], sets = [], steps = [];        // steps: calls and sets in the order they happened
  const g = {
    calls, sets, steps,
    measureText: (s) => { calls.push({ name: 'measureText', args: [s] }); return { width: s.length * 9 }; },
  };
  for (const name of METHODS) g[name] = (...args) => { calls.push({ name, args }); steps.push({ name, args }); };
  for (const prop of PROPS) {
    let value;
    Object.defineProperty(g, prop, { get: () => value, set: (v) => { value = v; sets.push({ prop, value: v }); steps.push({ prop, value: v }); } });
  }
  return g;
}

const texts = (g) => g.calls.filter((c) => c.name === 'fillText').map((c) => c.args[0]);
const count = (g, name) => g.calls.filter((c) => c.name === name).length;
const litCells = (art) => art.join('').split('').filter((c) => c === '#').length;
const COLORS = { bg: '#050607', fg: '#39ff6a' };

test('layoutLine_TextAndEmoji_SpriteWidthFromCapHeight', () => {
  const layout = layoutLine(parseLine('Hi ❤️ du'), (t) => t.length * 10, 18, 2);
  assert.deepEqual(layout.items, [
    { kind: 'text', text: 'Hi ', x: 0, w: 30 },
    { kind: 'emoji', id: 'heart', x: 32, w: 18 },   // the 9x9 sprite is square, as tall as the cap height
    { kind: 'text', text: ' du', x: 52, w: 30 },
  ]);
  assert.equal(layout.width, 82);   // 30 + 2 + 18 + 2 + 30, no trailing gap
});

test('layoutLine_OnlyText_OneItem', () => {
  const layout = layoutLine(parseLine('Klasse 4'), (t) => t.length * 9, 18, 2);
  assert.deepEqual(layout.items, [{ kind: 'text', text: 'Klasse 4', x: 0, w: 72 }]);
  assert.equal(layout.width, 72);
});

test('drawLedLines_PlainText_CentredLinesLikeTheOldDrawInfoPage', () => {
  const g = fakeContext();
  drawLedLines(g, 480, 320, ['Willkommen', 'in Sisseln'], { bg: '#050607', fg: '#ffb000' });
  // the fake measures length * 9; each line is centred in the 480 px face at its slot's middle
  const m = (t) => t.length * 9;
  assert.deepEqual(g.calls.filter((c) => c.name === 'fillText').map((c) => c.args), [
    ['Willkommen', (480 - m('Willkommen')) / 2, 320 * 0.5 / 2],
    ['in Sisseln', (480 - m('in Sisseln')) / 2, 320 * 1.5 / 2],
  ]);
  assert.equal(g.calls.filter((c) => c.name === 'fillRect').length, 1 + 80 * 120);   // the face, then the dim dot grid
});

test('drawLedLines_EmojiOnlyLine_DrawsDotsNoFillText', () => {
  const g = fakeContext();
  drawLedLines(g, 480, 320, ['❤️'], COLORS);
  assert.deepEqual(texts(g), [], 'no letters, the sprite is dots');
  assert.equal(count(g, 'fillRect'), 1 + 80 * 120 + litCells(spriteFor('heart')));   // face + dim grid + sprite cells
});

test('drawLedArt_LitCells_OneDotEach', () => {
  const art = artFromAscii('  #\n # \n###');   // spaces are dark, every non-space is lit: five cells
  const g = fakeContext();
  drawLedArt(g, 480, 320, art, COLORS);
  assert.equal(litCells(art), 5);
  assert.equal(count(g, 'arc'), litCells(art), 'one round dot per lit cell');
  assert.equal(count(g, 'fillText'), 0);
  assert.equal(count(g, 'fillRect'), 1 + 80 * 120, 'the face and the dim dot grid, nothing else');
});

test('drawLedScroll_Offset_ShiftsTextLeft', () => {
  const g0 = fakeContext(), g1 = fakeContext();
  const w0 = drawLedScroll(g0, 480, 320, 'Klasse 4 ❤️', COLORS, 0);
  const w1 = drawLedScroll(g1, 480, 320, 'Klasse 4 ❤️', COLORS, 100);
  assert.equal(w0, w1);   // the same line, the same width, only the place differs
  assert.ok(w0 > 0);
  const t0 = g0.calls.find((c) => c.name === 'fillText'), t1 = g1.calls.find((c) => c.name === 'fillText');
  assert.equal(t0.args[0], 'Klasse 4 ');
  assert.equal(t1.args[1], t0.args[1] - 100, 'the offset moves the text left');
  assert.equal(count(g1, 'arc'), 0, 'no emoji in the letters run yet');   // the heart sprite is fillRect dots
  assert.ok(count(g1, 'fillRect') > 1 + 80 * 120, 'the sprite dots come on top of the dim grid');
});

test('artFromAscii_WideAndTallInput_ClippedTo24x16', () => {
  const art = artFromAscii(Array.from({ length: 20 }, () => 'x'.repeat(30)).join('\n'));
  assert.equal(art.length, 16);
  for (const row of art) assert.equal(row.length, 24);
  assert.equal(art[0], '#'.repeat(24));
  assert.equal(art[15], '#'.repeat(24));
});

test('artFromAscii_SpacesAreDark', () => {
  const art = artFromAscii('  #\n   \n');
  assert.equal(art[0], '..#' + '.'.repeat(21), 'only the # is lit, spaces stay dark');
  assert.equal(art[1], '.'.repeat(24));
  assert.equal(art[2], '.'.repeat(24));   // a short input is padded dark to the full grid
});

test('artIsEmpty_NoLitCells_True', () => {
  assert.equal(artIsEmpty(null), true);
  assert.equal(artIsEmpty(Array.from({ length: 16 }, () => '.'.repeat(24))), true);
  assert.equal(artIsEmpty(artFromAscii('#')), false);
});

// Maintainer wish 2026-12-29: LED colour "Zufällig" -- every letter, emoji and art dot gets its own colour from the
// palette, seeded at Senden, so the 20 redraws a second of a scrolling line keep each letter's colour
const RANDOM = { bg: '#050607', fg: '#ffb000', palette: ['#ffb000', '#39ff6a', '#ff3b30', '#4fd8ff'], seed: 12345 };
const letterFills = (g) => {   // the fillStyle in force at each fillText
  const out = []; let fill;
  for (const s of g.steps) { if (s.prop === 'fillStyle') fill = s.value; if (s.name === 'fillText') out.push([s.args[0], fill]); }
  return out;
};

test('letterColour_PlainColours_Fg', () => {
  assert.equal(letterColour(COLORS, 7), '#39ff6a');
});

test('letterColour_Random_SameSeedSameColourAndUsesThePalette', () => {
  const a = Array.from({ length: 40 }, (_, i) => letterColour(RANDOM, i));
  const b = Array.from({ length: 40 }, (_, i) => letterColour(RANDOM, i));
  assert.deepEqual(a, b);
  assert.ok(a.every((c) => RANDOM.palette.includes(c)), a);
  assert.ok(new Set(a).size >= 3, a);   // 40 letters: not all one colour
});

test('drawLedLines_Random_OneFillTextPerLetterEachFromThePalette', () => {
  const g = fakeContext();
  drawLedLines(g, 480, 320, ['hallo klasse 4'], RANDOM);
  const fills = letterFills(g);
  assert.equal(fills.map(([t]) => t).join(''), 'hallo klasse 4');
  assert.ok(fills.every(([t]) => [...t].length === 1), fills);
  assert.ok(fills.every(([, c]) => RANDOM.palette.includes(c)), fills);
  assert.ok(new Set(fills.map(([, c]) => c)).size >= 2, fills);
});

test('drawLedScroll_Random_LetterKeepsItsColourAcrossSteps', () => {
  const g1 = fakeContext(), g2 = fakeContext();
  drawLedScroll(g1, 480, 320, 'hallo klasse 4', RANDOM, 60);
  drawLedScroll(g2, 480, 320, 'hallo klasse 4', RANDOM, 66);
  assert.deepEqual(letterFills(g1), letterFills(g2));
});

test('drawLedArt_Random_DotsTakePaletteColours', () => {
  const g = fakeContext();
  drawLedArt(g, 480, 320, artFromAscii('########'), RANDOM);
  const fills = g.sets.filter((s) => s.prop === 'fillStyle').map((s) => s.value).slice(2);   // after the panel's bg and dots
  assert.ok(fills.every((c) => RANDOM.palette.includes(c)), fills);
  assert.ok(new Set(fills).size >= 2, fills);
});
