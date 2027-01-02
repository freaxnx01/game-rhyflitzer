// PoC Zürich (#2765): counts the trams that stand in or drive through each other. Independent of how the timetable
// resolves its conflicts: it only looks at where every tram's body (about 43 m behind its front) lies on the map.
//   node tools/tram-overlap.mjs [--day 2] [--step 1] [--from 0] [--to 86400] [--no-holds] [--json]
// `--no-holds` leaves out the baked holds: the timetable as published, the "before" of #2765.
// Two trams overlap when a point of one body lies within GAP of a point of the other and both point the same way (so a
// tram on the opposite track is never counted). One event is one pair of trips in one stretch of contiguous time.
import { readFileSync } from 'node:fs';
import { createLine } from '../js/zuerich-tram-line.js';
import { createTimetable } from '../js/zuerich-tram-timetable.js';

export const BODY = 43;      // m, a tram's length behind its front
export const GAP = 2;        // m, the least gap between two bumpers
const SAMPLE = 3;            // m between the points of a body (both ends are always points)
const SAME_WAY = 0.8;        // cosine of the angle under which two bodies count as running the same way
const PAUSE = 20;            // s without contact after which the next contact is a new event
const CELL = 4;

function bodyPoints(line, s) {
  const points = [];
  const heading = (at) => {
    const a = line.at(at - 0.5);
    const b = line.at(at + 0.5);
    return Math.atan2(b.z - a.z, b.x - a.x);
  };
  for (let back = 0; back <= BODY + 1e-9; back += SAMPLE) points.push(back);
  if (points[points.length - 1] < BODY) points.push(BODY);
  return points.map((back) => {
    const p = line.at(s - back);
    const th = heading(s - back);
    return { x: p.x, z: p.z, cx: Math.cos(th), cz: Math.sin(th), back };
  });
}

const cellKey = (x, z) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;

/** The overlapping pairs at one moment: `[{ a, b, x, z }]` for `trams` = `[{ key, line, s }]`. */
export function overlapsNow(trams) {
  const grid = new Map();
  const bodies = trams.map((tram) => bodyPoints(tram.line, tram.s));
  bodies.forEach((body, id) => body.forEach((p) => {
    const key = cellKey(p.x, p.z);
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push({ id, p });
  }));
  const found = new Map();
  for (const [key, here] of grid) {
    const [cx, cz] = key.split(',').map(Number);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const there = grid.get(`${cx + dx},${cz + dz}`);
      if (!there) continue;
      for (const a of here) for (const b of there) {
        if (a.id >= b.id) continue;
        if (Math.hypot(a.p.x - b.p.x, a.p.z - b.p.z) >= GAP - 1e-6) continue;
        if (a.p.cx * b.p.cx + a.p.cz * b.p.cz < SAME_WAY) continue;
        found.set(`${a.id}|${b.id}`, { a: trams[a.id], b: trams[b.id], x: a.p.x, z: a.p.z });
      }
    }
  }
  return [...found.values()];
}

/**
 * `{ events, byPlace }` over a service day: `tramsAt(lineId, seconds, day)` as `createTimetable` gives it, `lines`
 * the `createLine` results, `stops` `[{ name, x, z }]` to name the places. Each event: `{ keys, x, z, from, to, place }`.
 */
export function measureDay({ lines, tramsAt, day, step = 1, from = 0, to = 86400, stops = [] }) {
  const open = new Map();
  const events = [];
  const close = (id) => { events.push(open.get(id)); open.delete(id); };
  for (let t = from; t < to; t += step) {
    const trams = [];
    for (const line of lines) for (const tram of tramsAt(line.id, t, day)) trams.push({ key: tram.key, line, s: tram.s });
    for (const { a, b, x, z } of overlapsNow(trams)) {
      const id = [a.key, b.key].sort().join(' & ');
      const event = open.get(id);
      if (event && t - event.to <= PAUSE) { event.to = t; event.worst = Math.min(event.worst, 0); continue; }
      if (event) close(id);
      open.set(id, { keys: id, x, z, from: t, to: t });
    }
  }
  for (const id of [...open.keys()]) close(id);
  for (const event of events) event.place = nameOf(event, stops);
  const byPlace = new Map();
  for (const event of events) byPlace.set(event.place, (byPlace.get(event.place) ?? 0) + 1);
  return { events, byPlace: [...byPlace].sort((p, q) => q[1] - p[1]) };
}

function nameOf(event, stops) {
  let best = null;
  let bestDistance = 60;
  for (const stop of stops) {
    const d = Math.hypot(stop.x - event.x, stop.z - event.z);
    if (d < bestDistance) { best = stop.name; bestDistance = d; }
  }
  return best ?? `(${Math.round(event.x / 100) * 100}, ${Math.round(event.z / 100) * 100})`;
}

export function loadData(dataUrl = new URL('../data/', import.meta.url)) {
  const read = (name) => JSON.parse(readFileSync(new URL(name, dataUrl), 'utf8'));
  const linesFile = read('tram-lines.json');
  const lines = linesFile.lines.map(createLine);
  const stops = [];
  for (const raw of linesFile.lines) {
    const line = createLine(raw);
    for (const stop of raw.stops) { const p = line.at(stop.s); stops.push({ name: stop.name, x: p.x, z: p.z }); }
  }
  return { linesFile, lines, stops, timetableFile: read('tram-timetable.json') };
}

const clock = (seconds) => new Date(seconds * 1000).toISOString().slice(11, 19);

async function main() {
  const args = process.argv.slice(2);
  const arg = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : Number(args[i + 1]); };
  const { lines, stops, timetableFile } = loadData();
  const file = args.includes('--no-holds') ? { ...timetableFile, lines: timetableFile.lines.map(({ holds, ...entry }) => entry) } : timetableFile;
  const timetable = createTimetable(file, lines);
  const day = arg('day', 2);
  const result = measureDay({ lines, tramsAt: timetable.tramsAt, day, step: arg('step', 1), from: arg('from', 0), to: arg('to', 86400), stops });
  console.log(`day ${day}: ${result.events.length} overlaps`);
  for (const [place, count] of result.byPlace.slice(0, 25)) console.log(`  ${String(count).padStart(4)}  ${place}`);
  if (args.includes('--json')) console.log(JSON.stringify(result.events.map((e) => ({ ...e, from: clock(e.from), to: clock(e.to) }))));
}

if (process.argv[1] === new URL(import.meta.url).pathname) await main();
