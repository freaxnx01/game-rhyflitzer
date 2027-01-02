// #2858: the ground at a hill portal's walls. At the Milchbucktunnel's north mouth it hung over the head wall in 4 m teeth (the road bed had lifted the
// terrace over the tube after the wall's top was baked), stood as a ridge across the road (the batter's points inside the cutting) and a sidewalk of
// the street above hung down through the opening. zuerich-portal-rim.js finishes the walls on the ground as it ends up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTiledWorld } from '../poc/webgpu-zuerich/js/zuerich-tiled-world.js';
import { terrainSurface } from '../poc/webgpu-zuerich/js/zuerich-terrain.js';
import { cutOf } from '../poc/webgpu-zuerich/js/zuerich-tile-mesh.js';
import { createCarSim } from '../poc/webgpu-zuerich/js/zuerich-carsim.js';
import { buildPortals, toLocal, toWorld, PORTAL } from '../poc/webgpu-zuerich/js/zuerich-portals.js';
import { gradedHeightAt } from '../poc/webgpu-zuerich/js/zuerich-portal-batter.js';
import { hullOver, bridgedOver, finishPortals, createRims, RIM } from '../poc/webgpu-zuerich/js/zuerich-portal-rim.js';
import { createTunnelIndex, floorAlong, placeAlong } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';
import { checkWallFree, checkWallEndJump } from '../poc/webgpu-zuerich/js/zuerich-patrol-checks.js';
import { walkSurfaceSteps } from '../poc/webgpu-zuerich/js/zuerich-walk-mesh.js';
import { bridgeBuffers } from '../poc/webgpu-zuerich/js/zuerich-bridge-mesh.js';

// ---- the lines ----

test('hullOver_teeth_areBridgedStraight', () => {
  assert.deepEqual(hullOver([[0, 10], [1, 6], [2, 8], [3, 7], [4, 12]]), [10, 10.5, 11, 11.5, 12]);
  assert.deepEqual(hullOver([[0, 0], [1, 3], [2, 4], [3, 3], [4, 0]]), [0, 3, 4, 3, 0], 'a hill keeps its shape');
});

test('bridgedOver_bridgesATooth_followsALongSweep', () => {
  assert.deepEqual(bridgedOver([[0, 5], [2, 3], [4, 5]], 8), [5, 5, 5]);
  const sweep = Array.from({ length: 21 }, (_, k) => [k * 2, ((k - 10) ** 2) / 10]);
  const raised = Math.max(...bridgedOver(sweep, 8).map((y, k) => y - sweep[k][1]));
  assert.ok(raised < 0.5, `raised by ${raised}`);
});

// ---- a portal in a slope along +x, its floor at 10, the ground lifted by a bed after the first bake ----

const TUBE = { id: 1, kind: 'road', name: '', w: 11, portals: [true, 'edge'], pts: [[0, 0, 10], [100, 0, 10]] };
const LATTICE = { x0: -100, z0: -100, step: 4 };
const slope = (x) => (x < -6 ? 10.1 : Math.min(24, 10.1 + (x + 6) * 1.2));
const [portal] = buildPortals([TUBE], slope, LATTICE);
// what the 4 m grid holds of it once a bed has lifted every other row behind the face by 3 m: the teeth over the wall
const lifted = (x, z) => slope(x) + (x > -4 && Math.round((z + 100) / 4) % 2 === 0 ? 3 : 0);
const graded = gradedHeightAt(lifted, LATTICE, [[96, 96, lifted(96, 96)]]);
const [finished] = finishPortals([portal], graded, LATTICE, [], () => () => false, (points) => gradedHeightAt(graded, LATTICE, points));

test('finishPortals_groundLiftedAfterTheFirstBake_noGroundOverTheWalls', () => {
  assert.equal(portal.cls, 'hill');
  for (const [lat, y] of finished.top) {
    const ground = graded(...toWorld(finished, finished.face, lat));
    assert.ok(y >= ground + PORTAL.coping - 0.011, `${y} under the ground ${ground} at ${lat}`);
  }
  assert.ok(portal.top.some(([lat, y]) => y < graded(...toWorld(portal, portal.face, lat))), 'the first bake was under it');
  assert.equal(finished.wings[0][0][3], finished.top[0][1], 'the walls meet at the corner');
});

test('finishPortals_pointsBehindTheFrontEdge_comeDownToTheRoadInFront', () => {
  assert.ok(finished.level.length > 0);
  for (const [x, z, y] of finished.level) {
    const { d } = toLocal(finished, x, z);
    assert.ok(d > finished.front && d < finished.front + LATTICE.step * Math.SQRT2, `(${x}, ${z}) at ${d}`);
    assert.ok(y < graded(x, z) && Math.abs(y - 10) <= RIM.level, `${y}`);
  }
});

test('finishPortals_streetUpOnTheHillBeside_keepsThoseCells', () => {
  const [beside] = finishPortals([portal], graded, LATTICE, [], () => () => true, (points) => gradedHeightAt(graded, LATTICE, points));
  assert.deepEqual(beside.level, []);
});

test('finishPortals_streetCuttingsWallAtTheFrontCorner_carriesTheWingOn', () => {
  const [, , , [x, z]] = finished.ring;
  // a street along x whose wall foot ends 1 m before the left front corner
  const wall = { id: 'w', road: 5, hw: 4, side: -1, free: [true, false], pts: [[x - 21, z + 5.5, 10, 14], [x - 1, z + 5.5, 10, 14]] };
  const [joined] = finishPortals([portal], graded, LATTICE, [wall], () => () => false, (points) => gradedHeightAt(graded, LATTICE, points));
  assert.deepEqual(joined.joins[0].slice(0, 2).map(Math.round), [Math.round(x - 1), Math.round(z)]);
  assert.equal(joined.joins[1], null);
  assert.equal(joined.wings[0].at(-1)[3], joined.joins[0][3]);
  const rings = createTunnelIndex([TUBE], [joined]).wallsNear(x - 0.5, z, 0.2, 10);
  assert.ok(rings.length >= 1, 'the joint stops the car');
});

test('createRims_pointOnAWall_liesAtItsTop_onlyForTheGroundBehindIt', () => {
  const rimAt = createRims([finished]);
  const [x, z] = toWorld(finished, finished.face, 0);
  const middle = finished.top[Math.floor(finished.top.length / 2)][1] - PORTAL.coping;
  assert.ok(Math.abs(rimAt(x, z, x + 1, z) - middle) < 0.02);
  assert.equal(rimAt(x + 0.1, z, x + 1, z), null, 'beside the line');
  const [cx, cz] = finished.ring[3];
  assert.equal(rimAt(cx, cz, cx - 1, cz), null, 'the road in front of the corner keeps its level');
  assert.equal(createRims([portal])(x, z, x + 1, z), null, 'a portal of the first bake has no rim');
});

// ---- the patrol's checks at a joined end, the sidewalk, the pier ----

const tall = { id: 'c', road: 1, hw: 4, side: 1, free: [true, false], pts: Array.from({ length: 11 }, (_, k) => [k * 2, 0, 10, k < 9 ? 10 + k * 0.5 : 20]) };
test('checkWallFreeAndEndJump_endCarriedOnByAWing_silent', () => {
  assert.ok(checkWallFree(tall) && checkWallEndJump(tall, 1, () => 10), 'without the wing both report');
  const joined = { ...tall, wing: [false, true] };
  assert.equal(checkWallFree(joined), null);
  assert.equal(checkWallEndJump(joined, 1, () => 10), null);
});

const flatLib = { THREE: { Vector2: class { constructor(x, y) { this.x = x; this.y = y; } }, ShapeUtils: { triangulateShape: (contour) => contour.slice(2).map((_, k) => [0, k + 1, k + 2]) } } };
function surfaceOf(walk, index, ground) {
  const hill = { ringsUnder: (ring) => index.cuttingsUnder(ring, ground), groundAt: ground };
  const cuttings = { rampRingsIn: () => [], inRamp: () => false };
  const steps = walkSurfaceSteps([walk], (x, z) => index.cuttingFloorAt(x, z) ?? ground(x, z), flatLib, cuttings, hill);
  for (;;) { const step = steps.next(); if (step.done) return step.value; }
}
test('walks_onTheHillOverTheCutting_stayUpThere_andTheOnesOnTheRoadStayDown', () => {
  const index = createTunnelIndex([TUBE], [finished]);
  const over = { ring: [[finished.face - 2, -20], [finished.face + 6, -20], [finished.face + 6, 20], [finished.face - 2, 20]], holes: [] };
  const high = surfaceOf(over, index, () => 24).positions.filter((_, k) => k % 3 === 1);
  assert.ok(high.length > 0 && Math.min(...high) > 24, `down to ${Math.min(...high)}`);
  const to = finished.face - 0.1;
  const beside = { ring: [[-30, 3], [to, 3], [to, 5], [-30, 5]], holes: [] };
  const low = surfaceOf(beside, index, slope).positions.filter((_, k) => k % 3 === 1);
  assert.ok(Math.max(...low) < 10.6, `up to ${Math.max(...low)}`);
});

test('bridgeBuffers_columnOverLowerGroundThanTheMiddle_standsOnIt', () => {
  const piece = { road: { id: 1 }, pts: [[0, 0], [60, 0]], hw: 5, foot: false, runs: [0, 60], ys: [20, 20], profile: [[0, 20], [60, 20]], walls: [] };
  const { piers } = bridgeBuffers([piece], [], (x, z) => (z > 1 ? 4 : 14));
  assert.ok(piers.length >= 2);
  for (const { bottom } of piers) {
    const z = bottom.reduce((sum, p) => sum + p[2], 0) / bottom.length;
    assert.ok(bottom[0][1] <= (z > 1 ? 4 : 14), `foot ${bottom[0][1]} at z ${z}`);
  }
});

// ---- the committed frame, as the page draws it ----

const DATA = new URL('../poc/webgpu-zuerich/data/', import.meta.url);
const read = (name) => readFileSync(new URL(name, DATA));
const readJson = (name) => JSON.parse(read(name));
const buffer = (name) => { const file = read(name); return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength); };
const under = readJson('underpasses.json');
const { portals } = readJson('portals.json');
const view = createTiledWorld({
  index: readJson('index.json'), coarse: buffer('coarse.zth'), global: readJson('global.json'),
  tunnels: [...readJson('tunnels.json').tunnels, ...under.tunnels], portals: [...portals, ...under.portals],
  cuttings: [...readJson('cuttings.json').cuttings, ...under.cuttings], railBed: readJson('rail-bed.json').points, roadBed: readJson('road-bed.json').points
});
const hills = portals.filter(({ cls }) => cls === 'hill');
const surfaces = new Map();

// The drawn triangles within `reach` m of a portal, each as { corners: [[x, y, z] x 3], at: [{ d, lat } x 3], mid: { d, lat } }.
function trianglesAt(own, reach = 45) {
  const out = [];
  for (const id of view.wanted(...own.origin, reach)) {
    if (!view.tile(id)) view.addTile(id, { json: read(`tiles/${id}.json`).toString(), zth: buffer(`tiles/${id}.zth`), trees: [] });
  }
  for (const id of view.wanted(...own.origin, reach)) {
    if (!surfaces.has(id)) surfaces.set(id, terrainSurface(view.tile(id).heights, view.tile(id).box, cutOf(view)));
    const { positions, indices } = surfaces.get(id);
    for (let t = 0; t < indices.length; t += 3) {
      const corners = [0, 1, 2].map((k) => [...positions.subarray(indices[t + k] * 3, indices[t + k] * 3 + 3)]);
      if (Math.hypot(corners[0][0] - own.origin[0], corners[0][2] - own.origin[1]) > reach) continue;
      const mid = [0, 2].map((axis) => corners.reduce((sum, p) => sum + p[axis], 0) / 3);
      out.push({ corners, at: corners.map(([x, , z]) => toLocal(own, x, z)), mid: toLocal(own, ...mid) });
    }
  }
  return out;
}

// The top of the wall under a point of the ground's edge, null off the walls.
function wallTopAt(own, d, lat) {
  const lerp = (line, s) => {
    const beyond = line.findIndex(([at]) => at >= s);
    const k = beyond < 0 ? line.length - 1 : Math.max(1, beyond);
    const [[a, ya], [b, yb]] = [line[k - 1], line[k]];
    return ya + (yb - ya) * Math.max(0, Math.min(1, (s - a) / (b - a)));
  };
  const near = 0.02;
  if (Math.abs(d - own.face) < near && lat > own.top[0][0] - near && lat < own.top.at(-1)[0] + near) return lerp(own.top, lat);
  for (const wing of own.wings) {
    const line = wing.map(([x, z, , top]) => ({ ...toLocal(own, x, z), top }));
    const [first, last] = [line[0], line.at(-1)];
    const u = (first.d - d) / (first.d - last.d);
    if (u < 0 || u > 1 || Math.abs(first.lat + (last.lat - first.lat) * u - lat) > near) continue;
    return lerp(line.map((point) => [first.d - point.d, point.top]), first.d - d);
  }
  return null;
}

test('hillPortals_allOfTheFrame_noGroundHangsOverAWall', () => {
  const gaps = hills.flatMap((own) => {
    let worst = 0;
    for (const { corners, at, mid } of trianglesAt(own)) {
      if (mid.d < own.front) continue;
      at.forEach(({ d, lat }, k) => {
        const top = wallTopAt(own, d, lat);
        if (top !== null) worst = Math.max(worst, corners[k][1] - top);
      });
    }
    return worst > 0.05 ? [`portal ${own.id}: ${worst.toFixed(2)} m`] : [];
  });
  assert.deepEqual(gaps, []);   // 1.3 to 5.2 m at the portals 47, 58, 62 and 72 before
});

const milchbuck = hills.find(({ ends }) => ends.some(({ tunnel }) => tunnel === 88) && ends.some(({ tunnel }) => tunnel === 89));

test('milchbuckNorth_beforeTheCutting_noRidgeAcrossTheRoad', () => {
  const floor = Math.max(...milchbuck.ends.map((end) => end.floor));
  const [from, to] = [milchbuck.openings[0][0], milchbuck.openings.at(-1)[1]];
  for (const { corners, mid } of trianglesAt(milchbuck)) {
    if (mid.d > milchbuck.front || mid.d < milchbuck.front - 3 || mid.lat < from || mid.lat > to) continue;
    const over = Math.max(...corners.map(([, y]) => y)) - floor;
    assert.ok(over < 0.4, `${over.toFixed(2)} m over the floor at ${mid.d.toFixed(1)}, ${mid.lat.toFixed(1)}`);   // 6.1 m before
  }
});

test('milchbuckNorthAndUlmbergEast_noSidewalkInTheOpening', () => {
  const ulmberg = hills.find(({ ends }) => ends.length === 4);
  for (const own of [milchbuck, ulmberg]) {
    trianglesAt(own);
    const top = own.floor + 3;   // a sidewalk beside the road lies on the floor, one up on the hill over the crown
    for (const id of view.wanted(...own.origin, 45)) {
      for (const walk of view.tile(id).data.walks ?? []) {
        const near = walk.ring.filter(([x, z]) => Math.hypot(x - own.origin[0], z - own.origin[1]) < 45);
        if (near.length === 0) continue;
        const over = view.tunnels.cuttingsUnder(walk.ring, view.heightAt).includes(own.ring);
        const behind = near.some(([x, z]) => toLocal(own, x, z).d > own.face && view.heightAt(x, z) > top);
        const inside = near.some(([x, z]) => view.tunnels.cuttingFloorAt(x, z) !== null);
        assert.ok(!(behind && inside) || over, `portal ${own.id}: a sidewalk hangs from the hill into the cutting at ${near[0]}`);
      }
    }
  }
});

for (const [tunnel, end, inwards] of [[89, 0, true], [89, 0, false], [88, 1, true], [88, 1, false]]) {
  test(`milchbuckNorth_tube${tunnel}_carDrives${inwards ? 'In' : 'Out'}Level`, () => {
    trianglesAt(milchbuck, 120);
    const tube = view.tunnels.tubes.find((one) => one.tunnel.id === tunnel);
    const total = tube.lengths.at(-1);
    const sAt = (d) => (end === 0 ? Math.max(0, d) : total - Math.max(0, d));
    const way = [];
    for (let d = -36; d <= 50; d += 5) {
      const { x, z, ux, uz } = placeAlong(tube, sAt(d));
      const out = Math.max(0, -d) * (end === 0 ? -1 : 1);
      way.push({ x: x + ux * out, z: z + uz * out, s: sAt(d) });
    }
    if (!inwards) way.reverse();
    const sim = createCarSim(view);
    const P = sim.P;
    sim.setPose({ x: way[0].x, z: way[0].z, th: Math.atan2(way[1].z - way[0].z, way[1].x - way[0].x) });
    if (!inwards) P.y = floorAlong(tube, way[0].s);
    let [next, steepest] = [1, 0];
    for (let i = 0; i < 60 * 40 && next < way.length; i++) {
      while (next < way.length && Math.hypot(P.x - way[next].x, P.z - way[next].z) < 4) next++;
      if (next === way.length) break;
      let turn = Math.atan2(way[next].z - P.z, way[next].x - P.x) - P.th;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      const [y, x, z] = [P.y, P.x, P.z];
      sim.step({ gas: Math.hypot(P.vx, P.vz) < 12 ? 1 : 0, brake: 0, steer: turn > 0.03 ? 1 : turn < -0.03 ? -1 : 0, hb: 0, nitro: 0 });
      steepest = Math.max(steepest, Math.abs(P.y - y) - 0.35 * Math.hypot(P.x - x, P.z - z));
    }
    assert.equal(next, way.length, `stuck at (${P.x.toFixed(1)}, ${P.z.toFixed(1)}), ${way.length - next} points left`);
    assert.ok(steepest < 0.3, `a jump of ${steepest.toFixed(2)} m`);
  });
}
