// #1634: the AV Bodenbedeckung sidewalks (Trottoir) and traffic islands (Verkehrsinsel) of the Zürich frame
// (data/walks.json, pipeline/av_walks.py) -- parsing the frame-wide sidecar, clipping it into a tile's box, and the
// index a tile's ground and car physics ask whether (x, z) stands on a walk. Pure: no three.js, no DOM.
import { makeGrid, gridAdd, gridQuery } from '../../../world.js';
import { ringTouches, clipRing } from './zuerich-slice.js';
import { pointInRing } from './zuerich-geom.js';
import { ROAD_LIFT } from './zuerich-roads.js';

// #1634: a sidewalk stands on a kerb over the road, not on the terrain the road is lifted off (zuerich-roads.js).
export const KERB_HEIGHT = 0.12;
export const WALK_TOP = ROAD_LIFT + KERB_HEIGHT;

const WALK_INDEX_CELL = 32;

const KINDS = new Set(['trottoir', 'insel']);
const isPoint = (p) => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);
const isRing = (ring) => Array.isArray(ring) && ring.length >= 3 && ring.every(isPoint);
const list = (value) => (Array.isArray(value) ? value : []);

function parseWalk(walk) {
  if (!walk || typeof walk.id !== 'string' || !KINDS.has(walk.kind) || !isRing(walk.ring)) return null;
  return { id: walk.id, kind: walk.kind, ring: walk.ring, holes: list(walk.holes).filter(isRing) };
}

/** The walks document (pipeline/av_walks.py's `walks.json`), with broken records dropped. Throws on a document this
 * code was not written for (a future format version, or `walks` not an array at all). */
export function parseWalks(doc) {
  if (!doc || doc.version !== 1 || !Array.isArray(doc.walks)) {
    throw new Error(`unsupported walks document (version ${doc && doc.version})`);
  }
  return { walks: doc.walks.map(parseWalk).filter(Boolean) };
}

/** `walks` clipped to `box` (ring and holes), dropped where the clip leaves no ring. */
export function cutWalks(walks, box) {
  const out = [];
  for (const walk of walks) {
    if (!ringTouches(walk.ring, box)) continue;
    const ring = clipRing(walk.ring, box);
    if (ring.length < 3) continue;
    const holes = walk.holes.filter((hole) => ringTouches(hole, box)).map((hole) => clipRing(hole, box)).filter((hole) => hole.length >= 3);
    out.push({ ...walk, ring, holes });
  }
  return out;
}

function ringBounds(ring) {
  const xs = ring.map((p) => p[0]);
  const zs = ring.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
}

/** `(x, z) => true` inside a walk's ring and outside every one of its holes, else `false`: a 32 m grid over the
 * walks' boxes, so a point only tests the walks that can contain it. */
export function walkIndex(walks) {
  const grid = makeGrid(WALK_INDEX_CELL);
  for (const walk of walks) gridAdd(grid, ...ringBounds(walk.ring), walk);
  return (x, z) => {
    for (const walk of gridQuery(grid, x, z, 0)) {
      if (pointInRing(x, z, walk.ring) && !walk.holes.some((hole) => pointInRing(x, z, hole))) return true;
    }
    return false;
  };
}
