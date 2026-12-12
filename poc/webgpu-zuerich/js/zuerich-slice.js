// PoC Zürich (#1485): cuts the Zürich world (tests/fixtures/poc-zuerich/world.json) down to the game box.
// Pure: no three.js, no DOM, so node --test can load it.

// World metres around the world origin (Zürich Altstadt, LV95 2683375 / 1247374). The world file is already the
// game box: the whole of it is the slice, 2250 m across, so nothing is cut (meta.json bbox.lv95 is 2250 m square).
export const SLICE = { x0: -1125, x1: 1125, z0: -1125, z1: 1125 };

// Geometry is clipped to the slice plus this margin, and the terrain is built over the same outer box: a feature
// that straddles the edge then still stands on ground instead of floating past it. Fog hides the edge itself.
export const MARGIN = 300;

export function expandBox(box, margin) {
  return { x0: box.x0 - margin, x1: box.x1 + margin, z0: box.z0 - margin, z1: box.z1 + margin };
}

export function inSlice(x, z, box = SLICE) {
  return x >= box.x0 && x <= box.x1 && z >= box.z0 && z <= box.z1;
}

// A feature counts as touching the box when its bounding box overlaps it: a road that crosses the slice without a
// single vertex inside is kept too.
export function ringTouches(ring, box) {
  if (!ring || ring.length === 0) return false;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return maxX >= box.x0 && minX <= box.x1 && maxZ >= box.z0 && minZ <= box.z1;
}

// Every component of the point, not just x and z: a tunnel axis ([x, z, floor], #1590) keeps its floor height through the cut.
const lerpPoint = (a, b, t) => a.map((value, k) => value + (b[k] - value) * t);

// The part [t0, t1] of the segment a -> b inside the closed box (Liang-Barsky), or null when it misses the box.
function segmentInside(a, b, box) {
  let t0 = 0;
  let t1 = 1;
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  for (const [p, q] of [[-dx, a[0] - box.x0], [dx, box.x1 - a[0]], [-dz, a[1] - box.z0], [dz, box.z1 - a[1]]]) {
    if (p === 0) {
      if (q < 0) return null;
    } else if (p < 0) t0 = Math.max(t0, q / p);
    else t1 = Math.min(t1, q / p);
  }
  return t0 <= t1 ? [t0, t1] : null;
}

// Splits a polyline into the pieces that run inside the box, each cut off exactly on the edge. #1551: a segment that crosses
// the box without a vertex inside it (past the corner of a tile) is kept too.
export function clipPolyline(pts, box) {
  const pieces = [];
  let piece = [];
  const close = () => {
    if (piece.length >= 2) pieces.push(piece);
    piece = [];
  };
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const inside = segmentInside(a, b, box);
    if (!inside) {
      close();
      continue;
    }
    const [t0, t1] = inside;
    if (piece.length === 0 || t0 > 0) {
      close();
      piece.push(t0 > 0 ? lerpPoint(a, b, t0) : a);
    }
    piece.push(t1 < 1 ? lerpPoint(a, b, t1) : b);
    if (t1 < 1) close();
  }
  close();
  return pieces;
}

const EDGES = [
  { keep: (p, box) => p[0] >= box.x0, cut: (a, b, box) => (box.x0 - a[0]) / (b[0] - a[0]) },
  { keep: (p, box) => p[0] <= box.x1, cut: (a, b, box) => (box.x1 - a[0]) / (b[0] - a[0]) },
  { keep: (p, box) => p[1] >= box.z0, cut: (a, b, box) => (box.z0 - a[1]) / (b[1] - a[1]) },
  { keep: (p, box) => p[1] <= box.z1, cut: (a, b, box) => (box.z1 - a[1]) / (b[1] - a[1]) }
];

// Sutherland-Hodgman against the four box edges: the clip region is convex, so one pass per edge is exact.
export function clipRing(ring, box) {
  let output = ring;
  for (const edge of EDGES) {
    const input = output;
    output = [];
    for (let i = 0; i < input.length; i++) {
      const current = input[i];
      const previous = input[(i + input.length - 1) % input.length];
      const currentIn = edge.keep(current, box);
      const previousIn = edge.keep(previous, box);
      if (currentIn !== previousIn) output.push(lerpPoint(previous, current, edge.cut(previous, current, box)));
      if (currentIn) output.push(current);
    }
    if (output.length === 0) return [];
  }
  return output.length >= 3 ? output : [];
}

const list = (value) => (Array.isArray(value) ? value : []);

function slicePolylines(items, box) {
  const out = [];
  for (const item of items) {
    if (!ringTouches(item.pts, box)) continue;
    for (const pts of clipPolyline(item.pts, box)) out.push({ ...item, pts });
  }
  return out;
}

function sliceRings(items, box) {
  const out = [];
  for (const item of items) {
    if (!ringTouches(item.ring, box)) continue;
    const ring = clipRing(item.ring, box);
    if (ring.length >= 3) out.push({ ...item, ring });
  }
  return out;
}

// Water bodies carry several rings; a body is kept with whichever of its rings survives the clip.
function sliceWater(items, box) {
  const out = [];
  for (const item of items) {
    const rings = list(item.rings)
      .filter((ring) => ringTouches(ring, box))
      .map((ring) => clipRing(ring, box))
      .filter((ring) => ring.length >= 3);
    if (rings.length > 0) out.push({ ...item, rings });
  }
  return out;
}

/**
 * Everything the PoC draws, cut out of a parsed world.json. Missing optional arrays come back empty, so a
 * world file without `streams`, `fields` or `props` builds the same way.
 */
export function sliceWorld(world = {}, box = SLICE) {
  const outer = expandBox(box, MARGIN);
  return {
    roads: slicePolylines(list(world.roads), outer),
    streams: slicePolylines(list(world.streams), outer),
    buildings: list(world.buildings).filter((building) => ringTouches(building.ring, box)),
    water: sliceWater(list(world.water), outer),
    forests: sliceRings(list(world.forests), outer),
    fields: sliceRings(list(world.fields), outer),
    props: list(world.props).filter((prop) => inSlice(prop.x, prop.z, box)),
  };
}
