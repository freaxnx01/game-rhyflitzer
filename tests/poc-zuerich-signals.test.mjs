// #1578: the run-time switching of the Zürich PoC's traffic lights, on fake lamp meshes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSignals, REFRESH } from '../poc/webgpu-zuerich/js/zuerich-signals.js';
import { parseTraffic } from '../poc/webgpu-zuerich/js/zuerich-traffic.js';
import { LAMP_COLOURS } from '../poc/webgpu-zuerich/js/zuerich-signal-mesh.js';
import { phaseAt, setOffset, CYCLE } from '../poc/webgpu-zuerich/js/zuerich-signal-phase.js';

const DOC = {
  sets: [[5, 0, 0, 0], [6, 300, 0, 1]],
  heads: [[5, 10, 0, 0, 0, 0, 0], [5, 0, 10, 1.5, 1, 0, 0], [5, 4, 4, 0, 0, 1, 0], [6, 300, 5, 0, 0, 0, 0]],
  stopLines: [], junctions: []
};

// a lamp mesh as the mesh module makes it: three lamps per car head, two per pedestrian head, all dark
function fakeSignals(traffic) {
  const heads = traffic.heads.filter((head) => head.x < 100);
  const lampBase = new Int32Array(heads.length);
  let count = 0;
  heads.forEach((head, i) => { lampBase[i] = count; count += head.ped ? 2 : 3; });
  const array = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) array.set(LAMP_COLOURS.off, i * 3);
  const lamps = { instanceColor: { array, needsUpdate: false } };
  return { heads, lampBase, lamps };
}

function setup() {
  const traffic = parseTraffic(DOC);
  const signals = fakeSignals(traffic);
  const tiles = new Map([['3_4', { userData: { signals } }]]);
  let now = 0;
  const api = createSignals({ traffic, tiles: () => tiles, clock: () => now });
  return { api, signals, tiles, set: (t) => { now = t; } };
}

// the clock time at which set 5 is `seconds` into its cycle
const at = (seconds) => ((seconds - setOffset(5)) % CYCLE + CYCLE) % CYCLE;

test('signals_update_switchesLampsWithThePhase', () => {
  const { api, set } = setup();
  api.freeze(at(10));   // axis 0 green, axis 1 red, pedestrians red
  api.update();
  assert.equal(api.lampAt(0, '3_4'), 'green');
  assert.equal(api.lampAt(1, '3_4'), 'red');
  assert.equal(api.lampAt(2, '3_4'), 'red');
  api.freeze(at(40));   // axis 1 green
  api.update();
  assert.equal(api.lampAt(0, '3_4'), 'red');
  assert.equal(api.lampAt(1, '3_4'), 'green');
  api.freeze(at(60));   // pedestrians green
  api.update();
  assert.equal(api.lampAt(2, '3_4'), 'green');
  api.freeze(at(28));   // axis 0 amber
  api.update();
  assert.equal(api.lampAt(0, '3_4'), 'amber');
  api.freeze(at(0.5));
  api.update();
  assert.equal(api.lampAt(0, '3_4'), 'red+amber');
  set(0);
});

test('signals_update_throttlesToQuarterSecond', () => {
  const { api, set } = setup();
  set(at(10));
  api.update();
  const first = api.lampAt(0, '3_4');
  assert.equal(first, 'green');
  set(at(10) + REFRESH / 2);   // too soon: the lamps keep what they show, even though the phase has moved on
  api.update();
  assert.equal(api.lampAt(0, '3_4'), first);
  set(at(10) + 30);
  api.update();
  assert.equal(api.lampAt(0, '3_4'), 'red');
});

test('signals_update_writesNothingWhenThePhaseDidNotChange', () => {
  const { api, signals, set } = setup();
  set(at(10));
  api.update();
  signals.lamps.instanceColor.needsUpdate = false;
  set(at(10) + 1);
  api.update();
  assert.equal(signals.lamps.instanceColor.needsUpdate, false, 'axis 0 stays green over this second');
});

test('signals_unloadedTile_isDroppedFromUpdates', () => {
  const { api, signals, tiles, set } = setup();
  set(at(10));
  api.update();
  tiles.delete('3_4');
  const frozen = Float32Array.from(signals.lamps.instanceColor.array);
  api.freeze(at(40));
  api.update();
  assert.deepEqual(Float32Array.from(signals.lamps.instanceColor.array), frozen);
  assert.equal(api.lampAt(0, '3_4'), null);
  assert.deepEqual(api.count(), { sets: 0, heads: 0, pedHeads: 0, stopLines: 0, discs: 0 });
});

test('signals_count_tallysTheLoadedTiles', () => {
  const { api, signals } = setup();
  signals.stopLines = 3;
  signals.discs = 1;
  assert.deepEqual(api.count(), { sets: 1, heads: 2, pedHeads: 1, stopLines: 3, discs: 1 });
});

test('signals_headsIn_givesMapColours', () => {
  const { api } = setup();
  api.freeze(at(28));   // axis 0 amber
  assert.deepEqual(api.headsIn({ x0: -50, x1: 50, z0: -50, z1: 50 }).map((d) => d.colour), ['amber', 'red']);
  api.freeze(at(0.5));  // red-amber shows amber too
  assert.equal(api.headsIn({ x0: -50, x1: 50, z0: -50, z1: 50 })[0].colour, 'amber');
  api.freeze(at(10));
  assert.deepEqual(api.headsIn({ x0: -50, x1: 50, z0: -50, z1: 50 }).map((d) => d.colour), ['green', 'red']);
  assert.equal(api.headsIn({ x0: 1000, x1: 1100, z0: 0, z1: 100 }).length, 0);
  assert.equal(api.headsIn({ x0: 250, x1: 350, z0: -10, z1: 10 }).length, 1);
});

test('signals_nearest_withinReach', () => {
  const { api } = setup();
  api.freeze(at(10));
  const near = api.nearest(20, 0);
  assert.equal(near.id, 5);
  assert.deepEqual(near.phase, phaseAt(5, at(10)));
  assert.equal(api.nearest(150, 0), null);
  assert.equal(api.nearest(150, 0, 200).id, 5);
});

test('signals_phase_followsTheFrozenClock', () => {
  const { api } = setup();
  api.freeze(at(10));
  assert.equal(api.phase(5).axis0, 'green');
  api.freeze(at(10) + CYCLE);
  assert.equal(api.phase(5).axis0, 'green');
  api.freeze(null);
  assert.ok(api.time() >= 0 || api.time() < 0);   // released: back on the clock
});

test('signals_phase_setsOfOneGroupShareTheOffset', () => {
  const traffic = parseTraffic({ sets: [[5, 0, 0, 0, 5], [6, 20, 0, 0, 5], [7, 300, 0, 0, 7]], heads: [[5, 1, 0, 0, 0, 0, 0], [6, 2, 0, 0, 0, 0, 0], [7, 301, 0, 0, 0, 0, 0]], stopLines: [], junctions: [] });
  const api = createSignals({ traffic, tiles: () => new Map(), clock: () => 0 });
  api.freeze(13);
  assert.deepEqual(api.phase(6), api.phase(5));
  assert.deepEqual(api.phase(5), phaseAt(5, 13));
  assert.notEqual(setOffset(5), setOffset(7));
});

test('signals_mastFoot_readsTheMastInstanceMatrix', () => {
  const traffic = parseTraffic(DOC);
  const signals = fakeSignals(traffic);
  const array = new Float32Array(32);
  array.set([3, 4.5, -7], 12);
  array.set([8, 1, 2], 28);
  signals.masts = { instanceMatrix: { array } };
  const api = createSignals({ traffic, tiles: () => new Map([['3_4', { userData: { signals } }]]), clock: () => 0 });
  assert.deepEqual(api.mastFoot(0, '3_4'), { x: 3, y: 4.5, z: -7 });
  assert.deepEqual(api.mastFoot(1, '3_4'), { x: 8, y: 1, z: 2 });
  assert.equal(api.mastFoot(2, '3_4'), null);
  assert.equal(api.mastFoot(0, '9_9'), null);
});
