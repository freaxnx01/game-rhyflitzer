// PoC Zürich (#2765): a trip held at a stop. The tram timetable places every trip on its own; where two trips share
// track, data/tram-timetable.json also says how a trip makes room for the one ahead (`holds`, cut by
// tools/tram-conflicts.mjs). Per stop a trip may
//   - wait: `hold` is a FLOOR on its departure delay there (stop -1 stands for the appearance: the whole trip starts that
//     much later, since a tram cannot stand on the one still at its first stop), and
//   - queue: `back` levels of BACK metres short of the stop, so it stands behind the tram that is at the stop.
// The delay then runs down: through the later stops' spare dwell (the planned dwell over `minDwell`) and through the
// stretch of the legs (a leg planned slower than its profile is driven faster, up to the profile). Pure: no three.js, no DOM.
import { legProfile } from './zuerich-tram-run.js';

export const BACK = 46;      // m: a tram's length plus a clear gap, so a queued tram stands this far behind the stop
export const MAX_BACK = 2;   // levels: at most two queued behind the stop

const backOf = (holds, stop) => (stop >= 0 ? (holds.get(stop)?.back ?? 0) * BACK : 0);
const holdOf = (holds, stop) => holds.get(stop)?.hold ?? 0;

// A planned drive leg with its two ends moved back by the queued stops' set-backs: its distance changes, the stretch
// the timetable gave it is kept, and the stretch is given up (down to the profile) to recover `late` seconds.
function driveLeg(leg, holds, start, late, cfg) {
  const to = leg.to - backOf(holds, leg.toStop);
  // a trip that drives in from the line's start and queues further back than that start appears right at its queue place
  const from = leg.fromStop < 0 ? Math.min(leg.from, to) : leg.from - backOf(holds, leg.fromStop);
  const moved = from !== leg.from || to !== leg.to;
  const profile = moved ? legProfile(to - from, cfg) : leg.profile;
  const stretch = leg.duration / leg.profile.duration;
  const natural = moved ? profile.duration * stretch : leg.duration;
  const duration = natural - Math.min(Math.max(late, 0), natural - profile.duration);
  return { ...leg, from, to, profile, start, duration, rate: profile.duration / duration };
}

/**
 * `planned`: a `patternTimeline` (dwell legs carry `stop`, drive legs `fromStop` / `toStop`); `holds`: `Map(stop -> { hold, back })`. Returns `{ legs, duration, lead, shift, delays }`: `shift` is the hold
 * at stop -1, `delays` is `Map(stop -> departure delay)`.
 */
export function applyHolds(planned, holds, cfg) {
  const legs = [];
  const delays = new Map();
  let cursor = 0;
  const last = planned.legs.length - 1;
  const standAt = (leg, stop, start, duration) => legs.push({ type: 'dwell', s: leg.s - backOf(holds, stop), stop, start, duration });
  planned.legs.forEach((leg, n) => {
    if (leg.type === 'dwell' && n === last) {
      legs.push({ ...leg, s: leg.s - backOf(holds, leg.stop), start: cursor });
      cursor += leg.duration;
      return;
    }
    if (leg.type === 'dwell') {
      const planDeparture = leg.start + leg.duration;
      const departure = Math.max(planDeparture + holdOf(holds, leg.stop), cursor + Math.min(cfg.minDwell, leg.duration));
      standAt(leg, leg.stop, cursor, departure - cursor);
      cursor = departure;
      delays.set(leg.stop, departure - planDeparture);
      return;
    }
    if (leg.fromStop >= 0 && planned.legs[n - 1]?.type !== 'dwell') {
      const departure = Math.max(leg.start + holdOf(holds, leg.fromStop), cursor);
      if (departure > cursor) standAt({ s: leg.from }, leg.fromStop, cursor, departure - cursor);
      cursor = departure;
      delays.set(leg.fromStop, departure - leg.start);
    }
    const own = driveLeg(leg, holds, cursor, cursor - leg.start, cfg);
    legs.push(own);
    cursor += own.duration;
  });
  return { legs, duration: cursor, lead: planned.lead, shift: holdOf(holds, -1), delays };
}
