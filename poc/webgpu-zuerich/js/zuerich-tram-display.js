// PoC Zürich (#2766): what a tram's displays show. One display is a grid of DISPLAY_GRID cells: on the left the badge,
// the line number printed on its line colour, and right of it the destination in amber LED dots (the 5 x 7 font of
// busdisplay.js, umlauts included). Every display in use is one row of a small atlas, so all displays of all trams are
// one texture on instanced quads: no geometry and no draw call per line, per tram or per dot. Pure: no three.js, no DOM.
import { textCols, textDots } from '../../../busdisplay.js';

/** The cells of one display: `badgeCols` for the number's field, `gap` dark columns, then the destination. */
export const DISPLAY_GRID = Object.freeze({ cols: 144, rows: 18, badgeCols: 28, gap: 3 });
/** The rows of the page's atlas: the timetable names about 70 line and destination pairs. */
export const ATLAS_ROWS = 128;

const GLYPH_ROWS = 7;
const BADGE_MARGIN = 2;
const AMBER = Object.freeze([255, 162, 26]);
const INK = Object.freeze({ dark: [12, 12, 12], light: [255, 255, 255] });
const LED = 255;       // alpha of an LED cell: the material draws it as a round dot that glows
const PRINTED = 0;     // alpha of the badge: a printed, evenly lit field
const INK_LUMINANCE = 0.35;
const DESTINATION = Object.freeze({ x: DISPLAY_GRID.badgeCols + DISPLAY_GRID.gap, cols: DISPLAY_GRID.cols - DISPLAY_GRID.badgeCols - DISPLAY_GRID.gap - 1 });

/** A destination as the display names it: without the "Zürich, " every stop in town carries in the timetable. */
export const destinationText = (name) => String(name ?? '').replace(/^Zürich,? /, '');

/**
 * Where a trip is headed. `line` is the TRL1 record, `last` the index of the line's stop the trip ends at, or null
 * when it runs to the line's end and beyond: then it is the line's own destination.
 */
export function tripDestination(line, last) {
  const stop = Number.isInteger(last) ? line.stops?.[last] : null;
  return destinationText(stop?.name ?? line.to);
}

function rgbOf(colour) {
  const text = String(colour).replace('#', '');
  const hex = Number.parseInt(text.length === 3 ? [...text].map((c) => c + c).join('') : text, 16);
  if (!/^[0-9a-f]{3}([0-9a-f]{3})?$/i.test(text)) throw new Error(`Tram display: '${colour}' is not a hex colour.`);
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
}

const linear = (value) => {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** 'dark' digits on a light line colour (13, 8), 'light' ones on the others. */
export function badgeInk(colour) {
  const [r, g, b] = rgbOf(colour).map(linear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > INK_LUMINANCE ? 'dark' : 'light';
}

// Every way to break `text` in two: at a space (dropped) or after a slash or a hyphen (kept on the first line).
function breaks(text) {
  const pairs = [];
  for (let k = 1; k < text.length - 1; k++) {
    if (text[k] === ' ') pairs.push([text.slice(0, k), text.slice(k + 1)]);
    else if (text[k] === '/' || text[k] === '-') pairs.push([text.slice(0, k + 1), text.slice(k + 1)]);
  }
  return pairs;
}

const widest = (lines) => Math.max(...lines.map((line) => textCols(line)));

/**
 * How a destination is written: `{ lines, sx, sy, clipped }`. One line of double width and height where that fits, else
 * of single width, else two lines of plain 5 x 7 broken where the halves are most even; `clipped` when even that
 * runs past the display's edge.
 */
export function destinationLayout(text) {
  if (textCols(text, 2) <= DESTINATION.cols) return { lines: [text], sx: 2, sy: 2, clipped: false };
  if (textCols(text) <= DESTINATION.cols) return { lines: [text], sx: 1, sy: 2, clipped: false };
  const best = breaks(text).sort((a, b) => widest(a) - widest(b))[0];
  if (!best) return { lines: [text], sx: 1, sy: 2, clipped: true };
  if (widest(best) > DESTINATION.cols) return { lines: [text], sx: 1, sy: 2, clipped: true };
  return { lines: best, sx: 1, sy: 1, clipped: false };
}

function paint(cells, dots, rgb, alpha, c0, c1) {
  for (const [c, r] of dots) {
    if (c < c0 || c >= c1 || r < 0 || r >= DISPLAY_GRID.rows) continue;
    cells.set([rgb[0], rgb[1], rgb[2], alpha], (r * DISPLAY_GRID.cols + c) * 4);
  }
}

function paintBadge(cells, line, colour) {
  const { rows, badgeCols } = DISPLAY_GRID;
  const field = rgbOf(colour);
  for (let r = 0; r < rows; r++) for (let c = 0; c < badgeCols; c++) cells.set([field[0], field[1], field[2], PRINTED], (r * DISPLAY_GRID.cols + c) * 4);
  const sx = textCols(line, 2) <= badgeCols - 2 * BADGE_MARGIN ? 2 : 1;
  const x = Math.floor((badgeCols - textCols(line, sx)) / 2);
  const y = (rows - 2 * GLYPH_ROWS) / 2;
  paint(cells, textDots(line, x, y, sx, 2), INK[badgeInk(colour)], PRINTED, 0, badgeCols);
}

function paintDestination(cells, destination) {
  const { rows, cols } = DISPLAY_GRID;
  const { lines, sx, sy } = destinationLayout(destination);
  const gap = lines.length > 1 ? 2 : 0;
  const top = (rows - lines.length * GLYPH_ROWS * sy - gap) / 2;
  lines.forEach((text, k) => {
    paint(cells, textDots(text, DESTINATION.x, top + k * (GLYPH_ROWS * sy + gap), sx, sy), AMBER, LED, DESTINATION.x, cols - 1);
  });
}

/**
 * One display as cells: an RGBA byte quadruple per cell, row 0 the top row, sRGB. Alpha 0 marks the badge (the line
 * colour with the number in it, dark digits on a light colour), alpha 255 an LED cell (amber where lit, black where
 * not). `line` is the number as text, `colour` the line's hex colour, `destination` as it is to be read ('' for none).
 */
export function displayCells({ line, colour, destination = '' }) {
  const { cols, rows } = DISPLAY_GRID;
  const cells = new Uint8Array(cols * rows * 4);
  for (let k = 3; k < cells.length; k += 4) cells[k] = LED;
  paintBadge(cells, String(line), colour);
  if (destination) paintDestination(cells, destination);
  return cells;
}

/**
 * The atlas the displays are drawn from: `{ width, height, data, used, version, rowOf(display) }`. `rowOf({ line,
 * colour, destination })` is the display's row, written on first use (`version` goes up: the texture wants uploading).
 * `data` is RGBA bytes for a texture whose v runs up, so a display's top row is its slot's last data row. A full atlas
 * hands out the line's first row (the right number, an older destination), or row 0 for a line it has never seen.
 */
export function createDisplayAtlas(capacity = ATLAS_ROWS) {
  const { cols, rows } = DISPLAY_GRID;
  const data = new Uint8Array(cols * rows * capacity * 4);
  const byKey = new Map();
  const firstOfLine = new Map();
  let version = 0;

  function write(row, cells) {
    for (let r = 0; r < rows; r++) {
      const from = r * cols * 4;
      data.set(cells.subarray(from, from + cols * 4), (row * rows + rows - 1 - r) * cols * 4);
    }
    version += 1;
  }

  function rowOf(display) {
    const key = `${display.line}|${display.colour}|${display.destination ?? ''}`;
    if (byKey.has(key)) return byKey.get(key);
    const line = `${display.line}|${display.colour}`;
    if (byKey.size >= capacity) return firstOfLine.get(line) ?? 0;
    const row = byKey.size;
    write(row, displayCells(display));
    byKey.set(key, row);
    if (!firstOfLine.has(line)) firstOfLine.set(line, row);
    return row;
  }

  return {
    width: cols,
    height: rows * capacity,
    data,
    rowOf,
    get used() { return byKey.size; },
    get version() { return version; }
  };
}

/** The window of atlas row `row` as `[u0, v0, du, dv]`: the whole display ('full') or its badge alone ('badge'). */
export function displayRect(row, part, capacity = ATLAS_ROWS) {
  const width = part === 'badge' ? DISPLAY_GRID.badgeCols / DISPLAY_GRID.cols : 1;
  return [0, row / capacity, width, 1 / capacity];
}
