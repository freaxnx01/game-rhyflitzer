// netflag.js — #1164: the rules of Fahnenklau, the keep-away flag game: one car carries the flag on its roof,
// bumping the carrier steals it, the first to hold it 60 s in total wins.
// Pure module: no DOM, no three.js, no RTCPeerConnection, so node --test can import it. game.js wires it up.
// The host owns the game state and broadcasts a `flag` message after every change; every function here returns
// a new game instead of mutating one, and nothing throws on bad input.

import { carContact, BUMP_DY } from './netbump.js';

// The settled numbers of the design (docs/superpowers/specs/2026-12-08-fahnenklau-design.md):
// the win target, the protection after every handover (and for the first stretch after Go), the start countdown.
export const FLAG = { win: 60000, guard: 2500, countdown: 4000 };

// createFlag(lobby, holder, now) — every lobby player starts at 0 ms held. The guard runs from `now`, so at the
// game's start (now = T0, the Go moment) the grid's neighbour cannot steal on the first frame.
export function createFlag(lobby, holder, now) {
  const times = {}, names = {};
  for (const p of lobby.players) { times[p.id] = 0; names[p.id] = p.name; }
  return { holder, guardUntil: now + FLAG.guard, last: now, times, names, over: false, winner: null };
}

// tickFlag(flag, now) — the holder's total grows by now - last, clamped at the win; reaching it ends the game
// with the holder as the winner. A clock that did not move (or ran backwards) adds nothing and loses nothing.
export function tickFlag(flag, now) {
  if (flag.over || !Number.isFinite(now) || now <= flag.last) return flag;
  const ms = Math.min(FLAG.win, flag.times[flag.holder] + (now - flag.last));
  const over = ms >= FLAG.win;
  return { ...flag, times: { ...flag.times, [flag.holder]: ms }, last: now, over, winner: over ? flag.holder : flag.winner };
}

// stealFlag(flag, to, now) — { ok, flag }: a bump hands the flag over. Ticked first, so the old holder keeps
// what it held up to the steal. Refused while the game is over, during the guard, to the holder itself, or to a
// player who is not in the game; the flag comes back ticked either way.
export function stealFlag(flag, to, now) {
  const t = tickFlag(flag, now);
  if (t.over || now < t.guardUntil || to === t.holder || t.times[to] === undefined) return { ok: false, flag: t };
  return { ok: true, flag: { ...t, holder: to, guardUntil: now + FLAG.guard, last: now } };
}

// dropFlagPlayer(flag, id, now) — a player who leaves: the row goes. A leaving holder passes the flag to the
// remaining player with the least time (tie: lower id), with a fresh guard; fewer than two left ends the game
// with the most-time player (tie: lower id) as the winner. A player who is not in the game changes nothing.
export function dropFlagPlayer(flag, id, now) {
  if (flag.over || flag.times[id] === undefined) return flag;
  const t = tickFlag(flag, now);
  const times = {}, names = {};
  for (const k of Object.keys(t.times)) if (Number(k) !== id) { times[k] = t.times[k]; names[k] = t.names[k]; }
  const rest = Object.keys(times).map(Number);
  if (rest.length < 2) {
    const winner = rest.length ? rest.reduce((a, b) => (times[b] > times[a] || (times[b] === times[a] && b < a)) ? b : a, rest[0]) : null;
    return { ...t, times, names, over: true, winner };
  }
  if (flag.holder !== id) return { ...t, times, names };
  const next = rest.reduce((a, b) => (times[b] < times[a] || (times[b] === times[a] && b < a)) ? b : a, rest[0]);
  return { ...t, times, names, holder: next, guardUntil: now + FLAG.guard, last: now };
}

// flagTaker(holderShape, others) — the id of the car the carrier overlaps, or null. others: one { id, shape, dy }
// per other player; a car further above or below than BUMP_DY is no contact (bridge, jump). The deepest overlap
// wins, so a simultaneous double bump picks the stronger one.
export function flagTaker(holderShape, others) {
  let best = null;
  for (const o of others ?? []) {
    if (!o || Math.abs(o.dy ?? 0) > BUMP_DY) continue;
    const hit = carContact(holderShape, o.shape);
    if (hit && (best === null || hit.pen > best.pen)) best = { id: o.id, pen: hit.pen };
  }
  return best === null ? null : best.id;
}

// flagRows(flag) — the standings rows: held time descending, a tie to the lower id, each row marked holder.
export function flagRows(flag) {
  return Object.keys(flag.times).map(Number)
    .sort((a, b) => (flag.times[b] - flag.times[a]) || (a - b))
    .map((id) => ({ id, name: flag.names[id], ms: flag.times[id], holder: id === flag.holder }));
}

// flagTarget(you, holder, positions) — what the arrow points at: a chaser's at the carrier, the carrier's at
// the nearest other car (tie: lower id). positions: Map id -> { x, z }. null when nothing is on the map.
export function flagTarget(you, holder, positions) {
  const mine = positions.get(you);
  if (!mine) return null;
  if (you === holder) {
    let best = null;
    for (const [id, q] of positions) {
      if (id === you) continue;
      const d = Math.hypot(q.x - mine.x, q.z - mine.z);
      if (best === null || d < best.d || (d === best.d && id < best.id)) best = { id, d, q };
    }
    return best === null ? null : { id: best.id, x: best.q.x, z: best.q.z };
  }
  const h = positions.get(holder);
  return h ? { id: holder, x: h.x, z: h.z } : null;
}

// pickFirstHolder(lobby, rng) — a uniformly random player id: who starts with the flag is drawn, not chosen.
export function pickFirstHolder(lobby, rng) {
  const i = Math.min(lobby.players.length - 1, Math.floor(rng() * lobby.players.length));
  return lobby.players[i].id;
}

// flagLocksSwitch(flag) — like raceLocksSwitch: while a Fahnenklau game runs (countdown included, until the
// last view says over) taking off, walking and the loco are locked — a carrier could otherwise fly away
// untouchable (#1115, #1164 A7).
export function flagLocksSwitch(flag) { return !!flag && !flag.view?.over; }

// flagMessage(flag, now) — the host's `flag` message: the holder, the ms of protection left on the flag, whether
// the game is over, and the standings rows in flagRows order (without the per-row holder mark — the top-level
// holder names it).
export function flagMessage(flag, now) {
  return {
    type: 'flag',
    holder: flag.holder,
    guard: Math.round(Math.max(0, flag.guardUntil - now)),
    over: !!flag.over,
    rows: flagRows(flag).map(({ id, name, ms }) => ({ id, name, ms })),
  };
}
