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
export const pagesFor = (date) => inAdvent(date) ? [...PAGES, ADVENT_PAGE] : PAGES;

export const pageIndex = (t, date, cfg = BOARD) => Math.floor(t / cfg.page) % pagesFor(date).length;

export function pageLines(index, date) {
  const page = pagesFor(date)[index];
  if (page.kind === 'clock') return [clockDate(date), clockTime(date)];
  if (page.kind === 'advent') return [];                  // drawn by infoboardart.js, not written as lines
  return page.lines;
}

// what the canvas depends on: the page count and the page, plus the minute while the clock page shows -- so it
// redraws on a page change, once a minute, and the day the Advent page joins or leaves the rotation
export function boardKey(index, date) {
  const pages = pagesFor(date);
  const head = `${pages.length}:${index}`;
  return pages[index].kind === 'clock' ? `${head}:${clockTime(date)}` : head;
}

export const pageColors = (kind) => {
  if (kind === 'advent') return { bg: '#7a1f1f', fg: '#ffe7a3' };   // warm and lit, unlike the dark LCD pages
  return { bg: '#050607', fg: kind === 'clock' ? '#f2f2f2' : '#ffb000' };
};
