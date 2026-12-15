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
          pts[end][3] = round2(Math.max(pts[end][2], ctx.heightAt(...wall[piece[end]])));   // fall to the ground
        }
        cuttings.push({ id: `${road.id}:${side}:${cuttings.length}`, road: road.id, hw, side, pts });
      }
      piece = [];
    };
    for (const k of run) {
      if (sampleSkipped(k, centre, ctx) || sampleDropped(k, road, hw, side, centre, probeAt, wall, ctx)) closePiece();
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