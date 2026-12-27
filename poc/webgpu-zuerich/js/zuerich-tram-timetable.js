// PoC Zürich (#2723): the trams of the real VBZ timetable (data/tram-timetable.json, TTT1 -- patterns plus start minutes,
// cut by pipeline/tram_timetable.py). A pattern becomes the same `{ legs, duration }` timeline the first cut's headway
// runs use (zuerich-tram-run.js), so a tram is still a pure function of (line, day, second): no state, a jump costs
// nothing. Pure: no three.js, no DOM.
import { TRAM_CFG, legProfile, sOfRun } from './zuerich-tram-run.js';
import { applyHolds, MAX_BACK } from './zuerich-tram-holds.js';

/** The first cut's numbers plus the timetable's: a stop may shrink to 8 s, a drive is stretched at most 1.5 times. */
export const TIMETABLE_CFG = Object.freeze({ ...TRAM_CFG, minDwell: 8, stretch: 1.5 });

const DAY = 86400;
const MINUTE = 60;
const NEAR = 1;            // m: a stop this close to the line's start or end counts as standing on it
const DAY_TYPES = 4;

const driveSeconds = (distance, cfg) => legProfile(distance, cfg).duration;

/**
 * The departure second of every stop of a pattern, counted from the first departure (so the first value is 0).
 * `stopS`: the stops' arc lengths, `gaps[k]`: published minutes from departure k to k+1. A departure is never before
 * its published minute and never after second 59 of it, and otherwise as soon as the tram can be there; two departures
 * in one minute are told apart by a second at least (a pattern that cannot be driven is not stretched past the minute
 * by more than that).
 */
export function departureSeconds(stopS, gaps, cfg) {
  const out = [0];
  let minutes = 0;
  for (let k = 1; k < stopS.length; k++) {
    minutes += gaps[k - 1];
    const earliest = out[k - 1] + driveSeconds(Math.abs(stopS[k] - stopS[k - 1]), cfg) + cfg.dwell;
    const inMinute = Math.max(MINUTE * minutes, Math.min(earliest, MINUTE * minutes + MINUTE - 1));
    out.push(Math.max(inMinute, out[k - 1] + 1));
  }
  return out;
}

// One drive leg between two departures `free` seconds apart: stretched where there is time, always leaving `minDwell`
// at the stop and at least one second of driving. `rate` plays the leg's own profile slower (< 1) or faster (> 1).
function driveBetween(from, to, free, start, cfg) {
  const drive = driveSeconds(Math.abs(to - from), cfg);
  const stretched = Math.max(drive, Math.min(cfg.stretch * drive, free - cfg.dwell));
  const seconds = Math.max(1, Math.min(stretched, free - cfg.minDwell));
  return { type: 'drive', from, to, profile: legProfile(Math.abs(to - from), cfg), start, duration: seconds, rate: drive / seconds };
}

const plainDrive = (from, to, start, fromStop, toStop, cfg) => {
  const profile = legProfile(to - from, cfg);
  return { type: 'drive', from, to, fromStop, toStop, profile, start, duration: profile.duration };
};

/**
 * One pattern as a timeline `{ legs, duration, lead }`: `lead` is the second of the timeline at which the first
 * departure minute starts, so a trip starting at minute `m` is at timeline second `t - m * 60 + lead` at wall second `t`.
 * `in` / `out` trips run from the line's start to its end (unstretched), the others stand at their first stop for
 * `dwell` before leaving and at their last one for `dwell` after the last departure. A dwell leg carries the pattern
 * stop it stands at (`stop`), a drive leg the stop it leaves and the one it reaches (`fromStop`, -1 for the drive in from the line's
 * start; `toStop`, -1 for the drive out to the line's end), so a hold (zuerich-tram-holds.js) knows where it goes.
 */
export function patternTimeline(line, pattern, cfg) {
  const stopS = pattern.stops.map((index) => line.stopS[index]);
  const departures = departureSeconds(stopS, pattern.gaps, cfg);
  const legs = [];
  let t = 0;
  const push = (leg) => { legs.push(leg); t += leg.duration; };
  if (pattern.in && stopS[0] > NEAR) push(plainDrive(0, stopS[0], t, -1, 0, cfg));
  push({ type: 'dwell', s: stopS[0], stop: 0, start: t, duration: cfg.dwell });
  const lead = t;
  for (let k = 1; k < stopS.length; k++) {
    const free = departures[k] - departures[k - 1];
    const leg = driveBetween(stopS[k - 1], stopS[k], free, t, cfg);
    leg.fromStop = k - 1;
    leg.toStop = k;
    push(leg);
    if (free - leg.duration > 0) push({ type: 'dwell', s: stopS[k], stop: k, start: t, duration: free - leg.duration });
  }
  const last = stopS[stopS.length - 1];
  if (pattern.out && line.length - last > NEAR) push(plainDrive(last, line.length, t, stopS.length - 1, -1, cfg));
  else push({ type: 'dwell', s: last, stop: stopS.length - 1, start: t, duration: cfg.dwell });
  return { legs, duration: t, lead };
}

// A pattern fits a line when it has two or more stops, all of them stops of the line, and the lists match in length.
export function patternFits(line, pattern) {
  const { stops, gaps, starts } = pattern ?? {};
  return Array.isArray(stops) && Array.isArray(gaps) && Array.isArray(starts)
    && stops.length >= 2 && gaps.length === stops.length - 1 && starts.length === DAY_TYPES
    && stops.every((index) => Number.isInteger(index) && index >= 0 && index < line.stopS.length);
}

const undelta = (values) => { let sum = 0; return values.map((v) => (sum += v)); };

// The index of the first value >= `limit` in the ascending `values`.
function lowerBound(values, limit) {
  let lo = 0;
  let hi = values.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (values[mid] < limit) lo = mid + 1; else hi = mid;
  }
  return lo;
}

// The holds of one line entry as `Map('type:start index' -> Map(stop -> { hold, back }))`: rows `[pattern, type, i, stop,
// seconds, back]` (zuerich-tram-holds.js). A row that does not fit the pattern is skipped.
function holdsOf(entry, pattern, index) {
  const byTrip = new Map();
  for (const row of entry.holds ?? []) {
    if (!Array.isArray(row) || row.length !== 6 || row[0] !== index) continue;
    const [, type, i, stop, hold, back] = row;
    if (![type, i, stop, hold, back].every(Number.isInteger) || hold < 0 || back < 0 || back > MAX_BACK || hold + back === 0) continue;
    if (type < 0 || type >= DAY_TYPES || stop < -1 || stop >= pattern.stops.length || i < 0 || i >= pattern.starts[type].length) continue;
    const key = `${type}:${i}`;
    if (!byTrip.has(key)) byTrip.set(key, new Map());
    byTrip.get(key).set(stop, { hold, back });
  }
  return byTrip;
}

// The most a trip with these holds can run later than planned: all its added standing time, plus room for the queue levels' re-timed
// drive legs. A bound, so the timelines are only built (and kept) for the trips that are on the line.
const QUEUE_ROOM = 30;   // s per queue level
const slackBound = (holds) => [...holds.values()].reduce((sum, { hold, back }) => sum + hold + (back > 0 ? QUEUE_ROOM : 0), 0);

// `{ index, timeline, starts, held, slack, last }`: `held` maps 'type:i' to `{ holds, resolved }` -- that trip's own timeline (planned plus holds)
// is built on first use; `slack` bounds how much later than planned any trip runs.
function prepare(entry, line, cfg) {
  const prepared = [];
  (entry.patterns ?? []).forEach((pattern, index) => {
    if (!patternFits(line, pattern)) return;
    const timeline = patternTimeline(line, pattern, cfg);
    const held = new Map();
    let slack = 0;
    for (const [key, holds] of holdsOf(entry, pattern, index)) {
      held.set(key, { holds, resolved: null });
      slack = Math.max(slack, slackBound(holds));
    }
    prepared.push({ index, timeline, starts: pattern.starts.map(undelta), held, slack, last: pattern.out ? null : pattern.stops[pattern.stops.length - 1] });
  });
  return prepared;
}

/**
 * `file`: the raw TTT1 object; `lines`: the `createLine` results of the page's tram lines. Returns `{ tramsAt(lineId,
 * seconds, day) }` -- `[{ key, s, last }]` like the first cut's `tramsAt`, `day` the ISO weekday 1..7 and `seconds` the second
 * of that day, `last` the index of the line's stop the trip ends at (null: it runs on past the line's end, #2766) -- or null when the file is not usable (then the page runs the fixed headway). A pattern naming a stop the
 * line does not have is skipped.
 */
export function createTimetable(file, lines, cfg = TIMETABLE_CFG) {
  if (!file || file.format !== 'TTT1' || !Array.isArray(file.days) || !Array.isArray(file.lines)) return null;
  const dayType = new Map();
  file.days.forEach((day, type) => (day.iso ?? []).forEach((iso) => dayType.set(iso, type)));
  const byId = new Map(lines.map((line) => [line.id, line]));
  const patterns = new Map();
  for (const entry of file.lines) {
    const line = byId.get(entry?.id);
    const usable = line ? prepare(entry, line, cfg) : [];
    if (usable.length) patterns.set(entry.id, usable);
  }
  if (patterns.size === 0) return null;

  const ownTimeline = (entry, planned) => (entry ? (entry.resolved ??= applyHolds(planned, entry.holds, cfg)) : planned);

  function serviceDay(lineId, found, day, t, out) {
    const type = dayType.get(day);
    if (type === undefined) return;
    for (const { index, timeline, starts, held, slack, last } of found) {
      const minutes = starts[type];
      const first = lowerBound(minutes, (t + timeline.lead - timeline.duration - slack) / MINUTE);
      for (let i = first; i < minutes.length && minutes[i] * MINUTE <= t + timeline.lead; i++) {
        const own = ownTimeline(held.get(`${type}:${i}`), timeline);
        const second = t - minutes[i] * MINUTE + timeline.lead - (own.shift ?? 0);
        if (second < 0 || second > own.duration) continue;
        out.push({ key: `${lineId}:${index}:${day}:${minutes[i]}`, s: sOfRun(own, second), last });
      }
    }
  }

  return {
    tramsAt(lineId, seconds, day) {
      const found = patterns.get(lineId);
      if (!found) return [];
      const trams = [];
      serviceDay(lineId, found, day, seconds, trams);
      serviceDay(lineId, found, day === 1 ? 7 : day - 1, seconds + DAY, trams);
      return trams;
    }
  };
}
