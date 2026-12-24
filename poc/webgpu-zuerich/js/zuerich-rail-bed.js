// PoC Zürich (#2503): the ground under the rail tracks. A track's seat is the raw terrain smoothed along the track, so where the 4 m
// height grid climbs beside it (a hillside, a cutting the grid is too coarse for, a tunnel mouth) the drawn ground stands over the
// sleepers and rails. Here the grid points beside such a stretch are lowered to a level strip at the seat with a bank rising from its
// edges: baked into data/rail-bed.json by tools/rail-bed.mjs and written into a tile's heights when it is loaded (gradeTile), after
// the portals' batter, so the drawn ground, the ballast and the patrol read the same heights. Baked, not computed at runtime: a grid
// point on a tile edge answers to the tracks of both tiles, and the neighbour may not be loaded. Pure: no three.js, no DOM.
import { TRACK } from './zuerich-rail.js';
import { KEEP, prepareTube } from './zuerich-tunnels.js';

export const RAIL_BED = Object.freeze({
  half: 3,           // m either side of a centre line the ground is held at the seat
  slope: 1,          // m per m the bank rises beyond that
  reach: 11,         // m from a centre line the ground is lowered at most
  sink: 0.05,        // m under the seat the strip lies
  hotCentre: 0.1,    // m of ground over the seat at the centre line from which a stretch is treated
  hotSleeper: 0.2,   // m of it at a sleeper end
  pad: 8,            // m along the track before and after such a sample the treatment runs on
  support: 2,        // m under the seat of any track the ground within supportHalf of it is never lowered past
  supportHalf: 3,    // m
  tubeSide: 6,       // m beside a tube's edge a grid point still belongs to a triangle over it (a 4 m cell's diagonal)
  roadStep: 2,       // m between the samples along a street whose grid cells are left alone
  least: 0.02        // m: a point lowered by less is left out
});

const SLEEPER_HALF = TRACK.sleeper.length / 2;
const NOT_A_STREET = new Set(['footway', 'steps', 'path', 'cycleway']);
const round2 = (value) => Math.round(value * 100) / 100 + 0;

/**
 * How far `ground(x, z)` stands over the seat of a track's sample `i`: `{ centre, sleeper }` in m, at the centre line and at the
 * higher of the two sleeper ends. Null where the ground is not known (`ground` gives null or NaN).
 */
export function groundOverSeat(track, i, ground) {
  const [x, z] = track.pts[i];
  const [ax, az] = track.pts[Math.max(0, i - 1)];
  const [bx, bz] = track.pts[Math.min(track.pts.length - 1, i + 1)];
  const length = Math.hypot(bx - ax, bz - az) || 1;
  const nx = (-(bz - az) / length) * SLEEPER_HALF;
  const nz = ((bx - ax) / length) * SLEEPER_HALF;
  const heights = [ground(x, z), ground(x + nx, z + nz), ground(x - nx, z - nz)];
  if (!heights.every(Number.isFinite)) return null;
  return { centre: heights[0] - track.ys[i], sleeper: Math.max(heights[1], heights[2]) - track.ys[i] };
}

// Per segment (i - 1, i) of the track, whether it lies within RAIL_BED.pad of a sample the ground stands over.
function treatedSegments(track, ground) {
  const arcs = [0];
  for (let i = 1; i < track.pts.length; i++) {
    arcs.push(arcs[i - 1] + Math.hypot(track.pts[i][0] - track.pts[i - 1][0], track.pts[i][1] - track.pts[i - 1][1]));
  }
  const hot = arcs.filter((_, i) => {
    const over = track.hidden[i] ? null : groundOverSeat(track, i, ground);
    return over !== null && (over.centre > RAIL_BED.hotCentre || over.sleeper > RAIL_BED.hotSleeper);
  });
  return arcs.map((arc, i) => i > 0 && hot.some((at) => at >= arcs[i - 1] - RAIL_BED.pad && at <= arc + RAIL_BED.pad));
}

// Calls visit(i, j, distance, y) for every lattice point within `reach` of the segment (k - 1, k) of `line` (a track or a tube,
// { pts, ys }): `y` is the line's height at its nearest point. #1877: exported for the road bed, which grades the same lattice.
export function eachPointNear(line, k, reach, lattice, visit) {
  const [ax, az] = line.pts[k - 1];
  const [bx, bz] = line.pts[k];
  const [dx, dz] = [bx - ax, bz - az];
  const span = dx * dx + dz * dz;
  const first = (lo, origin) => Math.ceil((lo - reach - origin) / lattice.step);
  const last = (hi, origin) => Math.floor((hi + reach - origin) / lattice.step);
  for (let j = first(Math.min(az, bz), lattice.z0); j <= last(Math.max(az, bz), lattice.z0); j++) {
    for (let i = first(Math.min(ax, bx), lattice.x0); i <= last(Math.max(ax, bx), lattice.x0); i++) {
      const [px, pz] = [lattice.x0 + i * lattice.step - ax, lattice.z0 + j * lattice.step - az];
      const u = span === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + pz * dz) / span));
      const distance = Math.hypot(px - dx * u, pz - dz * u);
      if (distance <= reach) visit(i, j, distance, line.ys[k - 1] + (line.ys[k] - line.ys[k - 1]) * u);
    }
  }
}

// Per lattice point (as `i,j`) over a rail tube, the height under which the page cuts the ground away there (KEEP.rail over the floor).
function hillLimits(tunnels, lattice) {
  const limits = new Map();
  for (const tunnel of tunnels) {
    if (tunnel.kind !== 'rail' || !tunnel.pts || tunnel.pts.length < 2) continue;
    const tube = prepareTube(tunnel);
    for (let k = 1; k < tube.line.length; k++) {
      eachPointNear({ pts: tube.line, ys: tube.ys }, k, tube.hw + RAIL_BED.tubeSide, lattice, (i, j, _, floor) => {
        const key = `${i},${j}`;
        limits.set(key, Math.max(limits.get(key) ?? -Infinity, floor + KEEP.rail));
      });
    }
  }
  return limits;
}

// The lattice points (as `i,j`) of every cell a street's ribbon touches: lowering one would dent the street.
function streetPoints(roads, lattice) {
  const points = new Set();
  const addCell = (x, z) => {
    const i = Math.floor((x - lattice.x0) / lattice.step);
    const j = Math.floor((z - lattice.z0) / lattice.step);
    for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) points.add(`${i + di},${j + dj}`);
  };
  for (const road of roads) {
    if (road.bridge || NOT_A_STREET.has(road.cls)) continue;
    const half = (road.w || 4) / 2;
    for (let k = 1; k < road.pts.length; k++) {
      const [ax, az] = road.pts[k - 1];
      const [dx, dz] = [road.pts[k][0] - ax, road.pts[k][1] - az];
      const length = Math.hypot(dx, dz) || 1;
      const parts = Math.max(1, Math.ceil(length / RAIL_BED.roadStep));
      for (let p = 0; p <= parts; p++) {
        for (const side of [-half, 0, half]) {
          addCell(ax + (dx * p) / parts - (dz / length) * side, az + (dz * p) / parts + (dx / length) * side);
        }
      }
    }
  }
  return points;
}

/**
 * The grid points of the `lattice` ({ x0, z0, step }) the rail bed lowers, as `[x, z, y]`, sorted by z, then x. `tracks` are the
 * tiles' ground tracks ({ pts, ys, raised, hidden }), `roads` the tiles' roads, `heightAt` the ground as the page loads it, the
 * portals' batter included. Only stretches the ground stands over are treated (raised ones too: a slab can still run into a bank).
 * A point under a street stays, and none is lowered more than RAIL_BED.support under the seat of a track beside it. The hill the page
 * draws over one of the rail `tunnels` (data/tunnels.json) stays high enough to be drawn: lowered further, the terrain cut would open
 * a hole behind the mouth.
 */
export function railBedPoints(tracks, roads, heightAt, lattice, tunnels = []) {
  const ceilings = new Map();   // `i,j` -> the highest the ground may stand there
  const supports = new Map();   // `i,j` -> the lowest it may be lowered to
  for (const track of tracks) {
    const treated = treatedSegments(track, heightAt);
    for (let k = 1; k < track.pts.length; k++) {
      if (track.hidden[k - 1] || track.hidden[k]) continue;
      eachPointNear(track, k, RAIL_BED.supportHalf, lattice, (i, j, _, seat) => {
        const key = `${i},${j}`;
        supports.set(key, Math.max(supports.get(key) ?? -Infinity, seat - RAIL_BED.support));
      });
      if (!treated[k]) continue;
      eachPointNear(track, k, RAIL_BED.reach, lattice, (i, j, distance, seat) => {
        const key = `${i},${j}`;
        const ceiling = seat - RAIL_BED.sink + RAIL_BED.slope * Math.max(0, distance - RAIL_BED.half);
        ceilings.set(key, Math.min(ceilings.get(key) ?? Infinity, ceiling));
      });
    }
  }
  const streets = streetPoints(roads, lattice);
  const hills = hillLimits(tunnels, lattice);
  const points = [];
  for (const [key, ceiling] of ceilings) {
    if (streets.has(key)) continue;
    const [i, j] = key.split(',').map(Number);
    const [x, z] = [lattice.x0 + i * lattice.step, lattice.z0 + j * lattice.step];
    const ground = heightAt(x, z);
    const hill = hills.get(key) ?? Infinity;
    const y = Math.max(ceiling, supports.get(key) ?? -Infinity, ground >= hill ? hill + RAIL_BED.sink : -Infinity);
    if (ground > y + RAIL_BED.least) points.push([x, z, round2(y)]);
  }
  return points.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}