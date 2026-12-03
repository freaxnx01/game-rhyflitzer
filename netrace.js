// netrace.js — #834: the lobby state of the multiplayer race (part 1 of the state machine; countdown and racing follow with #837).
// Pure module: no DOM, no three.js, no RTCPeerConnection, so node --test can import it. The host owns the state and
// broadcasts a `lobby` message after every change; every function here returns a new lobby instead of mutating one.

import { powerClass } from './carselect.js';
import { MAX_PLAYERS, CP_MAX } from './netcodec.js';
import { uniqueFunnyName } from './netnames.js';

// carFits(cls, def) — may this vehicle be driven in this class? 'all' takes every one.
export function carFits(cls, def) { return cls === 'all' || powerClass(def) === cls; }

const newPlayer = (id, name) => ({ id, name, car: null, paint: null, ready: false });

// createLobby(region, hostName) — the host is player 0 and the class starts at 'all'
export function createLobby(region, hostName) {
  return { region, cls: 'all', players: [newPlayer(0, hostName)] };
}

// admitHello(lobby, name, running, { custom, pool, rnd }) — { lobby, id } for a hello that may join, or { deny } when a
// session already runs ('started') or the lobby is full. A non-custom name that clashes (any case) with a name in the
// lobby is swapped for a free pool name (#979); a custom name always stays.
export function admitHello(lobby, name, running, { custom = true, pool = [], rnd } = {}) {
  if (running) return { deny: 'started' };
  const taken = lobby.players.map((p) => p.name);
  const clash = taken.some((t) => t.trim().toLowerCase() === name.trim().toLowerCase());
  const final = !custom && clash && pool.length ? uniqueFunnyName(pool, taken, rnd) : name;
  return addPlayer(lobby, final) || { deny: 'full' };
}

// addPlayer(lobby, name) — { lobby, id } with the lowest free id, or null when the lobby is full
export function addPlayer(lobby, name) {
  const taken = new Set(lobby.players.map((p) => p.id));
  const id = [...Array(MAX_PLAYERS).keys()].find((i) => !taken.has(i));
  if (id === undefined) return null;
  return { lobby: { ...lobby, players: [...lobby.players, newPlayer(id, name)] }, id };
}

export function removePlayer(lobby, id) {
  return { ...lobby, players: lobby.players.filter((p) => p.id !== id) };
}

const mapPlayer = (lobby, id, change) => ({ ...lobby, players: lobby.players.map((p) => (p.id === id ? change(p) : p)) });

// setClass(lobby, cls, defs) — the host's class; a car that no longer fits is dropped together with its ready flag
export function setClass(lobby, cls, defs) {
  const drop = (p) => (p.car && !carFits(cls, defs[p.car]) ? { ...p, car: null, paint: null, ready: false } : p);
  return { ...lobby, cls, players: lobby.players.map(drop) };
}

// pickCar(lobby, id, car, paint, defs) — { ok: true, lobby } or { ok: false, lobby, reason: 'class' }
export function pickCar(lobby, id, car, paint, defs) {
  if (!carFits(lobby.cls, defs[car])) return { ok: false, lobby, reason: 'class' };
  return { ok: true, lobby: mapPlayer(lobby, id, (p) => ({ ...p, car, paint })) };
}

// setReady(lobby, id, on) — ready counts only with a car picked
export function setReady(lobby, id, on) {
  return mapPlayer(lobby, id, (p) => ({ ...p, ready: on && p.car !== null }));
}

// canStart(lobby) — at least two players and every one of them ready
export function canStart(lobby) {
  return lobby.players.length >= 2 && lobby.players.every((p) => p.ready);
}

// lobbyMessage(lobby, you) — the `lobby` message as one peer sees it; `you` tells that peer which row is its own
export function lobbyMessage(lobby, you, course = 'turn') {
  return {
    type: 'lobby', you, region: lobby.region, cls: lobby.cls, course,
    players: lobby.players.map((p) => ({ id: p.id, name: p.name, car: p.car, paint: p.paint, ready: p.ready })),
  };
}

// ---- #837 part a: the race rules (countdown, host-checked checkpoints, position, result) ----
// Pure state: cps = checkpoint count, firstFin = host-clock ms of the first finish (or null), over, racers.
// Every function returns a new race instead of mutating one; nothing throws on bad input.
export const RACE = { countdown: 4000, dnf: 60000, radius: 7, slack: 15, maxMs: 3600000, row: 8, half: 2 };

// raceGrid([x, z, th], slot) — the world pose of grid slot = lobby id. Two abreast, 4 m apart (±2 m),
// rows 8 m back, slot 0 front left. The pose is rotated by th around (x, z); a 0 heading puts row 0 on START.
export function raceGrid([x, z, th], slot) {
  const back = RACE.row * Math.floor(slot / 2), side = slot % 2 ? RACE.half : -RACE.half;
  return [x - Math.cos(th) * back - Math.sin(th) * side, z - Math.sin(th) * back + Math.cos(th) * side, th];
}

// Racer { id, name, times, mask, st }; race { cps, firstFin, over, racers }. st ∈ run/fin/dnf.
const settle = (race) => ({ ...race, over: race.racers.every((p) => p.st !== 'run') });
const withRacer = (race, id, change) => settle({ ...race, racers: race.racers.map((p) => (p.id === id ? change(p) : p)) });
const runner = (race, id) => race.racers.find((p) => p.id === id && p.st === 'run');
const okTime = (t) => Number.isFinite(t) && t >= 0 && t <= RACE.maxMs;
const stamp = (p, t) => [...p.times, Math.max(p.times[p.times.length - 1] ?? 0, t)];

// createRace(lobby, cps) — every lobby player starts running with an empty pass log; cps = checkpoint count.
// cps is clamped to CP_MAX (imported from netcodec.js): the wire-layer cp/cpno validators reject any
// i > CP_MAX, so a higher count would leave higher-indexed checkpoints unvalidatable; and
// (1 << cps) / (1 << cps) - 1 wrap under JS's 32-bit signed bitwise semantics past 30, so the
// clamp also keeps the checkpoint bitmask math valid for every accepted cps.
export function createRace(lobby, cps) {
  const safe = Math.max(0, Math.min(cps, CP_MAX));
  return { cps: safe, firstFin: null, over: false, racers: lobby.players.map((p) => ({ id: p.id, name: p.name, times: [], mask: 0, st: 'run' })) };
}

// acceptCp(race, id, i, t, near) — { ok, race }: a checkpoint pass the host accepts only when the racer is
// still running, `near` (the host found a buffered pose of that racer close enough), t is a real time, i is a
// real checkpoint that racer has not passed yet (any order). The stored time is clamped to ≥ the previous pass.
export function acceptCp(race, id, i, t, near) {
  const p = runner(race, id);
  if (!p || !near || !okTime(t) || !Number.isInteger(i) || i < 0 || i >= race.cps || p.mask & (1 << i)) return { ok: false, race };
  return { ok: true, race: withRacer(race, id, (q) => ({ ...q, times: stamp(q, t), mask: q.mask | (1 << i) })) };
}

// acceptFinish(race, id, t, near, now) — { ok, race }: the finish needs every checkpoint passed and a near pose.
// firstFin keeps the host-clock ms of the first accepted finish; over follows settle (no one still running).
export function acceptFinish(race, id, t, near, now) {
  const p = runner(race, id);
  if (!p || !near || !okTime(t) || p.mask !== (1 << race.cps) - 1) return { ok: false, race };
  const next = withRacer(race, id, (q) => ({ ...q, times: stamp(q, t), st: 'fin' }));
  return { ok: true, race: { ...next, firstFin: race.firstFin ?? now } };
}

// dropRacer(race, id) — a bye/peer-state drop marks a running racer DNF; settle sets over when nobody runs.
export function dropRacer(race, id) { return runner(race, id) ? withRacer(race, id, (q) => ({ ...q, st: 'dnf' })) : race; }

// tickRace(race, now) — 60 s after the first finish, everyone still running goes DNF; otherwise the race stands.
export function tickRace(race, now) {
  if (race.firstFin === null || now - race.firstFin < RACE.dnf) return race;
  return settle({ ...race, racers: race.racers.map((p) => (p.st === 'run' ? { ...p, st: 'dnf' } : p)) });
}

// nearPoint(poses, pt) — the host found a buffered pose (last second) within radius + slack of the point (x/z only).
export function nearPoint(poses, pt) { return poses.some((q) => Math.hypot(q.x - pt.x, q.z - pt.z) <= RACE.radius + RACE.slack); }

// #1169: after a refused finish the gate stays shut for this car until it has left the finish radius once,
// otherwise a guest parked in the gate asks the host again on every step.
export function finishHeld(held, dist) { return held && dist < RACE.radius; }

// standings(rows) — the pure ranking every device applies to the same board rows, so the order is identical
// everywhere: 1) finished by finish time, 2) running by more passes then earlier last pass, 3) DNF by more
// passes. A tie goes to the lower id. Each row gains pos (1-based) and gap; the leader shows -second's gap.
const GROUP = { fin: 0, run: 1, dnf: 2 };
const last = (r) => r.times[r.times.length - 1] ?? Infinity;
function compare(a, b) {
  if (GROUP[a.st] !== GROUP[b.st]) return GROUP[a.st] - GROUP[b.st];
  if (a.st !== 'fin' && a.times.length !== b.times.length) return b.times.length - a.times.length;
  if (a.st !== 'dnf' && last(a) !== last(b)) return last(a) - last(b);
  return a.id - b.id;
}
const gapTo = (r, ahead) => (r.times.length && ahead.times.length >= r.times.length ? last(r) - ahead.times[r.times.length - 1] : null);
export function standings(rows) {
  const s = [...rows].sort(compare).map((r, k) => ({ ...r, pos: k + 1, gap: null }));
  for (let k = 1; k < s.length; k++) s[k].gap = gapTo(s[k], s[k - 1]);
  if (s.length > 1 && s[1].gap !== null) s[0].gap = -s[1].gap;
  return s;
}

// nextCheckpoint(mask, cps, pos) — index of the nearest checkpoint the racer has not passed (any order), or -1 when all are passed.
export function nextCheckpoint(mask, cps, pos) {
  let best = -1, bestD = Infinity;
  cps.forEach((c, i) => {
    if (mask & (1 << i)) return;
    const d = Math.hypot(c.x - pos.x, c.z - pos.z);
    if (d < bestD) { bestD = d; best = i; }
  });
  return best;
}

// opponentRows(rows, you, cps, finish, posOf) — one entry per opponent for the HUD list (#1119): done/total checkpoints and the
// straight-line metres to the next target (the nearest open checkpoint, the finish once all are passed). dist is null for a racer
// who is not running or whose pose is unknown. posOf(id) returns { x, z } or null.
export function opponentRows(rows, you, cps, finish, posOf) {
  return [...rows].filter((r) => r.id !== you).sort((a, b) => a.id - b.id)
    .map((r) => ({ id: r.id, name: r.name, st: r.st, ...progress(r, cps, finish, posOf) }));
}

// progress(r, cps, finish, posOf) — how far a racer has come: passed checkpoints and the straight-line metres to the next target.
function progress(r, cps, finish, posOf) {
  const mask = r.mask ?? 0, pos = r.st === 'run' ? posOf(r.id) : null;
  const done = cps.filter((_, i) => mask & (1 << i)).length;
  let dist = null;
  if (pos) {
    const i = nextCheckpoint(mask, cps, pos), target = i < 0 ? finish : cps[i];
    dist = Math.round(Math.hypot(target.x - pos.x, target.z - pos.z));
  }
  return { done, total: cps.length, dist };
}

// standingsRows(rows, you, cps, finish, posOf) — #1281: every player in standings order with place, gap and checkpoint
// progress for the standings panel; `you` marks the own row. Same dist rule as opponentRows.
export function standingsRows(rows, you, cps, finish, posOf) {
  return standings(rows).map((r) => ({ id: r.id, name: r.name, pos: r.pos, st: r.st, gap: r.gap, you: r.id === you, ...progress(r, cps, finish, posOf) }));
}

// boardRows(race) — the rows of a `board` message: id, name, times, st, mask (which checkpoints were passed, for the opponent list #1119).
export function boardRows(race) { return race.racers.map(({ id, name, times, st, mask }) => ({ id, name, times, st, mask })); }

// #1115: while a network race runs (countdown included, until the board says over) taking off, walking and the loco are locked
export function raceLocksSwitch(race) { return !!race && !race.over; }
