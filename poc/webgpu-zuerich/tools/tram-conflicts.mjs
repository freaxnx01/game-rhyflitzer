// PoC Zürich (#2765): bakes the `holds` of data/tram-timetable.json -- which trip waits how long at which stop so no two
// trams on one track stand in or drive through each other. Offline (a few minutes), run once per timetable cut:
//   systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 node tools/tram-conflicts.mjs --write
// Lines share track where they run over the same directed OSM edges (the same vertex coordinates). Per shared stretch
// ("zone") two trips are in contact when their bodies (BODY m behind the front) come within SOLVE_GAP of each other.
// The trip that is behind at the first contact makes room: it waits at the stop before it, or queues behind the stop it
// drives to, by the least whole seconds that clear the pair; the delay runs down again (zuerich-tram-holds.js). Repeated
// until no contact is left.
import { readFileSync, writeFileSync } from 'node:fs';
import { createLine } from '../js/zuerich-tram-line.js';
import { sOfRun } from '../js/zuerich-tram-run.js';
import { TIMETABLE_CFG, patternFits, patternTimeline } from '../js/zuerich-tram-timetable.js';
import { applyHolds, BACK, MAX_BACK } from '../js/zuerich-tram-holds.js';
import { BODY } from './tram-overlap.mjs';

const SOLVE_GAP = 2.5;     // m: the gap the fix aims at (the measure counts under 2 m)
const MARGIN = 2.5;        // m: a zone reaches this far past its shared edges, where the two tracks have not yet parted
const CLOSING = 45;        // m/s: the fastest two trams can close on each other (a compressed leg runs over vmax)
const MAX_HOLD = 1800;     // s: a hold beyond this is given up on and reported
const MAX_PASSES = 120;
const DAY_TYPES = 4;
const MINUTE = 60;
const TIGHT = 1e-6;

const edgeKey = (a, b) => `${a[0]},${a[1]}|${b[0]},${b[1]}`;

const PARTED = 3;         // m: two tracks that far apart no longer touch
const MAX_WIDEN = 80;     // m: how far past its shared edges a zone may be widened

// Past its shared edges a zone reaches on for as long as the two tracks are still within PARTED of each other (a fork opens slowly).
function widen(zone, lines) {
  const a = lines[zone.a];
  const b = lines[zone.b];
  const near = (sa) => { const p = a.at(sa); const q = b.at(sa + zone.c); return Math.hypot(p.x - q.x, p.z - q.z) < PARTED; };
  let reach = 0;
  while (reach < MAX_WIDEN && near(zone.a1 + reach + 1)) reach++;
  zone.a1 += reach;
  reach = 0;
  while (reach < MAX_WIDEN && near(zone.a0 - reach - 1)) reach++;
  zone.a0 -= reach;
}

// A line that ends where another begins hands the track over: a tram standing at the start of the one is in the way of the
// other arriving, so the end of the first and the start of the second form a zone too (arc lengths of the second continue the first's).
// (a tram queueing back before its first stop stands up to MAX_BACK levels, plus its own body, before the start of its line)
const REACH = BODY + (MAX_BACK + 1) * BACK;
function continuations(lines) {
  const found = [];
  lines.forEach((a, ia) => lines.forEach((b, ib) => {
    if (ia === ib) return;
    const end = a.at(a.length);
    const start = b.at(0);
    if (Math.hypot(end.x - start.x, end.z - start.z) >= PARTED) return;
    found.push({ a: ia, b: ib, a0: a.length - REACH, a1: a.length + BODY, c: -a.length, self: false });
  }));
  return found;
}

const PROBE = 2;          // m: spacing of the probe points along a line
const TOUCH = 2.5;        // m: two probes this close, heading the same way, are one track for a moment (the measure counts under 2 m)
const SAME_WAY = 0.8;     // cosine of the angle between the two headings

// Where two tracks pass within TOUCH of each other heading the same way without sharing an OSM edge (a fork or a crossing whose
// vertices differ by a metre): a short zone around each such spot, unless an existing zone already covers it.
function crossings(lines, zones) {
  const cell = TOUCH * 2;
  const grid = new Map();
  const probes = lines.map((line, li) => {
    const list = [];
    for (let s = 0; s <= line.length; s += PROBE) {
      const p = line.at(s);
      const q = line.at(s - 1);
      const r = line.at(s + 1);
      const len = Math.hypot(r.x - q.x, r.z - q.z) || 1;
      const probe = { li, s, x: p.x, z: p.z, hx: (r.x - q.x) / len, hz: (r.z - q.z) / len };
      list.push(probe);
      const key = `${Math.floor(p.x / cell)},${Math.floor(p.z / cell)}`;
      if (!grid.has(key)) grid.set(key, []);
      grid.get(key).push(probe);
    }
    return list;
  });
  const covered = (la, sa, lb, sb) => zones.some((z) => !z.self && ((z.a === la && z.b === lb && sa >= z.a0 - 1 && sa <= z.a1 + 1 && Math.abs(sb - sa - z.c) < 4)
    || (z.a === lb && z.b === la && sb >= z.a0 - 1 && sb <= z.a1 + 1 && Math.abs(sa - sb - z.c) < 4)));
  const hits = new Map();
  for (const list of probes) for (const p of list) {
    const gx = Math.floor(p.x / cell);
    const gz = Math.floor(p.z / cell);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      for (const q of grid.get(`${gx + dx},${gz + dz}`) ?? []) {
        if (q.li <= p.li || Math.hypot(p.x - q.x, p.z - q.z) >= TOUCH || p.hx * q.hx + p.hz * q.hz < SAME_WAY) continue;
        if (covered(p.li, p.s, q.li, q.s)) continue;
        const key = `${p.li}|${q.li}`;
        if (!hits.has(key)) hits.set(key, []);
        hits.get(key).push([p.s, q.s]);
      }
    }
  }
  const found = [];
  for (const [key, list] of hits) {
    const [a, b] = key.split('|').map(Number);
    list.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    let run = null;
    const close = () => { if (run) found.push({ a, b, a0: run.s0 - PROBE, a1: run.s1 + PROBE, c: run.c, self: false }); };
    for (const [sa, sb] of list) {
      if (run && sa - run.s1 <= 3 * PROBE && Math.abs(sb - sa - run.c) < 4) { run.s1 = sa; continue; }
      close();
      run = { s0: sa, s1: sa, c: sb - sa };
    }
    close();
  }
  return found;
}

/** The shared stretches: `[{ a, b, a0, a1, c }]` -- line ids, A's arc range and `s_B = s_A + c`; plus one self zone per line. */
export function buildZones(rawLines, lines) {
  const byEdge = new Map();
  rawLines.forEach((raw, li) => {
    for (let i = 0; i + 1 < raw.pts.length; i++) {
      const key = edgeKey(raw.pts[i], raw.pts[i + 1]);
      if (!byEdge.has(key)) byEdge.set(key, []);
      byEdge.get(key).push([li, i]);
    }
  });
  const pairs = new Map();
  for (const entries of byEdge.values()) {
    for (const [la, ia] of entries) for (const [lb, ib] of entries) {
      if (la >= lb) continue;
      const key = `${la}|${lb}`;
      if (!pairs.has(key)) pairs.set(key, []);
      pairs.get(key).push([ia, ib]);
    }
  }
  const zones = [];
  for (const [key, matches] of pairs) {
    const [la, lb] = key.split('|').map(Number);
    matches.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    let run = null;
    const close = () => {
      if (!run) return;
      const a0 = lines[la].cumulative[run.ia0];
      const a1 = lines[la].cumulative[run.ia1 + 1];
      const b0 = lines[lb].cumulative[run.ib0];
      zones.push({ a: la, b: lb, a0, a1, c: b0 - a0, self: false });
    };
    for (const [ia, ib] of matches) {
      if (run && ia === run.ia1 + 1 && ib === run.ib1 + 1) { run.ia1 = ia; run.ib1 = ib; continue; }
      close();
      run = { ia0: ia, ia1: ia, ib0: ib, ib1: ib };
    }
    close();
  }
  for (const zone of zones) widen(zone, lines);
  zones.push(...continuations(lines));
  zones.push(...crossings(lines, zones));
  lines.forEach((line, li) => zones.push({ a: li, b: li, a0: -Infinity, a1: Infinity, c: 0, self: true }));
  return zones;
}

// A trip: one start of one pattern on one day type, its planned timeline and the holds put on it so far.
function makeTrip(id, li, line, planned, patternIndex, type, i, minute) {
  const trip = { id, li, line, planned, patternIndex, type, i, base: minute * MINUTE, holds: new Map(), committed: false, done: false };
  retime(trip);
  return trip;
}

function retime(trip) {
  trip.res = applyHolds(trip.planned, trip.holds, TIMETABLE_CFG);
  trip.t0 = trip.base - trip.planned.lead + trip.res.shift;
  trip.timeline = trip.res;
}

const frontOf = (trip, t) => sOfRun(trip.timeline, t - trip.t0);
const STANDING = 1e7;   // s: a tram that has arrived and not yet been told to go stands "for ever"

// How a trip sits in a zone: `off` turns its own arc length into the zone's common one, `[lo, hi]` is the zone's range
// in its own arc length.
function role(zone, trip) {
  if (zone.self) return { off: 0, lo: -Infinity, hi: Infinity };
  const off = trip.li === zone.a ? 0 : zone.c;
  return { off, lo: zone.a0 + off - MARGIN, hi: zone.a1 + off + MARGIN };
}

// The part of the trip's body inside the zone at time t, in the zone's coordinates; null when there is none or the trip is
// not on the line at t.
function bodyIn(trip, zone, t) {
  if (t < trip.t0 || (trip.done && t > trip.t0 + trip.timeline.duration)) return null;
  const { off, lo, hi } = role(zone, trip);
  const front = frontOf(trip, t);
  const from = Math.max(front - BODY, lo);
  const to = Math.min(front, hi);
  return from <= to ? [from - off, to - off] : null;
}

const separation = (x, y) => Math.max(x[0], y[0]) - Math.min(x[1], y[1]);

// The first time in [from, to] at which the two bodies are closer than SOLVE_GAP in the zone, or null. Steps adapt to the gap.
function firstContact(x, y, zone, from, to) {
  for (let t = from; t <= to;) {
    const bx = bodyIn(x, zone, t);
    const by = bodyIn(y, zone, t);
    if (!bx || !by) { t += 0.5; continue; }
    const gap = separation(bx, by);
    if (gap < SOLVE_GAP) return t;
    t += Math.max(0.25, Math.min(20, (gap - SOLVE_GAP) / CLOSING));
  }
  return null;
}

// Whether the trip's body can touch the zone at all between `from` and `to` (its front only ever grows).
function touches(trip, zone, from, to) {
  const { lo, hi } = role(zone, trip);
  if (!Number.isFinite(lo)) return true;
  return frontOf(trip, to) >= lo && frontOf(trip, Math.max(from, trip.t0)) <= hi + BODY;
}

const departureTau = (res, stop) => res.legs.find((leg) => leg.type === 'drive' && leg.fromStop === stop)?.start;
const plannedDeparture = (trip, stop) => departureTau(trip.planned, stop);

const departureLeg = (trip, stop) => trip.planned.legs.find((leg) => leg.type === 'drive' && leg.fromStop === stop);

// What the others can know of a trip that has been decided up to its arrival at `stop`: its legs up to there, then
// standing for ever -- or the whole trip once it has no departure left to decide (it then also leaves the line).
function viewOf(trip, stop) {
  const res = trip.res;
  if (!departureLeg(trip, stop)) return { li: trip.li, t0: trip.t0, done: true, timeline: res };
  const arrival = res.legs.findIndex((leg) => leg.type === 'drive' && leg.toStop === stop);
  const prefix = arrival < 0 ? [] : res.legs.slice(0, arrival + 1);
  const into = prefix[prefix.length - 1];
  const at = into ? into.to : res.legs[0].s;
  const start = into ? into.start + into.duration : 0;
  const legs = [...prefix, { type: 'dwell', s: at, stop, start, duration: STANDING }];
  return { li: trip.li, t0: trip.t0, done: false, timeline: { legs, duration: start + STANDING }, arrivalAt: trip.t0 + start };
}

const endOf = (view) => (view.done ? view.t0 + view.timeline.duration : view.arrivalAt);

// A small binary heap of events ordered by time, then by trip.
class Events {
  constructor() { this.items = []; }
  get size() { return this.items.length; }
  before(a, b) { return a.time < b.time || (a.time === b.time && a.trip.id < b.trip.id); }
  push(event) {
    const items = this.items;
    items.push(event);
    for (let i = items.length - 1; i > 0;) {
      const parent = (i - 1) >> 1;
      if (!this.before(items[i], items[parent])) break;
      [items[i], items[parent]] = [items[parent], items[i]];
      i = parent;
    }
  }
  pop() {
    const items = this.items;
    const top = items[0];
    const end = items.pop();
    if (items.length) {
      items[0] = end;
      for (let i = 0; ;) {
        let child = 2 * i + 1;
        if (child >= items.length) break;
        if (child + 1 < items.length && this.before(items[child + 1], items[child])) child++;
        if (!this.before(items[child], items[i])) break;
        [items[i], items[child]] = [items[child], items[i]];
        i = child;
      }
    }
    return top;
  }
}

const setFix = (trip, stop, patch) => trip.holds.set(stop, { ...(trip.holds.get(stop) ?? { hold: 0, back: 0 }), ...patch });

/**
 * Resolves one day type's trips in time order, a trip deciding only when it is about to move: at its appearance and at each
 * departure it takes the earliest second (a whole second after the plan) at which its next leg, and then standing at its
 * next stop, keeps SOLVE_GAP from every tram already decided (a tram that has arrived and is not yet decided is taken to
 * stand there for ever). A queue behind the stop (the least `back` that is clear) is tried before waiting. A decision is
 * never changed afterwards, so the order of trams never flips and nothing can run away; a trip that waits MAX_HOLD seconds
 * without finding room is let through and reported.
 */
export function resolveDay({ patterns, zones, type, log = () => {} }) {
  const trips = [];
  for (const p of patterns) p.starts[type].forEach((minute, i) => trips.push(makeTrip(trips.length, p.li, p.line, p.timeline, p.patternIndex, type, i, minute)));
  const byLine = new Map();
  for (const trip of trips) { if (!byLine.has(trip.li)) byLine.set(trip.li, []); byLine.get(trip.li).push(trip); }
  const zonesOf = new Map();
  zones.forEach((zone, zi) => {
    for (const li of new Set([zone.a, zone.b])) { if (!zonesOf.has(li)) zonesOf.set(li, []); zonesOf.get(li).push(zi); }
  });
  const unresolved = [];
  const events = new Events();
  const schedule = (trip, stage, hold, time) => events.push({ trip, stage, hold, time });

  // When `view` (a trip decided as far as it is) first touches the decided trip `other` in the zone, from `from` on; or null.
  function touch(view, other, zone, from, arrived) {
    const known = other.view;
    const knownEnd = endOf(known);
    if (known.done && knownEnd < from) return null;
    const start = Math.max(from, known.t0);
    const end = Math.max(arrived, knownEnd) + 1;
    if (!touches(view, zone, start, end) || !touches(known, zone, start, end)) return null;
    return firstContact(view, known, zone, start, end);
  }

  // Whether `view` keeps clear of every decided trip from `from` on. The trip that was in the way last time is asked first:
  // it is the likeliest to be in the way again. What blocks is kept in `trip.blocker`.
  function clear(trip, view, from) {
    const arrived = endOf(view);
    const last = trip.blocker;
    if (last) {
      const contact = touch(view, last.other, zones[last.zi], from, arrived);
      if (contact !== null) { trip.blocker = { ...last, contact }; return false; }
    }
    for (const zi of zonesOf.get(trip.li) ?? []) {
      const zone = zones[zi];
      for (const other of byLine.get(zone.a === trip.li ? zone.b : zone.a) ?? []) {
        if (other === trip || !other.committed || (other === last?.other && zi === last.zi)) continue;
        const contact = touch(view, other, zone, from, arrived);
        if (contact !== null) { trip.blocker = { other, zi, contact }; return false; }
      }
    }
    trip.blocker = null;
    return true;
  }

  // The next whole-second hold to try at `stop` after `hold` (0 = the natural departure).
  function nextHold(trip, stop, hold) {
    if (hold > 0) return hold + 1;
    return Math.max(1, Math.floor(departureTau(trip.res, stop) - departureTau(trip.planned, stop)) + 1);
  }

  const appearTime = (trip, hold) => trip.base - trip.planned.lead + hold;

  // Appearing at the first stop (or at the line's start, for a trip that drives in): the shift is the hold at stop -1.
  function appear(trip, hold, forced) {
    setFix(trip, -1, { hold });
    for (let back = 0; back <= MAX_BACK; back++) {
      setFix(trip, 0, { back });
      retime(trip);
      const view = viewOf(trip, 0);
      if (clear(trip, view, trip.t0)) return settle(trip, view, 0);
    }
    if (!forced) return false;
    setFix(trip, 0, { back: 0 });
    retime(trip);
    unresolved.push({ trip, stop: -1, time: trip.t0 });
    return settle(trip, viewOf(trip, 0), 0);
  }

  // Leaving `stop` after `hold`: the leg to the next stop with the least queueing back there that is clear.
  function depart(trip, stop, hold, forced) {
    const leg = departureLeg(trip, stop);
    setFix(trip, stop, { hold });
    for (let back = 0; back <= (leg.toStop >= 0 ? MAX_BACK : 0); back++) {
      if (leg.toStop >= 0) setFix(trip, leg.toStop, { back });
      retime(trip);
      const view = viewOf(trip, leg.toStop);
      if (clear(trip, view, trip.t0 + departureTau(trip.res, stop))) return settle(trip, view, leg.toStop);
    }
    if (!forced) return false;
    if (leg.toStop >= 0) setFix(trip, leg.toStop, { back: 0 });
    retime(trip);
    unresolved.push({ trip, stop, time: trip.t0 + departureTau(trip.res, stop) });
    return settle(trip, viewOf(trip, leg.toStop), leg.toStop);
  }

  function settle(trip, view, stop) {
    trip.committed = true;
    trip.view = view;
    trip.done = view.done;
    if (view.done) return true;
    trip.nextStop = stop;
    schedule(trip, 'depart', 0, trip.t0 + departureTau(trip.res, stop));
    return true;
  }

  for (const trip of trips) schedule(trip, 'appear', 0, appearTime(trip, 0));
  let step = 0;
  while (events.size) {
    const { trip, stage, hold } = events.pop();
    if (++step % 50000 === 0) log(`  ${step} events`);
    const forced = hold >= MAX_HOLD;
    if (stage === 'appear') {
      if (!appear(trip, hold, forced)) schedule(trip, 'appear', hold + 1, appearTime(trip, hold + 1));
    } else if (!depart(trip, trip.nextStop, hold, forced)) {
      const next = nextHold(trip, trip.nextStop, hold);
      schedule(trip, 'depart', next, trip.t0 + departureTau(trip.planned, trip.nextStop) + next);
    }
  }
  return { trips, unresolved, steps: step, zones };
}

/** Departure delays of a resolved trip against its plan: one per drive leg (a departure). */
export function lateness(trip) {
  const own = trip.res.legs.filter((leg) => leg.type === 'drive');
  const out = [];
  trip.planned.legs.filter((leg) => leg.type === 'drive').forEach((leg, n) => {
    if (leg.fromStop >= 0) out.push(own[n].start + trip.res.shift - leg.start);
  });
  return out;
}

/** The rows `[pattern, type, i, stop, hold, back]` of the trips' holds, in file order. */
export function holdRows(trips) {
  const rows = [];
  for (const trip of trips) {
    for (const [stop, { hold, back }] of trip.holds) if (hold > 0 || back > 0) rows.push([trip.patternIndex, trip.type, trip.i, stop, hold, back]);
  }
  return rows.sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2] || p[3] - q[3]);
}

export const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];

/** The patterns of `timetableFile` that fit `lines`: `[{ li, line, patternIndex, timeline, starts }]` with absolute start minutes. */
export function preparePatterns(timetableFile, lines) {
  const index = new Map(lines.map((line, li) => [line.id, li]));
  const patterns = [];
  for (const entry of timetableFile.lines) {
    const li = index.get(entry.id);
    if (li === undefined) continue;
    entry.patterns.forEach((pattern, patternIndex) => {
      if (!patternFits(lines[li], pattern)) return;
      const timeline = patternTimeline(lines[li], pattern, TIMETABLE_CFG);
      const starts = pattern.starts.map((deltas) => { let sum = 0; return deltas.map((d) => (sum += d)); });
      patterns.push({ li, line: lines[li], patternIndex, timeline, starts });
    });
  }
  return patterns;
}

export function loadInputs(dataUrl = new URL('../data/', import.meta.url)) {
  const read = (name) => JSON.parse(readFileSync(new URL(name, dataUrl), 'utf8'));
  const linesFile = read('tram-lines.json');
  const lines = linesFile.lines.map(createLine);
  const timetableFile = read('tram-timetable.json');
  return { linesFile, lines, timetableFile, patterns: preparePatterns(timetableFile, lines), zones: buildZones(linesFile.lines, lines) };
}

async function main() {
  const args = process.argv.slice(2);
  const write = args.includes('--write');
  const typesArg = args.indexOf('--types');
  const types = typesArg < 0 ? [0, 1, 2, 3] : args[typesArg + 1].split(',').map(Number);
  const inputs = loadInputs();
  console.log(`${inputs.zones.length} zones (${inputs.zones.filter((z) => z.self).length} self), ${inputs.patterns.length} patterns`);
  const rows = new Map();
  for (const type of types) {
    const started = Date.now();
    const result = resolveDay({ ...inputs, type, log: (line) => console.log(line) });
    const late = result.trips.flatMap(lateness).sort((p, q) => p - q);
    const held = result.trips.filter((trip) => [...trip.holds.values()].some((fix) => fix.hold > 0 || fix.back > 0));
    console.log(`type ${type}: ${result.trips.length} trips, ${held.length} held, ${result.steps} events, ${result.unresolved.length} unresolved, ${((Date.now() - started) / 1000).toFixed(1)} s`);
    console.log(`  departure delay: median ${quantile(late, 0.5).toFixed(1)} s, p95 ${quantile(late, 0.95).toFixed(1)} s, max ${late[late.length - 1].toFixed(1)} s, late ${(100 * late.filter((d) => d > 0.5).length / late.length).toFixed(1)} %`);
    for (const trip of held) {
      const entry = inputs.timetableFile.lines.find((line) => line.id === trip.line.id);
      if (!rows.has(entry)) rows.set(entry, []);
    }
    for (const [entry, list] of rows) list.push(...holdRows(result.trips.filter((trip) => trip.line.id === entry.id)));
    for (const u of result.unresolved.slice(0, 10)) console.log(`  unresolved: line ${u.trip.line.id} stop ${u.stop} at ${u.time.toFixed(0)} s`);
    const over = (limit) => (100 * late.filter((d) => d > limit).length / late.length).toFixed(2);
    console.log(`  departures later than 30 s: ${over(30)} %, than 60 s: ${over(60)} %, than 120 s: ${over(120)} %`);
  }
  if (!write) return;
  for (const entry of inputs.timetableFile.lines) {
    delete entry.holds;
    if (rows.has(entry)) entry.holds = rows.get(entry).sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2] || p[3] - q[3]);
  }
  writeFileSync(new URL('../data/tram-timetable.json', import.meta.url), JSON.stringify(inputs.timetableFile));
  console.log('written');
}

if (process.argv[1] === new URL(import.meta.url).pathname) await main();
