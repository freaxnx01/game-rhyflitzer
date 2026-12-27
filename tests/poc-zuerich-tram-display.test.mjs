// PoC Zürich (#2766): what a tram's displays show -- the line number on its line colour and the destination in LED dots,
// laid out on a grid of cells and packed into one atlas for every line and destination. Pure: no three.js, no DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DISPLAY_GRID, destinationText, tripDestination, badgeInk, destinationLayout, displayCells, createDisplayAtlas, displayRect
} from '../poc/webgpu-zuerich/js/zuerich-tram-display.js';

const data = (name) => JSON.parse(readFileSync(new URL(`../poc/webgpu-zuerich/data/${name}`, import.meta.url), 'utf8'));
const { cols, rows, badgeCols } = DISPLAY_GRID;
const AMBER = [255, 162, 26];

// The cell at column c, row r (0 the top row) of displayCells' result: [r, g, b, a].
const cellAt = (cells, c, r) => [...cells.subarray((r * cols + c) * 4, (r * cols + c) * 4 + 4)];
const litCells = (cells, c0, c1) => {
  let lit = 0;
  for (let r = 0; r < rows; r++) for (let c = c0; c < c1; c++) if (cellAt(cells, c, r)[0] > 100) lit++;
  return lit;
};

test('destinationText_zuerichPrefix_isDropped', () => {
  assert.equal(destinationText('Zürich, Auzelg'), 'Auzelg');
  assert.equal(destinationText('Zürich, Bahnhof Tiefenbrunnen'), 'Bahnhof Tiefenbrunnen');
  assert.equal(destinationText('Zürich Flughafen, Fracht'), 'Flughafen, Fracht');
});

test('destinationText_otherTowns_areKept', () => {
  assert.equal(destinationText('Schlieren, Geissweid'), 'Schlieren, Geissweid');
  assert.equal(destinationText('Killwangen, Bahnhof'), 'Killwangen, Bahnhof');
  assert.equal(destinationText('Albisgütli'), 'Albisgütli');
  assert.equal(destinationText(undefined), '');
});

test('tripDestination_tripToTheLinesEnd_isTheLinesDestination', () => {
  const line = { to: 'Zürich, Rehalp', stops: [{ name: 'Bellevue' }, { name: 'Kreuzplatz' }] };
  assert.equal(tripDestination(line, null), 'Rehalp');
  assert.equal(tripDestination(line, undefined), 'Rehalp');
});

test('tripDestination_tripEndingEarly_isItsLastStop', () => {
  const line = { to: 'Zürich, Rehalp', stops: [{ name: 'Bellevue' }, { name: 'Kreuzplatz' }, { name: 'Zürich, Burgwies' }] };
  assert.equal(tripDestination(line, 1), 'Kreuzplatz');
  assert.equal(tripDestination(line, 2), 'Burgwies');
  assert.equal(tripDestination(line, 9), 'Rehalp', 'a stop the line does not have falls back to the line');
});

test('badgeInk_lightLineColours_getDarkDigits', () => {
  assert.equal(badgeInk('#F6C828'), 'dark', 'line 13');
  assert.equal(badgeInk('#8BC036'), 'dark', 'line 8');
  for (const colour of ['#CE1F75', '#00923C', '#0093D0', '#CB0A25', '#8D1D2C', '#A0216E', '#322E71', '#70492C', '#BE8543', '#000000']) {
    assert.equal(badgeInk(colour), 'light', colour);
  }
  assert.throws(() => badgeInk('green'), /hex colour/);
});

test('destinationLayout_shortName_isOneLineOfDoubleWidth', () => {
  assert.deepEqual(destinationLayout('Rehalp'), { lines: ['Rehalp'], sx: 2, sy: 2, clipped: false });
});

test('destinationLayout_mediumName_isOneLineOfSingleWidth', () => {
  assert.deepEqual(destinationLayout('Wollishoferplatz'), { lines: ['Wollishoferplatz'], sx: 1, sy: 2, clipped: false });
});

test('destinationLayout_longName_breaksIntoTwoLines', () => {
  assert.deepEqual(destinationLayout('Bahnhof Enge/Bederstrasse').lines, ['Bahnhof Enge/', 'Bederstrasse']);
  assert.deepEqual(destinationLayout('Kalkbreite/Bhf. Wiedikon').lines, ['Kalkbreite/', 'Bhf. Wiedikon']);
  assert.deepEqual(destinationLayout('Bahnhof Altstetten Nord'), { lines: ['Bahnhof', 'Altstetten Nord'], sx: 1, sy: 1, clipped: false });
});

test('destinationLayout_nameWithoutRoom_isClippedNotDropped', () => {
  const layout = destinationLayout('Donaudampfschifffahrtsgesellschaft');
  assert.equal(layout.clipped, true);
  assert.deepEqual(layout.lines, ['Donaudampfschifffahrtsgesellschaft']);
});

test('displayCells_badge_isTheLineColourWithTheNumberInIt', () => {
  const cells = displayCells({ line: '11', colour: '#00923C', destination: 'Auzelg' });
  assert.equal(cells.length, cols * rows * 4);
  assert.deepEqual(cellAt(cells, 0, 0), [0, 0x92, 0x3c, 0], 'the field: the line colour, printed (alpha 0)');
  assert.deepEqual(cellAt(cells, badgeCols - 1, rows - 1), [0, 0x92, 0x3c, 0]);
  let white = 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < badgeCols; c++) if (cellAt(cells, c, r).slice(0, 3).join() === '255,255,255') white++;
  assert.ok(white > 30, `the number's cells are white (${white})`);
});

test('displayCells_lightLineColour_hasDarkDigits', () => {
  const cells = displayCells({ line: '13', colour: '#F6C828', destination: 'Albisgütli' });
  let dark = 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < badgeCols; c++) if (cellAt(cells, c, r)[0] < 40) dark++;
  assert.ok(dark > 30, `the number's cells are dark (${dark})`);
});

test('displayCells_destination_isAmberLedDotsRightOfTheBadge', () => {
  const cells = displayCells({ line: '4', colour: '#322E71', destination: 'Rehalp' });
  const lit = [];
  for (let r = 0; r < rows; r++) for (let c = badgeCols; c < cols; c++) if (cellAt(cells, c, r)[0] > 100) lit.push([c, r]);
  assert.ok(lit.length > 100, `the name is written (${lit.length} dots)`);
  for (const [c, r] of lit) assert.deepEqual(cellAt(cells, c, r), [...AMBER, 255], 'an LED dot (alpha 255)');
  assert.ok(Math.min(...lit.map(([c]) => c)) > badgeCols, 'a gap after the badge');
  assert.deepEqual(cellAt(cells, cols - 1, 0), [0, 0, 0, 255], 'an unlit LED cell is black');
});

test('displayCells_withoutDestination_showsTheNumberAlone', () => {
  const cells = displayCells({ line: '4', colour: '#322E71', destination: '' });
  assert.equal(litCells(cells, badgeCols, cols), 0);
});

test('displayCells_umlauts_areWrittenNotBoxed', () => {
  const dots = (destination) => litCells(displayCells({ line: '13', colour: '#F6C828', destination }), badgeCols, cols);
  assert.equal(dots('ü') - dots('u'), 2 * 2 * 2, 'ü is u with two dots (each 2 x 2 cells at double size)');
  assert.notEqual(dots('ä'), dots('☃'), 'not the hollow box of an unknown character');
});

test('createDisplayAtlas_sameDisplayTwice_isOneRow', () => {
  const atlas = createDisplayAtlas(4);
  const a = atlas.rowOf({ line: '11', colour: '#00923C', destination: 'Auzelg' });
  const b = atlas.rowOf({ line: '11', colour: '#00923C', destination: 'Rehalp' });
  assert.notEqual(a, b);
  assert.equal(atlas.rowOf({ line: '11', colour: '#00923C', destination: 'Auzelg' }), a);
  assert.equal(atlas.used, 2);
  assert.equal(atlas.width, cols);
  assert.equal(atlas.height, 4 * rows);
  assert.equal(atlas.data.length, cols * rows * 4 * 4);
});

test('createDisplayAtlas_newRow_bumpsTheVersionAndIsStoredBottomUp', () => {
  const atlas = createDisplayAtlas(4);
  const before = atlas.version;
  const row = atlas.rowOf({ line: '11', colour: '#00923C', destination: 'Auzelg' });
  assert.ok(atlas.version > before);
  const again = atlas.version;
  atlas.rowOf({ line: '11', colour: '#00923C', destination: 'Auzelg' });
  assert.equal(atlas.version, again, 'a known display uploads nothing');
  // the texture's v runs up: the display's top row is the slot's last data row
  const top = (row * rows + rows - 1) * cols * 4;
  assert.deepEqual([...atlas.data.subarray(top, top + 4)], [0, 0x92, 0x3c, 0]);
});

test('createDisplayAtlas_full_reusesTheFirstRowOfTheLine', () => {
  const atlas = createDisplayAtlas(2);
  const first = atlas.rowOf({ line: '11', colour: '#00923C', destination: 'Auzelg' });
  atlas.rowOf({ line: '4', colour: '#322E71', destination: 'Rehalp' });
  assert.equal(atlas.rowOf({ line: '11', colour: '#00923C', destination: 'Paradeplatz' }), first, 'the right number, another destination');
  assert.equal(atlas.rowOf({ line: '9', colour: '#322E71', destination: 'Heuried' }), 0, 'no row of the line: the first one');
  assert.equal(atlas.used, 2);
});

test('displayRect_fullAndBadge_areTheRowsWindowInTheAtlas', () => {
  assert.deepEqual(displayRect(0, 'full', 4), [0, 0, 1, 0.25]);
  assert.deepEqual(displayRect(3, 'full', 4), [0, 0.75, 1, 0.25]);
  assert.deepEqual(displayRect(1, 'badge', 4), [0, 0.25, badgeCols / cols, 0.25]);
});

test('timetableDestinations_all_fitTheirDisplayUnclipped', () => {
  const lines = new Map(data('tram-lines.json').lines.map((line) => [String(line.id), line]));
  const seen = new Set();
  for (const entry of data('tram-timetable.json').lines) {
    const line = lines.get(String(entry.id));
    for (const pattern of entry.patterns) seen.add(tripDestination(line, pattern.out ? null : pattern.stops[pattern.stops.length - 1]));
  }
  assert.ok(seen.size > 40, `the timetable names ${seen.size} destinations`);
  for (const name of seen) {
    assert.ok(!name.startsWith('Zürich'), name);
    assert.equal(destinationLayout(name).clipped, false, name);
  }
});
