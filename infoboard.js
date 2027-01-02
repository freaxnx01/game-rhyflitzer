// #750: the two LCD info boards at the Sisseln village entrance and exit -- where they stand, which way they face and
// what they show. Pure: no DOM, no three.js. Feet measured from data/world_hochrhein.json
// (spec docs/superpowers/specs/2026-12-08-sisseln-lcd-info-boards-design.md).
const unit = ([x, z]) => { const l = Math.hypot(x, z); return [x / l, z / l]; };

// #2126: the feet the maintainer measured on 2026-12-18 (WGS84 -> LV95 -> game frame). The measured spot wins; the
// builder only pushes a board straight off the road where the plinth or the screen would otherwise reach the asphalt.
export const INFO_BOARDS = [
  // west: village entrance, the traffic coming off the Smile-Kreisel
  { id: 'west', x: 1343.0, z: -146.6, approach: unit([0.99870, -0.05088]) },
  // east: village exit towards Kaisten, the traffic coming from the east; near the high-rise Bodenackerstrasse 6
  { id: 'east', x: 2058.1, z: -310.6, approach: unit([-0.99693, 0.07836]) },
];

// #2126: the stele from the maintainer's video -- a tall flat slab on a low concrete plinth
export const STELE = {
  h: 2.9, w: 1.2, d: 0.3,   // m: slab height, width and depth
  plinthH: 0.15,            // m: the concrete plinth under it
  plinthPad: 0.08,          // m: the plinth stands out this far past the slab on every side
};

// #2126: the LED screen hangs on the slab's upper half like a flag and sticks out past the road-side edge
export const SCREEN = {
  w: 1.5, h: 1.0, d: 0.12,  // m: panel size
  topDrop: 0.4,             // m: its top edge sits this far below the top of the slab
  overhang: 0.75,           // m: it reaches this far past the slab edge on the road side
};

export const BOARD = {
  tex: { w: 480, h: 320 },   // px: the shared LED face canvas, in the screen's 3:2
  page: 6,                   // s: one page stays this long
};

// the board group's rotation.y: local +z (the LED face) points against the approach, at the oncoming cars
export const boardYaw = (board) => Math.atan2(-board.approach[0], -board.approach[1]);

// #2126: how far the plinth and the screen stay off the asphalt. The screen may hang over the road's margin, the
// plinth may not.
export const CLEAR = { plinth: 0.5, screen: 0.3 };

const plinthReach = STELE.w / 2 + STELE.plinthPad;          // m: the plinth's half width, across the stele
const screenReach = STELE.w / 2 + SCREEN.overhang;          // m: how far the screen's outer edge is from the stele's centre

/**
 * Where a board really stands and which way its screen hangs, given the nearest road centreline point
 * `road` = `{ x, z, halfWidth }`. The screen goes to the side nearer the road, and the whole stele is pushed
 * straight away from the road until the plinth and the screen keep their clearance from the asphalt.
 * @returns {{ foot: {x, z}, yaw: number, screenSide: -1|1, shift: number, screenEnd: {x, z} }}
 */
export function placeBoard(board, road) {
  const yaw = boardYaw(board);
  const toWorld = (lx, lz) => ({ x: Math.cos(yaw) * lx + Math.sin(yaw) * lz, z: -Math.sin(yaw) * lx + Math.cos(yaw) * lz });
  const away = Math.hypot(board.x - road.x, board.z - road.z) || 1;
  const ux = (board.x - road.x) / away, uz = (board.z - road.z) / away;      // unit, from the road to the board
  const towardsRoad = (lx, lz) => { const w = toWorld(lx, lz); return -(w.x * ux + w.z * uz); };

  const screenSide = towardsRoad(1, 0) > 0 ? 1 : -1;
  const screenEdge = towardsRoad(screenSide * screenReach, STELE.d / 2 + SCREEN.d);
  const plinthEdge = Math.max(...[-1, 1].flatMap((sx) => [-1, 1].map((sz) =>
    towardsRoad(sx * plinthReach, sz * (STELE.d / 2 + STELE.plinthPad)))));

  const shift = Math.max(0,
    road.halfWidth + CLEAR.screen - (away - screenEdge),
    road.halfWidth + CLEAR.plinth - (away - plinthEdge));
  const foot = { x: board.x + ux * shift, z: board.z + uz * shift };
  const end = toWorld(screenSide * screenReach, STELE.d / 2 + SCREEN.d);
  return { foot, yaw, screenSide, shift, screenEnd: { x: foot.x + end.x, z: foot.z + end.z } };
}

export const PAGES = [
  { kind: 'welcome', lines: ['Willkommen', 'in Sisseln'] },
  { kind: 'clock' },                                        // filled from the date, see pageLines
  { kind: 'notice', lines: ['Gemeinde Sisseln', 'www.sisseln.ch'] },
  { kind: 'notice', lines: ['Vorsicht', 'Schulweg'] },
];

const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const pad = (n) => String(n).padStart(2, '0');
const clockTime = (date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`;
// by hand from the local-time getters, so the text never depends on the runner's ICU data
const clockDate = (date) => `${WEEKDAYS[date.getDay()]} ${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}`;

// #2126: the Advent page. Local-time getters only, as clockDate does -- it is the player's device date that decides.
const DAY = 86400000;
const midnight = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

// the first Sunday of Advent: the 4th Sunday before Christmas Day, so the last Sunday strictly before 25 December minus 3 weeks
export function firstAdvent(year) {
  const christmas = new Date(year, 11, 25);
  const backToSunday = christmas.getDay() === 0 ? 7 : christmas.getDay();
  return new Date(year, 11, 25 - backToSunday - 21);
}

export const inAdvent = (date) => date >= firstAdvent(date.getFullYear()) && date < new Date(date.getFullYear(), 11, 25);

// 1-4 inside Advent, 0 outside. Counted in whole days, so an hour of the day never moves the week.
export function adventWeek(date) {
  if (!inAdvent(date)) return 0;
  const days = Math.round((midnight(date) - firstAdvent(date.getFullYear())) / DAY);
  return Math.floor(days / 7) + 1;
}

const ADVENT_PAGE = { kind: 'advent' };
// #2129: the page a child writes at the SisselnOS box -- first in the rotation until reset, on both boards at once
const CUSTOM_PAGE = { kind: 'custom' };
// #2753: the child's pixel art as its own rotation page, right after the text page; each of the two is optional
const ART_PAGE = { kind: 'art' };
export const pagesFor = (date, custom = null) => {
  const base = inAdvent(date) ? [...PAGES, ADVENT_PAGE] : PAGES;
  if (!custom) return base;
  return [...(custom.lines?.length ? [CUSTOM_PAGE] : []), ...(custom.art ? [ART_PAGE] : []), ...base];
};

export const pageIndex = (t, date, custom = null, cfg = BOARD) => pageAt(t, date, custom, cfg).index;

export function pageLines(index, date, custom = null) {
  const page = pagesFor(date, custom)[index];
  if (page.kind === 'clock') return [clockDate(date), clockTime(date)];
  if (page.kind === 'advent') return [];                  // drawn by infoboardart.js, not written as lines
  if (page.kind === 'art') return [];                     // drawn by infoboardled.js, not written as lines
  if (page.kind === 'custom') return custom.scroll ? [custom.lines.filter(Boolean).join(SCROLL.gap)] : custom.lines;
  return page.lines;
}

// what the canvas depends on: the page count and the page, plus the minute while the clock page shows -- so it
// redraws on a page change, once a minute, and the day the Advent page joins or leaves the rotation; with a custom
// page, its lines and colour are in the key too, so a new text redraws once and nothing redraws per frame.
// #2753: while a scrolling page shows, the 1/20 s step is in the key (a redraw 20 times a second, only then); the
// art page carries a hash of its grid.
export function boardKey(index, date, custom = null, local = 0) {
  const pages = pagesFor(date, custom);
  const head = `${pages.length}:${index}`;
  const page = pages[index];
  if (page.kind === 'clock') return `${head}:${clockTime(date)}`;
  if (page.kind === 'custom') {
    const step = custom?.scroll ? Math.floor(local * SCROLL.stepsPerSecond) : 0;
    return `${head}:${custom.lines.join('|')}:${custom.color}:${step}`;
  }
  if (page.kind === 'art') return `${head}:${artHash(custom?.art)}`;
  return head;
}

const artHash = (art) => {
  let h = 0;
  for (const ch of (art ?? []).join('')) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return h;
};

// #2753: Laufschrift -- the joined text runs right to left over the face in whole LED-cell steps
export const SCROLL = { cell: 6, stepsPerSecond: 20, gap: '  +++  ' };
// one full pass: the text width plus the face width, at cell * stepsPerSecond = 120 px/s
export const scrollPassSeconds = (textWidth, faceWidth) => (textWidth + faceWidth) / (SCROLL.cell * SCROLL.stepsPerSecond);

// every page's duration in seconds: one full pass for a scrolling text page whose width is already measured,
// BOARD.page for everything else (a scrolling page before its first draw included)
export function pageDurations(date, custom = null, cfg = BOARD) {
  return pagesFor(date, custom).map((p) =>
    p.kind === 'custom' && custom?.scroll && custom?.scrollW ? scrollPassSeconds(custom.scrollW, cfg.tex.w) : cfg.page);
}

// the page showing at t, and how far into it: { index, local } with local in seconds
export function pageAt(t, date, custom = null, cfg = BOARD) {
  const durations = pageDurations(date, custom, cfg);
  const total = durations.reduce((a, b) => a + b, 0);
  let u = ((t % total) + total) % total;
  for (let i = 0; i < durations.length; i++) {
    if (u < durations[i]) return { index: i, local: u };
    u -= durations[i];
  }
  return { index: durations.length - 1, local: 0 };
}

// #2129: the four LED colours the SisselnOS app offers for a custom page
export const LED_COLORS = [
  { id: 'amber', hex: '#ffb000' },
  { id: 'green', hex: '#39ff6a' },
  { id: 'red', hex: '#ff3b30' },
  { id: 'cyan', hex: '#4fd8ff' },
];

// the fifth choice next to the four: every letter, emoji and art dot draws its own colour from LED_COLORS, picked by
// the seed Senden rolls (infoboardled.js letterColour)
export const RANDOM_COLOR = 'random';

export const pageColors = (kind, custom = null) => {
  if (kind === 'advent') return { bg: '#7a1f1f', fg: '#ffe7a3' };   // warm and lit, unlike the dark LCD pages
  if ((kind === 'custom' || kind === 'art') && custom?.color === RANDOM_COLOR)
    return { bg: '#050607', fg: LED_COLORS[0].hex, palette: LED_COLORS.map((c) => c.hex), seed: custom.seed ?? 0 };
  if (kind === 'custom' || kind === 'art') return { bg: '#050607', fg: custom?.color ?? LED_COLORS[0].hex };
  return { bg: '#050607', fg: kind === 'clock' ? '#f2f2f2' : '#ffb000' };
};
