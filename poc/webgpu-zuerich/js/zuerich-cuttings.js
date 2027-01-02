// PoC Zürich (#1989): the street cuttings -- where a drivable road lies well below the ground beside it, it runs between
// retaining walls instead of in a trench of soft earth mounds. A road side is a cutting where the bank read at `probe` m past
// the carriageway edge, less the slope that carries on to `far`, reaches `rise` m and holds for `minLength` m; the second term
// is what keeps an ordinary hillside street out. The runs are baked from the committed tiles (tools/cuttings.mjs) rather than
// found at runtime: a tile may sample an unloaded neighbour's 20 m coarse heights, so the walls would differ between loads.
// Pure: no three.js, no DOM, so node --test can load it.
import { makeGrid, gridAdd, gridAddSegment, gridQuery, offsetPolyline } from '../../../world.js';
import { pointInRing } from './zuerich-geom.js';
import { BELOW, CEILING, KEEP, UNDERPASS, WALL_THICK, lineSamples } from './zuerich-tunnels.js';
import { note } from './zuerich-step-work.js';
import { isDrivable as carFits } from './zuerich-patrol-route.js';

export const CUTTING = Object.freeze({
  sample: 2,        // m between the samples along the centre line
  probe: 8,         // m past the carriageway edge the top of the bank is read at
  far: 16,          // m past the carriageway edge the slope is checked at, so a hillside is not taken for a wall
  rise: 3,          // m of bank from which a run starts
  keep: 1.5,        // m of bank down to which a started run carries on
  minLength: 12,    // m: shorter runs are dropped
  kerb: 1.5,        // m past the carriageway edge the wall stands (the back of the pavement)
  smooth: 2,        // samples either side the floor and the top are averaged over
  houseGap: 0.5,    // m: no wall sample this close to a building footprint
  inner: 1.2,       // m the wall may stand inside the carriageway's edge where a street up on the bench needs the room (#2762)
  clear: 0.15,      // m between the wall and that street's carriageway
  shoulder: 0.25,   // m per m a ribbon's edge may fall off its centre line beside a cutting (#2762)
  crease: 0.75,     // m around a ribbon's point whose ground it is held over beside a cutting, up to CUTTING.creaseLift (#2762)
  creaseLift: 0.3,  // m
  bench: 2,         // m over a cutting's floor from which another street's ribbon lies on the bench, not on that floor (#2762)
  minWall: 0.3,     // m: a lower wall is neither drawn nor a collision ring
  runIn: 12,        // m over which a free end's top fades in from the ground (#2123, #2404)
  runInCuttings: Object.freeze(['25956729:-1:0']), // cuttings whose dead ends fade as well (the Wasserwerkstrasse one, #2123)
  runInSkip: Object.freeze([]),   // cuttings kept plain per end where the fade looks wrong (#2404's look gate)
  endSlope: 0.8,    // m of wall per m: no end of a wall rises steeper out of the ground, free or dead; under the patrol's 1.0 / 2.0 limits (#2801)
  plateau: 4,       // m of a wall at 90 % of its peak a fade leaves, as the patrol's wallFree wants (#2801)
  joinNode: 2.5,    // m between two ways' end samples that still meet at one node (a way's last sample lies up to a step short of it, the next way's first one a step in), however far apart their wall feet fall in a bend (#2801)
  joinWing: 3,      // m from a hill portal's front corner within which a wall that ends there is carried on by the wing (#2858)
  freeRatio: 0.4,   // of its length: a free-ended cutting whose peak wall is taller stands free and is dropped (#2635)
  coping: 0.35,     // m the wall stands over the ground on top
  copingDepth: 0.4, // m the coping's top face reaches behind the wall
  ring: 0.4,        // m: thickness of the collision ring behind a wall
  endClear: 5.7,    // m from the open road past a cutting's end the grid points behind the wall are not lifted (a 4 m cell's diagonal, #2834)
  cell: 32          // m: cell size of the step, shape and wall grids
});

/** The road classes a cutting is looked for along: what a car drives on. Footpaths, tracks and steps are left out (#1989). */
export const DRIVABLE = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential',
  'service', 'living_street', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link']);

const SHAPE_PAD = 4;        // m a shape's box is grown by in its grid: the terrain asks at a triangle's centroid, up to that far in
const SEAT_SLACK = 0.005;   // m: a point the clip put on the corridor's outline counts as beside it (the outline is rounded to mm)
const ON_RAMP = 1.5;        // m off an underpass's ramp line a lane's sample may lie and still be on it (#2834)
const RAMP_MOUTH = 6;       // m from the underpass's mouth its street may end (RAMP.meet, zuerich-underpasses.js)
const SPAN = 1e6;           // a cell (i, j) of a keyed grid as one number: i * SPAN + j
const NOTHING = Object.freeze([]);
const LATELY = 8;           // points whose hits hitsAt remembers: a triangle's three corners and the points a cut added to it

const round2 = (value) => Math.round(value * 100) / 100;
const cellKey = (x, z) => Math.floor(x / CUTTING.cell) * SPAN + Math.floor(z / CUTTING.cell);
const ringBox = (ring) => [Math.min(...ring.map((p) => p[0])), Math.min(...ring.map((p) => p[1])),
  Math.max(...ring.map((p) => p[0])), Math.max(...ring.map((p) => p[1]))];

// How wide the drawn carriageway is (zuerich-roads.js draws the ribbon this wide), so the corridor always covers the ribbon.
const halfWidth = (road) => Math.max(road.w || 4, 2.5) / 2;

/** Whether a cutting is looked for along this road at all. */
const isDrivable = (road) => DRIVABLE.has(road.cls) && !road.bridge && !road.area && (road.pts?.length ?? 0) >= 2;

// #2654: whether a wall gives way to this road as a side street: every ground way the car fits on (carFits, the patrol's
// and the road bed's rule), the pedestrian ways included -- a wider set than the roads walls are looked for along.
const isSideStreet = (road) => carFits(road) && !road.bridge && !road.area && (road.pts?.length ?? 0) >= 2;

// The distance between the segments (a, b) and (c, d) in plan.
function segmentGap(a, b, c, d) {
  const toSegment = (p, q, point) => {
    const ex = q[0] - p[0];
    const ez = q[1] - p[1];
    const span = ex * ex + ez * ez;
    const u = span === 0 ? 0 : Math.max(0, Math.min(1, ((point[0] - p[0]) * ex + (point[1] - p[1]) * ez) / span));
    return Math.hypot(point[0] - (p[0] + ex * u), point[1] - (p[1] + ez * u));
  };
  return Math.min(toSegment(a, b, c), toSegment(a, b, d), toSegment(c, d, a), toSegment(c, d, b));
}

// Whether (x, z) lies in the ring or within `gap` of its outline.
function ringReaches(ring, x, z, gap) {
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    if (segmentGap(ring[j], ring[i], [x, z], [x, z]) <= gap) return true;
  }
  return pointInRing(x, z, ring);
}

// The buildings by cell, each filed under every cell its footprint plus houseGap touches.
function buildingGrid(buildings) {
  const grid = makeGrid(CUTTING.cell);
  for (const building of buildings) {
    const ring = building.ring ?? building;
    if (!ring || ring.length < 3) continue;
    const [x0, z0, x1, z1] = ringBox(ring);
    const gap = CUTTING.houseGap;
    gridAdd(grid, x0 - gap, z0 - gap, x1 + gap, z1 + gap, ring);
  }
  return grid;
}

// Every side street's (isSideStreet) centre line as segments, each filed where its carriageway plus the kerb reaches: what a wall may not
// stand in (the other carriageway of a twin, a side street, a junction).
function centreGrid(lanes) {
  const grid = makeGrid(CUTTING.cell);
  for (const lane of lanes) {
    const reach = lane.hw + CUTTING.kerb;
    for (let i = 1; i < lane.pts.length; i++) {
      const [a, b] = [lane.pts[i - 1], lane.pts[i]];
      gridAddSegment(grid, a[0], a[1], b[0], b[1], reach, { lane, a, b, reach });
    }
  }
  return grid;
}

// `values` averaged over +/- CUTTING.smooth neighbours, the ends clipped to the first and the last sample.
function smoothed(values) {
  return values.map((_, k) => {
    let sum = 0;
    for (let d = -CUTTING.smooth; d <= CUTTING.smooth; d++) {
      sum += values[Math.min(values.length - 1, Math.max(0, k + d))];
    }
    return sum / (2 * CUTTING.smooth + 1);
  });
}

/**
 * Whether a tunnel tube owns the ground at (x, z) for a road whose own floor is `floor`: #1940 owns the ground
 * there, and the wall gives way. A tube owns it only where it runs NEAR the road surface -- its ceiling
 * (`floor + CEILING` of its kind) reaches up to within CUTTING.rise of the road's own floor. A tube deep under the
 * street (#2621: the Hirschengraben rail tube, 12-13 m under the Weinbergstrasse) must not remove its wall; a
 * portal's hill cutting owns its ring outright. A record without a `kind` (the hand-made stubs of the tests) counts
 * as shallow, as a road tube does.
 */
export function tubeOwnsGround(tunnels, x, z, floor) {
  if (!tunnels) return false;
  const hit = tunnels.at(x, z);
  if (hit && (CEILING[hit.tunnel?.kind] ?? CEILING.road) + hit.floor >= floor - CUTTING.rise) return true;
  return (tunnels.portals ?? []).some((portal) => portal.cls === 'hill' && pointInRing(x, z, portal.ring));
}

/**
 * #2801: whether a tube owns the ground at one sample of a cutting, the centre line at `centre`, its wall foot at `wall` and
 * the ground there `groundAtWall`. A road tube or a hill portal owns the sample where it covers the centre line (the street
 * runs in it). A RAIL tube does not run in the street, it lies under it: the Hirschengrabentunnel's ceiling reaches the floor
 * of the Rämistrasse cutting (floor 18.3 + 7 = 25.3 m under a street at 25.3 m), so the centre line is in its footprint
 * although the wall stands on the hill beside it with 13 m of ground over the tube's floor. The terrain keeps its ground over
 * a rail tube from KEEP.rail (8.5 m) over its floor, and a wall there stands on ground the tube does not touch.
 */
export function tubeOwnsSample(tunnels, centre, wall, floor, groundAtWall) {
  if (!tunnels || !tubeOwnsGround(tunnels, centre[0], centre[1], floor)) return false;
  const inPortal = (tunnels.portals ?? []).some((portal) => portal.cls === 'hill' && pointInRing(centre[0], centre[1], portal.ring));
  if (inPortal || tunnels.at(centre[0], centre[1])?.tunnel?.kind !== 'rail') return true;
  const hit = tunnels.at(wall[0], wall[1]);
  return hit ? groundAtWall - hit.floor < KEEP.rail : false;
}

// Whether the wall would cut a house off: its foot lies in a footprint or within houseGap of one.
const atAHouse = (houses, wall) => [...gridQuery(houses, wall[0], wall[1], 0)]
  .some((ring) => ringReaches(ring, wall[0], wall[1], CUTTING.houseGap));

// The point of the segment (a, b) nearest (x, z).
function nearestOn(a, b, x, z) {
  const ex = b[0] - a[0];
  const ez = b[1] - a[1];
  const span = ex * ex + ez * ez;
  const u = span === 0 ? 0 : Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / span));
  return [a[0] + ex * u, a[1] + ez * u];
}

// The place on a polyline nearest (x, z), and how far off it lies.
function nearestOnLine(pts, x, z) {
  let best = { gap: Infinity, at: pts[0] };
  for (let i = 1; i < pts.length; i++) {
    const at = nearestOn(pts[i - 1], pts[i], x, z);
    const gap = Math.hypot(at[0] - x, at[1] - z);
    if (gap < best.gap) best = { gap, at };
  }
  return best;
}

/**
 * How far over the floor (negative: under it) the other roads lie whose carriageway the line from the wall point out to the probe point
 * crosses. No wall stands in the other carriageway of a twin, across a side street or in a junction, and the side street keeps the sloped
 * ground it climbs out on.
 * The level matters: a street running along the top of the bank (Angererstrasse over the Tunnelstrasse cutting is the issue's
 * own case) comes just as close in plan, but the wall belongs between the two of them, not nowhere. A road more than CUTTING.rise
 * over or under the floor is on the bench, not in the cutting.
 */
function levelsBeside({ centres, heightAt }, own, wall, probe, floor) {
  const mid = [(wall[0] + probe[0]) / 2, (wall[1] + probe[1]) / 2];
  const reach = Math.hypot(probe[0] - wall[0], probe[1] - wall[1]) / 2;
  return [...gridQuery(centres, mid[0], mid[1], reach)]
    .filter((segment) => segment.lane !== own && segmentGap(wall, probe, segment.a, segment.b) < segment.reach)
    .map((segment) => heightAt(...nearestOn(segment.a, segment.b, wall[0], wall[1])) - floor);
}

// #2876: m past the carriageway's edge the wall stands beside a gallery: on the line of the tube's own wall, which layGalleries keeps within CUTTING.inner.
function galleryKerb(tunnels, own, sample, wall) {
  let kerb = Infinity;
  for (const tube of tunnels?.tubes ?? []) {
    if (!tube.tunnel.streets?.includes(own.road)) continue;
    const { gap, at } = nearestOnLine(tube.line, ...sample);
    if ((at[0] - sample[0]) * (wall[0] - sample[0]) + (at[1] - sample[1]) * (wall[1] - sample[1]) <= 0) continue;
    kerb = Math.min(kerb, Math.max(-CUTTING.inner, gap - tube.hw - WALL_THICK - own.hw));
  }
  return kerb;
}

// #2762: m past the carriageway's edge the wall stands at a sample: CUTTING.kerb, or nearer where a street up on the bench (more than
// CUTTING.keep over the floor, so levelsBeside lets the wall stand) reaches over that line -- its carriageway was cut away and
// dropped to the cutting's floor (the Bucheggstrasse's side lane, 5.7 m beside a trench 4 m deeper).
function kerbBeside({ centres, heightAt, tunnels }, own, sample, wall, floor) {
  let kerb = Math.min(CUTTING.kerb, galleryKerb(tunnels, own, sample, wall));
  const reach = Math.hypot(wall[0] - sample[0], wall[1] - sample[1]);
  for (const segment of gridQuery(centres, sample[0], sample[1], reach)) {
    if (segment.lane === own) continue;
    const at = nearestOn(segment.a, segment.b, sample[0], sample[1]);
    const gap = Math.hypot(at[0] - sample[0], at[1] - sample[1]);
    if ((at[0] - sample[0]) * (wall[0] - sample[0]) + (at[1] - sample[1]) * (wall[1] - sample[1]) <= 0.7 * gap * reach) continue;
    if (heightAt(...at) - floor > CUTTING.keep) kerb = Math.min(kerb, Math.max(-CUTTING.inner, gap - segment.lane.hw - own.hw - CUTTING.clear));
  }
  return round2(kerb);
}

// #2834: the ramp of a street underpass (`ramps`, underpassRamps in zuerich-underpasses.js) that a lane's sample lies on: { floor, atMouth,
// top }, or null. `atMouth`: the underpass's portal stands there, within RAMP_MOUTH m.
function rampAt(ramps, lane, [x, z]) {
  for (const { roads, pts, top } of ramps) {
    if (!roads.includes(lane.road)) continue;
    for (let k = 1; k < pts.length; k++) {
      const at = nearestOn(pts[k - 1], pts[k], x, z);
      if (Math.hypot(at[0] - x, at[1] - z) > ON_RAMP) continue;
      const u = Math.hypot(at[0] - pts[k - 1][0], at[1] - pts[k - 1][1]) / (Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]) || 1);
      return { floor: pts[k - 1][2] + (pts[k][2] - pts[k - 1][2]) * u, top, atMouth: Math.hypot(x - pts[0][0], z - pts[0][1]) <= RAMP_MOUTH };
    }
  }
  return null;
}

// The runs of samples whose bank starts at `rise` and carries on down to `keep`, a dropped sample ending the run it is in; one that is long enough
// for a wall by that alone runs on while `carries` says so (#2837).
function runsOf(bank, dropped, carries) {
  const runs = [];
  for (let start = 0; start < bank.length; start++) {
    if (dropped[start] || !(bank[start] >= CUTTING.rise)) continue;
    let end = start;
    while (end + 1 < bank.length && !dropped[end + 1] && bank[end + 1] >= CUTTING.keep) end++;
    const isWall = (end - start) * CUTTING.sample >= CUTTING.minLength;
    while (isWall && end + 1 < bank.length && carries[end + 1]) end++;
    if (isWall) runs.push([start, end]);
    start = end + 1;
  }
  return runs;
}

/**
 * The cuttings of one side of one road: the runs of samples whose bank reaches `rise`, as
 * `{ id, road, hw, side, pts: [[x, z, floor, top], ...] }`. `side` is the side the mitred offset `+(hw + kerb)` falls on
 * (`+z` for a road drawn towards `+x`), `floor` the ground on the centre line and `top` the ground behind the wall.
 */
function cuttingsOnSide(lane, side, context) {
  const { houses, heightAt, footAt, tunnels, ramps } = context;
  const { pts, hw } = lane;
  const onRamp = pts.map((sample) => rampAt(ramps, lane, sample));
  const wall = offsetPolyline(pts, side * (hw + CUTTING.kerb));
  const probe = offsetPolyline(pts, side * (hw + CUTTING.probe));
  const beyond = offsetPolyline(pts, side * (hw + CUTTING.far));
  // #2762: at an open tunnel mouth the road's floor is the tunnel's, not the hill the grid smears over the mouth
  const floors = smoothed(pts.map(([x, z]) => tunnels?.roadFloorAt?.(x, z, heightAt(x, z), lane, heightAt) ?? heightAt(x, z)))
    .map((floor, k) => (onRamp[k] ? Math.min(floor, onRamp[k].floor) : floor));
  const tops = smoothed(probe.map(([x, z]) => heightAt(x, z)));
  const slopes = beyond.map(([x, z]) => heightAt(x, z));
  const bank = floors.map((floor, k) => tops[k] - floor - Math.max(0, slopes[k] - tops[k]));
  const byHouse = pts.map((_, k) => atAHouse(houses, wall[k]));
  // #2858: whether a run that stops before sample `next` stops at a hill portal's cutting with the front corner of a wing right beside its wall's end `k`
  const atAWing = (k, next) => (tunnels?.portals ?? []).some(({ cls, ring }) => cls === 'hill' && next >= 0 && next < pts.length && pointInRing(...pts[next], ring)
    && [ring[2], ring[3]].some(([x, z]) => Math.hypot(wall[k][0] - x, wall[k][1] - z) <= CUTTING.joinWing));
  const closed = pts.map((centre, k) => tubeOwnsSample(tunnels, centre, wall[k], floors[k], heightAt(wall[k][0], wall[k][1])) || byHouse[k]);
  const beside = pts.map((_, k) => levelsBeside(context, lane, wall[k], probe[k], floors[k]));
  const dropped = closed.map((shut, k) => shut || beside[k].some((level) => Math.abs(level) <= CUTTING.rise));
  // A started run carries on down to a bank of `keep`. #2837: beside a street that comes down to it as well, as long as that lies that much over the
  // floor, whatever the hill does behind that street: without a wall between two streets 2 to 3 m apart in height the 4 m grid holds one slope across
  // both (bumps of 0.6 m in the Tunnelstrasse, either side of its underpass).
  const ends = closed.map((shut, k) => shut || beside[k].some((level) => Math.abs(level) <= CUTTING.keep));
  const carries = ends.map((end, k) => !end && (bank[k] >= CUTTING.keep || beside[k].some((level) => level > CUTTING.keep && level <= CUTTING.rise)));

  // #2837: where a street lies on the bench the wall ends at that street, not at the hill behind it 8 m past the wall, where `tops` is read: it
  // stood up to 1.6 m over the street, and the ground lifted to its top hung over the carriageway up there
  const crests = smoothed(tops.map((top, k) => {
    const benched = beside[k].filter((level) => level > CUTTING.keep);
    return benched.length === 0 ? top : Math.min(top, floors[k] + Math.max(...benched));
  })).map((crest, k) => (beside[k].some((level) => level > CUTTING.keep) ? Math.min(crest, tops[k]) : tops[k]));

  // the sample before and after a run joins it where the run ended on a low bank, so the wall falls to the ground there instead
  // of ending as a block; where it ended on a dropped sample there is nothing to fall onto and the wall stops dead -- unless a
  // house carries it on (#2707): a dead end against a house keeps its own top, the house face continuing the wall.
  const reach = (k, step) => ((step > 0 ? ends : dropped)[k + step] === false ? k + step : k);
  // #2123: the run-in (see runIn below): the ground at the wall's foot can read below the road's floor (a dip, a culvert), so the
  // faded value is held to the floor like every top here is. A run keeps that ground per sample until its id is known.
  const groundAtWall = (i) => heightAt(wall[i][0], wall[i][1]);
  return runsOf(bank, dropped, carries).map(([start, end]) => {
    const from = reach(start, -1);
    const to = reach(end, 1);
    // #2707: the end sample takes the ground only where nothing dead-ended the run against a house there -- a run that
    // stops dead against a house keeps its own top on the end sample instead of falling to the ground in front of it.
    // #2834: nor where it ends at an underpass's mouth: the portal's wall carries it on, up at the ground over the tube.
    const mouthEnd = (i) => (i === 0 || i === pts.length - 1) && onRamp[i]?.atMouth === true;
    // #2858: nor where it ends at a hill portal's cutting: the wing carries it on, as high as the bank behind both.
    const wing = [from === start && atAWing(start, start - 1), to === end && atAWing(end, end + 1)];
    const houseEnd = (i) => mouthEnd(i) || (i === to && to === end && (byHouse[end + 1] || wing[1])) || (i === from && from === start && (byHouse[start - 1] || wing[0]));
    const pointsOf = [];
    const grounds = [];
    for (let i = from; i <= to; i++) {
      const edge = (i === from || i === to) && !houseEnd(i);
      grounds.push(groundAtWall(i));
      pointsOf.push([round2(pts[i][0]), round2(pts[i][1]), round2(floors[i]), round2(Math.max(floors[i], edge ? grounds[grounds.length - 1] : crests[i], mouthEnd(i) ? onRamp[i].top : -Infinity))]);
    }
    const kerbs = pts.slice(from, to + 1).map((sample, i) => kerbBeside(context, lane, sample, wall[from + i], floors[from + i]));
    // where the wall stands nearer (`kerbs`), its foot does too
    const feet = kerbs.map((kerb, i) => {
      const [sample, foot] = [pts[from + i], wall[from + i]];
      const share = (hw + kerb) / (hw + CUTTING.kerb);
      return footAt(sample[0] + (foot[0] - sample[0]) * share, sample[1] + (foot[1] - sample[1]) * share);
    });
    return { road: lane.road, hw, side, pts: pointsOf, grounds, feet, kerbs, free: [from < start, to > end],
      house: [Boolean(houseEnd(from)), Boolean(houseEnd(to))], wing };
  });
}

/**
 * #2123 / #2404 / #2801: the run-in -- the top of a cutting rises out of the ground at the wall at its ends to full over a
 * distance D per end, never steeper than CUTTING.endSlope (0.8 m per m), unless that would leave a short wall no plateau
 * (CUTTING.plateau). An end is FREE when the road runs on past it on the
 * ground (`cutting.free[e]`, the bake widened it to every free end in #2404): it fades over CUTTING.runIn (a cutting with
 * BOTH ends free over a quarter of its length per end, #2621 cause C, so half of even a short wall stands at full top). A DEAD
 * end stops against something. Against a house the house face carries the wall on and the top stays (`house[e]`, #2707), against a hill portal its wing does (#2858); against
 * a tunnel mouth, a side street or the end of the road the wall used to stand to a square end that rose 4 m within one sample --
 * the patrol's `wallEndJump` (#2621, #2801) -- and now tapers over wall height / endSlope instead. A cutting on `runInSkip` (#2404's
 * look gate) stays plain, one on `runInCuttings` (the Wasserwerkstrasse one, whose region B of #2123 needs it) fades its dead
 * ends over runIn as free ends do. A fade never reaches further than the cutting allows (half its length where both ends fade).
 * The wall, the bench behind it and the lift liftAt gives all read the baked top, so all three rise out of the ground together.
 * `D` is also lengthened to the wall's tallest rise over the ground / endSlope: a short wall with two free ends used to take a
 * quarter of its length, 4 m of a 16 m cutting for 4.3 m of wall, 1.1 m per m (20 of the frame's cuttings, #2801).
 */
function fadeIn(cutting, runInCuttings, runInSkip, onRaw) {
  // #2834: the ends rise out of the bedded ground (`feet`): the road bed lowers it by up to 1 m, and a top that rose out of the raw ground
  // stood 2 m over the street one sample in. A cutting an underpass's ramp runs on (`onRaw`) keeps to the raw ground: the ramp's wall takes
  // its end's height over and raises the ground the road bed is baked on, which would never come to rest.
  const grounds = onRaw.includes(cutting.id) ? cutting.grounds : cutting.feet;
  const n = cutting.pts.length;
  const length = (n - 1) * CUTTING.sample;
  const skipped = runInSkip.includes(cutting.id);
  const listed = runInCuttings.includes(cutting.id);
  const free = [0, 1].map((e) => Boolean(cutting.free?.[e]));
  const fades = [0, 1].map((e) => !skipped && (free[e] || listed || !cutting.house?.[e]));
  if (!fades[0] && !fades[1]) return;
  const rise = Math.max(...cutting.pts.map(([, , floor, top], i) => Math.max(floor, top) - grounds[i]));
  const room = length / (fades[0] && fades[1] ? 2 : 1);
  const base = (e) => (free[e] || listed ? Math.min(CUTTING.runIn, length / (free[0] && free[1] ? 4 : 1)) : 0);
  const fading = fades[0] && fades[1] ? 1.8 : 0.9;   // a fade to 90 % of the peak takes 0.9 D per fading end
  const steady = Math.max(0, (length - CUTTING.plateau) / fading);   // the longest D that still leaves a plateau
  const D = [0, 1].map((e) => Math.max(CUTTING.sample, Math.min(room, Math.max(base(e), Math.min(rise / CUTTING.endSlope, steady)))));   // the bed may stand over the wall's top
  cutting.pts = cutting.pts.map(([x, z, floor, top], i) => {
    const ground = grounds[i];
    const f = Math.min(1, ...fades.map((on, e) => (on ? Math.abs(i - (e === 0 ? 0 : n - 1)) * CUTTING.sample / D[e] : Infinity)));
    return [x, z, floor, round2(Math.max(floor, Math.min(top, ground + (top - ground) * f)))];   // a fade never raises a wall, also where the bed stands over it
  });
  fades.forEach((on, e) => { if (on) holdSlope(cutting.pts, grounds, e, D[e]); });
}

// #2834: a faded end held to CUTTING.endSlope sample by sample, from the end `e` in over the fade's `reach` m and on for as long as it binds:
// where the ground at the wall's foot falls away, the wall over it rose by more than its share of the fade.
function holdSlope(pts, grounds, e, reach) {
  const n = pts.length;
  const at = (i) => (e === 0 ? i : n - 1 - i);
  let rise = pts[at(0)][3] - grounds[at(0)];
  for (let i = 1; i < n; i++) {
    const [x, z, floor, top] = pts[at(i)];
    const most = grounds[at(i)] + rise + CUTTING.endSlope * CUTTING.sample;
    if (top <= most && i * CUTTING.sample > reach) return;
    if (top > most) pts[at(i)] = [x, z, floor, round2(Math.max(floor, most))];
    rise = pts[at(i)][3] - grounds[at(i)];
  }
}

/**
 * #2621 (cause B2): the runs of one street chain, joined. The tiler files each OSM way as its own road, so a
 * street drawn from several ways gets a cutting per way, and wherever two of them meet their end samples fall to
 * the ground and open a notch in a wall that runs on (the 0.36 m V hole at the Weinbergstrasse way change). Two
 * cuttings merge when the wall foot at one end of the first lies within JOIN_END m of the wall foot at one end of
 * the second, on the same physical side (`side` equal once both are turned to run the same way) and at much the
 * same width (JOIN_HW). The second is turned to meet the first -- points, `grounds` and `free` reversed, `side`
 * negated -- the merged cutting takes the first's `road`, `hw` and `side`, and the two joint samples (each an
 * `edge` sample with its top on the ground) become one: the mean of their positions and floors, the mean of the
 * tops of their inner neighbours, so the wall runs on over the way change; `grounds` likewise. Merging repeats
 * until nothing joins, so a chain of three ways becomes one cutting. Naming and `fadeIn` see the joined chain.
 */
const JOIN_END = 1.5;    // m between the wall feet of two ends that belong to one chain
const JOIN_HW = 0.5;     // m the half widths may differ by and still chain

const reversedCutting = (cutting) => ({
  ...cutting,
  pts: [...cutting.pts].reverse(),
  grounds: [...cutting.grounds].reverse(),
  feet: [...(cutting.feet ?? cutting.grounds)].reverse(),
  kerbs: cutting.kerbs && [...cutting.kerbs].reverse(),
  side: -cutting.side,
  free: [cutting.free?.[1], cutting.free?.[0]],
  house: [cutting.house?.[1], cutting.house?.[0]],
  wing: [cutting.wing?.[1], cutting.wing?.[0]]
});

// #2801: whether the end `endA` of `a` and the end `endB` of `b` belong to one wall: the wall feet meet, or the ways meet at one
// node -- in a bend the two mitred offsets part by 2 m and more (the Rämistrasse at (392, 348): 2.0 m) although the street runs on.
function meet(a, endA, footA, b, endB, footB) {
  if (Math.hypot(footA[0] - footB[0], footA[1] - footB[1]) <= JOIN_END) return true;
  const centreA = a.pts[endA === 0 ? 0 : a.pts.length - 1];
  const centreB = b.pts[endB === 0 ? 0 : b.pts.length - 1];
  return Math.hypot(centreA[0] - centreB[0], centreA[1] - centreB[1]) <= CUTTING.joinNode;
}

export function joinCuttings(out) {
  for (let found = true; found;) {
    found = false;
    outer:
    for (let i = 0; i < out.length; i++) {
      for (let j = 0; j < out.length; j++) {
        if (i === j) continue;
        const a = out[i];
        const b = out[j];
        if (Math.abs(a.hw - b.hw) > JOIN_HW) continue;
        for (const endA of [0, 1]) {
          const footA = wallPoint(a, endA === 0 ? 0 : a.pts.length - 1);
          for (const endB of [0, 1]) {
            const footB = wallPoint(b, endB === 0 ? 0 : b.pts.length - 1);
            if (!meet(a, endA, footA, b, endB, footB)) continue;
            // the first turned so the joint is its last sample, the second so the joint is its first
            const first = endA === 1 ? a : reversedCutting(a);
            const second = endB === 0 ? b : reversedCutting(b);
            if (first.side !== second.side) continue;
            // the chain runs on: what leaves the first's end carries the second's first step along
            const last = first.pts[first.pts.length - 1];
            const [vx, vz] = [last[0] - first.pts[first.pts.length - 2][0], last[1] - first.pts[first.pts.length - 2][1]];
            const [wx, wz] = [second.pts[1][0] - second.pts[0][0], second.pts[1][1] - second.pts[0][1]];
            if ((vx * wx + vz * wz) <= 0) continue;
            out[i] = joinedCutting(first, second);
            out.splice(j, 1);
            found = true;
            break outer;
          }
        }
      }
    }
  }
  return out;
}

// The two oriented cuttings as one: their joint samples replaced by a single one between the inner neighbours.
function joinedCutting(first, second) {
  const [ax, az, fA] = first.pts[first.pts.length - 1];
  const [bx, bz, fB] = second.pts[0];
  const top = (first.pts[first.pts.length - 2][3] + second.pts[1][3]) / 2;
  const joined = (one, other) => [...one.slice(0, -1), round2((one[one.length - 1] + other[0]) / 2), ...other.slice(1)];
  return {
    road: first.road, hw: first.hw, side: first.side,
    pts: [...first.pts.slice(0, -1), [round2((ax + bx) / 2), round2((az + bz) / 2), round2((fA + fB) / 2), round2(top)],
      ...second.pts.slice(1)],
    grounds: joined(first.grounds, second.grounds),
    feet: joined(first.feet ?? first.grounds, second.feet ?? second.grounds),
    kerbs: first.kerbs && second.kerbs && [...first.kerbs.slice(0, -1), Math.min(first.kerbs[first.kerbs.length - 1], second.kerbs[0]), ...second.kerbs.slice(1)],
    free: [first.free?.[0], second.free?.[1]],
    house: [first.house?.[0], second.house?.[1]],
    wing: [first.wing?.[0], second.wing?.[1]]
  };
}

/**
 * #2635: whether a cutting stands free -- both ends free and its peak wall taller than CUTTING.freeRatio of its plan
 * length. Such a wall joins nothing at either end and is too tall for how short it is: it stands as an arch in front
 * of the bank instead of against it (the Seilergraben at Central). A cutting with a dead end leans on something -- a
 * house, a street, a tunnel -- and one without `free` is data from before the mark existed.
 */
export function standsFree(cutting) {
  if (!cutting.free?.[0] || !cutting.free?.[1]) return false;
  let peak = 0;
  let length = 0;
  for (let k = 0; k < cutting.pts.length; k++) {
    peak = Math.max(peak, cutting.pts[k][3] - cutting.pts[k][2]);
    if (k > 0) length += Math.hypot(cutting.pts[k][0] - cutting.pts[k - 1][0], cutting.pts[k][1] - cutting.pts[k - 1][1]);
  }
  return peak > CUTTING.freeRatio * length;
}

/**
 * The cuttings of the frame: one per run of a road side whose bank reaches CUTTING.rise, sorted by road, then side, then the
 * first x, and named `${road}:${side}:${k}` in that order. `roads` are the tiles' roads (joined, so a road is one polyline, and
 * a way that leaves the frame and comes back may appear as two), `buildings` their rings, `heightAt(x, z)` the 4 m terrain and
 * `footAt` the same with the beds written in, which the walls' ends rise out of but for the cuttings `onRaw` names (#2834),
 * `tunnels` the tunnel index (#1590/#1940), whose shallow tubes and hill portals own their ground (#2621). `ramps` are the ramps of the
 * street underpasses (underpassRamps): a cutting along one falls to the tube's floor and ends at the portal's wall (#2834). `runInCuttings`
 * are the cuttings whose dead ends fade as well (CUTTING.runInCuttings), `runInSkip` those kept plain (#2404's look gate);
 * every FREE end fades regardless. Runs whose wall feet meet end to end on one street chain join into one cutting before
 * they are named (joinCuttings, #2621). A joined cutting with both ends free whose peak wall is taller than CUTTING.freeRatio
 * of its length is dropped (standsFree, #2635): it stands as an arch in front of the bank instead of against it. The output
 * keeps `free` per cutting (the patrol check reads it, zuerich-patrol-checks.js); `grounds` stays out.
 */
export function buildCuttings({ roads, buildings = [], heightAt, footAt = heightAt, tunnels = null, ramps = [], runInCuttings = CUTTING.runInCuttings,
  runInSkip = CUTTING.runInSkip, onRaw = [] }) {
  const ways = roads.filter(isSideStreet).map((road) => ({
    road: road.id, hw: halfWidth(road), drivable: isDrivable(road),
    pts: lineSamples(road.pts, CUTTING.sample).map((s) => [round2(s.x), round2(s.z)])
  })).filter((lane) => lane.pts.length >= 2);
  const lanes = ways.filter((lane) => lane.drivable);
  const context = { centres: centreGrid(ways), houses: buildingGrid(buildings), heightAt, footAt, tunnels, ramps };
  const out = lanes.flatMap((lane) => [-1, 1].flatMap((side) => cuttingsOnSide(lane, side, context)));
  out.sort((one, other) => one.road - other.road || one.side - other.side || one.pts[0][0] - other.pts[0][0]);
  joinCuttings(out);
  // #2635: dropped after the join (a short piece of a longer chain is not free-standing) and before the naming, so the
  // ids stay gapless
  for (let k = out.length; k-- > 0;) if (standsFree(out[k])) out.splice(k, 1);
  out.sort((one, other) => one.road - other.road || one.side - other.side || one.pts[0][0] - other.pts[0][0]);
  const counts = new Map();
  for (const cutting of out) {
    const key = `${cutting.road}:${cutting.side}`;
    const k = counts.get(key) ?? 0;
    counts.set(key, k + 1);
    cutting.id = `${key}:${k}`;
    fadeIn(cutting, runInCuttings, runInSkip, onRaw);
  }
  // #2762: `kerbs` only where a wall leaves its usual line
  // #2858: `wing` only where a hill portal's wing carries a wall on
  return out.map(({ id, road, hw, side, pts, kerbs, free, wing }) => ({ id, road, hw, side, pts, free,
    ...(wing?.some(Boolean) ? { wing: wing.map(Boolean) } : {}),
    ...(kerbs?.some((kerb) => kerb < CUTTING.kerb) ? { kerbs } : {}) }));
}

const LINES = new WeakMap();
const OVERHANG = 0.5;    // m past the carriageway's edge a ribbon's outermost points may lie
const ON_LINE = 0.5;     // m from a cutting's centre line within which a road is the one the cutting was made for (#2762)
const ownsRoad = (cutting, id) => (cutting.roads ? cutting.roads.includes(id) : cutting.road === id);
const OVERRUN = 6;       // m a street's line may run into the mouth of its underpass (RAMP.meet, zuerich-underpasses.js)

/** m past the carriageway edge the wall stands at sample `k`: CUTTING.kerb, or the cutting's own line (`kerbs`, an underpass's ramp
 * whose wall stands nearer where a house does, #2773). */
export const kerbAt = (cutting, k) => cutting.kerbs?.[k] ?? CUTTING.kerb;

// m from the centre line the corridor reaches on the far side: the carriageway's edge, or nearer (`fars`) where the wall of the ramp's
// other side stands inside it -- the ground behind that wall is not this side's to cut (#2773).
const farAt = (cutting, k) => cutting.fars?.[k] ?? cutting.hw;

// The three lines a cutting is drawn and cut along, mitred at the bends so neighbouring steps share their corners: `far` the far
// carriageway edge, `wall` the foot of the wall, `rim` the back of its coping.
function linesOf(cutting) {
  let lines = LINES.get(cutting);
  if (!lines) {
    const centre = cutting.pts.map(([x, z]) => [x, z]);
    const line = (lat) => offsetPolyline(centre, cutting.side * lat);
    // #2773: the wall line stands kerbAt(k) m past the carriageway's edge, its place on the mitre through the sample
    const unit = line(1);
    const along = (latAt) => centre.map(([x, z], k) => [x + (unit[k][0] - x) * latAt(k), z + (unit[k][1] - z) * latAt(k)]);
    const wall = (more) => (cutting.kerbs ? along((k) => cutting.hw + kerbAt(cutting, k) + more) : line(cutting.hw + CUTTING.kerb + more));
    lines = { far: cutting.fars ? along((k) => -farAt(cutting, k)) : line(-cutting.hw), wall: wall(0), rim: wall(CUTTING.copingDepth) };
    LINES.set(cutting, lines);
  }
  return lines;
}

/** The foot of the wall at sample `k` of a cutting: its centre line offset by `side * (hw + kerb)`, mitred at the bends. */
export const wallPoint = (cutting, k) => linesOf(cutting).wall[k];

/** The far edge of the corridor at sample `k`, across the carriageway from wallPoint (#2858). */
export const farPoint = (cutting, k) => linesOf(cutting).far[k];

// Twice the signed area of the plan triangle (a, b, c).
const turnOf = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

// The outline of a step in plan. On the inside of a bend tighter than the corridor is wide the mitred quad folds over itself (its
// floor would face down): that step keeps its own square ends, which overlap the neighbour's there.
function outlineOf({ cutting, k, ax, az, bx, bz, nx, nz }) {
  const { far, wall, rim } = linesOf(cutting);
  const folds = Math.min(turnOf(far[k], far[k + 1], wall[k + 1]) * cutting.side, turnOf(far[k], wall[k + 1], wall[k]) * cutting.side) <= 1e-6;
  if (!folds) return { farA: far[k], farB: far[k + 1], footA: wall[k], footB: wall[k + 1], rimA: rim[k], rimB: rim[k + 1] };
  const [atA, atB] = [(lat) => [ax + nx * lat, az + nz * lat], (lat) => [bx + nx * lat, bz + nz * lat]];
  const [footA, footB] = [cutting.hw + kerbAt(cutting, k), cutting.hw + kerbAt(cutting, k + 1)];
  return { farA: atA(-farAt(cutting, k)), farB: atB(-farAt(cutting, k + 1)), footA: atA(footA), footB: atB(footB),
    rimA: atA(footA + CUTTING.copingDepth), rimB: atB(footB + CUTTING.copingDepth) };
}

// One sample step of a cutting, from sample k to k + 1: the centre line piece, the unit normal towards the wall, the foot of
// the wall at either end and the floor and top heights there.
function stepOf(cutting, k) {
  const [ax, az, floorA, topA] = cutting.pts[k];
  const [bx, bz, floorB, topB] = cutting.pts[k + 1];
  const length = Math.hypot(bx - ax, bz - az) || 1;
  const nx = (cutting.side * -(bz - az)) / length;
  const nz = (cutting.side * (bx - ax)) / length;
  return { cutting, k, ax, az, bx, bz, nx, nz, length, floorA, floorB, topA, topB,
    ...outlineOf({ cutting, k, ax, az, bx, bz, nx, nz }),
    wallA: wallPoint(cutting, k), wallB: wallPoint(cutting, k + 1),
    wall: Math.max(topA - floorA, topB - floorB) };
}

// Every sample step of every cutting, in order, each with the m of the cutting's line before it (`before`) and from its start on (`rest`).
const cuttingSteps = (cuttings) => cuttings.flatMap((cutting) => {
  const steps = cutting.pts.slice(1).map((_, k) => stepOf(cutting, k));
  const whole = steps.reduce((sum, step) => sum + step.length, 0);
  let before = 0;
  steps.forEach((step, i) => {
    Object.assign(step, { before, rest: whole - before, ...spansOf(step), next: steps[i + 1] ?? null });
    before += step.length;
  });
  return steps;
});

// What hitOn needs of a step, worked out once (#2845: it runs some ten million times while the tiles load): the step's direction, its
// length squared, and the wall's and the far edge's offsets at its start with how much they change along it.
function spansOf({ cutting, k, ax, az, bx, bz }) {
  const ex = bx - ax;
  const ez = bz - az;
  return { ex, ez, span: ex * ex + ez * ez,
    foot: cutting.hw + kerbAt(cutting, k), footRise: kerbAt(cutting, k + 1) - kerbAt(cutting, k),
    far: farAt(cutting, k), farRise: farAt(cutting, k + 1) - farAt(cutting, k) };
}

// Where (x, z) lies on a step: `lat` (the lateral offset, positive towards the wall) and the floor and top interpolated along
// it. Null where the point does not project onto the step, so a corridor ends with its last sample.
function hitOn(step, x, z) {
  const u = step.span === 0 ? 0 : ((x - step.ax) * step.ex + (z - step.az) * step.ez) / step.span;
  if (u < 0 || u > 1) return null;
  return {
    step, u, foot: step.foot + step.footRise * u, far: step.far + step.farRise * u, lat: (x - step.ax) * step.nx + (z - step.az) * step.nz,
    floor: step.floorA + (step.floorB - step.floorA) * u,
    top: step.topA + (step.topB - step.topA) * u
  };
}

// Where (x, z) lies in the wedge at the joint of a step and the next one -- past the end of the one, before the start of the other,
// on the outside of the bend -- as a hit at the shared sample; null anywhere else.
function hitAtJoint(step, x, z) {
  const { next } = step;
  if (next === null) return null;
  const dx = x - step.bx;
  const dz = z - step.bz;
  if (dx * step.ex + dz * step.ez <= 0) return null;
  if (dx * next.ex + dz * next.ez >= 0) return null;
  const one = dx * step.nx + dz * step.nz;
  const other = dx * next.nx + dz * next.nz;
  return { step, u: 1, foot: step.cutting.hw + kerbAt(step.cutting, step.k + 1), far: farAt(step.cutting, step.k + 1), lat: Math.abs(one) > Math.abs(other) ? one : other, floor: step.floorB, top: step.topB };
}

// The collision ring of a step: CUTTING.ring thick, behind the wall, so the car stops at the wall instead of climbing the bank.
const wallRing = (step) => [step.wallA, step.wallB,
  [step.wallB[0] + step.nx * CUTTING.ring, step.wallB[1] + step.nz * CUTTING.ring],
  [step.wallA[0] + step.nx * CUTTING.ring, step.wallA[1] + step.nz * CUTTING.ring]];

// The corridor of a step as two triangles: the ground between the far carriageway edge and the wall line is cut away there.
function corridorShapes({ farA, farB, footA, footB }) {
  return [{ ring: [farA, farB, footB], drops: dropsAlways }, { ring: [farA, footB, footA], drops: dropsAlways }];
}

const dropsAlways = () => true;

// The items by cell, each filed under every cell the box it reaches touches: one Map lookup and no allocation per query, which
// the terrain needs -- it asks per grid vertex and per triangle, tens of thousands of times a tile.
function keyedCells(items, boxOf) {
  const cells = new Map();
  for (const item of items) {
    const [x0, z0, x1, z1] = boxOf(item);
    for (let i = Math.floor(x0 / CUTTING.cell); i <= Math.floor(x1 / CUTTING.cell); i++) {
      for (let j = Math.floor(z0 / CUTTING.cell); j <= Math.floor(z1 / CUTTING.cell); j++) {
        const here = cells.get(i * SPAN + j);
        if (here) here.push(item);
        else cells.set(i * SPAN + j, [item]);
      }
    }
  }
  return cells;
}

// The box of everything a step is asked about: its centre piece grown by how far out liftAt still answers.
function stepBox(step) {
  const reach = step.cutting.hw + CUTTING.probe;
  const [x0, z0, x1, z1] = [Math.min(step.ax, step.bx), Math.min(step.az, step.bz),
    Math.max(step.ax, step.bx), Math.max(step.az, step.bz)];
  return [x0 - reach, z0 - reach, x1 + reach, z1 + reach];
}

/**
 * The baked cuttings as an index:
 * - `floorAt(x, z)` the cutting floor inside a corridor (from the far carriageway edge out to the wall line), else null
 * - `liftAt(x, z, y)` the ground height lifted to the top of the wall from one grid cell inside the wall out to the probe, not within
 *   `endClear` m of the open road past the cutting's ends (#2834: the page passes CUTTING.endClear; 0, the default, lifts up to the end)
 * - `seatAt(x, z, corners, grounds)` the heights the triangle's `corners` (`[x, y, z]`, y as the grid holds it) count with for the
 *   ground at (x, z) -- `grounds` their unlifted heights; null where (x, z) is not beside a corridor
 * - `groundAt(x, z, heightAt)` what a car stands on: the floor in the corridor, the top on the bench behind the wall, else null
 * - `mouthFloorAt(x, z, y)` the floor for a car at `y` in the first half metre of an underpass's mouth, else null (#2837)
 * - `behindOwnWall(x, z, id)` whether the ribbon of the road `id` runs under the bench behind its own cutting's wall there (#2837)
 * - `roadAt(x, z, heightAt, id, road)` what the ribbon of the road `id` lies on: `groundAt`, but the floor all over its own ramp (#2773)
 *   and its own level where it runs on the bench over another road's floor (#2762)
 * - `shoulderAt(x, z, y, road, groundAlong)` the ribbon height `y`, held to CUTTING.shoulder off the road's centre line (#2762)
 * - `wallsNear(x, z, r)` the collision rings of the walls around the point
 * - `shapesAt(x, z)` the shapes the terrain around the point is cut along, each `{ ring, drops }` as zuerich-tunnels.js gives them
 * - `rampRingsIn([x0, z0, x1, z1])` the corridors no sidewalk lies in there (the underpasses' ramps, walls without a pavement) as rings, `inRamp(x, z)` whether one holds the point
 * - `inBox(box)` the sample steps whose midpoint lies in the box, as `{ cutting, k }` -- one tile draws each of them
 * - `cuttings` the cuttings themselves
 * An empty index answers null or nothing everywhere and `liftAt` gives `y` back, so a page without data/cuttings.json behaves
 * exactly as it did before.
 */
export function createCuttingIndex(cuttings = [], { endClear = 0 } = {}) {
  const steps = cuttingSteps(cuttings);
  const stepCells = keyedCells(steps, stepBox);
  const shapeCells = keyedCells(steps.flatMap(corridorShapes),
    (shape) => ringBox(shape.ring).map((value, k) => (k < 2 ? value - SHAPE_PAD : value + SHAPE_PAD)));
  const wallGrid = makeGrid(CUTTING.cell);
  for (const step of steps.filter((item) => item.wall >= CUTTING.minWall)) {
    const ring = wallRing(step);
    gridAdd(wallGrid, ...ringBox(ring), ring);
  }

  // The hits of the last points asked about (#2845): a sidewalk's kerb and slab, a ribbon's shoulder and the corners of a cut
  // triangle ask for the same few points again and again. The lists are shared: nobody writes to one.
  const lately = Array.from({ length: LATELY }, () => ({ x: NaN, z: NaN, hits: NOTHING }));
  let oldest = 0;

  const hitsAt = (x, z) => {
    const here = stepCells.get(cellKey(x, z));
    if (!here) return NOTHING;
    for (let i = 0; i < LATELY; i++) if (lately[i].x === x && lately[i].z === z) return lately[i].hits;
    note('cutStep', here.length);
    const out = [];
    for (let i = 0; i < here.length; i++) {
      const hit = hitOn(here[i], x, z) ?? hitAtJoint(here[i], x, z);
      if (hit !== null) out.push(hit);
    }
    const slot = lately[oldest];
    oldest = (oldest + 1) % LATELY;
    slot.x = x;
    slot.z = z;
    slot.hits = out;
    return out;
  };

  // the nearest centre line wins where two cuttings overlap (both sides of a trench, two carriageways)
  function floorAt(x, z) {
    let best = null;
    for (const hit of hitsAt(x, z)) {
      if (hit.lat < -hit.far || hit.lat > hit.foot) continue;
      if (best === null || Math.abs(hit.lat) < Math.abs(best.lat)) best = hit;
    }
    return best === null ? null : best.floor;
  }

  // #2837: the floor a car at the height `y` stands on in the mouth of an underpass, up to OVERHANG m past the ramp's first sample. A ramp rarely leaves the tube quite square, and
  // in the wedge between the two, a few centimetres wide, there was no floor: a car that came through it stood up on the square, 5 m higher.
  function mouthFloorAt(x, z, y) {
    for (const step of stepCells.get(cellKey(x, z)) ?? NOTHING) {
      if (!step.cutting.mouth || step.k !== 0) continue;
      const along = ((x - step.ax) * (step.bx - step.ax) + (z - step.az) * (step.bz - step.az)) / step.length;
      const lat = (x - step.ax) * step.nx + (z - step.az) * step.nz;
      if (along <= 0 && along >= -OVERHANG && lat >= -farAt(step.cutting, 0) && lat <= step.cutting.hw + kerbAt(step.cutting, 0)
        && y >= step.floorA - BELOW && y < step.floorA + UNDERPASS.keep) return step.floorA;
    }
    return null;
  }

  // The top of the wall over the point, where it stands behind one: from the carriageway edge (hw) out to the probe the top
  // was read at. #2621 (cause B): a grid point INSIDE the carriageway is never lifted -- the corridor clip ends square at a
  // dead end, and lifted corners there climbed out of the road as a shard of terrain. From hw out, the grid points' triangles
  // straddle the wall line (hw + kerb), so lifting them keeps the cut piece behind it flat on top instead of sagging into the
  // cutting.
  // #2834: m from a point behind the wall to the carriageway's edge past the cutting's nearer end, where no corridor cuts the ground. A
  // grid point closer than a cell's diagonal shares a triangle with that open road: lifted, it drew a shard of ground from the top of
  // the wall down over the carriageway (3.1 m at the Brandschenkesteig).
  // #2858: past an end that a hill portal's wing carries on (`wing`) there is no open road.
  const toOpenRoad = ({ step, u, lat }) => Math.hypot(lat - step.cutting.hw,
    Math.min(step.cutting.wing?.[0] ? Infinity : step.before + u * step.length, step.cutting.wing?.[1] ? Infinity : step.rest - u * step.length));
  const insideWall = (hw, foot) => Math.min(hw, foot);
  const behindWall = (hw, foot) => foot + 1e-9;

  function topOver(x, z, from, clearOfOpenRoad = 0) {
    let best = null;
    for (const hit of hitsAt(x, z)) {
      const { hw } = hit.step.cutting;
      if (hit.top < hit.floor || toOpenRoad(hit) < clearOfOpenRoad) continue;   // #2837: the paved strip to a twin (top under its floor) has no bench
      if (hit.lat < from(hw, hit.foot) || hit.lat > hw + CUTTING.probe) continue;
      if (best === null || hit.top > best) best = hit.top;
    }
    return best;
  }

  function groundAt(x, z, heightAt) {
    const floor = floorAt(x, z);
    if (floor !== null) return floor;
    const top = topOver(x, z, behindWall);
    return top === null ? null : Math.max(heightAt(x, z), top);
  }

  // #2773: what the ribbon of the road `id` lies on: `groundAt`, but the ribbon of the cutting's own street (#2837: not only an underpass's)
  // keeps to the floor
  // where the wall stands nearer than its edge and where its line runs a step into the mouth, or it climbed the wall.
  // #2762: and the ribbon of a street up on the bench (`road`, its `pts`) lies on the bench where its edge reaches over the wall.
  function roadAt(x, z, heightAt, id, road = null) {
    const here = stepCells.get(cellKey(x, z));
    if (!here) return null;   // no cutting reaches this cell: neither a floor nor a bench (floorAt, groundAt)
    note('cutStep', here.length);
    for (const step of here) {
      const { cutting, k } = step;
      if (!ownsRoad(cutting, id)) continue;
      const along = ((x - step.ax) * (step.bx - step.ax) + (z - step.az) * (step.bz - step.az)) / step.length;
      const lat = (x - step.ax) * step.nx + (z - step.az) * step.nz;
      if (!cutting.roads && lat < 0) continue;   // past a street cutting's far edge the ribbon meets the ground beside it
      if (Math.abs(lat) > cutting.hw + OVERHANG || along > step.length || along < (cutting.mouth && k === 0 ? -OVERRUN : 0)) continue;
      return step.floorA + (step.floorB - step.floorA) * Math.max(0, along / step.length);
    }
    const floor = floorAt(x, z);
    const level = floor === null || !road?.pts ? null : levelBeside(road, x, z, heightAt);
    if (level !== null && level - floor > CUTTING.bench) return level;
    return groundAt(x, z, heightAt);
  }

  // #2837: whether (x, z) lies on the strip of the road `id` behind the wall of its own cutting, where that stands inside the carriageway's edge
  // (`kerbs`): the ribbon runs on under the bench there, out of sight.
  const behindOwnWall = (x, z, id) => hitsAt(x, z)
    .some((hit) => ownsRoad(hit.step.cutting, id) && hit.lat > hit.foot && hit.lat <= hit.step.cutting.hw + OVERHANG);

  // #2762: the height `y` of a ribbon's point, held to CUTTING.shoulder off its own centre line's (`groundAlong(x, z)`) near a cutting: the
  // 4 m grid slants down into the trench under the edge of the street beside it, and the edge folded with it (2 m at the Bucheggstrasse).
  function shoulderAt(x, z, y, road, groundAlong) {
    if (!road?.pts || !stepCells.has(cellKey(x, z))) return y;
    const { gap, at } = nearestOnLine(road.pts, x, z);
    // and over the ground's creases between two rows of it, or the ground shows through the carriageway
    const r = CUTTING.crease;
    const around = Math.max(...[[r, 0], [-r, 0], [0, r], [0, -r]].map(([dx, dz]) => groundAlong(x + dx, z + dz)));
    return Math.max(y, Math.min(around, y + CUTTING.creaseLift), groundAlong(...at) - CUTTING.shoulder * gap);
  }

  // The ground on a road's own centre line at the place nearest (x, z): the floor of the cutting that runs along it, where one does.
  function levelBeside({ pts }, x, z, heightAt) {
    const best = nearestOnLine(pts, x, z);
    const along = hitsAt(...best.at).find((hit) => Math.abs(hit.lat) < ON_LINE);
    return along ? along.floor : heightAt(...best.at);
  }

  function liftAt(x, z, y) {
    const top = topOver(x, z, insideWall, endClear);
    return top === null ? y : Math.max(y, top);
  }

  // Whether a hit lies on a corridor's END edge: the first step at its start (u 0) or the last at its end (u 1).
  // The clip puts the split's points exactly there, so u is 0 or 1 to within rounding.
  const atEndEdge = (hit) => (hit.u < 1e-6 && hit.step.k === 0)
    || (hit.u > 1 - 1e-6 && hit.step.k === hit.step.cutting.pts.length - 2);

  // What lies at (x, z), for seatAt: whether it is ground beside a corridor at all (`beside`), and the cuttings whose wall it is behind.
  function sidesAt(x, z) {
    const behind = [];
    let beside = false;
    for (const hit of hitsAt(x, z)) {
      const { step: { cutting }, lat, foot, far } = hit;
      if (lat <= SEAT_SLACK - far) beside = true;
      // #2621 (cause B): a point on a corridor's END edge inside the carriageway is ground beside the corridor, not a
      // lifted corner of it. The clip ends square at a dead end, and the kept corner pieces behind that edge belong to
      // the road: seating them onto their own ground keeps a lifted interpolation from standing a shard over it.
      if (atEndEdge(hit) && Math.abs(lat) < cutting.hw) {
        beside = true;
        continue;
      }
      if (lat < foot - SEAT_SLACK || lat > cutting.hw + CUTTING.probe) continue;
      beside = true;
      behind.push(cutting);
    }
    return { beside, behind };
  }

  // The height of the grid point `corner` as the ground on the far side of the corridor (`behind` empty) or behind a wall reads it.
  function cornerAs([x, y, z], ground, behind) {
    const inside = hitsAt(x, z).filter(({ lat, foot, far }) => lat >= -far && lat <= foot);
    if (inside.length === 0) return y;
    const tops = inside.filter(({ step }) => behind.includes(step.cutting)).map(({ top }) => top);
    return Math.max(ground, topOver(x, z, behindWall) ?? ground, ...tops);
  }

  function seatAt(x, z, corners, grounds) {
    const { beside, behind } = sidesAt(x, z);
    return beside ? corners.map((corner, k) => cornerAs(corner, grounds[k], behind)) : null;
  }

  function inBox(box) {
    const out = [];
    for (const step of steps) {
      const mx = (step.ax + step.bx) / 2;
      const mz = (step.az + step.bz) / 2;
      if (mx < box.x0 || mx >= box.x1 || mz < box.z0 || mz >= box.z1) continue;
      out.push({ cutting: step.cutting, k: step.k });
    }
    return out;
  }

  // #2773: the corridors of the underpasses' ramps, a baked cutting that carries one on included: no sidewalk lies in there. #2762: nor
  // where the wall stands nearer than the back of the pavement, or the upper street's sidewalk hung down over the wall.
  const rampCells = keyedCells(steps.filter(({ cutting, k }) => cutting.ramp || Math.min(kerbAt(cutting, k), kerbAt(cutting, k + 1)) < CUTTING.kerb).flatMap(corridorShapes), (shape) => ringBox(shape.ring));

  return {
    cuttings,
    steps,
    rampRingsIn: ([x0, z0, x1, z1]) => {
      const out = new Set();
      for (let i = Math.floor(x0 / CUTTING.cell); i <= Math.floor(x1 / CUTTING.cell); i++) {
        for (let j = Math.floor(z0 / CUTTING.cell); j <= Math.floor(z1 / CUTTING.cell); j++) {
          for (const shape of rampCells.get(i * SPAN + j) ?? NOTHING) out.add(shape.ring);
        }
      }
      return [...out];
    },
    inRamp: (x, z) => (rampCells.get(cellKey(x, z)) ?? NOTHING).some((shape) => pointInRing(x, z, shape.ring)),
    floorAt,
    liftAt,
    seatAt,
    groundAt,
    mouthFloorAt,
    behindOwnWall,
    roadAt,
    shoulderAt,
    inBox,
    wallsNear: (x, z, r) => [...gridQuery(wallGrid, x, z, r)],
    shapesAt: (x, z) => shapeCells.get(cellKey(x, z)) ?? NOTHING
  };
}

/** The sample step `k` of a cutting, as the meshes read it: the corridor corners, the wall feet and the heights. */
export const cuttingStep = (cutting, k) => stepOf(cutting, k);
