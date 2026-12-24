// PoC Zürich (#1877): the ground under the streets. A road ribbon is lifted vertex by vertex onto the ground, so where the 4 m
// height grid carries a hillside's slope straight through the street the drawn ground banks up across the carriageway and clips
// the car (#1864 rolled the body, the terrain still wins). Here the grid points near every drivable ground road are set to the
// road's seat -- the ground along its centre line, smoothed -- so the ground across the carriageway is level, with a bank rising
// from the strip's edges back into the hill: baked into data/road-bed.json by tools/road-bed.mjs and written into a tile's
// heights when it is loaded (gradeTile), after the rail bed, so the drawn ground, the ribbons, the car and the patrol all read
// the same heights. Baked, not computed at runtime, for the same reason as the rail bed (#2503): a grid point on a tile edge
// answers to the roads of both tiles, and the neighbour may not be loaded. Bridges, areas and undrivable classes keep the
// ground they stand on (a deck is not the terrain), streets that own a cutting keep theirs (the walls handle those, #1989), and
// so does any point the rail bed already owns or a near-surface tube's corridor. Pure: no three.js, no DOM.
import { UNDRIVABLE, densified } from './zuerich-geom.js';
import { DRIVABLE, tubeOwnsGround } from './zuerich-cuttings.js';
import { eachPointNear } from './zuerich-rail-bed.js';

export const ROAD_BED = Object.freeze({
  hold: 4,          // m beyond half the carriageway's width the strip runs (one grid step, so every triangle under the
                    // ribbon has all three corners on the strip); added to half the road's width per road
  slope: 1,         // m per m the bank climbs or descends from the strip's edge back into the ground as it is
  reach: 14,        // m from the centre line the ground is moved at most
  smooth: 3,        // samples either side the seat is averaged over
  sample: 2,       // m between the centre line samples
  maxMove: 3,      // m one point may move by; more and the road is left alone and named (a retaining wall is a cutting's job)
  least: 0.02       // m: a point moved by less is left out
});

/** The road ids the last roadBedPoints call left alone because a point would have moved more than ROAD_BED.maxMove. */
export const roadBedSkipped = new Set();

const round2 = (value) => Math.round(value * 100) / 100 + 0;

// The seat of one road: the ground along its centre line, sampled every ROAD_BED.sample m and averaged over ROAD_BED.smooth
// samples either side (the ends clipped into the window), so the strip does not follow every grid knuckle. NaN where no sample
// of the window knows the ground.
function seatsOf(road, heightAt) {
  const line = densified(road.pts, ROAD_BED.sample);
  const raw = line.map(([x, z]) => heightAt(x, z));
  const seats = raw.map((_, i) => {
    let sum = 0;
    let count = 0;
    for (let d = -ROAD_BED.smooth; d <= ROAD_BED.smooth; d++) {
      const at = raw[Math.min(raw.length - 1, Math.max(0, i + d))];
      if (Number.isFinite(at)) {
        sum += at;
        count++;
      }
    }
    return count > 0 ? sum / count : NaN;
  });
  return { line, seats };
}

// The height the ground takes at `distance` from the centre line whose seat is `seat`: the seat within the strip, then a bank
// of ROAD_BED.slope m per m out to the ground as it is -- lowered on the hill side, raised on the valley side, never past it.
function terraceAt(seat, ground, distance, hold) {
  const beyond = Math.max(0, distance - hold);
  if (ground > seat) return Math.min(ground, seat + ROAD_BED.slope * beyond);
  return Math.max(ground, seat - ROAD_BED.slope * beyond);
}

/**
 * The grid points of the `lattice` ({ x0, z0, step }) the road bed moves, as `[x, z, y]` sorted by z, then x. `roads` are the
 * tiles' roads, `heightAt` the ground as the page loads it (the portals' batter and the rail bed included). A grid point
 * within `hold` (half the road's width + ROAD_BED.hold) of the nearest road's centre line takes that road's seat; beyond it the
 * ground follows a bank of ROAD_BED.slope out to what it was, within ROAD_BED.reach. The centre line keeps its height, so the
 * ribbons and the car's ground do not jump. A point that would move by more than ROAD_BED.maxMove skips its whole road, which
 * `roadBedSkipped` then names. `cuttingRoads` (road ids, data/cuttings.json) keep their ground, and so do points a `tunnels`
 * index (zuerich-tunnels.js) owns the ground of, points of `railBed` (data/rail-bed.json, [x, z, y]) and anything undrivable,
 * a bridge or an area.
 */
export function roadBedPoints(roads, heightAt, lattice, { cuttingRoads = new Set(), tunnels = null, railBed = [] } = {}) {
  roadBedSkipped.clear();
  const railOwned = new Set(railBed.map(([x, z]) => `${x},${z}`));
  const claim = new Map();   // `${i},${j}` -> { distance, x, z, y, move } of the nearest road so far
  for (const road of roads) {
    if (road.bridge || road.area || !DRIVABLE.has(road.cls) || cuttingRoads.has(road.id)
      || (road.pts?.length ?? 0) < 2) continue;
    const { line, seats } = seatsOf(road, heightAt);
    const hold = Math.max(road.w || 4, 2.5) / 2 + ROAD_BED.hold;
    const mine = new Map();   // this road's nearest point per lattice point, and the most it would move one
    let worst = 0;
    for (let k = 1; k < line.length; k++) {
      eachPointNear({ pts: line, ys: seats }, k, ROAD_BED.reach, lattice, (i, j, distance, seat) => {
        const key = `${i},${j}`;
        const found = mine.get(key);
        if (found && found.distance <= distance) return;
        const [x, z] = [lattice.x0 + i * lattice.step, lattice.z0 + j * lattice.step];
        if (railOwned.has(`${x},${z}`)) return;
        const ground = heightAt(x, z);
        if (!Number.isFinite(ground) || !Number.isFinite(seat)) return;
        if (tubeOwnsGround(tunnels, x, z, seat)) return;
        const y = terraceAt(seat, ground, distance, hold);
        const move = Math.abs(y - ground);
        mine.set(key, { distance, x, z, y, move });
        worst = Math.max(worst, move);
      });
    }
    if (worst > ROAD_BED.maxMove) {
      roadBedSkipped.add(road.id);
      continue;
    }
    for (const [key, point] of mine) {
      const found = claim.get(key);
      if (!found || point.distance < found.distance) claim.set(key, point);
    }
  }
  const points = [];
  for (const { x, z, y, move } of claim.values()) {
    if (move >= ROAD_BED.least) points.push([x, z, round2(y)]);
  }
  return points.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}
