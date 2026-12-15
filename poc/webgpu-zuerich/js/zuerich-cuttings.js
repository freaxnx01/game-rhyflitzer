// PoC Zürich (#1989): the sunken streets -- where a street lies well below the ground beside it, it runs in a cutting
// with retaining walls, not in a trench of soft earth mounds. This module holds the pure rules: `buildCuttings` finds
// the cuttings (a road side whose bank -- the rise from the carriagedge to the probe, the hillside slope beyond taken
// out -- reaches CUTTING.rise, with hysteresis, drops at houses and side streets, and pieces of CUTTING.minLength),
// and `createCuttingIndex` answers them for the terrain, the car and the roads (#1940's own index shape). Pure: no
// three.js, no DOM, so node --test can load it. The cuttings are baked (tools/cuttings.mjs, data/cuttings.json) for the
// reason #1940 bakes its portals: a tile may sample an unloaded neighbour's 20 m coarse heights, so the walls would
// differ between loads.
import { makeGrid, gridAdd, gridAddSegment, gridQuery, offsetPolyline } from '../../../world.js';
import { pointInRing } from './zuerich-geom.js';
import { lineSamples } from './zuerich-tunnels.js';

/** Every constant of the cutting rules, as the spec's table holds them (#1989). */
export const CUTTING = Object.freeze({
  sample: 2,        // m between two samples along the centre line
  probe: 8,         // m past the carriageway edge the top is read at
  far: 16,          // m past the carriageway edge the slope check reads at
  rise: 3,          // m of bank a run starts at
  keep: 1.5,        // m of bank a started run continues down to
  minLength: 12,    // m a piece must span to keep its wall
  kerb: 1.5,        // m from the carriageway edge to the wall line (the pavement)
  smooth: 2,        // samples the floor and the top are averaged over
  houseGap: 0.5,   // m: no wall sample this close to a building footprint, nor inside one
  minWall: 0.3,     // m: a lower wall is not drawn and no collision ring stands behind it
  coping: 0.35,     // m the wall reaches over its top
  copingDepth: 0.4, // m the coping's top face reaches back
  ring: 0.4,       // m thickness of the collision ring behind the wall
  cell: 32          // m: cell size of the index grids
});

/** The road classes that get cuttings; footpaths, cycle paths and tracks stay as they are. */
export const DRIVABLE = new Set([
  'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'service', 'living_street',
  'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link'
]);

const round2 = (v) => Math.round(v * 100) / 100;

const drivableRoad = (road) => DRIVABLE.has(road.cls) && !road.bridge && !road.area
  && Array.isArray(road.pts) && road.pts.length >= 2;

/** The wall line of `cutting`: its centre samples offset by `side * (hw + kerb)`, mitred at bends. */
export function wallPolyline(cutting) {
  return offsetPolyline(cutting.pts.map(([x, z]) => [x, z]), cutting.side * (cutting.hw + CUTTING.kerb));
}

/** The wall point of sample `k`: `[x, z]` on the wall line (the offset polyline of the centre samples). */
export function wallPoint(cutting, k) {
  return wallPolyline(cutting)[k];
}

// The centre-line segments of the drivable roads, each padded by its own reach: a sample whose wall-to-probe stretch
// passes within `hw + kerb` of another road's centre line is dropped, and that road's segment is sure to be found.
function roadSegments(roads, cell) {
  const grid = makeGrid(cell);
  for (const road of roads) {
    const hw = (road.w || 8) / 2;
    for (let i = 1; i < road.pts.length; i++) {
      gridAddSegment(grid, road.pts[i - 1][0], road.pts[i - 1][1], road.pts[i][0], road.pts[i][1],
        hw + CUTTING.probe, { road, ax: road.pts[i - 1][0], az: road.pts[i - 1][1], bx: road.pts[i][0], bz: road.pts[i][1], hw });
    }
  }
  return grid;
}

// The building footprints, each padded by houseGap: a wall point within houseGap of a ring (or inside one) is dropped.
function buildingGrid(buildings, cell) {
  const grid = makeGrid(cell);
  for (const building of buildings) {
    if (!building.ring) continue;
    gridAdd(grid, Math.min(...building.ring.map((p) => p[0])) - CUTTING.houseGap,
      Math.min(...building.ring.map((p) => p[1])) - CUTTING.houseGap,
      Math.max(...building.ring.map((p) => p[0])) + CUTTING.houseGap,
      Math.max(...building.ring.map((p) => p[1])) + CUTTING.houseGap, building);
  }
  return grid;
}

// The distance from (x, z) to the segment (a, b).
function segmentGap(x, z, a, b) {
  const ex = b[0] - a[0];
  const ez = b[1] - a[1];
  const span = ex * ex + ez * ez;
  const u = span === 0 ? 0 : Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / span));
  return Math.hypot(x - a[0] - ex * u, z - a[1] - ez * u);
}

// Whether (x, z) lies inside the ring or within `gap` of its outline.
function nearRing(x, z, ring, gap) {
  if (pointInRing(x, z, ring)) return true;
  for (let k = 0; k < ring.length; k++) {
    if (segmentGap(x, z, ring[k], ring[(k + 1) % ring.length]) <= gap) return true;
  }
  return false;
}

// The distance between the segments (a, b) and (c, d): 0 where they cross.
function segmentsGap(a, b, c, d) {
  return Math.min(segmentGap(a[0], a[1], c, d), segmentGap(b[0], b[1], c, d),
    segmentGap(c[0], c[1], a, b), segmentGap(d[0], d[1], a, b));
}

/**
 * The cuttings of the drivable `roads` over `heightAt`: `[{ id, road, hw, side, pts }]`, one per kept piece of a run,
 * sorted by road, then side, then the first sample's x. `pts` holds `[x, z, floor, top]` per sample, every
 * CUTTING.sample m along the centre line (2 decimals): the floor under the road and the top of the wall, both averaged
 * over ±CUTTING.smooth samples, the first and last sample's top fallen to the ground at its own wall point so the wall
// ends as a slope, not as a block. A sample is dropped -- the wall gets a gap, the piece splits -- where its wall point
 * lies within CUTTING.houseGap of a building footprint, or where the stretch from it out to its probe point passes
 * within `hw + kerb` of another drivable road's centre line (a side street, the other carriageway of a dual carriageway,
 * a junction). `tunnels` (null without tunnel data) skips every sample inside a #1940 tube or a hill portal's ring:
 * the portal's own cutting owns the road there.
 */
export function buildCuttings({ roads = [], buildings = [], heightAt, tunnels = null }) {
  const drivable = roads.filter(drivableRoad);
  const ctx = {
    heightAt, tunnels,
    hillRings: (tunnels?.portals ?? []).filter((portal) => portal.cls === 'hill' && portal.ring).map((p) => p.ring),
    others: roadSegments(drivable, CUTTING.cell),
    houses: buildingGrid(buildings, CUTTING.cell)
  };
  const out = [];
  for (const road of drivable) {
    const hw = (road.w || 8) / 2;
    const samples = lineSamples(road.pts, CUTTING.sample);
    if (samples.length < 2) continue;
    const centre = samples.map(({ x, z }) => [round2(x), round2(z)]);
    for (const side of [1, -1]) {
      out.push(...sideCuttings(road, hw, side, centre, samples, ctx));
    }
  }
  return out.sort((a, b) => (a.road - b.road) || (a.side - b.side) || (a.pts[0][0] - b.pts[0][0]));
}

// One side's cuttings: the bank per sample (the probe's rise less the slope continuing beyond it), the runs it holds,
// and each run's kept pieces as one cutting each.
function sideCuttings(road, hw, side, centre, samples, ctx) {
  const probeAt = (k, reach) => {
    const { ux, uz } = samples[k];
    const [x, z] = centre[k];
    return [x - uz * side * reach, z + ux * side * reach];   // the left normal of travel, signed by the side
  };
  const bank = centre.map((_, k) => {
    const floor = ctx.heightAt(...centre[k]);
    const top = ctx.heightAt(...probeAt(k, hw + CUTTING.probe));
    const far = ctx.heightAt(...probeAt(k, hw + CUTTING.far));
    return (top - floor) - Math.max(0, far - top);   // a plain hillside keeps rising past the probe: no bank
  });
  const wall = offsetPolyline(centre, side * (hw + CUTTING.kerb));
  const cuttings = [];
  for (const run of runsOf(bank)) {
    const floor = (k) => meanOf(run, k, (at) => ctx.heightAt(...centre[at]));
    const top = (k) => meanOf(run, k, (at) => ctx.heightAt(...probeAt(at, hw + CUTTING.probe)));
    let piece = [];
    const closePiece = () => {
      if ((piece.length - 1) * CUTTING.sample >= CUTTING.minLength) {
        const pts = piece.map((k) => [centre[k][0], centre[k][1], round2(floor(k)), round2(top(k))]);
        for (const end of [0, pts.length - 1]) {
          const ground = ctx.heightAt(...wall[piece[end]]);
          // the wall falls to the ground at its end, so it ends as a slope, not as a block
          pts[end][3] = Number.isFinite(ground) ? round2(Math.max(pts[end][2], ground)) : pts[end][3];
        }
        cuttings.push({ id: `${road.id}:${side}:${cuttings.length}`, road: road.id, hw, side, pts });
      }
      piece = [];
    };
    for (const k of run) {
      // a sample whose probe leaves the tile grid reads NaN: no bank, no floor -- it splits the piece like a tube sample
      if (!Number.isFinite(bank[k]) || sampleSkipped(k, centre, ctx) || sampleDropped(k, road, hw, side, centre, probeAt, wall, ctx)) closePiece();
      else piece.push(k);
    }
    closePiece();
  }
  return cuttings;
}

// The runs of the bank: a run starts where it reaches CUTTING.rise and ends where it falls under CUTTING.keep, as the
// indices of the samples it spans (inclusive).
function runsOf(bank) {
  const runs = [];
  let start = -1;
  for (let k = 0; k < bank.length; k++) {
    if (start < 0) {
      if (bank[k] >= CUTTING.rise) start = k;
    } else if (bank[k] < CUTTING.keep) {
      runs.push(range(start, k - 1));
      start = -1;
    }
  }
  if (start >= 0) runs.push(range(start, bank.length - 1));
  return runs;
}

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, k) => from + k);

// The mean of `read` over the ±CUTTING.smooth samples around k, the window clipped at the run's ends.
function meanOf(run, k, read) {
  let sum = 0;
  let count = 0;
  for (const at of run) {
    if (at < k - CUTTING.smooth || at > k + CUTTING.smooth) continue;
    sum += read(at);
    count++;
  }
  return sum / count;
}

// #1940's own cuttings keep the road: every sample inside a tube or a hill portal's ring is skipped.
function sampleSkipped(k, centre, ctx) {
  if (ctx.tunnels) {
    if (ctx.tunnels.at?.(centre[k][0], centre[k][1])) return true;
    for (const ring of ctx.hillRings) if (pointInRing(centre[k][0], centre[k][1], ring)) return true;
  }
  return false;
}

// Whether the sample's wall point stands at a house, or its wall-to-probe stretch passes another road's centre line
// closely enough that a wall would cut a side street off or stand in the other carriageway.
function sampleDropped(k, road, hw, side, centre, probeAt, wall, ctx) {
  const [wx, wz] = wall[k];
  for (const house of gridQuery(ctx.houses, wx, wz, 0)) {
    if (nearRing(wx, wz, house.ring, CUTTING.houseGap)) return true;
  }
  const [px, pz] = probeAt(k, hw + CUTTING.probe);
  for (const segment of gridQuery(ctx.others, wx, wz, 0)) {
    if (segment.road === road) continue;
    if (segmentsGap([wx, wz], [px, pz], [segment.ax, segment.az], [segment.bx, segment.bz]) <= segment.hw + CUTTING.kerb) {
      return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------- the index over the baked cuttings

// The corridor shapes go into a grid of their own, finer than the index's other grids: a shape is filed under every cell
// its box (grown by SHAPE_PAD) touches, and `shapesAt` answers the cell's array as it is, so the terrain's per-triangle
// question allocates nothing. Cell and pad together say "up to about 12 m from the ring is near it" -- fine enough that
// a point well past the probe (the (50, 30) of the tests) shares a cell with no shape.
const SHAPE_CELL = 8;
const SHAPE_PAD = 4;
const SHAPE_SPAN = 1e6;    // a cell (i, j) of the shape index as one number: i * SHAPE_SPAN + j
const NO_SHAPES = Object.freeze([]);

const shapeKey = (x, z) => Math.floor(x / SHAPE_CELL) * SHAPE_SPAN + Math.floor(z / SHAPE_CELL);

// The box of a set of plan points: [x0, z0, x1, z1].
const boxOf = (points) => {
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (const [x, z] of points) {
    x0 = Math.min(x0, x);
    z0 = Math.min(z0, z);
    x1 = Math.max(x1, x);
    z1 = Math.max(z1, z);
  }
  return [x0, z0, x1, z1];
};

// One prepared step of a cutting: the corridor between its two centre samples, from the far carriageway edge (lat -hw)
// to the wall line (lat hw + kerb), with the floor and the top at both ends and the wall, far and ring points.
function prepareSteps(cutting) {
  const centre = cutting.pts.map(([x, z]) => [x, z]);
  const wall = wallPolyline(cutting);
  const far = offsetPolyline(centre, -cutting.side * cutting.hw);
  const ringOuter = offsetPolyline(centre, cutting.side * (cutting.hw + CUTTING.kerb + CUTTING.ring));
  const steps = [];
  for (let k = 0; k + 1 < centre.length; k++) {
    const len = Math.hypot(centre[k + 1][0] - centre[k][0], centre[k + 1][1] - centre[k][1]);
    if (len === 0) continue;
    steps.push({
      cutting, k, hw: cutting.hw, side: cutting.side,
      ax: centre[k][0], az: centre[k][1], bx: centre[k + 1][0], bz: centre[k + 1][1],
      ux: (centre[k + 1][0] - centre[k][0]) / len, uz: (centre[k + 1][1] - centre[k][1]) / len,
      floorA: cutting.pts[k][2], floorB: cutting.pts[k + 1][2],
      topA: cutting.pts[k][3], topB: cutting.pts[k + 1][3],
      wallA: wall[k], wallB: wall[k + 1], farA: far[k], farB: far[k + 1],
      ringA: ringOuter[k], ringB: ringOuter[k + 1],
      // the wall stands wherever the step reaches CUTTING.minWall at one of its ends
      wallHeight: Math.max(cutting.pts[k][3] - cutting.pts[k][2], cutting.pts[k + 1][3] - cutting.pts[k + 1][2])
    });
  }
  return steps;
}

// The corridor of one step, as the two convex triangles #1940's splitTriangle cuts the terrain along.
function corridorShapes(step) {
  return [
    { ring: [step.farA, step.wallA, step.wallB], drops: () => true },
    { ring: [step.farA, step.wallB, step.farB], drops: () => true }
  ];
}

// A shape filed under every cell its box, grown by SHAPE_PAD, touches (the terrain asks at a triangle's centroid, up to
// that far around it).
function addShapeCells(cells, shape) {
  const [x0, z0, x1, z1] = boxOf(shape.ring);
  for (let i = Math.floor((x0 - SHAPE_PAD) / SHAPE_CELL); i <= Math.floor((x1 + SHAPE_PAD) / SHAPE_CELL); i++) {
    for (let j = Math.floor((z0 - SHAPE_PAD) / SHAPE_CELL); j <= Math.floor((z1 + SHAPE_PAD) / SHAPE_CELL); j++) {
      const key = i * SHAPE_SPAN + j;
      const here = cells.get(key);
      if (here) here.push(shape);
      else cells.set(key, [shape]);
    }
  }
}

/**
 * The cuttings as the terrain, the car and the roads ask them (#1989), the same shape of index as #1940's tunnels:
 * - `cuttings` the given array, as built
 * - `shapesAt(x, z)` the corridor triangles around the point, each `{ ring, drops(x, z, y) }`; both sides of a trench
 *   simply both drop
 * - `floorAt(x, z)` the interpolated floor inside a corridor, the nearest centre line winning, else null
 * - `liftAt(x, z, y)` `max(y, top)` in the band from one grid cell inside the wall out to the probe, else `y`: lifted
 *   grid points make the cut piece behind the wall flat at the top instead of sagging into the cutting
 * - `groundAt(x, z, heightAt)` the floor inside a corridor, else `max(heightAt, top)` on the bench behind the wall out
 *   to the probe, else null
 * - `wallsNear(x, z, r, y)` the collision rings, CUTTING.ring thick, behind each wall step at least CUTTING.minWall high
 *   (while `y` lies in the wall's window)
 * - `inBox(box)` the sample steps `{ cutting, k }` whose midpoint lies in the box, for the meshes: two adjacent boxes
 *   draw every wall step exactly once between them
 */
export function createCuttingIndex(given = []) {
  const cuttings = given;
  const steps = [];
  const shapeCells = new Map();
  const segGrid = makeGrid(CUTTING.cell);
  const wallGrid = makeGrid(CUTTING.cell);
  for (const cutting of cuttings) {
    for (const step of prepareSteps(cutting)) {
      steps.push(step);
      // every query band (the corridor, the lift, the bench) lies within hw + probe of the centre segment
      gridAddSegment(segGrid, step.ax, step.az, step.bx, step.bz, step.hw + CUTTING.probe + SHAPE_PAD, step);
      if (step.wallHeight >= CUTTING.minWall) {
        gridAdd(wallGrid, ...boxOf([step.wallA, step.wallB, step.ringA, step.ringB]), step);
      }
      for (const shape of corridorShapes(step)) addShapeCells(shapeCells, shape);
    }
  }

  // The steps whose segment the point falls between, with `u` along it (unclamped: the corridor ends with its step) and
  // `lat`, the signed distance from the centre line, positive towards the step's wall. One direct cell read, no Set.
  function hitsAt(x, z) {
    const out = [];
    const cell = segGrid.m.get(`${Math.floor(x / CUTTING.cell)},${Math.floor(z / CUTTING.cell)}`);
    if (!cell) return out;
    for (const step of cell) {
      const ex = step.bx - step.ax;
      const ez = step.bz - step.az;
      const u = ((x - step.ax) * ex + (z - step.az) * ez) / (ex * ex + ez * ez);
      if (u < -1e-9 || u > 1 + 1e-9) continue;
      const dx = x - step.ax - ex * u;
      const dz = z - step.az - ez * u;
      out.push({ step, u, lat: step.side * (-step.uz * dx + step.ux * dz), gap: Math.hypot(dx, dz) });
    }
    return out;
  }

  const at = (hit) => hit.step.floorA + (hit.step.floorB - hit.step.floorA) * hit.u;
  const topAt = (hit) => hit.step.topA + (hit.step.topB - hit.step.topA) * hit.u;
  const nearest = (hits) => hits.reduce((best, hit) => (best === null || hit.gap < best.gap ? hit : best), null);
  // the corridor reaches from the far carriageway edge to the wall line; the bench lies behind the wall out to the probe
  const inCorridor = (hit) => hit.lat >= -hit.step.hw - 1e-9 && hit.lat <= hit.step.hw + CUTTING.kerb + 1e-9;
  const inBench = (hit) => hit.lat > hit.step.hw + CUTTING.kerb && hit.lat <= hit.step.hw + CUTTING.probe + 1e-9;

  function floorAt(x, z) {
    const hit = nearest(hitsAt(x, z).filter(inCorridor));
    return hit === null ? null : at(hit);
  }

  function liftAt(x, z, y) {
    let top = -Infinity;
    for (const hit of hitsAt(x, z)) {
      if (hit.lat < hit.step.hw + CUTTING.kerb - 4 - 1e-9 || hit.lat > hit.step.hw + CUTTING.probe + 1e-9) continue;
      top = Math.max(top, topAt(hit));
    }
    return top === -Infinity ? y : Math.max(y, top);
  }

  function groundAt(x, z, heightAt) {
    const floor = floorAt(x, z);
    if (floor !== null) return floor;
    const hit = nearest(hitsAt(x, z).filter(inBench));
    return hit === null ? null : Math.max(heightAt(x, z), topAt(hit));
  }

  function wallsNear(x, z, r, y = null) {
    const out = [];
    for (const step of gridQuery(wallGrid, x, z, r)) {
      const floor = Math.min(step.floorA, step.floorB);
      const top = Math.max(step.topA, step.topB) + CUTTING.coping;
      if (y !== null && (y < floor - 1.5 || y >= top + 1)) continue;
      out.push([step.wallA, step.wallB, step.ringB, step.ringA]);
    }
    return out;
  }

  function inBox(box) {
    const out = [];
    for (const step of steps) {
      const x = (step.ax + step.bx) / 2;
      const z = (step.az + step.bz) / 2;
      if (x < box.x0 || x > box.x1 || z < box.z0 || z > box.z1) continue;
      out.push({ cutting: step.cutting, k: step.k });
    }
    return out;
  }

  return {
    cuttings,
    shapesAt: (x, z) => shapeCells.get(shapeKey(x, z)) ?? NO_SHAPES,
    floorAt,
    liftAt,
    groundAt,
    wallsNear,
    inBox
  };
}