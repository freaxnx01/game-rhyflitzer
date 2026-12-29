// #2753: the LED drawing of the Sisseln info boards' 480x320 face -- text lines with pixel-emoji sprites, the
// child's pixel art and the scrolling Laufschrift line. The emoji are lit dots, never fillText: the OS emoji font
// would decide their look (spec docs/superpowers/specs/2026-12-27-sisseln-board-emoji-art-scroll-design.md).
// Pure apart from the 2D context it is handed -- no DOM, no three.js.

import { parseLine, spriteFor } from './infoboardemoji.js';

const font = (px) => `700 ${Math.round(px)}px "Barlow Condensed", sans-serif`;
export const ART = { cols: 24, rows: 16 };   // the art grid's cells: 20 px squares on the 480x320 face

// the dark panel with its dim LED dot grid, the look of game.js's old drawInfoPage
function ledPanel(g, w, h, colors) {
  g.fillStyle = colors.bg; g.fillRect(0, 0, w, h);
  g.fillStyle = colors.fg; g.globalAlpha = 0.1;                      // the dark dots between the lit ones
  for (let y = 2; y < h; y += 4) for (let x = 2; x < w; x += 4) g.fillRect(x, y, 1, 1);
  g.globalAlpha = 1;
}

/**
 * One line's segments on a horizontal run: text items measured by `measure`, emoji items as a square as tall as
 * `capHeight`, `gap` px between items. `x` is the run's own left edge; `width` has no trailing gap.
 */
export function layoutLine(segments, measure, capHeight, gap) {
  const items = [];
  let x = 0;
  for (const seg of segments) {
    const w = seg.text !== undefined ? measure(seg.text) : capHeight;
    items.push(seg.text !== undefined
      ? { kind: 'text', text: seg.text, x, w }
      : { kind: 'emoji', id: seg.emoji, x, w });
    x += w + gap;
  }
  return { items, width: Math.max(0, x - gap) };
}

// one 9x9 sprite as lit fillRect dots, scaled to size x size at (x, y): the emoji's own pixels on the LED grid
function drawSprite(g, id, x, y, size, color) {
  const rows = spriteFor(id);
  if (!rows) return;
  const cell = size / 9, pad = cell * 0.15;
  g.fillStyle = color;
  for (let r = 0; r < rows.length; r++) for (let c = 0; c < rows[r].length; c++)
    if (rows[r][c] === '#') g.fillRect(x + c * cell + pad, y + r * cell + pad, cell - 2 * pad, cell - 2 * pad);
}

/**
 * The colour of the i-th letter, emoji or art dot: `colors.fg`, or with a palette (the "Zufällig" choice) one of its
 * colours picked by a hash of the seed and i -- the same on every redraw, so a scrolling line never flickers.
 */
export function letterColour(colors, i) {
  if (!colors.palette) return colors.fg;
  let h = (colors.seed ^ Math.imul(i + 1, 0x9e3779b1)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return colors.palette[(h >>> 0) % colors.palette.length];
}

// a text item letter by letter, each in its own colour; the letters' own widths advance the pen
function drawLetters(g, text, x, y, colors, first) {
  let n = first;
  for (const ch of text) { g.fillStyle = letterColour(colors, n++); g.fillText(ch, x, y); x += g.measureText(ch).width; }
  return n;
}

// first: the running letter number of the line's first item, so every letter of a page has its own colour index
function drawItems(g, items, x0, y, size, colors, first = 0) {
  g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillStyle = colors.fg;
  let n = first;
  for (const it of items) {
    if (it.kind === 'text') {
      g.font = font(size);
      if (colors.palette) n = drawLetters(g, it.text, x0 + it.x, y, colors, n);
      else g.fillText(it.text, x0 + it.x, y);
    } else drawSprite(g, it.id, x0 + it.x, y - size / 2, size, letterColour(colors, n++));
  }
}

// the lines of a page, each centred: the old drawInfoPage look, with emoji sprites in line with the letters
export function drawLedLines(g, w, h, lines, colors) {
  ledPanel(g, w, h, colors);
  if (!lines.length) return;
  let size = h * 0.38;                                               // shrink until the widest line fits 90 % of the face
  const measure = (t) => { g.font = font(size); return g.measureText(t).width; };
  const widest = Math.max(...lines.map((l) => layoutLine(parseLine(l), measure, size, 0).width));
  if (widest > w * 0.9) size *= (w * 0.9) / widest;
  lines.forEach((line, i) => {
    const { items, width } = layoutLine(parseLine(line), measure, size, 0);
    drawItems(g, items, (w - width) / 2, h * (i + 0.5) / lines.length, size, colors, i * 100);
  });
}

// the child's pixel art: one round LED dot per lit `#` cell, 20 px cells with a 7 px radius
export function drawLedArt(g, w, h, art, colors) {
  ledPanel(g, w, h, colors);
  const cell = w / ART.cols;
  g.fillStyle = colors.fg;
  for (let r = 0; r < ART.rows; r++) for (let c = 0; c < ART.cols; c++) {
    if (art?.[r]?.[c] !== '#') continue;
    if (colors.palette) g.fillStyle = letterColour(colors, r * ART.cols + c);
    g.beginPath(); g.arc((c + 0.5) * cell, (r + 0.5) * cell, cell * 0.35, 0, Math.PI * 2); g.fill();
  }
}

/**
 * The scrolling Laufschrift line, one text line high and vertically centred, `offsetPx` in from the right edge.
 * @returns the line's own width in px, so the caller knows how long one full pass is.
 */
export function drawLedScroll(g, w, h, line, colors, offsetPx = 0) {
  ledPanel(g, w, h, colors);
  const size = h * 0.38;
  const measure = (t) => { g.font = font(size); return g.measureText(t).width; };
  const { items, width } = layoutLine(parseLine(line ?? ''), measure, size, 0);
  drawItems(g, items, w - offsetPx, h * 0.5, size, colors);
  return width;
}

// ASCII art in, art grid out: clipped to 24x16, any non-space character is a lit cell, the rest padded dark
export function artFromAscii(text) {
  const raw = String(text ?? '').split(/\r?\n/);
  return Array.from({ length: ART.rows }, (_, r) =>
    Array.from({ length: ART.cols }, (_, c) => (raw[r]?.[c] && raw[r][c] !== ' ' ? '#' : '.')).join(''));
}

export const artIsEmpty = (art) => !(art ?? []).some((row) => row.includes('#'));
