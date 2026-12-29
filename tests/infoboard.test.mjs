// #750: the two Sisseln LCD info boards -- where they stand, which way they face and what they show.
// node --test tests/infoboard.test.mjs
import fs from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INFO_BOARDS, BOARD, STELE, SCREEN, CLEAR, PAGES, LED_COLORS, SCROLL, scrollPassSeconds, pageDurations, pageAt, boardYaw, pageIndex, pageLines, boardKey, pageColors, RANDOM_COLOR, firstAdvent, inAdvent, adventWeek, pagesFor, placeBoard } from '../infoboard.js';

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

test('BOARD_ScreenCanvasAndPageTiming', () => {
  assert.deepEqual(BOARD, { tex: { w: 480, h: 320 }, page: 6 });
  assert.deepEqual(INFO_BOARDS.map((b) => b.id), ['west', 'east']);
});

// #2126: the stele from the maintainer's video -- 2.9 m tall, 1.2 m wide, 0.3 m deep, on a low plinth, with the
// 1.5 x 1.0 m screen hanging on its upper half and sticking out half its width past the road-side edge
test('STELE_AND_SCREEN_MatchTheRealBoard', () => {
  assert.deepEqual(STELE, { h: 2.9, w: 1.2, d: 0.3, plinthH: 0.15, plinthPad: 0.08 });
  assert.deepEqual(SCREEN, { w: 1.5, h: 1.0, d: 0.12, topDrop: 0.4, overhang: 0.75 });
  assert.ok(SCREEN.topDrop + SCREEN.h < STELE.h / 2 + STELE.h / 2, 'the screen fits on the slab');
  assert.equal(BOARD.tex.w / BOARD.tex.h, SCREEN.w / SCREEN.h, 'the LED canvas has the screen aspect');
});

// #2126: the maintainer measured both boards on 2026-12-18 (WGS84 -> LV95 -> game frame); the measured spot wins
const MEASURED = { west: { x: 1343.0, z: -146.6 }, east: { x: 2058.1, z: -310.6 } };
// #2129: the custom page from the SisselnOS "Infotafel" app -- a child's text rides first in the rotation until
// it is reset, on both boards at once, in one of the four LED colours
const CUSTOM = { lines: ['Klasse 4', 'war hier!'], color: '#39ff6a' };

test('pagesFor_CustomPage_FirstInTheRotation', () => {
  const pages = pagesFor(SUMMER, CUSTOM);
  assert.equal(pages.length, PAGES.length + 1);
  assert.equal(pages[0].kind, 'custom');
  assert.deepEqual(pages.slice(1), PAGES);
  assert.equal(pagesFor(SUMMER).length, PAGES.length);   // no custom: exactly as before
});

test('pageLines_CustomPage_ExactCopy', () => {
  assert.deepEqual(pageLines(0, SUMMER, CUSTOM), CUSTOM.lines);
  assert.deepEqual(pageLines(1, SUMMER, CUSTOM), pageLines(0, SUMMER));   // the base pages shift by one
});

test('pageIndex_CustomPage_StartsAtZeroAndWraps', () => {
  assert.equal(pageIndex(0, SUMMER, CUSTOM), 0);
  assert.equal(pageIndex(BOARD.page - 0.01, SUMMER, CUSTOM), 0);
  assert.equal(pageIndex(BOARD.page * (PAGES.length + 1), SUMMER, CUSTOM), 0);   // wraps after every page
  assert.equal(pageIndex(0, SUMMER), 0);   // no custom: unchanged
});

test('boardKey_CustomPage_DiffersForTextAndColour_EqualForEqualInput', () => {
  assert.equal(boardKey(0, SUMMER, CUSTOM), boardKey(0, SUMMER, { ...CUSTOM }));
  assert.notEqual(boardKey(0, SUMMER, CUSTOM), boardKey(0, SUMMER, { ...CUSTOM, lines: ['Klasse 5', 'war hier!'] }));
  assert.notEqual(boardKey(0, SUMMER, CUSTOM), boardKey(0, SUMMER, { ...CUSTOM, color: '#ffb000' }));
  assert.notEqual(boardKey(0, SUMMER, CUSTOM), boardKey(1, SUMMER, CUSTOM));
  assert.notEqual(boardKey(0, SUMMER, CUSTOM), boardKey(0, SUMMER));   // with and without a custom page differ
  assert.equal(boardKey(0, D), '5:0');   // no custom: the existing keys are unchanged
});

test('pageColors_CustomPage_OwnColour', () => {
  assert.deepEqual(pageColors('custom', CUSTOM), { bg: '#050607', fg: '#39ff6a' });
  assert.deepEqual(pageColors('welcome', CUSTOM), { bg: '#050607', fg: '#ffb000' });   // other kinds ignore it
  assert.deepEqual(pageColors('clock'), { bg: '#050607', fg: '#f2f2f2' });   // no custom: unchanged
});

// #2129: the four LED colours the app offers, with the amber the municipal pages use first
test('LED_COLORS_FourColours_AmberFirst', () => {
  assert.deepEqual(LED_COLORS.map((c) => c.id), ['amber', 'green', 'red', 'cyan']);
  assert.equal(LED_COLORS[0].hex, '#ffb000');
});

// #2753: a child's pixel art rides the rotation as its own page right after the text page, and Laufschrift turns
// the text page into one full right-to-left pass. Art: 16 strings of 24 characters, `#` lit and `.` dark.
const artGrid = (lit) => Array.from({ length: 16 }, (_, r) =>
  Array.from({ length: 24 }, (_, c) => (lit(r, c) ? '#' : '.')).join(''));
const ART = artGrid((r, c) => r < 2 && c < 2);   // two lit cells, the browser test paints these too
const CUSTOM_ART = { lines: ['Klasse 4'], color: '#ffb000', art: ART };
const SCROLL_CUSTOM = { ...CUSTOM, scroll: true };
const SCROLL_PASS = (1000 + 480) / 120;          // s: a 1000 px line over the 480 px face at 120 px/s

test('SCROLL_CellStepsAndGap', () => {
  assert.deepEqual(SCROLL, { cell: 6, stepsPerSecond: 20, gap: '  +++  ' });
});

test('scrollPassSeconds_TextPlusFaceAt120PixelsPerSecond', () => {
  assert.ok(Math.abs(scrollPassSeconds(1000, 480) - SCROLL_PASS) < 1e-9, `${scrollPassSeconds(1000, 480)}`);
});

test('pagesFor_CustomTextAndArt_TwoLeadingPages', () => {
  const pages = pagesFor(SUMMER, CUSTOM_ART);
  assert.equal(pages.length, PAGES.length + 2);
  assert.equal(pages[0].kind, 'custom');
  assert.equal(pages[1].kind, 'art');
  assert.deepEqual(pages.slice(2), PAGES);
});

test('pagesFor_ArtOnly_OneLeadingArtPage', () => {
  const pages = pagesFor(SUMMER, { lines: [], color: '#ffb000', art: ART });
  assert.equal(pages.length, PAGES.length + 1);
  assert.equal(pages[0].kind, 'art');
  assert.deepEqual(pages.slice(1), PAGES);
});

test('pagesFor_PlainCustom_UnchangedFromBefore', () => {
  const pages = pagesFor(SUMMER, { lines: CUSTOM.lines, color: CUSTOM.color });
  assert.equal(pages.length, PAGES.length + 1);
  assert.equal(pages[0].kind, 'custom');
  assert.equal(pages[1].kind, 'welcome');
});

test('pageDurations_ScrollingPage_OnePassLong', () => {
  const durations = pageDurations(SUMMER, { ...CUSTOM, scroll: true, scrollW: 1000 });
  assert.equal(durations.length, PAGES.length + 1);
  assert.ok(Math.abs(durations[0] - SCROLL_PASS) < 1e-9, `${durations[0]}`);
  assert.deepEqual(durations.slice(1), PAGES.map(() => BOARD.page));
});

// before the first draw nothing is measured: the scrolling page lasts BOARD.page like every other page
test('pageDurations_UnknownScrollWidth_SixSecondPage', () => {
  assert.deepEqual(pageDurations(SUMMER, SCROLL_CUSTOM), Array(PAGES.length + 1).fill(BOARD.page));
});

test('pageAt_AfterScrollPass_NextPage', () => {
  const custom = { ...CUSTOM, scroll: true, scrollW: 1000 };
  assert.deepEqual(pageAt(0, SUMMER, custom), { index: 0, local: 0 });
  const next = pageAt(SCROLL_PASS + 0.1, SUMMER, custom);
  assert.equal(next.index, 1);
  assert.ok(Math.abs(next.local - 0.1) < 1e-9, `${next.local}`);
  assert.deepEqual(pageAt(0, SUMMER, CUSTOM), { index: 0, local: 0 });   // plain custom: unchanged
});

// pageIndex stays the wrapper it always was: the fixed 6-second case is pageAt's index
test('pageIndex_PageAtWrapper_InStepWithPagesFor', () => {
  assert.equal(pageIndex(6.1, SUMMER, CUSTOM), pageAt(6.1, SUMMER, CUSTOM).index);
  assert.equal(pageIndex(BOARD.page * (PAGES.length + 1), SUMMER, CUSTOM), 0);
});

test('pageLines_Scroll_JoinsLinesWithGap', () => {
  assert.deepEqual(pageLines(0, SUMMER, SCROLL_CUSTOM), ['Klasse 4  +++  war hier!']);
  // an empty middle line is skipped: only the filled ones join
  assert.deepEqual(pageLines(0, SUMMER, { lines: ['Klasse 4', '', 'war hier!'], color: '#39ff6a', scroll: true }),
    ['Klasse 4  +++  war hier!']);
});

test('pageLines_ArtPage_DrawnByTheLedModule', () => {
  assert.deepEqual(pageLines(1, SUMMER, CUSTOM_ART), []);
});

test('boardKey_ScrollingPage_ChangesEveryStepOnly', () => {
  const k = (local) => boardKey(0, SUMMER, SCROLL_CUSTOM, local);
  assert.equal(k(0.04), k(0.049), 'the same 1/20 s step');
  assert.equal(k(0), k(0.0499));
  assert.notEqual(k(0.0499), k(0.05), 'the next step redraws');
});

test('boardKey_NonScrollingPage_StaticBetweenFrames', () => {
  assert.equal(boardKey(0, D, null, 0.1), boardKey(0, D, null, 5.9));
  assert.equal(boardKey(0, SUMMER, CUSTOM, 0.1), boardKey(0, SUMMER, CUSTOM, 5.9));
});

test('boardKey_ArtPage_KeyFollowsTheArt', () => {
  const other = { ...CUSTOM_ART, art: artGrid((r, c) => r < 2 && c < 3) };
  assert.equal(boardKey(1, SUMMER, CUSTOM_ART), boardKey(1, SUMMER, { lines: ['Klasse 4'], color: '#ffb000', art: ART }));
  assert.notEqual(boardKey(1, SUMMER, CUSTOM_ART), boardKey(1, SUMMER, other));
});

test('pageColors_ArtPage_OwnColour', () => {
  assert.deepEqual(pageColors('art', CUSTOM_ART), { bg: '#050607', fg: '#ffb000' });
  assert.deepEqual(pageColors('art', null), { bg: '#050607', fg: LED_COLORS[0].hex });
});


test('INFO_BOARDS_StandAtTheMaintainerMeasurements_2026_12_18', () => {
  for (const b of INFO_BOARDS) {
    const m = MEASURED[b.id];
    assert.ok(Math.hypot(b.x - m.x, b.z - m.z) <= 1.0, `${b.id}: ${Math.hypot(b.x - m.x, b.z - m.z)} m off`);
  }
});

// #2126: the screen hangs on the side nearer the road, and a board too close to the asphalt is pushed straight off it
const SOUTH_ROAD = { x: 0, z: -5, halfWidth: 3.75 };   // a board at the origin driving +x, the asphalt 1.25 m to its -z
const AT_ORIGIN = { id: 'probe', x: 0, z: 0, approach: [1, 0] };
const toRoad = (p, road) => Math.hypot(p.x - road.x, p.z - road.z);

test('placeBoard_ScreenHangsOnTheRoadSide', () => {
  const placed = placeBoard(AT_ORIGIN, SOUTH_ROAD);
  assert.equal(placed.screenSide, -1);
  assert.ok(toRoad(placed.screenEnd, SOUTH_ROAD) < toRoad(placed.foot, SOUTH_ROAD), 'the screen end reaches towards the road');
});

test('placeBoard_PushedOffTheAsphaltUntilTheScreenEdgeClears', () => {
  const placed = placeBoard(AT_ORIGIN, SOUTH_ROAD);
  // the screen reaches 1.35 m past the stele centre: 5 - 1.35 = 3.65 m from the centreline, 0.4 m short of 3.75 + 0.3
  assert.ok(Math.abs(placed.shift - 0.4) < 1e-9, `shift ${placed.shift}`);
  assert.ok(Math.abs(placed.foot.x) < 1e-9 && Math.abs(placed.foot.z - 0.4) < 1e-9, JSON.stringify(placed.foot));
  assert.ok(toRoad(placed.screenEnd, SOUTH_ROAD) - SOUTH_ROAD.halfWidth >= CLEAR.screen - 1e-9);
});

test('placeBoard_FarFromTheRoad_StaysAtTheMeasuredSpot', () => {
  const placed = placeBoard(AT_ORIGIN, { x: 0, z: -20, halfWidth: 3.75 });
  assert.equal(placed.shift, 0);
  assert.deepEqual(placed.foot, { x: 0, z: 0 });
});

// data guard: both measured feet stand right of the Hauptstrasse and beside its asphalt. A world rebuild that moves
// the road fails this instead of leaving a board in a field. #2126 replaced the #750 "1.0-1.5 m off the asphalt"
// placement rule: the feet are now measured from reality, and the builder keeps the clearance (tests/test_info_boards.py).
const WORLD = new URL('../data/world_hochrhein.json', import.meta.url);
test('INFO_BOARDS_StandRightOfTheHauptstrasse_InTheWorldFile', { skip: !fs.existsSync(WORLD) && 'run pipeline/osm.py build first' }, () => {
  const W = JSON.parse(fs.readFileSync(WORLD, 'utf8'));
  const segDist = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz; const t = L2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2)) : 0; return { d: Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz), p: [a[0] + t * dx, a[1] + t * dz] }; };
  const nearest = (x, z) => { let m = { d: Infinity, edge: Infinity, r: null, p: null }; for (const r of W.roads) for (let i = 0; i < r.pts.length - 1; i++) { const s = segDist(x, z, r.pts[i], r.pts[i + 1]); if (s.d - r.w / 2 < m.edge) m = { d: s.d, edge: s.d - r.w / 2, r, p: s.p }; } return m; };
  for (const b of INFO_BOARDS) {
    const foot = nearest(b.x, b.z);
    assert.equal(foot.r.n, 'Hauptstrasse', b.id);
    assert.ok(foot.edge > 0 && foot.edge <= 6.0, `${b.id}: edge distance ${foot.edge}`);
    // right of travel: n = (-approach.z, approach.x)
    const side = (b.x - foot.p[0]) * -b.approach[1] + (b.z - foot.p[1]) * b.approach[0];
    assert.ok(side > 0, `${b.id}: ${side} m left of travel`);

    // #2126: after the clearance push both the plinth and the screen are off the asphalt, and the board has not
    // wandered more than a metre from the spot the maintainer measured
    const placed = placeBoard(b, { x: foot.p[0], z: foot.p[1], halfWidth: foot.r.w / 2 });
    const screenEdge = nearest(placed.screenEnd.x, placed.screenEnd.z).edge;
    assert.ok(screenEdge >= CLEAR.screen - 1e-9, `${b.id}: screen edge ${screenEdge} m off the asphalt`);
    assert.ok(nearest(placed.foot.x, placed.foot.z).edge - (STELE.w / 2 + STELE.plinthPad) >= CLEAR.plinth - 1e-9, b.id);
    assert.ok(Math.hypot(placed.foot.x - b.x, placed.foot.z - b.z) <= 1.0, `${b.id}: pushed ${placed.shift} m`);
  }
});

test('pageColors_RandomCustom_PaletteOfTheFourLedColoursAndTheSeed', () => {
  const c = pageColors('custom', { color: RANDOM_COLOR, seed: 7 });
  assert.deepEqual(c.palette, LED_COLORS.map((l) => l.hex));
  assert.equal(c.seed, 7);
  assert.equal(c.bg, '#050607');
  assert.deepEqual(pageColors('art', { color: RANDOM_COLOR, seed: 7 }), c);
  assert.deepEqual(pageColors('custom', { color: '#39ff6a' }), { bg: '#050607', fg: '#39ff6a' });   // the four plain ones unchanged
});
