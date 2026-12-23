// PoC Zürich (#2503): the ground under the rail tracks. A track's seat is the raw terrain smoothed along the track, so where the 4 m
// height grid climbs beside it (a hillside, a cutting the grid is too coarse for, a tunnel mouth) the drawn ground stands over the
// sleepers and rails. Here the grid points beside such a stretch are lowered to a level strip at the seat with a bank rising from its
// edges: baked into data/rail-bed.json by tools/rail-bed.mjs and written into a tile's heights when it is loaded (gradeTile), after
// the portals' batter, so the drawn ground, the ballast and the patrol read the same heights. Baked, not computed at runtime: a grid
// point on a tile edge answers to the tracks of both tiles, and the neighbour may not be loaded. Pure: no three.js, no DOM.
import { TRACK } from './zuerich-rail.js';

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