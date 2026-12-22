// #1553: the Zürich PoC's railway -- which tracks of world.json run underground (#1590: the tunnels of swissTLM3D say which,
// data/tunnels.json), how a track is seated on the drawn terrain, on a span over water and on a rail bridge, and the geometry
// drawn along it: one merged ballast bed, sleepers and two rails. Real polylines from the world file throughout.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseMmh } from '../worlds.js';
import { TLM_RAIL_TOP, nearestOnPolyline, polylineLength, profileY } from '../world.js';
import { FIXTURE_GRID, TILE, tileBox } from '../poc/webgpu-zuerich/js/zuerich-tile-grid.js';
import { sliceWorld } from '../poc/webgpu-zuerich/js/zuerich-slice.js';
import { heightAt, pointInRing } from '../poc/webgpu-zuerich/js/zuerich-geom.js';
import { prepareWater, waterLevelAt } from '../poc/webgpu-zuerich/js/zuerich-water.js';
import { buildRailTile, railTileSteps } from '../poc/webgpu-zuerich/js/zuerich-rail-mesh.js';
import { STEP_WORK, stepTally, resetStepTally } from '../poc/webgpu-zuerich/js/zuerich-step-work.js';
import {
  TRACK, sideShare, tunnelRail, TUNNEL_SHARE, prepareRail, sleeperSpots, railStrips, bedSurface, deckSlabs, railHeads, chunkSpots, chunkSurface, chunkInReach, cutRail,
  RAIL_PIECE
} from '../poc/webgpu-zuerich/js/zuerich-rail.js';
import { createTunnelIndex } from '../poc/webgpu-zuerich/js/zuerich-tunnels.js';

const world = JSON.parse(fs.readFileSync(new URL('./fixtures/poc-zuerich/world.json', import.meta.url)));
const terrain = parseMmh(fs.readFileSync(new URL('./fixtures/poc-zuerich/terrain.mmh', import.meta.url)));
const tunnels = JSON.parse(fs.readFileSync(new URL('./fixtures/poc-zuerich/tunnels.json', import.meta.url))).tunnels;
const slice = sliceWorld(world);
slice.water = prepareWater(slice, terrain);
const ground = (x, z) => heightAt(terrain, x, z);
const rail = prepareRail(world, slice, terrain, tunnels);
const trackOf = (index) => rail.tracks.find((track) => track.kind === 'ground' && track.index === index);

// A line across the HB track field, 330 m west of the station hall, square to the tracks.
const FIELD_CUT = [[-560, -900], [-640, -700]];

function crossing(a, b, c, d) {
  const rx = b[0] - a[0], rz = b[1] - a[1], sx = d[0] - c[0], sz = d[1] - c[1];
  const den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c[0] - a[0]) * sz - (c[1] - a[1]) * sx) / den;
  const u = ((c[0] - a[0]) * rz - (c[1] - a[1]) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

// Where the polyline crosses the cut, as fractions of the cut (a crossing on a vertex counts once, not for both segments).
function cutsOf(pts, cut = FIELD_CUT) {
  const hits = [];
  for (let i = 1; i < pts.length; i++) {
    const t = crossing(cut[0], cut[1], pts[i - 1], pts[i]);
    if (t !== null && !hits.some((seen) => Math.abs(seen - t) < 1e-9)) hits.push(t);
  }
  return hits;
}

// Bounding boxes first: the checks below run over every sample of 25 km of track.
function boxOf(points) {
  const xs = points.map((p) => p[0]), zs = points.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
}
const boxesMeet = (a, b, pad = 0) => a[0] <= b[2] + pad && b[0] <= a[2] + pad && a[1] <= b[3] + pad && b[1] <= a[3] + pad;
const houses = world.buildings.map((building) => ({ ring: building.ring, box: boxOf(building.ring) }));
const inBuilding = (x, z) => houses.some((house) => boxesMeet(house.box, [x, z, x, z]) && pointInRing(x, z, house.ring));
const groundRoads = world.roads.filter((road) => !road.bridge && road.layer === 0).map((road) => ({ pts: road.pts, box: boxOf(road.pts) }));

function crossesGroundRoad(pts) {
  const box = boxOf(pts);
  return groundRoads.filter((road) => boxesMeet(road.box, box)).some((road) => {
    for (let i = 1; i < pts.length; i++) {
      for (let k = 1; k < road.pts.length; k++) if (crossing(pts[i - 1], pts[i], road.pts[k - 1], road.pts[k]) !== null) return true;
    }
    return false;
  });
}

// The tracks whose bounding box comes within `pad` of (x, z).
const tracksNear = (tracks, x, z, pad) => tracks.filter((track) => boxesMeet(track.box ??= boxOf(track.pts), [x, z, x, z], pad));

test('world.json: every track of the HB field is its own polyline; the two it holds twice are drawn once', () => {
  const hits = world.rail.flatMap((pts) => cutsOf(pts));
  assert.ok(hits.length >= 20, `only ${hits.length} polylines cross the field cut`);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b) || JSON.stringify(a) === JSON.stringify([...b].reverse());
  const copies = world.rail.filter((pts, index) => world.rail.slice(0, index).some((earlier) => same(earlier, pts)));
  assert.equal(copies.length, 2, 'the world file holds two platform tracks twice');
  assert.equal(rail.stats.duplicates, 2);
  const drawn = rail.tracks.filter((track) => track.kind === 'ground');
  drawn.forEach((track, i) => {
    for (const earlier of drawn.slice(0, i)) assert.equal(same(world.rail[earlier.index], world.rail[track.index]), false, `tracks ${earlier.index} and ${track.index} are one line`);
  });
});

// #1590: the tunnels of swissTLM3D decide, not the #1553 heuristic (what lies on top of a track).
test('tunnelRail_syntheticTube_hidesTheTrackThatRunsAlongIt', () => {
  const tube = createTunnelIndex([{ kind: 'rail', name: 'T', w: 5, pts: [[0, 0, 10], [200, 0, 10]], portals: [true, true] }]);
  const tracks = [
    [[0, 0], [200, 0]],       // 0: the track in the tube
    [[0, 0], [100, 0]],       // 1: the first half of it, still underground
    [[0, 0], [400, 0]],       // 2: half of it in the tube, half on out: at the share, underground
    [[0, 0], [600, 0]],       // 3: a third of it in the tube: a surface track
    [[100, -100], [100, 100]] // 4: a track across the tube, not along it: a surface track
  ];
  const under = tunnelRail(tracks, tube);
  assert.deepEqual([...under.keys()].sort((a, b) => a - b), [0, 1, 2]);
  for (const index of under.keys()) assert.equal(under.get(index), 'tunnel');
});

test('tunnelRail_fixture_hidesTracksInTlmTunnels', () => {
  const index = createTunnelIndex(tunnels);
  const lines = world.rail.map((pts) => (pts.length >= 2 ? pts : null));
  const under = tunnelRail(lines, index);
  assert.equal(under.size, 110, 'the tracks of the fixture frame that run in a TLM rail tunnel');
  const shareOf = (i) => index.undergroundShare(world.rail[i], 'rail');
  for (const i of under.keys()) assert.ok(shareOf(i) >= TUNNEL_SHARE, `track ${i} is hidden at share ${shareOf(i)}`);
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i] || under.has(i)) continue;
    assert.ok(shareOf(i) < TUNNEL_SHARE, `track ${i} is drawn at share ${shareOf(i)}`);
  }
});

test('prepareRail_reportsTunnelReason', () => {
  assert.deepEqual(Object.keys(rail.stats.reasons), ['tunnel']);
  assert.equal(rail.stats.reasons.tunnel, rail.underground.size);
  assert.equal(rail.stats.underground, 110);
  assert.equal(rail.stats.drawn, 273);
  for (const reason of rail.underground.values()) assert.equal(reason, 'tunnel');
});

test('prepareRail_withoutTunnelData_drawsEveryTrack', () => {
  const plain = prepareRail(world, slice, terrain);
  assert.equal(plain.underground.size, 0);
  assert.equal(plain.stats.reasons.tunnel, 0);
});

test('the tracks left out: the S-Bahn and SZU tunnels, not the terminus tracks', () => {
  const through = (x, z) => world.rail.map((pts, index) => ({ index, d: nearestOnPolyline(pts, x, z).d })).filter((hit) => hit.d < 1);
  // Löwenstrasse station runs under the hall and on east under Bahnhofplatz; the Hirschengraben tunnel under the Limmat
  for (const [x, z] of [[-109.5, -574.4], [-41, -670.2], [354.1, 334.4]]) {
    const hits = through(x, z);
    assert.ok(hits.length > 0);
    for (const hit of hits) assert.ok(rail.underground.has(hit.index), `polyline ${hit.index} at ${x}, ${z} is drawn`);
  }
  // The terminus tracks west of the hall, on the field cut: 13 of the 23 polylines that cross it are drawn. The other ten run
  // in a tube of the TLM data for more than half their length -- the Löwenstrasse and Museumstrasse tunnels start under the field.
  const drawnOnCut = rail.tracks.filter((track) => cutsOf(track.pts).length > 0);
  assert.equal(drawnOnCut.length, 13, `${drawnOnCut.length} drawn tracks cross the field cut`);
  assert.equal(rail.stats.drawn + rail.stats.underground + rail.stats.duplicates, world.rail.length);
});

test('no drawn track crosses a ground-level road, so the drive world is as it was', () => {
  // the rail bridges are left out: a road under a deck is what a bridge is for
  for (const track of rail.tracks.filter((t) => t.kind === 'ground')) assert.equal(crossesGroundRoad(track.pts), false, `track ${track.index} crosses a road at grade`);
});

// The steepest change of slope from one sample to the next along `heights`, where `use(i)` allows the sample.
function sharpestKink(track, heights, use = () => true) {
  const step = (i) => Math.hypot(track.pts[i][0] - track.pts[i - 1][0], track.pts[i][1] - track.pts[i - 1][1]);
  let kink = 0;
  for (let i = 2; i < heights.length; i++) {
    if (!use(i) || !use(i - 1) || !use(i - 2)) continue;
    kink = Math.max(kink, Math.abs((heights[i] - heights[i - 1]) / step(i) - (heights[i - 1] - heights[i - 2]) / step(i - 1)));
  }
  return kink;
}

test('a drawn track has a sample every 2 m; in the HB field its seat keeps to the drawn terrain, without the terrain\'s bumps', () => {
  for (const track of rail.tracks) {
    assert.equal(track.pts.length, track.ys.length);
    for (let i = 1; i < track.pts.length; i++) {
      assert.ok(Math.hypot(track.pts[i][0] - track.pts[i - 1][0], track.pts[i][1] - track.pts[i - 1][1]) <= TRACK.step + 1e-6);
    }
  }
  const field = rail.tracks.filter((track) => track.kind === 'ground' && cutsOf(track.pts).length > 0);
  let checked = 0, roughest = 0;
  for (const track of field) {
    const terrainAlong = track.pts.map(([x, z]) => ground(x, z));
    track.ys.forEach((y, i) => {
      if (track.raised[i]) return;
      const over = y - terrainAlong[i];
      assert.ok(over > -0.15 && over < 0.3, `track ${track.index} sample ${i} lies ${over} m over the terrain`);
      checked++;
    });
    // the 4 m height data steps by more than 10 % from one sample to the next (platform edges); a rail must not
    assert.ok(sharpestKink(track, track.ys) < 0.03, `track ${track.index} kinks by ${sharpestKink(track, track.ys)}`);
    roughest = Math.max(roughest, sharpestKink(track, terrainAlong, (i) => !track.raised[i]));
  }
  assert.ok(checked > 2000, `${checked} samples checked`);
  assert.ok(roughest > 0.1, `the terrain along the field tracks kinks by ${roughest} at most: no need to smooth it`);
});

test('tracks that meet have one height where they meet', () => {
  const at = new Map();
  for (const track of rail.tracks.filter((t) => t.kind === 'ground')) {
    track.pts.forEach(([x, z], i) => {
      const key = `${x.toFixed(2)},${z.toFixed(2)}`;
      if (!at.has(key)) at.set(key, []);
      at.get(key).push({ index: track.index, y: track.ys[i], pinned: track.raised[i] });
    });
  }
  let joints = 0;
  for (const [key, here] of at) {
    if (new Set(here.map((h) => h.index)).size < 2) continue;
    joints++;
    for (const h of here) assert.ok(Math.abs(h.y - here[0].y) < 1e-9, `tracks ${here.map((x) => x.index)} meet at ${key} ${h.y - here[0].y} m apart`);
  }
  assert.ok(joints > 150, `${joints} joints`);
});

// #1589: under the HB field the Sihl runs in a culvert, so the pipeline leaves it out of the water and no drawn track of the
// fixture crosses water any more. The seat over water is checked on a second slice with that body (OSM w182078377's outline)
// laid back in by hand: the real track polylines of the field, with a river across them.
// #1865: the stand-in carries the level of the open Sihl piece it touches on the south bank (5.03), not its own 9.12 — that was
// read off the station deck over the culvert, not off water. Levelling it with the open river (where it got the Sihl's median,
// 5.515) now stops at the 0.75 m step, so a stand-in at 9.12 would stand 4 m over the water it is meant to be.
const SIHL_UNDER_HB = {
  kind: 'water', name: 'Sihl', level: 5.03,
  rings: [[[-418.8, -652.9], [-399.2, -645.3], [-389.1, -638.3], [-386.2, -645.3], [-380.0, -657.9], [-370.2, -679.7],
    [-363.3, -696.9], [-318.0, -815.6], [-329.9, -820.3], [-347.7, -830.3], [-366.5, -840.7], [-372.9, -847.5],
    [-376.2, -850.9], [-380.1, -840.6], [-387.1, -822.3], [-423.4, -727.7], [-431.2, -708.2], [-439.5, -689.0],
    [-442.8, -682.0], [-451.4, -663.9], [-439.6, -660.8]]]
};

function overTheSihl() {
  const wet = sliceWorld(world);
  const wetTerrain = parseMmh(fs.readFileSync(new URL('./fixtures/poc-zuerich/terrain.mmh', import.meta.url)));
  wet.water = prepareWater({ ...wet, water: [...wet.water, SIHL_UNDER_HB] }, wetTerrain);
  return { slice: wet, rail: prepareRail(world, wet, wetTerrain, tunnels) };
}

test('over the Sihl a track runs level from bank to bank, above the water', () => {
  const { slice: wet, rail: wetRail } = overTheSihl();
  const sihl = wetRail.tracks.filter((track) => track.kind === 'ground' && track.pts.some(([x, z]) => waterLevelAt(wet.water, x, z) !== null));
  assert.ok(sihl.length >= 10, `${sihl.length} drawn tracks cross water`);
  for (const track of sihl) {
    track.pts.forEach(([x, z], i) => {
      const level = waterLevelAt(wet.water, x, z);
      if (level === null) return;
      assert.equal(track.raised[i], true);
      assert.ok(track.ys[i] > level + 1.5, `track ${track.index} is ${track.ys[i] - level} m over the water at ${x}, ${z}`);
    });
    for (let i = 1; i < track.ys.length; i++) {
      const run = Math.hypot(track.pts[i][0] - track.pts[i - 1][0], track.pts[i][1] - track.pts[i - 1][1]);
      if (track.raised[i] && track.raised[i - 1]) assert.ok(Math.abs(track.ys[i] - track.ys[i - 1]) <= 0.04 * run + 1e-6, `track ${track.index} steps on its span`);
    }
  }
});

test('no drawn track of the fixture crosses water: the Sihl under the HB is a culvert', () => {
  const wet = rail.tracks.filter((track) => track.kind === 'ground' && track.pts.some(([x, z]) => waterLevelAt(slice.water, x, z) !== null));
  assert.deepEqual(wet.map((track) => track.index), []);
});

test('a rail bridge carries its track at the measured height, and the tracks on meet it', () => {
  const bridges = rail.tracks.filter((track) => track.kind === 'bridge');
  assert.equal(bridges.length, world.railBridges.length);
  for (const track of bridges) {
    const source = world.railBridges[track.index];
    const length = polylineLength(source.pts);
    assert.ok(Math.abs(track.ys[0] - (profileY(source.tlm, 0) - TLM_RAIL_TOP)) < 1e-6);
    assert.ok(Math.abs(track.ys.at(-1) - (profileY(source.tlm, length) - TLM_RAIL_TOP)) < 1e-6);
    assert.ok(track.raised.every(Boolean));
    for (const [end, y] of [[track.pts[0], track.ys[0]], [track.pts.at(-1), track.ys.at(-1)]]) {
      const joined = rail.tracks.filter((other) => other.kind === 'ground').flatMap((other) => [[other, 0], [other, other.pts.length - 1]])
        .filter(([other, i]) => Math.hypot(other.pts[i][0] - end[0], other.pts[i][1] - end[1]) < 0.5);
      assert.ok(joined.length > 0, `no track joins the bridge end ${end}`);
      for (const [other, i] of joined) assert.ok(Math.abs(other.ys[i] - y) < 1e-6, `track ${other.index} meets the deck ${other.ys[i] - y} m off`);
    }
  }
});

test('a track onto a bridge leaves the deck height at no more than 4 %', () => {
  const [bridge] = rail.tracks.filter((track) => track.kind === 'bridge');
  const end = bridge.pts.at(-1);
  const onward = rail.tracks.find((track) => track.kind === 'ground' && Math.hypot(track.pts[0][0] - end[0], track.pts[0][1] - end[1]) < 0.5);
  assert.ok(onward);
  let along = 0;
  for (let i = 1; i < 12; i++) {
    along += Math.hypot(onward.pts[i][0] - onward.pts[i - 1][0], onward.pts[i][1] - onward.pts[i - 1][1]);
    assert.ok(Math.abs(onward.ys[i] - onward.ys[0]) <= 0.04 * along + 1e-6);
    assert.ok(onward.ys[i] >= ground(...onward.pts[i]) - 0.04 * along - 1e-6);
  }
});

test('sleepers lie square to the track every 0.65 m, on its seat, none inside a house', () => {
  const track = rail.tracks.filter((t) => t.kind === 'ground').sort((a, b) => b.pts.length - a.pts.length)[0];
  const spots = sleeperSpots(track);
  const length = polylineLength(track.pts);
  assert.ok(Math.abs(spots.length - length / TRACK.sleeper.spacing) < length * 0.05 + 2, `${spots.length} sleepers on ${length} m`);
  for (const spot of spots) {
    const near = nearestOnPolyline(track.pts, spot.x, spot.z);
    assert.ok(near.d < 1e-6);
    const [ax, az] = track.pts[near.i], [bx, bz] = track.pts[near.i + 1];
    const k = Math.hypot(bx - ax, bz - az) ? Math.hypot(spot.x - ax, spot.z - az) / Math.hypot(bx - ax, bz - az) : 0;
    assert.ok(Math.abs(spot.y - (track.ys[near.i] + (track.ys[near.i + 1] - track.ys[near.i]) * k)) < 1e-6);
    // at a vertex the nearest segment may be the one before the sleeper's own: a bend of a few degrees
    assert.ok(Math.abs(Math.cos(spot.yaw) * (bz - az) - Math.sin(spot.yaw) * (bx - ax)) < 0.2 * Math.hypot(bx - ax, bz - az) + 1e-9, 'yaw follows the track');
  }
  for (const other of rail.tracks) for (const spot of sleeperSpots(other)) assert.equal(inBuilding(spot.x, spot.z), false);
});

test('a track that starts under a house is drawn from the wall on', () => {
  const portal = rail.tracks.filter((track) => track.hidden.some(Boolean) && !track.hidden.every(Boolean));
  assert.ok(portal.length > 0);
  for (const track of portal) {
    track.pts.forEach(([x, z], i) => assert.equal(track.hidden[i], inBuilding(x, z)));
  }
});

test('two rails run 1.435 m apart, their heads 0.3 m over the seat', () => {
  const track = trackOf(rail.tracks.find((t) => t.kind === 'ground' && cutsOf(t.pts).length > 0 && !t.raised.some(Boolean)).index);
  const strips = railStrips(track);
  assert.ok(strips.indices.length > 0 && strips.indices.length % 3 === 0);
  const head = TRACK.bedLift + TRACK.sleeper.height + TRACK.railHeight;
  assert.ok(Math.abs(head - TLM_RAIL_TOP) < 1e-9, 'the rail head is where the game measures a rail bridge');
  const sides = new Set();
  const overSeat = [];
  for (let v = 0; v < strips.positions.length; v += 3) {
    const [x, y, z] = strips.positions.slice(v, v + 3);
    const near = nearestOnPolyline(track.pts, x, z);
    assert.ok(Math.abs(near.d - TRACK.gauge / 2) <= TRACK.railWidth / 2 + 0.02, `a rail vertex ${near.d} m off the centre line`);
    const [ax, az] = track.pts[near.i], [bx, bz] = track.pts[near.i + 1];
    sides.add(Math.sign((bx - ax) * (z - az) - (bz - az) * (x - ax)));
    // against the track's own seat beside the vertex (the ground under a rail lies a little off it on a cross slope)
    const k = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
    overSeat.push(y - (track.ys[near.i] + (track.ys[near.i + 1] - track.ys[near.i]) * k));
  }
  assert.deepEqual([...sides].sort(), [-1, 1]);
  for (const over of overSeat) assert.ok(over > TRACK.bedLift + TRACK.sleeper.height - 0.02 && over < head + 0.02, `a rail vertex ${over} m over the seat`);
  assert.ok(Math.abs(Math.max(...overSeat) - head) < 0.02, `rail head ${Math.max(...overSeat)} m over the seat`);
});

function triangles(surface) {
  const list = [];
  for (let i = 0; i < surface.indices.length; i += 3) {
    list.push([0, 1, 2].map((k) => { const v = surface.indices[i + k] * 3; return [surface.positions[v], surface.positions[v + 1], surface.positions[v + 2]]; }));
  }
  return list;
}

const areaXZ = ([a, b, c]) => Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])) / 2;

test('the ballast bed is one surface: parallel tracks share it, nothing overlaps, and it lies on the terrain, never under it', () => {
  // the tracks on the field cut, a strip of the field around it
  const near = rail.tracks.filter((track) => cutsOf(track.pts).length > 0);
  const bed = bedSurface(near, ground, terrain.hdr);
  const tris = triangles(bed);
  assert.ok(tris.length > 1000);
  const cell = TRACK.bedCell;
  const perCell = new Map();
  for (const tri of tris) {
    const cx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3, cz = (tri[0][2] + tri[1][2] + tri[2][2]) / 3;
    const key = `${Math.floor((cx - terrain.hdr.x0) / cell)},${Math.floor((cz - terrain.hdr.z0) / cell)}`;
    perCell.set(key, (perCell.get(key) || 0) + areaXZ(tri));
  }
  // #1983: a vertex between two raised tracks sharing a deck may lie as far as the join's own half-width from either of them
  const pad = TRACK.deckJoin / 2 + 0.05;
  for (let v = 0; v < bed.positions.length; v += 3) {
    const [x, y, z] = bed.positions.slice(v, v + 3);
    const close = tracksNear(near, x, z, pad).map((track) => ({ track, n: nearestOnPolyline(track.pts, x, z) }));
    const gap = Math.min(...close.map((hit) => hit.n.d));
    assert.ok(gap <= pad, `bed vertex ${gap} m from a track`);
    // never under the drawn ground (it would show through); level at the seat under a track, on the ground at the bed's edge
    assert.ok(y >= ground(x, z) + TRACK.bedLift - 1e-4, `bed vertex ${y - ground(x, z)} m over the terrain`);
    const raisedNear = close.some(({ track, n }) => n.d <= pad && (track.raised[n.i] || track.raised[n.i + 1]));
    if (!raisedNear && gap >= TRACK.bedHalf - 0.01) assert.ok(Math.abs(y - (ground(x, z) + TRACK.bedLift)) < 0.02, `the bed's edge is ${y - ground(x, z)} m over the terrain`);
    if (!raisedNear) assert.ok(y <= ground(x, z) + TRACK.bedLift + 0.35, `bed vertex ${y - ground(x, z)} m over the terrain`);
  }
  for (const [key, area] of perCell) assert.ok(area <= cell * cell + 1e-6, `cell ${key} is covered ${area} m2: the bed overlaps itself`);

  // two neighbours on the cut less than 2 bed halves apart: the ground between them is ballast
  const length = Math.hypot(FIELD_CUT[1][0] - FIELD_CUT[0][0], FIELD_CUT[1][1] - FIELD_CUT[0][1]);
  const hits = near.flatMap((track) => cutsOf(track.pts)).sort((a, b) => a - b);
  const pair = hits.findIndex((t, i) => i > 0 && (t - hits[i - 1]) * length < 2 * TRACK.bedHalf - 0.3 && (t - hits[i - 1]) * length > 3);
  assert.ok(pair > 0, 'no two neighbouring tracks on the cut');
  const mid = (hits[pair] + hits[pair - 1]) / 2;
  const px = FIELD_CUT[0][0] + (FIELD_CUT[1][0] - FIELD_CUT[0][0]) * mid, pz = FIELD_CUT[0][1] + (FIELD_CUT[1][1] - FIELD_CUT[0][1]) * mid;
  const inside = ([a, b, c]) => {
    const s = (p, q) => (q[0] - p[0]) * (pz - p[2]) - (q[2] - p[2]) * (px - p[0]);
    const d1 = s(a, b), d2 = s(b, c), d3 = s(c, a);
    return (d1 >= 0 && d2 >= 0 && d3 >= 0) || (d1 <= 0 && d2 <= 0 && d3 <= 0);
  };
  assert.equal(tris.filter(inside).length >= 1, true, 'the bed has a gap between two parallel tracks');
});

test('the whole bed: every cell covered once at most', () => {
  const bed = bedSurface(rail.tracks, ground, terrain.hdr);
  const cell = TRACK.bedCell;
  const perCell = new Map();
  let total = 0;
  for (const tri of triangles(bed)) {
    const cx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3, cz = (tri[0][2] + tri[1][2] + tri[2][2]) / 3;
    const key = `${Math.floor((cx - terrain.hdr.x0) / cell)},${Math.floor((cz - terrain.hdr.z0) / cell)}`;
    perCell.set(key, (perCell.get(key) || 0) + areaXZ(tri));
    total += areaXZ(tri);
  }
  for (const [key, area] of perCell) assert.ok(area <= cell * cell + 1e-6, `cell ${key} is covered ${area} m2`);
  const trackMetres = rail.tracks.reduce((sum, track) => sum + polylineLength(track.pts), 0);
  assert.ok(total < trackMetres * 2 * TRACK.bedHalf, `the bed (${total} m2) is smaller than one ribbon per track would be`);
  assert.ok(total > trackMetres * TRACK.bedHalf * 0.5);
});

// #1983: two synthetic, parallel raised tracks `gap` m apart along x (40 m, a sample every TRACK.step), their own seat `yA`/`yB`
// metres up, so the bed-join and slab-join rules can be checked without the fixture's geometry getting in the way.
const ORIGIN = { x0: -100, z0: -100 };

function pair(gap, { raisedA = true, raisedB = true, yA = 25, yB = 25 } = {}) {
  const xs = Array.from({ length: 21 }, (_, i) => i * 2);
  const track = (z, raised, y, index) => ({
    kind: raised ? 'bridge' : 'ground',
    index,
    pts: xs.map((x) => [x, z]),
    ys: xs.map(() => y),
    raised: xs.map(() => raised),
    hidden: xs.map(() => false)
  });
  return [track(0, raisedA, yA, 0), track(gap, raisedB, yB, 1)];
}

// Whether some triangle of `surface` contains (x, z) in the xz plane (a barycentric test, y ignored).
function pointInTriangle(x, z, [a, b, c]) {
  const side = (p, q) => (q[0] - p[0]) * (z - p[2]) - (q[2] - p[2]) * (x - p[0]);
  const d1 = side(a, b), d2 = side(b, c), d3 = side(c, a);
  return (d1 >= -1e-9 && d2 >= -1e-9 && d3 >= -1e-9) || (d1 <= 1e-9 && d2 <= 1e-9 && d3 <= 1e-9);
}

function coveredAt(surface, x, z) {
  return triangles(surface).some((tri) => pointInTriangle(x, z, tri));
}

// The barycentric y of the triangle of `surface` that contains (x, z), or null if none does.
function bedHeightAt(surface, x, z) {
  const tri = triangles(surface).find((t) => pointInTriangle(x, z, t));
  if (!tri) return null;
  const [a, b, c] = tri;
  const denom = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
  const w1 = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / denom;
  const w2 = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / denom;
  return w1 * a[1] + w2 * b[1] + (1 - w1 - w2) * c[1];
}

test('bedSurface_raisedPair5_4m_closesTheGap', () => {
  const bed = bedSurface(pair(5.4), () => 19.6, ORIGIN);
  for (const x of [5, 13, 21, 29]) {
    assert.equal(coveredAt(bed, x, 2.7), true, `hole between the tracks at x ${x}`);
    assert.ok(Math.abs(bedHeightAt(bed, x, 2.7) - (25 + TRACK.bedLift)) < 0.01);
  }
});

test('bedSurface_raisedPair8m_keepsTheGap', () => {
  assert.equal(coveredAt(bedSurface(pair(8), () => 19.6, ORIGIN), 20, 4), false);
});

// A wider gap than the closesTheGap tests above: within TRACK.deckJoin (so a raised pair this far apart still joins, as
// bedSurface_raisedPairOnASlope_interpolatesTheSeat already covers at 5.4 m), but wide enough that the bed's own 2 m grid
// resolves the gap between two tracks neither side widens (unlike 5.4 m, where the grid's corners straddle the gap and miss it).
test('bedSurface_raisedBesideGround_gapStaysOpen', () => {
  assert.equal(coveredAt(bedSurface(pair(6.4, { raisedB: false }), () => 19.6, ORIGIN), 20, 3.2), false);
});

test('bedSurface_groundPair_unchanged', () => {
  assert.equal(coveredAt(bedSurface(pair(6.4, { raisedA: false, raisedB: false }), () => 19.6, ORIGIN), 20, 3.2), false);
});

test('bedSurface_raisedPair_outerEdgeStaysAtBedHalf', () => {
  const bed = bedSurface(pair(5.4), () => 19.6, ORIGIN);
  assert.equal(coveredAt(bed, 20, -(TRACK.bedHalf + 0.3)), false);
  assert.equal(coveredAt(bed, 20, 5.4 + TRACK.bedHalf + 0.3), false);
});

test('bedSurface_raisedPairOnASlope_interpolatesTheSeat', () => {
  const bed = bedSurface(pair(5.4, { yA: 25, yB: 26 }), () => 19.6, ORIGIN);
  assert.ok(Math.abs(bedHeightAt(bed, 20, 2.7) - (25.5 + TRACK.bedLift)) < 0.05);
});

test('bedSurface_threeRaisedTracks_noCellCoveredTwice', () => {
  const [a, b] = pair(5.4);
  const c = { ...b, pts: b.pts.map(([x, z]) => [x, z + 5.4]) };
  const bed = bedSurface([a, b, c], () => 19.6, ORIGIN);
  assert.equal(coveredAt(bed, 20, 2.7), true);
  assert.equal(coveredAt(bed, 20, 8.1), true);
  const perCell = new Map();
  for (const tri of triangles(bed)) {
    const cx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3, cz = (tri[0][2] + tri[1][2] + tri[2][2]) / 3;
    const key = `${Math.floor((cx - ORIGIN.x0) / TRACK.bedCell)},${Math.floor((cz - ORIGIN.z0) / TRACK.bedCell)}`;
    perCell.set(key, (perCell.get(key) || 0) + areaXZ(tri));
  }
  for (const [key, area] of perCell) assert.ok(area <= TRACK.bedCell ** 2 + 1e-6, `cell ${key} covered ${area} m2`);
});

test('a slab carries every raised stretch: under the track, from the seat down', () => {
  const slabs = deckSlabs(rail.tracks);
  assert.ok(slabs.indices.length > 0 && slabs.indices.length % 3 === 0);
  const raised = rail.tracks.filter((track) => track.raised.some(Boolean));
  const pad = TRACK.deckJoin / 2 + 0.05;
  for (let v = 0; v < slabs.positions.length; v += 3) {
    const [x, y, z] = slabs.positions.slice(v, v + 3);
    // under the seat of one of the raised tracks beside it, by the slab's thickness at most (two tracks side by side may ride
    // at different heights: Stadelhofen lies on a slope; #1983: a raised pair up to TRACK.deckJoin apart shares one slab)
    const carried = tracksNear(raised, x, z, pad).some((track) => {
      const near = nearestOnPolyline(track.pts, x, z);
      if (near.d > pad) return false;
      const [ax, az] = track.pts[near.i], [bx, bz] = track.pts[near.i + 1];
      const k = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
      const seat = track.ys[near.i] + (track.ys[near.i + 1] - track.ys[near.i]) * k;
      return y <= seat + 0.05 && y >= seat - TRACK.slab - 0.05;
    });
    assert.ok(carried, `a slab vertex at ${x}, ${y}, ${z} hangs under no raised track`);
  }
});

test('deckSlabs_singleRaisedTrack_isBedHalfBothSides', () => {
  const slabs = deckSlabs([pair(5.4)[0]]);
  const zs = [];
  for (let v = 2; v < slabs.positions.length; v += 3) zs.push(slabs.positions[v]);
  assert.ok(Math.abs(Math.max(...zs) - TRACK.bedHalf) < 1e-3 && Math.abs(Math.min(...zs) + TRACK.bedHalf) < 1e-3);
});

test('deckSlabs_raisedPair5_4m_undersideCoversTheMidline', () => {
  const slabs = deckSlabs(pair(5.4));
  assert.equal(coveredAt(slabs, 20, 2.7), true);
});

test('deckSlabs_raisedPair8m_keepsTheGap', () => {
  assert.equal(coveredAt(deckSlabs(pair(8)), 20, 4), false);
});

// PR#1560: the tracks cost a quarter of the frame rate as four unculled batches. In chunks the renderer culls what is behind
// the camera, and the sleepers are dropped where the haze hides them.
const cellOf = (x, z, size) => `${Math.floor(x / size)},${Math.floor(z / size)}`;

test('chunkSpots: every sleeper is in exactly one chunk, a chunk is one cell, its sphere holds all its sleepers', () => {
  const spots = rail.tracks.flatMap((track) => sleeperSpots(track));
  const chunks = chunkSpots(spots, TRACK.chunk);
  assert.equal(chunks.reduce((sum, chunk) => sum + chunk.spots.length, 0), spots.length);
  assert.equal(new Set(chunks.flatMap((chunk) => chunk.spots)).size, spots.length);
  // 25 km of track lie in about fifty 100 m cells: the field is sixteen tracks wide
  assert.ok(chunks.length > 30 && chunks.length < 200, `${chunks.length} chunks`);
  for (const chunk of chunks) {
    assert.deepEqual([...new Set(chunk.spots.map((spot) => cellOf(spot.x, spot.z, TRACK.chunk)))], [chunk.cell]);
    const [cx, cy, cz] = chunk.centre;
    for (const spot of chunk.spots) {
      // a sleeper reaches half its length from its spot
      assert.ok(Math.hypot(spot.x - cx, spot.y - cy, spot.z - cz) + TRACK.sleeper.length / 2 <= chunk.radius + 1e-6);
    }
    assert.ok(chunk.radius <= TRACK.chunk, `a chunk of radius ${chunk.radius}`);
  }
});

test('chunkSurface: the triangles are the same, sorted by cell, each chunk with its own vertices', () => {
  const strips = { positions: [], indices: [] };
  for (const track of rail.tracks) railStrips(track, strips);
  const chunks = chunkSurface(strips, TRACK.bedChunk);
  assert.ok(chunks.length > 15 && chunks.length < 150, `${chunks.length} chunks`);   // #1590: 19, the drawn network of the tunnel data
  assert.equal(new Set(chunks.map((chunk) => chunk.cell)).size, chunks.length);
  assert.equal(chunks.reduce((sum, chunk) => sum + chunk.indices.length, 0), strips.indices.length);
  const key = (p, i) => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]].join(',');
  const triangle = (surface, t) => [0, 1, 2].map((k) => key(surface.positions, surface.indices[t + k])).join(' ');
  const before = [];
  for (let t = 0; t < strips.indices.length; t += 3) before.push(triangle(strips, t));
  const after = [];
  for (const chunk of chunks) {
    assert.ok(chunk.indices.every((index) => index < chunk.positions.length / 3));
    const cells = new Set();
    for (let t = 0; t < chunk.indices.length; t += 3) {
      after.push(triangle(chunk, t));
      const [a, b, c] = [0, 1, 2].map((k) => chunk.indices[t + k] * 3);
      const p = chunk.positions;
      cells.add(cellOf((p[a] + p[b] + p[c]) / 3, (p[a + 2] + p[b + 2] + p[c + 2]) / 3, TRACK.bedChunk));
    }
    assert.deepEqual([...cells], [chunk.cell]);
  }
  assert.deepEqual(after.sort(), before.sort());
});

test('chunkInReach: sleepers are drawn up to 300 m from the eye, measured to the chunk\'s nearest point', () => {
  assert.equal(TRACK.sleeperReach, 300);
  const chunk = { centre: [0, 400, 0], radius: 60 };
  assert.equal(chunkInReach(chunk, [0, 400, 359], TRACK.sleeperReach), true);
  assert.equal(chunkInReach(chunk, [0, 400, 361], TRACK.sleeperReach), false);
  assert.equal(chunkInReach(chunk, [0, 761, 0], TRACK.sleeperReach), false);   // from the air the height counts
  // from a spot in the HB field only a part of the sleepers is in reach
  const chunks = chunkSpots(rail.tracks.flatMap((track) => sleeperSpots(track)), TRACK.chunk);
  const near = chunks.filter((c) => chunkInReach(c, [-420, ground(-420, -752) + 2, -752], TRACK.sleeperReach));
  const shown = near.reduce((sum, c) => sum + c.spots.length, 0);
  assert.ok(shown > 5000 && shown < 20000, `${shown} sleepers in reach`);
});

test('railHeads: the far version of the rails is their heads alone, a third of the triangles, in the same cells', () => {
  const full = { positions: [], indices: [] };
  const heads = { positions: [], indices: [] };
  for (const track of rail.tracks) {
    railStrips(track, full);
    railHeads(track, heads);
  }
  assert.equal(heads.indices.length * 3, full.indices.length);
  const track = trackOf(rail.tracks.find((t) => t.kind === 'ground' && cutsOf(t.pts).length > 0 && !t.raised.some(Boolean)).index);
  const one = railHeads(track);
  for (let v = 0; v < one.positions.length; v += 3) {
    const [x, y, z] = one.positions.slice(v, v + 3);
    const near = nearestOnPolyline(track.pts, x, z);
    assert.ok(Math.abs(near.d - TRACK.gauge / 2) <= TRACK.railWidth / 2 + 0.02);
    const [ax, az] = track.pts[near.i], [bx, bz] = track.pts[near.i + 1];
    const k = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
    assert.ok(Math.abs(y - (track.ys[near.i] + (track.ys[near.i + 1] - track.ys[near.i]) * k) - TLM_RAIL_TOP) < 0.02);
  }
  const cells = (surface) => chunkSurface(surface, TRACK.chunk).map((chunk) => chunk.cell).sort();
  assert.deepEqual(cells(heads), cells(full));
  assert.ok(TRACK.detailReach >= 100 && TRACK.detailReach < TRACK.sleeperReach);
});

// #1551 Task 8: the rail cut into tiles.
const cut = cutRail(rail, FIXTURE_GRID);
const cutTracks = [...cut.values()].flatMap((tile) => tile.tracks);
const spotKey = (a, b) => a.x - b.x || a.z - b.z;

test('cutRail_sleepersSameAsWhole', () => {
  const whole = rail.tracks.flatMap((track) => sleeperSpots(track)).sort(spotKey);
  const parts = cutTracks.flatMap((track) => sleeperSpots(track)).sort(spotKey);
  assert.ok(whole.length > 1000);
  assert.equal(parts.length, whole.length);
  parts.forEach((spot, i) => {
    for (const key of ['x', 'y', 'z', 'yaw']) assert.ok(Math.abs(spot[key] - whole[i][key]) < 1e-6, `${key} of sleeper ${i}`);
  });
});

test('cutRail_bridgeTracksWhole', () => {
  const bridges = rail.tracks.filter((track) => track.kind === 'bridge');
  assert.equal(bridges.length, 2);
  for (const bridge of bridges) {
    const homes = cutTracks.filter((track) => track.kind === 'bridge' && track.index === bridge.index);
    assert.equal(homes.length, 1);
    assert.deepEqual(homes[0].pts, bridge.pts);
    assert.deepEqual(homes[0].ys, bridge.ys);
  }
});

test('cutRail_metresPreserved', () => {
  const sum = [...cut.values()].reduce((total, tile) => total + tile.stats.drawnMetres, 0);
  assert.ok(Math.abs(sum - rail.stats.drawnMetres) <= 1, `${sum} vs ${rail.stats.drawnMetres}`);
  assert.equal([...cut.values()].reduce((total, tile) => total + tile.stats.bridges, 0), 2);
});

test('cutRail_ysInterpolatedAtCut', () => {
  const reach = TRACK.bedHalf + 1;
  let cuts = 0;
  for (const [id, tile] of cut) {
    const [i, j] = id.split('_').map(Number);
    const box = tileBox(i, j, FIXTURE_GRID);
    for (const track of tile.tracks.filter((t) => t.kind === 'ground')) {
      const whole = rail.tracks.find((t) => t.kind === 'ground' && t.index === track.index);
      for (const k of [0, track.pts.length - 1]) {
        const [x, z] = track.pts[k];
        const onEdge = [x - (box.x0 - reach), box.x1 + reach - x, z - (box.z0 - reach), box.z1 + reach - z].some((d) => Math.abs(d) < 1e-6);
        if (!onEdge) continue;
        const near = nearestOnPolyline(whole.pts, x, z);
        const [ax, az] = whole.pts[near.i], [bx, bz] = whole.pts[near.i + 1];
        const len = Math.hypot(bx - ax, bz - az);
        const f = len ? Math.hypot(x - ax, z - az) / len : 0;
        assert.ok(near.d < 1e-6);
        assert.ok(Math.abs(track.ys[k] - (whole.ys[near.i] + (whole.ys[near.i + 1] - whole.ys[near.i]) * f)) < 1e-6);
        cuts++;
      }
    }
  }
  assert.ok(cuts > 4, `${cuts} cut points checked`);
});

// #1551 Task 15: the rail meshes per tile. three.js is not installed in node: tiny fakes through the `lib` argument.
// Task 20b: the fakes count what three would do in one go -- the vertices computeVertexNormals goes over, the instances an
// InstancedMesh's constructor fills with identity matrices.
const threeWork = { normals: 0, instances: 0 };
class FakeAttribute { constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; this.count = array.length / itemSize; } }
class FakeGeometry {
  constructor() { this.attributes = {}; this.index = null; }
  getAttribute(name) { return this.attributes[name]; }
  setAttribute(name, attribute) { this.attributes[name] = attribute; }
  setIndex(attribute) { this.index = attribute; }
  computeVertexNormals() { threeWork.normals += this.getAttribute('position').count; }
  computeBoundingSphere() { this.boundingSphere = { center: { x: 0, y: 0, z: 0 }, radius: 1 }; }
}
class FakeMesh { constructor(geometry, material) { this.geometry = geometry; this.material = material; this.visible = true; } }
class FakeInstanced extends FakeMesh { constructor(geometry, material, count) { super(geometry, material); this.count = count; threeWork.instances += count; } }
class FakeGroup { constructor() { this.children = []; this.userData = {}; } add(...items) { this.children.push(...items); } }
class FakeMatrix { compose() { return this; } toArray() {} }
class FakeVector { constructor(...v) { this.v = v; } set() { return this; } }
class FakeQuaternion { setFromAxisAngle() { return this; } }
const fakeLib = {
  THREE: {
    Group: FakeGroup, Mesh: FakeMesh, InstancedMesh: FakeInstanced, BufferGeometry: FakeGeometry, BufferAttribute: FakeAttribute,
    InstancedBufferAttribute: FakeAttribute, Matrix4: FakeMatrix, Vector3: FakeVector, Quaternion: FakeQuaternion, Sphere: FakeVector, DoubleSide: 2
  },
  tsl: {}
};
function stubCache() {
  const keys = new Set();
  return { keys, get: (key, layer, make) => { keys.add(`${layer}:${key}`); return { key, layer }; } };
}
const tileBoxOf = (id) => { const [i, j] = id.split('_').map(Number); return tileBox(i, j, FIXTURE_GRID); };
const viewOf = { heightAt: ground };
const buildTileOf = (id, materials = stubCache()) => {
  const [i, j] = id.split('_').map(Number);
  return buildRailTile(cut.get(id), viewOf, materials, j * FIXTURE_GRID.cols + i, tileBoxOf(id), fakeLib);
};
const bedOf = (group) => group.children.filter((mesh) => mesh.name === 'rail-bed');

test('railTile_bedInsideBox', () => {
  let checked = 0;
  for (const id of cut.keys()) {
    const box = tileBoxOf(id);
    for (const mesh of bedOf(buildTileOf(id))) {
      const positions = mesh.geometry.getAttribute('position').array;
      for (let v = 0; v < positions.length; v += 3) {
        assert.ok(positions[v] >= box.x0 - 1e-6 && positions[v] <= box.x1 + 1e-6, `${id}: bed x ${positions[v]}`);
        assert.ok(positions[v + 2] >= box.z0 - 1e-6 && positions[v + 2] <= box.z1 + 1e-6, `${id}: bed z ${positions[v + 2]}`);
        checked++;
      }
      assert.ok(mesh.geometry.getAttribute('tileCell'), 'every tile geometry carries its cell');
    }
  }
  assert.ok(checked > 1000, `${checked} bed vertices checked`);
});

function meshArea(mesh) {
  const positions = mesh.geometry.getAttribute('position').array;
  const indices = mesh.geometry.index.array;
  let area = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => indices[t + k] * 3);
    area += Math.abs((positions[b] - positions[a]) * (positions[c + 2] - positions[a + 2]) - (positions[c] - positions[a]) * (positions[b + 2] - positions[a + 2])) / 2;
  }
  return area;
}

test('railTile_bedUnionCoversWhole', () => {
  const whole = triangles(bedSurface(rail.tracks, ground, terrain.hdr)).reduce((sum, tri) => sum + areaXZ(tri), 0);
  const parts = [...cut.keys()].reduce((sum, id) => sum + bedOf(buildTileOf(id)).reduce((inner, mesh) => inner + meshArea(mesh), 0), 0);
  assert.ok(whole > 5000);
  assert.ok(Math.abs(parts - whole) / whole < 0.01, `${parts} m2 in tiles, ${whole} m2 whole`);
});

test('railTile_materialsFromCache', () => {
  const materials = stubCache();
  const [first, second] = [...cut.keys()];
  buildTileOf(first, materials);
  const after = new Set(materials.keys);
  assert.ok(after.size >= 3);
  for (const key of after) assert.match(key, /^detail:rail\//);
  buildTileOf(second, materials);
  assert.deepEqual([...materials.keys].sort(), [...after].sort());
});

// #1590: the committed tiles were cut before the tunnels were known, so the builder applies the rail rule again to what it
// loads: a track of the tile that runs in a tube is not built, the ones beside it are.
test('railTile_trackInATunnel_isNotBuilt', () => {
  const id = [...cut.keys()].reduce((best, key) => (cut.get(key).tracks.length > cut.get(best).tracks.length ? key : best));
  const tileRail = cut.get(id);
  const track = tileRail.tracks.find((piece) => piece.kind === 'ground');
  const tube = { kind: 'rail', name: 'Prüftunnel', w: 5, portals: [true, true], pts: track.pts.map(([x, z], i) => [x, z, track.ys[i]]) };
  const [i, j] = id.split('_').map(Number);
  const inTunnel = buildRailTile(tileRail, { heightAt: ground, tunnels: createTunnelIndex([tube]) }, stubCache(), j * FIXTURE_GRID.cols + i, tileBoxOf(id), fakeLib);
  const open = buildTileOf(id);
  assert.ok(sleeperSpots(track).length > 0);
  assert.equal(inTunnel.userData.stats.sleepers, open.userData.stats.sleepers - sleeperSpots(track).length);
});

// #1551 Task 20b: the HB track field took 126 ms in one step in the browser (the whole bed meshed and its normals computed at
// once, every rail sorted into chunks at once, 37 000 sleeper instances filled with identity matrices). Now every step does
// bounded work: what the builder reports (zuerich-step-work.js) stays within one step plus the report that crossed it, no single
// report is more than a step, and three never gets more than a step's vertices to do in one call. The work that used to hide in
// the long steps is counted: every rail geometry's normals, every sleeper sorted and composed, the bed's distance tests.
test('railTile_stepsAreBoundedByWork', () => {
  const id = [...cut.keys()].reduce((best, key) => (cut.get(key).tracks.length > cut.get(best).tracks.length ? key : best));
  const [i, j] = id.split('_').map(Number);
  const steps = railTileSteps(cut.get(id), viewOf, stubCache(), j * FIXTURE_GRID.cols + i, tileBoxOf(id), fakeLib);
  const total = {};
  let count = 0;
  let group = null;
  while (!group) {
    resetStepTally();
    threeWork.normals = 0;
    threeWork.instances = 0;
    const step = steps.next();
    const units = JSON.stringify(stepTally.units);
    assert.ok(stepTally.largest <= 1, `${id} step ${count}: one report of ${stepTally.largest} steps (${units})`);
    assert.ok(stepTally.load <= 1 + stepTally.largest, `${id} step ${count}: ${stepTally.load} steps of work (${units})`);
    const three = threeWork.normals + threeWork.instances;
    assert.ok(three <= STEP_WORK.vertex, `${id} step ${count}: three did ${threeWork.normals} normals, ${threeWork.instances} instances`);
    for (const [kind, n] of Object.entries(stepTally.units)) total[kind] = (total[kind] ?? 0) + n;
    count++;
    if (step.done) group = step.value;
  }
  const geometries = group.children.filter((mesh) => !mesh.count && mesh.geometry.index);
  const triangles = geometries.reduce((sum, mesh) => sum + mesh.geometry.index.count / 3, 0);
  assert.ok(triangles > 10000, `${triangles} triangles in the HB field's rail meshes`);
  assert.ok(total.normal >= triangles, `${total.normal} normals counted for ${triangles} triangles`);
  assert.ok(total.sleeper >= 2 * group.userData.stats.sleepers, `${total.sleeper} sleeper units for ${group.userData.stats.sleepers} sleepers`);
  assert.ok(total.segment > 0 && total.cell > 0, 'the bed counts its distance tests and cells');
  assert.ok(count > 20, `${count} steps`);
});

test('railTile_statsAndUserData', () => {
  const id = [...cut.keys()].find((key) => cut.get(key).tracks.length > 3);
  const group = buildTileOf(id);
  const { stats, update, sleepersNear, sleepersShown } = group.userData;
  assert.equal(stats.drawn, cut.get(id).stats.drawn);
  assert.equal(stats.drawnMetres, cut.get(id).stats.drawnMetres);
  assert.ok(stats.sleepers > 0 && stats.draws > 0);
  assert.equal(typeof update, 'function');
  assert.equal(sleepersNear(-1e6, -1e6, 10), 0);
  update({ x: 1e6, y: 0, z: 1e6 });
  assert.equal(sleepersShown(), 0);
});

// fix round 1: rails, rail heads and slabs are drawn on a tile's own stretch only, so the overlap band is not doubled.
function area3D(surface) {
  let sum = 0;
  const p = surface.positions;
  for (let t = 0; t < surface.indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => surface.indices[t + k] * 3);
    const u = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], v = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
    sum += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
  }
  return sum;
}

for (const [name, build] of [['railStrips', railStrips], ['railHeads', railHeads], ['deckSlabs', (track, out) => deckSlabs([track], out)]]) {
  test(`railTile_${name}_tilesAddUpToWhole`, () => {
    const total = (tracks) => tracks.reduce((sum, track) => sum + area3D(build(track, { positions: [], indices: [] })), 0);
    const whole = total(rail.tracks);
    assert.ok(whole > 10);
    // relative: a cut end is square where the whole track has a mitre joint, a few mm2 per cut
    assert.ok(Math.abs(total(cutTracks) - whole) / whole < 1e-5, `${total(cutTracks)} vs ${whole}`);
  });
}

// #1551 Task 25 fix round 1: in the dense Altstetten yards (2_1: 163 tracks, 1_1: 165; 3_1 has single tracks of 3 000+ points, one report of up to 4.6 steps, left as it was) single bed steps took 20-90 ms in the GPU
// browser, with the 24 000 segment tests a step then allowed (each cell's four corners and bisected edges were one report). The
// real tiles' data, no clock: a step's counted work stays within one step plus the report that crossed it, and the bed's distance
// tests are reported in pieces (corners, then each triangle), never a whole cell at once.
for (const id of ['2_1', '1_1']) {
  test(`railTile_denseYard_${id}_stepsAreBoundedByWork`, () => {
    const data = JSON.parse(fs.readFileSync(new URL(`../poc/webgpu-zuerich/data/tiles/${id}.json`, import.meta.url)));
    const [i, j] = id.split('_').map(Number);
    const box = tileBox(i, j, TILE);
    const view = { heightAt: () => 0 };
    const steps = railTileSteps(data.rail, view, stubCache(), j * TILE.cols + i, box, fakeLib);
    let count = 0;
    let segments = 0;
    let mostSegments = 0;
    let railPoints = 0;
    const longest = Math.max(...data.rail.tracks.map((track) => track.pts.length));
    for (let step = null; !step?.done; count++) {
      resetStepTally();
      step = steps.next();
      const units = JSON.stringify(stepTally.units);
      assert.ok(stepTally.largest <= 2, `${id} step ${count}: one report of ${stepTally.largest} steps (${units})`);
      assert.ok(stepTally.load <= 1 + stepTally.largest, `${id} step ${count}: ${stepTally.load} steps of work (${units})`);
      // #1551 Task 25 fix round 3: the rails are laid out RAIL_PIECE points at a time, a step holds the budget plus the piece that crossed it
      const laid = stepTally.units.railPoint ?? 0;
      assert.ok(laid <= STEP_WORK.railPoint + Math.max(RAIL_PIECE, longest / 8), `${id} step ${count}: ${laid} rail points in one step (a step is ${STEP_WORK.railPoint}, a piece ${RAIL_PIECE}, the longest track cut at ${longest / 8})`);
      railPoints += laid;
      const tested = stepTally.units.segment ?? 0;
      segments += tested;
      mostSegments = Math.max(mostSegments, tested);
    }
    assert.ok(data.rail.tracks.length >= 100, `${data.rail.tracks.length} tracks: a dense yard`);
    assert.ok(segments > 4 * STEP_WORK.segment, `${segments} distance tests: the bed is worked on`);
    assert.ok(railPoints > 4 * STEP_WORK.railPoint, `${railPoints} rail points laid out: the rails are worked on`);
    assert.ok(RAIL_PIECE <= STEP_WORK.railPoint, 'a piece fits a step');
    assert.ok(mostSegments <= 2 * STEP_WORK.segment, `${mostSegments} distance tests in one step (a step is ${STEP_WORK.segment})`);
  });
}

// #1784: the sides of the sleepers and rails (the near version) fade out with the distance, gone where a chunk turns to its far
// version (tops only): the swap, a 100 m square at a time, no longer darkens the tracks in front of a flying camera.
test('sideShare_fadesOutBeforeTheChunkSwap', () => {
  assert.equal(sideShare(0), 1);
  assert.equal(sideShare(TRACK.sideFadeFrom), 1);
  assert.equal(sideShare(TRACK.detailReach), 0);
  assert.equal(sideShare(TRACK.detailReach + 50), 0);
  assert.ok(TRACK.sideFadeFrom < TRACK.detailReach);
  let last = 1;
  for (let d = TRACK.sideFadeFrom; d <= TRACK.detailReach; d += 5) {
    assert.ok(sideShare(d) <= last, `${d} m`);
    last = sideShare(d);
  }
  assert.ok(sideShare((TRACK.sideFadeFrom + TRACK.detailReach) / 2) > 0.3 && sideShare((TRACK.sideFadeFrom + TRACK.detailReach) / 2) < 0.7);
});
