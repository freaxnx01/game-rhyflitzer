// PoC Zürich (#1877): the ground under a street's carriageway. The 4 m height grid carries a hillside's slope straight
// through a street, so the car's corners clip the drawn ground where the terrain banks up at the road edge. Here the grid
// points across the carriageway are held at the road's seat -- the ground along its centre line, smoothed -- with a bank
// rising from the strip's edges: baked into data/road-bed.json by tools/road-bed.mjs and written into a tile's heights
// when it is loaded (gradeTile), after the rail bed, so the drawn ground, the ribbons and the patrol read the same heights.
// Baked, not computed at runtime, for the same reason as the rail bed: a grid point on a tile edge answers to the roads of
// both tiles, and the neighbour may not be loaded. Pure: no three.js, no DOM.
import { UNDRIVABLE, densified } from './zuerich-geom.js';
import { tubeOwnsGround } from './zuerich-cuttings.js';
import { eachPointNear } from './zuerich-rail-bed.js';

export const ROAD_BED = Object.freeze({
  hold: 4,         // m past the half width the ground is held at the seat: one grid step, so every triangle under the
                    // ribbon has all three corners on the strip
  slope: 1,         // m per m the bank rises beyond the strip, cut down on the high side, filled up on the low one
  reach: 14,       // m from the centre line the ground is graded at most
  smooth: 3,       // samples either side the seat is averaged over
  sample: 2,       // m between the samples along the centre line
  maxMove: 3,      // m a strip point may move before the road is left alone and named -- a retaining wall is a cutting's job
  least: 0.02      // m a point moves at least before it is baked
});

// The roads the last roadBedPoints call left alone because a strip point would have moved more than ROAD_BED.maxMove.
export let roadBedSkipped = [];

const round2 = (value) => Math.round(value * 100) / 100 + 0;
const halfWidth = (road) => Math.max(road.w || 4, 2.5) / 2;

// `values` averaged over +/- ROAD_BED.smooth neighbours, the ends clipped to the first and the last sample.
function smoothed(values) {
  return values.map((_, k) => {
    let sum = 0;
    let count = 0;
    for (let d = -ROAD_BED.smooth; d <= ROAD_BED.smooth; d++) {
      const value = values[Math.min(values.length - 1, Math.max(0, k + d))];
      if (Number.isFinite(value)) {
        sum += value;
        count++;
      }
    }
    return count === 0 ? NaN : sum / count;
  });
}

// A road's centre line sampled every ROAD_BED.sample m, with its seat (the smoothed ground) as `ys`.
function sampledRoad(road, heightAt) {
  const line = { pts: densified(road.pts, ROAD_BED.sample), ys: [] };
  line.ys = smoothed(line.pts.map(([x, z]) => heightAt(x, z)));
  return line;
}

/**
 * The grid points of the `lattice` ({ x0, z0, step }) the road bed grades, as `[x, z, y]`, sorted by z, then x. `roads` are
 * the tiles' roads, `heightAt` the ground as the page loads it (the portals' batter included, no rail or road bed). Every
 * drivable ground road holds the points within `half width + ROAD_BED.hold` of its centre line at its seat, with a bank of
 * ROAD_BED.slope beyond, out to ROAD_BED.reach; the nearest road wins a point. A bridge, an area and an undrivable class
 * are left alone, and so is a road that owns a cutting (`cuttingRoads`, its ids) or whose sample lies over a near-surface
 * tube (`tunnels`, a tunnel index -- the road belongs to the tube there). A point the rail bed (`railBed`, data/rail-bed.json)
 * already owns is not touched. A road whose strip would move the ground by more than ROAD_BED.maxMove is skipped whole and
 * named in `roadBedSkipped`; a point past the strip that would is left as it is. A point that moves less than ROAD_BED.least
 * is left out.
 */
export function roadBedPoints(roads, heightAt, lattice, { cuttingRoads = new Set(), tunnels = null, railBed = [] } = {}) {
  const railOwned = new Set(railBed.map(([x, z]) =>
    `${Math.round((x - lattice.x0) / lattice.step)},${Math.round((z - lattice.z0) / lattice.step)}`));
  const claims = new Map();   // `i,j` -> { i, j, distance, seat, hold, road }
  for (const road of roads) {
    if (road.bridge || road.area || UNDRIVABLE.has(road.cls) || cuttingRoads.has(road.id) || (road.pts?.length ?? 0) < 2) continue;
    const line = sampledRoad(road, heightAt);
    const overTheTube = line.pts.map(([x, z], k) => tubeOwnsGround(tunnels, x, z, heightAt(x, z)));
    const hold = halfWidth(road) + ROAD_BED.hold;
    for (let k = 1; k < line.pts.length; k++) {
      if (overTheTube[k - 1] || overTheTube[k]) continue;
      eachPointNear(line, k, ROAD_BED.reach, lattice, (i, j, distance, seat) => {
        const key = `${i},${j}`;
        const claim = claims.get(key);
        if (!claim || distance < claim.distance) claims.set(key, { i, j, distance, seat, hold, road });
      });
    }
  }
  const byRoad = new Map();
  for (const claim of claims.values()) {
    if (railOwned.has(`${claim.i},${claim.j}`)) continue;
    const [x, z] = [lattice.x0 + claim.i * lattice.step, lattice.z0 + claim.j * lattice.step];
    const ground = heightAt(x, z);
    if (!Number.isFinite(ground) || !Number.isFinite(claim.seat)) continue;
    (byRoad.get(claim.road) ?? byRoad.set(claim.road, []).get(claim.road)).push({ x, z, ground, ...claim });
  }
  const points = [];
  const skipped = [];
  for (const [road, owned] of byRoad) {
    const graded = owned.map((claim) => {
      const bank = Math.max(0, claim.distance - claim.hold) * ROAD_BED.slope;
      return { ...claim, y: claim.seat + Math.max(-bank, Math.min(bank, claim.ground - claim.seat)) };
    });
    // the strip itself must be level: a road whose ground there moves more than maxMove is a cutting's job, not the bed's
    if (graded.some(({ distance, hold, y, ground }) => distance <= hold && Math.abs(y - ground) > ROAD_BED.maxMove)) {
      skipped.push(road.id);
      continue;
    }
    for (const { x, z, y, ground } of graded) {
      if (Math.abs(y - ground) > ROAD_BED.maxMove) continue;   // past the strip: left as it is, reported by no one
      if (Math.abs(y - ground) > ROAD_BED.least) points.push([x, z, round2(y)]);
    }
  }
  roadBedSkipped = skipped;
  return points.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}
