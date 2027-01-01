// PoC Zürich (#2858): where the ground meets the walls of a hill portal. The walls' tops used to be baked before the road bed: at the
// Milchbucktunnel's north mouth that lifts the terrace over the tube by up to 5.7 m, so the drawn ground hung over the head wall in 4 m teeth with the
// sky under it. And the batter filled grid points inside the cutting: cut away there, but their cells reach out over its front edge, a ridge
// across the road. So the portals are finished once more on the ground as it ends up (finishPortals, tools/portals.mjs):
// - a wall's top is a clean line over that ground, no point of it lower than the ground behind it (hullOver, bridgedOver);
// - the last grid points inside the cutting take the level of the road in front of it (`level`);
// - a wing whose front corner has a street cutting's wall right beside it carries on to that wall (`joins`).
// On the page the edge of the drawn ground lies on the walls' tops (createRims), so there is no gap whatever the grid holds. Pure: no
// three.js, no DOM.
import { pointInRing } from './zuerich-geom.js';
import { PORTAL, toLocal, toWorld } from './zuerich-portals.js';
import { CUTTING, farPoint, wallPoint } from './zuerich-cuttings.js';

export const RIM = Object.freeze({
  bridge: 8,    // m of a wing's top a straight stretch spans at most: the grid's teeth are 4 to 6 m long, the hill's own sweep is longer
  level: 0.5,   // m: ground before a cutting this close to its floor is level with it
  lift: 2       // m the ground is raised at most to meet a wall's top: past a gallery it lies far under the wall, and a bank up to it would be made up
});

const ON_LINE = 0.01;   // m from a wall's line within which a point of the drawn ground lies on it (the ring is rounded to cm)
const round2 = (value) => Math.round(value * 100) / 100 + 0;

/**
 * The upper hull of the profile `points` ([[s, y], ...], s rising) read back at its own s: the lowest line that is bent one way only and
 * lies on or over every point. A wall's top that follows the 4 m grid point by point is a saw; its hull is a few straight stretches.
 */
export function hullOver(points) {
  const hull = [];
  for (const point of points) {
    while (hull.length >= 2) {
      const [a, b] = [hull[hull.length - 2], hull[hull.length - 1]];
      if ((b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0]) < 0) break;
      hull.pop();
    }
    hull.push(point);
  }
  let k = 1;
  return points.map(([s, y]) => {
    if (hull.length < 2) return y;
    while (k < hull.length - 1 && hull[k][0] < s) k++;
    const [a, b] = [hull[k - 1], hull[k]];
    return a[1] + ((b[1] - a[1]) * (s - a[0])) / (b[0] - a[0] || 1);
  });
}

/** hullOver through a window of `reach` along the profile: it bridges what is shorter than that and follows what is longer. */
export function bridgedOver(points, reach) {
  return points.map(([s, y], k) => {
    let top = y;
    for (let i = k - 1; i >= 0; i--) {
      for (let j = k + 1; j < points.length && points[j][0] - points[i][0] <= reach; j++) {
        const [[a, ya], [b, yb]] = [points[i], points[j]];
        top = Math.max(top, ya + ((yb - ya) * (s - a)) / (b - a));
      }
    }
    return top;
  });
}

// The head wall's top over the ground at the face, no lower than the crown it covers.
function headTop(portal, groundAt) {
  const over = portal.top.map(([lat]) => [lat, Math.max(portal.crown, groundAt(...toWorld(portal, portal.face, lat))) + PORTAL.coping]);
  return hullOver(over).map((y, k) => [over[k][0], round2(y)]);
}

// A wing's top from the head wall's corner (`from`) down to its front corner, where the wall that carries it on (`to`) takes over. Beside a street
// up on the hill it bridges nothing: the ground raised to it would lie on the carriageway.
function wingTop(wing, from, to, groundAt, besideStreet) {
  const last = wing.length - 1;
  const [[ax, az]] = wing;
  const over = wing.map(([x, z, floor], k) => [Math.hypot(x - ax, z - az), k === 0 ? from : k === last && to !== null ? to : Math.max(floor, groundAt(x, z)) + PORTAL.coping]);
  const tops = bridgedOver(over, RIM.bridge);
  return wing.map(([x, z, floor], k) => [x, z, floor, round2(besideStreet(x, z) ? over[k][1] : tops[k])]);
}

/**
 * The end of a street cutting's wall nearest a wing's front corner, within CUTTING.joinWing m of it and before the cutting: `[x, z, floor, top, farX, farZ]`,
 * the top with its coping as the wall is drawn and the far end of the street cutting's last cross-section, or null.
 */
function wallBeside(portal, [x, z], cuttings) {
  let best = null;
  for (const cutting of cuttings) {
    for (const k of [0, cutting.pts.length - 1]) {
      const foot = wallPoint(cutting, k);
      const gap = Math.hypot(foot[0] - x, foot[1] - z);
      const [, , floor, top] = cutting.pts[k];
      if (gap > CUTTING.joinWing || (best && gap >= best.gap) || top - floor < CUTTING.minWall || toLocal(portal, ...foot).d > portal.front) continue;
      best = { gap, end: [round2(foot[0]), round2(foot[1]), floor, round2(top + CUTTING.coping), ...farPoint(cutting, k).map(round2)] };
    }
  }
  return best?.end ?? null;
}

// Whether (d, lat) of a portal's frame lies in its cutting, `u` read off the ring's corners.
function inCutting(portal, d, lat) {
  if (d > portal.face || d < portal.front) return false;
  const [faceLeft, faceRight, frontRight, frontLeft] = portal.ring.map(([x, z]) => toLocal(portal, x, z).lat);
  const u = (portal.face - d) / (portal.face - portal.front);
  return lat > faceLeft + (frontLeft - faceLeft) * u && lat < faceRight + (frontRight - faceRight) * u;
}

const floorOf = (portal, lat) => portal.ends.reduce((best, end) => (Math.abs(end.lat - lat) < Math.abs(best.lat - lat) ? end : best)).floor;

/**
 * The grid points `[x, z, y]` in the cutting whose cells reach over its front edge, taken down to the ground a cell in front of it: nothing of
 * them is drawn in the cutting, but the ground, the ribbon and the car before it read them. Where that ground is level with the cutting's floor
 * they lie as far under the floor as it lies over it, so that the ground comes out at the floor on the edge between them.
 */
function levelPoints(portal, groundAt, lattice, besideStreet) {
  const reach = lattice.step * Math.SQRT2;
  const [xs, zs] = [0, 1].map((axis) => portal.ring.map((point) => point[axis]));
  const lines = (values, origin) => {
    const from = Math.ceil((Math.min(...values) - origin) / lattice.step);
    const to = Math.floor((Math.max(...values) - origin) / lattice.step);
    return Array.from({ length: Math.max(0, to - from + 1) }, (_, k) => origin + (from + k) * lattice.step);
  };
  const out = [];
  for (const z of lines(zs, lattice.z0)) {
    for (const x of lines(xs, lattice.x0)) {
      const { d, lat } = toLocal(portal, x, z);
      if (d - portal.front >= reach || !inCutting(portal, d, lat)) continue;
      const floor = floorOf(portal, lat);
      if (besideStreet(x, z)) continue;   // the edge of the street up there reads the same cells
      const over = groundAt(...toWorld(portal, portal.front - lattice.step, lat)) - floor;
      if (over < -RIM.level) continue;   // the cutting stands proud of the ground before it: its sill closes that step
      // #2876: behind a street that crosses right in front (`front` past the mouth) they lie on the floor: that street is on its level already
      const y = round2(floor + (portal.front > 0 ? 0 : Math.abs(over) <= RIM.level ? -over : over));
      if (y < groundAt(x, z) - 0.005) out.push([x, z, y]);
    }
  }
  return out;
}

// How high the ground lies on a wall with the top `top`: under its coping, unless that is far over the ground there. Behind the head wall and beside a wing that a street
// cutting's wall carries on (`joined`) it always does: there is hill all along, and that wall's bench lies at its top too (liftAt, zuerich-cuttings.js).
const rimOf = (top, ground, joined = false) => round2(!joined && top - PORTAL.coping - ground > RIM.lift ? ground : top - PORTAL.coping);

/**
 * The hill `portals` finished on `groundAt`, the ground with every bed in it: `top` and `wings` as clean lines over it, `sill` on the levelled
 * ground, `rims` (the ground's height along the head wall and the two wings, as evenly spaced as those), `level` (the grid points gradeTile writes last) and `joins` (per wing the wall's end it carries on to, wallBeside, or null).
 * `streetsOver(portal)` gives `besideStreet(x, z)`, whether the carriageway of a street up on the hill over that portal lies within a cell of the grid, `levelled(points)` gives `groundAt` with those points written in. Everything else about a portal, and every other portal, stays as it is.
 */
export function finishPortals(portals, groundAt, lattice, cuttings, streetsOver, levelled) {
  return portals.map((portal) => {
    if (portal.cls !== 'hill') return portal;
    const besideStreet = streetsOver(portal);
    const level = levelPoints(portal, groundAt, lattice, besideStreet);
    const before = levelled(level);
    const joins = portal.wings.map((wing) => wallBeside(portal, wing[wing.length - 1], cuttings));
    const top = headTop(portal, groundAt);
    const wings = portal.wings.map((wing, side) => wingTop(wing, top[side === 0 ? 0 : top.length - 1][1], joins[side]?.[3] ?? null, groundAt, besideStreet));
    const rims = [top.map(([lat, y]) => rimOf(y, groundAt(...toWorld(portal, portal.face, lat)), true)), 
      ...wings.map((wing, side) => wing.map(([x, z, , y]) => rimOf(y, groundAt(x, z), joins[side] !== null)))];
    return { ...portal, wings, sill: portal.sill.map(([x, z]) => [x, z, round2(before(x, z))]), top, rims, level, joins };
  });
}

// ---------------------------------------------------------------- on the page

const rimmed = (portals) => portals.filter((portal) => portal.cls === 'hill' && portal.level);

function edge([ax, az], [bx, bz], tops) {
  const length = Math.hypot(bx - ax, bz - az) || 1;
  return { ax, az, ex: (bx - ax) / length, ez: (bz - az) / length, length, tops };
}

// The three walled edges of a cutting as `{ ax, az, ex, ez, length, tops }`: the tops of the ground along it, evenly spaced from `a`.
function edgesOf(portal) {
  const [faceLeft, faceRight, frontRight, frontLeft] = portal.ring;
  const [head, left, right] = portal.rims;
  return [edge(faceLeft, faceRight, head), edge(faceLeft, frontLeft, left), edge(faceRight, frontRight, right)];
}

/**
 * The strips of ground between a cutting's front edge and the first cross-section of the street cutting that carries it on (`joins`), a metre or
 * two wide: `{ portal, ring, wall, floorAt }`. Neither cutting cuts them, and the grid's bank reached over them onto the carriageway. `ring` is
 * convex, `wall` the joint's edge as in edgesOf, `floorAt` the level between the two floors. None where the two overlap.
 */
function stripsOf(portal) {
  return (portal.joins ?? []).flatMap((end, side) => {
    if (end === null) return [];
    const [x, z, floor, top, farX, farZ] = end;
    const [corner, other] = side === 0 ? [portal.ring[3], portal.ring[2]] : [portal.ring[2], portal.ring[3]];
    const [ex, ez] = [other[0] - corner[0], other[1] - corner[1]];
    const u = Math.max(0, Math.min(1, ((farX - corner[0]) * ex + (farZ - corner[1]) * ez) / (ex * ex + ez * ez)));
    const ring = [corner, [x, z], [farX, farZ], [corner[0] + ex * u, corner[1] + ez * u]];
    const depth = portal.front - toLocal(portal, x, z).d;
    if (depth < ON_LINE || portal.front - toLocal(portal, farX, farZ).d < ON_LINE || !isConvex(ring)) return [];
    const rim = portal.rims[side + 1];
    const own = floorOf(portal, toLocal(portal, ...corner).lat);
    return [{ portal, ring, wall: edge(corner, [x, z], [rim[rim.length - 1], top - PORTAL.coping]),
      floorAt: (px, pz) => own + (floor - own) * Math.max(0, Math.min(1, (portal.front - toLocal(portal, px, pz).d) / depth)) }];
  });
}

const isConvex = (ring) => {
  const turns = ring.map(([ax, az], k) => {
    const [[bx, bz], [cx, cz]] = [ring[(k + 1) % ring.length], ring[(k + 2) % ring.length]];
    return Math.sign((bx - ax) * (cz - bz) - (bz - az) * (cx - bx));
  });
  return turns.every((turn) => turn === turns[0] && turn !== 0);
};

/** The strips as shapes for the terrain's cut: nothing drops, but the ground is `split` along them, so rimAt can lay them level. */
export const stripShapes = (portals) => rimmed(portals).flatMap(stripsOf).map(({ ring }) => ({ ring, drops: () => false, splits: true }));

function onEdge({ ax, az, ex, ez, length, tops }, x, z) {
  const along = (x - ax) * ex + (z - az) * ez;
  if (along < -ON_LINE || along > length + ON_LINE || Math.abs((x - ax) * ez - (z - az) * ex) > ON_LINE) return null;
  const at = Math.max(0, Math.min(tops.length - 1, (along / length) * (tops.length - 1)));
  const k = Math.min(tops.length - 2, Math.floor(at));
  return tops[k] + (tops[k + 1] - tops[k]) * (at - k);
}

/**
 * The walls of the finished hill portals as `rimAt(x, z, cx, cz)`: the height of the drawn ground at a point of a piece (its middle at (cx, cz))
 * that lies on a portal's wall, else null. The ground in front of the cutting (the piece's middle lies there) keeps its own height: at a front
 * corner the road and the bank meet, 10 m apart in height. The strip before a joint lies level (stripsOf). A portal without `level` is one from before #2858 and has no rim.
 */
export function createRims(portals) {
  const boxOf = (ring) => {
    const [xs, zs] = [0, 1].map((axis) => ring.map((point) => point[axis]));
    return [Math.min(...xs) - ON_LINE, Math.min(...zs) - ON_LINE, Math.max(...xs) + ON_LINE, Math.max(...zs) + ON_LINE];
  };
  const rims = rimmed(portals).map((portal) => ({ portal, edges: edgesOf(portal), box: boxOf(portal.ring) }));
  const strips = rimmed(portals).flatMap(stripsOf).map((strip) => ({ ...strip, box: boxOf(strip.ring) }));
  const within = (box, x, z) => x >= box[0] && x <= box[2] && z >= box[1] && z <= box[3];
  return (x, z, cx, cz) => {
    for (const { ring, wall, floorAt, box } of strips) {
      if (!within(box, x, z)) continue;
      if (pointInRing(cx, cz, ring)) return floorAt(x, z);
      const top = onEdge(wall, x, z);
      if (top !== null) return top;
    }
    for (const { portal, edges, box } of rims) {
      if (!within(box, x, z)) continue;
      for (const wall of edges) {
        const top = onEdge(wall, x, z);
        if (top !== null && toLocal(portal, cx, cz).d > portal.front) return top;
      }
    }
    return null;
  };
}
