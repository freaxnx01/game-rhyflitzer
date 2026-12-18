// #750: the two Sisseln LCD info boards -- where they stand, which way they face and what they show.
// node --test tests/infoboard.test.mjs
import fs from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INFO_BOARDS, BOARD, PAGES, boardYaw, pageIndex, pageLines, boardKey, pageColors, firstAdvent, inAdvent, adventWeek, pagesFor } from '../infoboard.js';

const D = new Date(2026, 11, 8, 20, 15, 30);   // Tuesday, local time -- inside Advent 2026
const SUMMER = new Date(2026, 6, 1, 20, 15, 30);   // outside Advent: the four everyday pages

test('pageIndex_EverySixSeconds_NextPageAndWraps', () => {
  assert.equal(pageIndex(0, SUMMER), 0);
  assert.equal(pageIndex(5.99, SUMMER), 0);
  assert.equal(pageIndex(6, SUMMER), 1);
  assert.equal(pageIndex(6 * PAGES.length, SUMMER), 0);
});

// #2126: the Advent page runs from the first Sunday of Advent -- the 4th Sunday before 25 December -- to 24 December
test('firstAdvent_FourthSundayBeforeChristmas_ThreeYears', () => {
  assert.deepEqual(firstAdvent(2026), new Date(2026, 10, 29));
  assert.deepEqual(firstAdvent(2027), new Date(2027, 10, 28));
  assert.deepEqual(firstAdvent(2028), new Date(2028, 11, 3));
});

test('inAdvent_FromFirstAdventThroughChristmasEve', () => {
  assert.equal(inAdvent(new Date(2026, 10, 29, 0, 0)), true);
  assert.equal(inAdvent(new Date(2026, 11, 24, 23, 0)), true);
  assert.equal(inAdvent(new Date(2026, 11, 25, 0, 1)), false);
  assert.equal(inAdvent(new Date(2026, 10, 28)), false);
  assert.equal(inAdvent(new Date(2027, 0, 3)), false);
});

test('adventWeek_OneToFourInsideZeroOutside', () => {
  assert.equal(adventWeek(new Date(2026, 10, 29)), 1);
  assert.equal(adventWeek(new Date(2026, 11, 5, 23, 59)), 1);
  assert.equal(adventWeek(new Date(2026, 11, 6)), 2);
  assert.equal(adventWeek(new Date(2026, 11, 20)), 4);
  assert.equal(adventWeek(new Date(2026, 11, 24, 23, 0)), 4);
  assert.equal(adventWeek(new Date(2026, 6, 1)), 0);
});

test('pagesFor_AdventPageAppendedOnlyInAdvent', () => {
  const advent = pagesFor(new Date(2026, 11, 18));
  assert.equal(advent.length, 5);
  assert.equal(advent[4].kind, 'advent');
  assert.deepEqual(advent.slice(0, 4), PAGES);
  assert.equal(pagesFor(SUMMER).length, 4);
});

test('pageIndex_AdventPageOnlyReachedInAdvent', () => {
  assert.equal(pageIndex(4 * 6 + 0.1, new Date(2026, 11, 18)), 4);
  assert.equal(pageIndex(4 * 6 + 0.1, SUMMER), 0);
});

test('pageLines_AdventPage_DrawnByTheArtModule', () => {
  assert.deepEqual(pageLines(4, new Date(2026, 11, 18)), []);
});

test('pageLines_ClockPage_SwissWeekdayDateAndTime', () => {
  assert.deepEqual(pageLines(1, D), ['Di 08.12.2026', '20:15']);
  assert.deepEqual(pageLines(1, new Date(2027, 0, 1, 0, 5)), ['Fr 01.01.2027', '00:05']);
});

test('pageLines_TextPages_ExactCopy', () => {
  assert.deepEqual(pageLines(0, D), ['Willkommen', 'in Sisseln']);
  assert.deepEqual(pageLines(2, D), ['Gemeinde Sisseln', 'www.sisseln.ch']);
  assert.deepEqual(pageLines(3, D), ['Vorsicht', 'Schulweg']);
});

test('boardKey_StaticWithinPageClockPerMinute', () => {
  assert.equal(boardKey(0, D), '5:0');
  assert.equal(boardKey(0, new Date(2026, 11, 8, 21, 0)), '5:0');
  assert.equal(boardKey(1, D), '5:1:20:15');
  assert.notEqual(boardKey(1, D), boardKey(1, new Date(2026, 11, 8, 20, 16)));
});

// the page count is in the key, so a board redraws the moment the Advent page appears or goes
test('boardKey_PageCountInTheKey_RedrawsWhenAdventComesAndGoes', () => {
  assert.notEqual(boardKey(0, new Date(2026, 11, 18)), boardKey(0, new Date(2026, 11, 26)));
});

test('boardYaw_FaceTurnsAgainstApproach_BothBoards', () => {
  for (const b of INFO_BOARDS) {
    const y = boardYaw(b);
    assert.ok(Math.abs(Math.sin(y) + b.approach[0]) < 1e-9 && Math.abs(Math.cos(y) + b.approach[1]) < 1e-9, b.id);
  }
});

test('pageColors_ClockWhiteOthersAmberAdventWarm', () => {
  assert.deepEqual(pageColors('clock'), { bg: '#050607', fg: '#f2f2f2' });
  assert.deepEqual(pageColors('welcome'), { bg: '#050607', fg: '#ffb000' });
  assert.deepEqual(pageColors('notice'), { bg: '#050607', fg: '#ffb000' });
  assert.deepEqual(pageColors('advent'), { bg: '#7a1f1f', fg: '#ffe7a3' });
});

test('BOARD_HousingAndPageTiming', () => {
  assert.deepEqual(BOARD, { w: 2.0, h: 1.2, y: 2.4, depth: 0.15, posts: 0.8, tex: { w: 512, h: 256 }, page: 6 });
  assert.deepEqual(INFO_BOARDS.map((b) => b.id), ['west', 'east']);
});

// data guard: both feet stand right of the Hauptstrasse, 1.0-1.5 m off the asphalt (spec A1, A2). A world rebuild
// that moves the road fails this instead of leaving a board in a field.
const WORLD = new URL('../data/world_hochrhein.json', import.meta.url);
test('INFO_BOARDS_StandRightOfTheHauptstrasse_InTheWorldFile', { skip: !fs.existsSync(WORLD) && 'run pipeline/osm.py build first' }, () => {
  const W = JSON.parse(fs.readFileSync(WORLD, 'utf8'));
  const segDist = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz; const t = L2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2)) : 0; return { d: Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz), p: [a[0] + t * dx, a[1] + t * dz] }; };
  const nearest = (x, z) => { let m = { d: Infinity, edge: Infinity, r: null, p: null }; for (const r of W.roads) for (let i = 0; i < r.pts.length - 1; i++) { const s = segDist(x, z, r.pts[i], r.pts[i + 1]); if (s.d - r.w / 2 < m.edge) m = { d: s.d, edge: s.d - r.w / 2, r, p: s.p }; } return m; };
  for (const b of INFO_BOARDS) {
    const foot = nearest(b.x, b.z);
    assert.equal(foot.r.n, 'Hauptstrasse', b.id);
    assert.ok(foot.edge >= 1.0 && foot.edge <= 1.5, `${b.id}: edge distance ${foot.edge}`);
    // right of travel: n = (-approach.z, approach.x)
    const side = (b.x - foot.p[0]) * -b.approach[1] + (b.z - foot.p[1]) * b.approach[0];
    assert.ok(side > 0, `${b.id}: ${side} m left of travel`);
  }
});
