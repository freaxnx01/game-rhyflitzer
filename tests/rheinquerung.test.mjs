// #1686: the two planned Rhine crossings of the future mode -- pure data and deck maths, no DOM, no three.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CROSSING_CFG, CROSSINGS, crossingBoard, crossingDeck, crossingCorridor, pierStations } from '../rheinquerung.js';
import { pontoonHit, pontoonSurfaceAt } from '../pontoon.js';

// a synthetic Rhine: the south bank (z > -400) at 5 m, the north bank at 11 m, the water at 5.5 m
const flat = { ground: (x, z) => (z > -400 ? 5 : 11), water: () => 5.5 };
const segDist = (px, pz, ax, az, bx, bz) => {
  const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
  const t = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / L2)) : 0;
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
};
const polyDist = (pts, x, z) => {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) best = Math.min(best, segDist(x, z, ...pts[i], ...pts[i + 1]));
  return best;
};
// the crossing as one chain, in driving order: south approach, deck, north approach (where there is one)
const chainOf = (c) => [c.approaches[0], [c.a, c.b], ...c.approaches.slice(1)];

test('CROSSINGS_bothCrossings_carryIdSourceAndBusRule', () => {
  assert.deepEqual(CROSSINGS.map((c) => c.id), ['sisseln', 'stein']);
  assert.deepEqual(CROSSINGS.map((c) => c.busOnly), [false, true]);
  assert.deepEqual(CROSSINGS.map((c) => c.board), ['crossingBoardA', 'crossingBoardB']);
  for (const c of CROSSINGS) {
    assert.ok(c.hw > 0 && c.clear > 0, c.id);
    assert.ok(c.approaches.length >= 1, c.id);
    for (const line of chainOf(c)) assert.ok(line.length >= 2 && line.every((p) => p.length === 2), c.id);
  }
});

test('crossingDeck_flatBanks_deckClearsWaterAndRampsWithinGrade', () => {
  const d = crossingDeck(CROSSINGS[0], flat);
  assert.equal(d.deckH, 13.5); assert.equal(d.hNear, 5); assert.equal(d.hFar, 11);
  assert.ok((d.deckH - d.hNear) / d.rampNear <= 0.0601 && (d.deckH - d.hFar) / d.rampFar <= 0.0601);
  assert.ok(Math.abs(pontoonSurfaceAt(d, 0) - 5) < 1e-9 && Math.abs(pontoonSurfaceAt(d, d.len) - 11) < 1e-9);
});

test('crossingDeck_pontoonHit_onDeckYesBesideNo', () => {
  const d = crossingDeck(CROSSINGS[0], flat);
  assert.ok(pontoonHit(d, 1352, -500)); assert.equal(pontoonHit(d, 1352 + 10, -500), null);
});

test('crossingDeck_pontoonShape_isFullyBuiltAndKeepsItsId', () => {
  const d = crossingDeck(CROSSINGS[0], flat);
  assert.equal(d.id, 'sisseln'); assert.equal(d.built, 1); assert.equal(d.dir, 0); assert.equal(d.hw, CROSSINGS[0].hw);
  assert.equal(d.len, 400); assert.equal(d.ux, 0); assert.equal(d.uz, -1); assert.equal(d.nBays, Math.ceil(400 / 6));
  assert.ok(Math.abs(pontoonSurfaceAt(d, d.len / 2) - d.deckH) < 1e-9);   // the plateau spans the water
});

test('crossingDeck_noWaterBelow_fallsBackToTheLowerBank', () => {
  const d = crossingDeck(CROSSINGS[0], { ground: (x, z) => (z > -400 ? 5 : 11), water: () => null });
  assert.equal(d.deckH, 13);   // min(5, 11) + clear 8
});

test('crossingDeck_shortSpan_rampsScaledToFit', () => {
  const d = crossingDeck({ ...CROSSINGS[1], a: [0, 0], b: [0, -100] }, { ground: () => 0, water: () => 0 });
  assert.ok(d.rampNear + d.rampFar <= d.len + 1e-9);
  assert.ok(d.rampNear > 0 && d.rampFar > 0);
});

test('crossingCorridor_approachAndDeck_inside_farAway_outside', () => {
  assert.ok(crossingCorridor(CROSSINGS[0], 1356, -200)); assert.ok(crossingCorridor(CROSSINGS[1], -880, -650));
  assert.ok(!crossingCorridor(CROSSINGS[0], 1400, -500));
});

test('crossingCorridor_pad_widensTheCorridor', () => {
  const c = CROSSINGS[0], x = 1352 + c.hw + 2;
  assert.ok(!crossingCorridor(c, x, -500));
  assert.ok(crossingCorridor(c, x, -500, 4));
});

test('pierStations_keepAwayFromEnds', () => {
  const d = crossingDeck(CROSSINGS[0], flat); const s = pierStations(d);
  assert.ok(s.length >= 7 && s.every((t) => t >= 10 && t <= d.len - 10));
  for (let i = 1; i < s.length; i++) assert.equal(s[i] - s[i - 1], CROSSING_CFG.pierStep);
});

test('crossingBoard_standsBesideItsApproach_facingIt', () => {
  for (const c of CROSSINGS) {
    const b = crossingBoard(c), [, out] = c.boardAt;
    assert.ok(Math.abs(polyDist(c.approaches[0], b.x, b.z) - Math.abs(out)) < 1e-9, c.id);   // exactly `out` metres beside it
    const face = [Math.sin(b.rot + Math.PI / 2), -Math.cos(b.rot + Math.PI / 2)];            // futureBoard's +z face after rotation.y = PI/2 - rot
    const [[ax, az]] = c.approaches[0];
    assert.ok((ax - b.x) * face[0] + (az - b.z) * face[1] > 0, `${c.id}: the board looks away from its approach`);
  }
});

test('CROSSINGS_againstWorld_clearOfBuildingsAndEndsOnRoads', async () => {
  const { readFile } = await import('node:fs/promises');
  const w = JSON.parse(await readFile(new URL('../data/world_hochrhein.json', import.meta.url)));
  for (const c of CROSSINGS) {
    const chain = chainOf(c);
    for (const line of chain) for (const b of w.buildings) for (const v of b.ring) {
      const d = polyDist(line, v[0], v[1]);
      assert.ok(d >= 8, `${c.id}: building ${b.id} is ${d.toFixed(1)} m from the crossing`);
    }
    // the two outer ends of the chain land on an existing road, so the car can drive on and off
    for (const [ex, ez] of [chain[0][0], chain.at(-1).at(-1)]) {
      let best = Infinity;
      for (const r of w.roads) { if (r.bridge) continue; best = Math.min(best, polyDist(r.pts, ex, ez)); }
      assert.ok(best <= 5, `${c.id}: end ${ex}/${ez} is ${best.toFixed(1)} m from the nearest road`);
    }
    // the chain is continuous: every line starts where the one before it ended, so there is no gap to fall through
    for (let i = 1; i < chain.length; i++) assert.deepEqual(chain[i][0], chain[i - 1].at(-1), c.id);
  }
});
