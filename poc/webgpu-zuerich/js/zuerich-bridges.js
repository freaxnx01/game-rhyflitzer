// PoC Zürich (#1511): the bridges of the slice -- their deck height profile, where the car can stand on a deck, the parapet
// lines and walls, the piers, and the ramp that joins a bank road to a deck end. Pure: no three.js, no DOM, so node --test
// can load it. The height maths is the game's (world.js): profileY, bridgeSurfaceAt, bridgeAccepts, parapetBlocksRoad.
import { heightAt } from './zuerich-geom.js';
import {
  densify, polylineLength, offsetPolyline, makeGrid, gridAdd, gridAddSegment, gridQuery, dropRepeats, PARAPET_REACH,
  bridgeSurfaceAt, bridgeAccepts, parapetBlocksRoad
} from '../../../world.js';

const FOOT_CLASSES = new Set(['footway', 'path', 'steps', 'cycleway', 'pedestrian']);
const JOINT_GAP = 0.5;        // m: two pieces whose ends lie this close are one bridge
const SAMPLE_STEP = 4;        // m: the centre line gets a vertex at least this often, so the ribbon follows the profile
const DECK_EDGE_SLACK = 0.3;  // m: the deck reaches this far past the parapet line (the parapet stands there)
const WALL_THICK = 0.6;       // m: the collision wall behind the parapet line; the car capsule cannot tunnel through it
const WALL_CHUNK = 4;         // m: wall pieces are this long, and each is tested against the road under it
const PIER_SPACING = 16;
const PIER_MIN_SPAN = 20;     // m: a shorter bridge needs no pier
const RAMP_LENGTH = 16;       // m: a bank road climbs to a deck end over this distance
const RAMP_SHOULDER = 2.5;    // m: the ramp fades out sideways over this width past the deck's half width
const RAMP_MIN_RISE = 0.2;    // m: a deck end closer to the bank than this needs no ramp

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
  const len = polylineLength(line);
  return {
    road, len, foot: isFootbridge(road),
    hw: Math.max(road.w || 4, 2.5) / 2,
    pts: densify(line, SAMPLE_STEP),
    prof: Array.isArray(road.tlm) && road.tlm.length >= 2 ? road.tlm : null
  };
}

// A piece without a measured profile runs between its end heights: the deck height of a profiled piece it joins, else the terrain.
function fillEndHeights(pieces, terrainAt) {
  const profiled = pieces.filter((p) => p.prof);
  for (const piece of pieces) {
    if (piece.prof) continue;
    const heights = endsOf(piece.pts).map((end) => {
      for (const other of profiled) {
        const [a, b] = endsOf(other.pts);
        if (sameEnd(end, a)) return bridgeSurfaceAt(other, 0);
        if (sameEnd(end, b)) return bridgeSurfaceAt(other, other.len);
      }
      return terrainAt(end[0], end[1]);
    });
    piece.prof = [[0, heights[0]], [piece.len, heights[1]]];
  }
}

/** One piece per bridge road, with its densified centre line and its deck height profile [[t, y], ...]. */
export function bridgePieces(roads, terrainAt) {
  const pieces = roads.filter((road) => road.bridge && road.pts.length >= 2).map(makePiece).filter((p) => p.len > 0);
  fillEndHeights(pieces, terrainAt);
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
    surfaceAt(x, z, y) {
      let best = null;
      for (const s of gridQuery(grid, x, z, 0)) {
        const u = s.length === 0 ? 0 : Math.min(1, Math.max(0, ((x - s.ax) * (s.bx - s.ax) + (z - s.az) * (s.bz - s.az)) / (s.length * s.length)));
        if (Math.hypot(x - (s.ax + (s.bx - s.ax) * u), z - (s.az + (s.bz - s.az) * u)) > s.piece.hw + DECK_EDGE_SLACK) continue;
        const surface = bridgeSurfaceAt(s.piece, s.t0 + u * s.length);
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

function wallSide(piece, sign, roadSurfaceAt) {
  const inner = offsetPolyline(piece.pts, sign * piece.hw);
  const outer = offsetPolyline(piece.pts, sign * (piece.hw + WALL_THICK));
  const walls = [];
  let t = 0;
  let chunkStart = 0;
  let chunkT = 0;
  for (let i = 1; i < piece.pts.length; i++) {
    t += Math.hypot(piece.pts[i][0] - piece.pts[i - 1][0], piece.pts[i][1] - piece.pts[i - 1][1]);
    if (t - chunkT < WALL_CHUNK - 1e-6 && i < piece.pts.length - 1) continue;
    const mid = [(inner[chunkStart][0] + inner[i][0]) / 2, (inner[chunkStart][1] + inner[i][1]) / 2];
    const y = bridgeSurfaceAt(piece, (chunkT + t) / 2);
    if (!parapetBlocksRoad(y, roadSurfaceAt(mid[0], mid[1]))) walls.push({ ring: wallRing(inner, outer, chunkStart, i), y });
    chunkStart = i;
    chunkT = t;
  }
  return walls;
}

/**
 * The parapet as collision walls, in chunks of about 4 m: { ring, y } with the deck height at the chunk. A chunk where a
 * carriageway meets the deck (the game's parapetBlocksRoad: that road lies within PARAPET_REACH of the deck) is left open.
 * `roadSurfaceAt(x, z)` is the height of a ground road there, or -Infinity.
 */
export function parapetWalls(piece, roadSurfaceAt) {
  return [...wallSide(piece, 1, roadSurfaceAt), ...wallSide(piece, -1, roadSurfaceAt)];
}

/** Where along a long road bridge the piers stand (arc length); footbridges and short spans have none. */
export function pierStations(piece) {
  if (piece.foot || piece.len < PIER_MIN_SPAN) return [];
  const count = Math.max(1, Math.round(piece.len / PIER_SPACING) - 1);
  return Array.from({ length: count }, (_, k) => (piece.len * (k + 1)) / (count + 1));
}

function rampAt(terrainY, deckY, s) {
  const blend = s / RAMP_LENGTH;
  return deckY * (1 - blend) + terrainY * blend;
}

function raiseEnd(terrain, piece, endIndex) {
  const { hdr, data } = terrain;
  const pts = piece.pts;
  const end = endIndex === 0 ? pts[0] : pts[pts.length - 1];
  const next = endIndex === 0 ? pts[1] : pts[pts.length - 2];
  const length = Math.hypot(end[0] - next[0], end[1] - next[1]) || 1;
  const ux = (end[0] - next[0]) / length;
  const uz = (end[1] - next[1]) / length;
  const deckY = bridgeSurfaceAt(piece, endIndex === 0 ? 0 : piece.len);
  const reach = RAMP_LENGTH + piece.hw + RAMP_SHOULDER;
  const i0 = Math.max(0, Math.floor((end[0] - reach - hdr.x0) / hdr.step));
  const i1 = Math.min(hdr.w - 1, Math.ceil((end[0] + reach - hdr.x0) / hdr.step));
  const j0 = Math.max(0, Math.floor((end[1] - reach - hdr.z0) / hdr.step));
  const j1 = Math.min(hdr.h - 1, Math.ceil((end[1] + reach - hdr.z0) / hdr.step));
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const dx = hdr.x0 + i * hdr.step - end[0];
      const dz = hdr.z0 + j * hdr.step - end[1];
      const along = dx * ux + dz * uz;
      const lateral = Math.abs(dx * uz - dz * ux);
      if (along < 0 || along > RAMP_LENGTH) continue;
      const side = Math.min(1, Math.max(0, 1 - (lateral - piece.hw) / RAMP_SHOULDER));
      const here = data[j * hdr.w + i];
      const target = rampAt(here, deckY, along);
      if (target > here) data[j * hdr.w + i] = here + (target - here) * side;
    }
  }
}

/**
 * The terrain model has no quay walls: beside a bridge the bank can lie metres under the deck's end. This lifts the terrain
 * grid in place along each deck end, as a ramp up to the end's height over RAMP_LENGTH, so the bank roads (drawn and driven
 * on the terrain) meet the deck without a step. Raises only; call before anything samples the terrain.
 */
export function raiseApproaches(terrain, pieces) {
  for (const piece of pieces) {
    for (const endIndex of [0, 1]) {
      const end = endIndex === 0 ? piece.pts[0] : piece.pts[piece.pts.length - 1];
      const terrainY = sampleNearest(terrain, end[0], end[1]);
      if (bridgeSurfaceAt(piece, endIndex === 0 ? 0 : piece.len) - terrainY > RAMP_MIN_RISE) raiseEnd(terrain, piece, endIndex);
    }
  }
}

function sampleNearest({ hdr, data }, x, z) {
  const i = Math.min(hdr.w - 1, Math.max(0, Math.round((x - hdr.x0) / hdr.step)));
  const j = Math.min(hdr.h - 1, Math.max(0, Math.round((z - hdr.z0) / hdr.step)));
  return data[j * hdr.w + i];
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

/**
 * Everything the PoC needs from the slice's bridges: the pieces (for drawing), the deck height under a point (for the
 * car's ground), and the parapet walls (for its collision). Lifts the terrain at the deck ends in place, so call it
 * before anything else samples the terrain.
 */
export function createBridges(roads, terrain) {
  const terrainAt = (x, z) => heightAt(terrain, x, z);
  const pieces = bridgePieces(roads, terrainAt);
  raiseApproaches(terrain, pieces);
  const decks = createDeckIndex(pieces);
  const groundRoads = createGroundRoadIndex(roads, terrainAt);
  const walls = createWallIndex(pieces.flatMap((piece) => parapetWalls(piece, groundRoads.surfaceAt)));
  const byRoad = new Map(pieces.map((piece) => [piece.road, piece]));
  return {
    pieces,
    pieceFor: (road) => byRoad.get(road) || null,
    surfaceAt: decks.surfaceAt,
    wallsNear: walls.near,
    /** The height the car stands on: a deck it is on, else the terrain. */
    groundAt: (x, z, y) => decks.surfaceAt(x, z, y) ?? terrainAt(x, z)
  };
}
