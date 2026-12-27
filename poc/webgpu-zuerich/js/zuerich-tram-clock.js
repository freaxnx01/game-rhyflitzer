// PoC Zürich (#2685): the trams' clock -- Zürich wall time by default, `?t=HH:MM` starts there and runs on in real
// time (parsePatime's own `?patime=HH:MM` format, reused here under a different query key). Deterministic: the same
// (search, wallMs) pair always starts the same way.
import { zurichSeconds, parsePatime } from '../../../postauto.js';

const DAY = 86400;

/**
 * A clock for the trams: `{ seconds(wallMs), freeze(seconds | null) }`. Without `?t=HH:MM` in `search`, `seconds`
 * is Zürich wall time at `wallMs`. With it (or an out-of-range value falls back to wall time), the clock starts at
 * that time of day when `createTramClock` is called (`wallMs`) and runs on with real time. `freeze(seconds)` makes
 * `seconds()` stand still there; `freeze(null)` resumes exactly as if it had never been frozen.
 */
export function createTramClock(search, wallMs) {
  const start = parsePatime(new URLSearchParams(search ?? '').get('t'));
  const originWallMs = wallMs;
  let frozen = null;
  return {
    seconds(now) {
      if (frozen !== null) return frozen;
      if (start === null) return zurichSeconds(new Date(now));
      return ((start + (now - originWallMs) / 1000) % DAY + DAY) % DAY;
    },
    freeze(seconds) {
      frozen = seconds;
    }
  };
}

/** Trams are off only for `?trams=0`. */
export function tramsWanted(search) {
  return new URLSearchParams(search ?? '').get('trams') !== '0';
}
