// netsumo.js — #1165: the rules of Sumo, the two-player duel that pushes the other car out of a ring.
// Pure module: no DOM, no three.js, no RTCPeerConnection, so node --test can import it. game.js wires it up.
// The host owns the match state and broadcasts a `sumo` message after every change; every function here returns a
// new match instead of mutating one, and nothing throws on bad input.

// The settled numbers of the design (docs/superpowers/specs/2026-12-06-sumo-mode-design.md):
// a 40 m ring, best of 3, a minute a round, half a second for a double exit, three seconds of verdict banner,
// the start poses 12 m from the centre, a guest pose older than 2 s counts as stale, and an exit claim is only
// believed when one of that guest's last poses was within 3 m of the line.
export const SUMO = { radius: 20, wins: 2, roundMs: 60000, drawMs: 500, bannerMs: 3000, startOff: 12, staleMs: 2000, claimSlack: 3 };

const TIE = 0.5;   // m: at the time limit, two cars this close to equally far from the centre draw

// The curated places a match can stand on, per region. Each is an open, flat circle wide enough for the ring plus a
// margin; tests/netsumo.test.mjs checks every one of them against the world data (#1165 Task 2).
export const SUMO_SPOTS = {
  hochrhein: [
    { n: 'Crash-Platz', x: 780, z: 667 },                 // the flat meadow south-east of the yard (z 740..784, x 590..700): 43 m clear of it; the first pick beside the rows was 8.9 m uneven
    { n: 'Straussenfarm Sisseln', x: 2470, z: -420 },     // the field east of the ostrich paddock, 40 m off its fence
    { n: 'Sisslerfeld West', x: -150, z: 125 },           // open meadow; moved from (-200, 100), which was 2.8 m uneven (flatness checked with __mm.sumoSpots)
    { n: 'Hochrhein Ost', x: 2405, z: 1305 },             // open field; moved from (2180, 1480), which was 11 m uneven
  ],
};

// drawSpot(spots, rng, previous) — the index of the place for the next match. With more than one place the previous
// one is left out, so a rematch always moves; with a single place there is nothing to move to.
export function drawSpot(spots, rng, previous) {
  const pool = spots.map((_, i) => i).filter((i) => i !== previous);
  const pick = pool.length ? pool : spots.map((_, i) => i);
  return pick[Math.min(pick.length - 1, Math.floor(rng() * pick.length))];
}

// ringStart(spot, slot) — the world pose of a slot at the round start: on opposite sides of the centre, startOff
// metres out, each facing the centre. The heading is raceGrid's: forward is +(cos th, sin th).
export function ringStart(spot, slot) {
  const side = slot % 2 ? 1 : -1;
  return [spot.x + side * SUMO.startOff, spot.z, side > 0 ? Math.PI : 0];
}

// isOut(spot, x, z) — the car's centre has crossed the ring line. On the line is still in.
export function isOut(spot, x, z) { return Math.hypot(x - spot.x, z - spot.z) > SUMO.radius; }

// claimPlausible(spot, poses) — the sanity check on a guest's "I am out": one of its buffered poses must at least
// have reached the band around the line (nearPoint's job for a checkpoint). A car in the middle cannot be out.
export function claimPlausible(spot, poses) {
  return poses.some((q) => Math.hypot(q.x - spot.x, q.z - spot.z) >= SUMO.radius - SUMO.claimSlack);
}

// createMatch(spotIndex) — a fresh best-of-3 at that place, waiting for the first countdown.
export function createMatch(spot) { return { spot, round: 1, score: [0, 0], phase: 'count', outs: [] }; }

// noteOut(match, slot, now) — the host stamps an exit on its own clock. Only the first exit of a slot counts.
export function noteOut(match, slot, now) {
  if (match.outs.some((o) => o.slot === slot)) return match;
  return { ...match, outs: [...match.outs, { slot, at: now }] };
}

// judge(match, now, fightStart, dists, fresh) — what the round looks like at `now` (host clock): a verdict, or null
// while it is still open. dists = the two centre distances, fresh = both poses are younger than staleMs.
// After the first exit the host waits drawMs, so a near-simultaneous second exit can still turn the round into a draw.
// The time limit needs fresh poses: with a stale guest pose the host waits instead of inventing a winner.
export function judge(match, now, fightStart, dists, fresh) {
  const [first, second] = [...match.outs].sort((a, b) => a.at - b.at);
  if (first && second && second.at - first.at < SUMO.drawMs) return { verdict: 'draw' };
  if (first && now - first.at >= SUMO.drawMs) return { verdict: 'won', winner: first.slot === 0 ? 1 : 0 };
  if (now - fightStart < SUMO.roundMs || !fresh) return { verdict: null };
  if (Math.abs(dists[0] - dists[1]) < TIE) return { verdict: 'draw' };
  return { verdict: 'won', winner: dists[0] < dists[1] ? 0 : 1 };
}

// applyVerdict(match, v) — the verdict booked: a draw replays the same round, a win scores and moves on, and the
// second win of a player ends the match.
export function applyVerdict(match, v) {
  if (v.verdict === 'draw') return { ...match, phase: 'draw', outs: [] };
  const score = [...match.score];
  score[v.winner]++;
  const over = score[v.winner] >= SUMO.wins;
  return { ...match, phase: over ? 'over' : 'won', score, winner: v.winner, outs: [], round: over ? match.round : match.round + 1 };
}

// forfeit(match, leaverSlot) — one player is gone, so the other takes the match; the result screen says so.
export function forfeit(match, leaverSlot) {
  return { ...match, phase: 'over', winner: leaverSlot === 0 ? 1 : 0, forfeit: true };
}
