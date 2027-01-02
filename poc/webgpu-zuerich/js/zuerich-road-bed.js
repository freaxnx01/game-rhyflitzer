// PoC Zürich (#1877): the ground under the streets. A road ribbon is lifted vertex by vertex onto the ground, so where the 4 m
// height grid carries a hillside's slope straight through the street the drawn ground banks up across the carriageway and clips
// the car (#1864 rolled the body, the terrain still wins). Here the grid points near every drivable ground road are set to the
// road's seat -- the ground along its centre line, smoothed -- so the ground across the carriageway is level, and beyond the strip
// the ground as it is, pulled to the seat by a fade that dies out: baked into data/road-bed.json by tools/road-bed.mjs and written
// into a tile's
// heights when it is loaded (gradeTile), after the rail bed, so the drawn ground, the ribbons, the car and the patrol all read
// the same heights. Baked, not computed at runtime, for the same reason as the rail bed (#2503): a grid point on a tile edge
// answers to the roads of both tiles, and the neighbour may not be loaded. Only roads the car itself drives are treated
// (isDrivable, zuerich-patrol-route.js: the pedestrian ways of the Altstadt and the ETH terraces included, footways and steps
// not); bridges, areas and those narrower than the car keep the ground they stand on, streets that own a cutting keep theirs
// along the cutting's runs (the walls handle those, #1989; past every run the road is bedded like any other, #2684), and so
// does any point the rail bed already owns or a near-surface tube's corridor. Only stretches the ground actually banks
// across are treated -- the same crossfall the patrol's roadCrossfall reads, under its threshold -- so a street that lies level
// on its hill contributes nothing. #2656: a baked bridge deck casts a shadow the bed respects -- the deck and its
// piers were baked from the ungraded ground, so no road's strip or fade moves a point in a deck's end zone, and under
// the deck proper no claim rises to within ROAD_BED.deckClear of the deck. Pure: no three.js, no DOM.
import { densified, pointInRing } from './zuerich-geom.js';
import { isDrivable } from './zuerich-patrol-route.js';
import { CUTTING, DRIVABLE, kerbAt, tubeOwnsGround } from './zuerich-cuttings.js';
import { eachPointNear } from './zuerich-rail-bed.js';
import { arcLengths, profileAlong } from './zuerich-bridges.js';
import { gradedHeightAt } from './zuerich-portal-batter.js';
import { SMEAR } from './zuerich-tunnels.js';

export const ROAD_BED = Object.freeze({
  hold: 4,          // m beyond half the carriageway's width the strip runs (one grid step, so every triangle under the
                    // ribbon has all three corners on the strip); added to half the road's width per road
  fadePer: 18,      // m of fade per m of offset between the seat and the ground: the pull on the ground past the strip
                    // dies out over this multiple of how far the ground stands off the seat. The fade's slope is its
                    // inverse, so this also bounds the tilt it can give a street that crosses it: under a eighteenth
                    // per m the patrol's crossfall stays quiet (#1877 review: at a ninth the ETH terrace ways read
                    // banked by their neighbours' fades)
  fadeMin: 8,       // m: even a small offset fades over at least this (a hairpin's worth of smooth)
  fadeMax: 36,      // m: and a big one over at most this (a cliff is a cutting's job, not the bed's)
  reach: 45,        // m from the centre line the ground is moved at most (the strip's hold plus the widest fade)
  blend: 30,        // m of distance difference over which the two nearest roads' terraces blend where their claims meet:
                    // two ways a hillside apart would otherwise step from one seat to the other at their tie line, and
                    // the 4 m triangles fold such a step into a wall right through the cells of both corridors
  smooth: 3,        // samples either side the seat is averaged over
  sample: 2,        // m between the centre line samples
  hot: 0.12,       // m per m of crossfall between the carriageway edges from which a sample is treated: the gap to
                    // the patrol's THRESHOLDS.crossfall (0.1) below is the fade's tilt budget (1/fadePer under it)
  pad: 12,          // m along the road before and after such a sample the treatment runs on (the sweep of #1877 runs 12 m
                    // each way from a cell, bends included)
  maxMove: 3,       // m one point under the carriageway (within half its width of the centre line) may move by; more and
                    // the road is left alone and named (a retaining wall is a cutting's job, #1989). The overhang out to
                    // `hold` and the fade beyond are not bound: they are the terrace itself, and #1877's streets need them
  least: 0.1,       // m: a point moved by less is left out: the drawn surface then stays within this of the terrace, well
                     // under the patrol thresholds that read it (#1877 needs the file small more than exact)
  deckClear: 2.0,   // m under a bridge deck's surface the bed may raise the ground to at most (#2656): SLAB.road 1.0 +
                    // PIER.bedSink 0.6 leaves a pier column 1.58 m tall where the cap binds, over PIER_COLUMN.side 1.4
                    // (zuerich-bridge-mesh.js), so checkPier keeps reading it as a column
  flat: 0.1,        // m per m of crossfall over which the bed has banked a carriageway (#2657): mirrors the patrol's
                    // THRESHOLDS.crossfall (zuerich-patrol-checks.js, not imported: it pulls in the page's world)
  guard: 4,         // m past half a protected road's width where its own ground decides alone (#2657): one grid step, like
                    // `hold`, so every triangle under the carriageway's edges has all its corners kept (at half a step,
                    // the measured first bake, the corners past it still read the neighbour and 64442901 kept 0.15)
  keepFade: 8,      // m past the guard over which a protected road's own ground fades back into the neighbours' terrace:
                    // two grid steps (at 2 m the kept ground met a terrace 1.5 m lower within one cell, and the #1877
                    // sweep sank the car 0.58 m at the Niederdorf spot 97.9, -43.4)
  run: 4,           // m a bed-made bank must run along the road (two samples in a row) before it is protected (#2657): a
                    // bank at one sample is a junction's corner, no finding (the patrol's CROSSFALL_RUN is 6 m), and
                    // restoring the raw ground for it brought the hill back at #1877 cell 6,-17 (the car sank 0.35 m
                    // beside service road 292550778). At 6 m one more road was left banked (64 against 61 made by the bed)
  guardPad: 6,      // m along the road before and after a sample the bed banked that the protection runs on (#2657)
  lift: 1.2,        // m the bed may move a road's own centre line before that road's level decides alone (#2762): the seat is the
                    // centre line's own ground, so a bigger move is a neighbour on another level pulling it off -- the strips of two
                    // ways 8 to 10 m apart in the north interchange stand 4 to 5 m apart in height
  liftKeep: 0.4,    // m of such a move down to which a stretch that started carries on, or the level changed back and forth along it
  drawn: 0.25,      // m the other claims may move a road's own centre line before it claims its own height there, level across or not (#2868): the
                    // patrol's THRESHOLDS.sinking. Measured at 0.1 it mended no more of the creased spots
  apart: 5,         // m between two centre lines side by side under which they share one level: the diagonal of a grid cell, about
  beside: 0.8,      // |cos| between two lines from which they run side by side
  jump: 0.5,        // m off the chord 6 m either side from which a road's own raw ground is no level to keep (#2762)
  level: 0.5,       // m two roads' terraces may differ by at a point and still count as one level (#2762)
  cutHold: 3        // m from a sample of the road's own cutting run within which a segment of its line stays held (#2684):
                    // the run samples are the road's own centre line, 2 m apart like `sample`, so 3 m holds exactly the
                    // run -- measured, all frame gates pass with it, and the cutting's walls and floor keep their ground
});

/** The road ids the last roadBedPoints call left alone because a point would have moved more than ROAD_BED.maxMove. */
export const roadBedSkipped = new Set();

const ON_RUN = 0.5; // m off a run's line a sample of its road may lie: both follow the street's centre line (#2837)
const BUMP = 3;   // samples either side the chord of a jump is drawn over: 6 m, as the patrol's roadBump

const round2 = (value) => Math.round(value * 100) / 100 + 0;
const halfWidth = (road) => Math.max(road.w || 4, 2.5) / 2;

function segmentGap(px, pz, [ax, az], [bx, bz]) {
  const [dx, dz] = [bx - ax, bz - az];
  const span = dx * dx + dz * dz;
  const u = span === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / span));
  return Math.hypot(px - (ax + dx * u), pz - (az + dz * u));
}

const nearRing = (ring, x, z, reach) => ring.some((point, k) => segmentGap(x, z, ring[k === 0 ? ring.length - 1 : k - 1], point) <= reach);

// The lattice points (as `i,j`) the bed leaves to the water (#1877 review: the quays' terraces raised the carved bed of the
// Limmat over its surface): inside a ring of `water` (global.json's bodies) or within one cell's diagonal of its outline --
// every corner of a triangle that holds a point of the water, so the drawn bed under the water never changes.
function waterPoints(water, lattice) {
  const reach = lattice.step * Math.SQRT2;
  const wet = new Set();
  for (const ring of water.flatMap((body) => body.rings)) {
    const xs = ring.map(([x]) => x);
    const zs = ring.map(([, z]) => z);
    const [i0, i1] = [Math.ceil((Math.min(...xs) - reach - lattice.x0) / lattice.step), Math.floor((Math.max(...xs) + reach - lattice.x0) / lattice.step)];
    const [j0, j1] = [Math.ceil((Math.min(...zs) - reach - lattice.z0) / lattice.step), Math.floor((Math.max(...zs) + reach - lattice.z0) / lattice.step)];
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const [x, z] = [lattice.x0 + i * lattice.step, lattice.z0 + j * lattice.step];
        if (pointInRing(x, z, ring) || nearRing(ring, x, z, reach)) wet.add(`${i},${j}`);
      }
    }
  }
  return wet;
}

// #2654: the lattice points (as `i,j` -> the floor) within the hold of a street cutting's run (`cuttings`, data/cuttings.json:
// its centre line samples [x, z, floor, top], half width and side) on the corridor's side of its wall line. Its road claims
// none of its own, so a neighbour's fade used to claim them -- the Hirschengraben's pulled the Seilergraben's carriageway 4 m
// up its bank, over a ribbon that lies on the cutting floor. They take the floor instead, the seat the ribbon lies on, unless
// another road's own strip lies there (a side street's mouth, a twin); behind the wall line the bench is the wall's (the
// cuttings lift the drawn ground there).
function cuttingFloors(cuttings, lattice) {
  const floors = new Map();   // key -> { distance, y, hw }
  for (const cutting of cuttings) {
    const pts = cutting.pts ?? [];
    const hold = cutting.hw + ROAD_BED.hold;
    const line = { pts, ys: pts.map((p) => p[2]) };
    for (let k = 1; k < pts.length; k++) {
      eachPointNear(line, k, hold, lattice, (i, j, distance, floor) => {
        const [x, z] = [lattice.x0 + i * lattice.step, lattice.z0 + j * lattice.step];
        if (cutting.side * lateralOf(pts[k - 1], pts[k], x, z) > cutting.hw + kerbAt(cutting, k) || pastTheEnds(pts, x, z)) return;
        const key = `${i},${j}`;
        const found = floors.get(key);
        if (!found || distance < found.distance) floors.set(key, { distance, y: floor, hw: cutting.hw, roads: cutting.roads ?? [cutting.road] });
      });
    }
  }
  return floors;
}

// #2834: the lattice points (as `i,j`) behind the wall of one cutting's run, within ROAD_BED.reach of its centre line and beside the run, not
// past its ends: the bench. The road in the cutting claims none of it. Its open stretch past the run's end reached round the wall and dug
// the bench down to the street's level (6.5 m behind the Beckenhofstrasse's wall), so the wall stood free with a pit behind it.
function benchOf(cutting, lattice) {
  const pts = cutting.pts ?? [];
  const nearest = new Map();   // key -> { distance, behind }
  for (let k = 1; k < pts.length; k++) {
    eachPointNear({ pts, ys: pts.map(() => 0) }, k, ROAD_BED.reach, lattice, (i, j, distance) => {
      const key = `${i},${j}`;
      if (nearest.get(key)?.distance <= distance) return;
      const [x, z] = [lattice.x0 + i * lattice.step, lattice.z0 + j * lattice.step];
      const behind = cutting.side * lateralOf(pts[k - 1], pts[k], x, z) > cutting.hw + kerbAt(cutting, k);
      nearest.set(key, { distance, behind, x, z });
    });
  }
  return [...nearest].filter(([, { behind, x, z }]) => behind && !pastTheEnds(pts, x, z)).map(([key]) => key);
}

// #2656: the shadow a baked bridge deck (`decks`, tile.bridges.pieces) casts on the bed: Map `${i},${j}` -> { cap, end }.
// The deck heights and its piers were baked from the ungraded ground, so within the piece's hold (`hw` + ROAD_BED.hold) of
// its centre line no road may move the ground in the deck's end zone (`end`: t within ROAD_BED.hold of the deck proper's
// `runs` edges or on the run-on stretches past them, plus every grid point within one cell diagonal of an end point, so all
// four corners of the cell heightAt reads at the joint stay put); under the deck proper a claim is capped at `cap` =
// profileAlong(t) - ROAD_BED.deckClear -- the bed may lower the ground there, or raise it while it stays that far under the
// deck. Where pieces overlap the lowest cap wins, and any end zone wins.
function deckShadow(decks, lattice) {
  const shadow = new Map();
  const markEnd = (key) => {
    const found = shadow.get(key);
    if (found) found.end = true;
    else shadow.set(key, { cap: -Infinity, end: true });
  };
  for (const piece of decks) {
    const ys = arcLengths(piece.pts);
    for (let k = 1; k < piece.pts.length; k++) {
      eachPointNear({ pts: piece.pts, ys }, k, piece.hw + ROAD_BED.hold, lattice, (i, j, _, t) => {
        const key = `${i},${j}`;
        if (t < piece.runs[0] + ROAD_BED.hold || t > piece.runs[1] - ROAD_BED.hold) {
          markEnd(key);
          return;
        }
        const cap = profileAlong(piece, t) - ROAD_BED.deckClear;
        const found = shadow.get(key);
        if (!found) shadow.set(key, { cap, end: false });
        else if (!found.end) found.cap = Math.min(found.cap, cap);
      });
    }
    const near = lattice.step * Math.SQRT2;
    for (const end of [piece.pts[0], piece.pts[piece.pts.length - 1]]) {
      for (let j = Math.ceil((end[1] - near - lattice.z0) / lattice.step); j <= Math.floor((end[1] + near - lattice.z0) / lattice.step); j++) {
        for (let i = Math.ceil((end[0] - near - lattice.x0) / lattice.step); i <= Math.floor((end[0] + near - lattice.x0) / lattice.step); i++) {
          if (Math.hypot(lattice.x0 + i * lattice.step - end[0], lattice.z0 + j * lattice.step - end[1]) <= near) markEnd(`${i},${j}`);
        }
      }
    }
  }
  return shadow;
}

// Whether (x, z) lies past an open end of a run: the nearest place on the whole run is that end, and the point is beyond it.
// Past its ends the road has no floor. Asked of the whole run, not of one segment (#2726): the hold is wider than the 2 m
// between two samples, so the inner samples reach past the end too, and their floor used to stand there -- 0.5 m of crest
// across the Central junction below the Weinbergstrasse.
function pastTheEnds(pts, x, z) {
  const beyond = (end, inner) => (x - end[0]) * (end[0] - inner[0]) + (z - end[1]) * (end[1] - inner[1]) > 0;
  const nearest = (end) => {
    const gap = Math.hypot(x - end[0], z - end[1]);
    return pts.every((point, k) => k === 0 || segmentGap(x, z, pts[k - 1], point) >= gap - 1e-9);
  };
  const last = pts.length - 1;
  return (beyond(pts[0], pts[1]) && nearest(pts[0])) || (beyond(pts[last], pts[last - 1]) && nearest(pts[last]));
}

// The offset of (x, z) from the line through a and b, positive on the left of a -> b (the side +1 of a cutting).
function lateralOf([ax, az], [bx, bz], x, z) {
  const length = Math.hypot(bx - ax, bz - az) || 1;
  return ((x - ax) * -(bz - az) + (z - az) * (bx - ax)) / length;
}

// The floor of the road's own cutting `runs` at a point of its line, null past their ends.
function runFloorAt(runs, x, z) {
  for (const { pts = [] } of runs) {
    for (let k = 1; k < pts.length; k++) {
      const [[ax, az, from], [bx, bz, to]] = [pts[k - 1], pts[k]];
      const [dx, dz] = [bx - ax, bz - az];
      const u = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1);
      if (u >= 0 && u <= 1 && Math.hypot(x - ax - dx * u, z - az - dz * u) <= ON_RUN) return from + (to - from) * u;
    }
  }
  return null;
}

// The seat of one road: the ground along its centre line, sampled every ROAD_BED.sample m and averaged over ROAD_BED.smooth
// samples either side (the ends clipped into the window), so the strip does not follow every grid knuckle. NaN where no sample
// of the window knows the ground. #2762: at an open tunnel mouth the ground is the tunnel's floor, not the hill the grid smears over it.
// #2837: along the road's own cutting (`runs`) it is the cutting's floor: averaged over the raw ground there the seat stood 0.4 m off that floor
// at the run's end, a step across the street.
function seatsOf(road, heightAt, tunnels, runs = []) {
  const line = densified(road.pts, ROAD_BED.sample);
  const raw = line.map(([x, z]) => runFloorAt(runs, x, z) ?? tunnels?.roadFloorAt?.(x, z, heightAt(x, z), road, heightAt) ?? heightAt(x, z));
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

// The arc length of every sample of a sampled line from its first.
function arcsOf(line) {
  const arcs = [0];
  for (let i = 1; i < line.length; i++) {
    arcs.push(arcs[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  }
  return arcs;
}

// The crossfall at sample i of a sampled line on `ground`: the height difference of the two carriageway edges (`half` either
// side) over the road's width, read at the sample's own direction. NaN where the ground does not know an edge.
function crossfallAt(line, i, half, ground) {
  const [ax, az] = line[Math.max(0, i - 1)];
  const [bx, bz] = line[Math.min(line.length - 1, i + 1)];
  const length = Math.hypot(bx - ax, bz - az) || 1;
  const [nx, nz] = [-(bz - az) / length * half, (bx - ax) / length * half];
  const left = ground(line[i][0] + nx, line[i][1] + nz);
  const right = ground(line[i][0] - nx, line[i][1] - nz);
  if (!Number.isFinite(left) || !Number.isFinite(right)) return NaN;
  return Math.abs(left - right) / (2 * half);
}

// Per segment (i - 1, i) of a line with sample arcs `arcs`, whether it lies within `pad` of one of the arcs `at`.
const segmentsNear = (arcs, at, pad) => arcs.map((arc, i) => i > 0 && at.some((a) => a >= arcs[i - 1] - pad && a <= arc + pad));

// Per segment (i - 1, i) of the sampled line, whether it lies within ROAD_BED.pad of a sample the ground banks across by more
// than ROAD_BED.hot. Only these stretches are treated; the rest of the road keeps the ground it lies level on.
function treatedSegments(line, heightAt, road) {
  const half = halfWidth(road);
  const arcs = arcsOf(line);
  return segmentsNear(arcs, arcs.filter((_, i) => crossfallAt(line, i, half, heightAt) > ROAD_BED.hot), ROAD_BED.pad);
}

// #2684: per segment (i - 1, i) of a road's sampled line, whether it lies within ROAD_BED.cutHold of one of its own
// cutting runs (`runs`, the cuttings of cutting.road === road.id): the stretch its run's walls and floor own, where the
// road claims nothing of its own (cuttingFloors keeps the ground there, #2654). A run is its samples' polyline, the same
// segments the floors walk -- and the runs are the road's own centre line samples, 2 m apart like `sample`, so 3 m holds
// exactly the run. Past every run the road is an ordinary bed road -- its neighbours' strips and fades used to take its
// open stretch over (the Urania helix foot).
function heldByOwnRuns(line, runs) {
  return line.map((_, k) => k > 0 && runs.some((run) => {
    const pts = run.pts ?? [];
    for (let s = 1; s < pts.length; s++) {
      if (segmentGap(line[k - 1][0], line[k - 1][1], pts[s - 1], pts[s]) <= ROAD_BED.cutHold) return true;
      if (segmentGap(line[k][0], line[k][1], pts[s - 1], pts[s]) <= ROAD_BED.cutHold) return true;
    }
    return false;
  }));
}

// #2821: per segment (i - 1, i), whether the road runs in a tunnel's tube there, on past TLM's mouth: the ground over it is the hill's, and
// the road neither claims it nor holds a level on it.
const inTubeRun = (line, road, tunnels) => {
  const inside = line.map(([x, z]) => (tunnels?.runFloorAt?.(x, z, road) ?? null) !== null);
  return line.map((_, k) => k > 0 && inside[k - 1] && inside[k]);
};

// Whether flag i lies in a run of at least `least` consecutive set flags.
function inRun(flags, i, least) {
  if (!flags[i]) return false;
  let [first, last] = [i, i];
  while (first > 0 && flags[first - 1]) first--;
  while (last < flags.length - 1 && flags[last + 1]) last++;
  return last - first + 1 >= least;
}

/**
 * #2657: per segment (i - 1, i) of `line` (the road's centre line sampled every ROAD_BED.sample m), whether the road's own
 * carriageway is protected in the second pass: it lies within ROAD_BED.guardPad of a sample that banks over ROAD_BED.flat on
 * `gradedAt` (the ground with the first pass's points) but not on `rawAt` (the ground as loaded) -- a bank the bed made,
 * over a run of at least ROAD_BED.run --
 * and not within ROAD_BED.pad of a sample where `rawAt` banks over ROAD_BED.hot (there the bank is the road's own terrace's
 * transition, and its own treatment decides).
 */
export function bedBankedSegments(road, line, rawAt, gradedAt) {
  const half = halfWidth(road);
  const arcs = arcsOf(line);
  const raw = line.map((_, i) => crossfallAt(line, i, half, rawAt));
  const banked = line.map((_, i) => crossfallAt(line, i, half, gradedAt) > ROAD_BED.flat && !(raw[i] > ROAD_BED.flat));
  const made = arcs.filter((_, i) => inRun(banked, i, ROAD_BED.run / ROAD_BED.sample));
  const own = segmentsNear(arcs, arcs.filter((_, i) => raw[i] > ROAD_BED.hot), ROAD_BED.pad);
  return segmentsNear(arcs, made, ROAD_BED.guardPad).map((near, i) => near && !own[i]);
}

/**
 * #2762: per segment (i - 1, i) of `line`, whether the road's own level is protected in the second pass: it lies within
 * ROAD_BED.guardPad of a stretch the first pass's points moved by more than ROAD_BED.lift, carried on while they move it by more than
 * ROAD_BED.liftKeep, not within it of a sample where the raw ground jumps by more than ROAD_BED.jump (a wall the grid smears across a
 * lane is no level to keep; `overJumps` keeps it all the same), and on no stretch with a sample `crowded(i)` names (liftedRoads).
 * #2834: `limitAt(i)` is the move from which such a stretch starts at a sample, where ROAD_BED.lift is too much (liftedRoads).
 */
export function bedLiftedSegments(line, rawAt, gradedAt, crowded = () => false, overJumps = false, limitAt = () => ROAD_BED.lift) {
  const arcs = arcsOf(line);
  const raw = line.map(([x, z]) => rawAt(x, z));
  const moved = line.map(([x, z], i) => Math.abs(gradedAt(x, z) - raw[i]));
  const lifted = moved.map((by, i) => by > limitAt(i));
  if (!lifted.some(Boolean)) return line.map(() => false);
  for (let i = 1; i < moved.length; i++) lifted[i] ||= lifted[i - 1] && moved[i] > ROAD_BED.liftKeep;
  for (let i = moved.length - 2; i >= 0; i--) lifted[i] ||= lifted[i + 1] && moved[i] > ROAD_BED.liftKeep;
  const jumps = (i) => !overJumps && i >= BUMP && i + BUMP < raw.length && Math.abs(raw[i] - (raw[i - BUMP] + raw[i + BUMP]) / 2) > ROAD_BED.jump;
  const near = segmentsNear(arcs, arcs.filter((_, i) => lifted[i]), ROAD_BED.guardPad);
  const broken = segmentsNear(arcs, arcs.filter((_, i) => near[i] && jumps(i)), ROAD_BED.guardPad);
  const kept = near.map((flag, i) => flag && !broken[i]);
  for (let from = 1; from < kept.length; from++) {   // a stretch crowded anywhere is left out whole: half of it would step
    if (!kept[from]) continue;
    let to = from;
    while (to + 1 < kept.length && kept[to + 1]) to++;
    let free = true;
    for (let i = from - 1; free && i <= to; i++) free = !crowded(i);
    if (!free) kept.fill(false, from, to + 1);
    from = to;
  }
  return kept;
}

// The height the ground takes at `distance` from the centre line whose seat is `seat`: the seat within the strip, then the
// ground as it is, pulled to the seat by a fade that dies out over ROAD_BED.fadePer times its own offset from the seat
// (between fadeMin and fadeMax) -- lowered on the hill side, raised on the valley side, never moved at all at its far end.
function terraceAt(seat, ground, distance, hold) {
  const fade = Math.max(ROAD_BED.fadeMin, Math.min(ROAD_BED.fadeMax, ROAD_BED.fadePer * Math.abs(seat - ground)));
  const pull = Math.max(0, 1 - Math.max(0, distance - hold) / fade);
  return ground + (seat - ground) * pull;
}


// Whether a road is one the bed considers at all: a drivable ground road with a line, not a bridge or an area. #2684: a road
// in `cuttingRoads` is considered only when its runs are passed -- along them heldByOwnRuns holds its stretch, past them it is
// an ordinary bed road; without its runs it keeps today's whole-road hold (the walls handle those, #1989).
const bedRoad = (cuttingRoads, runsOf) => (road) => !road.bridge && !road.area && (road.layer ?? 0) === 0 && isDrivable(road)
  && (!cuttingRoads.has(road.id) || runsOf.has(road.id)) && (road.pts?.length ?? 0) >= 2;

// Keeps the two nearest claims per point in `claim` (`${i},${j}` -> [nearest, second]).
function putClaim(claim, key, point) {
  const found = claim.get(key);
  if (!found) {
    claim.set(key, [point]);
    return;
  }
  if (point.distance < found[0].distance) found.unshift(point);
  else if (found.length < 2 || point.distance < found[1].distance) found.push(point);
  if (found.length > 2) found.sort((a, b) => a.distance - b.distance).length = 2;
}

// #2834: the hills over the tunnels the road runs into. It does not dig into them: its seat at the mouth is the tunnel's floor, up to 14 m
// under the hill, and its strip and fade pulled the hill's edge down to it (the Angererstrasse over the Ulmbergtunnel by 8 m, the hill
// between the Uetlibergtunnel's tubes by 11 m).
const hillsOf = (road, { heightAt, tunnels }) => tunnels?.hillsBehind?.(road, heightAt, ROAD_BED.reach + SMEAR) ?? [];

const hillShare = (hills, x, z) => hills.reduce((most, behind) => Math.max(most, behind(x, z)), 0);

// One road's claims on its stretches the ground banks across, or (`level`, #2868) on those that lie level and others move (drawnRoads), which
// reach as far as shareBeside does: its nearest point per lattice point (`mine`), and the most a point under its carriageway moves (`worst`).
function roadClaims(road, context, level = null) {
  const { heightAt, lattice, wet, floors, railOwned, tunnels, shadow, runsOf } = context;
  const { line, seats } = seatsOf(road, heightAt, tunnels, runsOf.get(road.id));
  // #2684: the road's own cutting runs hold their stretch -- the claims stop where the run's walls and floor begin
  const held = heldByOwnRuns(line, runsOf.get(road.id) ?? []);
  const inTube = inTubeRun(line, road, tunnels);
  const banked = treatedSegments(line, heightAt, road);
  const treated = banked.map((own, k) => (level ? level[k] && !own : own) && !held[k] && !inTube[k]);
  const half = halfWidth(road);
  const hold = half + ROAD_BED.hold;
  const reach = level ? half + ROAD_BED.guard + ROAD_BED.keepFade : ROAD_BED.reach;
  const behindWall = new Set((runsOf.get(road.id) ?? []).flatMap((run) => benchOf(run, lattice)));
  const hills = hillsOf(road, context);
  const mine = new Map();
  let worst = 0;
  for (let k = 1; k < line.length; k++) {
    if (!treated[k]) continue;
    eachPointNear({ pts: line, ys: seats }, k, reach, lattice, (i, j, distance, sample) => {
      const key = `${i},${j}`;
      const seat = ownSeat(floors, key, road, sample);
      const found = mine.get(key);
      if ((found && found.distance <= distance) || wet.has(key) || behindWall.has(key)) return;
      if (distance > hold && floors.has(key)) return;   // #2654: a road's own strip yes, its fade over a cutting floor no
      if (underTheWall(floors.get(key), seat, distance, half)) return;
      const [x, z] = [lattice.x0 + i * lattice.step, lattice.z0 + j * lattice.step];
      if (railOwned.has(`${x},${z}`)) return;
      const ground = heightAt(x, z);
      if (!Number.isFinite(ground) || !Number.isFinite(seat)) return;
      if (tubeOwnsGround(tunnels, x, z, seat) ) return;
      const onHill = seat < ground ? hillShare(hills, x, z) : 0;
      if (onHill >= 1) return;
      const shade = shadow.get(key);   // #2656: a deck's end zone is not moved at all, and under the deck proper no
      if (shade?.end) return;           // claim rises above the deck less deckClear
      const terrace = terraceAt(seat, ground, distance, hold);
      const own = distance > hold ? terrace + (ground - terrace) * onHill : terrace;   // its strip before the mouth is the road's all the same
      const y = shade ? Math.min(own, Math.max(ground, shade.cap)) : own;
      const move = Math.abs(y - ground);
      mine.set(key, { distance, x, z, y, move, id: road.id, half });
      if (distance <= half) worst = Math.max(worst, move);
    });
  }
  return { mine, worst };
}

// Whether (x, z) lies past the start of a protected run (segment k opens it) or past its end (segment k closes it): the
// keep claims reach sideways only, never along the road beyond the stretch guardPad already padded.
function pastTheRun(line, flags, k, x, z) {
  const [a, b] = [line[k - 1], line[k]];
  const along = (from) => (x - from[0]) * (b[0] - a[0]) + (z - from[1]) * (b[1] - a[1]);
  if (!flags[k - 1] && along(a) < 0) return true;
  return !flags[k + 1] && along(b) > 0;
}

// #2657: one road's keep claims on its protected stretches (`flags`, bedBankedSegments): its nearest distance per lattice
// point within its reach (half width + guard + keepFade) beside the stretch, with its half width. They hold no height of
// their own: the blend reads the ground there.
function keepClaims(road, flags, lattice, keep) {
  const line = densified(road.pts, ROAD_BED.sample);
  const half = halfWidth(road);
  const reach = half + ROAD_BED.guard + ROAD_BED.keepFade;
  const zeros = line.map(() => 0);
  for (let k = 1; k < line.length; k++) {
    if (!flags[k]) continue;
    eachPointNear({ pts: line, ys: zeros }, k, reach, lattice, (i, j, distance) => {
      if (pastTheRun(line, flags, k, lattice.x0 + i * lattice.step, lattice.z0 + j * lattice.step)) return;
      const key = `${i},${j}`;
      const found = keep.get(key);
      if (!found || distance < found.distance) keep.set(key, { distance, half, id: road.id });
    });
  }
}

// #2762: one road's level claims on the stretches a neighbour moved it off (`flags`, bedLiftedSegments): its own terrace where the
// ground banks across it (a road left alone for its maxMove included), else the ground as it is, per lattice point within the same reach. Of two such roads the one whose carriageway is nearer has the point.
function levelClaims(road, flags, context, level) {
  const { heightAt, lattice, shadow, tunnels } = context;
  const { line, seats } = seatsOf(road, heightAt, tunnels, context.runsOf.get(road.id));
  const hills = hillsOf(road, context);
  const banked = treatedSegments(line, heightAt, road);
  const half = halfWidth(road);
  const reach = half + ROAD_BED.guard + ROAD_BED.keepFade;
  for (let k = 1; k < line.length; k++) {
    if (!flags[k]) continue;
    eachPointNear({ pts: line, ys: seats }, k, reach, lattice, (i, j, distance, sample) => {
      const [x, z] = [lattice.x0 + i * lattice.step, lattice.z0 + j * lattice.step];
      const key = `${i},${j}`;
      const seat = ownSeat(context.floors, key, road, sample);
      if (!Number.isFinite(seat) || pastTheRun(line, flags, k, x, z)) return;
      if (underTheWall(context.floors.get(key), seat, distance, half)) return;
      const found = level.get(key);
      if (found && !isNearer({ distance, half }, found)) return;
      const ground = heightAt(x, z);
      if (seat < ground && hillShare(hills, x, z) >= 1) return;
      const shade = shadow.get(key);
      const terrace = banked[k] ? terraceAt(seat, ground, distance, half + ROAD_BED.hold) : ground;
      level.set(key, { distance, half, id: road.id, overFloors: road.cls === 'motorway', y: shade ? Math.min(terrace, Math.max(ground, shade.cap)) : terrace });
    });
  }
}

// #2837: the seat a road claims a point with: the floor of its own cutting where the point lies beside that run. The strip of its last sample
// before the run reached past the run's end with that sample's seat, up to 0.4 m over the floor the ribbon lies on from there.
function ownSeat(floors, key, road, seat) {
  const floor = floors.get(key);
  return floor?.roads.includes(road.id) ? floor.y : seat;
}

// #2837: whether a point is the lower street's, not the one's up on the bench beside it with the seat `seat`: it lies on the carriageway of a run
// more than CUTTING.keep under that seat, and at least half a grid step past the upper carriageway (`distance` from its line, `half` wide), whose
// edge keeps its level. The upper street's strip reaches 4 m past that edge, over the wall, and stood 3 m of ridge between the Tunnelstrasse's two
// carriageways.
const PAST_EDGE = 2;   // m
const underTheWall = (floor, seat, distance, half) => floor !== undefined && seat - floor.y > CUTTING.keep
  && floor.distance <= floor.hw && distance - half >= PAST_EDGE;

// #2654: a cutting run's floor where no road's own strip lies (the only claims left on these points). A floor is a
// carriageway of its own (half Infinity), so no keep claim pulls it.
function addFloorClaims(claim, context) {
  const { heightAt, lattice, wet, floors, railOwned, tunnels, shadow } = context;
  for (const [key, { distance, y, hw }] of floors) {
    if (claim.has(key)) continue;
    const [i, j] = key.split(',').map(Number);
    const [x, z] = [lattice.x0 + i * lattice.step, lattice.z0 + j * lattice.step];
    const ground = heightAt(x, z);
    const shade = shadow.get(key);   // #2656: the same deck shadow as the roads' claims
    if (wet.has(key) || railOwned.has(`${x},${z}`) || !Number.isFinite(ground) || tubeOwnsGround(tunnels, x, z, y)) continue;
    if (shade?.end) continue;
    claim.set(key, [{ distance, x, z, y: shade ? Math.min(y, Math.max(ground, shade.cap)) : y, half: Infinity, hw }]);
  }
}

// The claims of one pass: `claim` (`${i},${j}` -> the two nearest treated claims) and `keep` (`${i},${j}` -> the nearest
// keep claim of a road `protect` (Map road -> bedBankedSegments) names), `level` (the same for a road `lifted`, Map road ->
// bedLiftedSegments, names), `own` (the nearest claim of a road `context.drawn` names). Fills `roadBedSkipped` anew.
function claimsOf(roads, context, protect, lifted = new Map()) {
  roadBedSkipped.clear();
  const claim = new Map();
  const keep = new Map();
  const level = new Map();
  const own = new Map();
  for (const road of roads) {
    if (context.drawn?.has(road)) {
      for (const [key, point] of roadClaims(road, context, context.drawn.get(road)).mine) {
        if (!own.has(key) || isNearer(point, own.get(key))) own.set(key, point);
      }
    }
    if (protect.has(road)) keepClaims(road, protect.get(road), context.lattice, keep);
    const { mine, worst } = roadClaims(road, context);
    if (lifted.has(road)) levelClaims(road, lifted.get(road), context, level);
    if (worst > ROAD_BED.maxMove) {
      roadBedSkipped.add(road.id);
      continue;
    }
    for (const [key, point] of mine) putClaim(claim, key, point);
  }
  addFloorClaims(claim, context);
  return { claim, keep, level, own };
}

// The share a keep claim has at its point: whole under its road's carriageway and ROAD_BED.guard past it, fading to none
// over ROAD_BED.keepFade; none where the nearest claim of another road lies within that road's carriageway and guard (that
// carriageway decides: a lane's mouth keeps the street it opens onto level). The road's own treated stretch next to the
// protected one does not count: its strip's end cap would otherwise take back the stretch the protection starts on.
function keepShare(kept, near) {
  if (!kept || (near.id !== kept.id && near.distance <= near.half + ROAD_BED.guard)) return 0;
  return shareBeside(kept);
}

// Whole under the kept road's carriageway and ROAD_BED.guard past it, fading to none over ROAD_BED.keepFade.
function shareBeside(kept) {
  const guard = kept.half + ROAD_BED.guard;
  return Math.max(0, Math.min(1, 1 - (kept.distance - guard) / ROAD_BED.keepFade));
}

// Whether the carriageway of claim `one` lies nearer to its point than that of `other`; inside both, the nearer centre line has it.
function isNearer(one, other) {
  if (one.distance < one.half && other.distance < other.half) return one.distance < other.distance;
  return one.distance - one.half < other.distance - other.half;
}

// #2762: the same for a road kept for its level: it holds its point against every road whose carriageway lies farther off, so two
// ways side by side on two levels part between them instead of both blending into the middle. Where the two lie on one level there is
// nothing to part, and the usual blend stands.
// #2808: a motorway holds it against the floor of a cutting beside it as well (a ramp's corridor reaches 4 m past the ramp's far edge, onto
// the carriageway 4 m below): the floor counts as wide as its road there.
function levelShare(kept, claim, far) {
  if (!kept) return 0;
  const near = kept.overFloors && claim.half === Infinity ? { ...claim, half: claim.hw } : claim;
  // on one level with the nearest claim the blend stands -- for a motorway only if the second claim, blended in, is on it too
  const level = Math.abs(near.y - kept.y) <= ROAD_BED.level && !(kept.overFloors && far && Math.abs(far.y - kept.y) > ROAD_BED.level);
  if (near.id !== kept.id && (!isNearer(kept, near) || level)) return 0;
  return shareBeside(kept);
}

// How much a claim's own carriageway has of its point: whole under it and ROAD_BED.guard past it, fading to none over ROAD_BED.keepFade. A
// cutting's floor (half Infinity) is a carriageway everywhere.
const carriagewayShare = (claim) => (claim.half === Infinity ? 1 : shareBeside(claim));

/**
 * #2868: the share of `own`, the claim of a street on a stretch that lies level (drawnRoads), against the claims `near` and `far` of the banked
 * ones: whole on its own carriageway, none on theirs -- a street that climbs away from another leaves that one level across at its mouth.
 * Against a banked stretch of the same street the nearer of the two has the point: both lie on the street's own line there.
 */
export function ownShare(own, near, far) {
  if (!own) return 0;
  const takenBy = (claim) => (claim.id !== own.id ? carriagewayShare(claim) : Number(claim.distance < own.distance));
  const taken = [near, far].filter(Boolean).map(takenBy);
  return carriagewayShare(own) * (1 - Math.max(0, ...taken));
}

// The grid points the claims move, as [x, z, y]: the nearer claim's terrace blended into the second one's over
// ROAD_BED.blend of distance difference, then pulled back to the ground by a keep claim's share, and to a lifted road's own level
// by its share (#2762).
function pointsOf({ claim, keep, level, own }, heightAt) {
  const points = [];
  for (const [key, [near, far]] of claim.entries()) {
    const share = far ? Math.max(0, Math.min(1, 0.5 + (far.distance - near.distance) / (2 * ROAD_BED.blend))) : 1;
    const others = far ? near.y * share + far.y * (1 - share) : near.y;
    const mine = ownShare(own.get(key), near, far);
    const terrace = mine > 0 ? others + (own.get(key).y - others) * mine : others;
    const ground = heightAt(near.x, near.z);
    const kept = keepShare(keep.get(key), near);
    const held = level.get(key);
    const blended = kept > 0 ? terrace + (ground - terrace) * kept : terrace;
    const levelled = levelShare(held, near, far);
    const y = levelled > 0 ? blended + (held.y - blended) * levelled : blended;
    if (Math.abs(y - ground) >= ROAD_BED.least) points.push([near.x, near.z, round2(y)]);
  }
  return points.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

// #2868: the stretches where the other claims (`gradedAt`) move a road's centre line more than ROAD_BED.drawn off its own ground: Map road ->
// segment flags. A stretch that lies level across claims nothing, and the ends of the beds around it -- of its neighbours, or of its own two
// legs in a bend -- met under it in a step of up to 2 m along the street, where the car sank. There it claims its own height as well.
// Streets only, as in liftedRoads: a service way or an old town lane a few metres beside a street brought the hill back into it (#1877 cell 6,-17).
function drawnRoads(roads, heightAt, gradedAt) {
  const drawn = new Map();
  for (const road of roads) {
    if (!DRIVABLE.has(road.cls) || road.cls === 'service') continue;
    const line = densified(road.pts, ROAD_BED.sample);
    const arcs = arcsOf(line);
    const flags = segmentsNear(arcs, arcs.filter((_, i) => Math.abs(gradedAt(...line[i]) - heightAt(...line[i])) > ROAD_BED.drawn), ROAD_BED.pad);
    if (flags.some(Boolean)) drawn.set(road, flags);
  }
  return drawn;
}

// #2868: `lifted`, and of the stretches `before` names (the same, found before the streets claimed their own height) those the ground `gradedAt`
// still moves by more than ROAD_BED.liftKeep: an own claim that takes a move from over ROAD_BED.lift to just under it does not end the keeping.
function stillLifted(lifted, before, heightAt, gradedAt) {
  const both = new Map(lifted);
  for (const [road, flags] of before) {
    const line = densified(road.pts, ROAD_BED.sample);
    const still = flags.map((flag, k) => flag && Math.abs(gradedAt(...line[k]) - heightAt(...line[k])) > ROAD_BED.liftKeep);
    if (still.some(Boolean)) both.set(road, still.map((flag, k) => flag || (lifted.get(road)?.[k] ?? false)));
  }
  return both;
}

// #2657: the roads whose carriageway the first pass's points bank where the raw ground does not: Map road -> segment flags.
function protectedRoads(roads, heightAt, gradedAt) {
  const protect = new Map();
  for (const road of roads) {
    const flags = bedBankedSegments(road, densified(road.pts, ROAD_BED.sample), heightAt, gradedAt);
    if (flags.some(Boolean)) protect.set(road, flags);
  }
  return protect;
}

// #2762: the roads whose centre line the first pass's points move off its own ground: Map road -> segment flags. Two lines side by side
// within ROAD_BED.apart on two levels cannot both have theirs, for the 4 m grid holds no edge between them: they stay blended.
function liftedRoads(roads, gradedAt, { heightAt, tunnels, runsOf }) {
  const lines = roads.map((road) => {
    const line = densified(road.pts, ROAD_BED.sample);
    const ownAt = (x, z) => tunnels?.roadFloorAt?.(x, z, heightAt(x, z), road, heightAt) ?? heightAt(x, z);
    return { road, line, ownAt };
  });
  const cells = new Map();
  const cellOf = (value) => Math.floor(value / ROAD_BED.apart);
  for (const entry of lines) {
    entry.line.forEach(([x, z], i) => {
      const key = `${cellOf(x)},${cellOf(z)}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push({ entry, i });
    });
  }
  const directionAt = (line, i) => {
    const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  };
  const crowdedOn = ({ road, line, ownAt }) => (i) => {
    const [x, z] = line[i];
    const [ux, uz] = directionAt(line, i);
    for (let ci = cellOf(x) - 1; ci <= cellOf(x) + 1; ci++) {
      for (let cj = cellOf(z) - 1; cj <= cellOf(z) + 1; cj++) {
        for (const { entry, i: k } of cells.get(`${ci},${cj}`) ?? []) {
          if (entry.road.id === road.id) continue;
          const [ox, oz] = entry.line[k];
          if (Math.hypot(ox - x, oz - z) > ROAD_BED.apart || Math.abs(entry.ownAt(ox, oz) - ownAt(x, z)) <= ROAD_BED.lift) continue;
          const [vx, vz] = directionAt(entry.line, k);
          if (Math.abs(ux * vx + uz * vz) > ROAD_BED.beside) return true;
        }
      }
    }
    return false;
  };
  const lifted = new Map();
  for (const entry of lines) {
    // the lanes of the old town and the service ways of a terrace lie a few metres apart on one slope, not on two levels: keeping theirs
    // brought the hill back into the street beside (#1877 cell 6,-17, #2657 spot a); the first pass and #2657 grade those
    if (!DRIVABLE.has(entry.road.cls) || entry.road.cls === 'service') continue;
    // #2808: a motorway keeps its level wherever a neighbour moves it. No wall is smeared across a carriageway, a hump in its ground is the
    // bridge over it; and where two of its own cutting runs end 4 m apart, both hold the gap (cutHold) and neither has a floor there.
    if (entry.road.cls === 'motorway') {
      const inTube = inTubeRun(entry.line, entry.road, tunnels);
      const flags = bedLiftedSegments(entry.line, entry.ownAt, gradedAt, crowdedOn(entry), true).map((flag, k) => flag && !inTube[k]);
      if (flags.some(Boolean)) lifted.set(entry.road, flags);
      continue;
    }
    // inside its own cutting's run the road lies on the cutting's floor, whatever the ground there; only the run's ends meet the ground
    const held = heldByOwnRuns(entry.line, runsOf.get(entry.road.id) ?? []);
    const arcs = arcsOf(entry.line);
    const open = segmentsNear(arcs, arcs.filter((_, i) => i > 0 && !held[i]), ROAD_BED.guardPad);
    // #2834: just past the end of the road's own cutting run a neighbour may move its line by ROAD_BED.liftKeep only: the run's floor stays
    // where it is, so what is added to the ground beside it is a step across the street. And a street on the hill over a tunnel's mouth keeps
    // its level altogether, for that hill is the tunnel's roof and nothing before the mouth pulls it down any more.
    const pastRun = ([x, z]) => (runsOf.get(entry.road.id) ?? []).some(({ pts }) => [pts[0], pts[pts.length - 1]]
      .some((end) => Math.hypot(end[0] - x, end[1] - z) <= ROAD_BED.cutHold + ROAD_BED.hold));
    const under = tunnels?.hillsUnder?.(entry.road, heightAt, ROAD_BED.reach) ?? [];
    const limits = entry.line.map((point) => (hillShare(under, ...point) >= 0.5 ? ROAD_BED.least : pastRun(point) ? ROAD_BED.liftKeep : ROAD_BED.lift));
    const flags = bedLiftedSegments(entry.line, entry.ownAt, gradedAt, crowdedOn(entry), false, (i) => limits[i]).map((flag, i) => flag && open[i]);
    if (flags.some(Boolean)) lifted.set(entry.road, flags);
  }
  return lifted;
}

/**
 * The grid points of the `lattice` ({ x0, z0, step }) the road bed moves, as `[x, z, y]` sorted by z, then x. `roads` are the
 * tiles' roads, `heightAt` the ground as the page loads it (the portals' batter and the rail bed included). A grid point
 * within `hold` (half the road's width + ROAD_BED.hold) of the nearest road's centre line takes that road's seat; beyond it the
 * ground as it is is pulled to the seat by a fade that dies out over ROAD_BED.fadePer times its own offset, within
 * ROAD_BED.reach, and where two roads' claims meet the two nearest blend. The centre line keeps its height, so the
 * ribbons and the car's ground do not jump. A point under the carriageway that would move by more than ROAD_BED.maxMove
 * skips its whole road, which `roadBedSkipped` then names. `cuttingRoads` (road ids, data/cuttings.json) keep their ground
 * along the runs of their cuttings (#2684: past every run -- farther than ROAD_BED.cutHold from each run's polyline -- such
 * a road is bedded like any other, for its neighbours' strips and fades used to take its open stretch over); a road in
 * `cuttingRoads` whose runs are not passed keeps its ground as a whole; within the hold of a run of `cuttings`
 * (data/cuttings.json) in front of its wall line the ground takes the cutting's floor unless another road's own strip lies
 * there; no fade reaches in (#2654). Left alone are also points a
 * `tunnels` index (zuerich-tunnels.js) owns the ground of, points of `railBed` (data/rail-bed.json, [x, z, y]), points `owned` by an
 * underpass (#2773, the level ground around its ramps, already in `heightAt`) and anything
 * undrivable, a bridge or an area. #2656: `decks` (tile.bridges.pieces, footbridges included) shadow their ground -- no
 * claim moves a point in a deck's end zone, and under the deck proper no claim rises above the deck less ROAD_BED.deckClear.
 * #2657: two passes -- a road whose carriageway the first pass banks where the raw ground lies level keeps its own ground
 * there in the second (bedBankedSegments, keepShare). #2762: a road the first pass moves off its own centre line's ground by more
 * than ROAD_BED.lift keeps its own level there in the same way (bedLiftedSegments, levelShare). #2868: before both, a street whose level
 * stretch the claims of the banked ones move claims its own height there (drawnRoads, ownShare).
 */
export function roadBedPoints(roads, heightAt, lattice, { cuttingRoads = new Set(), cuttings = [], tunnels = null, railBed = [], owned = [], water = [], decks = [] } = {}) {
  // #2684: each cutting road's own runs (cutting.road -> its cuttings of the frame), the runs whose walls and floor hold
  // the road's stretch -- a road with runs is bedded past them, a road without any keeps its whole ground
  const runsOf = new Map();
  for (const cutting of cuttings) {
    for (const road of cutting.roads ?? [cutting.road]) {   // #2773: an underpass's ramp runs over every way of its street
      const runs = runsOf.get(road) ?? [];
      runs.push(cutting);
      runsOf.set(road, runs);
    }
  }
  const context = {
    heightAt, lattice, tunnels,
    railOwned: new Set([...railBed, ...owned].map(([x, z]) => `${x},${z}`)),
    wet: waterPoints(water, lattice),
    floors: cuttingFloors(cuttings, lattice),
    shadow: deckShadow(decks, lattice),
    runsOf
  };
  const considered = roads.filter(bedRoad(cuttingRoads, runsOf));
  const banked = pointsOf(claimsOf(considered, context, new Map()), heightAt);
  const bankedAt = gradedHeightAt(heightAt, lattice, banked);
  context.drawn = drawnRoads(considered, heightAt, bankedAt);
  const first = context.drawn.size === 0 ? banked : pointsOf(claimsOf(considered, context, new Map()), heightAt);
  const gradedAt = gradedHeightAt(heightAt, lattice, first);
  const protect = protectedRoads(considered, heightAt, gradedAt);
  const lifted = stillLifted(liftedRoads(considered, gradedAt, context), liftedRoads(considered, bankedAt, context), heightAt, gradedAt);
  if (protect.size === 0 && lifted.size === 0) return first;
  const second = pointsOf(claimsOf(considered, context, protect, lifted), heightAt);
  if (lifted.size === 0) return second;
  // #2762: a road kept on its level can bank a lane beside it that the first pass left alone: that lane is protected as well
  for (const [road, flags] of protectedRoads(considered, heightAt, gradedHeightAt(heightAt, lattice, second))) {
    protect.set(road, flags.map((flag, k) => flag || (protect.get(road)?.[k] ?? false)));
  }
  return pointsOf(claimsOf(considered, context, protect, lifted), heightAt);
}
