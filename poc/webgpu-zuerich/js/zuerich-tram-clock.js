// PoC Zürich (#2685): the clock that places trams. Zürich wall time by default; `?t=HH:MM` starts the clock there
// and lets it run on in real time (deterministic: the same time gives the same trams); `freeze` pins it for tests
// and screenshots. A thin wrapper over postauto.js's own clock, so both games agree on "now".
import { zurichSeconds, parsePatime } from '../../../postauto.js';

const DAY = 86400;
const wrap = (s) => ((s % DAY) + DAY) % DAY;

/**
 * `search`: `location.search`-style query string, read once at creation time. `wallMs`: the real wall-clock time
 * (`Date.now()`-style, ms) the clock was created at -- the anchor a `?t=` override runs on from.
 */
export function createTramClock(search, wallMs) {
  const override = parsePatime(new URLSearchParams(search ?? '').get('t'));
  const originWallMs = wallMs;
  let frozenAt = null;
  return {
    seconds(now) {
      if (frozenAt !== null) return frozenAt;
      if (override === null) return zurichSeconds(new Date(now));
      return wrap(override + (now - originWallMs) / 1000);
    },
    freeze(seconds) {
      frozenAt = seconds;
    },
  };
}

/** `false` only for `?trams=0` -- any other value, or its absence, wants trams drawn. */
export function tramsWanted(search) {
  return new URLSearchParams(search ?? '').get('trams') !== '0';
}
