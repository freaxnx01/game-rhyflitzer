import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { decodeMmh2 } from '../mmh2.js';
import { oldNationalBorder, apartRuns } from '../world.js';
import { borderCrossing, BORDER } from '../holzbruecke.js';
import { makeGrid, gridAddSegment, gridQuery, sdfSampler, waterIndex, parkingIndex, polylineLength, nearestOnPolyline, offsetPolyline, layoutFromWorld, roadNameAt, addrLabels, pickLabels, facadeLabels, subdivideTris, cutRect, splitByBands, lineQuads, VILLAGES, VILLAGES_EHRENDINGEN, VILLAGE_FADE, villageFade, villageHeight, villageLabels, minimapNames, BORDER_DE, VILLAGE_BANK_FADE, nationalBorder, villageRing, outsideRing, sameBank, bankFade, villageQuiet, villageNames, roofTop, hipFaces, PITCHED, ROW_HOUSE_IDS, isRowHouse, rowUnits, rowHouseTile, ringPush, UNDERPASS, pointAtLength, railRoadCrossings, cutFlat, cutFloorTarget, capFloor, cutFloor, armReach, armNodes, budgetRunOut, cutNetwork, wallSpans, cutFloorAt, cutBounds, mergeIntervals, wallStations, patchCells, triLerp, TREE_TRUNK, treeTrunkR, treeCollider, forestCollider, FOREST_FLOOR, floorDrag, rollingDrag, rng, forestIndex, forestEdges, forestTrees, FOREST_BUDGET, tileKey, settleCut, armSpan, sharedTrough, cornerPiece, roadBounds, dropEdgeCaps } from '../world.js';
import { GRADE_BAND, GRADE_CUT, gradeProfile, profileY, gradeY, gradeCut, gradeCutAt, gradeCells } from '../world.js';
import { PROFILE_STEP, profileAt, roadProfileH, FIT, fitMargin, fitRoad, roadFitAt, splitFitAt, yieldWeight, yieldIndex, patchH } from '../world.js';
import { sampled, trisHeightAt, motorwayLabelSpots, ribbonLift, surfTriAt, surfFolds, keptRuns, FIELD_KINDS, fieldUV, meshLift, refineDraped, edgeKey, SURFACE_DEPTH_OFFSET, depthOffsetFor, DECAL_DEPTH_OFFSET, groundColours, fieldColour, WINTER_GRASS } from '../world.js';

test('grid finds segments near a point only', () => {
  const g = makeGrid(32);
  gridAddSegment(g, 0, 0, 100, 0, 5, 'a');
  gridAddSegment(g, 0, 500, 100, 500, 5, 'b');
  assert.deepEqual([...gridQuery(g, 50, 3, 4)], ['a']);
  assert.deepEqual([...gridQuery(g, 50, 250, 4)], []);
});

test('sdf sampler decodes, interpolates and is +127 outside', () => {
  const bytes = new Int8Array([-10, 10, -10, 10]);
  const data = Buffer.from(bytes.buffer).toString('base64');
  const s = sdfSampler({ x0: 0, z0: 0, step: 8, w: 2, h: 2, data });
  assert.equal(s(0, 0), -10);
  assert.equal(s(4, 0), 0);
  assert.equal(s(-100, 0), 127);
});

test('water level lookup by polygon', () => {
  const wi = waterIndex([{ level: 2.5, rings: [[[0, 0], [10, 0], [10, 10], [0, 10]]] }]);
  assert.equal(wi.levelAt(5, 5), 2.5);
  assert.equal(wi.levelAt(15, 5), null);
});

test('polyline helpers', () => {
  const pts = [[0, 0], [10, 0], [10, 10]];
  assert.equal(polylineLength(pts), 20);
  const n = nearestOnPolyline(pts, 12, 5);
  assert.equal(n.d, 2); assert.equal(n.t, 15);
  const off = offsetPolyline([[0, 0], [10, 0]], 2);
  assert.deepEqual(off, [[0, 2], [10, 2]]);            // +d = right of travel (z south = +)
});

test('layoutFromWorld maps tex and keeps anchors', () => {
  const L = layoutFromWorld({ roads: [{ id: 1, n: 'A1', cls: 'motorway', w: 14, mark: 'motorway', bridge: false, pts: [[0, 0], [1, 0]] },
                                      { id: 2, n: 'B', cls: 'tertiary', w: 7, mark: 'cycle', bridge: true, pts: [[0, 0], [0, 5]] }],
                             junctions: [], water: [], buildings: [], rail: [], bbox: [7.9, 47.5, 8.0, 47.6],
                             waterSdf: { x0: 0, z0: 0, step: 8, w: 1, h: 1, data: 'AA==' },
                             anchors: { landmarks: {}, cps: [], labels: [], areas: {} } });
  assert.equal(L.roads[0].tex, 'motorway'); assert.equal(L.roads[1].tex, 'road');
  assert.equal(L.bridges.length, 1);
});

import { bridgeDeckAt, parapetBlocksRoad, PARAPET_REACH, blendSurfaces } from '../world.js';
test('bridge deck is linear between the end heights and continuous at the ends', () => {
  const b = { len: 40, h0: 12.8, h1: 11.0 };
  assert.equal(bridgeDeckAt(b, 0), 12.8);
  assert.equal(bridgeDeckAt(b, 40), 11.0);
  assert.ok(Math.abs(bridgeDeckAt(b, 20) - 11.9) < 1e-9);
  assert.equal(bridgeDeckAt(b, -5), 12.8);     // clamped: approach sits on the end height
});

import { bridgeDeckOffset, bridgeSurfaceAt } from '../world.js';
test('bridge surface offset fades in over the first and last 5 m', () => {
  const b = { len: 40, h0: 12.8, h1: 11.0 };
  assert.equal(bridgeDeckOffset(b, 0), 0);
  assert.equal(bridgeDeckOffset(b, 40), 0);
  assert.ok(Math.abs(bridgeDeckOffset(b, 2.5) - 0.15) < 1e-9);
  assert.ok(Math.abs(bridgeDeckOffset(b, 37.5) - 0.15) < 1e-9);
  assert.equal(bridgeDeckOffset(b, 5), 0.3);
  assert.equal(bridgeDeckOffset(b, 20), 0.3);
  assert.equal(bridgeDeckOffset(b, -3), 0);
  assert.equal(bridgeDeckOffset(b, 50), 0);
  let prev = bridgeDeckOffset(b, 0);
  for (let t = 0.1; t <= 40; t += 0.1) { const v = bridgeDeckOffset(b, t); assert.ok(Math.abs(v - prev) < 0.3 / 5 * 0.1 + 1e-9); prev = v; }
});
test('bridge surface meets the end heights exactly and sits 0.3 above the deck mid-span', () => {
  const b = { len: 40, h0: 12.8, h1: 11.0 };
  assert.equal(bridgeSurfaceAt(b, 0), 12.8);
  assert.equal(bridgeSurfaceAt(b, 40), 11.0);
  assert.ok(Math.abs(bridgeSurfaceAt(b, 20) - 12.2) < 1e-9);
});
import { MARK, markLines } from '../world.js';
test('markLines per mark type', () => {
  const r = (mark) => ({ w: 7, mark, pts: [[0, 0], [100, 0]] });
  assert.equal(markLines(r('none')).length, 0);
  assert.equal(markLines(r('motorway')).length, 0);
  assert.equal(markLines(r('centre')).length, 1);
  assert.equal(markLines(r('centre'))[0].spec, MARK.centre);
  assert.equal(markLines(r('centre-solid'))[0].spec, MARK['centre-solid']);
  const cyc = markLines(r('cycle'));
  assert.equal(cyc.length, 2);
  assert.ok(Math.abs(Math.abs(cyc[0].pts[0][1]) - (3.5 - MARK.cycle.inset)) < 1e-6);
  assert.ok(cyc[0].pts[0][1] < 0 && cyc[1].pts[0][1] > 0);               // left line first, right line second
  const right = markLines(r('cycle-right'));
  assert.equal(right.length, 2);                                          // yellow right + white centre
  assert.equal(right[0].spec, MARK.cycle); assert.ok(right[0].pts[0][1] > 0);
  assert.equal(right[1].spec, MARK.centre); assert.deepEqual(right[1].pts, r('cycle-right').pts);
  assert.equal(markLines(r('cycle-left')).length, 2);
});
import { bridgeAccepts, waterSurface, snapSeamEdge } from '../world.js';
test('an OSM bridge deck only counts as ground for queries at or above it (minus 1.5 m)', () => {
  assert.equal(bridgeAccepts(12, undefined), true);     // placement code passes no height: current behaviour
  assert.equal(bridgeAccepts(12, 12), true);            // car on the deck
  assert.equal(bridgeAccepts(12, 10.5), true);          // boundary: deck - 1.5
  assert.equal(bridgeAccepts(12, 10.4), false);         // just below: a car driving underneath
  assert.equal(bridgeAccepts(12, 5), false);            // road level under an overpass
  assert.equal(bridgeAccepts(12, 20), true);            // airborne above the deck lands on it
});
test('water surface is relative to the chunk level, null on land', () => {
  assert.equal(waterSurface(-5, 5.53), 5.53);           // Rhine above the Saeckingen weir
  assert.equal(waterSurface(-5, -1.5), -1.5);           // downstream
  assert.equal(waterSurface(-5, null), null);           // no polygon level -> dry (#1243); the hand path passes 0 explicitly
  assert.equal(waterSurface(-5, undefined), null);
  assert.equal(waterSurface(0, 5.53), null);            // the bank
  assert.equal(waterSurface(36.2, 5.53), null);
});

test('layoutFromWorld passes props and defaults to an empty list', () => {
  const base = { roads: [], junctions: [], water: [], buildings: [], rail: [], bbox: [0, 0, 1, 1], waterSdf: { x0: 0, z0: 0, step: 8, w: 1, h: 1, data: 'AA==' }, anchors: { landmarks: {}, cps: [], labels: [], areas: {} } };
  assert.deepEqual(layoutFromWorld(base).props, []);
  const p = [{ kind: 'lamp', x: 1, z: 2, rot: 0 }];
  assert.deepEqual(layoutFromWorld({ ...base, props: p }).props, p);
});

test('layoutFromWorld passes streams and defaults to an empty list', () => {
  const base = { roads: [], junctions: [], water: [], buildings: [], rail: [], bbox: [0, 0, 1, 1], waterSdf: { x0: 0, z0: 0, step: 8, w: 1, h: 1, data: 'AA==' }, anchors: { landmarks: {}, cps: [], labels: [], areas: {} } };
  assert.deepEqual(layoutFromWorld(base).streams, []);
  const st = [{ name: 'Sissle', w: 12, pts: [[0, 0], [10, 0]] }];
  assert.deepEqual(layoutFromWorld({ ...base, streams: st }).streams, st);
});

test('roadNameAt: on a named road, off it, unnamed, nearest of two', () => {
  const a = { n: 'Hauptstrasse', w: 8, pts: [[0, 0], [100, 0]] }, b = { n: 'Bachweg', w: 4, pts: [[50, -50], [50, 50]] }, u = { n: '', w: 20, pts: [[0, 10], [100, 10]] };
  const c = [{ r: a, i: 0 }, { r: b, i: 0 }, { r: u, i: 0 }];
  assert.equal(roadNameAt(c, 20, 4.9), 'Hauptstrasse');     // w/2 + 1 = 5
  assert.equal(roadNameAt(c, 20, 5.1), '');                 // past the margin; only the unnamed road is under the car
  assert.equal(roadNameAt(c, 51, 2), 'Bachweg', 'roadNameAt picks the nearer of two named roads');
  assert.equal(roadNameAt([], 0, 0), '');
});

test('addrLabels (#520): a plate on the façade that faces the nearest road, near its right edge as seen from outside', () => {
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  const same = (got, want) => assert.ok(Object.keys(want).every(k => typeof want[k] === 'number' ? near(got[k], want[k]) : got[k] === want[k]), `${JSON.stringify(got)} != ${JSON.stringify(want)}`);
  const ring = [[0, 0]];
  const B = [{ addr: '6a–6d', h: 20, roof: 'flat', rect: [10, 20, 60, 22, 0], ring }, { h: 6, roof: 'flat', rect: [0, 0, 10, 10, 0], ring }];
  // road south of the block (+z): the +z façade, 11 m + 0.06 m off the centre, facing +z; seen from the south its right edge is
  // east, so the plate sits 1 m in from the east corner (60 m façade: 29 m right of the centre)
  const [south] = addrLabels(B, {}, () => [10, 60]);
  same(south, { t: '6a–6d', x: 10 + 29, z: 20 + 11 + 0.06, rotY: 0 });
  assert.equal(south.foot, ring, 'the ring travels along, for the base height');
  assert.equal(addrLabels(B, {}, () => [10, 60]).length, 1, 'only numbered buildings');
  // road east (+x): the +x façade, half the 60 m length off the centre, turned a quarter; its right edge is north (22 m: 10 m)
  same(addrLabels(B, {}, () => [200, 20])[0], { x: 10 + 30 + 0.06, z: 20 - 10, rotY: Math.PI / 2 });
  // road north (-z): right edge west; road west (-x): right edge south
  same(addrLabels(B, {}, () => [10, -40])[0], { x: 10 - 29, z: 20 - 11 - 0.06, rotY: Math.PI });
  same(addrLabels(B, {}, () => [-300, 20])[0], { x: 10 - 30 - 0.06, z: 20 + 10, rotY: 3 * Math.PI / 2 });
  // a rotated house: rot = pi/2 turns the local +z façade (12 m) to -x; seen from the west its right edge is south
  same(addrLabels([{ addr: '5', h: 6, rect: [0, 0, 12, 8, Math.PI / 2], ring }], {}, () => [-50, 0])[0], { x: -4 - 0.06, z: 5, rotY: -Math.PI / 2 });
  // a façade under 2 m keeps the plate in its middle
  same(addrLabels([{ addr: '9', h: 3, rect: [0, 0, 1.5, 4, 0], ring }], {}, () => [0, 50])[0], { x: 0, z: 2.06, rotY: 0 });
  // no road within reach: the local +z façade
  same(addrLabels(B, {}, () => null)[0], { x: 39, z: 31.06, rotY: 0 });
  // landmarks with a number: their own box (x, z, rot, size), no ring
  const lm = addrLabels([], { hallenbad: { x: 5, z: 6, rot: 0, size: [42, 40], addr: '2' }, chimney: { x: 0, z: 0 } }, () => [5, -100]);
  assert.equal(lm.length, 1);
  same(lm[0], { t: '2', x: 5 - 20, z: 6 - 20 - 0.06, rotY: Math.PI });
  assert.equal(lm[0].foot, null);
  assert.deepEqual(addrLabels([]), []);
});

import { wallPlate } from '../world.js';
// #557: distance from a point to the nearest edge of a ring (a plate sits PLATE_OFF off its wall)
const ringDist = (ring, p) => {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
    const u = L2 ? Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / L2)) : 0;
    best = Math.min(best, Math.hypot(p.x - ax - dx * u, p.z - az - dz * u));
  }
  return best;
};

test('wallPlate (#557): on the real wall that faces the target, 1 m in from the right end seen from outside', () => {
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  const L = [[0, 0], [20, 0], [20, 10], [12, 10], [12, 22], [0, 22]];
  for (const ring of [L, [...L].reverse()]) {
    // target east of the step: the east wall x=20 (edge z 0..10), plate 0.06 m outside, facing +x
    const e = wallPlate(ring, 8, 11, [60, 5]);
    assert.ok(near(e.x, 20.06) && near(e.rotY, Math.PI / 2));
    assert.ok(near(e.z, 1), 'seen from the east the right end is north (z=0): 1 m in');
    // target west: the west wall x=0 (22 m), right end seen from the west is south (z=22)
    const w = wallPlate(ring, 8, 11, [-40, 11]);
    assert.ok(near(w.x, -0.06) && near(w.rotY, -Math.PI / 2) && near(w.z, 21));   // -pi/2 == 3pi/2: the same west-facing turn
    // a target in the notch bite: the x=12 wall (z 10..22) faces +x and is the nearest wall facing it
    const n = wallPlate(ring, 8, 11, [16, 16]);
    assert.ok(near(n.x, 12.06) && near(n.rotY, Math.PI / 2));
    assert.ok(ringDist(ring, e) <= 0.1 && ringDist(ring, w) <= 0.1 && ringDist(ring, n) <= 0.1, 'plates hug the ring');
  }
});

test('wallPlate (#557): short walls, fallbacks, every plate stays within 0.1 m of the ring', () => {
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  const L = [[0, 0], [20, 0], [20, 10], [12, 10], [12, 22], [0, 22]];
  const flat = [[0, 0], [10, 0], [10, 2], [0, 2]];                                      // 10 x 2: only the 2 m east wall faces east
  const bay = [[0, 0], [10, 0], [10, 4], [12, 4], [12, 6], [10, 6], [10, 10], [0, 10]]; // a 2 m bay on the east wall
  for (const [ring, target, want] of [
    [flat, [60, 1], { x: 10.06, z: 1, rotY: Math.PI / 2 }],   // under MIN_WALL but the only wall facing: plate in its middle
    [bay, [30, 3], { x: 10.06, z: 1, rotY: Math.PI / 2 }],    // the 2 m bay is nearer, but the 4 m wall wins
  ]) {
    for (const r of [ring, [...ring].reverse()]) {
      const p = wallPlate(r, 5, 5, target);
      assert.ok(near(p.x, want.x) && near(p.z, want.z) && near(p.rotY, want.rotY), `${JSON.stringify(p)} != ${JSON.stringify(want)}`);
      assert.ok(ringDist(r, p) <= 0.1, 'the plate hugs the ring');
    }
  }
  // no target: the +z side (the greatest-z wall), like the box path's local +z façade
  for (const r of [L, [...L].reverse()]) {
    const t = wallPlate(r, 8, 11, null);
    assert.ok(near(t.x, 11) && near(t.z, 22.06) && near(t.rotY, 0));
    assert.ok(ringDist(r, t) <= 0.1);
  }
  // degenerate rings -> null, so the caller falls back to the box
  assert.equal(wallPlate([[0, 0]], 0, 0, [1, 1]), null);
  assert.equal(wallPlate(null, 0, 0, null), null);
});

// #901: storeys, window columns, the attic window and the door face of a gable house (see FACADE in world.js)
import { FACADE, facadeRows, facadeColumns, edgeHigh, wallRowStart, fitTiles, gableWindow, facingFace } from '../world.js';
const near = (a, b) => Math.abs(a - b) < 1e-9;

test('facadeRows_TwoStoreyEave_WholeRowsUpToEave', () => {
  const r = facadeRows(10, 5.5, 10);   // base 10, eave 15.5, terrain at the door 10
  assert.equal(r.floor0, 10);
  assert.equal(r.floors, 2);
  assert.ok(near(r.sh, 2.75));
  assert.ok(near(r.bandTop, 15.5));
});

test('facadeRows_FourMetreEave_OneRowPlainAbove', () => {
  const r = facadeRows(0, 4, 0);   // 4 m eave: one storey at the nominal 3 m, the rest above is plain
  assert.equal(r.floors, 1);
  assert.ok(near(r.sh, FACADE.storey));
  assert.ok(near(r.bandTop, 3));
});

test('facadeRows_DoorUphill_RowsStartAtDoorGround', () => {
  const r = facadeRows(0, 6.4, 1.2);   // the door's ground sits 1.2 m above the ring minimum: rows start there
  assert.ok(near(r.floor0, 1.2));
  assert.equal(r.floors, 2);
  assert.ok(near(r.sh, 2.6));
});

test('facadeRows_GroundAboveEave_Clamped', () => {
  assert.ok(near(facadeRows(0, 4, 9).floor0, 4 - FACADE.minWall));   // door ground clamped under the eave
});

test('facadeRows_Shed_NoWindows', () => {
  const r = facadeRows(0, 2.0, 0);   // under minWall: no window rows at all
  assert.equal(r.floors, 0);
});

test('facadeColumns_AnyLength_EndsOnWholeHalfTile', () => {
  for (const len of [2.1, 5.84, 13.01, 14.98]) {
    const { n, cw } = facadeColumns(len);
    assert.ok(n >= 1 && n * cw > 0);
    assert.ok(Math.abs(n * cw - len) < 1e-9, `${n} * ${cw} != ${len}`);
    assert.ok(cw >= 4 / 3 && cw <= 4, `half tile ${cw} out of range for ${len}`);
  }
  assert.equal(facadeColumns(1.2).n, 0);   // a sliver face: no windows, plain plaster
});

// #2225: no half windows -- the highest ground along a wall, the first row that clears it, and whole tiles per wall
test('edgeHigh_Slope_ReturnsHighestSample', () => {
  const g = (x) => x * 0.1;                                  // rises 0.1 m per m along x
  assert.ok(near(edgeHigh([0, 0], [10, 0], g), 1));
  assert.ok(near(edgeHigh([0, 0], [2.5, 0], g, 1), 0.25));    // the end is always sampled
});

test('wallRowStart_FlatGround_FirstRow', () => {
  assert.equal(wallRowStart(facadeRows(0, 6.4, 0), 0), 0);
});

test('wallRowStart_GroundOverFirstSill_SkipsRow', () => {
  const r = facadeRows(0, 6.4, 0);                           // 2 rows, sh 3.2, sills at 0.64 and 3.84
  assert.equal(wallRowStart(r, 0.64), 0);                    // the ground may reach exactly the frame's bottom
  assert.equal(wallRowStart(r, 1.09), 1);
  assert.equal(wallRowStart(r, 4), 2);                       // no row left: the wall is plain
});

test('wallRowStart_NoRows_ReturnsFloors', () => {
  const r = facadeRows(0, 2, 0);
  assert.equal(wallRowStart(r, 0), r.floors);
});

test('fitTiles_AnyLength_WholeTiles', () => {
  for (const len of [1.7, 5.1, 12.1, 30]) {
    const { n, tw } = fitTiles(len, 8);
    assert.ok(n >= 1);
    assert.ok(near(n * tw, len), `${n} * ${tw} != ${len}`);
  }
  assert.equal(fitTiles(1.2, 8).n, 0);                       // under minFace: plain cladding
});

test('gableWindow_SteepWideGable_Fits', () => {
  const gw = gableWindow(7, 3.4);
  assert.ok(gw, 'fits under the slopes');
  assert.ok(near(gw.y, FACADE.attic.sill));
});

test('gableWindow_LowGable_Null', () => {
  assert.equal(gableWindow(7, 1.3), null);   // too flat
  assert.equal(gableWindow(3, 3), null);     // too narrow
});

test('facingFace_RoadOnPlusX_PicksFace1', () => {
  assert.equal(facingFace(0, 0, 0, 10, 8, [50, 0]), 1);
  assert.equal(facingFace(0, 0, 0, 10, 8, [0, 50]), 0);   // road on +z: face 0
  const rot = 1.0, c = Math.cos(rot), s = Math.sin(rot);
  assert.equal(facingFace(100, 200, rot, 10, 8, [100 + 50 * c, 200 + 50 * s]), 1, 'the road rotated with the house');
});

test('addrLabels (#557): ring buildings use wallPlate, roadAt hears the street', () => {
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  const L = [[0, 0], [20, 0], [20, 10], [12, 10], [12, 22], [0, 22]];
  // the building's street reaches roadAt; a landmark passes no street
  const seen = [];
  addrLabels([{ addr: '6', st: 'Bodenackerstrasse', rect: [10, 11, 20, 22, 0], ring: L }], {}, (x, z, st) => { seen.push(st); return [60, 5]; });
  addrLabels([], { hallenbad: { x: 5, z: 6, rot: 0, size: [42, 40], addr: '2' } }, (x, z, st) => { seen.push(st); return [5, -100]; });
  assert.deepEqual(seen, ['Bodenackerstrasse', undefined]);
  // a stepped footprint: the plate on the ring's east wall (x=20), not on the rect's (x=30)
  const [p] = addrLabels([{ addr: '6a–6d', rect: [10, 11, 20, 22, 0], ring: L }], {}, () => [60, 5]);
  assert.ok(near(p.x, 20.06) && near(p.z, 1) && near(p.rotY, Math.PI / 2));
  assert.ok(ringDist(L, p) <= 0.1, 'on the real wall');
  assert.equal(p.foot, L, 'the ring travels along, for the base height');
  // a degenerate ring (as in the #520 test) keeps the box path
  const [q] = addrLabels([{ addr: '9', rect: [10, 20, 60, 22, 0], ring: [[0, 0]] }], {}, () => [10, 60]);
  assert.ok(near(q.x, 39) && near(q.z, 31.06), 'box path, as in #520');
});

test('addrLabels (#557): every numbered building of both worlds gets its plate on a ring wall', () => {
  for (const [file, min] of [['world_hochrhein.json', 2000], ['world_ehrendingen.json', 200]]) {
    if (!existsSync(new URL(`../data/${file}`, import.meta.url))) continue;
    const world = JSON.parse(readFileSync(new URL(`../data/${file}`, import.meta.url), 'utf8'));
    const numbered = world.buildings.filter(b => b.addr);
    assert.ok(numbered.length > min, `${file}: ${numbered.length} numbered buildings, cannot pass vacuously`);
    for (const b of numbered) for (const road of [() => null, () => [b.rect[0] + 30, b.rect[1]], () => [b.rect[0] - 30, b.rect[1]]]) {
      const [p] = addrLabels([b], {}, road);
      assert.ok(p && ringDist(b.ring, p) <= 0.3, `${file} building ${b.id} (${b.addr}): plate ${p && [p.x, p.z]} floats off its ring`);
    }
  }
});

test('pickLabels: within 60 m, nearest first, at most 40', () => {
  const items = Array.from({ length: 100 }, (_, k) => ({ t: String(k), x: k, z: 0 }));
  const got = pickLabels(items, 0, 0);
  assert.equal(got.length, 40);
  assert.deepEqual(got.slice(0, 3).map(l => [l.t, l.d]), [['0', 0], ['1', 1], ['2', 2]]);
  assert.equal(pickLabels(items, 0, 0, 60, 100).length, 61);  // 0..60 inclusive
  assert.deepEqual(pickLabels(items, 500, 500), []);
});

test('facadeLabels: one outward label per façade, sized to it', () => {
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  const same = (got, want) => assert.ok(['x', 'z', 'rotY', 'w', 'h'].every(k => near(got[k], want[k])), `${JSON.stringify(got)} != ${JSON.stringify(want)}`);
  const t = facadeLabels(100, 200, 0, 28, 26);   // traced hall, default size
  assert.equal(t.length, 4);
  same(t[0], { x: 100, z: 213.1, rotY: 0, w: 16.8, h: 16.8 * 2.2 / 16 });             // today's façade
  same(t[1], { x: 114.1, z: 200, rotY: Math.PI / 2, w: 15.6, h: 15.6 * 2.2 / 16 });
  same(t[2], { x: 100, z: 186.9, rotY: Math.PI, w: 16.8, h: 16.8 * 2.2 / 16 });
  same(t[3], { x: 85.9, z: 200, rotY: 3 * Math.PI / 2, w: 15.6, h: 15.6 * 2.2 / 16 });
  const o = facadeLabels(0, 0, Math.PI / 2, 42.7, 47.1);  // OSM size, rotated a quarter turn
  same(o[0], { x: -23.65, z: 0, rotY: -Math.PI / 2, w: 20, h: 2.75 });             // clamped to 20 m
  same(o[1], { x: 0, z: 21.45, rotY: 0, w: 20, h: 2.75 });
});

test('layoutFromWorld passes parking and defaults to an empty list', () => {
  const base = { roads: [], junctions: [], water: [], buildings: [], rail: [], bbox: [0, 0, 1, 1], waterSdf: { x0: 0, z0: 0, step: 8, w: 1, h: 1, data: 'AA==' }, anchors: { landmarks: {}, cps: [], labels: [], areas: {} } };
  assert.deepEqual(layoutFromWorld(base).parking, []);
  const p = [{ id: 1, ring: [[0, 0], [5, 0], [5, 5]], bays: 0, lines: [] }];
  assert.deepEqual(layoutFromWorld({ ...base, parking: p }).parking, p);
});

test('layoutFromWorld passes stations and defaults to an empty list (#1619)', () => {
  const base = { roads: [], junctions: [], water: [], buildings: [], rail: [], bbox: [0, 0, 1, 1], waterSdf: { x0: 0, z0: 0, step: 8, w: 1, h: 1, data: 'AA==' }, anchors: { landmarks: {}, cps: [], labels: [], areas: {} } };
  assert.deepEqual(layoutFromWorld(base).stations, []);
  const st = [{ n: 'Adorf', x: 0, z: 0, platforms: [[[0, 0], [9, 0], [9, 3]]], roofs: [], board: { x: 0, z: 0, rot: 0, w: 9, off: 0 } }];
  assert.deepEqual(layoutFromWorld({ ...base, stations: st }).stations, st);
});

test('subdivideTris splits until every edge is short and keeps the area and winding', () => {
  const pts = [[0, 0], [40, 0], [40, 20]], { pts: out, tris } = subdivideTris(pts, [[0, 1, 2]], 5);
  const area = ([a, b, c]) => ((out[b][0] - out[a][0]) * (out[c][1] - out[a][1]) - (out[b][1] - out[a][1]) * (out[c][0] - out[a][0])) / 2;
  assert.ok(tris.length > 16);
  for (const t of tris) for (const [i, j] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]]) assert.ok(Math.hypot(out[i][0] - out[j][0], out[i][1] - out[j][1]) <= 5 + 1e-9);
  assert.ok(tris.every(t => area(t) > 0));
  assert.ok(Math.abs(tris.reduce((s, t) => s + area(t), 0) - 400) < 1e-6);
});

test('subdivideTris leaves small triangles and shares midpoints between neighbours', () => {
  assert.deepEqual(subdivideTris([[0, 0], [1, 0], [0, 1]], [[0, 1, 2]], 5).tris, [[0, 1, 2]]);
  const { pts } = subdivideTris([[0, 0], [8, 0], [8, 8], [0, 8]], [[0, 1, 2], [0, 2, 3]], 5);
  const keys = pts.map(([x, z]) => `${x},${z}`);
  assert.equal(keys.length, new Set(keys).size);
});

const shoelaceArea = (out) => ([a, b, c]) => ((out[b][0] - out[a][0]) * (out[c][1] - out[a][1]) - (out[b][1] - out[a][1]) * (out[c][0] - out[a][0])) / 2;

test('cutRect leaves a triangle untouched when its bbox misses the rect', () => {
  const { pts: out, tris } = cutRect([[0, 0], [10, 0], [0, 10]], [[0, 1, 2]], { x0: 20, x1: 30, z0: 20, z1: 30 });
  const area = shoelaceArea(out);
  assert.equal(tris.length, 1);
  assert.deepEqual(tris[0], [0, 1, 2]);
  assert.ok(Math.abs(area(tris[0]) - 50) < 1e-9);
});

test('cutRect drops a triangle fully inside the rect', () => {
  const { tris } = cutRect([[0, 0], [10, 0], [0, 10]], [[0, 1, 2]], { x0: -1, x1: 11, z0: -1, z1: 11 });
  assert.equal(tris.length, 0);
});

test('cutRect keeps exactly the area outside a rect straddling the shape, winding kept, no point left inside the rect', () => {
  const rect = { x0: 4, x1: 6, z0: -5, z1: 15 };
  const { pts: out, tris } = cutRect([[0, 0], [10, 0], [10, 10], [0, 10]], [[0, 1, 2], [0, 2, 3]], rect);
  const area = shoelaceArea(out);
  assert.ok(Math.abs(tris.reduce((s, t) => s + area(t), 0) - 80) < 1e-6);
  assert.ok(tris.every(t => area(t) > 0), 'winding should stay upward like the input');
  for (const [x, z] of out) assert.ok(!(x > rect.x0 && x < rect.x1 && z > rect.z0 && z < rect.z1), `point (${x},${z}) left inside the rect`);
});

test('cutRect: a rect fully inside the shape removes exactly its own area', () => {
  const { pts: out, tris } = cutRect([[0, 0], [10, 0], [10, 10], [0, 10]], [[0, 1, 2], [0, 2, 3]], { x0: 4, x1: 6, z0: 4, z1: 6 });
  const area = shoelaceArea(out);
  assert.ok(Math.abs(tris.reduce((s, t) => s + area(t), 0) - 96) < 1e-6);
});

// #2111: the bands the planned Rhine crossings clear out of the field parcels
const triArea = ([p, q, r]) => ((q[0] - p[0]) * (r[2] - p[2]) - (q[2] - p[2]) * (r[0] - p[0])) / 2;   // signed, xz
const sumArea = (ts) => ts.reduce((s, t) => s + Math.abs(triArea(t)), 0);
const plane = (x, z) => 1 + 0.1 * x + 0.2 * z;
const P = (x, z) => [x, plane(x, z), z];
const square = [[P(0, 0), P(0, 20), P(20, 0)], [P(20, 0), P(0, 20), P(20, 20)]];

test('splitByBands_triangleFarAway_staysUntouched', () => {
  const t = [P(100, 100), P(100, 110), P(110, 100)];
  const { inside, outside } = splitByBands([t], [{ a: [10, -5], b: [10, 25], hw: 2 }]);
  assert.equal(inside.length, 0); assert.equal(outside.length, 1); assert.equal(outside[0], t);
});

test('splitByBands_bandAcrossSquare_splitsAreaExactlyInPlane', () => {
  const { inside, outside } = splitByBands(square, [{ a: [10, -5], b: [10, 25], hw: 2 }]);
  assert.ok(Math.abs(sumArea(inside) - 80) < 1e-6, sumArea(inside));     // 4 m wide x 20 m
  assert.ok(Math.abs(sumArea(outside) - 320) < 1e-6, sumArea(outside));
  for (const t of [...inside, ...outside]) for (const [x, y, z] of t) assert.ok(Math.abs(y - plane(x, z)) < 1e-9);
  const sign = Math.sign(triArea(square[0]));
  for (const t of [...inside, ...outside]) assert.equal(Math.sign(triArea(t)), sign);   // winding kept
  for (const t of inside) for (const [x] of t) assert.ok(x >= 8 - 1e-9 && x <= 12 + 1e-9, x);
});

test('splitByBands_triangleInsideBand_goesInsideWhole', () => {
  const t = [P(9, 5), P(9, 6), P(10, 5)];
  const { inside, outside } = splitByBands([t], [{ a: [10, -5], b: [10, 25], hw: 2 }]);
  assert.equal(outside.length, 0); assert.ok(Math.abs(sumArea(inside) - 0.5) < 1e-9);
});

test('splitByBands_twoOverlappingBands_countUnionOnce', () => {
  const bands = [{ a: [10, -5], b: [10, 25], hw: 2 }, { a: [-5, 10], b: [25, 10], hw: 2 }];   // a cross
  const { inside, outside } = splitByBands(square, bands);
  assert.ok(Math.abs(sumArea(inside) - (80 + 80 - 16)) < 1e-6, sumArea(inside));
  assert.ok(Math.abs(sumArea(inside) + sumArea(outside) - 400) < 1e-6);
});

test('splitByBands_obliqueBand_keepsTotalArea', () => {
  const { inside, outside } = splitByBands(square, [{ a: [-3, -2], b: [24, 21], hw: 1.5 }]);
  assert.ok(Math.abs(sumArea(inside) + sumArea(outside) - 400) < 1e-6);
  assert.ok(sumArea(inside) > 50 && sumArea(inside) < 100, sumArea(inside));
});

test('lineQuads gives a quad of the given width around each line and skips empty ones', () => {
  assert.deepEqual(lineQuads([[0, 0, 10, 0], [3, 3, 3, 3]], 0.2), [[[0, 0.1], [10, 0.1], [10, -0.1], [0, -0.1]]]);
});

test('villageFade: hidden inside, ramps in, full, ramps out, gone', () => {
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  assert.equal(villageFade(0, 450), 0);
  assert.equal(villageFade(450, 450), 0);
  assert.ok(near(villageFade(550, 450), 0.5));
  assert.equal(villageFade(650, 450), 1);
  assert.equal(villageFade(2000, 450), 1);
  assert.equal(villageFade(2600, 450), 1);
  assert.ok(near(villageFade(3000, 450), 0.5));
  assert.equal(villageFade(3400, 450), 0);
  assert.equal(villageFade(9000, 450), 0);
  assert.deepEqual(VILLAGE_FADE, { in: 200, full: 2600, out: 3400 });
});

test('villageHeight: 0.06 x distance, clamped to 30..180 m', () => {
  assert.equal(villageHeight(100), 30);
  assert.equal(villageHeight(1000), 60);
  assert.equal(villageHeight(1500), 90);
  assert.equal(villageHeight(5000), 180);
});

test('villageLabels: only visible names, nearest first', () => {
  const V = [{ t: 'FAR', x: 3000, z: 0, r: 400 }, { t: 'HERE', x: 100, z: 0, r: 400 }, { t: 'MID', x: 0, z: 1500, r: 400 }, { t: 'GONE', x: 0, z: -5000, r: 400 }];
  const got = villageLabels(V, 0, 0);
  assert.deepEqual(got.map(l => l.t), ['MID', 'FAR']);
  assert.deepEqual(got[0], { t: 'MID', x: 0, z: 1500, d: 1500, opacity: 1, h: 90 });
  assert.ok(Math.abs(got[1].opacity - 0.5) < 1e-9);
  assert.deepEqual(villageLabels([], 0, 0), []);
});

test('minimapNames: all villages, anchor labels only when not a village name', () => {
  const villages = [{ t: 'STEIN', x: 1, z: 2, r: 450 }, { t: 'MÜNCHWILEN', x: 3, z: 4, r: 350 }];
  const anchors = [{ t: 'STEIN', x: 9, z: 9 }, { t: 'RHEIN', x: 5, z: 6 }];
  assert.deepEqual(minimapNames(villages, anchors), [
    { t: 'STEIN', x: 1, z: 2 }, { t: 'MÜNCHWILEN', x: 3, z: 4 }, { t: 'RHEIN', x: 5, z: 6 },
  ]);
});

test('VILLAGES: eighteen uppercase names inside the world, the issue\'s four included', () => {
  assert.equal(VILLAGES.length, 18);
  assert.equal(new Set(VILLAGES.map(v => v.t)).size, 18);
  for (const v of VILLAGES) {
    assert.equal(v.t, v.t.toUpperCase());
    assert.ok(v.r >= 300 && v.r <= 1000, v.t);
    assert.ok(v.x > -4689 && v.x < 4777 && v.z > -2350 && v.z < 5592, v.t);   // the world's extent since #47
  }
  for (const t of ['BAD SÄCKINGEN', 'STEIN', 'SISSELN', 'SISSLERFELD', 'MÜNCHWILEN']) assert.ok(VILLAGES.some(v => v.t === t), t);
  for (const t of ['EIKEN', 'OBERMUMPF', 'OESCHGEN', 'SCHUPFART', 'HELLIKON', 'FRICK']) assert.ok(VILLAGES.some(v => v.t === t), t);   // #47
  for (const t of ['ZUZGEN', 'KAISTEN', 'WEGENSTETTEN', 'GIPF-OBERFRICK']) assert.ok(VILLAGES.some(v => v.t === t), t);   // #228
});

// #228: every Gemeinde that has a boundary line in the world data is named in VILLAGES
test('VILLAGES covers every Gemeinde that has a boundary line', () => {
  const world = JSON.parse(readFileSync(new URL('../data/world_hochrhein.json', import.meta.url), 'utf8'));
  const names = new Set(world.boundaries.flatMap(b => b.names.map(n => n.toUpperCase())));
  const have = new Set(VILLAGES.map(v => v.t));
  assert.deepEqual([...names].filter(n => !have.has(n)), []);
});

test('roofTop: measured ridge, gable guess, flat roofs at least 3 m', () => {
  assert.equal(roofTop({ h: 20, rh: 1.5, roof: 'flat', rect: [0, 0, 60, 22, 0] }), 21.5);
  assert.equal(roofTop({ h: 6, roof: 'gable', rect: [0, 0, 12, 8, 0] }), 6 + 0.4 * 8);
  assert.equal(roofTop({ h: 2, roof: 'flat', rect: [0, 0, 10, 10, 0] }), 3);
});

test('hipFaces: equal-pitch hipped roof, pyramid when square; roofTop treats hipped as pitched', () => {
  const f = hipFaces(12, 8, 3, 0);
  assert.equal(f.length, 6);                                   // 2 trapezoids as 2 tris each + 2 hip ends
  const tops = f.flat().filter(v => v[1] === 3).map(v => v[0]);
  assert.deepEqual([Math.min(...tops), Math.max(...tops)], [-2, 2]);   // ridge w - d long
  assert.ok(f.flat().every(v => v[1] === 0 || v[1] === 3));
  assert.ok(hipFaces(8, 8, 3, 0).flat().filter(v => v[1] === 3).every(v => v[0] === 0 && v[2] === 0));
  assert.ok(PITCHED.has('hipped') && PITCHED.has('gable') && !PITCHED.has('flat'));
  assert.equal(roofTop({ h: 6, roof: 'hipped', rect: [0, 0, 12, 8, 0] }), 6 + 0.4 * 8);
});

test('layoutFromWorld passes origin and defaults to null', () => {
  const base = { roads: [], junctions: [], water: [], buildings: [], rail: [], bbox: [0, 0, 1, 1], waterSdf: { x0: 0, z0: 0, step: 8, w: 1, h: 1, data: 'AA==' }, anchors: { landmarks: {}, cps: [], labels: [], areas: {} } };
  assert.equal(layoutFromWorld(base).origin, null);
  const origin = { lat: 47.5506, lon: 7.9671, E: 2639781.3, N: 1266787.1, crs: 'EPSG:2056' };
  assert.deepEqual(layoutFromWorld({ ...base, origin }).origin, origin);
});

test('layoutFromWorld passes boundaries and defaults to an empty list (#48)', () => {
  const base = { roads: [], junctions: [], water: [], buildings: [], rail: [], bbox: [0, 0, 1, 1], waterSdf: { x0: 0, z0: 0, step: 8, w: 1, h: 1, data: 'AA==' }, anchors: { landmarks: {}, cps: [], labels: [], areas: {} } };
  assert.deepEqual(layoutFromWorld(base).boundaries, []);
  const b = [{ id: 123001743, names: ['Eiken', 'Sisseln'], pts: [[0, 0], [10, 0]] }];
  assert.deepEqual(layoutFromWorld({ ...base, boundaries: b }).boundaries, b);
});

test('row houses (#45): picked by OSM way id, units from the addr range, one unit x one storey per tile', () => {
  assert.equal(ROW_HOUSE_IDS.size, 16);
  assert.equal(isRowHouse({ id: 512632899 }), true);          // 3a–3f
  assert.equal(isRowHouse({ id: 171822799 }), true);          // 16a–16c, the three-unit block
  assert.equal(isRowHouse({ id: 171822634 }), false);         // Bodenackerstrasse 6a–6d: a–d range, but the big block
  assert.equal(isRowHouse({ id: 25049518 }), false);
  assert.equal(rowUnits('3a–3f'), 6);
  assert.equal(rowUnits('16a–16c'), 3);
  assert.equal(rowUnits(undefined), 6);
  assert.equal(rowUnits('6'), 6);
  const t = rowHouseTile({ rect: [0, 0, 36.4, 11.96], h: 6.2, addr: '4a–4f' });   // today's measured 4a–4f: two storeys
  assert.ok(Math.abs(t[0] - 36.4 / 6) < 1e-9 && Math.abs(t[1] - 3.1) < 1e-9, t);
  assert.deepEqual(rowHouseTile({ rect: [0, 0, 36, 12], h: 9, addr: '4a–4f' }), [6, 3]);          // after #34: three storeys
  assert.deepEqual(rowHouseTile({ rect: [0, 0, 11.5, 18], h: 6.9, addr: '16a–16c' }), [6, 3.45]); // long side may be d
});

test('parkingIndex keeps a tree disc off the lot surface but allows the islands', () => {
  const lot = { ring: [[0, 0], [20, 0], [20, 10], [0, 10]], holes: [[[8, 3], [12, 3], [12, 7], [8, 7]]] };
  const p = parkingIndex([lot]);
  assert.equal(p.clear(5, 5, 0), false);      // trunk on the asphalt
  assert.equal(p.clear(5, 5, 3), false);
  assert.equal(p.clear(25, 5, 3), true);      // 5 m off the east edge, 3 m crown
  assert.equal(p.clear(22, 5, 3), false);     // crown reaches 1 m over the edge
  assert.equal(p.clear(10, -2.5, 2), true);   // 2.5 m north of the lot, 2 m crown
  assert.equal(p.clear(10, 5, 1), true);      // small tree in the island, 2 m from its kerb
  assert.equal(p.clear(10, 5, 3), false);     // crown spills over the island onto the bays
  assert.equal(p.clear(500, 500, 5), true);   // far away (bbox prefilter)
});

test('parkingIndex with no lots is always clear', () => {
  const p = parkingIndex([]);
  assert.equal(p.clear(0, 0, 0), true);
  assert.equal(p.clear(0, 0, 100), true);
});

test('parkingIndex accepts closed rings and lots without holes', () => {
  const p = parkingIndex([{ ring: [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]] }]);
  assert.equal(p.clear(5, 5), false);
  assert.equal(p.clear(-0.5, 5, 1), false);   // crown over the closing edge's neighbour (x = 0)
  assert.equal(p.clear(-2, 5, 1), true);
});

// #36: flat OSM buildings collide as their drawn footprint. L-shaped ring: a 20 x 20 square without its top-right 10 x 10
// quarter (its minimum rectangle is the full square, which is what made the car stop in the open)
const L_CCW = [[0, 0], [20, 0], [20, 10], [10, 10], [10, 20], [0, 20]];
const L_CW = L_CCW.slice().reverse();

test('ringPush: a circle in the cut-out corner is clear, though the min rect would block it', () => {
  for (const ring of [L_CCW, L_CW]) assert.equal(ringPush(ring, 15, 15, 1.7), null);
});

test('ringPush: a circle that touches a wall from outside is pushed straight out by the overlap', () => {
  for (const ring of [L_CCW, L_CW]) {
    const h = ringPush(ring, 15, 11, 1.7);   // 1 m above the inner wall z = 10
    assert.ok(Math.abs(h.wx) < 1e-9 && Math.abs(h.wz - 1) < 1e-9, JSON.stringify(h));
    assert.ok(Math.abs(h.pen - 0.7) < 1e-9, JSON.stringify(h));
  }
});

test('ringPush: a centre inside the footprint is pushed out through the nearest wall, by depth + radius', () => {
  for (const ring of [L_CCW, L_CW]) {
    const h = ringPush(ring, 2, 5, 1.7);     // 2 m inside the wall x = 0
    assert.ok(Math.abs(h.wx + 1) < 1e-9 && Math.abs(h.wz) < 1e-9, JSON.stringify(h));
    assert.ok(Math.abs(h.pen - 3.7) < 1e-9, JSON.stringify(h));
  }
});

test('ringPush: a centre exactly on a wall is pushed along that wall\'s outward normal', () => {
  for (const ring of [L_CCW, L_CW]) {
    const h = ringPush(ring, 5, 0, 1.7);     // on the bottom wall z = 0: outward is -z
    assert.ok(Math.abs(h.wx) < 1e-9 && Math.abs(h.wz + 1) < 1e-9, JSON.stringify(h));
    assert.equal(h.pen, 1.7);
  }
});

test('ringPush: far away is clear', () => {
  assert.equal(ringPush(L_CCW, 40, 40, 1.7), null);
});

import { bridgeChain, bankTop, pastEnd, deckLine, cutPolyline } from '../world.js';
import { dropRepeats } from '../world.js';
test('bridgeChain grows a hero piece along same-named generic pieces that share an endpoint (#78)', () => {
  const P = (name, kind, pts) => ({ name, kind, pts });
  const pieces = [P('Fridolinsbrücke', 'stone', [[0, 0], [100, 0]]), P('Fridolinsbrücke', 'generic', [[100, 0], [150, 0]]),
    P('Fridolinsbrücke', 'generic', [[180, 3], [150.3, 0.2]]), P('Fridolinsbrücke', 'generic', [[150.2, 0], [180, -3]]),
    P('Andere', 'generic', [[0, 0], [-50, 0]]), P('Fridolinsbrücke', 'rail', [[100, 0], [100, 40]]), P('Fridolinsbrücke', 'generic', [[300, 0], [400, 0]])];
  assert.deepEqual(bridgeChain(pieces, 0).sort(), [0, 1, 2, 3]);       // other name, rail deck (#76) and a detached piece stay out
  assert.deepEqual(bridgeChain([P('', 'stone', [[0, 0], [1, 0]]), P('', 'generic', [[1, 0], [2, 0]])], 0), [0]);
});
test('bankTop is the first sample where the rise over the next 4 m drops below 8 %', () => {
  assert.equal(bankTop([2.6, 3.5, 4.5, 5.4, 6.6, 7.8, 8.4, 8.5, 8.55, 8.6, 8.6]), 6);   // index 5 rises (8.55 - 7.8) / 4 = 0.19, index 6 (8.6 - 8.4) / 4 = 0.05
  assert.equal(bankTop([0, 0.05, 0.1, 0.15, 0.2, 0.25]), 0);
  assert.equal(bankTop([0, 1, 2, 3, 4, 5]), 5);
  assert.equal(bankTop([5, 4, 3, 2, 1, 0]), 0);                                          // falling ground is not a bank to climb
});
test('bankTop never stops on the face: a sample whose next metre still climbs more than twice the grade is not the top (#47)', () => {
  // Fricktalstraße up the Bad Säckingen bank on the 8 m terrain: index 10 passes the 4 m chord test ((6.81 - 6.55) / 4 = 0.065)
  // although its own next metre still climbs 0.25 m -- taken as the top, it put the abutment 0.25 m down the face (0.24 m drape step)
  assert.equal(bankTop([3.58, 3.9, 4.23, 4.55, 4.87, 5.19, 5.51, 5.77, 6.03, 6.29, 6.55, 6.8, 6.83, 6.81, 6.8, 6.79, 6.78, 6.77]), 11);
  // the same road's twin on the 4 m terrain: index 10's next metre climbs 0.08, under the cap -- unchanged
  assert.equal(bankTop([3.49, 3.89, 4.29, 4.7, 5.1, 5.5, 5.91, 6.3, 6.65, 6.99, 7.34, 7.42, 7.41, 7.4, 7.39, 7.38, 7.37, 7.36]), 10);
});
test('pastEnd tells before the start, past the end and on the polyline apart', () => {
  const pts = [[0, 0], [10, 0], [10, 10]];
  assert.equal(pastEnd(pts, -1, 2), -1);
  assert.equal(pastEnd(pts, 5, 3), 0);
  assert.equal(pastEnd(pts, 11, 12), 1);
  assert.equal(pastEnd(pts, 9, 10), 0);
});
test('deckLine is linear along a -> b and clamped beyond both ends', () => {
  assert.equal(deckLine([0, 0], 7, [100, 0], 15, 50, 30), 11);
  assert.equal(deckLine([0, 0], 7, [100, 0], 15, -20, 0), 7);
  assert.equal(deckLine([0, 0], 7, [100, 0], 15, 130, 0), 15);
});
test('cutPolyline keeps the first s metres', () => {
  assert.deepEqual(cutPolyline([[0, 0], [10, 0], [10, 10]], 15), [[0, 0], [10, 0], [10, 5]]);
  assert.deepEqual(cutPolyline([[0, 0], [10, 0]], 50), [[0, 0], [10, 0]]);
  assert.deepEqual(cutPolyline([[0, 0], [10, 0]], 0), [[0, 0], [0, 0]]);
});
test('bridgeDeckOffset does not fade at ends flagged as joints (#78)', () => {
  const b = { len: 40, h0: 0, h1: 0, fade0: false };
  assert.equal(bridgeDeckOffset(b, 0), 0.3);
  assert.equal(bridgeDeckOffset(b, 40), 0);
  assert.equal(bridgeDeckOffset({ ...b, fade1: false }, 40), 0.3);
  assert.equal(bridgeDeckOffset({ len: 40, h0: 0, h1: 0 }, 0), 0);      // unflagged: today's fade
});

test('layoutFromWorld passes railBridges through and defaults to none', () => {
  const base = { roads: [], junctions: [], water: [], buildings: [], rail: [], bbox: [], waterSdf: {} };
  assert.deepEqual(layoutFromWorld(base).railBridges, []);
  assert.deepEqual(layoutFromWorld({ ...base, railBridges: [{ pts: [[0, 0], [1, 0]], layer: 1 }] }).railBridges, [{ pts: [[0, 0], [1, 0]], layer: 1 }]);
});

test('pointAtLength walks the polyline and clamps at the ends', () => {
  const pts = [[0, 0], [10, 0], [10, 10]];
  assert.deepEqual(pointAtLength(pts, 15), [10, 5]);
  assert.deepEqual(pointAtLength(pts, -3), [0, 0]);
  assert.deepEqual(pointAtLength(pts, 99), [10, 10]);
});

test('railRoadCrossings: a rail bridge over a lower, non-bridge road only', () => {
  const road = (extra) => ({ n: 'R', w: 9, bridge: false, layer: 0, pts: [[0, -20], [0, 20]], ...extra });
  const rb = [{ pts: [[-10, 5], [10, 5]], layer: 1 }];
  const [c, ...rest] = railRoadCrossings([road()], rb);
  assert.equal(rest.length, 0);
  assert.equal(c.bridge, 0); assert.equal(c.x, 0); assert.equal(c.z, 5);
  assert.equal(c.tRoad, 25); assert.equal(c.tRail, 10); assert.ok(Math.abs(c.sin - 1) < 1e-9);
  assert.deepEqual(railRoadCrossings([road({ bridge: true, layer: 1 })], rb), []);   // road bridge: road over or level with the deck
  assert.deepEqual(railRoadCrossings([road({ layer: 1 })], rb), []);                 // same layer: not under it
  assert.deepEqual(railRoadCrossings([road({ pts: [[20, -20], [20, 20]] })], rb), []);   // misses the bridge
  assert.equal(railRoadCrossings([road({ layer: undefined })], rb).length, 1);      // untagged road is layer 0
});

test('cutFloorTarget keeps 4.5 m plus the road lift under a 1.2 m deck, at most 6 m below the ground', () => {
  assert.ok(Math.abs(cutFloorTarget(20, 15) - (20 - 1.2 - 4.5 - 0.04)) < 1e-9);
  assert.equal(cutFloorTarget(10, 15), 15 - UNDERPASS.maxDepth);
});

test('cutFlat covers the deck footprint on the road plus the apron, skew-limited', () => {
  assert.equal(cutFlat(2.75, 1), 5.75);
  assert.ok(Math.abs(cutFlat(2.75, 0.1) - (2.75 / 0.3 + 3)) < 1e-9);
});

test('capFloor raises the floor until every cap point is at its own ground', () => {
  assert.deepEqual(capFloor(10, []), { f0: 10, capped: null });
  assert.deepEqual(capFloor(10, [{ rise: 3, ground: 12 }]), { f0: 10, capped: null });          // 12 - 3 = 9: already up
  const one = capFloor(10, [{ rise: 1.12, ground: 13, kind: 'dead' }]);
  assert.ok(Math.abs(one.f0 - 11.88) < 1e-9); assert.equal(one.capped.kind, 'dead');
  const two = capFloor(10, [{ rise: 1.12, ground: 13, kind: 'dead' }, { rise: 0.32, ground: 12, kind: 'bridge' }]);
  assert.ok(Math.abs(two.f0 - 11.88) < 1e-9); assert.equal(two.capped.kind, 'dead');
});

test('roadBounds spans every road point', () => {
  assert.deepEqual(roadBounds([{ pts: [[0, 5], [10, -2]] }, { pts: [[-3, 1]] }]), [-3, -2, 10, 5]);
});
test('dropEdgeCaps drops dead caps on the world edge only', () => {
  const b = [-100, -100, 100, 100];
  const edge = { x: 40, z: 99.5, kind: 'dead' }, inner = { x: 40, z: 90, kind: 'dead' }, bridge = { x: 40, z: 100, kind: 'bridge' };
  assert.deepEqual(dropEdgeCaps([edge, inner, bridge], b), [inner, bridge]);
  assert.deepEqual(dropEdgeCaps([{ x: -100.8, z: 0, kind: 'dead' }], b), []);
  assert.deepEqual(dropEdgeCaps([{ x: -98.9, z: 0, kind: 'dead' }], b).length, 1);
});

// review of #156: makeCut's reach -> network -> cap loop, pulled out so its iteration limit can be tested
test('settleCut: raises the floor cap by cap until no cap lifts it, and rebuilds the arms from the floor it keeps', () => {
  const seen = [], net = (c) => { seen.push(c.f0); return { arms: [{ f0: c.f0 }], caps: c.f0 < 12 ? [{ rise: 0, ground: 12, kind: 'dead' }] : [] }; };
  const cut = settleCut({ f0: 10, capped: null }, net);
  assert.equal(cut.f0, 12); assert.equal(cut.capped.kind, 'dead'); assert.equal(cut.unsettled, false);
  assert.deepEqual(seen, [10, 12]); assert.deepEqual(cut.arms, [{ f0: 12 }]);
  const flat = settleCut({ f0: 10, capped: null }, () => ({ arms: [], caps: [] }));
  assert.equal(flat.f0, 10); assert.equal(flat.capped, null); assert.equal(flat.unsettled, false);
});

test('settleCut: a floor that never settles keeps the last (shallowest) cap, matching arms, and says so', () => {
  // every pass demands 1 m more: the loop gives up after `tries`, but never with the floor below a cap it has seen
  const net = (c) => ({ arms: [{ f0: c.f0 }], caps: [{ rise: 0, ground: c.f0 + 1, kind: 'dead', at: c.f0 }] });
  const cut = settleCut({ f0: 10, capped: null }, net, 3);
  assert.equal(cut.f0, 14);                                   // 10 -> 11 -> 12 -> 13 -> 14: four caps over tries + 1 passes
  assert.equal(cut.capped.ground, 14); assert.equal(cut.capped.at, 13);   // capped names the cap the floor actually meets
  assert.deepEqual(cut.arms, [{ f0: 14 }]);                   // arms start from the floor that is kept, not the one before it
  assert.equal(cut.unsettled, true);
});

const CUT = { pts: [[0, -100], [0, 100]], t: 100, hw: 4.5, flat: 6, f0: 10, reach: [30, 40] };   // crossing at z = 0
test('cutFloor is level under the deck band and ramps out at 8 %', () => {
  assert.equal(cutFloor(CUT, 0), 10);
  assert.equal(cutFloor(CUT, -6), 10);
  assert.ok(Math.abs(cutFloor(CUT, 16) - 10.8) < 1e-9);
  assert.ok(Math.abs(cutFloor(CUT, -16) - 10.8) < 1e-9);
  assert.ok(Math.abs(cutFloor({ f0: 10, flat: 0, grade: 0.12 }, -10) - 11.2) < 1e-9);   // #120: an arm ramps at its own grade
});

test('armReach: per side, where the floor meets the ground, else the piece end, else the budget', () => {
  const c = { t: 100, flat: 6, f0: 10 };
  assert.deepEqual(armReach(c, (s) => (s >= 0 ? 12.4 : 10.4), 200), [{ s: 11, why: 'ground' }, { s: 36, why: 'ground' }]);
  assert.deepEqual(armReach(c, () => 100, 200), [{ s: 81, why: 'budget' }, { s: 81, why: 'budget' }]);   // flat + maxDepth / grade
  assert.deepEqual(armReach(c, () => 100, 120), [{ s: 81, why: 'budget' }, { s: 20, why: 'end' }]);
  assert.deepEqual(armReach(c, () => 9, 200), [{ s: 0, why: 'ground' }, { s: 0, why: 'ground' }]);    // the deck is high enough
  const arm = { t: 0, flat: 0, f0: 10, grade: 0.12 };
  assert.deepEqual(armReach(arm, () => 12, 100), [{ s: 0, why: 'end' }, { s: 17, why: 'ground' }]);   // 2 / 0.12 = 16.7
  const deep = armReach(arm, () => 100, 100);
  assert.equal(deep[1].why, 'budget'); assert.ok(Math.abs(deep[1].s - 50) < 1e-9);                      // maxDepth / sideGrade
});

// #156: an anchor on a piece end can land a hair past it in floating point (nearestOnPolyline); the reach that side is 0, never
// negative -- a reach of -3.6e-15 left an empty profile and an IndexError in test_side_roads_descend_with_the_cut
test('armReach: an anchor a hair past the road end reaches 0 there, not less', () => {
  const r = armReach({ t: 10 + 1e-12, flat: 0, f0: 10, grade: 0.08 }, () => 20, 10);
  assert.deepEqual(r[1], { s: 0, why: 'end' });
  assert.deepEqual(armReach({ t: -1e-12, flat: 0, f0: 10, grade: 0.08 }, () => 20, 10)[0], { s: 0, why: 'end' });
});

test('cutFloorAt: the floor inside the corridor (to the middle of the wall) and the reach, else null', () => {
  assert.equal(cutFloorAt(CUT, 0, 0), 10);
  assert.equal(cutFloorAt(CUT, 6.5, 0), 10);                             // hw 4.5 + margin 1 + wall / 2
  assert.equal(cutFloorAt(CUT, 6.6, 0), null);
  assert.ok(Math.abs(cutFloorAt(CUT, 0, 31) - 12) < 1e-9);
  assert.equal(cutFloorAt(CUT, 0, -31), null);
  assert.ok(Math.abs(cutFloorAt(CUT, 0, 40) - 12.72) < 1e-9);
  assert.equal(cutFloorAt(CUT, 0, 40.5), null);
});

// #1234: a caller that already has the point's nearest road point passes it on; the floor is the same
test('cutFloorAt_givenTheNearestPoint_returnsTheSameFloor', () => {
  for (const [x, z] of [[0, 0], [6.5, 0], [6.6, 0], [0, 31], [0, -31], [0, 40], [0, 40.5]])
    assert.equal(cutFloorAt(CUT, x, z, undefined, null, nearestOnPolyline(CUT.pts, x, z)), cutFloorAt(CUT, x, z));
  assert.equal(cutFloorAt(CUT, 0, 0, undefined, null, { t: CUT.t, d: 99 }), null);   // it is used, not looked up again
});

// #156: past its road's end an arm's corridor is a half disc around the end point (the nearest road point is the end). Held
// level there it lay under the next piece of the street, which ramps on from the same floor, and stepped up 0.3 m where the
// disc ended (Rütistrasse); it goes on ramping instead, as if the road went on
test('cutFloorAt: past the road end the floor keeps ramping along the end direction', () => {
  const arm = { pts: [[0, 0], [10, 0]], t: 0, hw: 2.75, flat: 0, f0: 10, grade: 0.12, reach: [0, 10] };
  assert.ok(Math.abs(cutFloorAt(arm, 10, 1) - 11.2) < 1e-9);                       // at the end
  assert.ok(Math.abs(cutFloorAt(arm, 12, 1) - 11.44) < 1e-9);                      // 2 m past it
});

// #156: an arm whose road starts at its anchor lowers nothing behind that start: the road it leaves covers the junction. Its
// level start held a half disc there under the cut street's own next piece, which ramps on from the junction, and the floor
// stepped up 0.4-0.5 m where the disc ended (Rohrmatt over Hauptstrasse, Dammstrasse over Laufenburgerstrasse north)
test('cutFloorAt: nothing behind an arm anchored at its road end', () => {
  const side = { pts: [[0, 0], [10, 0]], t: 0, hw: 2.75, flat: 4.75, f0: 10, grade: 0.12, reach: [0, 10] };
  assert.equal(cutFloorAt(side, -2, 1), null);
  assert.equal(cutFloorAt(side, 0.5, 3), 10);                                      // beside its first metres it is level
  assert.equal(cutFloorAt({ ...side, pts: [[10, 0], [0, 0]], t: 10, reach: [10, 0] }, -2, 1), null);   // anchored at the far end
});

test('cutBounds holds every point with a floor, padded by the wall and one cell', () => {
  const [x0, z0, x1, z1] = cutBounds(CUT);
  [-8.5, -38.5, 8.5, 48.5].forEach((want, k) => assert.ok(Math.abs([x0, z0, x1, z1][k] - want) < 1e-9, `${k}: ${[x0, z0, x1, z1][k]}`));   // reach plus hw 4.5 + margin 1 + wall 2 + 1
  for (let x = -20; x <= 20; x += 0.5) for (let z = -60; z <= 60; z += 0.5) if (cutFloorAt(CUT, x, z) !== null) assert.ok(x > x0 && x < x1 && z > z0 && z < z1, `${x},${z}`);
});

// review of #156: past an end on its budget the floor runs out to the ground, by the depth left there over depth / runout m
const RUN = { ...CUT, out: [null, { d: 4, len: 16 }] }, RUN_GROUND = () => 16.72;     // 12.72 at the end (z = 40) + 4
test('cutFloorAt: past a budget end the floor runs out to the ground, linearly in its depth', () => {
  assert.ok(Math.abs(cutFloorAt(RUN, 0, 40, UNDERPASS, RUN_GROUND) - 12.72) < 1e-9);   // the ramp's own end
  assert.ok(Math.abs(cutFloorAt(RUN, 0, 48, UNDERPASS, RUN_GROUND) - 14.72) < 1e-9);   // half way: half the depth left
  assert.ok(Math.abs(cutFloorAt(RUN, 3, 48, UNDERPASS, RUN_GROUND) - 14.72) < 1e-9);   // level across the corridor
  assert.ok(Math.abs(cutFloorAt(RUN, 0, 56, UNDERPASS, RUN_GROUND) - 16.72) < 1e-9);   // on the ground
  assert.equal(cutFloorAt(RUN, 0, 56.5, UNDERPASS, RUN_GROUND), null);
  assert.equal(cutFloorAt(RUN, 0, -31, UNDERPASS, RUN_GROUND), null);                 // the other end has no run-out
  assert.equal(cutFloorAt(RUN, 0, 48), null);                                         // and without the ground there is none
});

test('cutBounds holds the run-out too', () => {
  const [, , , z1] = cutBounds(RUN);
  assert.ok(Math.abs(z1 - 64.5) < 1e-9, `${z1}`);                                      // 40 + 16 + 4.5 + 1 + 2 + 1
  assert.deepEqual(armSpan(RUN), [70, 156]); assert.deepEqual(armSpan(CUT), [70, 140]);
});

// #156: the 1 m patch cells carry a lowered vertex up to sqrt(2) m on along the diagonal. An arm's `lat` (set by the build)
// stops the lowering that far inside the wall's outer face, so nothing behind a wall is lowered; without it the corridor is
// hw + margin + wall / 2 as before (the hideout's cuts)
test('cutFloorAt: an arm with lat lowers nothing further than lat off its road', () => {
  const lat = 4.5 + 1 + 2 - Math.SQRT2;
  assert.equal(cutFloorAt({ ...CUT, lat }, lat - 0.01, 0), 10);
  assert.equal(cutFloorAt({ ...CUT, lat }, lat + 0.01, 0), null);
  assert.equal(cutFloorAt(CUT, lat + 0.01, 0), 10);
});

// PR #156, option (a): Bahndammstrasse (OSM 51546380) and the service road leaving it (221958487) run side by side for ~30 m,
// 1.85-2.84 m apart edge to edge. A wall needs margin + wall + margin = 4 m there, so every point between them is one shared
// trough: these are the 64 points __mm.openCutFaces found open there (rounded to 0.1 m), with the two roads as in the world
const BAHNDAMM = { w: 5.5, pts: [[-890.1, 1228.6], [-883.2, 1232.1], [-878.3, 1233.6], [-872.1, 1234.1], [-858.6, 1233.5], [-845.3, 1231.8], [-827.1, 1228.0], [-790.6, 1222.6]] };
const SERVICE = { w: 4.0, pts: [[-883.2, 1232.1], [-877.8, 1238.4], [-873.2, 1240.4], [-865.1, 1241.0], [-844.5, 1239.0], [-840.1, 1239.9], [-837.4, 1242.7]] };
const GORE = [[-866.9, 1237.8], [-866.4, 1237.8], [-865.9, 1237.8], [-865.4, 1237.8], [-864.9, 1237.8], [-864.4, 1237.8], [-863.9, 1237.8], [-860.4, 1237.3], [-859.9, 1237.3], [-859.4, 1237.3], [-858.9, 1237.3], [-854.9, 1236.8], [-854.4, 1236.8], [-853.9, 1236.8], [-850.9, 1236.3], [-850.4, 1236.3], [-849.9, 1236.3], [-849.4, 1236.3], [-848.9, 1236.3], [-848.4, 1236.3], [-847.4, 1235.8], [-846.9, 1235.8], [-846.4, 1235.8], [-845.9, 1235.8], [-845.4, 1235.8], [-844.9, 1235.8], [-844.4, 1235.8], [-843.9, 1235.3], [-843.9, 1235.8], [-866.2, 1237.6], [-865.7, 1237.6], [-865.2, 1237.6], [-864.7, 1237.6], [-864.2, 1237.6], [-863.7, 1237.6], [-863.2, 1237.6], [-862.7, 1237.6], [-862.2, 1237.6], [-861.7, 1237.6], [-861.2, 1237.6], [-856.7, 1237.1], [-856.2, 1237.1], [-853.2, 1236.6], [-852.7, 1236.6], [-852.2, 1236.6], [-851.7, 1236.6], [-851.2, 1236.6], [-849.2, 1236.1], [-848.7, 1236.1], [-848.2, 1236.1], [-847.7, 1236.1], [-847.2, 1236.1], [-846.7, 1236.1], [-846.2, 1236.1], [-845.7, 1236.1], [-845.2, 1235.6], [-844.7, 1235.6], [-844.2, 1235.6], [-843.7, 1235.6], [-843.7, 1236.1], [-843.2, 1235.6], [-843.2, 1236.1], [-843.4, 1235.3], [-843.4, 1235.8]];
test('sharedTrough: the 64 points between Bahndammstrasse and the service road beside it', () => {
  assert.equal(GORE.length, 64);
  for (const [x, z] of GORE) assert.equal(sharedTrough(x, z, [BAHNDAMM, SERVICE]), true, `${x},${z}`);
});

test('sharedTrough: an ordinary open bank is not one', () => {
  const road = { w: 5.5, pts: [[0, 0], [100, 0]] }, far = { w: 5.5, pts: [[0, 30], [100, 30]] };
  assert.equal(sharedTrough(50, 4.5, [road]), false);                                  // one road, 1.75 m past its margin
  assert.equal(sharedTrough(50, 4.5, [road, far]), false);                             // a road across the bank, 22.5 m on
  const wide = { w: 5.5, pts: [[0, 9.6], [100, 9.6]] };                                // edges 4.1 m apart: a wall fits
  assert.equal(sharedTrough(50, 4.8, [road, wide]), false);
  const tight = { w: 5.5, pts: [[0, 9.4], [100, 9.4]] };                               // edges 3.9 m apart: it does not
  assert.equal(sharedTrough(50, 4.7, [road, tight]), true);
  // Hauptstrasse Stein, behind its wall (3.3 m off 653943243, the next piece and Rohrmatt further): roads not facing it
  const HAUPT = [{ w: 9, pts: [[-240.1, 1066.9], [-178.5, 1119.5]] }, { w: 9, pts: [[-262.4, 1055.5], [-240.1, 1066.9]] }, { w: 5.5, pts: [[-213.1, 1048.6], [-225.7, 1054.5], [-240.1, 1066.9]] }];
  assert.equal(sharedTrough(-241.6, 1075.9, HAUPT), false);
  // the acute Hauptstrasse / Rohrmatt corner: both edges ~1 m off, but the roads meet there, they do not face each other
  assert.equal(sharedTrough(-232.9, 1065.8, HAUPT), false);
});

test('patch cells cover the whole footprint (clamped to the grid)', () => {
  const G = { x0: 0, z0: 0, dx: 16, dz: 16, nx: 10, nz: 10 };
  assert.deepEqual(patchCells([20, 20, 40, 33], G), [[1, 1], [2, 1], [1, 2], [2, 2]]);
  assert.deepEqual(patchCells([-11.5, -43.5, 11.5, 43.5], G), [[0, 0], [0, 1], [0, 2]]);
});

test('triLerp matches the corners and splits along u + v = 1', () => {
  assert.equal(triLerp(1, 2, 3, 4, 0, 0), 1);
  assert.equal(triLerp(1, 2, 3, 4, 0, 1), 2);
  assert.equal(triLerp(1, 2, 3, 4, 1, 1), 3);
  assert.equal(triLerp(1, 2, 3, 4, 1, 0), 4);
  assert.equal(triLerp(1, 2, 3, 4, 0.25, 0.25), 1 + 3 * 0.25 + 1 * 0.25);
});

test('mergeIntervals joins overlapping spans and sorts them', () => {
  assert.deepEqual(mergeIntervals([[30, 40], [0, 10], [5, 20]]), [[0, 20], [30, 40]]);
  assert.deepEqual(mergeIntervals([]), []);
});

test('wallStations: pieces of about `step` m on both sides at `offset`, normals pointing away from the road', () => {
  const pts = [[0, -100], [0, 100]], ws = wallStations(pts, [[90, 110], [100, 105]], 6.5, 2);   // the second span lies inside the first
  assert.equal(ws.length, 20);
  const first = ws.filter((w) => Math.abs(w.t - 91) < 1e-9);
  assert.equal(first.length, 2);
  for (const w of first) {
    assert.ok(Math.abs(Math.abs(w.x) - 6.5) < 1e-9 && Math.abs(w.z + 9) < 1e-9, `${w.x},${w.z}`);
    assert.ok(Math.abs(w.nx - Math.sign(w.x)) < 1e-9 && Math.abs(w.nz) < 1e-9);
    assert.ok(Math.abs(w.len - 2) < 1e-9 && Math.abs(w.rot - Math.PI / 2) < 1e-9);
  }
});

// #156: a piece is the chord of the wall line, not the road's chord moved out -- on the outside of a bend the moved chords
// fall short of each other and leave wedges of open bank between them (Kapfstrasse, the service road's hairpin)
test('wallStations: on a bend the pieces of the outer wall meet end to end', () => {
  const pts = [[0, 0], [0, 20], [20, 20]];                                             // a right angle at (0, 20)
  for (const side of [-1, 1]) {
    const ws = wallStations(pts, [[10, 30]], 4, 2, [side]);
    const ends = ws.map((w) => [-1, 1].map((k) => [w.x + k * Math.cos(w.rot) * w.len / 2, w.z + k * Math.sin(w.rot) * w.len / 2]));
    for (let i = 0; i + 1 < ends.length; i++) {
      const [ax, az] = ends[i][1], [bx, bz] = ends[i + 1][0];
      if (side === 1) assert.ok(Math.hypot(ax - bx, az - bz) < 1e-6, `piece ${i}: ${ax},${az} -> ${bx},${bz}`);   // x < 0, then z > 20: the outer side
    }
    for (const w of ws) assert.ok(Math.abs(Math.hypot(w.nx, w.nz) - 1) < 1e-9 && (w.nx * Math.cos(w.rot) + w.nz * Math.sin(w.rot)) ** 2 < 1e-12);
  }
});

test('wallStations builds only the sides asked for', () => {
  const ws = wallStations([[0, -100], [0, 100]], [[90, 110]], 6.5, 2, [1]);
  assert.equal(ws.length, 10);
  assert.ok(ws.every((w) => w.side === 1 && Math.abs(w.x + 6.5) < 1e-9));
});

test('wallSpans trims a wall run where its centre line enters another road', () => {
  const pts = [[0, -100], [0, 100]];
  assert.deepEqual(wallSpans(pts, [[90, 110]], 6.5, 1, () => false), [[90, 110]]);
  const sp = wallSpans(pts, [[90, 110]], 6.5, 1, (x, z) => Math.abs(z) < 3 && x < 0);   // a side road along x < 0 at z = 0
  assert.equal(sp.length, 2);
  // the gap edges land within one 0.25 m sample of the side road's corridor (3 m here)
  assert.ok(Math.abs(sp[0][0] - 90) < 1e-9 && Math.abs(sp[0][1] - 97) <= 0.25 && Math.abs(sp[1][0] - 103) <= 0.25 && Math.abs(sp[1][1] - 110) < 1e-9, JSON.stringify(sp));
  assert.deepEqual(wallSpans(pts, [[90, 110]], 6.5, -1, (x, z) => Math.abs(z) < 3 && x < 0), [[90, 110]]);   // the far side stays closed
});

// #156: the run ends on the corridor itself, not on the last 0.25 m sample before it, so the trim slack in index.html is all
// that stays open at a corner (a gap of up to 0.25 m more left a notch of open bank where the two runs meet)
test('wallSpans finds the gap edges to the centimetre', () => {
  const sp = wallSpans([[0, -100], [0, 100]], [[90, 110]], 6.5, 1, (x, z) => Math.abs(z) < 3.1 && x < 0);
  assert.ok(Math.abs(sp[0][1] - 96.9) < 0.01 && Math.abs(sp[1][0] - 103.1) < 0.01, JSON.stringify(sp));
});

// #120: a main road along z (crossing at z = 0, floor 10, level 6 m), side roads at z = 20; flat ground at 14 unless given
// review of #156: a span reaching past the road's end (a run-out can) stops at the end; past it both tangent samples clamp to
// the end point, so the normal there would point along +z instead of off the road
test('wallSpans keeps a run on its road: a span past the end stops at the end', () => {
  const pts = [[0, 0], [0, 10]];                                                   // along +z: side 1 lies at x = -3
  assert.deepEqual(wallSpans(pts, [[8, 12]], 3, 1, () => false), [[8, 10]]);
  assert.deepEqual(wallSpans(pts, [[-2, 2]], 3, 1, () => false), [[0, 2]]);
  assert.deepEqual(wallSpans(pts, [[8, 12]], 3, 1, (x) => x < -2), []);            // the wall line is blocked all along
});

// #156: the cut patches are 1 m cells, so the lowering runs out over up to 1 m past where a floor ends; a run may reach that far
// past its road's end too (the outside of a bend between two pieces), its normal taken from the end segment
test('wallSpans/wallStations: an overhang past the road end, with the end segment normal', () => {
  const pts = [[0, 0], [0, 10]];                                                   // along +z: side 1 lies at x = -3
  assert.deepEqual(wallSpans(pts, [[8, 12]], 3, 1, () => false, 1), [[8, 11]]);
  assert.deepEqual(wallSpans(pts, [[-2, 2]], 3, 1, () => false, 1), [[-1, 2]]);
  assert.deepEqual(wallSpans(pts, [[8, 12]], 3, 1, (x) => x < -2, 1), []);         // the wall line is blocked all along
  const [w] = wallStations(pts, [[9, 11]], 3, 2, [1]);
  assert.ok(Math.abs(w.x + 3) < 1e-9 && Math.abs(w.z - 10) < 1e-9 && Math.abs(w.len - 2) < 1e-9 && Math.abs(w.rot - Math.PI / 2) < 1e-9, JSON.stringify(w));
});

// #156: where a side road leaves another at an acute angle, both wall runs stop WALL_SLACK (0.28 m) short of the other road's
// wall line, and the corner point just beyond both margins lies (0.28 + cos a) / sin a past both run ends -- more than the
// 0.3 m a wall covers for a < 90 deg (Hauptstrasse/Rohrmatt, Laufenburgerstrasse/Grendelweg and /Dammstrasse). cornerPiece
// closes it with one short piece across the corner's bisector whose centre and ends keep the same distances as a run end.
const SLACK = 0.28, covers = (ws, x, z) => ws.some((w) => { const dx = x - w.x, dz = z - w.z, c = Math.cos(w.rot), s = Math.sin(w.rot); return Math.abs(dx * c + dz * s) <= w.len / 2 + 0.3 && Math.abs(-dx * s + dz * c) <= UNDERPASS.wall / 2 + 0.3; });
const edgeDist = (r, x, z) => nearestOnPolyline(r.pts, x, z).d - r.w / 2;
function acuteCorner(deg) {
  const al = deg * Math.PI / 180, B = { w: 8, pts: [[0, -60], [0, 60]] }, A = { w: 5.5, pts: [[0, 0], [60 * Math.sin(al), 60 * Math.cos(al)]] };
  const offA = A.w / 2 + 2, offB = B.w / 2 + 2, blockedBy = (r) => (x, z) => edgeDist(r, x, z) < UNDERPASS.margin + SLACK;
  const runA = wallSpans(A.pts, [[0, 30]], offA, 1, blockedBy(B)), runB = wallSpans(B.pts, [[40, 100]], offB, -1, blockedBy(A));   // side 1 of A, side -1 of B: the wedge
  const ws = [...wallStations(A.pts, runA, offA, 2, [1]), ...wallStations(B.pts, runB, offB, 2, [-1])];
  const t = runA[0][0], [qx, qz] = pointAtLength(A.pts, t), nA = [-Math.cos(al), Math.sin(al)], E = [qx + nA[0] * offA, qz + nA[1] * offA];
  const nb = nearestOnPolyline(B.pts, ...E), qB = pointAtLength(B.pts, nb.t), nB = [(E[0] - qB[0]) / nb.d, (E[1] - qB[1]) / nb.d];
  const cap = cornerPiece({ q: [qx, qz], n: nA, hw: A.w / 2 }, { q: qB, n: nB, hw: B.w / 2 }, UNDERPASS.margin + SLACK + 0.02);
  // the corner the cut lowers: beyond both margins, within 3 m (the wall's outer face) of one of the two roads, in the wedge
  const open = (pieces) => { const out = []; for (let x = 0; x <= 12; x += 0.05) for (let z = 0; z <= 14; z += 0.05) { const ea = edgeDist(A, x, z), eb = edgeDist(B, x, z); if (ea >= 1 && eb >= 1 && Math.min(ea, eb) <= 3 && z > x / Math.tan(al) && !covers(pieces, x, z)) out.push([x, z]); } return out; };
  return { A, B, ws, cap, open };
}
test('cornerPiece: an acute corner left open by the two trimmed runs is closed by one piece across its bisector', () => {
  for (const deg of [50, 71, 81]) {
    const { A, B, ws, cap, open } = acuteCorner(deg);
    assert.ok(open(ws).length > 0, `${deg} deg: the runs alone leave the corner open`);
    assert.ok(cap, `${deg} deg: a piece`);
    assert.deepEqual(open([...ws, cap]), [], `${deg} deg`);
    for (const r of [A, B]) assert.ok(edgeDist(r, cap.x, cap.z) >= UNDERPASS.margin, `${deg} deg: centre outside the corridor`);
    for (const k of [-1, 1]) for (const r of [A, B]) assert.ok(edgeDist(r, cap.x + k * Math.cos(cap.rot) * cap.len / 2, cap.z + k * Math.sin(cap.rot) * cap.len / 2) >= UNDERPASS.margin + 0.25, `${deg} deg: ends keep the run-end slack`);
    assert.ok(Math.abs(Math.hypot(cap.nx, cap.nz) - 1) < 1e-9 && Math.abs(cap.nx * Math.cos(cap.rot) + cap.nz * Math.sin(cap.rot)) < 1e-9);
  }
});
test('cornerPiece: none where the roads meet at 90 deg or more (the runs close that corner)', () => {
  const a = { q: [0, 0], n: [1, 0], hw: 2.75 };
  assert.equal(cornerPiece(a, { q: [0, 0], n: [0, 1], hw: 4 }, 1.3), null);             // square
  assert.equal(cornerPiece(a, { q: [0, 0], n: [Math.SQRT1_2, Math.SQRT1_2], hw: 4 }, 1.3), null);   // 135 deg
});

const MAIN_RD = { id: 1, n: 'Main', w: 9, pts: [[0, -100], [0, 100]] };
const MAIN = (road = MAIN_RD, t = 100) => {
  const c = { pts: road.pts, road, t, hw: road.w / 2, flat: 6, f0: 10 };
  c.reach = armReach(c, () => 14, polylineLength(road.pts)).map((p) => p.s);
  return c;
};
const flat14 = () => 14;

test('armNodes: junctions on the road and reached piece ends, inside the reach, not the anchor', () => {
  const c = { pts: [[0, -100], [0, 100]], t: 100, hw: 4.5, reach: [56, 56] };
  assert.deepEqual(armNodes(c, [[0, 20, 3], [0, -30, 3], [50, 0, 3], [0, 80, 3], [0, 20.3, 3], [0, 0.2, 3]], 200),
    [{ x: 0, z: 20, s: 20, end: false }, { x: 0, z: -30, s: -30, end: false }]);
  assert.deepEqual(armNodes({ ...c, reach: [100, 0] }, [], 200), [{ x: 0, z: -100, s: -100, end: true }]);
});

test('cutNetwork: a side road joining inside the reach descends from the floor there at the side grade', () => {
  const side = { id: 2, n: 'Side', w: 5.5, pts: [[0, 20], [60, 20]] };
  const { arms, caps } = cutNetwork(MAIN(), [MAIN_RD, side], [[0, 20, 3]], flat14);
  assert.equal(arms.length, 1); assert.deepEqual(caps, []);
  const a = arms[0];
  assert.equal(a.road, side); assert.equal(a.t, 0); assert.equal(a.grade, 0.12); assert.equal(a.flat, 6.5);   // the main road's corridor it crosses
  assert.ok(Math.abs(a.f0 - 11.12) < 1e-9);                                        // 10 + 0.08 * (20 - 6)
  assert.deepEqual(a.reach, [0, 31]); assert.deepEqual(a.stop, ['end', 'ground']);   // 6.5 + 2.88 / 0.12
});

// #156: a side road leaving at a slant stays in the main road's corridor for longer than its width; the main floor climbs under
// it there, so a side floor held at the junction would sink below the main road and step across its carriageway
test('cutNetwork: a side road leaving at a slant stays level until it is out of the corridor, at the floor there', () => {
  const side = { id: 2, n: 'Side', w: 5.5, pts: [[0, 20], [60, 20 + 60 * Math.tan(Math.PI / 3)]] };   // 30 degrees off the main road
  const { arms } = cutNetwork(MAIN(), [MAIN_RD, side], [[0, 20, 3]], flat14);
  const a = arms[0], sExit = 6.5 / Math.sin(Math.PI / 6);                           // 13 m to leave the 6.5 m corridor
  assert.ok(Math.abs(a.flat - sExit) < 1e-3, `flat ${a.flat}`);
  assert.ok(Math.abs(a.f0 - (10 + 0.08 * (20 + sExit * Math.cos(Math.PI / 6) - 6))) < 1e-3, `f0 ${a.f0}`);   // the main floor there
  for (let s = 0; s <= 13; s += 1) {                                                // nowhere below the main floor beside it
    const [x, z] = pointAtLength(side.pts, s), main = 10 + 0.08 * Math.max(0, Math.abs(z) - 6);
    assert.ok(cutFloor(a, s) >= main - 1e-6, `s ${s}: side ${cutFloor(a, s)} < main ${main}`);
  }
});

test('cutNetwork: a dead end caps the floor by its rise along the network', () => {
  const stub = { id: 2, n: 'Side', w: 5.5, pts: [[0, 20], [10, 20]] };
  const { arms, caps } = cutNetwork(MAIN(), [MAIN_RD, stub], [[0, 20, 3]], flat14);
  assert.equal(arms.length, 1); assert.equal(caps.length, 1);
  assert.equal(caps[0].kind, 'dead'); assert.ok(Math.abs(caps[0].rise - 1.54) < 1e-9);   // 1.12 on the main road + 0.12 * (10 - 6.5)
  assert.ok(Math.abs(capFloor(10, caps).f0 - 12.46) < 1e-9);
});

test('cutNetwork: a bridge piece at a node is no arm but a cap', () => {
  const br = { id: 2, n: 'Side', w: 5.5, pts: [[0, 20], [60, 20]], bridge: true };
  const { arms, caps } = cutNetwork(MAIN(), [MAIN_RD, br], [[0, 20, 3]], flat14);
  assert.equal(arms.length, 0); assert.equal(caps.length, 1); assert.equal(caps[0].kind, 'bridge');
  assert.ok(Math.abs(capFloor(10, caps).f0 - 12.88) < 1e-9);
});

test('cutNetwork: the cut road going on in its next piece keeps the cut grade', () => {
  const m1 = { id: 1, n: 'Main', w: 9, pts: [[0, -100], [0, 20]] }, m2 = { id: 1, n: 'Main', w: 9, pts: [[0, 20], [0, 100]] };
  const cut = MAIN(m1);
  assert.deepEqual(cut.reach, [56, 20]);                                            // stops at its piece end
  const { arms, caps } = cutNetwork(cut, [m1, m2], [], flat14);
  assert.equal(arms.length, 1); assert.deepEqual(caps, []);
  assert.equal(arms[0].grade, 0.08); assert.deepEqual(arms[0].reach, [0, 36]);      // 20 + 36 = 56, as one road
});

test('cutNetwork: an arm meeting another road on its ramp spreads into it', () => {
  const stub = { id: 2, n: 'Side', w: 5.5, pts: [[0, 20], [10, 20]] }, next = { id: 3, n: 'Other', w: 5.5, pts: [[10, 20], [10, 80]] };
  const { arms, caps } = cutNetwork(MAIN(), [MAIN_RD, stub, next], [[0, 20, 3]], flat14);
  assert.equal(arms.length, 2); assert.deepEqual(caps, []);
  assert.equal(arms[1].road, next); assert.ok(Math.abs(arms[1].f0 - 11.54) < 1e-9); assert.deepEqual(arms[1].reach, [0, 26]);
});

// A road climbing steeper than sideGrade outruns the ramp: the arm ends on its budget, still below the ground, and does not
// cap -- like a main cut's own side (#119). Capping it loses the underpass instead (measured at Bahndammstrasse, see #120).
test('cutNetwork: an arm still below the ground at its budget ends there and does not cap the floor', () => {
  const side = { id: 2, n: 'Side', w: 5.5, pts: [[0, 20], [200, 20]] }, climb = (x) => 14 + 0.2 * Math.max(0, x);
  const { arms, caps } = cutNetwork(MAIN(), [MAIN_RD, side], [[0, 20, 3]], climb);
  assert.deepEqual(caps, []);
  assert.deepEqual(arms[0].stop, ['end', 'budget']); assert.ok(Math.abs(arms[0].reach[1] - 56.5) < 1e-9);   // flat + maxDepth / sideGrade
});

test('cutNetwork: an arm ending on its budget runs out to the ground at UNDERPASS.runout per metre (review of #156)', () => {
  const side = { id: 2, n: 'Side', w: 5.5, pts: [[0, 20], [200, 20]] }, climb = (x) => 14 + 0.2 * Math.max(0, x);
  const { arms } = cutNetwork(MAIN(), [MAIN_RD, side], [[0, 20, 3]], climb);
  assert.equal(arms[0].out[0], null);                                                   // ends on its piece end
  const o = arms[0].out[1], d = 14 + 0.2 * 56.5 - (11.12 + 0.12 * 50);                  // ground - floor at the budget end
  assert.ok(Math.abs(o.d - d) < 1e-9 && Math.abs(o.len - d / UNDERPASS.runout) < 1e-9, JSON.stringify(o));
});

test('budgetRunOut_sideOnItsBudgetBelowTheGround_runsOutTheDepthLeftAtRunout', () => {
  const c = { t: 100, flat: 6, f0: 10, grade: 0.08 };
  const reach = [{ s: 30, why: 'ground' }, { s: 81, why: 'budget' }];
  const seen = [];
  const out = budgetRunOut(c, reach, (s) => { seen.push(s); return 10 + 0.1 * Math.abs(s); });   // ground 18.1 at s = 81, floor 16
  assert.equal(out[0], null);                                                                    // stopped on the ground
  assert.ok(Math.abs(out[1].d - 2.1) < 1e-9 && Math.abs(out[1].len - 2.1 / UNDERPASS.runout) < 1e-9, JSON.stringify(out[1]));
  assert.deepEqual(seen, [81]);                                                                  // asks the ground at the budget end only
});

test('budgetRunOut_budgetOnTheMinusSide_readsTheGroundAtNegativeS', () => {
  const c = { t: 100, flat: 6, f0: 10 };
  const out = budgetRunOut(c, [{ s: 81, why: 'budget' }, { s: 20, why: 'end' }], (s) => (s < 0 ? 17 : 100));
  assert.ok(Math.abs(out[0].d - 1) < 1e-9, JSON.stringify(out[0]));                               // 17 - (10 + 0.08 * 75)
  assert.equal(out[1], null);                                                                    // a piece end gets none
});

test('budgetRunOut_budgetEndAtOrAboveTheGround_hasNoRunOut', () => {
  const c = { t: 100, flat: 6, f0: 10 };
  assert.deepEqual(budgetRunOut(c, [{ s: 81, why: 'budget' }, { s: 81, why: 'budget' }], () => 16), [null, null]);
});

test('treeTrunkR_TreeHeight_ScalesWithTheTrunkNotTheCrown', () => {
  assert.equal(TREE_TRUNK, 0.06);
  assert.ok(Math.abs(treeTrunkR(6) - 0.36) < 1e-9);
  assert.ok(Math.abs(treeTrunkR(12) - 0.72) < 1e-9);
  assert.ok(treeTrunkR(12) < 0.45 * 12 / 4, 'far inside the crown (0.45 h)');
});

test('treeCollider_TreeOnTerrain_IsACircleAtTheTrunkUpToTheCrownTop', () => {
  const o = treeCollider(100, -50, 10, 4);
  const r = treeTrunkR(10);
  assert.deepEqual(o, { x: 100, z: -50, hw: r, hd: r, c: 1, s: 0, h: 14, circle: r, low: true });   // low: a car above the crown top passes over
});

test('forestCollider_ForestTree_IsTheTrunkCircleFlaggedForest', () => {
  const o = forestCollider(100, -50, 10, 4), t = treeCollider(100, -50, 10, 4);
  assert.equal(o.forest, true);
  for (const k of ['x', 'z', 'hw', 'hd', 'c', 's', 'h', 'circle', 'low']) assert.equal(o[k], t[k], k);
});

test('floorDrag_InsideAWoodOffTheRoad_IsTheForestDrag', () => {
  assert.equal(floorDrag(true, 3), FOREST_FLOOR.drag);
});

test('floorDrag_OnARoadThroughAWood_IsZero', () => {
  assert.equal(floorDrag(true, 0), 0);
  assert.equal(floorDrag(true, -1), 0);
});

test('rollingDrag_WetInAWoodOffTheRoad_AddsTheForestDragToTheWetDrag', () => {
  assert.equal(rollingDrag(true, 0.9, true, 3), 0.9 + FOREST_FLOOR.drag);
});

test('rollingDrag_WetOutsideAWood_IsTheWetDragAlone', () => {
  assert.equal(rollingDrag(true, 0.9, false, 50), 0.9);
});

test('rollingDrag_DryInAWoodOffTheRoad_IsBaseDragPlusForestDrag', () => {
  assert.equal(rollingDrag(false, 0.9, true, 3), 0.12 + FOREST_FLOOR.drag);
});

test('floorDrag_OutsideAWood_IsZero', () => {
  assert.equal(floorDrag(false, 50), 0);
});

test('FOREST_FLOOR_RhyflitzerCruise_RoughlyHalvesOnTheForestFloor', () => {   // v = (accel - 0.6) / (accel / top + drag), Rhyflitzer drive table
  const cruise = (drag) => (16 - 0.6) / (16 / 60 + drag);
  const road = cruise(0.12), wood = cruise(0.12 + FOREST_FLOOR.drag);
  assert.ok(road > 38 && road < 42, road);
  assert.ok(wood > 17 && wood < 23, wood);
});

test('layoutFromWorld draws trail roads as gravel (#127)', () => {
  const w = { roads: [{ cls: 'track', trail: true, pts: [[0, 0], [10, 0]], w: 3 }, { cls: 'residential', pts: [[0, 0], [10, 0]], w: 5.5 }],
              junctions: [], water: [], buildings: [], rail: [], anchors: {}, bbox: [], waterSdf: null };
  assert.deepEqual(layoutFromWorld(w).roads.map(r => r.tex), ['gravel', 'road']);
});

test('Ehrendingen has its own village names (#127)', () => {
  assert.deepEqual(VILLAGES_EHRENDINGEN.map(v => v.t), ['UNTEREHRENDINGEN', 'OBEREHRENDINGEN']);
});

test('nationalBorder: a German line without a named Swiss neighbour is not the border (#73)', () => {
  const B = [{ names: ['Murg', 'Sisseln'], pts: [[0, 0], [10, 0]] }, { names: ['Murg'], pts: [[10, 0], [10, 50]] }];
  assert.deepEqual(nationalBorder(B), [[0, 0], [10, 0]]);
});

test('nationalBorder: joins the CH/DE lines in any order and direction, skips inner ones', () => {
  const B = [
    { names: ['Murg', 'Sisseln'], pts: [[100, 0], [200, 10]] },
    { names: ['Bad Säckingen', 'Murg'], pts: [[0, -50], [0, -500]] },          // German–German: not the border
    { names: ['Bad Säckingen', 'Stein'], pts: [[100, 0], [0, 5], [-100, 0]] }, // joins at the start, reversed
    { names: ['Sisseln', 'Stein'], pts: [[0, 5], [0, 400]] },                  // Swiss–Swiss: not the border
  ];
  assert.deepEqual(nationalBorder(B), [[-100, 0], [0, 5], [100, 0], [200, 10]]);
  assert.equal(nationalBorder([{ names: ['Murg', 'Sisseln'], pts: [[0, 0], [1, 0]] }, { names: ['Bad Säckingen', 'Stein'], pts: [[500, 0], [600, 0]] }]), null);
  assert.equal(nationalBorder([]), null);
  assert.deepEqual(BORDER_DE, ['Bad Säckingen', 'Murg']);
});

// #1969: the Sisseln ring -- 1952 keeps only what stands inside the Gemeinde
test('villageRing: chains the named lines into a closed ring; outsideRing tests against it', () => {
  const b = [{ names: ['A', 'S'], pts: [[0, 0], [10, 0]] }, { names: ['S', 'B'], pts: [[10, 10], [10, 0]] },
    { names: ['S', 'C'], pts: [[10, 10], [0, 10], [0, 0]] }, { names: ['A', 'B'], pts: [[50, 50], [60, 60]] }];
  const r = villageRing(b, 'S');
  assert.ok(r && r.length >= 4);
  assert.equal(outsideRing(r, 5, 5), false);
  assert.equal(outsideRing(r, 20, 5), true);
  assert.equal(outsideRing(null, 20, 5), false);
  assert.equal(villageRing(b.slice(0, 2), 'S'), null);   // does not close
  assert.equal(villageRing(b, 'X'), null);
});

test('sameBank: even number of border crossings, null border means same bank', () => {
  const border = [[-1000, 0], [0, 10], [1000, 0]];
  assert.equal(sameBank(border, 200, 100, 200, -100), false);
  assert.equal(sameBank(border, 0, 100, 500, 300), true);
  assert.equal(sameBank(border, -500, -100, 500, -100), true);
  assert.equal(sameBank(null, 200, 100, 200, -100), true);
});

test('bankFade: 1 on the border, 0 from VILLAGE_BANK_FADE on, 1 without a border', () => {
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  const border = [[-1000, 0], [1000, 0]];
  assert.equal(VILLAGE_BANK_FADE, 150);
  assert.equal(bankFade(border, 0, 0), 1);
  assert.ok(near(bankFade(border, 0, 75), 0.5));
  assert.equal(bankFade(border, 0, 150), 0);
  assert.equal(bankFade(border, 0, -400), 0);
  assert.equal(bankFade(null, 0, 9999), 1);
});

test('villageQuiet: 0 inside any village, ramps over VILLAGE_FADE.in, 1 in the open', () => {
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  const V = [{ t: 'A', x: 0, z: 0, r: 400 }, { t: 'B', x: 2000, z: 0, r: 400 }];
  assert.equal(villageQuiet(V, 0, 0), 0);
  assert.ok(near(villageQuiet(V, 500, 0), 0.5));
  assert.equal(villageQuiet(V, 1000, 0), 1);
  assert.equal(villageQuiet([], 0, 0), 1);
});

test('villageNames: nothing inside a village, other bank only near the border', () => {
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  const V = [{ t: 'HOME', x: 0, z: 1000, r: 400 }, { t: 'NEAR', x: 1500, z: 1000, r: 400 }, { t: 'ACROSS', x: 0, z: -1000, r: 400 }];
  const river = [[-5000, 0], [5000, 0]];
  assert.deepEqual(villageNames(V, 0, 1000, river), []);                                         // inside HOME
  assert.deepEqual(villageNames(V, 700, 1000, river).map(l => l.t), ['HOME', 'NEAR']);           // open country, ACROSS is over the river
  assert.deepEqual(villageNames(V, 700, 1000, null).map(l => l.t), ['HOME', 'NEAR', 'ACROSS']);  // no border: as in #16
  const atBank = villageNames(V, 0, 75, river);                                                  // 75 m from the border
  assert.deepEqual(atBank.map(l => l.t), ['HOME', 'ACROSS', 'NEAR']);
  assert.ok(near(atBank[1].opacity, 0.5));
  assert.deepEqual(villageNames(V, 0, 500, river).map(l => [l.t, l.opacity]), [['HOME', 0.5], ['NEAR', 0.5]]); // 100 m outside HOME
  assert.deepEqual(Object.keys(atBank[0]), ['t', 'x', 'z', 'd', 'opacity', 'h']);
});

const SQUARE = { ring: [[0, 0], [100, 0], [100, 100], [0, 100]] };
const WITH_HOLE = { ring: [[0, 0], [200, 0], [200, 200], [0, 200]], holes: [[[80, 80], [120, 80], [120, 120], [80, 120]]] };

test('rng is deterministic and in [0, 1)', () => {
  const a = rng(13), b = rng(13), xs = Array.from({ length: 5 }, () => a());
  assert.deepEqual(xs, Array.from({ length: 5 }, () => b()));
  assert.ok(xs.every(v => v >= 0 && v < 1) && new Set(xs).size === 5);
});

test('forestIndex: inside, outside, hole, island in a hole, empty', () => {
  const fi = forestIndex([WITH_HOLE, { ring: [[90, 90], [110, 90], [110, 110], [90, 110]] }]);
  assert.equal(fi.step, 8);
  assert.equal(fi.inside(40, 40), true);
  assert.equal(fi.inside(-20, 40), false);
  assert.equal(fi.inside(300, 300), false);
  assert.equal(fi.inside(84, 84), false);      // clearing
  assert.equal(fi.inside(100, 100), true);     // island wood inside the clearing
  assert.equal(forestIndex([]).inside(0, 0), false);
});

test('forestEdges: inward normals point to the centre, long edges are split, slivers get no normal', () => {
  const fi = forestIndex([SQUARE]);
  const e = forestEdges([SQUARE], fi);
  assert.equal(e.length, 4 * 3);                                       // 100 m sides split into 3 x 33.3 m
  for (const s of e) {
    assert.ok(Math.abs(s.len - 100 / 3) < 1e-9);
    const px = s.mx + s.nx * 10, pz = s.mz + s.nz * 10;              // 10 m along the normal lands inside
    assert.ok(px > 0 && px < 100 && pz > 0 && pz < 100, JSON.stringify(s));
    assert.ok(Math.abs(Math.hypot(s.nx, s.nz) - 1) < 1e-9);
  }
  const sliver = { ring: [[0, 0], [100, 0], [100, 3], [0, 3]] };       // 3 m wide: no mask cell inside on either side
  const se = forestEdges([sliver], forestIndex([sliver]));
  assert.ok(se.some(s => s.nx === 0 && s.nz === 0));
  assert.deepEqual(forestEdges([], forestIndex([])), []);
});

test('forestTrees: seeded, edge every 6 m, fill one per 300 m2 (#461), cap thins the fill only', () => {
  const fi = forestIndex([SQUARE]), edges = forestEdges([SQUARE], fi);
  const a = forestTrees([SQUARE], fi, edges, rng(13)), b = forestTrees([SQUARE], fi, edges, rng(13));
  assert.deepEqual(a, b);
  assert.ok(Math.abs(a.edge.length - 400 / 6) <= 8, a.edge.length);       // 12 segments x round(33.3 / 6) = 72
  assert.ok(Math.abs(a.fill.length - 10000 / 300) <= 14, a.fill.length);   // the 8 m mask rounds the square out to ~104 m
  assert.equal(a.thinned, 0);
  for (const [x, z, h] of a.edge) { assert.ok(x > -0.01 && x < 100.01 && z > -0.01 && z < 100.01); assert.ok(h >= 7 && h < 12); }
  for (const [, , h] of a.fill) assert.ok(h >= 8 && h < 14);
  const capped = forestTrees([SQUARE], fi, edges, rng(13), { ...FOREST_BUDGET, cap: a.edge.length + 5 });
  assert.equal(capped.edge.length, a.edge.length);
  assert.equal(capped.fill.length, 5);
  assert.equal(capped.thinned, a.fill.length - 5);
  const tight = forestTrees([SQUARE], fi, edges, rng(13), { ...FOREST_BUDGET, cap: 10 });
  assert.equal(tight.edge.length, a.edge.length);                        // the edge row is never thinned
  assert.equal(tight.fill.length, 0);
});

test('tileKey groups by 512 m cells', () => {
  assert.equal(tileKey(10, 10, 512), '0,0');
  assert.equal(tileKey(-1, 600, 512), '-1,1');
  assert.equal(tileKey(1023.9, -0.1, 512), '1,-1');
});

test('layoutFromWorld passes forests and defaults to an empty list (#13)', () => {
  const base = { roads: [], junctions: [], water: [], buildings: [], rail: [], bbox: [0, 0, 1, 1], waterSdf: { x0: 0, z0: 0, step: 8, w: 1, h: 1, data: 'AA==' }, anchors: { landmarks: {}, cps: [], labels: [], areas: {} } };
  assert.deepEqual(layoutFromWorld(base).forests, []);
  assert.deepEqual(layoutFromWorld({ ...base, forests: [SQUARE] }).forests, [SQUARE]);
});

// #42: grades (the Südspange's cutting and underpass) as one more cut source for #76's patch
const GR = { pts: [[0, 0], [100, 0]], hw: 5, ctl: [[0, 0], [50, 4], [100, 0]] };

test('grade profile: control heights from the uncut terrain, linear between', () => {
  const prof = gradeProfile(GR, () => 10);
  assert.deepEqual(prof, [[0, 10], [50, 6], [100, 10]]);
  assert.equal(profileY(prof, 25), 8);
  assert.equal(profileY(prof, -5), 10);
  assert.equal(profileY(prof, 140), 10);
});

test('gradeCutAt: profile in the corridor, 1:2 bank beside it, 0 at outer and beyond the ends', () => {
  const flat = () => 10, gc = gradeCut(GR, flat);
  assert.equal(gc.inner, 6);
  assert.equal(gc.outer, 18);                                  // inner + 2 * (max centreline cut 4 + 2)
  assert.equal(gradeCutAt(gc, 50, 0, flat), 4);
  assert.equal(gradeCutAt(gc, 50, 6, flat), 4);
  assert.equal(gradeCutAt(gc, 50, 10, flat), 2);
  assert.equal(gradeCutAt(gc, 50, 16, flat), 0);
  assert.equal(gradeCutAt(gc, 25, 0, flat), 2);
  assert.equal(gradeCutAt(gc, 110, 0, flat), 0);
  const slope = (x, z) => 10 + Math.abs(z);                    // terrain rising beside the road
  const gs = gradeCut(GR, slope);
  assert.equal(gradeCutAt(gs, 50, 17, slope), 0.5);            // capped by the bank down to outer
  assert.equal(gradeCutAt(gs, 50, 18, slope), 0);
});

test('gradeCut never reaches past hw + GRADE_BAND', () => {
  const deep = { ...GR, ctl: [[0, 0], [50, 30], [100, 0]] };
  assert.equal(gradeCut(deep, () => 10).outer, 5 + GRADE_BAND);
});

test('gradeCells covers every point with a cut', () => {
  const G = { x0: -50, z0: -50, dx: 16, dz: 16, nx: 20, nz: 20 }, flat = () => 10, gc = gradeCut(GR, flat);
  const cells = new Set(gradeCells(gc, G).map(([i, j]) => i + ',' + j));
  assert.equal(cells.size, gradeCells(gc, G).length);          // unique
  for (let x = -30; x <= 130; x += 1) for (let z = -30; z <= 30; z += 1)
    if (gradeCutAt(gc, x, z, flat) > 0) assert.ok(cells.has(Math.floor((x - G.x0) / G.dx) + ',' + Math.floor((z - G.z0) / G.dz)), `${x},${z}`);
});

test('layoutFromWorld passes grades, default empty', () => {
  const base = { roads: [], junctions: [], water: [], buildings: [], rail: [], bbox: [0, 0, 1, 1], waterSdf: { x0: 0, z0: 0, step: 8, w: 1, h: 1, data: 'AA==' }, anchors: { landmarks: {}, cps: [], labels: [], areas: {} } };
  assert.deepEqual(layoutFromWorld(base).grades, []);
  const gr = [{ pts: [[0, 0], [1, 0]], hw: 9.5, ctl: [[0, 0], [1, 0]] }];
  assert.deepEqual(layoutFromWorld({ ...base, grades: gr }).grades, gr);
});

test('grade caps: the profile stays under every deck cap, ramping back at the underpass grade', () => {
  const flat = () => 10, GR2 = { pts: [[0, 0], [400, 0]], hw: 5, ctl: [[0, 0], [200, 4], [400, 0]] };   // a 2 % profile
  const cap = { t: 200, y: 5, w: 5 }, gc = gradeCut(GR2, flat, GRADE_CUT, [cap]);
  assert.equal(gradeY(gc, 200), 5);                            // the profile would be 6: the cap holds it at 5
  assert.equal(gradeY(gc, 205), 5);                            // level across the deck band
  assert.ok(Math.abs(gradeY(gc, 215) - (5 + GRADE_CUT.grade * 10)) < 1e-9);
  assert.equal(gradeY(gc, 100), profileY(gc.prof, 100));       // past where the ramp meets the profile: the plain profile
  assert.equal(gradeCutAt(gc, 200, 0, flat), 5);
  assert.equal(gc.outer, gc.inner + GRADE_CUT.bank * (5 + 2)); // the banks are sized on the capped depth
  assert.deepEqual(gradeCut(GR2, flat).caps, []);
});

// #259: the ground around a stone bridge's banks in 1 m patches of the measured terrain, so it does not depend on the coarse mesh
const lattice = (dz, oz) => ({ x0: -4688.66, z0: -2349.8 + oz, dx: 16, dz, nx: 600, nz: 300 });
const hill = (x, z) => 15 + 6 * Math.sin(x / 23) * Math.cos(z / 17) + 0.04 * x;   // a bank: curved, steep in places
const coarseOf = (G) => (x, z) => {   // the coarse mesh over hill on lattice G, with the mesh's own triangle split
  const fx = (x - G.x0) / G.dx, fz = (z - G.z0) / G.dz, i = Math.floor(fx), j = Math.floor(fz), at = (a, b) => hill(G.x0 + a * G.dx, G.z0 + b * G.dz);
  return triLerpW(at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j), fx - i, fz - j);
};
let triLerpW;
const sampleFine = (G, cells, n, x, z) => {   // what terrainH returns: the patch surface where there is one
  const fx = (x - G.x0) / G.dx, fz = (z - G.z0) / G.dz, i = Math.floor(fx), j = Math.floor(fz), p = cells.get(i + ',' + j);
  if (!p) return null;
  const sx = (fx - i) * n, sz = (fz - j) * n, a = Math.min(Math.floor(sx), n - 1), b = Math.min(Math.floor(sz), n - 1), W = n + 1;
  return triLerpW(p[b * W + a], p[(b + 1) * W + a], p[(b + 1) * W + a + 1], p[b * W + a + 1], sx - a, sz - b);
};
const finePatches = async (G, centres) => {
  const { fineCells, fineWeight, cellHeights } = await import('../world.js');
  const { smoothedGround, FINE_BANK } = await import('../world.js'), o = FINE_BANK.outer;
  const coarse = coarseOf(G), m = new Map(), sm = smoothedGround(hill, [centres[0][0] - o, centres[0][1] - o, centres[0][0] + o, centres[0][1] + o]);
  for (const [i, j] of fineCells(centres, G)) m.set(i + ',' + j, cellHeights(i, j, G, 16, (x, z) => coarse(x, z) + (sm(x, z) - coarse(x, z)) * fineWeight(x, z, centres)));
  return m;
};

test('fineWeight: 1 near a bank, 0 from the outer radius on, smooth between (#259)', async () => {
  const { fineWeight, FINE_BANK } = await import('../world.js');
  const c = [[0, 0], [300, 0]];
  assert.equal(fineWeight(10, 5, c), 1);
  assert.equal(fineWeight(300, FINE_BANK.inner, c), 1);
  assert.equal(fineWeight(0, FINE_BANK.outer, c), 0);
  assert.equal(fineWeight(150, 0, c), 0);
  const mid = fineWeight((FINE_BANK.inner + FINE_BANK.outer) / 2, 0, c);
  assert.ok(Math.abs(mid - 0.5) < 1e-9, mid);
});

test('fineCells: every cell within the outer radius, and the edges they share with the coarse mesh lie outside it (#259)', async () => {
  const { fineCells, FINE_BANK } = await import('../world.js');
  const G = lattice(16, 0), c = [[-1212, 538]], set = new Set(fineCells(c, G).map(([i, j]) => i + ',' + j));
  const near = (i, j) => { const x = Math.max(G.x0 + i * 16, Math.min(c[0][0], G.x0 + (i + 1) * 16)), z = Math.max(G.z0 + j * 16, Math.min(c[0][1], G.z0 + (j + 1) * 16)); return Math.hypot(x - c[0][0], z - c[0][1]); };
  const i0 = Math.floor((c[0][0] - G.x0) / 16), j0 = Math.floor((c[0][1] - G.z0) / 16);
  for (let j = j0 - 8; j <= j0 + 8; j++) for (let i = i0 - 8; i <= i0 + 8; i++) assert.equal(set.has(i + ',' + j), near(i, j) < FINE_BANK.outer, `${i},${j}`);
});

test('the fine patches meet the coarse mesh without a crack (#259)', async () => {
  const { triLerp } = await import('../world.js'); triLerpW = triLerp;
  const G = lattice(16, 0), c = [[-1212, 538]], cells = await finePatches(G, c), coarse = coarseOf(G);
  for (const key of cells.keys()) {
    const [i, j] = key.split(',').map(Number);
    for (const [di, dj, horiz] of [[0, -1, true], [0, 1, true], [-1, 0, false], [1, 0, false]]) {
      if (cells.has((i + di) + ',' + (j + dj))) continue;
      for (let s = 0; s <= 16; s += 0.5) {
        const x = G.x0 + (horiz ? i * 16 + s : (di > 0 ? i + 1 : i) * 16), z = G.z0 + (horiz ? (dj > 0 ? j + 1 : j) * 16 : j * 16 + s);
        const fx = Math.min(x, G.x0 + (i + 1) * 16 - 1e-9), fz = Math.min(z, G.z0 + (j + 1) * 16 - 1e-9);
        assert.ok(Math.abs(sampleFine(G, cells, 16, Math.max(fx, G.x0 + i * 16), Math.max(fz, G.z0 + j * 16)) - coarse(x, z)) < 1e-4, `${key} ${x} ${z}`);
      }
    }
  }
});

test('near a bank the ground no longer depends on where the coarse mesh rows fall (#259)', async () => {
  const { triLerp, FINE_BANK } = await import('../world.js'); triLerpW = triLerp;
  const c = [[-1212, 538]], lats = [lattice(4392 / 275, 0), ...[0, 2, 4, 6, 8, 10, 12, 14].map(o => lattice(16, -o))];
  const all = await Promise.all(lats.map(G => finePatches(G, c)));
  let worstFine = 0, worstCoarse = 0;
  for (let a = 0; a < 360; a += 7) for (let r = 0; r < FINE_BANK.inner; r += 3.3) {
    const x = c[0][0] + r * Math.cos(a * Math.PI / 180), z = c[0][1] + r * Math.sin(a * Math.PI / 180);
    const hs = lats.map((G, k) => sampleFine(G, all[k], 16, x, z)), cs = lats.map(G => coarseOf(G)(x, z));
    worstFine = Math.max(worstFine, Math.max(...hs) - Math.min(...hs));
    worstCoarse = Math.max(worstCoarse, Math.max(...cs) - Math.min(...cs));
  }
  assert.ok(worstCoarse > 0.3, worstCoarse);   // the coarse mesh alone moves by decimetres between the lattices
  assert.ok(worstFine < 0.01, worstFine);      // the patches are the same surface whichever lattice is under them
});

test('smoothedGround keeps a slope, damps 4 m bumps, and is anchored to the world, not to its box (#259)', async () => {
  const { smoothedGround } = await import('../world.js');
  const plane = smoothedGround((x, z) => 3 + 0.2 * x - 0.1 * z, [0, 0, 100, 100]);
  for (const [x, z] of [[10, 10], [33.3, 71.7], [50, 2]]) assert.ok(Math.abs(plane(x, z) - (3 + 0.2 * x - 0.1 * z)) < 1e-9, `${x},${z}`);
  const ripple = smoothedGround((x) => Math.sin(2 * Math.PI * x / 4), [0, 0, 100, 100]);
  for (const x of [20.5, 21, 21.7, 40.3]) assert.ok(Math.abs(ripple(x, 50)) < 0.05, `${x}: ${ripple(x, 50)}`);
  const a = smoothedGround(hill, [-1290, 460, -1140, 610]), b = smoothedGround(hill, [-1283.3, 471.1, -1150, 600]);
  for (const [x, z] of [[-1212, 538], [-1200.7, 529.7], [-1240.2, 501.9]]) assert.ok(Math.abs(a(x, z) - b(x, z)) < 1e-9, `${x},${z}`);
});

test('terrainGrid: exact 16 m cells from the north-west corner, so extending the region south moves no vertex (#47)', async () => {
  const { terrainGrid } = await import('../world.js');
  const sdf = h => ({ x0: -4688.66, z0: -2349.8, step: 8, w: 1185, h });
  const before = terrainGrid(sdf(550)), after = terrainGrid(sdf(994));   // the core region, then the region south to Schupfart
  for (const g of [before, after]) {
    assert.equal(g.dx, 16); assert.equal(g.dz, 16);
    assert.equal(g.x0, -4688.66); assert.equal(g.z0, -2349.8);
    assert.equal(g.GW, g.nx * 16); assert.equal(g.GD, g.nz * 16);
    assert.ok(g.x0 + g.GW >= -4688.66 + 1184 * 8 && g.z0 + g.GD >= -2349.8 + (g === before ? 549 : 993) * 8);
  }
  assert.equal(before.nx, after.nx);
  assert.ok(after.nz > before.nz);
});

test('terrainGrid without a world keeps the hand layout mesh', async () => {
  const { terrainGrid } = await import('../world.js');
  assert.deepEqual(terrainGrid(null), { GW: 6400, GD: 3800, nx: 400, nz: 240, x0: -3200, z0: -1840, dx: 16, dz: 3800 / 240, h: null });
});

test('forestTrees: the committed Hochrhein world keeps its fill above 10000 under the budget cap (#272)', async () => {
  const { readFileSync } = await import('node:fs');
  const world = JSON.parse(readFileSync(new URL('../data/world_hochrhein.json', import.meta.url), 'utf8'));
  const forests = layoutFromWorld(world).forests, fi = forestIndex(forests);
  const placed = forestTrees(forests, fi, forestEdges(forests, fi), rng(13));
  assert.ok(placed.edge.length >= 20000, placed.edge.length);
  assert.ok(placed.fill.length >= 10000, `edge ${placed.edge.length}, fill ${placed.fill.length}, thinned ${placed.thinned}`);
  assert.ok(placed.edge.length + placed.fill.length <= FOREST_BUDGET.cap);
});

test('forestTrees: the Hochrhein interiors are not thinned and reach 30 trees per hectare (#461)', async () => {
  const { readFileSync } = await import('node:fs');
  const world = JSON.parse(readFileSync(new URL('../data/world_hochrhein.json', import.meta.url), 'utf8'));
  const forests = layoutFromWorld(world).forests, fi = forestIndex(forests);
  const placed = forestTrees(forests, fi, forestEdges(forests, fi), rng(13));
  assert.equal(placed.thinned, 0, 'the cap must not thin the interiors');
  const maskHa = fi.mask.reduce((n, v) => n + v, 0) * fi.step * fi.step / 1e4;   // wood nodes x 64 m2
  assert.ok(placed.fill.length / maskHa >= 30, `fill ${placed.fill.length} on ${maskHa.toFixed(0)} ha`);
  assert.ok(placed.edge.length + placed.fill.length <= FOREST_BUDGET.cap);
});

test('sampled picks a point by its coordinates, the same in every world size (#273)', () => {
  assert.equal(sampled(1524, 916, 100), true);
  assert.equal(sampled(1524, 916, 0), false);
  assert.equal(sampled(1524, 916, 10), sampled(1524, 916, 10));
  let hits = 0;
  for (let x = 0; x < 100; x++) for (let z = 0; z < 100; z++) if (sampled(x, z, 10)) hits++;
  assert.ok(hits >= 800 && hits <= 1200, hits);
});

test('trisHeightAt: the drawn height of a junction disc between its vertices, -Infinity off it (#273)', () => {
  // two triangles of the plane y = 0.1 x + 0.2 z over the square 0..10, split on the diagonal
  const tris = [0, 0, 0, 10, 1, 0, 10, 3, 10, 0, 0, 0, 10, 3, 10, 0, 2, 10];
  assert.ok(Math.abs(trisHeightAt(tris, 2, 2) - 0.6) < 1e-9);
  assert.ok(Math.abs(trisHeightAt(tris, 7, 3) - 1.3) < 1e-9);
  assert.ok(Math.abs(trisHeightAt(tris, 5, 5) - 1.5) < 1e-9);   // on the shared edge: no gap between the triangles
  assert.equal(trisHeightAt(tris, 12, 5), -Infinity);
});

test('motorwayLabelSpots: one spot per stretch, parallel carriageways and links and stubs skipped', () => {
  const way = (cls, pts) => ({ cls, bridge: false, pts });
  const roads = [
    way('motorway', [[0, 0], [2000, 0]]),
    way('motorway', [[2000, 20], [0, 20]]),          // opposite carriageway, 20 m away: dropped
    way('motorway_link', [[0, 3000], [900, 3000]]),  // link: ignored
    way('motorway', [[0, 4000], [100, 4000]]),       // 100 m stub: ignored
    way('motorway', [[0, 5000], [4000, 5000]]),      // 4 km: two spots
    way('primary', [[0, 7000], [3000, 7000]]),
  ];
  const spots = motorwayLabelSpots(roads);
  assert.deepEqual(spots.map(s => [Math.round(s.x), Math.round(s.z)]), [[1000, 5000], [3000, 5000], [1000, 0]]);
});

test('dropRepeats: consecutive repeated points go, the rest stays (#319)', () => {
  const pts = [[439, -831.4], [439, -831.4], [423.8, -841.7], [423.8, -841.7], [414.9, -847.2]];
  assert.deepEqual(dropRepeats(pts), [[439, -831.4], [423.8, -841.7], [414.9, -847.2]]);
  assert.equal(pts.length, 5);                                            // input untouched
  assert.deepEqual(dropRepeats([[0, 0], [5, 0], [0, 0]]), [[0, 0], [5, 0], [0, 0]]);   // only consecutive repeats
  assert.deepEqual(dropRepeats([[1, 2]]), [[1, 2]]);
  assert.deepEqual(dropRepeats([]), []);
});

import { seatEnd, endFrame, END_SEAT } from '../world.js';
// #227: bare terrain every 1 m along the Sägeweg from the deck ends of w80728459 (measured 2026-10-15)
const SAEGEWEG_W = [24.43, 24.8, 25.17, 25.37, 25.38, 25.36, 25.3, 25.24, 25.19, 25.13, 25.07, 25.02, 24.96];
const SAEGEWEG_E = [24.62, 25.08, 25.53, 25.99, 26.17, 26.19, 26.22, 26.24, 26.27, 26.3, 26.32, 26.35, 26.37];
test('seatEnd lifts a bridge end to the bank top its road reaches within 12 m (#227)', () => {
  assert.deepEqual(seatEnd(SAEGEWEG_W), { h: 25.37, reach: 3 });
  assert.deepEqual(seatEnd(SAEGEWEG_E), { h: 26.17, reach: 4 });
});
test('seatEnd keeps the end where the road is already flat, falls away, or keeps climbing (#227)', () => {
  assert.deepEqual(seatEnd([5, 5.02, 5.04, 5.06, 5.08, 5.1, 5.12, 5.14, 5.16, 5.18, 5.2, 5.22, 5.24]), { h: 5, reach: 0 });
  assert.deepEqual(seatEnd([5, 4.8, 4.6, 4.4, 4.2, 4, 3.8, 3.6, 3.4, 3.2, 3, 2.8, 2.6]), { h: 5, reach: 0 });
  assert.deepEqual(seatEnd([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6]), { h: 0, reach: 0 });   // no bank top within 12 m
});
test('seatEnd does not lift more than END_SEAT.maxLift (#227)', () => {
  assert.equal(END_SEAT.maxLift, 3);
  assert.deepEqual(seatEnd([0, 1, 2, 3, 3.5, 3.52, 3.54, 3.56, 3.58, 3.6, 3.62, 3.64, 3.66]), { h: 0, reach: 0 });
  assert.deepEqual(seatEnd([0, 1, 2, 2.5, 2.52, 2.54, 2.56, 2.58, 2.6, 2.62, 2.64, 2.66, 2.68]), { h: 2.5, reach: 3 });
});
test('endFrame measures along and across from the end a point is past (#227)', () => {
  const pts = [[0, 0], [10, 0], [10, 10]];
  assert.deepEqual(endFrame(pts, 5, 1), { e: 0, along: 0, across: 0 });
  const a = endFrame(pts, -3, 2);           // behind the first vertex: the first segment points +x, so "on" is -x
  assert.equal(a.e, -1); assert.ok(Math.abs(a.along - 3) < 1e-9); assert.ok(Math.abs(a.across - 2) < 1e-9);
  const b = endFrame(pts, 9, 14);           // beyond the last vertex: the last segment points +z
  assert.equal(b.e, 1); assert.ok(Math.abs(b.along - 4) < 1e-9); assert.ok(Math.abs(b.across - 1) < 1e-9);
});

import { DECK_OFFSET } from '../world.js';
test('a seated bridge end keeps the deck offset instead of fading it into a ramp (#227)', () => {
  const open = { h0: 10, h1: 10, len: 30 };
  assert.equal(bridgeDeckOffset(open, 0), 0);                    // an open end fades to the terrain (#78)
  assert.equal(bridgeDeckOffset(open, 2.5), 0.15);
  assert.equal(bridgeDeckOffset(open, 7), DECK_OFFSET);
  // #227: a seated end's deck line sits DECK_OFFSET below the bank top, so the surface meets the bank without the 6 % fade ramp
  const seated = { ...open, h0: 10 - DECK_OFFSET, h1: 10 - DECK_OFFSET, seat0: true };   // a level deck line DECK_OFFSET under the bank top
  assert.equal(bridgeSurfaceAt(seated, 0), 10);
  assert.equal(bridgeSurfaceAt(seated, 2.5), 10);
  assert.equal(bridgeDeckOffset(seated, 30), 0);                 // the far end is still open
});

// #397: the old (Talweg, 1808) national border -- the new line with a local deviation at the Holzbrücke and the Fridolinsinsel
const NEW_LINE = [[0, -500], [0, 0], [0, 500]];   // runs north-south; east is x+
test('oldNationalBorder: without a crossing and an island the old border is the new one', () => {
  assert.deepEqual(oldNationalBorder(NEW_LINE), NEW_LINE);
});

test('oldNationalBorder: passes through the old crossing point and is the new line beyond the reach', () => {
  const old = oldNationalBorder(NEW_LINE, { crossing: [-8, 100], reach: 60 });
  assert.ok(old.some(p => Math.hypot(p[0] + 8, p[1] - 100) < 1e-6), 'a vertex sits on the old crossing');
  assert.deepEqual(old[0], [0, -500]);
  assert.deepEqual(old.at(-1), [0, 500]);
  for (const p of old) if (Math.abs(p[1] - 100) >= 60) assert.equal(p[0], 0);
  for (const p of old) assert.ok(p[0] <= 0 && p[0] >= -8 - 1e-9, 'no overshoot');
});

test('oldNationalBorder: runs through the middle of the island where the new line hugs its shore', () => {
  const island = [[-30, 100], [-2, 100], [-2, 300], [-30, 300]];   // the new line (x = 0) passes 2 m east of it
  const old = oldNationalBorder(NEW_LINE, { island, ramp: 50 });
  const inside = old.filter(p => p[1] >= 105 && p[1] <= 295);
  assert.ok(inside.length > 20);
  for (const p of inside) assert.ok(Math.abs(p[0] + 16) < 1e-6, `x ${p[0]} is the island midline`);
  assert.deepEqual(old[0], [0, -500]);
  for (const p of old) if (p[1] < 40 || p[1] > 360) assert.equal(p[0], 0);
  for (let i = 1; i < old.length; i++) assert.ok(Math.abs(old[i][0] - old[i - 1][0]) < 3, 'no jump');
});

test('apartRuns: only the stretches where the old line leaves the new one', () => {
  const same = oldNationalBorder(NEW_LINE);
  assert.deepEqual(apartRuns(same, NEW_LINE), []);
  const old = oldNationalBorder(NEW_LINE, { crossing: [-8, 100], reach: 60 });
  const runs = apartRuns(old, NEW_LINE, 0.3);
  assert.equal(runs.length, 1);
  assert.ok(runs[0].some(p => Math.abs(p[0] + 8) < 1e-6));
  assert.ok(runs[0][0][1] > 40 && runs[0].at(-1)[1] < 160);
});

test('oldNationalBorder: the real data -- old crosses the Holzbrücke at its old deck line, runs through the Fridolinsinsel', { skip: !existsSync(new URL('../data/world_hochrhein.json', import.meta.url)) }, () => {
  const w = JSON.parse(readFileSync(new URL('../data/world_hochrhein.json', import.meta.url), 'utf8'));
  const bridge = w.roads.find(r => r.id === 85692214).pts;   // Stein -> Säckingen
  const oldPt = borderCrossing(bridge, BORDER.old, 2.5);
  const island = w.forests.find(f => f.ring.some(p => Math.hypot(p[0] + 1222, p[1] - 166) < 40)).ring;
  const border = nationalBorder(w.boundaries, BORDER_DE), old = oldNationalBorder(border, { crossing: [oldPt.x, oldPt.z], island });
  assert.ok(nearestOnPolyline(old, oldPt.x, oldPt.z).d < 0.5, 'the old line meets the old deck line');
  assert.ok(nearestOnPolyline(border, oldPt.x, oldPt.z).d > 5, 'and the new one does not');
  const mid = old.filter(p => p[0] > -1300 && p[0] < -1100 && p[1] > 130 && p[1] < 200);
  assert.ok(mid.length > 5 && mid.every(p => pointInRing(island, p)), 'old runs inside the island');
  assert.ok(border.filter(p => p[0] > -1300 && p[0] < -1100 && p[1] > 130 && p[1] < 200).every(p => nearestOnPolyline([...island, island[0]], p[0], p[1]).d < 6), 'new hugs the island shore (OSM puts it within a few m of the wood edge)');
});
function pointInRing(ring, p) { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) if ((ring[i][1] > p[1]) !== (ring[j][1] > p[1]) && p[0] < (ring[j][0] - ring[i][0]) * (p[1] - ring[i][1]) / (ring[j][1] - ring[i][1]) + ring[i][0]) c = !c; return c; }
test('#1152 yieldIndex: the table gives the same weight as the scan, and skips the scan on free cells', () => {
  const G = { x0: -50, z0: -30, dx: 16, dz: 16, nx: 40, nz: 30 }, cells = new Set(['10,10', '11,10', '3,25', '0,0', '39,29']);
  let seed = 7; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const idx = yieldIndex(cells, G);
  for (let k = 0; k < 4000; k++) {
    const x = G.x0 - 60 + rnd() * (G.nx * G.dx + 120), z = G.z0 - 60 + rnd() * (G.nz * G.dz + 120);
    assert.equal(yieldWeight(cells, G, x, z, undefined, idx), yieldWeight(cells, G, x, z), `at ${x}, ${z}`);
  }
  let looks = 0; const spy = new Set(cells); const has = spy.has.bind(spy); spy.has = (k) => { looks++; return has(k); };
  assert.equal(yieldWeight(spy, G, G.x0 + 20 * G.dx, G.z0 + 20 * G.dz, undefined, idx), 1);
  assert.equal(looks, 0);
});


// #290: one 4 m quad along +x, 4 m wide: left edge z = -2, right edge z = +2 (A = left 0, B = right 0, C = right 1, D = left 1)
const QL = [[0, -2], [4, -2]], QR = [[0, 2], [4, 2]];

test('ribbonLift lifts a strip over a ridge between its centre and an edge', () => {
  const ridge = ([, z]) => Math.max(0, 0.1 - Math.abs(z - 1) * 0.2);   // peak 0.1 at z = 1; 0 at both edges and at the centre
  const up = ribbonLift(QL, QR, [0, 0], [0, 0], ridge);
  assert.ok(up[0] >= 0.1 - 1e-9 && up[1] >= 0.1 - 1e-9, `up ${[...up]}`);
});

test('ribbonLift lifts a twisted quad whose drawn diagonal runs under the ground', () => {
  // corners A 0, B 1, C 0, D 1: the drawn diagonal A-C lies at 0, the ground (bilinear through the corners) at 0.5 mid-quad
  const ground = ([x, z]) => { const v = x / 4, u = (z + 2) / 4; return (0 * (1 - v) + 1 * v) * (1 - u) + (1 * (1 - v) + 0 * v) * u; };
  const up = ribbonLift(QL, QR, [0, 1], [1, 0], ground);
  assert.ok(up[0] >= 0.5 - 1e-9 && up[1] >= 0.5 - 1e-9, `up ${[...up]}`);
});

test('ribbonLift hands hAt the station along the quad, from dist', () => {
  const seen = []; ribbonLift(QL, QR, [0, 0], [0, 0], (p, t) => { seen.push([p[0], t]); return 0; }, 0.5, 1, [10, 14]);
  assert.ok(seen.length > 0);
  for (const [x, t] of seen) assert.ok(Math.abs(t - (10 + x)) < 1e-9, `x ${x} station ${t}`);
});

test('ribbonLift with stations lifts the same as the nearest-point search on a straight road', () => {
  const pts = [[0, 0], [4, 0]], ridge = ([x, z]) => Math.max(0, 0.1 - Math.abs(z - 1) * 0.2) + 0.01 * x;
  const byNearest = (p) => ridge(p), byStation = (p, t) => { assert.ok(t >= 0 && t <= 4 + 1e-9); return ridge([t, p[1]]); };
  assert.deepEqual([...ribbonLift(QL, QR, [0, 0], [0, 0], byStation, 0.5, 1, [0, 4])], [...ribbonLift(QL, QR, [0, 0], [0, 0], byNearest)]);
  assert.equal(nearestOnPolyline(pts, 2.5, 1).t, 2.5);
});

test('ribbonLift leaves a strip on a plane alone', () => {
  const plane = ([x, z]) => 0.1 * x + 0.05 * z;
  const up = ribbonLift(QL, QR, [plane(QL[0]), plane(QL[1])], [plane(QR[0]), plane(QR[1])], plane);
  assert.ok(Math.max(...up) < 1e-9, `up ${[...up]}`);
});

// #290: a strip one 4 m segment long along +x, hw 2, twisted: corners A (left 0) 0, B (right 0) 1, C (right 1) 0, D (left 1) 1
const TWIST = { pts: [[0, 0], [4, 0]], hw: 2, hl: [0, 1], hr: [1, 0] };

test('surfTriAt reads the drawn diagonal, not the bilinear centre', () => {
  assert.ok(Math.abs(surfTriAt(TWIST, 2, 0) - 0) < 1e-9);       // on the diagonal A-C: 0 (bilinear would be 0.5)
  assert.ok(Math.abs(surfTriAt(TWIST, 0, 0) - 0.5) < 1e-9);     // transverse edge A-B, halfway
  assert.ok(Math.abs(surfTriAt(TWIST, 1, 0) - 0.25) < 1e-9);    // t 0.25, f 0.5: triangle (A,B,C)
  assert.equal(surfTriAt(TWIST, 2, 2.5), null);                 // 2.5 m off the centre line, hw 2: not on the strip
});

// #2234: an explicit empty candidate list means "no segment nearby" -- unlike today, where a third argument is ignored
test('surfTriAt with an explicit empty candidate list finds nothing, even on the strip', () => {
  assert.equal(surfTriAt(TWIST, 2, 0, []), null);
});

// #2234: surfTriAt(sf, x, z, cand) with cand = SURF_GRID's own candidate segments must equal the unrestricted full scan,
// exactly, for a bent strip, a strip clipped by `lim` (paired carriageway), and a strip with an exact tie between segments
const BENT = { pts: [[0, 0], [10, 0], [10, 10]], hw: 2, hl: [0, 1, 2], hr: [0.5, 1.5, 2.5] };
const LIMITED = { pts: [[0, 0], [10, 0], [20, 0]], hw: 3, hl: [0, 1, 2], hr: [0, 1, 2], lim: { l: [1, 1, 3], r: [3, 3, 1] } };
const TIED = { pts: [[0, 0], [5, 0], [5, 5]], hw: 3, hl: [0, 1, 2], hr: [0, 1, 2] };

function candFor(g, sf, x, z) {
  const idx = [];
  for (const hit of gridQuery(g, x, z, 1)) if (hit.sf === sf) idx.push(hit.i);
  return idx.sort((a, b) => a - b);
}

test('surfTriAt: an exact tie between two segments (both nearest points at the shared corner) resolves the same way with candidates as with the full scan (#2234)', () => {
  const g = makeGrid(32);
  for (let i = 0; i < TIED.pts.length - 1; i++) gridAddSegment(g, ...TIED.pts[i], ...TIED.pts[i + 1], TIED.hw + 1, { sf: TIED, i });
  const x = 7, z = -1;   // outside both segments' own span, equidistant from the shared corner (5, 0): sqrt(5) either way
  const cand = candFor(g, TIED, x, z);
  assert.ok(cand.length >= 2, `expected both segments as candidates, got ${JSON.stringify(cand)}`);
  assert.equal(surfTriAt(TIED, x, z, cand), surfTriAt(TIED, x, z));
});

test('surfTriAt(sf, x, z, cand) from SURF_GRID-style candidates matches the full scan exactly, for 2000 random points around 3 kinds of strip (#2234)', () => {
  const g = makeGrid(32), strips = [BENT, LIMITED, TIED];
  for (const sf of strips) for (let i = 0; i < sf.pts.length - 1; i++) gridAddSegment(g, ...sf.pts[i], ...sf.pts[i + 1], sf.hw + 1, { sf, i });
  const next = rng(2234);
  for (let k = 0; k < 2000; k++) {
    const sf = strips[k % strips.length];
    const x = -5 + next() * 30, z = -5 + next() * 20;
    const cand = candFor(g, sf, x, z);
    assert.equal(surfTriAt(sf, x, z, cand), surfTriAt(sf, x, z), `strip ${strips.indexOf(sf)} at ${x}, ${z}`);
  }
});

test('surfFolds adds the diagonal crossing, so a line between its points stays on the drawn strip', () => {
  const line = surfFolds(TWIST, [[0, 0], [4, 0]]);
  assert.deepEqual(line.map(([x, z]) => [+x.toFixed(6), +z.toFixed(6)]), [[0, 0], [2, 0], [4, 0]]);
  for (const x of [0.5, 1, 1.5, 2.5, 3, 3.5]) {                 // linear between the fold points == the drawn surface
    const k = x < 2 ? 0 : 1, [a, b] = [line[k], line[k + 1]], u = (x - a[0]) / (b[0] - a[0]);
    const lin = surfTriAt(TWIST, ...a) * (1 - u) + surfTriAt(TWIST, ...b) * u;
    assert.ok(Math.abs(lin - surfTriAt(TWIST, x, 0)) < 1e-9, `x ${x}`);
  }
});

test('surfFolds leaves a line off the strip as it is', () => {
  assert.deepEqual(surfFolds(TWIST, [[0, 5], [4, 5]]), [[0, 5], [4, 5]]);
});

test('keptRuns splits a polyline around the dropped points', () => {
  const pts = [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [6, 0]];
  assert.deepEqual(keptRuns(pts, ([x]) => x !== 2 && x !== 5), [[[0, 0], [1, 0]], [[3, 0], [4, 0]]]);
});

// #506
const PIPELINE_KINDS = ['cereal', 'maize', 'rapeseed', 'root', 'fallow', 'bare', 'meadow', 'meadowDry', 'pasture', 'orchard', 'vine'];   // mirrors world_fields.KINDS

test('FIELD_KINDS covers every kind the pipeline emits, with a colour and a ground role', () => {
  for (const k of PIPELINE_KINDS) { assert.ok(FIELD_KINDS[k], k); assert.match(FIELD_KINDS[k].color, /^#[0-9a-f]{6}$/); assert.ok(['field', 'meadow'].includes(FIELD_KINDS[k].role), k); }
  assert.deepEqual(Object.keys(FIELD_KINDS).sort(), [...PIPELINE_KINDS].sort());
});

// #1302: the winter ground -- dull yellow-brown terrain, stubble and bare fields; every other season keeps today's values
test('groundColours and fieldColour: today\'s values outside winter, the winter table inside, unknown kinds undefined', () => {
  assert.deepEqual(groundColours('green'), { lo: '#6f8a4a', mid: '#5d7a40', hi: '#3f5a35', floor: '#2f4a2c' });
  assert.deepEqual(groundColours(undefined), { lo: '#6f8a4a', mid: '#5d7a40', hi: '#3f5a35', floor: '#2f4a2c' });
  assert.deepEqual(groundColours('autumn'), { lo: '#6f8a4a', mid: '#5d7a40', hi: '#3f5a35', floor: '#2f4a2c' });
  assert.deepEqual(groundColours('winter'), { lo: '#9a8f5e', mid: '#857c52', hi: '#6b6648', floor: '#5a4e3a' });
  assert.equal(WINTER_GRASS, '#9a9460');
  for (const k of PIPELINE_KINDS) {
    assert.equal(fieldColour(k, 'green'), FIELD_KINDS[k].color, k);
    assert.equal(fieldColour(k, undefined), FIELD_KINDS[k].color, k);
    const w = fieldColour(k, 'winter');
    assert.match(w, /^#[0-9a-f]{6}$/, k);
    assert.notEqual(w, FIELD_KINDS[k].color, k);
  }
  assert.equal(fieldColour('cereal', 'winter'), '#9a8a62', 'stubble');
  assert.equal(fieldColour('bare', 'winter'), '#8a6e4c', 'wet soil');
  assert.equal(fieldColour('meadow', 'winter'), '#9d9a5e');
  assert.equal(fieldColour('rapeseed', 'winter'), '#7d925a', 'young winter rape stays dull green');
  assert.equal(fieldColour('nope', 'winter'), undefined);
  assert.equal(fieldColour('nope', 'green'), undefined);
});

test('fieldUV runs u along dir and v across it', () => {
  const [u0, v0] = fieldUV(20, 0, 0, 0, 0);            assert.ok(Math.abs(u0 - 1) < 1e-9 && Math.abs(v0) < 1e-9);
  const [u1, v1] = fieldUV(0, 20, 0, 0, 0);            assert.ok(Math.abs(u1) < 1e-9 && Math.abs(v1 - 1) < 1e-9);
  const [u2, v2] = fieldUV(0, 20, 0, 0, Math.PI / 2);  assert.ok(Math.abs(u2 - 1) < 1e-9 && Math.abs(v2) < 1e-9);   // dir along +z: furrows along z
  const [u3] = fieldUV(10, 0, 0, 0, 0, 10);            assert.ok(Math.abs(u3 - 1) < 1e-9);
});

test('meshLift lifts a triangle over a ridge inside it and leaves a plane alone', () => {
  const pts = [[0, 0], [16, 0], [0, 16]], tris = [[0, 1, 2]];
  const ridge = ([x, z]) => Math.max(0, 0.3 - Math.abs(x + z - 8) * 0.1);   // peak 0.3 along x + z = 8, zero at the vertices
  const up = meshLift(pts, tris, [0, 0, 0], ridge);
  assert.ok(up[0] >= 0.3 - 0.02 && up[1] >= 0.3 - 0.02 && up[2] >= 0.3 - 0.02, `up ${[...up]}`);
  const plane = ([x, z]) => 0.1 * x + 0.05 * z;
  const flat = meshLift(pts, tris, pts.map(plane), plane);
  assert.ok(Math.max(...flat) < 1e-9, `flat ${[...flat]}`);
  const dip = ([x, z]) => -Math.max(0, 0.3 - Math.abs(x + z - 8) * 0.1);    // ground below the triangle: no lift, never a lowering
  assert.ok(Math.max(...meshLift(pts, tris, [0, 0, 0], dip)) === 0);
});

test('meshLift spends lookups by area, not by the longest side, so a sliver stays cheap and still catches a bump', () => {
  const pts = [[0, 0], [48, 0], [48, 2]], tris = [[0, 1, 2]];                  // an earcut fan sliver: 48 m long, 2 m wide
  let calls = 0;
  const bump = ([x, z]) => { calls++; return Math.max(0, 0.4 - Math.hypot(x - 30, z - 1) * 0.2); };   // 0.4 m bump 30 m along
  const up = meshLift(pts, tris, [0, 0, 0], bump);
  assert.ok(Math.min(...up) >= 0.4 - 0.2 * 1.5, `up ${[...up]}`);              // sampled within a step of the peak
  assert.ok(calls < 120, `${calls} lookups`);                                  // the barycentric lattice took ~325 for this shape
  const fat = [[0, 0], [30, 0], [0, 30]];
  calls = 0; meshLift(fat, [[0, 1, 2]], [0, 0, 0], bump);
  assert.ok(calls > 40, `${calls} lookups`);                                   // a real triangle still gets a real lattice
});

test('edgeKey is a numeric, order-independent, collision-free pair key (#2206)', () => {
  assert.equal(typeof edgeKey(3, 7), 'number');
  assert.equal(edgeKey(3, 7), edgeKey(7, 3));
  assert.notEqual(edgeKey(1, 2), edgeKey(1, 3));
  assert.notEqual(edgeKey(0, 70000), edgeKey(1, 4464));
});

test('refineDraped leaves a triangle on a plane alone', () => {
  const pts = [[0, 0], [48, 0], [0, 48]], plane = ([x, z]) => 0.1 * x - 0.05 * z;
  assert.deepEqual(refineDraped(pts, [[0, 1, 2]], plane, 0.3, 8, 4).tris, [[0, 1, 2]]);
});

test('refineDraped splits over a trough until the plane is within tol or the edges are short', () => {
  const pts = [[0, 0], [48, 0], [48, 48], [0, 48]], tris = [[0, 1, 2], [0, 2, 3]];
  const trough = ([x]) => Math.abs(x - 24) < 12 ? -(1 + Math.cos(Math.PI * (x - 24) / 12)) / 2 : 0;   // 1 m deep, 24 m wide, along z
  const r = refineDraped(pts, tris, trough, 0.3, 8, 4);
  assert.ok(r.tris.length > 2);
  let area = 0; for (const [a, b, c] of r.tris) {
    const [A, B, C] = [r.pts[a], r.pts[b], r.pts[c]], s = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]);
    assert.ok(s > 0, 'winding kept'); area += s / 2;
    const long = Math.max(...[[A, B], [B, C], [C, A]].map(([p, q]) => Math.hypot(q[0] - p[0], q[1] - p[1])));
    const tri = [A[0], trough(A), A[1], B[0], trough(B), B[1], C[0], trough(C), C[1]];
    let dev = 0; for (let u = 0; u <= 1; u += 0.1) for (let v = 0; u + v <= 1; v += 0.1) {
      const x = A[0] + u * (B[0] - A[0]) + v * (C[0] - A[0]), z = A[1] + u * (B[1] - A[1]) + v * (C[1] - A[1]);
      const d = trisHeightAt(tri, x, z); if (d !== -Infinity) dev = Math.max(dev, Math.abs(trough([x, z]) - d));
    }
    assert.ok(dev <= 0.3 + 0.1 || long <= 8, `dev ${dev} long ${long}`);   // 0.1: the 4 m lattice vs this finer one
  }
  assert.ok(Math.abs(area - 48 * 48) < 1e-6);
});

test('refineDraped leaves no vertex inside another triangle edge (no cracks)', () => {
  const pts = [[0, 0], [48, 0], [48, 48], [0, 48]];
  const bump = ([x, z]) => Math.max(0, 2 - Math.hypot(x - 10, z - 30) / 3);
  const { pts: P, tris } = refineDraped(pts, [[0, 1, 2], [0, 2, 3]], bump, 0.3, 8, 4);
  const used = new Set(tris.flat());
  for (const [a, b, c] of tris) for (const [p, q] of [[a, b], [b, c], [c, a]]) for (const k of used) {
    if (k === p || k === q) continue;
    const [px, pz] = P[p], [qx, qz] = P[q], [kx, kz] = P[k], L = Math.hypot(qx - px, qz - pz);
    const cross = Math.abs((qx - px) * (kz - pz) - (qz - pz) * (kx - px)) / L, t = ((kx - px) * (qx - px) + (kz - pz) * (qz - pz)) / (L * L);
    assert.ok(!(cross < 1e-9 && t > 1e-9 && t < 1 - 1e-9), `vertex ${k} on edge ${p}-${q}`);
  }
});

test('layoutFromWorld carries fields and defaults to none', () => {
  const base = { roads: [], junctions: [], water: [], buildings: [], rail: [], railBridges: [], grades: [], props: [], parking: [], streams: [], boundaries: [], forests: [], anchors: {}, bbox: [0, 0, 1, 1], sources: [] };
  assert.deepEqual(layoutFromWorld(base).fields, []);
  const f = [{ kind: 'cereal', ring: [[0, 0], [10, 0], [10, 10]], dir: 0, src: 'lwb' }];
  assert.deepEqual(layoutFromWorld({ ...base, fields: f }).fields, f);
});

test('layoutFromWorld passes busRoutes, empty without them (#500)', () => {
  const base = { roads: [], junctions: [], water: [], buildings: [], rail: [], anchors: {}, bbox: [0, 0, 1, 1] };
  const br = [{ id: 7, line: '133', pts: [[0, 0], [1, 0]], stops: [] }];
  assert.deepEqual(layoutFromWorld({ ...base, busRoutes: br }).busRoutes, br);
  assert.deepEqual(layoutFromWorld(base).busRoutes, []);
});

test('depthOffsetFor_surfaceRoles_fieldsOverTerrainRoadsOverFields', () => {
  assert.equal(depthOffsetFor('grass'), null);
  assert.ok(depthOffsetFor('field') < 0 && depthOffsetFor('meadow') === depthOffsetFor('field'));
  for (const r of ['road', 'roadOsm', 'roadPlain', 'motorway', 'gravel']) assert.ok(depthOffsetFor(r) < depthOffsetFor('field'), r);
  assert.equal(depthOffsetFor('wall'), null);
});

// road markings, bay lines, street names and the zigzag lie on the roads: their offset must beat every surface's, and the
// Crash-Platz slab's -3, or the road wins the depth test at range and the markings only show up just before the car
test('DECAL_DEPTH_OFFSET_roadDecals_drawnOverEverySurface', () => {
  for (const [role, off] of Object.entries(SURFACE_DEPTH_OFFSET)) assert.ok(DECAL_DEPTH_OFFSET < off, role);
  assert.ok(DECAL_DEPTH_OFFSET < -3);
});

test('SURFACE_DEPTH_OFFSET_isFrozen', () => { assert.ok(Object.isFrozen(SURFACE_DEPTH_OFFSET)); });

// #1366: the contact strip lies on the ground over the fields, under the roads (a road that runs higher covers it)
// and over the decals, like the Crash-Platz slab at -3: decals must still draw over the strip
test('depthOffsetFor_contactShade_betweenRoadsAndDecals', () => {
  assert.ok(DECAL_DEPTH_OFFSET < depthOffsetFor('contactShade'));
  assert.ok(depthOffsetFor('contactShade') < depthOffsetFor('road'));
});

test('world_hochrhein (#761): the Bahnhof Frick is in the world file, the hand-drawn public buildings are not', () => {
  const ids = new Set(JSON.parse(readFileSync(new URL('../data/world_hochrhein.json', import.meta.url), 'utf8')).buildings.map(b => b.id));
  assert.ok(ids.has(164951714), 'Bahnhof Frick w164951714');
  for (const id of [162862443, 162862441, 1280041307, 183386655, 88836292]) assert.equal(ids.has(id), false, `w${id} is drawn by the game`);
});

test('addrLabels: a plate carries modern for a modern building only (#530)', () => {
  const ring = [[0, 0], [10, 0], [10, 10], [0, 10]];
  const mk = (id, modern) => ({ id, addr: '1', rect: [5, 5, 10, 10, 0], ring, st: null, ...(modern ? { modern: true } : {}) });
  const [a, b] = addrLabels([mk(1, true), mk(2, false)], {}, () => [5, 100]);
  assert.equal(a.modern, true);
  assert.equal('modern' in b, false);
});

test('layoutFromWorld keeps a road\'s modern flag on roads and bridges (#530)', () => {
  const w = { roads: [{ cls: 'residential', modern: true, bridge: true, pts: [[0, 0], [10, 0]], w: 5.5 }], junctions: [], water: [], buildings: [], rail: [], bbox: [0, 0, 1, 1], waterSdf: {}, anchors: {} };
  const L = layoutFromWorld(w);
  assert.equal(L.roads[0].modern, true);
  assert.equal(L.bridges[0].modern, true);
});

const keepWorld = roads => ({ roads, junctions: [], water: [], buildings: [], rail: [], bbox: [0, 0, 1, 1], waterSdf: {}, anchors: {} });
test('layoutFromWorld_Keep1952_SplitsIntoKeptAndModernPieces', () => {
  const road = { n: 'Q', cls: 'residential', w: 5.5, pts: [[0, 0], [40, 0], [40, 60]], keep1952: [[10, 30], [50, 70]] };
  const L = layoutFromWorld(keepWorld([road]));
  assert.equal(L.roads.length, 5);
  assert.deepEqual(L.roads.map(r => !!r.modern), [true, false, true, false, true]);
  assert.deepEqual(L.roads.map(r => Math.round(polylineLength(r.pts))), [10, 20, 20, 20, 30]);
  assert.deepEqual(L.roads[0].pts, [[0, 0], [10, 0]]);
  assert.deepEqual(L.roads[1].pts, [[10, 0], [30, 0]]);
  assert.deepEqual(L.roads[2].pts, [[30, 0], [40, 0], [40, 10]]);
  assert.deepEqual(L.roads[3].pts, [[40, 10], [40, 30]]);
  assert.deepEqual(L.roads[4].pts, [[40, 30], [40, 60]]);
  for (const r of L.roads) { assert.equal(r.keep1952, undefined); assert.equal(r.n, 'Q'); assert.equal(r.tex, 'road'); }
  assert.equal('modern' in L.roads[1], false);
  assert.deepEqual(L.bridges, []);
});
test('layoutFromWorld_Keep1952_FullRange_NoSplit', () => {
  const road = { cls: 'residential', w: 5.5, pts: [[0, 0], [100, 0]], keep1952: [[0, 100]] };
  const L = layoutFromWorld(keepWorld([road]));
  assert.equal(L.roads.length, 1);
  assert.equal(L.roads[0].modern, undefined);
  assert.equal(L.roads[0].keep1952, undefined);
  assert.deepEqual(L.roads[0].pts, [[0, 0], [100, 0]]);
});

// #1044: road crossings under road bridges
import { roadBridgeCrossings, DECK_END_GAP } from '../world.js';
test('roadBridgeCrossings_NormalRoadUnderDeck_OneRecord', () => {
  const road = { n: 'R', cls: 'residential', w: 5.5, bridge: false, layer: 0, pts: [[0, -20], [0, 20]] };
  const [c, ...rest] = roadBridgeCrossings([road], [{ pts: [[-10, 5], [10, 5]], layer: 1 }]);
  assert.equal(rest.length, 0); assert.equal(c.bridge, 0); assert.equal(c.tRoad, 25); assert.equal(c.tRail, 10);
});
test('roadBridgeCrossings_MotorwayOrLinkUnderDeck_None', () => {
  for (const cls of ['motorway', 'motorway_link'])
    assert.deepEqual(roadBridgeCrossings([{ cls, w: 14, bridge: false, layer: 0, pts: [[0, -20], [0, 20]] }], [{ pts: [[-10, 5], [10, 5]], layer: 1 }]), []);
});
test('roadBridgeCrossings_DeckEndOnTheRoad_IsAJoinNotACrossing', () => {
  const road = { cls: 'residential', w: 5.5, bridge: false, layer: 0, pts: [[0, -20], [0, 20]] };
  assert.deepEqual(roadBridgeCrossings([road], [{ pts: [[0, 5], [20, 5]], layer: 1 }]), []);          // starts on it
  assert.deepEqual(roadBridgeCrossings([road], [{ pts: [[-0.9, 5], [20, 5]], layer: 1 }]), []);       // 0.9 m < DECK_END_GAP
  assert.equal(roadBridgeCrossings([road], [{ pts: [[-1.1, 5], [20, 5]], layer: 1 }]).length, 1);
});
const WORLD_HOCHRHEIN = new URL('../data/world_hochrhein.json', import.meta.url);
const ISSUE_1044_PAIRS = [[51687867, 31970306], [51688069, 31970306], [4988444, 116017354], [4985551, 116017354], [4988444, 969542283],
  [4985551, 969542283], [4985554, 1238921972], [4985555, 1238921972], [107186388, 345612508], [107186377, 345612508],
  [25976772, 331388063], [28810416, 319322059], [25976777, 967940907], [25976788, 967940893], [40388838, 28165755],
  [154394930, 1531664793], [162987100, 162941411], [1382546970, 1238831069]];
test('roadBridgeCrossings_Hochrhein_TheEighteenOfIssue1044', { skip: !existsSync(WORLD_HOCHRHEIN) }, () => {
  const w = JSON.parse(readFileSync(WORLD_HOCHRHEIN));
  const L = layoutFromWorld(w), decks = L.roads.filter((r) => r.bridge);
  const got = roadBridgeCrossings(L.roads, decks.map((r) => ({ pts: r.pts, layer: r.layer ?? 0 }))).map((c) => [decks[c.bridge].id, c.road.id]);
  // 18 pairs of the spec table + 6 with enough headroom (the clearance filter is the cut depth, Task 3) = 24 (verified on the data 2026-11-17)
  assert.equal(got.length, 24);
  for (const pair of ISSUE_1044_PAIRS) assert.ok(got.some(([b, r]) => b === pair[0] && r === pair[1]), pair);
});

// #1044: bank roads of a road deck keep their ground
import { deckGuards } from '../world.js';
test('deckGuards_BankRoadsAtBothEnds_OrientedAwayAndCut', () => {
  const deck = [[0, 0], [20, 0]];
  const roads = [{ id: 1, w: 14, bridge: false, pts: [[-100, 0], [0, 0]] }, { id: 2, w: 14, bridge: false, pts: [[20, 0], [200, 0]] },
                 { id: 3, w: 14, bridge: true, pts: [[20, 0], [40, 0]] }, { id: 4, w: 5, bridge: false, pts: [[10, -20], [10, 20]] }];
  const g = deckGuards(deck, roads);
  assert.deepEqual(g.map((x) => x.road.id).sort(), [1, 2]);                       // no bridge, no road merely crossing the deck
  const a = g.find((x) => x.road.id === 1);
  assert.deepEqual(a.pts[0], [0, 0]); assert.ok(Math.abs(polylineLength(a.pts) - 30) < 1e-9); assert.equal(a.hw, 7);
});
test('deckGuards_Hochrhein_NoBankRoadReachesPastTheTroughFace', { skip: !existsSync(WORLD_HOCHRHEIN) }, () => {
  // spec "Main risk": a guard keeps a bank road up only behind the wall's inner face (hw + margin)
  const L = layoutFromWorld(JSON.parse(readFileSync(WORLD_HOCHRHEIN))), decks = L.roads.filter((r) => r.bridge);
  const crossings = roadBridgeCrossings(L.roads, decks.map((r) => ({ pts: r.pts, layer: r.layer ?? 0 })))
    .filter((c) => ISSUE_1044_PAIRS.some(([b, r]) => decks[c.bridge].id === b && c.road.id === r));
  assert.equal(crossings.length, 18);
  for (const c of crossings) for (const g of deckGuards(decks[c.bridge].pts, L.roads)) {
    const len = polylineLength(g.pts);
    for (const line of [g.pts, offsetPolyline(g.pts, g.hw), offsetPolyline(g.pts, -g.hw)])
      for (let s = 0; s <= len; s += 0.5) {
        const [px, pz] = pointAtLength(line, s), d = nearestOnPolyline(c.road.pts, px, pz).d;
        assert.ok(d >= c.road.w / 2 + UNDERPASS.margin, `deck ${decks[c.bridge].id} road ${c.road.id} guard ${g.road.id} s=${s}: ${d}`);
      }
  }
});

// #1044: missing terrain and the water level
import { terrainHasData, nearbyWaterLevel, ROAD_UNDERPASS } from '../world.js';
test('terrainHasData_NoMmh_False_AllZeroBlock_False_RealBlock_True', () => {
  const hdr = { x0: 0, z0: 0, step: 8, w: 8, h: 8 }, data = new Float32Array(64).fill(3.2);
  assert.equal(terrainHasData(null, 20, 20), false);
  assert.equal(terrainHasData({ hdr, data }, 20, 20), true);
  data.fill(0); assert.equal(terrainHasData({ hdr, data }, 20, 20), false);
  data.fill(3.2); for (const k of [9, 10, 11, 17, 18, 19, 25]) data[k] = 0;      // 7 of the 16 around (20, 20): still data
  assert.equal(terrainHasData({ hdr, data }, 20, 20), true);
  data[26] = 0;                                                                  // 8 of 16: no data
  assert.equal(terrainHasData({ hdr, data }, 20, 20), false);
});
test('nearbyWaterLevel_NearestLargePolygonWithinRadius', () => {
  const sq = (x, z, s, level) => ({ level, rings: [[[x, z], [x + s, z], [x + s, z + s], [x, z + s]]] });
  const water = [sq(100, 0, 5, 9), sq(300, 0, 40, -1.5), sq(500, 0, 40, 7)];   // pond (25 m²) nearer, river 300 m, lake 500 m
  assert.equal(nearbyWaterLevel(water, 0, 0), -1.5);
  assert.equal(nearbyWaterLevel(water, 0, 0, { ...ROAD_UNDERPASS, waterRadius: 250 }), null);
  assert.equal(nearbyWaterLevel(water, 310, 10), -1.5);                          // inside counts as 0 m
});
const TERRAIN_HOCHRHEIN = new URL('../data/terrain_hochrhein.mmh', import.meta.url);
test('roadUnderpassConditions_Hochrhein_AllMeasuredLohgerbeAndNewWet', { skip: !existsSync(WORLD_HOCHRHEIN) || !existsSync(TERRAIN_HOCHRHEIN) }, () => {
  const w = JSON.parse(readFileSync(WORLD_HOCHRHEIN)), buf = readFileSync(TERRAIN_HOCHRHEIN);   // #2166: the shipped terrain is MMH2 (cm row deltas)
  assert.equal(buf.toString('latin1', 0, 4), 'MMH2');
  const mmh = decodeMmh2(buf);
  const L = layoutFromWorld(w), decks = L.roads.filter((r) => r.bridge);
  const cs = roadBridgeCrossings(L.roads, decks.map((r) => ({ pts: r.pts, layer: r.layer ?? 0 })))
    .filter((c) => ISSUE_1044_PAIRS.some(([b, r]) => decks[c.bridge].id === b && c.road.id === r));
  assert.equal(cs.length, 18);
  const noData = cs.filter((c) => !terrainHasData(mmh, c.x, c.z));
  assert.deepEqual(noData, []);   // #1161: the German sites have DGM1 data now
  const wet = cs.filter((c) => terrainHasData(mmh, c.x, c.z)).map((c) => [decks[c.bridge].id, nearbyWaterLevel(w.water, c.x, c.z)]).filter(([, lv]) => lv !== null);
  // large water within 400 m at three sites; the floor is raised only at Lohgerbe (checked in Task 3)
  const want = new Map([[162987100, -1.49], [25976788, -2], [40388838, -2.36]]);
  assert.deepEqual(wet.map(([id]) => id).sort(), [...want.keys()].sort());
  for (const [id, lv] of wet) assert.ok(Math.abs(lv - want.get(id)) <= 0.01, `${id}: ${lv}`);
});

test('layoutFromWorld_eraFields_passThroughAndDefaultEmpty', () => {
  const base = { roads: [], junctions: [], water: [], buildings: [], rail: [], bbox: [7.9, 47.5, 8.0, 47.6], waterSdf: { x0: 0, z0: 0, step: 8, w: 1, h: 1, data: 'AA==' }, anchors: {} };
  const f = { kind: 'crop', ring: [[0, 0], [1, 0], [1, 1]] };
  assert.deepEqual(layoutFromWorld({ ...base, era: { year: 1952, fields: [f] } }).eraFields, [f]);
  assert.deepEqual(layoutFromWorld(base).eraFields, []);
});

test('layoutFromWorld_eraHouses_passThroughDefaultEmptyAndNeverInBuildings', () => {
  const base = { roads: [], junctions: [], water: [], buildings: [], rail: [], bbox: [7.9, 47.5, 8.0, 47.6], waterSdf: { x0: 0, z0: 0, step: 8, w: 1, h: 1, data: 'AA==' }, anchors: {} };
  const h = { id: 'sisseln-01', h: 6, roof: 'gable', palette: 'village', rect: [0, 0, 8, 6, 0], ring: [[0, 0], [1, 0], [1, 1]], rh: 4 };
  const L = layoutFromWorld({ ...base, era: { year: 1952, houses: [h] } });
  assert.deepEqual(L.eraHouses, [h]);
  assert.equal(L.buildings.length, 0);
  assert.deepEqual(layoutFromWorld(base).eraHouses, []);
});

test('rollingDrag_DryWithoutABase_StaysTheOldBase', () => {
  assert.equal(rollingDrag(false, 0.9, false, 1), 0.12);   // #1122
});

test('rollingDrag_DryWithAVehicleBase_IsThatBase', () => {
  assert.equal(rollingDrag(false, 0.9, false, 1, 0.008), 0.008);   // #1122
});

test('rollingDrag_Wet_IgnoresTheVehicleBase', () => {
  assert.equal(rollingDrag(true, 0.9, false, 1, 0.008), 0.9);   // #1122
});

test('rollingDrag_ForestFloor_AddsOnTopOfTheVehicleBase', () => {
  assert.equal(rollingDrag(false, 0.9, true, 3, 0.008), 0.008 + FOREST_FLOOR.drag);   // #1122
});

test('#1152 profileAt: stations every 4 m, the last at the full length', () => {
  assert.equal(PROFILE_STEP, 4);
  const zp = [0, 4, 8, 9.5];                       // len 9.5: stations 0, 4, 8, 9.5
  assert.equal(profileAt(zp, 9.5, 2), 2);
  assert.equal(profileAt(zp, 9.5, 8.75), 8.75);
  assert.equal(profileAt(zp, 9.5, -3), 0);
  assert.equal(profileAt(zp, 9.5, 20), 9.5);
  assert.equal(profileAt([5], 0.5, 0.2), 5);
});

test('#1152 layoutFromWorld: a keep1952 piece reads its own stretch of the profile', () => {
  const w = { roads: [{ id: 1, cls: 'residential', w: 5.5, pts: [[0, 0], [20, 0]], zp: [0, 4, 8, 12, 16, 20], keep1952: [[8, 20]] }], junctions: [], water: [], buildings: [], rail: [] };
  const L = layoutFromWorld(w), kept = L.roads.find((r) => !r.modern);
  assert.equal(kept.zpFrom, 8); assert.equal(kept.zpLen, 20);
  assert.equal(roadProfileH(kept, 2), 10);
  const plain = layoutFromWorld({ ...w, roads: [{ ...w.roads[0], keep1952: undefined }] }).roads[0];
  assert.equal(plain.zpFrom, 0); assert.equal(plain.zpLen, 20);
  assert.equal(layoutFromWorld({ ...w, roads: [{ id: 2, cls: 'service', w: 4, pts: [[0, 0], [5, 0]] }] }).roads[0].zpLen, undefined);
});

const FLAT_ROAD = { pts: [[0, 0], [100, 0]], w: 6, zp: Array.from({ length: 26 }, () => 10), zpFrom: 0, zpLen: 100 };
const cands = (f) => f.pts.slice(0, -1).map((_, i) => ({ f, i }));

test('#1152 roadFitAt: profile within the margin, 1:2 bank, 0 beyond outer', () => {
  const m = 12, mg = fitMargin(4), f = fitRoad(FLAT_ROAD, () => m, mg);
  assert.ok(Math.abs(mg - (4 * Math.SQRT2 + 0.5)) < 1e-9);
  assert.equal(f.hw, 3);
  assert.ok(Math.abs(f.outer - (3 + mg + Math.min(FIT.bank * 2.5, FIT.maxBank))) < 1e-9);
  assert.equal(roadFitAt(cands(f), 50, 0, m, mg), -2);                       // cut to the profile on the axis
  assert.equal(roadFitAt(cands(f), 50, 3 + mg, m, mg), -2);                  // and to the margin's edge
  assert.ok(Math.abs(roadFitAt(cands(f), 50, 3 + mg + 2, m, mg) - -1) < 1e-9); // 1:2 bank: 1 m back up after 2 m
  assert.equal(roadFitAt(cands(f), 50, f.outer + 1, m, mg), 0);
  assert.equal(roadFitAt(cands(fitRoad(FLAT_ROAD, () => 9, mg)), 50, 0, 9, mg), 1);   // fill as well
});

test('#1152 roadFitAt: a deep cut keeps the band at the profile and banks back steeper, still 0 at outer', () => {
  const mg = fitMargin(4), f = fitRoad(FLAT_ROAD, () => 40, mg), span = f.outer - f.hw - mg;
  assert.equal(roadFitAt(cands(f), 50, 0, 40, mg), -30);                       // the carriageway reaches the profile, never truncated
  assert.equal(roadFitAt(cands(f), 50, f.hw + mg, 40, mg), -30);               // and so does the margin's edge
  assert.ok(Math.abs(roadFitAt(cands(f), 50, f.outer - 0.5, 40, mg)) <= 30 * 0.5 / span + 1e-9);   // linear to 0 at outer: no crack
  assert.ok(Math.abs(roadFitAt(cands(f), 50, f.outer - 1e-9, 40, mg)) < 1e-6);
});

// a road climbing 10 % around a right-angle bend: (0,0) -> (20,0) -> (20,40)
const BEND_ROAD = { pts: [[0, 0], [20, 0], [20, 40]], w: 6, zp: Array.from({ length: 16 }, (_, k) => k * 0.4), zpFrom: 0, zpLen: 60 };

test('roadFitAt_PointBesideALaterSegment_FitsToTheNearestSegmentNotALowerOneAroundTheBend', () => {
  const m = 12, mg = fitMargin(4), f = fitRoad(BEND_ROAD, () => m, mg);
  // (21, 6) is 1 m off the second leg (station 26) and 6 m from the bend vertex (station 20, 0.6 m lower)
  assert.equal(roadFitAt(cands(f), 21, 6, m, mg), roadFitAt([{ f, i: 1 }], 21, 6, m, mg));
  const first = fitRoad({ ...BEND_ROAD, pts: BEND_ROAD.pts.slice(0, 2), zp: BEND_ROAD.zp.slice(0, 6), zpLen: 20 }, () => m, mg);   // the first leg alone
  assert.ok(roadFitAt(cands(f), 21, 6, m, mg) > roadFitAt(cands(first), 21, 6, m, mg) + 0.5);
});

test('roadFitAt_PointOutsideTheBend_StillFitted', () => {
  const m = 12, mg = fitMargin(4), f = fitRoad(BEND_ROAD, () => m, mg);
  // both legs' nearest point is the bend vertex itself
  assert.equal(roadFitAt(cands(f), 23, -3, m, mg), roadFitAt([{ f, i: 0 }], 23, -3, m, mg));
  assert.ok(roadFitAt(cands(f), 23, -3, m, mg) < 0);
});

test('roadFitAt_HairpinWithBothLegsInReach_LowerLegWins', () => {
  const m = 12, mg = fitMargin(4), road = { pts: [[0, 0], [50, 0], [50, 8], [0, 8]], w: 6, zp: Array.from({ length: 28 }, (_, k) => Math.min(k * 4, 108) * 0.05), zpFrom: 0, zpLen: 108 };
  const f = fitRoad(road, () => m, mg), lower = roadFitAt([{ f, i: 0 }], 25, 4, m, mg), upper = roadFitAt([{ f, i: 2 }], 25, 4, m, mg);
  assert.ok(lower < upper);
  assert.equal(roadFitAt(cands(f), 25, 4, m, mg), lower);
});

// a ramp lifted to a deck (RAMPED: embankEnds) at 12 m along z = 0, and a lower road at 8 m along z = 18 whose bank (not its
// flat band) reaches back to the ramp's side
const RAMP = { pts: [[0, 0], [60, 0]], w: 7, zp: Array.from({ length: 16 }, () => 12), zpFrom: 0, zpLen: 60 };
const LOW = { pts: [[0, 18], [60, 18]], w: 7, zp: Array.from({ length: 16 }, () => 8), zpFrom: 0, zpLen: 60 };

test('roadFitAt_BesideARampWithinItsBand_TheRampIsTheEmbankmentNotTheLowerRoadsBank', () => {
  const m = 10, mg = fitMargin(4), ramp = { ...fitRoad(RAMP, () => m, mg), embankEnds: [true], embankLen: 100 }, low = fitRoad(LOW, () => m, mg);
  const all = [...cands(ramp), ...cands(low)];
  assert.ok(roadFitAt(cands(low), 30, 5, m, mg) < 12 - m - 0.5);          // the lower road's bank alone would cut the ramp's side
  assert.equal(roadFitAt(all, 30, 5, m, mg), roadFitAt(cands(ramp), 30, 5, m, mg));
  assert.equal(roadFitAt(all, 30, 5, m, mg), 12 - m);                      // the ramp's flat band, 1.5 m off its edge
});

test('roadFitAt_InALowerRoadsBand_TheLowerRoadStillWins', () => {
  const m = 10, mg = fitMargin(4), ramp = { ...fitRoad(RAMP, () => m, mg), embankEnds: [true], embankLen: 100 }, near = fitRoad({ ...LOW, pts: [[0, 8], [60, 8]] }, () => m, mg);
  // 6 m from the ramp's axis (inside its band) and 2 m from the lower road's: in both bands, the lower one keeps its ground
  assert.equal(roadFitAt([...cands(ramp), ...cands(near)], 30, 6, m, mg), 8 - m);
});

test('roadFitAt_InAHigherRoadsBand_TheRampStillIsTheEmbankment', () => {
  const m = 10, mg = fitMargin(4), ramp = { ...fitRoad(RAMP, () => m, mg), embankEnds: [true], embankLen: 100 }, high = fitRoad({ ...LOW, pts: [[0, 8], [60, 8]], zp: LOW.zp.map(() => 13) }, () => m, mg);
  assert.equal(roadFitAt([...cands(ramp), ...cands(high)], 30, 3, m, mg), 12 - m);
});

test('roadFitAt_AlongTheRoadPastItsRamp_LowestWinsAsBefore', () => {
  const m = 10, mg = fitMargin(4), ramp = { ...fitRoad(RAMP, () => m, mg), embankEnds: [true], embankLen: 20 }, low = fitRoad(LOW, () => m, mg);
  // station 40 is 20 m past the 20 m ramp at the road's start: an ordinary road there
  assert.equal(roadFitAt([...cands(ramp), ...cands(low)], 40, 5, m, mg), Math.min(roadFitAt(cands(ramp), 40, 5, m, mg), roadFitAt(cands(low), 40, 5, m, mg)));
});

test('roadFitAt_PastTheRampsBand_LowestWinsAsBefore', () => {
  const m = 10, mg = fitMargin(4), ramp = { ...fitRoad(RAMP, () => m, mg), embankEnds: [true], embankLen: 100 }, low = fitRoad(LOW, () => m, mg);
  const x = 30, z = ramp.hw + mg + 1;
  assert.equal(roadFitAt([...cands(ramp), ...cands(low)], x, z, m, mg), Math.min(roadFitAt(cands(ramp), x, z, m, mg), roadFitAt(cands(low), x, z, m, mg)));
});

test('#1152 yieldWeight: 0 in and next to a yield cell, ramps to 1', () => {
  const G = { x0: 0, z0: 0, dx: 16, dz: 16, nx: 100, nz: 100 }, cells = new Set(['10,10']);
  assert.equal(yieldWeight(cells, G, 168, 168), 0);
  assert.equal(yieldWeight(cells, G, 176 + 15, 168), 0);       // the ring cell
  assert.ok(Math.abs(yieldWeight(cells, G, 176 + 16 + 8, 168) - 0.5) < 1e-9);
  assert.equal(yieldWeight(cells, G, 176 + 16 + 16, 168), 1);
  assert.equal(yieldWeight(new Set(), G, 5, 5), 1);
});

test('#1152 patchH: the mesh split of an n x n patch', () => {
  const p = new Float32Array(25).map((_, k) => k);             // n = 4, row-major (n + 1)^2
  assert.equal(patchH(p, 4, 0, 0), 0);
  assert.equal(patchH(p, 4, 1, 1), 24);
  assert.equal(patchH(p, 4, 0.125, 0), 0.5);
});

test('#1152 roadFitAt: two roads at different heights -> the ground takes the lower profile', () => {
  const mg = fitMargin(4), low = { ...FLAT_ROAD, zp: FLAT_ROAD.zp.map(() => 10) };
  const high = { pts: [[0, 6], [100, 6]], w: 6, zp: Array.from({ length: 26 }, () => 13), zpFrom: 0, zpLen: 100 };
  const fl = fitRoad(low, () => 12, mg), fh = fitRoad(high, () => 12, mg), both = [...cands(fl), ...cands(fh)];
  assert.equal(roadFitAt(both, 50, 6, 12, mg), -2);            // on the high road's axis, the low one still wins
  assert.equal(roadFitAt(both, 50, 0, 12, mg), -2);
});

// #2620: a low road (8 m) along z = 0 and a high road (13 m) along z = 11, both w 5: edges 6 m apart (Kirchgasse / Schulhausstrasse)
const SPLIT_LOW = { pts: [[0, 0], [100, 0]], w: 5, zp: Array.from({ length: 26 }, () => 8), zpFrom: 0, zpLen: 100 };
const SPLIT_HIGH = { ...SPLIT_LOW, pts: [[0, 11], [100, 11]], zp: SPLIT_LOW.zp.map(() => 13) };

test('splitFitAt_BesideTheHigherRoadsEdge_KeepsItsProfile', () => {
  const m = 10, mg = fitMargin(16), lo = fitRoad(SPLIT_LOW, () => m, mg), hi = fitRoad(SPLIT_HIGH, () => m, mg), all = [...cands(lo), ...cands(hi)];
  assert.equal(splitFitAt(all, 50, 11 - 2.5 - 1, m, mg), 13 - m);   // 1 m past the high road's edge
  assert.equal(splitFitAt(all, 50, 2.5 + 1, m, mg), 8 - m);         // 1 m past the low road's edge
});

test('splitFitAt_OnACarriageway_LowestWinsAsInRoadFitAt', () => {
  const m = 10, mg = fitMargin(16), lo = fitRoad(SPLIT_LOW, () => m, mg), hi = fitRoad({ ...SPLIT_HIGH, pts: [[0, 4], [100, 4]] }, () => m, mg);
  assert.equal(splitFitAt([...cands(lo), ...cands(hi)], 50, 2, m, mg), 8 - m);   // overlapping carriageways: the low one
});

test('splitFitAt_SingleRoad_EqualsRoadFitAt', () => {
  const m = 10, mg = fitMargin(16), lo = fitRoad(SPLIT_LOW, () => m, mg);
  for (const z of [0, 3, 4.5, 6, 9]) assert.equal(splitFitAt(cands(lo), 50, z, m, mg), roadFitAt(cands(lo), 50, z, m, mg));
});

test('splitFitAt_WhereTwoBandsOverlap_TheHigherGroundWins', () => {
  // #2620: at a junction corner the two carriageway edges come within 1.4 m and both flat bands cover the strip between
  // them. The nearer edge would carve the cliff between the roads through both edges' 0.5 m ground samples (red posts
  // either side); the higher band puts the cliff outside both roads' samples, as a junction's curb.
  const m = 10, mg = fitMargin(16), lo = fitRoad(SPLIT_LOW, () => m, mg), hi = fitRoad({ ...SPLIT_HIGH, pts: [[0, 6], [100, 6]] }, () => m, mg);
  assert.equal(splitFitAt([...cands(lo), ...cands(hi)], 50, 3, m, mg), 13 - m);   // 0.5 m past both edges: both bands cover
  assert.equal(splitFitAt([...cands(lo), ...cands(hi)], 50, 2.6, m, mg), 13 - m); // just past the low road's edge, both bands cover
});

test('roadFitAt_OnAGrade_BandLiesAtTheProfile', () => {
  // the band used to be cut a sub-cell diagonal of fall deeper (#1152 AC 9): 0.57 m on 10 %, the ground under a road's edges
  const mg = fitMargin(4), up = { pts: [[0, 0], [100, 0]], w: 6, zpFrom: 0, zpLen: 100, zp: Array.from({ length: 26 }, (_, k) => 10 + 0.1 * 4 * k) };
  const f = fitRoad(up, (x) => 20, mg), t = 50;
  assert.ok(Math.abs(roadFitAt(cands(f), t, 0, 20, mg) - (10 + 0.1 * t - 20)) < 1e-9);
  assert.ok(Math.abs(roadFitAt(cands(f), t, f.hw + 0.5, 20, mg) - (10 + 0.1 * t - 20)) < 1e-9);   // half a metre past the edge too
});

import { flatRoofLevels, buriedSolid } from '../world.js';

test('flatRoofLevels: flat ground gives base + h on both levels', () => {
  const sq = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.deepEqual(flatRoofLevels(sq, 4, () => 5), { base: 5, top: 9 });
});

test('flatRoofLevels: on a slope the roof stands on the ground under the centroid', () => {
  const sq = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.deepEqual(flatRoofLevels(sq, 4, (x) => x), { base: 0, top: 9 });
});

test('flatRoofLevels: a centroid in a low notch never lowers the roof below base + h', () => {
  const u = [[0, 0], [30, 0], [30, 30], [20, 30], [20, 10], [10, 10], [10, 30], [0, 30]];
  const groundAt = (x, z) => (x >= 10 && x <= 20 && z >= 10 ? 0 : 6);
  const { base, top } = flatRoofLevels(u, 5, groundAt);
  assert.equal(base, 0);
  assert.ok(top >= base + 5);
});

test('flatRoofLevels: a degenerate ring falls back to the vertex mean', () => {
  const { top } = flatRoofLevels([[2, 2], [4, 4], [6, 6]], 3, (x) => x);
  assert.equal(top, 7);
});

test('buriedSolid: only flagged building solids, with a 0.2 m margin', () => {
  assert.equal(buriedSolid({ bldg: true, h: 10 }, 9.9), true);
  assert.equal(buriedSolid({ bldg: true, h: 10 }, 9.7), false);
  assert.equal(buriedSolid({ h: 10 }, 20), false);
});

// #1260: past the flat span under the deck a road cut's ramp, tail and run-out never climb over its road's profile (cap): past the
// A3 the Zürcherstrasse falls away while its cut ramped up to the mesh, which carries the A3's embankment, and the road rode 3 m over
// its profile. Under the profile the floor descends from f0 at the cut's grade, so it leaves the flat span without a step
test('cutFloorAt_aCappedRampFollowsTheProfile_theFlatSpanDoesNot', () => {
  const arm = { pts: [[0, 0], [100, 0]], t: 50, hw: 2.75, flat: 5, f0: 10, grade: 0.1, reach: [10, 10], tail: [20, 20] };
  const cap = (h) => ({ ...arm, cap: () => h }), close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
  close(cutFloorAt(arm, 80, 0), 12.5);         // the tail, uncapped
  close(cutFloorAt(cap(11), 80, 0), 11);       // capped at the profile
  close(cutFloorAt(cap(11), 20, 1), 11);       // the other side too
  close(cutFloorAt(cap(10), 58, 0), 10);       // the ramp inside the reach as well (10.3 uncapped)
  close(cutFloorAt(cap(9), 53, 0), 10);        // the flat span under the deck keeps f0
  close(cutFloorAt(cap(0), 80, 0), 7.5);       // under f0: down at the grade from the flat span's end, no step
  close(cutFloorAt(cap(99), 80, 0), 12.5);     // a profile over the ramp changes nothing
  close(cutFloorAt({ ...cap(10), tail: [20, 0] }, 58, 0), 10.3);   // a side without a tail ends at its reach: uncapped
});

test('parapetBlocksRoad: a ramp parapet that would stand across a carriageway is dropped (#1283)', () => {
  assert.equal(PARAPET_REACH, 1.5);
  assert.equal(parapetBlocksRoad(14.95, 15.2), true);          // road above the deck
  assert.equal(parapetBlocksRoad(14.95, 14.42), true);         // road within the wall's reach
  assert.equal(parapetBlocksRoad(25, 14), false);              // river-side wall high above the bank
  assert.equal(parapetBlocksRoad(14.95, -Infinity), false);    // no road there
});

test('blendSurfaces: overlapping junction ribbons blend, a bridge over a road does not (#1288)', () => {
  assert.equal(blendSurfaces([]), -Infinity);
  assert.equal(blendSurfaces([{ h: 15.3, room: 0.01 }]), 15.3);                       // a single ribbon keeps its height even at its edge
  assert.ok(Math.abs(blendSurfaces([{ h: 15.4, room: 2 }, { h: 15.2, room: 2 }]) - 15.3) < 1e-9);
  assert.equal(blendSurfaces([{ h: 15.4, room: 0 }, { h: 15.2, room: 2 }]), 15.2);    // a ribbon at its own edge contributes nothing
  assert.equal(blendSurfaces([{ h: 20, room: 0.1 }, { h: 14, room: 3 }]), 20);        // deck 6 m over a road
  assert.ok(Math.abs(blendSurfaces([{ h: 15.4, room: 0.01 }, { h: 15.2, room: 2 }]) - 15.2) < 0.005);   // continuous at the edge
});

test('snapSeamEdge keeps the coarse nodes and interpolates between them (#1243)', () => {
  assert.deepEqual(snapSeamEdge([0, 5, 1, 7, 4], 4), [0, 1, 2, 3, 4]);
  assert.deepEqual(snapSeamEdge([0, 9, 2, 9, 4], 2), [0, 1, 2, 3, 4]);
  assert.deepEqual(snapSeamEdge([3, 8, 1], 1), [3, 8, 1]);
  const input = [0, 5, 1, 7, 4]; snapSeamEdge(input, 4);
  assert.deepEqual(input, [0, 5, 1, 7, 4]);
});
