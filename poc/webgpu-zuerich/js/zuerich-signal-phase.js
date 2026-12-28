// #1578: the switching of the Zürich PoC's traffic lights -- one invented phase table for every set, shifted per set by a hash of
// its id so neighbouring junctions are not in lockstep. The City of Zürich publishes no signal plans: the timing is fiction, and
// anything built on it (red-light detection, stage 3) inherits that. Pure: no three.js, no DOM, so node --test can load it and the
// map, the lamps and a later rule layer all read one `phaseAt`.

/** s: the length of one signal cycle. */
export const CYCLE = 70;

/** The table: from and to in seconds into the cycle; every lamp group not named is red. */
export const PHASES = Object.freeze([
  Object.freeze({ from: 0, to: 1, axis0: 'redAmber', axis1: 'red', ped: 'red' }),
  Object.freeze({ from: 1, to: 27, axis0: 'green', axis1: 'red', ped: 'red' }),
  Object.freeze({ from: 27, to: 30, axis0: 'amber', axis1: 'red', ped: 'red' }),
  Object.freeze({ from: 30, to: 32, axis0: 'red', axis1: 'red', ped: 'red' }),
  Object.freeze({ from: 32, to: 33, axis0: 'red', axis1: 'redAmber', ped: 'red' }),
  Object.freeze({ from: 33, to: 51, axis0: 'red', axis1: 'green', ped: 'red' }),
  Object.freeze({ from: 51, to: 54, axis0: 'red', axis1: 'amber', ped: 'red' }),
  Object.freeze({ from: 54, to: 56, axis0: 'red', axis1: 'red', ped: 'red' }),
  Object.freeze({ from: 56, to: 66, axis0: 'red', axis1: 'red', ped: 'green' }),
  Object.freeze({ from: 66, to: 70, axis0: 'red', axis1: 'red', ped: 'red' })
]);

const ALL_RED = Object.freeze({ axis0: 'red', axis1: 'red', ped: 'red' });

/** The phase `tc` seconds into the cycle (any real number: it is wrapped). */
export function phaseAtCycle(tc) {
  const wrapped = ((tc % CYCLE) + CYCLE) % CYCLE;
  const row = PHASES.find((phase) => wrapped >= phase.from && wrapped < phase.to);
  return row ? { axis0: row.axis0, axis1: row.axis1, ped: row.ped } : ALL_RED;
}

/** A set's offset into the cycle, a whole second in [0, CYCLE): a 32-bit integer hash of its id. */
export function setOffset(id) {
  let h = Math.imul((Number(id) | 0) ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) % CYCLE;
}

/** The phase of set `setId` at clock time `t` seconds: { axis0, axis1, ped }, each of 'red' | 'redAmber' | 'green' | 'amber' (ped: 'red' | 'green'). */
export function phaseAt(setId, t) {
  return phaseAtCycle(t + setOffset(setId));
}

/** Which lamps of `head` ({ axis, ped }) are lit in `phase`: { red, amber, green } booleans; a pedestrian head has red and green only. */
export function lampStates(head, phase) {
  if (head.ped) return { red: phase.ped !== 'green', amber: false, green: phase.ped === 'green' };
  const state = head.axis === 0 ? phase.axis0 : phase.axis1;
  return { red: state === 'red' || state === 'redAmber', amber: state === 'amber' || state === 'redAmber', green: state === 'green' };
}

/** The state of a car head as one word for the map and the hooks: 'red', 'amber' (also red-amber, which is about to turn green), 'green'. */
export function lampColour(head, phase) {
  if (head.ped) return phase.ped === 'green' ? 'green' : 'red';
  const state = head.axis === 0 ? phase.axis0 : phase.axis1;
  return state === 'redAmber' ? 'amber' : state;
}
