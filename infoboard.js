// #750: the two LCD info boards at the Sisseln village entrance and exit -- where they stand, which way they face and
// what they show. Pure: no DOM, no three.js. Feet measured from data/world_hochrhein.json
// (spec docs/superpowers/specs/2026-12-08-sisseln-lcd-info-boards-design.md).
const unit = ([x, z]) => { const l = Math.hypot(x, z); return [x / l, z / l]; };

export const INFO_BOARDS = [
  // west: village entrance, the traffic coming off the Smile-Kreisel; foot 1.2 m right of the asphalt
  { id: 'west', x: 1367.05, z: -147.46, approach: unit([0.99870, -0.05088]) },
  // east: village exit towards Kaisten, the traffic coming from the east; 40 m past the Lerchenweg junction
  { id: 'east', x: 2056.73, z: -306.92, approach: unit([-0.99693, 0.07836]) },
];

export const BOARD = {
  w: 2.0, h: 1.2,        // m: housing size
  y: 2.4,                // m: centre height above the ground
  depth: 0.15,           // m: housing depth
  posts: 0.8,            // m: each post this far from the centre
  tex: { w: 512, h: 256 },   // px: the shared LED face canvas
  page: 6,               // s: one page stays this long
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

export const pageIndex = (t, cfg = BOARD) => Math.floor(t / cfg.page) % PAGES.length;

export function pageLines(index, date) {
  const page = PAGES[index];
  if (page.kind === 'clock') return [clockDate(date), clockTime(date)];
  return page.lines;
}

// what the canvas depends on: the page, plus the minute while the clock page shows -- so it redraws on a page change
// and once a minute, never per frame
export const boardKey = (index, date) => PAGES[index].kind === 'clock' ? `${index}:${clockTime(date)}` : `${index}`;

export const pageColors = (kind) => ({ bg: '#050607', fg: kind === 'clock' ? '#f2f2f2' : '#ffb000' });
