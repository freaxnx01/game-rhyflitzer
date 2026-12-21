// PoC Zürich (#1511): the bridges of the slice -- their deck height profile, where the car can stand on a deck, the parapet
// lines and walls, and the piers. Pure: no three.js, no DOM, so node --test can load it. The height maths is the game's (world.js):
// profileY, bridgeSurfaceAt, bridgeAccepts, parapetBlocksRoad, and how it seats a deck end on its bank (seatEnd, tlmProfile).
import { heightAt } from './zuerich-geom.js';
import {
  densify, polylineLength, offsetPolyline, makeGrid, gridAdd, gridAddSegment, gridQuery, dropRepeats, PARAPET_REACH,
  bridgeSurfaceAt, bridgeAccepts, parapetBlocksRoad, profileY, seatEnd, END_SEAT, cutPolyline, nearestOnPolyline
} from '../../../world.js';
import { areaDeck, deckOnPlane, createAreaIndex, parapetChunks, chunkWalls } from './zuerich-area-decks.js';

const FOOT_CLASSES = new Set(['footway', 'path', 'steps', 'cycleway', 'pedestrian']);
const JOINT_GAP = 0.5;        // m: two pieces whose ends lie this close are one bridge
const SAMPLE_STEP = 4;        // m: the centre line gets a vertex at least this often, so the ribbon follows the profile
const DECK_EDGE_SLACK = 0.3;  // m: the deck reaches this far past the parapet line (the parapet stands there)
const WALL_THICK = 0.6;       // m: the collision wall behind the parapet line; the car capsule cannot tunnel through it
const WALL_CHUNK = 4;         // m: wall pieces are this long, and each is tested against the road under it
const PIER_SPACING = 16;
const PIER_MIN_SPAN = 20;     // m: a shorter bridge needs no pier
const ALONGSIDE_GAP = 4;      // m between the edges of a sidewalk piece and the road deck it runs beside
const RUN_MAX = 30;           // m: a deck end runs on onto its bank at most this far (the game's approaches: 60 m)
const RUN_SLACK = 0.3;        // m: the bank counts as reached this close under the deck height
const DESCENT_GRADE = 0.10;   // the grade an end hanging over its ground road descends at (#1790; the TLM slope at the Altstetten station ramp is 9.3 %)
const DESCENT_MAX_DROP = 4.0; // m: an end hanging higher than this over its road keeps its height, a descent would be a ramp of its own
const DESCENT_MAX = 40;       // m: a descent run reaches at most this far along the road
const TLM_MAX_LIFT = 4.5;     // m: a measured deck end seats on a bank that climbs this far (the game's END_SEAT.maxLift is 3 m for ends without a measured height)
const DECK_STEP = 1.0;        // m: a road deck's measured profile bent onto a seat never steps more than this between two drawn samples (#1789)
const UNMEASURED_END = 4;     // m: a tlm sample this far from the end leaves the end itself unmeasured (#2055)
const MAX_RISE = 1.0;         // m per m: the steepest an unmeasured end may ramp to a neighbour's height

export const isFootbridge = (road) => FOOT_CLASSES.has(road.cls);

/** Height of the deck surface at arc length `t` along the piece: the game's bridgeSurfaceAt over the piece's profile. */
export function profileAlong(piece, t) {
  return bridgeSurfaceAt(piece, t);
}

const sameEnd = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= JOINT_GAP;

function endsOf(pts) {
  return [pts[0], pts[pts.length - 1]];
}

function makePiece(road) {
  const line = dropRepeats(road.pts);
  return {
    road, line, core: polylineLength(line), foot: isFootbridge(road),
    hw: Math.max(road.w || 4, 2.5) / 2,
    tlm: Array.isArray(road.tlm) && road.tlm.length >= 2 ? road.tlm : null
  };
}

// The ground roads that start or end at a deck end, each oriented away from it (the game's roadsFrom).
function groundWays(end, groundRoads) {
  const ways = [];
  for (const road of groundRoads) {
    const pts = dropRepeats(road.pts);
    if (pts.length < 2) continue;
    if (sameEnd(pts[0], end)) ways.push(pts);
    else if (sameEnd(pts[pts.length - 1], end)) ways.push([...pts].reverse());
  }
  return ways;
}

// The deck's own axis carried on past an end, for an end no road continues from.
function axisWay(line, endIndex) {
  const end = endIndex === 0 ? line[0] : line[line.length - 1];
  const prev = endIndex === 0 ? line[1] : line[line.length - 2];
  const length = Math.hypot(end[0] - prev[0], end[1] - prev[1]) || 1;
  const ux = (end[0] - prev[0]) / length, uz = (end[1] - prev[1]) / length;
  return [end, [end[0] + ux * RUN_MAX, end[1] + uz * RUN_MAX]];
}

function terrainAlong(way, terrainAt, metres) {
  const hs = [];
  for (let s = 0; s <= metres; s++) {
    const cut = cutPolyline(way, s);
    hs.push(terrainAt(...cut[cut.length - 1]));
  }
  return hs;
}

/** The game's seatGenericEnds: the lowest bank top the ways on climb to within END_SEAT.reach (seatEnd), or null if none does. */
function seatOn(ways, terrainAt, maxLift = END_SEAT.maxLift) {
  let best = null;
  for (const way of ways) {
    const seat = seatEnd(terrainAlong(way, terrainAt, END_SEAT.reach), { ...END_SEAT, maxLift });
    if (seat.reach > 0 && (!best || seat.h < best.y)) best = { reach: seat.reach, way, y: seat.h };
  }
  return best;
}

/** Where the bank along a way first comes within RUN_SLACK of the deck height `y` (as the game's approaches run on to the bank top), or null. */
function reachOn(ways, y, terrainAt) {
  let best = null;
  for (const way of ways) {
    const hs = terrainAlong(way, terrainAt, RUN_MAX);
    if (hs[0] >= y - RUN_SLACK) return null;   // the bank is already there
    const k = hs.findIndex((h) => h >= y - RUN_SLACK);
    if (k > 0 && (!best || k < best.reach)) best = { reach: k, way, y: hs[k] };
  }
  return best;
}

/**
 * #1790: where a deck end hanging over the road that goes on from it reaches the ground, descending at DESCENT_GRADE along that
 * road ({ reach, way, y }), or null. The OSM bridge way sometimes stops before the structure does -- at the Altstetten station the
 * ramp's measured end stands 3.1 m over the service road that carries the last 34 m -- and neither a seat (the bank does not climb)
 * nor a reach (it never comes up to the deck) finds that road. An end over DESCENT_MAX_DROP keeps its height: that would be a ramp,
 * not the end of one.
 */
function descentOn(ways, y, terrainAt) {
  let best = null;
  for (const way of ways) {
    const hs = terrainAlong(way, terrainAt, DESCENT_MAX);
    const gap = y - hs[0];
    if (gap <= RUN_SLACK || gap > DESCENT_MAX_DROP) continue;
    const reach = Math.min(Math.ceil(gap / DESCENT_GRADE - 1e-9), DESCENT_MAX);   // 3 / 0.1 is 30.000000000000004
    if (!best || reach < best.reach) best = { reach, way, y: hs[reach] };
  }
  return best;
}

const isJoint = (piece, end, pieces) => pieces.some((other) => other !== piece && endsOf(other.line).some((e) => sameEnd(e, end)));
const measuredEnd = (piece, endIndex) => profileY(piece.tlm, endIndex === 0 ? 0 : piece.core);

// How far piece's tlm leaves this end (0 = start, 1 = end) unmeasured: the gap between the end and the nearest sample.
function unmeasuredGap(piece, endIndex) {
  const ts = piece.tlm.map(([t]) => t);
  return endIndex === 0 ? ts[0] : piece.core - ts[ts.length - 1];
}

// The measured heights of the other tlm, non-foot pieces meeting this end whose own end there is itself measured.
function measuredNeighbours(piece, end, pieces) {
  const heights = [];
  for (const other of pieces) {
    if (other === piece || !other.tlm || other.foot) continue;
    const ends = endsOf(other.line);
    for (let k = 0; k < 2; k++) {
      if (sameEnd(ends[k], end) && unmeasuredGap(other, k) <= UNMEASURED_END) heights.push(measuredEnd(other, k));
    }
  }
  return heights;
}

// The tlm samples between (t0, y0) and (t1, y1), neither endpoint included, close enough together that #1789's DECK_STEP (1 m
// between two drawn samples) still holds over the ramp -- not just the two endpoints of it.
function rampBetween(t0, t1, y0, y1) {
  const steps = Math.max(1, Math.ceil(Math.abs(y1 - y0) / DECK_STEP));
  return Array.from({ length: steps - 1 }, (_, k) => {
    const frac = (k + 1) / steps;
    return [t0 + (t1 - t0) * frac, y0 + (y1 - y0) * frac];
  });
}

/**
 * #2055: a deck end whose tlm leaves it unmeasured (the nearest sample is over UNMEASURED_END away) at a joint with a measured
 * neighbour takes that neighbour's height instead of its flat extrapolated one, ramping to its first measured sample -- unless
 * the ramp would be steeper than MAX_RISE per metre, which keeps the measured height instead (as #1789's seatFits does for a
 * seat). Every neighbour height is read before any pin is written, so the order of pieces does not matter.
 */
function pinUnmeasuredEnds(pieces) {
  const pins = [];
  for (const piece of pieces) {
    if (!piece.tlm || piece.foot) continue;
    for (let endIndex = 0; endIndex < 2; endIndex++) {
      const gap = unmeasuredGap(piece, endIndex);
      if (gap <= UNMEASURED_END) continue;
      const end = endIndex === 0 ? piece.line[0] : piece.line[piece.line.length - 1];
      const heights = measuredNeighbours(piece, end, pieces);
      if (!heights.length) continue;
      const y = heights.reduce((sum, h) => sum + h, 0) / heights.length;
      if (Math.abs(y - measuredEnd(piece, endIndex)) > MAX_RISE * gap) continue;
      pins.push({ piece, endIndex, y });
    }
  }
  for (const { piece, endIndex, y } of pins) {
    const real = measuredEnd(piece, endIndex);
    if (endIndex === 0) {
      const sampleT = piece.tlm[0][0];
      piece.tlm = [[0, y], ...rampBetween(0, sampleT, y, real), ...piece.tlm];
    } else {
      const sampleT = piece.tlm[piece.tlm.length - 1][0];
      piece.tlm = [...piece.tlm, ...rampBetween(sampleT, piece.core, real, y), [piece.core, y]];
    }
  }
}

// The surface of a profiled road deck a sidewalk end lies beside (OSM draws the sidewalks of a bridge as their own pieces), or null.
function deckBeside(piece, end, decks) {
  let best = null;
  for (const deck of decks) {
    if (deck.foot || deck === piece) continue;
    const near = nearestOnPolyline(deck.pts, end[0], end[1]);
    if (near.d > deck.hw + piece.hw + ALONGSIDE_GAP || (best && near.d >= best.d)) continue;
    best = { d: near.d, y: bridgeSurfaceAt(deck, near.t) };
  }
  return best ? best.y : null;
}

const BESIDE_COS = 0.9;   // |cos| between a sidewalk and the deck under it: a piece crossing the deck more steeply than that is a footbridge, not a sidewalk

// The unit direction of the polyline's segment `i`.
function segmentDir(pts, i) {
  const [ax, az] = pts[i];
  const [bx, bz] = pts[i + 1];
  const length = Math.hypot(bx - ax, bz - az) || 1;
  return [(bx - ax) / length, (bz - az) / length];
}

/**
 * The profiled road decks in a grid: `surfaceBeside(point, dir, hw)` is the surface of the one a piece of half width `hw` heading
 * `dir` runs beside at that point (the nearest within ALONGSIDE_GAP of their edges, running the same way), else null. The point has
 * to lie beside the deck proper, not off its clamped end, so a sidewalk ending short of the deck does not read its far end.
 */
function createBesideIndex(decks) {
  const grid = makeGrid(32);
  for (const deck of decks) {
    for (let i = 1; i < deck.pts.length; i++) {
      gridAddSegment(grid, deck.pts[i - 1][0], deck.pts[i - 1][1], deck.pts[i][0], deck.pts[i][1], deck.hw, deck);
    }
  }
  return {
    surfaceBeside(point, dir, hw) {
      let best = null;
      for (const deck of gridQuery(grid, point[0], point[1], hw + ALONGSIDE_GAP)) {
        const near = nearestOnPolyline(deck.pts, point[0], point[1]);
        if (near.d > deck.hw + hw + ALONGSIDE_GAP || (best && near.d >= best.d)) continue;
        if (near.t <= deck.runs[0] + 1e-6 || near.t >= deck.runs[1] - 1e-6) continue;
        const [ux, uz] = segmentDir(deck.pts, near.i);
        if (Math.abs(ux * dir[0] + uz * dir[1]) < BESIDE_COS) continue;
        best = { d: near.d, y: bridgeSurfaceAt(deck, near.t) };
      }
      return best ? best.y : null;
    }
  };
}

/**
 * #1790: the samples [[t, y], ...] where an unprofiled sidewalk piece runs beside a profiled road deck -- its surface there. OSM
 * draws a bridge's sidewalks as footway pieces of their own and swissTLM3D does not measure them, so between its ends such a piece
 * would run linear: at the Europabrücke 601078970 runs 3.3 to 6.7 m under the carriageway 27292996 for 200 m, its railing reaching
 * up through the deck. Between these samples and towards its ends it stays linear, as a piece without a profile does.
 */
function besideSamples(piece, beside) {
  const samples = [];
  for (let t = SAMPLE_STEP; t < piece.core - 1e-6; t += SAMPLE_STEP) {
    const cut = cutPolyline(piece.line, t);
    const y = beside.surfaceBeside(cut[cut.length - 1], segmentDir(piece.line, cut.length - 2), piece.hw);
    if (y !== null) samples.push([t, y]);
  }
  return samples;
}

function jointHeight(piece, end, finished) {
  for (const other of finished) {
    const [a, b] = endsOf(other.line);
    if (sameEnd(end, a)) return bridgeSurfaceAt(other, other.runs[0]);
    if (sameEnd(end, b)) return bridgeSurfaceAt(other, other.runs[1]);
  }
  return null;
}

// Where a deck end lies and how it meets the bank: its height `y`, and its `run` on along the bank road ({ reach, way, y at the run's
// far end }) over the quay dip the terrain has there, or (#1790) down to the ground where the road stays under the end. An end only
// another bridge piece meets (no road goes on) is a joint: it keeps its height and has no run, as in the game's fillTlmDecks.
function endOf(piece, endIndex, ctx) {
  const end = endIndex === 0 ? piece.line[0] : piece.line[piece.line.length - 1];
  const roads = groundWays(end, ctx.groundRoads);
  const joint = roads.length === 0 && isJoint(piece, end, ctx.pieces);
  const known = piece.tlm ? measuredEnd(piece, endIndex) : jointHeight(piece, end, ctx.done) ?? deckBeside(piece, end, ctx.done);
  if (joint) return { y: known ?? ctx.terrainAt(...end), run: null };
  const ways = roads.length ? roads : [axisWay(piece.line, endIndex)];
  const seat = known === null || piece.tlm ? seatOn(ways, ctx.terrainAt, piece.tlm ? TLM_MAX_LIFT : END_SEAT.maxLift) : null;
  if (seat && seatFits(piece, endIndex, seat.y)) return { y: seat.y, run: seat, pinned: Boolean(piece.tlm) };
  if (known === null) return { y: ctx.terrainAt(...end), run: null };
  return { y: known, run: reachOn(ways, known, ctx.terrainAt) ?? (roads.length ? descentOn(roads, known, ctx.terrainAt) : null) };
}

// #1789: whether a road deck's measured profile can be bent up onto a seat at height `y` without a drawn step over DECK_STEP in
// the blend. A deck end that meets a tunnel or gallery portal has the portal's cover for its bank (the Galerie Brunau: 7.3 m over
// the measured deck); seated there, the blend would climb it like a wall. Such an end keeps its measured height instead and runs
// into the portal. A seat below the deck (the bank the deck comes down to) is left as it was.
function seatFits(piece, endIndex, y) {
  if (!piece.tlm || piece.foot || y <= measuredEnd(piece, endIndex)) return true;
  const seated = { y, pinned: true };
  const open = { y: 0, pinned: false };
  const prof = seatedProfile(piece, endIndex === 0 ? seated : open, endIndex === 0 ? open : seated);
  const blend = Math.min(8, piece.core / 4);
  const inBlend = ([t0, t1]) => (endIndex === 0 ? t1 <= blend : t0 >= piece.core - blend);
  return prof.every(([t, h], k) => k === 0 || !inBlend([prof[k - 1][0], t]) || Math.abs(h - prof[k - 1][1]) <= DECK_STEP);
}

// The run onto the bank: the way on from the end, cut at its reach, without the end itself.
const runPoints = (run) => (run ? cutPolyline(run.way, run.reach).slice(1) : []);

// The measured profile, bent towards a seated end over the last few metres as the game's tlmProfile does (B = min(8, len / 4)).
function seatedProfile(piece, start, finish) {
  const blend = Math.min(8, piece.core / 4);
  const inner = piece.tlm.filter(([t]) => t > 0 && t < piece.core && t !== blend && t !== piece.core - blend);
  const edges = [blend, piece.core - blend].map((t) => [t, profileY(piece.tlm, t)]);   // the blend ends on the measured line
  const samples = [[0, measuredEnd(piece, 0)], ...[...inner, ...edges].sort((a, b) => a[0] - b[0]), [piece.core, measuredEnd(piece, 1)]];
  return samples.map(([t, y]) => {
    const w0 = start.pinned ? Math.max(0, 1 - t / blend) : 0;
    const w1 = finish.pinned ? Math.max(0, 1 - (piece.core - t) / blend) : 0;
    return [t, y + (start.y - y) * w0 + (finish.y - y) * w1];
  });
}

// The profiled road decks, indexed once: bridgePieces finishes every piece with a profile before any piece without one, so the
// index is complete the first time an unprofiled sidewalk asks for it.
function besideIndex(ctx) {
  if (!ctx.beside) ctx.beside = createBesideIndex(ctx.done.filter((deck) => !deck.foot && deck.tlm));
  return ctx.beside;
}

// The profile over the piece itself (before the runs onto the bank are laid in front of and behind it).
function coreProfile(piece, start, finish, ctx) {
  if (piece.tlm) return seatedProfile(piece, start, finish);
  const beside = piece.foot ? besideSamples(piece, besideIndex(ctx)) : [];
  return [[0, start.y], ...beside, [piece.core, finish.y]];
}

function finishPiece(piece, ends, ctx) {
  const [start, finish] = ends;
  const r0 = start.run ? start.run.reach : 0;
  const r1 = finish.run ? finish.run.reach : 0;
  const line = [...runPoints(start.run).reverse(), ...piece.line, ...runPoints(finish.run)];
  const core = coreProfile(piece, start, finish, ctx);
  piece.pts = densify(line, SAMPLE_STEP);
  piece.len = polylineLength(line);
  piece.runs = [r0, piece.len - r1];   // the deck proper lies between these arc lengths; before and after, it runs onto the bank
  const runEnd = (end) => (end.run ? end.run.y : end.y);
  piece.prof = [[0, runEnd(start)], ...core.map(([t, y]) => [t + r0, y]), [piece.len, runEnd(finish)]];
}

/**
 * One piece per bridge road, with its densified centre line and its deck height profile [[t, y], ...]. `roads` are all the slice's
 * roads (the ground roads say where a deck end meets its bank). An end joined to another piece keeps its height; an open end is
 * seated on the bank top its road climbs to and runs on to it (the game's seatGenericEnds); a piece without a measured profile
 * takes the height of the piece it joins, else of the road deck it lies beside, else of its bank, and a sidewalk among them
 * follows the surface of the deck it runs beside (#1790).
 */
export function bridgePieces(roads, terrainAt) {
  const pieces = roads.filter((road) => road.bridge && !road.area && road.pts.length >= 2).map(makePiece).filter((p) => p.core > 0);
  pinUnmeasuredEnds(pieces);
  const groundRoads = roads.filter((road) => !road.bridge);
  const ctx = { pieces, groundRoads, terrainAt, done: [], beside: null };
  for (const piece of [...pieces.filter((p) => p.tlm), ...pieces.filter((p) => !p.tlm)]) {
    finishPiece(piece, [endOf(piece, 0, ctx), endOf(piece, 1, ctx)], ctx);
    ctx.done.push(piece);
  }
  return pieces;
}

/** Deck surface lookup: `surfaceAt(x, z, y)` is the deck height where (x, z) lies on a deck the height `y` reaches, else null. */
export function createDeckIndex(pieces) {
  const grid = makeGrid(32);
  for (const piece of pieces) {
    let t = 0;
    for (let i = 1; i < piece.pts.length; i++) {
      const [ax, az] = piece.pts[i - 1];
      const [bx, bz] = piece.pts[i];
      const length = Math.hypot(bx - ax, bz - az);
      gridAddSegment(grid, ax, az, bx, bz, piece.hw + DECK_EDGE_SLACK, { piece, ax, az, bx, bz, length, t0: t });
      t += length;
    }
  }
  return {
    pieces,
    surfaceAt(x, z, y, skip = null) {
      // per piece the segment nearest the point (a neighbour's clamped end would read the deck a few metres on), then the highest piece
      const nearest = new Map();
      for (const s of gridQuery(grid, x, z, 0)) {
        const u = s.length === 0 ? 0 : Math.min(1, Math.max(0, ((x - s.ax) * (s.bx - s.ax) + (z - s.az) * (s.bz - s.az)) / (s.length * s.length)));
        const gap = Math.hypot(x - (s.ax + (s.bx - s.ax) * u), z - (s.az + (s.bz - s.az) * u));
        if (s.piece === skip || gap > s.piece.hw + DECK_EDGE_SLACK) continue;
        const seen = nearest.get(s.piece);
        if (!seen || gap < seen.gap) nearest.set(s.piece, { gap, t: s.t0 + u * s.length });
      }
      let best = null;
      for (const [piece, { t }] of nearest) {
        const surface = bridgeSurfaceAt(piece, t);
        if (bridgeAccepts(surface, y) && (best === null || surface > best)) best = surface;
      }
      return best;
    }
  };
}

/** The two parapet lines: the centre line offset by half the width to each side. */
export function parapetLines(piece) {
  return { left: offsetPolyline(piece.pts, piece.hw), right: offsetPolyline(piece.pts, -piece.hw) };
}

function wallRing(inner, outer, from, to) {
  return [inner[from], inner[to], outer[to], outer[from]];
}

const round2 = (value) => Math.round(value * 100) / 100;

function wallSide(piece, sign, roadSurfaceAt) {
  const inner = offsetPolyline(piece.pts, sign * piece.hw);
  const outer = offsetPolyline(piece.pts, sign * (piece.hw + WALL_THICK));
  const walls = [];
  let t = 0;
  let chunkStart = 0;
  let chunkT = 0;
  for (let i = 1; i < piece.pts.length; i++) {
    t += Math.hypot(piece.pts[i][0] - piece.pts[i - 1][0], piece.pts[i][1] - piece.pts[i - 1][1]);
    const atRunEdge = piece.runs.some((edge) => Math.abs(t - edge) < 1e-6);
    if (t - chunkT < WALL_CHUNK - 1e-6 && i < piece.pts.length - 1 && !atRunEdge) continue;
    const mid = [(inner[chunkStart][0] + inner[i][0]) / 2, (inner[chunkStart][1] + inner[i][1]) / 2];
    const y = bridgeSurfaceAt(piece, (chunkT + t) / 2);
    const onDeck = chunkT >= piece.runs[0] - 1e-6 && t <= piece.runs[1] + 1e-6;
    if (onDeck && !parapetBlocksRoad(y, roadSurfaceAt(mid[0], mid[1], y))) {
      walls.push({ ring: wallRing(inner, outer, chunkStart, i), y, side: sign, t: [round2(chunkT), round2(t)] });
    }
    chunkStart = i;
    chunkT = t;
  }
  return walls;
}

/**
 * The parapet as collision walls, in chunks of about 4 m: { ring, y, side, t } with the deck height at the chunk, which side of the
 * centre line it stands on (1 / -1, as offsetPolyline's sign) and the stretch [from, to] of arc length it covers -- the mesh draws
 * the parapet over exactly these stretches (#1790). A chunk where a carriageway meets the deck (the game's parapetBlocksRoad: that
 * road lies within PARAPET_REACH of the deck) is left open. `roadSurfaceAt(x, z, y)` is the height of a carriageway there (for a
 * parapet at height y), or -Infinity.
 */
export function parapetWalls(piece, roadSurfaceAt) {
  return [...wallSide(piece, 1, roadSurfaceAt), ...wallSide(piece, -1, roadSurfaceAt)];
}

/** Where along a long road bridge the piers stand (arc length); footbridges and short spans have none. */
export function pierStations(piece) {
  const [from, to] = piece.runs;
  const span = to - from;
  if (piece.foot || span < PIER_MIN_SPAN) return [];
  const count = Math.max(1, Math.round(span / PIER_SPACING) - 1);
  return Array.from({ length: count }, (_, k) => from + (span * (k + 1)) / (count + 1));
}

/** The arc length of a polyline at each of its points. */
export function arcLengths(pts) {
  const lengths = [0];
  for (let i = 1; i < pts.length; i++) lengths.push(lengths[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return lengths;
}

/** The centre line's point at arc length `t`, with its segment's direction; `lengths` = arcLengths(piece.pts), when known. */
export function pointAlong(piece, t, lengths = arcLengths(piece.pts)) {
  let i = 1;
  while (i < lengths.length - 1 && lengths[i] < t) i++;
  const k = (t - lengths[i - 1]) / ((lengths[i] - lengths[i - 1]) || 1);
  const [ax, az] = piece.pts[i - 1];
  const [bx, bz] = piece.pts[i];
  return { x: ax + (bx - ax) * k, z: az + (bz - az) * k, dx: bx - ax, dz: bz - az };
}

const STAIR_WINDOW = 3;               // m: the stretch a piece's slope is measured over
export const STAIR_MAX_SLOPE = 0.7;   // 35 degrees: steeper than the steepest flight of real steps in the slice (0.18)

// The steepest slope of a profile [[t, y], ...] over a stretch of at least `window` metres (the first sample that far on).
function steepestSlope(prof, window) {
  let steepest = 0;
  for (let i = 0; i < prof.length; i++) {
    const far = prof.find(([t]) => t - prof[i][0] >= window);
    if (!far) break;
    steepest = Math.max(steepest, Math.abs(far[1] - prof[i][1]) / (far[0] - prof[i][0]));
  }
  return steepest;
}

/**
 * #1791: a footway piece that is a flight of stairs rather than a deck -- a 4 to 6 m stub from a bridge deck down to its bank, as
 * at the Hardbrücke. OSM tags those as a plain `footway`, so the piece comes out as a 60 to 70 degree ramp whose slab hangs off
 * the deck as a tilted wall; the mesh draws the ribbon alone for it. A piece shorter than the window is measured over its length.
 */
export function isStairLike(piece) {
  if (!piece.foot) return false;
  return steepestSlope(piece.prof, Math.min(STAIR_WINDOW, piece.len)) > STAIR_MAX_SLOPE;
}

export const PIER_COLUMN = Object.freeze({
  side: 1.4,       // m: a column is square in plan, this wide
  spacing: 4.5,    // m of deck width per column
  inset: 0.6       // m the outermost column centres stay inside the parapet lines
});

/**
 * The columns of the pier at arc length `t`, across the deck: one per PIER_COLUMN.spacing of width but at least two, evenly
 * spaced over the inset width, each upright, square and turned to the deck direction ((ux, uz), a unit vector).
 */
export function pierColumns(piece, t) {
  const width = 2 * (piece.hw - PIER_COLUMN.inset);
  const count = Math.max(2, Math.round(width / PIER_COLUMN.spacing));
  const here = pointAlong(piece, t);
  const length = Math.hypot(here.dx, here.dz) || 1;
  const ux = here.dx / length;
  const uz = here.dz / length;
  return Array.from({ length: count }, (_, k) => {
    const lateral = -width / 2 + ((k + 0.5) * width) / count;
    return { x: here.x - uz * lateral, z: here.z + ux * lateral, ux, uz, side: PIER_COLUMN.side };
  });
}

/** Ground carriageways (not bridges) as an index: `surfaceAt(x, z)` is `terrainAt` where one covers the point, else -Infinity. */
export function createGroundRoadIndex(roads, terrainAt) {
  const grid = makeGrid(32);
  for (const road of roads) {
    if (road.bridge) continue;
    const half = Math.max(road.w || 4, 2.5) / 2;
    for (let i = 1; i < road.pts.length; i++) {
      const [ax, az] = road.pts[i - 1];
      const [bx, bz] = road.pts[i];
      gridAddSegment(grid, ax, az, bx, bz, half, { ax, az, bx, bz, half });
    }
  }
  return {
    surfaceAt(x, z) {
      for (const s of gridQuery(grid, x, z, 0)) {
        const len2 = (s.bx - s.ax) ** 2 + (s.bz - s.az) ** 2;
        const u = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - s.ax) * (s.bx - s.ax) + (z - s.az) * (s.bz - s.az)) / len2));
        if (Math.hypot(x - (s.ax + (s.bx - s.ax) * u), z - (s.az + (s.bz - s.az) * u)) <= s.half) return terrainAt(x, z);
      }
      return -Infinity;
    }
  };
}

const WALL_ABOVE = 3;   // m: a car this far over the deck is flying past, not driving on it

function ringBox(ring) {
  const xs = ring.map((p) => p[0]);
  const zs = ring.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
}

/** The parapet walls in a grid: `near(x, z, r, y)` gives the wall rings around a car at height `y` (not those of a deck it drives under). */
export function createWallIndex(walls) {
  const grid = makeGrid(32);
  for (const wall of walls) gridAdd(grid, ...ringBox(wall.ring), wall);
  return {
    near(x, z, r, y) {
      return [...gridQuery(grid, x, z, r)].filter((w) => y >= w.y - PARAPET_REACH && y <= w.y + WALL_ABOVE).map((w) => w.ring);
    }
  };
}

/** A footway piece whose middle lies on a road deck is a crossing of that carriageway (OSM draws the zebra as a footway). */
function markCrossings(pieces, roadDecks) {
  for (const piece of pieces) {
    const t = (piece.runs[0] + piece.runs[1]) / 2;
    const [x, z] = cutPolyline(piece.pts, t).at(-1);
    piece.crossing = piece.foot && roadDecks.surfaceAt(x, z, bridgeSurfaceAt(piece, t)) !== null;
  }
}

// Each piece's parapet walls (piece.walls). A parapet is left open where a carriageway meets it: a ground road, or another road
// deck (a footway crossing the carriageway on the deck, or the next carriageway of a wide bridge). #1790: a road deck's parapet is
// also left open towards a sidewalk deck at its height, which OSM draws as a piece of its own overlapping the carriageway -- the
// parapet stood inside it next to its railing. A sidewalk's own railing is never opened towards a carriageway: it is the edge.
function addParapets(pieces, groundRoads, roadDecks, footDecks) {
  const openTo = (piece) => (x, z, y) => Math.max(
    groundRoads.surfaceAt(x, z),
    roadDecks.surfaceAt(x, z, y, piece) ?? -Infinity,
    piece.foot ? -Infinity : footDecks.surfaceAt(x, z, y, piece) ?? -Infinity
  );
  for (const piece of pieces) piece.walls = parapetWalls(piece, openTo(piece));
}

// Each deck area's parapets (area.parapets, the chunks drawn) and their walls (area.walls), open where a ground road or a road
// deck meets the outline.
function addAreaParapets(areas, groundRoads, roadDecks) {
  const openTo = (x, z, y) => Math.max(groundRoads.surfaceAt(x, z), roadDecks.surfaceAt(x, z, y) ?? -Infinity);
  for (const area of areas) {
    area.parapets = parapetChunks(area, openTo);
    area.walls = chunkWalls(area.parapets);
  }
}

/**
 * The bridges resolved once over all the roads there are: the pieces with their profiles, parapet walls (openings decided against
 * every road), piers and crossing marks; the deck areas (#1545: squares over the water, the Rathausbrücke, marked by
 * markWaterCrossings) with theirs, open where a road or a road deck meets their outline; and all the walls. One chain.
 */
export function resolveBridges(roads, terrainAt) {
  const pieces = bridgePieces(roads, terrainAt);
  const roadDecks = createDeckIndex(pieces.filter((piece) => !piece.foot));
  const footDecks = createDeckIndex(pieces.filter((piece) => piece.foot));
  const groundRoads = createGroundRoadIndex(roads, terrainAt);
  addParapets(pieces, groundRoads, roadDecks, footDecks);
  const areas = roads.filter((road) => road.area).map(areaDeck);
  addAreaParapets(areas, groundRoads, roadDecks);
  markCrossings(pieces, roadDecks);
  for (const piece of pieces) piece.piers = pierStations(piece);
  return { pieces, areas, walls: [...pieces, ...areas].flatMap((deck) => deck.walls) };
}

// The deck (piece or area) a road is drawn as: the road's own, else (decks baked to JSON) one of its id that starts where the road
// does (`startOf(deck)`).
function deckLookup(decks, startOf) {
  const byRoad = new Map(decks.map((deck) => [deck.road, deck]));
  const byId = new Map();
  for (const deck of decks) {
    if (deck.road.id == null) continue;
    if (!byId.has(deck.road.id)) byId.set(deck.road.id, []);
    byId.get(deck.road.id).push(deck);
  }
  return (road) => {
    const own = byRoad.get(road);
    if (own) return own;
    const start = road.pts && dropRepeats(road.pts)[0];
    return (byId.get(road.id) || []).find((deck) => start && sameEnd(startOf(deck), start)) || null;
  };
}

/**
 * Everything the PoC needs from resolved bridges: the pieces and deck areas (for drawing), the deck height under a point (for the
 * car's ground), and the parapet walls (for its collision). The terrain is left as it is: a deck end is seated on its bank.
 */
export function assembleBridges({ pieces, areas = [], walls }, terrainAt) {
  const decks = createDeckIndex(pieces);
  const areaIndex = createAreaIndex(areas);
  const wallIndex = createWallIndex(walls);
  const surfaceAt = (x, z, y) => {
    const line = decks.surfaceAt(x, z, y);
    const area = areaIndex.surfaceAt(x, z, y);
    return line === null ? area : area === null ? line : Math.max(line, area);
  };
  return {
    pieces,
    areas,
    pieceFor: deckLookup(pieces, (piece) => piece.start),
    areaFor: deckLookup(areas, (area) => area.ring[0]),
    surfaceAt,
    wallsNear: wallIndex.near,
    /** The height the car stands on: a deck it is on, else the terrain. */
    groundAt: (x, z, y) => surfaceAt(x, z, y) ?? terrainAt(x, z)
  };
}

/** The slice's bridges straight from its roads: resolveBridges, then assembleBridges. */
export function createBridges(roads, terrain) {
  const terrainAt = (x, z) => heightAt(terrain, x, z);
  return assembleBridges(resolveBridges(roads, terrainAt), terrainAt);
}

const bakedRoad = (road) => ({ id: road.id, n: road.n, cls: road.cls });

/**
 * Resolved pieces and deck areas as plain JSON (the tiler bakes each tile's): what drawing, decks and walls need, the road by id.
 * An area keeps its plane (its height) and its parapets as drawn and as walls, so nothing is decided again on the page.
 */
export function bakePieces({ pieces, areas = [] }) {
  return {
    pieces: pieces.map((piece) => ({
      road: bakedRoad(piece.road),
      start: piece.line ? piece.line[0] : piece.start,
      foot: piece.foot, crossing: piece.crossing, hw: piece.hw,
      pts: piece.pts, len: piece.len, runs: piece.runs, prof: piece.prof,
      walls: piece.walls, piers: piece.piers
    })),
    areas: areas.map((area) => ({
      road: bakedRoad(area.road), ring: area.ring, banks: area.banks, plane: area.plane, parapets: area.parapets, walls: area.walls
    }))
  };
}

function unbake(baked) {
  const pieces = baked.pieces.map((piece) => ({ ...piece }));
  const areas = (baked.areas || []).map(deckOnPlane);
  return { pieces, areas, walls: [...pieces, ...areas].flatMap((deck) => deck.walls) };
}

/** The bridges API from baked pieces and areas (bakePieces, through JSON): the same decks and walls as createBridges over them. */
export function bridgesFromPieces(baked, terrainAt) {
  return assembleBridges(unbake(baked), terrainAt);
}
