// #1686: the two planned Rhine crossings of the future mode -- pure data and deck maths, no DOM, no three.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CROSSING_CFG, CROSSINGS, crossingBoard, crossingDeck, crossingClearsRect, crossingCorridor, crossingFieldBands, crossingSigns, deckShell, pierStations, shellStations } from '../rheinquerung.js';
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

// #1740: the decorative no-car sign at both ends of the bus/bike crossing B -- a Fahrverbot disc with a
// „Bus, Velo gestattet" plate, on the driver's right, facing the traffic driving onto the crossing
test('crossingSigns_roadCrossing_hasNoSign', () => {
  assert.deepEqual(crossingSigns(CROSSINGS.find((c) => c.id === 'sisseln')), []);
  assert.deepEqual(crossingSigns({ ...CROSSINGS[1], signAt: undefined }), []);
});

test('crossingSigns_busCrossing_oneSignAtEachEndBesideTheRoadFacingIncomingTraffic', () => {
  const c = CROSSINGS.find((k) => k.id === 'stein');
  assert.deepEqual(c.signAt, [4, 1.5]);
  const [south, north] = crossingSigns(c);
  const [[sx, sz], [tx, tz]] = c.approaches[0], sl = Math.hypot(tx - sx, tz - sz);
  const u0 = [(tx - sx) / sl, (tz - sz) / sl];
  const len = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1]), u = [(c.b[0] - c.a[0]) / len, (c.b[1] - c.a[1]) / len];
  const side = c.hw + 1.5;
  // south: 4 m up the approach, 1.5 m past the kerb on the right of northbound traffic, face looking back south
  assert.ok(Math.abs(south.x - (sx + u0[0] * 4 - u0[1] * side)) < 1e-9 && Math.abs(south.z - (sz + u0[1] * 4 + u0[0] * side)) < 1e-9);
  assert.ok(Math.cos(south.rot) * -u0[0] + Math.sin(south.rot) * -u0[1] > 0.999);
  // north: 4 m beyond the deck end b, on the right of southbound traffic, face looking north
  assert.ok(Math.abs(north.x - (c.b[0] + u[0] * 4 + u[1] * side)) < 1e-9 && Math.abs(north.z - (c.b[1] + u[1] * 4 - u[0] * side)) < 1e-9);
  assert.ok(Math.cos(north.rot) * u[0] + Math.sin(north.rot) * u[1] > 0.999);
  // never on the carriageway
  for (const s of [south, north]) assert.equal(crossingCorridor(c, s.x, s.z), false);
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

// #1754: the closed deck shell -- a box girder and two parapet walls, so the deck is solid from the side and from below
// a synthetic deck with ramps: 200 m, hw 4, ramps 40 / 30 m, flat at 12 between, banks at 6 and 8
const shellDeck = { a: [0, 0], b: [200, 0], len: 200, ux: 1, uz: 0, hw: 4, deckH: 12, hNear: 6, hFar: 8, rampNear: 40, rampFar: 30 };
const shellH = (t) => (t < 40 ? 6 + 6 * t / 40 : t > 170 ? 8 + 4 * (200 - t) / 30 : 12);
const tris = (pos) => { const out = []; for (let i = 0; i < pos.length; i += 9) out.push([pos.slice(i, i + 3), pos.slice(i + 3, i + 6), pos.slice(i + 6, i + 9)]); return out; };
const sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];

test('shellStations_DeckWithRamps_IncludesBothRampEndsAndEnds', () => {
  const s = shellStations(shellDeck);
  for (const t of [0, 40, 170, 200]) assert.ok(s.some((u) => Math.abs(u - t) < 1e-9), `missing ${t}`);
  for (let i = 1; i < s.length; i++) { assert.ok(s[i] > s[i - 1]); assert.ok(s[i] - s[i - 1] <= CROSSING_CFG.shellStep + 1e-9); }
});

test('deckShell_EveryTriangle_WindingMatchesOutwardNormal', () => {
  const sh = deckShell(shellDeck, shellH);
  for (const part of [sh.girder, sh.parapets]) {
    assert.equal(part.pos.length, part.nrm.length);
    tris(part.pos).forEach(([A, B, C], i) => {
      const g = cross(sub(B, A), sub(C, A)), n = part.nrm.slice(i * 9, i * 9 + 3);
      assert.ok(Math.hypot(...g) > 1e-9, `degenerate triangle ${i}`);
      assert.ok(dot(g, n) > 0, `triangle ${i} winds against its normal`);
      assert.ok(Math.abs(Math.hypot(...n) - 1) < 1e-6);
    });
  }
});

test('deckShell_GirderSides_PointOutwardAndHorizontalOnFlat', () => {
  const sh = deckShell(shellDeck, shellH), ys = [];
  tris(sh.girder.pos).forEach(([A, B, C], i) => {
    const n = sh.girder.nrm.slice(i * 9, i * 9 + 3), mz = (A[2] + B[2] + C[2]) / 3, mx = (A[0] + B[0] + C[0]) / 3;
    if (mx < 50 || mx > 160) return;                                    // flat part only
    if (Math.abs(n[2]) > 0.99) { assert.equal(Math.sign(n[2]), Math.sign(mz)); assert.ok(Math.abs(n[1]) < 1e-6); assert.ok(Math.abs(n[0]) < 1e-6); }
    if (n[1] < -0.99) ys.push(A[1], B[1], C[1]);
  });
  assert.ok(ys.length > 0, 'no underside');
  for (const y of ys) assert.ok(Math.abs(y - (12 - 1.3)) < 1e-9, `underside at ${y}`);
});

test('deckShell_GirderUnderside_MeetsPierTopOnRamps', () => {
  const sh = deckShell(shellDeck, shellH);
  tris(sh.girder.pos).forEach(([A, B, C], i) => {
    const n = sh.girder.nrm.slice(i * 9, i * 9 + 3);
    if (n[1] > -0.9) return;
    for (const v of [A, B, C]) assert.ok(Math.abs(v[1] - (shellH(v[0]) - 1.3)) < 1e-9);
  });
});

test('deckShell_GirderTop_SitsOnSurfaceUnderRoadStrip', () => {
  const sh = deckShell(shellDeck, shellH); let n0 = 0;
  tris(sh.girder.pos).forEach(([A, B, C], i) => {
    if (sh.girder.nrm[i * 9 + 1] < 0.9) return; n0++;
    for (const v of [A, B, C]) { assert.ok(Math.abs(v[1] - shellH(v[0])) < 1e-9); assert.ok(Math.abs(Math.abs(v[2]) - 4.7) < 1e-9); }
  });
  assert.ok(n0 > 0, 'no girder top');
});

test('deckShell_Parapets_UprightWallsOnColliderLine', () => {
  const sh = deckShell(shellDeck, shellH), inner = new Set();
  tris(sh.parapets.pos).forEach(([A, B, C], i) => {
    const n = sh.parapets.nrm.slice(i * 9, i * 9 + 3), mz = (A[2] + B[2] + C[2]) / 3;
    if (n[1] > 0.9) for (const v of [A, B, C]) assert.ok(Math.abs(v[1] - (shellH(v[0]) + 1.0)) < 1e-9);   // top
    if (Math.abs(n[2]) > 0.99 && Math.sign(n[2]) !== Math.sign(mz)) for (const v of [A, B, C]) inner.add(Math.abs(v[2]).toFixed(6));
  });
  assert.deepEqual([...inner], ['4.200000']);                           // hw + 0.4 - parapetT / 2
});

test('deckShell_ShortDeckRampsMeet_NoDegenerateTriangles', () => {
  const d = { ...shellDeck, len: 12, b: [12, 0], rampNear: 6, rampFar: 6 };
  const h = (t) => 6 + Math.min(t, 12 - t);
  for (const part of Object.values(deckShell(d, h))) tris(part.pos).forEach(([A, B, C]) => assert.ok(Math.hypot(...cross(sub(B, A), sub(C, A))) > 1e-9));
});

// #1754: a building standing in a planned crossing's lane is cleared for it, exactly as a tree is (#1686). #1738 put
// every building of Stein and the Bad Säckingen Kernstadt into the world, several of them right on the Stein
// crossing's approach -- they walled the new road off, so the car could not reach the deck at all.
const steinCrossing = CROSSINGS[1];
const rectAt = (x, z, w = 10, d = 8, rot = 0) => [x, z, w, d, rot];

test('crossingClearsRect_FootprintOnTheApproach_IsCleared', () => {
  // the spot the scripted drive starts from, on the Stein approach
  assert.ok(crossingClearsRect(steinCrossing, rectAt(-844.1, -334)));
  assert.ok(crossingClearsRect(steinCrossing, rectAt(-880, -650)));            // over the deck itself
});

test('crossingClearsRect_FootprintFarFromEveryLane_Stands', () => {
  assert.ok(!crossingClearsRect(steinCrossing, rectAt(-700, -334)));
  assert.ok(!crossingClearsRect(CROSSINGS[0], rectAt(1500, -500)));
});

test('crossingClearsRect_CornerReachesTheLane_WholeFootprintIsCleared', () => {
  // the centre sits clear of the lane, one corner of a long building reaches into it
  const centreClear = rectAt(-820, -334, 2, 2);
  assert.ok(!crossingClearsRect(steinCrossing, centreClear), 'a small far footprint stands');
  assert.ok(crossingClearsRect(steinCrossing, rectAt(-820, -334, 60, 6)), 'a long one reaching the lane goes');
});

test('crossingClearsRect_RotatedFootprint_TurnsWithItsAngle', () => {
  // 60 m long and 35 m east of the lane: end-on it stays clear, broadside its near end reaches into the lane
  assert.ok(!crossingClearsRect(steinCrossing, rectAt(-809, -334, 6, 60, 0)));
  assert.ok(crossingClearsRect(steinCrossing, rectAt(-809, -334, 6, 60, Math.PI / 2)));
});

// the building #1738 put across crossing B's approach -- the one the scripted drive could not get past
test('crossingClearsRect_TheBuildingAcrossCrossingBsApproach_IsCleared', () => {
  assert.ok(crossingClearsRect(steinCrossing, [-842.69, -345.87, 33.15, 25.79, -1.569]));
});

// #1754: the vertex check in CROSSINGS_againstWorld_... misses a building big enough to swallow the lane. All four
// corners of the 33 x 26 m building at the Stein approach sit more than 8 m from the chain while the lane runs straight
// through its middle, which is how #1738 could wall the new road off without the guard noticing. So: a building the
// chain really crosses is allowed, but only if the crossing clears it -- otherwise the car meets a wall.
const sideOf = (a, b, p) => Math.sign((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
const segCross = (p, q, r, s) => sideOf(p, q, r) !== sideOf(p, q, s) && sideOf(r, s, p) !== sideOf(r, s, q);
const inRing = (ring, x, z) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) hit = !hit;
  }
  return hit;
};
const chainCrossesRing = (chain, ring) => {
  for (const line of chain) for (let i = 0; i < line.length - 1; i++) {
    if (inRing(ring, ...line[i]) || inRing(ring, ...line[i + 1])) return true;
    for (let k = 0; k < ring.length; k++) if (segCross(line[i], line[i + 1], ring[k], ring[(k + 1) % ring.length])) return true;
  }
  return false;
};

test('CROSSINGS_againstWorld_everyBuildingTheChainCrossesIsCleared', async () => {
  const { readFile } = await import('node:fs/promises');
  const w = JSON.parse(await readFile(new URL('../data/world_hochrhein.json', import.meta.url)));
  for (const c of CROSSINGS) {
    const chain = chainOf(c);
    for (const b of w.buildings) {
      if (!chainCrossesRing(chain, b.ring)) continue;
      assert.ok(crossingClearsRect(c, b.rect), `${c.id}: the chain crosses building ${b.id}, which it does not clear`);
    }
  }
});

// #2111: the bands where the field parcels give way to a crossing while the future is on
test('crossingFieldBands_eachCrossing_approachesAndBothDeckEnds', () => {
  const [sisseln, stein] = CROSSINGS;
  assert.equal(crossingFieldBands(sisseln).length, 4);   // two approaches + two deck ends
  assert.equal(crossingFieldBands(stein).length, 3);     // one approach + two deck ends
  for (const c of CROSSINGS) for (const band of crossingFieldBands(c)) assert.equal(band.hw, c.hw + CROSSING_CFG.fieldClear);
});

// a point is in a band: along its line within [0, len], across within hw
const inBand = ({ a, b, hw }, x, z) => {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
  const s = (x - a[0]) * ux + (z - a[1]) * uz, v = -(x - a[0]) * uz + (z - a[1]) * ux;
  return s >= -1e-9 && s <= len + 1e-9 && Math.abs(v) <= hw + 1e-9;
};

test('crossingFieldBands_wholeApproachRoad_isCoveredWithClearance', () => {
  for (const c of CROSSINGS) {
    const bands = crossingFieldBands(c), reach = c.hw + CROSSING_CFG.fieldClear - 0.01;
    for (const [[ax, az], [bx, bz]] of c.approaches) {
      const len = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / len, uz = (bz - az) / len;
      for (let s = 0; s <= len; s += 1) for (const l of [-reach, -c.hw, 0, c.hw, reach]) {
        const x = ax + ux * s - uz * l, z = az + uz * s + ux * l;
        assert.ok(bands.some((band) => inBand(band, x, z)), `${c.id} s=${s} l=${l}`);
      }
    }
  }
});

test('crossingFieldBands_deck_onlyItsEndsAreCleared', () => {
  const c = CROSSINGS[0], bands = crossingFieldBands(c);
  assert.ok(bands.some((band) => inBand(band, c.a[0], c.a[1] - CROSSING_CFG.endClear + 0.5)));   // 9.5 m into the deck
  assert.ok(!bands.some((band) => inBand(band, 1352, -500)));                                     // mid-span stays field
});
