// PoC Zürich (#2773): the street underpasses. swissTLM3D files a street that dives under a square or a railway as "Unterfuehrung",
// not as a tunnel, so the page had no floor there: its ramps climbed back up to the square. The axes with their floor heights are
// data/underpass-axes.json (pipeline/tunnels_tlm.py --underpasses); here the ones the page can hold are turned into what it
// already draws -- a road tube under the ground that stays (`tunnel.underpass`, zuerich-tunnels.js), an open portal at each mouth
// and the ramps as street cuttings (zuerich-cuttings.js) whose floor falls to the mouth. An underpass is taken where
//   - a street the car drives ends at both of its mouths and leads on out of them,
//   - the ground covers its whole length by UNDERPASS.keep,
//   - no house stands over it (#2834: a house's collision ring knows no height, so the car stood still at the mouth), and
//   - the ramps come up to the ground.
// Every other one is named with its reason (`left`). The 4 m height grid smears a ramp's edge into the square beside it, so the
// grid points around the ramps and over the mouths are raised to the level behind them (the nearest portal's `batter`).
// Baked into data/underpasses.json (tools/underpasses.mjs) for the same reason as the portals. Pure: no three.js, no DOM.
import { pointInRing } from './zuerich-geom.js';
import { UNDERPASS, prepareTube, floorAlong, placeAlong, mouthOf, lineSamples } from './zuerich-tunnels.js';
import { PORTAL, buildPortals, toLocal } from './zuerich-portals.js';
import { gradedHeightAt } from './zuerich-portal-batter.js';
import { CUTTING, createCuttingIndex, kerbAt, wallPoint } from './zuerich-cuttings.js';
import { isDrivable } from './zuerich-patrol-route.js';
import { makeGrid, gridAdd, gridQuery } from '../../../world.js';

export const RAMP = Object.freeze({
  meet: 6,          // m between a mouth and the end of the street that leads into it
  along: 0.7,       // cos from which that street counts as leading out of the mouth
  onward: 0.8,      // cos from which the next way carries the ramp on
  node: 0.6,        // m two ways' ends may lie apart and still meet
  sample: CUTTING.sample,
  near: 14,         // m from the mouth within which the grid mixes the square into the ramp: a straight fall down to the floor
  steepest: 0.14,   // m per m that fall may have
  longest: 160,     // m a ramp may run
  between: 3,       // m past the wall line within which the other ramp of a twin leaves no room for a wall
  twin: 0.3,        // m over the ramp's floor under which a street beside it lies on the ramp's own level
  low: 0.8,         // m of bank from which a wall that ends in the street runs down to it
  runOut: 3,        // samples over which it does
  level: 0.35,      // m of bank under which the ramp has come up
  bench: Object.freeze([4, 6, 8]),   // m past the wall line the ground behind it is read at (its highest: a ramp's smear only lowers it)
  inner: 1.2,       // m the wall may stand inside the carriageway's edge where a house or a street up on the bench needs it
  clear: 0.15,      // m between the wall and what stands behind it
  smear: 4.5,       // m past the wall line, and out of a mouth, the grid points are raised to the bench
  probe: 5          // m into the tube the ground over it is read at for that
});

const round2 = (value) => Math.round(value * 100) / 100 + 0;
const gapOf = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const directionOf = (a, b) => { const length = gapOf(a, b) || 1; return [(b[0] - a[0]) / length, (b[1] - a[1]) / length]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const halfWidth = (road) => Math.max(road.w || 4, 2.5) / 2;

const isStreet = (road) => isDrivable(road) && !road.bridge && !road.area && (road.pts?.length ?? 0) >= 2;

// A street's points from one of its ends on.
const fromEnd = (road, end) => (end === 0 ? road.pts : [...road.pts].reverse());

/** The way that starts within `reach` of `at` and leads off towards `out`, as { road, pts }: the nearest, else the straightest. */
function wayFrom(streets, at, out, reach, cos, used = new Set()) {
  let best = null;
  for (const road of streets) {
    if (used.has(road)) continue;
    for (const end of [0, 1]) {
      const pts = fromEnd(road, end);
      const gap = gapOf(pts[0], at);
      if (gap > reach) continue;
      const turn = dot(directionOf(pts[0], pts[1]), out);
      if (turn < cos) continue;
      if (!best || gap < best.gap - 0.1 || (Math.abs(gap - best.gap) <= 0.1 && turn > best.turn)) best = { road, pts, gap, turn };
    }
  }
  return best;
}

// The axis moved sideways so that its ends lie on the streets' lines: TLM draws the Bahnhofquai's carriageways up to 3.5 m inside
// their ramps. The shift runs out linearly from one mouth to the other; the floor heights stay TLM's.
function ontoStreets(axis, ways) {
  const tube = prepareTube(axis);
  const total = tube.lengths[tube.lengths.length - 1];
  const shifts = [0, 1].map((end) => {
    const mouth = mouthOf(tube, end);
    const [px, pz] = [-mouth.uz, mouth.ux];
    const lateral = (ways[end].pts[0][0] - mouth.x) * px + (ways[end].pts[0][1] - mouth.z) * pz;
    return [px * lateral, pz * lateral];
  });
  return axis.pts.map(([x, z, y], k) => {
    const u = tube.lengths[k] / total;
    return [round2(x + shifts[0][0] * (1 - u) + shifts[1][0] * u), round2(z + shifts[0][1] * (1 - u) + shifts[1][1] * u), y];
  });
}

// The lowest ground over a tube's floor along its whole length, a metre behind each mouth to a metre before the other one.
function coverOf(tube, heightAt) {
  const total = tube.lengths[tube.lengths.length - 1];
  let cover = Infinity;
  for (let s = 1; s <= total - 1; s += 1) {
    const { x, z, ux, uz } = placeAlong(tube, s);
    for (const lat of [-tube.hw, 0, tube.hw]) cover = Math.min(cover, heightAt(x - uz * lat, z + ux * lat) - floorAlong(tube, s));
  }
  return cover;
}

// The grid points over a mouth raised to the ground RAMP.probe m into the tube: within RAMP.smear of the mouth line, either way.
function lidPoints(tube, heightAt, lattice, put) {
  const total = tube.lengths[tube.lengths.length - 1];
  for (const end of [0, 1]) {
    const mouth = mouthOf(tube, end);
    const inner = placeAlong(tube, end === 0 ? Math.min(RAMP.probe, total / 2) : Math.max(total - RAMP.probe, total / 2));
    const level = heightAt(inner.x, inner.z);
    const reach = tube.hw + CUTTING.kerb + RAMP.smear;
    eachLatticePoint(lattice, mouth.x, mouth.z, reach + RAMP.smear, (x, z) => {
      const [dx, dz] = [x - mouth.x, z - mouth.z];
      const along = dx * mouth.ux + dz * mouth.uz;
      const across = Math.abs(dx * -mouth.uz + dz * mouth.ux);
      if (along >= -RAMP.smear && along <= RAMP.smear && across <= reach) put(x, z, level);
    });
  }
}

function eachLatticePoint({ x0, z0, step }, x, z, reach, visit) {
  for (let j = Math.ceil((z - reach - z0) / step); j <= Math.floor((z + reach - z0) / step); j++) {
    for (let i = Math.ceil((x - reach - x0) / step); i <= Math.floor((x + reach - x0) / step); i++) visit(x0 + i * step, z0 + j * step);
  }
}

// The ramp's line out of a mouth: the street that leads into it and the ways that carry it on, `{ pts, roads }`, at most
// RAMP.longest m long.
function rampLine(streets, mouth, way) {
  const start = [mouth.x, mouth.z];
  const out = [mouth.ux, mouth.uz];
  const pts = [start, ...way.pts.filter((p) => (p[0] - start[0]) * out[0] + (p[1] - start[1]) * out[1] > 1)];
  const roads = [way.road];
  const used = new Set(roads);
  const length = () => pts.slice(1).reduce((sum, p, k) => sum + gapOf(pts[k], p), 0);
  while (pts.length >= 2 && length() < RAMP.longest) {
    const next = wayFrom(streets, pts[pts.length - 1], directionOf(pts[pts.length - 2], pts[pts.length - 1]), RAMP.node, RAMP.onward, used);
    if (!next) break;
    used.add(next.road);
    roads.push(next.road);
    pts.push(...next.pts.slice(1));
  }
  return { pts, roads };
}

// The baked street cutting (data/cuttings.json) that already walls this side of the ramp at a sample: its floor and top there, or null.
function bakedAt(baked, { x, z, ux, uz }, side) {
  for (const { cutting, k } of baked.near(x, z)) {
    const [a, b] = [cutting.pts[k], cutting.pts[k + 1]];
    const [ex, ez] = directionOf(a, b);
    const along = ((x - a[0]) * ex + (z - a[1]) * ez) / (gapOf(a, b) || 1);
    const lat = Math.abs((x - a[0]) * -ez + (z - a[1]) * ex);
    if (along < 0 || along > 1 || lat > 1.5) continue;
    if ((-ez * cutting.side) * (-uz * side) + (ex * cutting.side) * (ux * side) < 0.7) continue;
    return { id: cutting.id, floor: a[2] + (b[2] - a[2]) * along, top: a[3] + (b[3] - a[3]) * along, cutting };
  }
  return null;
}

function bakedIndex(cuttings) {
  const grid = makeGrid(16);
  for (const { cutting, k } of createCuttingIndex(cuttings).steps) {
    const [a, b] = [cutting.pts[k], cutting.pts[k + 1]];
    gridAdd(grid, Math.min(a[0], b[0]) - 2, Math.min(a[1], b[1]) - 2, Math.max(a[0], b[0]) + 2, Math.max(a[1], b[1]) + 2, { cutting, k });
  }
  return { near: (x, z) => gridQuery(grid, x, z, 0) };
}

const smoothed = (values) => values.map((_, k) => {
  const window = values.slice(Math.max(0, k - CUTTING.smooth), k + CUTTING.smooth + 1);
  return window.reduce((sum, value) => sum + value, 0) / window.length;
});

// The floor along a ramp: a straight line from the tube's floor to the ground (or a baked cutting's floor) at RAMP.near, and
// past it the ground on the street's line, never over that fall carried on at its steepest.
function rampFloors(samples, mouthFloor, heightAt, taken) {
  const ground = smoothed(samples.map(({ x, z }) => heightAt(x, z)));
  const own = ground.map((y, k) => taken[k] ?? y);
  const firstTaken = taken.findIndex((floor) => floor !== null);
  const near = Math.min(samples.length - 1, firstTaken > 0 ? firstTaken : Math.round(RAMP.near / RAMP.sample));
  const fall = Math.max(-RAMP.steepest, Math.min(RAMP.steepest, (own[near] - mouthFloor) / (near * RAMP.sample)));
  return own.map((y, k) => {
    if (taken[k] !== null) return y;
    if (k <= near) return Math.min(mouthFloor + fall * k * RAMP.sample, k === near ? y : Infinity);
    return Math.min(y, mouthFloor + fall * near * RAMP.sample + RAMP.steepest * (k - near) * RAMP.sample);
  });
}

// How far from the ramp's line its wall may stand on a side: the back of the pavement, nearer where a house or a street up on the
// bench stands in it: { foot, twin }. `twin`: the other carriageway's ramp lies there, on the same level -- no wall stands between the
// two and the strip between them is paved, half by each. Null where another street at the ramp's own level lies there.
function wallAt(context, sample, floor, hw, side, own) {
  const wanted = hw + CUTTING.kerb;
  const at = (lat) => [sample.x - sample.uz * side * lat, sample.z + sample.ux * side * lat];
  let foot = null;
  for (let lat = hw - RAMP.inner; lat <= wanted + RAMP.between + 1e-9; lat += 0.1) {
    const [x, z] = at(lat);
    const other = context.streetAt(x, z, own);
    if (other && context.mouthStreets.has(other.road.id)) return { foot: Math.min(wanted, (Math.max(hw, lat) + hw) / 2), twin: true };
    if (foot !== null) continue;
    if (lat > wanted + RAMP.clear) foot = wanted;
    else if (context.inHouse(x, z)) foot = Math.max(hw - RAMP.inner, lat - RAMP.clear);
    else if (other) foot = context.heightAt(...other.at) - floor < RAMP.twin ? NaN : Math.max(hw - RAMP.inner, lat - RAMP.clear);
  }
  return Number.isNaN(foot) ? null : { foot, twin: false };
}

// The ground behind a ramp's wall line at a sample: the highest of the bench's readings.
const benchAt = (context, sample, side, foot) => Math.max(...RAMP.bench.map((more) =>
  context.heightAt(sample.x - sample.uz * side * (foot + more), sample.z + sample.ux * side * (foot + more))));

// One side of a ramp, a row per sample: { x, z, floor, top, wall, baked } -- `wall` how far from the line it stands (null where none
// does), `baked` the street cutting that walls the sample already, `twin` where the other ramp lies on that side.
function rowsOf(context, samples, floors, hw, side, own) {
  return clearOfCorners(samples.map((sample, k) => {
    const baked = bakedAt(context.baked, sample, side);
    const at = baked ? null : wallAt(context, sample, floors[k], hw, side, own);
    const twin = at?.twin === true;
    const top = twin ? floors[k] - CUTTING.coping : Math.max(floors[k], benchAt(context, sample, side, at?.foot ?? hw + CUTTING.kerb));
    return { x: sample.x, z: sample.z, floor: floors[k], top, wall: at?.foot ?? null, baked, twin };
  }));
}

// The wall between two samples runs straight: past the mouth each takes the nearest line of itself and its neighbours, or it cut
// off the corner of the house one of them stands clear of.
const clearOfCorners = (rows) => rows.map((row, k) => {
  if (k === 0 || row.wall === null || row.twin) return row;
  const beside = [rows[k - 1], rows[k + 1]].filter((other) => other && other.wall !== null && !other.twin);
  return { ...row, wall: Math.min(row.wall, ...beside.map((other) => other.wall)) };
});

// Where the ramp ends: the first sample past RAMP.near at which a side has no bank left (the street has come up, or runs on along a
// slope), or neither side has a wall of the ramp's own any more; before RAMP.near only a baked street cutting that carries on ends
// it, and not beside a twin (#2834): the strip between the two ramps is paved that far, or the grid's smeared ground stands between them. -1 where it never does.
function endOf(sides) {
  const near = RAMP.near / RAMP.sample;
  const level = (row, k) => k > near && !row.baked && !row.twin && row.wall !== null && row.top - row.floor < RAMP.level;
  const open = (row) => row.baked || row.twin || row.wall === null;
  return sides[0].findIndex((_, k) => sides.some((rows) => level(rows[k], k))
    || (sides.every((rows) => open(rows[k])) && (k > near || (sides.some((rows) => rows[k].baked) && !sides.some((rows) => rows[k].twin)))));
}

// The end of a wall that has come up to the street, run down over RAMP.runOut samples until its coping lies on the street.
function runOut(line) {
  const last = line.length - 1;
  for (let k = Math.max(1, last - RAMP.runOut + 1); k <= last; k++) {
    const row = line[k];
    if (row.twin) continue;
    const left = (last - k) / RAMP.runOut;
    line[k] = { ...row, top: Math.min(row.top, row.floor - CUTTING.coping + (row.top - row.floor + CUTTING.coping) * left) };
  }
}

// The runs of one side's rows that have a wall of their own, as cuttings of the ramp; where a baked cutting stands next to a run the
// run takes its end sample over, so wall and floor run on.
function wallsOf({ rows, side, hw, roads }) {
  const runs = [];
  let run = null;
  rows.forEach((row, k) => {
    if (row.wall === null) { run = null; return; }
    if (!run) runs.push(run = { line: [], from: k });
    run.line.push(row);
    run.to = k;
  });
  // #2837: the joint is the baked wall's own end, on its own line: a joint at the next sample, a kerb's width out, left up to 2 m between the two
  // walls open, a pit behind the ramp's (the Bändlistrasse)
  const joint = (row, before) => {
    const { cutting } = row.baked;
    const last = cutting.pts.length - 1;
    const k = gapOf(cutting.pts[0], [before.x, before.z]) < gapOf(cutting.pts[last], [before.x, before.z]) ? 0 : last;
    const [x, z, floor, top] = cutting.pts[k];
    return { ...row, x, z, floor, top, wall: cutting.hw + kerbAt(cutting, k) };
  };
  // the wall keeps its own line up to a hand's breadth before the joint and steps over square there, clear of the house it passes
  const before = (row, end) => {
    const u = 1 - RAMP.clear / (Math.hypot(end.x - row.x, end.z - row.z) || 1);
    const mix = (key) => row[key] + (end[key] - row[key]) * u;
    return { ...row, x: mix('x'), z: mix('z'), floor: mix('floor'), top: mix('top') };
  };
  const stepOver = (row, end) => (Math.abs(row.wall - end.wall) < 0.05 ? [] : [before(row, end)]);   // a wall that keeps its line needs no step
  const last = (line) => line[line.length - 1];
  for (const { line, from, to } of runs) {
    if (rows[to + 1]?.baked) { const end = joint(rows[to + 1], rows[to]); line.push(...stepOver(last(line), end), end); }
    if (rows[from - 1]?.baked) { const end = joint(rows[from - 1], rows[from]); line.unshift(end, ...stepOver(line[0], end)); }
  }
  for (const { line, to } of runs) if (!rows[to + 1]?.baked && rows[to].top - rows[to].floor < RAMP.low) runOut(line);
  return runs.filter(({ line }) => line.length >= 2 && line.some((row) => row.twin || row.top - row.floor >= CUTTING.minWall))
    .map(({ line, from }) => ({
      road: roads[0].id, roads: roads.map((road) => road.id), hw, side,
      pts: line.map((row) => [round2(row.x), round2(row.z), round2(row.floor), round2(row.top)]),
      kerbs: line.map((row) => round2(row.wall - hw)),
      fars: line.map((row) => round2(row.far)),
      ramp: true,
      mouth: from === 0,
      free: [false, false]
    }));
}

/** The walls of the ramp out of one mouth of `tube`, or `{ left: reason }`. */
function rampOf(context, tube, end, way) {
  const mouth = mouthOf(tube, end);
  const { pts, roads } = rampLine(context.streets, mouth, way);
  if (pts.length < 2) return { left: NO_RAMP };
  const samples = lineSamples(pts, RAMP.sample);
  const hw = halfWidth(way.road);
  const own = new Set(roads.map((road) => road.id));
  const taken = samples.map((sample) => (bakedAt(context.baked, sample, 1) ?? bakedAt(context.baked, sample, -1))?.floor ?? null);
  const floors = rampFloors(samples, mouth.floor, context.heightAt, taken);
  const sides = [1, -1].map((side) => rowsOf(context, samples, floors, hw, side, own));
  // a side's corridor ends at the other side's wall where that stands inside the carriageway
  const facing = (row) => (row.wall === null ? hw : Math.min(hw, row.wall));
  sides[0].forEach((row, k) => {
    const other = sides[1][k];
    [row.far, other.far] = [facing(other), facing(row)];
  });
  const last = endOf(sides);
  if (last < 1) return { left: NO_RAMP };
  const step = Math.max(...floors.slice(1, last + 1).map((floor, k) => Math.abs(floor - floors[k])));
  if (step > RAMP.sample * RAMP.steepest + 0.05) return { left: `${NO_FALL} (${round2(step)} m in ${RAMP.sample} m)` };
  const inner = placeAlong(tube, end === 0 ? RAMP.probe : tube.lengths[tube.lengths.length - 1] - RAMP.probe);
  const mouthTop = context.heightAt(inner.x, inner.z);
  const used = roads.filter((road, k) => k === 0 || samples.slice(0, last + 1).some((s) => gapOf([s.x, s.z], road.pts[0]) <= RAMP.sample
    || gapOf([s.x, s.z], road.pts[road.pts.length - 1]) <= RAMP.sample));
  const continues = sides.flatMap((rows) => rows.slice(0, last + 2).filter((row) => row.baked).map((row) => row.baked.id));
  return { continues, walls: sides.flatMap((rows, k) => {
    const line = rows.slice(0, last + 1 + (rows[last + 1]?.baked ? 1 : 0));
    if (!line[0].twin) line[0] = { ...line[0], top: Math.max(line[0].top, mouthTop) };
    return wallsOf({ rows: line, side: k === 0 ? 1 : -1, hw, roads: used });
  }) };
}

// The grid points behind a ramp's walls, up to RAMP.smear past them, raised to the bench.
function benchPoints(cuttings, lattice, inCorridor, put) {
  for (const { cutting, k } of createCuttingIndex(cuttings).steps) {
    const [a, b] = [cutting.pts[k], cutting.pts[k + 1]];
    const [ex, ez] = directionOf(a, b);
    const length = gapOf(a, b);
    if (length < RAMP.sample / 2) continue;
    eachLatticePoint(lattice, a[0], a[1], cutting.hw + CUTTING.kerb + RAMP.smear + length, (x, z) => {
      const along = (x - a[0]) * ex + (z - a[1]) * ez;
      if (along < 0 || along > length || inCorridor(x, z)) return;
      const lat = cutting.side * ((x - a[0]) * -ez + (z - a[1]) * ex);
      const foot = cutting.hw + cutting.kerbs[k];
      if (cutting.pts[k][3] - cutting.pts[k][2] < CUTTING.minWall) return;
      if (lat > foot && lat <= foot + RAMP.smear) put(x, z, a[3] + (b[3] - a[3]) * (along / length));
    });
  }
}

function contextOf({ roads, buildings, heightAt, cuttings }) {
  const streets = roads.filter(isStreet);
  const houses = makeGrid(32);
  for (const { ring } of buildings) {
    if (!ring || ring.length < 3) continue;
    const [xs, zs] = [ring.map((p) => p[0]), ring.map((p) => p[1])];
    gridAdd(houses, Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), ring);
  }
  const ways = makeGrid(32);
  for (const road of streets) {
    for (let i = 1; i < road.pts.length; i++) {
      const [a, b] = [road.pts[i - 1], road.pts[i]];
      const hw = halfWidth(road);
      gridAdd(ways, Math.min(a[0], b[0]) - hw, Math.min(a[1], b[1]) - hw, Math.max(a[0], b[0]) + hw, Math.max(a[1], b[1]) + hw, { road, a, b, hw });
    }
  }
  const streetAt = (x, z, own) => {
    for (const { road, a, b, hw } of gridQuery(ways, x, z, 0)) {
      if (own.has(road.id)) continue;
      const length = gapOf(a, b);
      const [ex, ez] = directionOf(a, b);
      const along = Math.max(0, Math.min(length, (x - a[0]) * ex + (z - a[1]) * ez));
      const at = [a[0] + ex * along, a[1] + ez * along];
      if (gapOf(at, [x, z]) <= hw) return { road, at };
    }
    return null;
  };
  return { streets, streetAt, heightAt, baked: bakedIndex(cuttings),
    inHouse: (x, z) => [...gridQuery(houses, x, z, 0)].some((ring) => pointInRing(x, z, ring)) };
}

const NO_STREET = 'no street the car drives leads into both mouths';
const NO_COVER = 'the ground does not cover it';
const TOO_CLOSE = 'another street\'s underpass on another level has its mouth right beside it';
const NO_FALL = 'the street cutting baked at its mouth has its floor over the underpass\'s';
const HOUSE_OVER = 'a house stands over it, and the car stops at a house\'s wall at any height';
const NO_RAMP = 'a ramp does not come up to the ground';

/** #2834: whether a reason of `left` lies in the floor of the street cutting at the mouth, which can be baked with the ramp in it (underpassRamps). */
export const isRampReason = (reason) => reason.startsWith(NO_FALL);

// The street that leads out of each mouth of an axis, or null.
function waysOf(axis, streets) {
  const tube = prepareTube(axis);
  return [0, 1].map((end) => {
    const mouth = mouthOf(tube, end);
    return axis.portals[end] === true ? wayFrom(streets, [mouth.x, mouth.z], [mouth.ux, mouth.uz], RAMP.meet, RAMP.along) : null;
  });
}

// Whether another street's underpass on another level has its mouth where this one's portal wall and ramp would stand.
function besideAnother(axis, axes) {
  const mouths = (one) => [one.pts[0], one.pts[one.pts.length - 1]];
  return axes.some((other) => other !== axis && mouths(axis).some((a) => mouths(other).some((b) =>
    gapOf(a, b) < (axis.w + other.w) / 2 + 2 * PORTAL.close && Math.abs(a[2] - b[2]) > 1)));
}

// One axis as `{ tunnel, ramps }`, or `{ left: reason }`.
function takeUp(axis, id, context, raisedBy) {
  const ways = waysOf(axis, context.streets);
  if (!ways[0] || !ways[1]) return { left: NO_STREET };
  if (besideAnother(axis, context.driven)) return { left: TOO_CLOSE };
  const tunnel = { ...axis, id, underpass: true, w: round2(Math.max(...ways.map((way) => 2 * halfWidth(way.road)))), pts: ontoStreets(axis, ways) };
  const tube = prepareTube(tunnel);
  if (lineSamples(tunnel.pts, 1).some(({ x, z }) => context.inHouse(x, z))) return { left: HOUSE_OVER };
  const { heightAt, points } = raisedBy((put) => lidPoints(tube, context.heightAt, context.lattice, put));
  const cover = coverOf(tube, heightAt);
  if (!(cover >= UNDERPASS.keep)) return { left: `${NO_COVER} (${round2(cover)} m)` };
  const ramps = [0, 1].map((end) => rampOf(context, tube, end, ways[end]));
  const left = ramps.find((ramp) => ramp.left);
  if (left) return left;
  return { tunnel, ramps, points };
}

/**
 * #2834: the ramps of the `axes` as the street cuttings have to know them, one per mouth a street the car drives leads out of: `{ axis, roads,
 * pts: [[x, z, floor], ...], top }`. `pts` runs from the mouth down to RAMP.near, straight from the tube's floor to the ground, `top` is the
 * ground over the tube. The 4 m grid smears the square over a mouth into the ramp, so a cutting that read its floor there lay up to 1.4 m over
 * the tube's floor and the underpass was left out (the Tunnelstrasse's).
 */
export function underpassRamps({ axes, roads, buildings = [], heightAt }) {
  const { streets } = contextOf({ roads, buildings, heightAt, cuttings: [] });
  return axes.flatMap((axis) => {
    const ways = waysOf(axis, streets);
    if (!ways[0] || !ways[1]) return [];
    const tube = prepareTube({ ...axis, pts: ontoStreets(axis, ways) });
    return ways.flatMap((way, end) => {
      const mouth = mouthOf(tube, end);
      const line = rampLine(streets, mouth, way);
      if (line.pts.length < 2) return [];
      const samples = lineSamples(line.pts, RAMP.sample);
      const floors = rampFloors(samples, mouth.floor, heightAt, samples.map(() => null));
      const near = Math.min(samples.length - 1, Math.round(RAMP.near / RAMP.sample));
      const inner = placeAlong(tube, end === 0 ? RAMP.probe : tube.lengths[tube.lengths.length - 1] - RAMP.probe);
      return [{ axis: axis.id, roads: line.roads.map((road) => road.id), top: round2(heightAt(inner.x, inner.z)),
        pts: samples.slice(0, near + 1).map(({ x, z }, k) => [round2(x), round2(z), round2(floors[k])]) }];
    });
  });
}

/**
 * #2837: an underpass's portal with its openings no wider than the ramp between its walls. A wall that stands inside the carriageway's edge
 * (RAMP.inner) left the rest of the opening beside it, a dark triangle over the falling bank behind the wall. `outer` keeps the span the
 * closing wall had, so it reaches as far as before.
 */
function betweenItsWalls(portal, walls) {
  const lats = walls.filter(({ mouth, pts: [[x, z, floor, top]] }) => mouth && top - floor >= CUTTING.minWall && gapOf([x, z], portal.origin) < 2 * RAMP.near)
    .map((wall) => toLocal(portal, ...wallPoint(wall, 0))).filter(({ d }) => Math.abs(d) < RAMP.meet).map(({ lat }) => lat);
  const within = ([lo, hi], [from, to]) => {
    const cut = lats.filter((lat) => lat > from && lat < to);
    return [Math.max(lo, ...cut.filter((lat) => lat < (from + to) / 2)), Math.min(hi, ...cut.filter((lat) => lat > (from + to) / 2))].map(round2);
  };
  const openings = portal.openings.map((opening) => within(opening, opening));
  const outer = [portal.openings[0][0], portal.openings[portal.openings.length - 1][1]];
  return openings.flat().every((lat, k) => lat === portal.openings.flat()[k]) ? portal : { ...portal, openings, outer };
}

/**
 * The street underpasses of the frame: `{ tunnels, portals, cuttings, continues, left }`. `axes` are data/underpass-axes.json's rows,
 * `roads` the tiles' roads as whole ways, `buildings` their footprints, `heightAt` the ground as it is (the portals' batter
 * included) on `lattice` ({ x0, z0, step }), `cuttings` the baked street cuttings (their walls and floors are kept), `firstTunnel` and
 * `firstPortal` the ids that follow the frame's own. `continues` names the baked cuttings that carry a ramp on. A portal's `batter` holds the grid points raised around the ramps, `[x, z, y]`.
 */
export function buildUnderpasses({ axes, roads, buildings = [], heightAt, lattice, cuttings = [], firstTunnel = 0, firstPortal = 0 }) {
  const context = { ...contextOf({ roads, buildings, heightAt, cuttings }), lattice };
  const driven = axes.map((axis) => ({ axis, ways: waysOf(axis, context.streets) })).filter(({ ways }) => ways[0] && ways[1]);
  context.driven = driven.map(({ axis }) => axis);
  context.mouthStreets = new Set(driven.flatMap(({ ways }) => ways).map((way) => way.road.id));
  const raised = new Map();
  const collect = (into) => (x, z, y) => {
    const key = `${x},${z}`;
    if (y - heightAt(x, z) >= 0.05 && !(into.get(key)?.[2] >= y)) into.set(key, [x, z, round2(y)]);
  };
  const raisedBy = (fill) => {
    const points = new Map();
    fill(collect(points));
    return { points, heightAt: gradedHeightAt(heightAt, lattice, [...points.values()]) };
  };
  const [tunnels, left, walls] = [[], [], []];
  const continues = new Set();
  for (const axis of axes) {
    const taken = takeUp(axis, firstTunnel + tunnels.length, context, raisedBy);
    if (taken.left) {
      const [x, z] = axis.pts[Math.floor(axis.pts.length / 2)];
      left.push({ axis: axis.id, name: axis.name, cls: axis.cls, at: [x, z], reason: taken.left });
      continue;
    }
    tunnels.push(taken.tunnel);
    for (const [key, point] of taken.points) if (!(raised.get(key)?.[2] >= point[2])) raised.set(key, point);
    for (const id of taken.ramps.flatMap((ramp) => ramp.continues)) continues.add(id);
    taken.ramps.forEach((ramp, end) => ramp.walls.forEach((cutting, k) => walls.push({ id: `u${taken.tunnel.id}:${end}:${k}`, ...cutting })));
  }
  const corridors = createCuttingIndex([...cuttings, ...walls]);
  benchPoints(walls, lattice, (x, z) => corridors.floorAt(x, z) !== null, collect(raised));
  const ground = [...raised.values()].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const portals = buildPortals(tunnels, gradedHeightAt(heightAt, lattice, ground))
    .map((portal) => ({ ...portal, id: firstPortal + portal.id, underpass: true, batter: [] }));
  for (const point of ground) {
    portals.reduce((best, portal) => (gapOf(portal.origin, point) < gapOf(best.origin, point) ? portal : best)).batter.push(point);
  }
  return { tunnels, portals: portals.map((portal) => betweenItsWalls(portal, walls)), cuttings: walls, continues: [...continues], left };
}
