// PoC Zürich (#2685): the trams' clock -- Zürich wall time by default, `?t=HH:MM` starts there and runs on in real
// time (parsePatime's own `?patime=HH:MM` format, reused here under a different query key). Deterministic: the same
// (search, wallMs) pair always starts the same way.
import { zurichSeconds, parsePatime } from '../../../postauto.js';

const DAY = 86400;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const ZURICH_WEEKDAY = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Zurich', weekday: 'short' });

// The ISO weekday (1 = Monday) of the Zürich calendar day that `wallMs` falls on.
const zurichWeekday = (wallMs) => WEEKDAYS.indexOf(ZURICH_WEEKDAY.format(new Date(wallMs))) + 1;

// `?day=1..7` as a number, or null for anything else.
function parseDay(text) {
  return /^[1-7]$/.test(text ?? '') ? Number(text) : null;
}

/**
 * A clock for the trams: `{ seconds(wallMs), day(wallMs), freeze(seconds | null, day | null) }`. Without `?t=HH:MM` in
 * `search`, `seconds` is Zürich wall time at `wallMs`. With it (or an out-of-range value falls back to wall time), the
 * clock starts at that time of day when `createTramClock` is called (`wallMs`) and runs on with real time. `day` is the
 * ISO weekday (1 = Monday): Zürich's own, or `?day=1..7` as the day the clock starts on; either way it moves on at
 * midnight of the clock's time. `freeze(seconds)` makes `seconds()` stand still there (a `day` given holds that too);
 * `freeze(null)` resumes exactly as if it had never been frozen.
 */
export function createTramClock(search, wallMs) {
  const params = new URLSearchParams(search ?? '');
  const start = parsePatime(params.get('t'));
  const startDay = parseDay(params.get('day')) ?? zurichWeekday(wallMs);
  const originWallMs = wallMs;
  let frozen = null;
  let frozenDay = null;
  return {
    seconds(now) {
      if (frozen !== null) return frozen;
      if (start === null) return zurichSeconds(new Date(now));
      return ((start + (now - originWallMs) / 1000) % DAY + DAY) % DAY;
    },
    day(now) {
      if (frozenDay !== null) return frozenDay;
      const elapsed = start === null ? 0 : Math.floor((start + (now - originWallMs) / 1000) / DAY);
      const moved = start === null ? zurichWeekday(now) - zurichWeekday(originWallMs) : elapsed;
      return (((startDay - 1 + moved) % 7) + 7) % 7 + 1;
    },
    freeze(seconds, day = null) {
      frozen = seconds;
      frozenDay = seconds === null ? null : day;
    }
  };
}

/** Trams are off only for `?trams=0`. */
export function tramsWanted(search) {
  return new URLSearchParams(search ?? '').get('trams') !== '0';
}
