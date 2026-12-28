// #1578: the switching of the Zürich PoC's traffic lights at run time. Every 0.25 s of clock time each loaded tile's lamps take
// the colours of their set's phase (zuerich-signal-phase.js, the one pure `phaseAt`): the lamp instances' colours are rewritten,
// and only the heads whose lit lamps changed. The same phase gives the map its dots, the debug window its line and the page's
// test hooks (`__poc.signals`) their answers. Pure apart from the typed arrays it writes: no three.js, no DOM.
import { phaseAt, lampStates, lampColour, CYCLE } from './zuerich-signal-phase.js';
import { LAMP_COLOURS, lampCount, lampSlot, seatDeckHeads } from './zuerich-signal-mesh.js';
import { EMPTY_TRAFFIC, setsById } from './zuerich-traffic.js';

/** s of clock time between two lamp updates. */
export const REFRESH = 0.25;
const MAP_CELL = 128;
const SLOTS = ['red', 'amber', 'green'];

const cellKey = (x, z) => `${Math.floor(x / MAP_CELL)},${Math.floor(z / MAP_CELL)}`;

// The lit lamps of a head as a bit mask: red 1, amber 2, green 4.
function maskOf(head, phase) {
  const lit = lampStates(head, phase);
  return (lit.red ? 1 : 0) | (lit.amber ? 2 : 0) | (lit.green ? 4 : 0);
}

const nameOf = (mask) => ({ 0: 'off', 1: 'red', 2: 'amber', 3: 'red+amber', 4: 'green' })[mask] ?? 'off';

/**
 * `traffic` is the parsed document (zuerich-traffic.js), `tiles()` the loaded tile groups by id (Map<id, THREE.Group>; a group
 * holds `userData.signals` when its tile has any), `clock()` the clock in seconds. Returns { update, freeze, phase, count, mastFoot, lampAt,
 * headsIn, nearest, time }. The clock is shared by every set (each set adds its own offset, zuerich-signal-phase.js).
 */
export function createSignals({ traffic = EMPTY_TRAFFIC, tiles = () => new Map(), clock = () => performance.now() / 1000 } = {}) {
  const sets = setsById(traffic);
  const byCell = new Map();
  for (const head of traffic.heads) {
    if (head.ped) continue;
    const key = cellKey(head.x, head.z);
    if (!byCell.has(key)) byCell.set(key, []);
    byCell.get(key).push(head);
  }
  const shown = new WeakMap();   // lamp mesh -> the bit mask last written per head
  let frozen = null;
  let lastUpdate = -Infinity;
  let dirty = true;

  const time = () => frozen ?? clock();
  // sets of one junction area share the offset of their group (zuerich-traffic.js `group`), so their lamps agree
  const phaseOf = (setId) => phaseAt(sets.get(setId)?.group ?? setId, time());

  function signalsOf(group) {
    return group?.userData?.signals ?? null;
  }

  function writeHead(signals, index, mask, colours) {
    const head = signals.heads[index];
    const base = signals.lampBase[index];
    for (let n = 0; n < lampCount(head); n++) {
      const slot = lampSlot(head, n);
      const lit = (mask & (1 << SLOTS.indexOf(slot))) !== 0;
      colours.set(lit ? LAMP_COLOURS[slot] : LAMP_COLOURS.off, (base + n) * 3);
    }
  }

  function updateTile(signals, phases) {
    const mesh = signals.lamps;
    if (!mesh?.instanceColor) return;
    let last = shown.get(mesh);
    if (!last) {
      last = new Int8Array(signals.heads.length).fill(-1);
      shown.set(mesh, last);
    }
    let changed = false;
    signals.heads.forEach((head, index) => {
      if (!phases.has(head.set)) phases.set(head.set, phaseOf(head.set));
      const mask = maskOf(head, phases.get(head.set));
      if (mask === last[index]) return;
      last[index] = mask;
      writeHead(signals, index, mask, mesh.instanceColor.array);
      changed = true;
    });
    if (changed) mesh.instanceColor.needsUpdate = true;
  }

  return {
    /** Writes the lamps of the loaded tiles for the clock's phase, at most every REFRESH seconds (at once after `freeze`). */
    update() {
      const now = time();
      if (!dirty && Math.abs(now - lastUpdate) < REFRESH) return;
      dirty = false;
      lastUpdate = now;
      const phases = new Map();
      for (const group of tiles().values()) {
        const signals = signalsOf(group);
        if (!signals) continue;
        seatDeckHeads(signals);   // a deck that arrived after this tile was built
        updateTile(signals, phases);
      }
    },
    /** Pins the clock to `t` seconds, or releases it (null). */
    freeze(t) {
      frozen = t === null || t === undefined ? null : Number(t);
      dirty = true;
    },
    time,
    phase: phaseOf,
    /** What is loaded now: sets, car heads, pedestrian heads, stop lines and discs of the tiles in the world. */
    count() {
      const total = { sets: 0, heads: 0, pedHeads: 0, stopLines: 0, discs: 0 };
      const setIds = new Set();
      for (const group of tiles().values()) {
        const signals = signalsOf(group);
        if (!signals) continue;
        for (const head of signals.heads) {
          setIds.add(head.set);
          if (head.ped) total.pedHeads++;
          else total.heads++;
        }
        total.stopLines += signals.stopLines ?? 0;
        total.discs += signals.discs ?? 0;
      }
      total.sets = setIds.size;
      return total;
    },
    /** Where the mast of head `index` of tile `tileId` stands: { x, y, z } (its foot, world metres), null where the tile or head is not loaded. */
    mastFoot(index, tileId) {
      const array = signalsOf(tiles().get(tileId))?.masts?.instanceMatrix?.array;
      if (!array || index < 0 || index * 16 + 14 >= array.length) return null;
      return { x: array[index * 16 + 12], y: array[index * 16 + 13], z: array[index * 16 + 14] };
    },
    /** The lit lamps of head `index` of tile `tileId` as drawn ('red', 'red+amber', 'amber', 'green', or 'off'); null where the tile or head is not loaded. */
    lampAt(index, tileId) {
      const signals = signalsOf(tiles().get(tileId));
      const head = signals?.heads[index];
      if (!head || !signals.lamps?.instanceColor) return null;
      const array = signals.lamps.instanceColor.array;
      let mask = 0;
      for (let n = 0; n < lampCount(head); n++) {
        const at = (signals.lampBase[index] + n) * 3;
        const lit = [0, 1, 2].some((k) => array[at + k] !== Math.fround(LAMP_COLOURS.off[k]));   // the array is float32
        if (lit) mask |= 1 << SLOTS.indexOf(lampSlot(head, n));
      }
      return nameOf(mask);
    },
    /** The car heads in `box` ({ x0, x1, z0, z1 }) with their colour now ('red' | 'amber' | 'green'), for the maps. */
    headsIn(box) {
      const out = [];
      const phases = new Map();
      for (let i = Math.floor(box.x0 / MAP_CELL); i <= Math.floor(box.x1 / MAP_CELL); i++) {
        for (let j = Math.floor(box.z0 / MAP_CELL); j <= Math.floor(box.z1 / MAP_CELL); j++) {
          for (const head of byCell.get(`${i},${j}`) ?? []) {
            if (head.x < box.x0 || head.x > box.x1 || head.z < box.z0 || head.z > box.z1) continue;
            if (!phases.has(head.set)) phases.set(head.set, phaseOf(head.set));
            out.push({ x: head.x, z: head.z, colour: lampColour(head, phases.get(head.set)) });
          }
        }
      }
      return out;
    },
    /** The nearest set within `reach` metres of (x, z): { id, kind, distance, phase }, or null. */
    nearest(x, z, reach = 60) {
      let best = null;
      for (const set of sets.values()) {
        const distance = Math.hypot(set.x - x, set.z - z);
        if (distance <= reach && (!best || distance < best.distance)) best = { id: set.id, kind: set.kind, distance, phase: phaseOf(set.id) };
      }
      return best;
    },
    cycle: CYCLE
  };
}
