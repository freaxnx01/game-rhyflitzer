// PoC Zürich (#1940): a tunnel portal -- a group of tunnel ends, not a single end. TLM files a twin tube as two lines 5.7 m
// apart, so a head wall per end put a pier of each wall into the other carriageway. A portal merges the ends' openings, says
// whether the hill covers the tube there (`hill`), has swallowed the mouth (`buried`) or is not there at all (`open`), and for a
// hill portal bakes the face its head wall stands on, the cutting in front of it and the heights its walls reach.
// Baked into data/portals.json by tools/portals.mjs, not computed at runtime: a tile would sample a neighbour that is not loaded
// yet (and only its 20 m coarse heights), so the wall would differ between loads. Pure: no three.js, no DOM.
// zuerich-tunnels.js reads the frame math (toWorld, toLocal) back from here, which is why the two modules import each other;
// both only ever call across at call time, so the cycle resolves.
import { APPROACH, CEILING, KEEP, ON_THE_HILL, SMEAR, UNDERPASS, axisGap, floorAlong, isFootpath, prepareTube, mouthOf, lineSamples } from './zuerich-tunnels.js';
import { pointInRing } from './zuerich-geom.js';
import { BATTER, batterOf, batterOfMouth, gradedHeightAt } from './zuerich-portal-batter.js';
import { galleryStreetPoints, pointsAlong } from './zuerich-galleries.js';

export const PORTAL = Object.freeze({
  pier: 1.2,        // m of head wall beside the outermost opening
  close: 2,         // m of an open portal's closing wall beside the outermost opening
  join: 1,          // m: openings closer than this are one opening
  faceCover: 1.5,   // m of terrain over the crown from which the hill covers the tube (= COVER)
  faceHold: 4,      // m the cover has to hold behind the face
  faceKept: 16,     // m of ground the tube itself keeps (KEEP) the cutting in front of a face may take away (#2762)
  faceReach: 45,    // m: a face further in than this means the tube stands in the open
  buried: 1,        // m of terrain over the crown at the mouth from which there is no portal at all
  toeReach: 12,     // m in front of the mouth the cutting may start at the earliest
  toeStep: 0.3,     // m: terrain this close to the floor counts as level
  flare: 0.5,       // m per m the wing walls open towards the road
  flareStep: 0.1,   // m per m by which a wing opens less where a street runs along the hill beside it (#2762)
  buries: 1,        // m of batter on a street before a cutting from which it is a bank across the street (#2762)
  coping: 0.35,     // m the wall top stands over the terrain
  copingDepth: 0.4, // m the coping's top face reaches back
  step: 0.5,        // m between the depths the face and the front are looked for at
  sample: 2,        // m between the samples across the openings
  bake: 1           // m between the baked top, wing and sill points
});

// + 0 turns the -0 a rounded small negative leaves into 0, so the baked JSON never carries a "-0".
const round2 = (value) => Math.round(value * 100) / 100 + 0;
const round6 = (value) => Math.round(value * 1e6) / 1e6 + 0;
const point2 = ([x, z]) => [round2(x), round2(z)];

// #2876: the streets in front of a hill portal (behindTheStreets)
const CROSSING = Object.freeze({
  across: 0.5,   // |cos| between a street and the portal's direction under which it crosses in front of it
  clear: 0.5,    // m between such a street's carriageway and the cutting behind it
  depth: 3,      // m of cutting that stay at least
  beside: 24,    // m to either side of the portal its streets are laid level, and within which another mouth opens onto the same junction
  level: 1.5,    // m the floors of such mouths differ by at most
  pier: 2.5,     // m beside the head wall the hill stays as well
  strip: 5.7     // m either side of a street's line its level is set at: a 4 m cell's diagonal, the road bed levels the rest of the carriageway
});
const ceilingOf = (kind) => CEILING[kind] ?? CEILING.road;

/** The world point of the portal frame's (`d`, `lat`): `d` metres into the hill from the mouth line, `lat` across it. */
export function toWorld(portal, d, lat) {
  const [ox, oz] = portal.origin;
  const [ux, uz] = portal.out;
  return [ox - ux * d - uz * lat, oz - uz * d + ux * lat];
}

/** The portal frame's { d, lat } of a world point: the inverse of toWorld. */
export function toLocal(portal, x, z) {
  const [ox, oz] = portal.origin;
  const [ux, uz] = portal.out;
  const dx = x - ox;
  const dz = z - oz;
  return { d: -(dx * ux + dz * uz), lat: ux * dz - uz * dx };
}

// Every end of `tunnels` that is a real portal (not an "edge" the frame box cut, not a joint with the next tunnel).
function portalMouths(tunnels) {
  const mouths = [];
  for (const tunnel of tunnels) {
    if (!tunnel.pts || tunnel.pts.length < 2) continue;
    const tube = prepareTube(tunnel);
    for (const end of [0, 1]) {
      if (tunnel.portals[end] !== true) continue;
      mouths.push({ tube, end, ...mouthOf(tube, end) });
    }
  }
  return mouths;
}

// Whether two mouths belong to the same portal: the same kind, close enough that a wall of each would reach into the other, and
// facing roughly the same way (a short stub's two mouths are close but point opposite ways).
function sameGroup(a, b) {
  if (a.tube.tunnel.kind !== b.tube.tunnel.kind) return false;
  if (a.ux * b.ux + a.uz * b.uz < 0.8) return false;
  return Math.hypot(a.x - b.x, a.z - b.z) <= a.tube.hw + b.tube.hw + 2 * PORTAL.pier;
}

const endOrder = (mouth) => [mouth.tube.tunnel.id, mouth.end];
const byEnd = (a, b) => endOrder(a)[0] - endOrder(b)[0] || endOrder(a)[1] - endOrder(b)[1];

// The mouths grouped by sameGroup (transitively), each group sorted by its tunnel id and end, the groups by their first end.
function groupMouths(mouths) {
  const parent = mouths.map((_, k) => k);
  const find = (k) => (parent[k] === k ? k : (parent[k] = find(parent[k])));
  for (let a = 0; a < mouths.length; a++) {
    for (let b = a + 1; b < mouths.length; b++) {
      if (sameGroup(mouths[a], mouths[b])) parent[find(a)] = find(b);
    }
  }
  const groups = new Map();
  mouths.forEach((mouth, k) => {
    const root = find(k);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(mouth);
  });
  return [...groups.values()].map((group) => group.sort(byEnd)).sort((a, b) => byEnd(a[0], b[0]));
}

// The group's frame: the mean of the mouths and the mean unit direction out of the hill.
function frameOf(group) {
  const mean = (pick) => group.reduce((sum, mouth) => sum + pick(mouth), 0) / group.length;
  const ux = mean((mouth) => mouth.ux);
  const uz = mean((mouth) => mouth.uz);
  const length = Math.hypot(ux, uz) || 1;
  return { origin: [mean((mouth) => mouth.x), mean((mouth) => mouth.z)], out: [ux / length, uz / length] };
}

// The ends' lateral intervals merged where they overlap or lie closer than PORTAL.join: the openings the head wall leaves out.
function mergeOpenings(spans) {
  const sorted = [...spans].sort((a, b) => a[0] - b[0]);
  const out = [sorted[0].slice()];
  for (const [lo, hi] of sorted.slice(1)) {
    const last = out[out.length - 1];
    if (lo - last[1] < PORTAL.join) last[1] = Math.max(last[1], hi);
    else out.push([lo, hi]);
  }
  return out;
}

/** `count + 1` values from `lo` to `hi`, no more than `step` apart. */
function spread(lo, hi, step) {
  const count = Math.max(1, Math.ceil((hi - lo) / step));
  return Array.from({ length: count + 1 }, (_, k) => lo + ((hi - lo) * k) / count);
}

// How far into the hill the face may be looked for: faceReach, but never past the shortest tube of the group.
const faceLimit = (group) => Math.min(PORTAL.faceReach,
  Math.min(...group.map((mouth) => mouth.tube.lengths[mouth.tube.lengths.length - 1])) - 1);

/**
 * The depth at which the hill starts covering the tube: the first `d` where the ground is `faceCover` over the crown across every
 * opening and stays so for `faceHold`, or null where it never does inside `faceLimit`.
 */
function faceAt(frame, group, lats, crown, heightAt) {
  const covered = (d) => lats.every((lat) => heightAt(...toWorld(frame, d, lat)) >= crown + PORTAL.faceCover);
  const limit = faceLimit(group);
  for (let d = 0; d <= limit; d += PORTAL.step) {
    if (!covered(d)) continue;
    const holds = spread(d, d + PORTAL.faceHold, PORTAL.step).every(covered);
    if (holds) return round2(d);
  }
  return null;
}

/**
 * Where the cutting starts: a metre in front of the first depth at which the ground is level across the ring's full width there,
 * walking out of the mouth, or the whole `toeReach`. The ring flares out by `flare` m per metre away from the face, so the width
 * tested grows with it -- a bank standing only outside `left`/`right` (the openings' piers) would otherwise be missed.
 */
function frontAt(frame, face, left, right, floorTop, heightAt) {
  for (let d = 0; d >= -PORTAL.toeReach; d -= PORTAL.step) {
    const flare = PORTAL.flare * (face - d);
    const lats = spread(left - flare, right + flare, PORTAL.sample);
    if (lats.every((lat) => heightAt(...toWorld(frame, d, lat)) <= floorTop + PORTAL.toeStep)) return round2(d - 1);
  }
  return -PORTAL.toeReach;
}

// The arc length from `end` at which the face crosses the tube's axis: the axis vertices are walked until one lies at `face` or
// deeper and the crossing is interpolated between it and the one before.
function faceArc(tube, end, frame, face) {
  const last = tube.line.length - 1;
  const total = tube.lengths[last];
  const arcAt = (k) => (end === 0 ? tube.lengths[k] : total - tube.lengths[last - k]);
  const pointAt = (k) => tube.line[end === 0 ? k : last - k];
  let before = toLocal(frame, ...pointAt(0)).d;
  for (let k = 1; k <= last; k++) {
    const here = toLocal(frame, ...pointAt(k)).d;
    if (here >= face) {
      const u = here === before ? 1 : Math.max(0, Math.min(1, (face - before) / (here - before)));
      return round2(arcAt(k - 1) + (arcAt(k) - arcAt(k - 1)) * u);
    }
    before = here;
  }
  return round2(total);
}

// The floor of the lane a lateral offset belongs to: the nearest end's floor, which is what the apron lies at there.
const laneFloor = (lanes, lat) => lanes.reduce((best, lane) =>
  Math.abs(lane.lat - lat) < Math.abs(best.lat - lat) ? lane : best).floor;

/**
 * The head wall's top line at the face: `[lat, y]` every `bake` m or less over the whole wall. The wall follows the ground with a
 * coping, but never dips under the crown it has to cover -- the ground can fall away again beside the outermost opening.
 */
const topLine = (frame, face, from, to, crown, heightAt) => spread(from, to, PORTAL.bake)
  .map((lat) => [round2(lat), round2(Math.max(heightAt(...toWorld(frame, face, lat)), crown) + PORTAL.coping)]);

// A slanted side of the cutting as `[x, z, floor, top]` every `bake` m or less: the wing wall stands on the apron and follows the
// ground with the same coping.
function wingLine(frame, lanes, face, front, latFace, latFront, heightAt) {
  const steps = Math.max(1, Math.ceil(Math.hypot(face - front, latFace - latFront) / PORTAL.bake));
  return Array.from({ length: steps + 1 }, (_, k) => {
    const d = face + ((front - face) * k) / steps;
    const lat = latFace + ((latFront - latFace) * k) / steps;
    const [x, z] = toWorld(frame, d, lat);
    const floor = laneFloor(lanes, lat);
    return [round2(x), round2(z), round2(floor), round2(Math.max(heightAt(x, z), floor) + PORTAL.coping)];
  });
}

// The front edge of the cutting as `[x, z, terrain]`: the riser between the apron and the ground in front of it.
function sillLine(frame, front, from, to, heightAt) {
  const steps = Math.max(1, Math.ceil((to - from) / PORTAL.bake));
  return Array.from({ length: steps + 1 }, (_, k) => {
    const [x, z] = toWorld(frame, front, from + ((to - from) * k) / steps);
    return [round2(x), round2(z), round2(heightAt(x, z))];
  });
}

/**
 * #2762: how far a wing (`side` -1 left, 1 right, starting at the lateral offset `from` on the face) opens per metre: PORTAL.flare, or
 * less where the cutting would take the carriageway of a street that runs along the hill beside it (its ground more than ON_THE_HILL
 * over the floor) -- the first opening that takes the least of it. The Milchbuck's portal had 2 m of the Winterthurerstrasse in its
 * cutting, 15 m under the street. `clears(x, z)` says which streets count; a footpath tube's wings keep clear of every one (#2837).
 */
function clearFlare(frame, side, from, face, front, clears, streets) {
  const near = streets.filter(({ x, z }) => {
    const { d, lat } = toLocal(frame, x, z);
    return d >= front - PORTAL.toeReach && d <= face + PORTAL.toeReach && Math.abs(lat - from) <= 2 * PORTAL.toeReach
      && clears(x, z);
  });
  const taken = (flare) => spread(front, face, PORTAL.bake).filter((d) => {
    const [x, z] = toWorld(frame, d, from + side * flare * (face - d));
    return near.some((street) => Math.hypot(street.x - x, street.z - z) < street.hw);
  }).length;
  let best = { flare: PORTAL.flare, count: taken(PORTAL.flare) };
  for (let flare = PORTAL.flare - PORTAL.flareStep; best.count > 0 && flare > -1e-9; flare -= PORTAL.flareStep) {
    const count = taken(flare);
    if (count < best.count) best = { flare: Math.max(0, flare), count };
  }
  return best.flare;
}

/**
 * The cutting in front of a hill portal: where it starts, its convex ring, the grid points of the batter beside its wings (#2073,
 * zuerich-portal-batter.js; none without a `lattice`) and the lines the wing walls and the sill stand on -- `shape` -- and the
 * ground with that batter, `groundAt`, which the head wall's top follows too. Where the cutting lies is found on the ground as it
 * is, so the batter never moves a portal.
 */
function hillShape(frame, group, mouthLanes, openings, face, ground, lattice, streets, mouths) {
  let lanes = mouthLanes;
  const left = openings[0][0] - PORTAL.pier;
  const right = openings[openings.length - 1][1] + PORTAL.pier;
  const clearsOf = (from) => (isFootpath(group[0].tube.tunnel) ? () => true : (x, z) => ground(x, z) > laneFloor(lanes, from) + ON_THE_HILL);
  const sidesFrom = (front) => {
    const flareAt = (side, from) => clearFlare(frame, side, from, face, front, clearsOf(from), streets) * (face - front);
    return [left - flareAt(-1, left), right + flareAt(1, right)];
  };
  const ringFrom = (front, [frontLeft, frontRight]) => [toWorld(frame, face, left), toWorld(frame, face, right),
    toWorld(frame, front, frontRight), toWorld(frame, front, frontLeft)].map(point2);
  const open = frontAt(frame, face, left, right, Math.max(...group.map((mouth) => mouth.floor)), ground);
  const { front, street } = behindTheStreets(frame, ringFrom(open, sidesFrom(open)), lanes, face, open, ground, lattice, streets, mouths);
  const heightAt = street.length > 0 ? gradedHeightAt(ground, lattice, street) : ground;
  // #2876: a cutting that starts behind a street lies on the tube's floor there, not on the one at TLM's mouth further out
  if (front > 0) lanes = mouthLanes.map((lane, k) => ({ ...lane, floor: floorInwards(group[k], faceArc(group[k].tube, group[k].end, frame, front)) }));
  const [frontLeft, frontRight] = sidesFrom(front);
  const ring = ringFrom(front, [frontLeft, frontRight]);
  const batter = lattice ? batterOf(ring, heightAt, lattice) : [];
  const groundAt = lattice ? gradedHeightAt(ground, lattice, [...batter, ...street]) : ground;
  return {
    shape: {
      face,
      front,
      ring,
      wings: [wingLine(frame, lanes, face, front, left, frontLeft, groundAt),
        wingLine(frame, lanes, face, front, right, frontRight, groundAt)],
      sill: sillLine(frame, front, frontLeft, frontRight, groundAt),
      batter,
      ...(street.length > 0 ? { street } : {})
    },
    groundAt,
    lanes
  };
}

// The floor of a mouth's tube `arc` m in.
const floorInwards = ({ tube, end }, arc) => floorAlong(tube, end === 0 ? arc : tube.lengths[tube.lengths.length - 1] - arc);

/**
 * #2876: a street that crosses right in front of a hill portal on its level is no part of the cutting: the cutting starts behind it (`front`, CROSSING.clear m
 * past its carriageway), and the grid points under the streets there, where the 4 m grid smears the hill's edge over them, come down to the
 * portal's floor (`street`). The Milchbucktunnel's exit to the Wasserwerkstrasse opens onto a level junction: its cutting was 21 m deep and its wings
 * stood 2 m high across five carriageways. Without such a street `front` stays and there are no points.
 */
function behindTheStreets(frame, ring, lanes, face, front, heightAt, lattice, streets, mouths) {
  const level = ({ x, z }) => heightAt(x, z) <= laneFloor(lanes, toLocal(frame, x, z).lat) + ON_THE_HILL;
  const inside = streets.filter((street) => pointInRing(street.x, street.z, ring) && level(street));
  const crossing = inside.filter(({ ux, uz }) => Math.abs(ux * frame.out[0] + uz * frame.out[1]) < CROSSING.across);
  if (crossing.length === 0) return { front, street: [] };
  const behind = Math.max(...crossing.map(({ x, z, hw }) => toLocal(frame, x, z).d + hw)) + CROSSING.clear;
  const to = round2(Math.max(front, Math.min(face - CROSSING.depth, behind)));
  const roads = new Set(inside.map(({ road }) => road));
  const samples = streets.filter(({ x, z, road }) => {
    const { d, lat } = toLocal(frame, x, z);
    return roads.has(road) && d >= -PORTAL.toeReach && d <= to && Math.abs(lat) <= CROSSING.beside;
  });
  const levelAt = levelBetween(frame, laneFloor(lanes, 0), mouths);
  const points = lattice ? pointsAlong(samples.map(({ x, z }) => ({ x, z, y: levelAt(x, z) })), CROSSING.strip, lattice) : [];
  // the hill behind the cutting's front edge stays, or the tube loses its cover; beside the cutting a cell of it reaches over the carriageway
  const [lo, hi] = [0, 1].map((k) => toLocal(frame, ...ring[k]).lat);
  const reach = lattice ? lattice.step * Math.SQRT2 : 0;
  const before = (x, z) => {
    const { d, lat } = toLocal(frame, x, z);
    return d <= to || (d <= to + reach && (lat < lo - CROSSING.pier || lat > hi + CROSSING.pier));
  };
  // never raised; a point that is low enough stays in the list, or the batter beside the cutting buries it
  return { front: to, street: points.filter(([x, z]) => before(x, z)).map(([x, z, y]) => [x, z, round2(Math.min(y, heightAt(x, z)))]) };
}

// The level of the streets in front of a portal (`floor`) and of the other mouths round the same junction: each counts by its distance squared.
function levelBetween(frame, floor, mouths) {
  const near = mouths.filter((mouth) => mouth.tube.tunnel.kind === 'road' && Math.hypot(mouth.x - frame.origin[0], mouth.z - frame.origin[1]) <= CROSSING.beside
    && Math.abs(mouth.floor - floor) <= CROSSING.level);
  return (x, z) => {
    let [sum, weights] = [0, 0];
    for (const mouth of near) {
      const weight = 1 / Math.max(1, (mouth.x - x) ** 2 + (mouth.z - z) ** 2);
      sum += mouth.floor * weight;
      weights += weight;
    }
    return sum / weights;
  };
}

const OPEN_OVER = 0.5;   // m the closing wall of an open portal stands over the hill or the ceiling (TUBE.portal.over)

const NO_SHAPE = Object.freeze({ face: null, front: null, ring: null, wings: null, sill: null, batter: null });

// #2123: an open portal's mouth carries the same batter a hill portal's cutting does, around its closing wall -- baked like the
// hill portals' (the page's gradeTile reads portal.batter ?? []); a buried mouth is under the street and gets none. A rail mouth's
// batter clears the corridor in front of it (#2502): its points that straddle the mouth line are dropped, or the tracks bury
// themselves in the ground the interpolated cells lift.
function openShape(frame, openings, heightAt, lattice, kind) {
  return { ...NO_SHAPE, batter: lattice ? batterOfMouth({ ...frame, openings }, heightAt, lattice, kind === 'rail') : null };
}

/**
 * #2762: whether the face at `face` lies too far behind ground the tube keeps over itself. A road tube keeps the ground from KEEP.road
 * over its floor, a face asks for the crown and faceCover (7 m): at a ramp that dives under a street with 5 to 7 m over it the face was
 * only found some 35 to 45 m in, and the cutting in front of it opened the streets over the tunnel (the Winterthurerstrasse). Such a
 * mouth stands in the open, like the ones that never reach a face at all.
 */
function opensKeptGround(frame, group, lats, face, heightAt) {
  const kept = (d) => lats.every((lat) => heightAt(...toWorld(frame, d, lat)) >= Math.max(...group.map((mouth) => mouth.floor)) + KEEP.road);
  const from = spread(0, face, PORTAL.step).find((d) => spread(d, d + PORTAL.faceHold, PORTAL.step).every(kept));
  return from !== undefined && face - from > PORTAL.faceKept;
}

/**
 * #2837: whether the cutting `ring` of a footpath tube takes any of a street's carriageway. A street's surface wins over it: the footpath
 * tube beside the Ulmbergtunnel is only covered 41 m in, and the cutting in front of that face, 57 m wide at its front, laid three
 * streets 2 to 4 m apart in height on the footpath's floor (3 m steps in the Tunnelstrasse, its wing walls across the carriageway)
 * and took the ground from under the Angererstrasse. Such a tube is `buried`: nothing is cut in front of the face, and the tube
 * itself starts there (`ends[].s`, zuerich-tunnels.js), under the hill, so no lining stands out of the slope either (#2043).
 */
function takesAStreet(ring, streets) {
  const outline = [...ring, ring[0]];
  return streets.some(({ x, z, hw }) => pointInRing(x, z, ring) || axisGap(outline, x, z) < hw);
}

// The height from which the ground over a mouth has closed it: a road tube keeps the ground over it from KEEP.road m over its
// floor up (#1984), so a mouth with that much on it ends under the street rather than in the open; a rail tube's ground is cut to
// its crown plus COVER, so there its own crown is still what decides.
const buriedFrom = (kind, floor, crown) => (kind === 'rail' ? crown + PORTAL.buried : floor + KEEP.road);

/**
 * Whether the hill has closed over the mouths of a group. #2821: over a road mouth it has to stand SMEAR m in front as well. The grid can carry
 * the hill's edge that far out over the road: the Schöneichtunnel's entry lies 4 m behind that edge, was taken for buried and walled up.
 */
const isBuried = (frame, kind, lats, lanes, crown, heightAt) => (kind === 'rail' ? [0] : [0, -SMEAR])
  .every((d) => lats.every((lat) => heightAt(...toWorld(frame, d, lat)) >= buriedFrom(kind, laneFloor(lanes, lat), crown)));

// A rail portal is never a hill portal (its tube is not drawn at all): it is buried where the ground has closed over its crown at the
// mouth across the whole opening (#2777: a closing wall there stood 0.5 m out of the Bahnhofplatz over 7 m of ground), else it stands
// in the open. A road portal whose crown the ground has closed over at the mouth is buried, one whose cover starts within faceReach
// is a hill portal, anything else stands in the open.
function classOf(kind, buried, face) {
  if (buried) return 'buried';
  if (kind === 'rail') return 'open';
  return face === null ? 'open' : 'hill';
}

// A hill portal's wall top is a line across the face; an open portal's is the one height its closing wall reaches; a buried mouth
// gets no wall at all.
function topOf(frame, cls, face, openings, crown, heightAt) {
  if (cls === 'buried') return null;
  if (cls !== 'hill') return round2(Math.max(heightAt(...frame.origin), crown) + OPEN_OVER);
  return topLine(frame, face, openings[0][0] - PORTAL.pier, openings[openings.length - 1][1] + PORTAL.pier, crown, heightAt);
}

/**
 * #2073: how far down an open portal's closing wall reaches -- the lowest ground under its whole width, or the tube's floor where
 * the ground beside the mouth never falls that far. The wall used to start at the floor whatever the ground did, so where the
 * slope falls away beside a mouth its solid piers hung in the air (portal 44 at the Milchbuck ramp: 1.39 m of nothing under a 2 m
 * wide, 6 m tall plate). Null for a hill portal, whose head wall stands on its own apron, and for a buried mouth, which has no wall.
 * A sample outside the loaded tiles reads NaN and is left out, so a mouth at the frame's edge keeps its floor rather than a NaN.
 */
function footOf(frame, cls, openings, floor, heightAt) {
  if (cls !== 'open') return null;
  const from = openings[0][0] - PORTAL.close;
  const to = openings[openings.length - 1][1] + PORTAL.close;
  const ground = spread(from, to, PORTAL.bake).map((lat) => heightAt(...toWorld(frame, 0, lat))).filter(Number.isFinite);
  return round2(Math.min(floor, ...ground));
}

// #2773: the crown of an underpass's opening: under the slab of the lowest ground over it within a metre behind the mouth.
function underpassCrown(frame, floor, lats, heightAt) {
  const over = Math.min(...lats.flatMap((lat) => [0.5, 1].map((d) => heightAt(...toWorld(frame, d, lat)))));
  return floor + Math.min(CEILING.road, Math.max(UNDERPASS.clear, over - floor - UNDERPASS.slab));
}

function portalOf(id, group, heightAt, lattice, streets, mouths) {
  const frame = frameOf(group);
  const kind = group[0].tube.tunnel.kind;
  const mouthFloors = group.map((mouth) => mouth.floor);
  const underpass = group[0].tube.tunnel.underpass === true;   // #2773: always an open mouth, however deep the square lies over it
  const lateral = group.map((mouth) => toLocal(frame, mouth.x, mouth.z).lat);
  const openings = mergeOpenings(lateral.map((lat, k) => [lat - group[k].tube.hw, lat + group[k].tube.hw]));
  const lats = spread(openings[0][0], openings[openings.length - 1][1], PORTAL.sample);
  const top = Math.max(...mouthFloors);
  const crown = underpass ? underpassCrown(frame, top, lats, heightAt) : top + ceilingOf(kind);
  const lanes = group.map((mouth, k) => ({ lat: lateral[k], floor: mouth.floor }));
  const buried = !underpass && isBuried(frame, kind, lats, lanes, crown, heightAt);
  const found = kind === 'rail' || underpass || buried ? null : faceAt(frame, group, lats, crown, heightAt);
  const face = found !== null && opensKeptGround(frame, group, lats, found, heightAt) ? null : found;
  const hill = classOf(kind, buried, face) === 'hill' ? hillShape(frame, group, lanes, openings, face, heightAt, lattice, streets, mouths) : null;
  const closed = hill !== null && isFootpath(group[0].tube.tunnel) && takesAStreet(hill.shape.ring, streets);
  const cls = closed ? 'buried' : classOf(kind, buried, face);
  const floors = (cls === 'hill' ? hill.lanes : lanes).map((lane) => lane.floor);
  const { shape, groundAt } = cls === 'hill' ? hill
    : { shape: cls === 'open' ? openShape(frame, openings, heightAt, lattice, kind) : NO_SHAPE, groundAt: heightAt };
  const ends = group.map((mouth, k) => ({ tunnel: mouth.tube.tunnel.id, end: mouth.end, lat: round2(lateral[k]),
    floor: round2(floors[k]), s: hill === null ? 0 : faceArc(mouth.tube, mouth.end, frame, face),
    // #2876: where the cutting starts behind a street the tube does too: in front of it the street's own ground lies
    ...(cls === 'hill' && shape.front > 0 ? { from: faceArc(mouth.tube, mouth.end, frame, shape.front) } : {}) }));
  return {
    id,
    kind,
    cls,
    name: group[0].tube.tunnel.name,
    origin: point2(frame.origin),
    out: frame.out.map(round6),
    floor: round2(Math.min(...floors)),
    crown: round2(crown),
    ends,
    openings: openings.map(point2),
    ...shape,
    top: topOf(frame, cls, shape.face, openings, crown, groundAt),
    foot: footOf(frame, cls, openings, Math.min(...floors), heightAt)
  };
}

/**
 * The portals of `tunnels` (the frame's tunnels.json array) over the terrain `heightAt(x, z)`: one per group of tunnel ends, in a
 * fixed order, with everything the terrain cut and the meshes need baked in (see the module comment and PORTAL). `lattice`
 * ({ x0, z0, step }, the grid `heightAt` interpolates) lets a hill portal bake the batter beside its wings (#2073); without it
 * there is none. `roads` ({ pts, w }) are the streets a hill portal's wings keep clear of where they run on the hill (#2762).
 */
export function buildPortals(tunnels, rawHeightAt, lattice = null, roads = []) {
  // #2876: the street beside a gallery lies on the tube's floor before anything is read off the ground; the points go to the gallery's portal
  const galleries = lattice ? galleryStreetPoints(tunnels, roads, lattice) : new Map();
  const beside = [...galleries.values()].flat();
  const heightAt = gradedNear(rawHeightAt, lattice, beside);
  const streets = roads.flatMap((road) => lineSamples(road.pts, PORTAL.bake).map((at) => ({ ...at, road, hw: Math.max(road.w || 4, 2.5) / 2 })));
  const mouths = portalMouths(tunnels);
  const portals = groupMouths(mouths).map((group, id) => portalOf(id, group, heightAt, lattice, streets, mouths));
  return withStreets(portals, galleries)
    .map((portal) => (portal.batter?.length ? { ...portal, batter: clearOfMouths(portal, portals, streets, heightAt, lattice) } : portal));
}

// gradedHeightAt within a cell of `points`, the ground itself everywhere else: on the frame's very edge a cell has no four corners.
function gradedNear(heightAt, lattice, points) {
  if (points.length === 0) return heightAt;
  const [xs, zs] = [points.map(([x]) => x), points.map(([, z]) => z)];
  const [x0, x1, z0, z1] = [Math.min(...xs) - lattice.step, Math.max(...xs) + lattice.step, Math.min(...zs) - lattice.step, Math.max(...zs) + lattice.step];
  const graded = gradedHeightAt(heightAt, lattice, points);
  return (x, z) => (x > x0 && x < x1 && z > z0 && z < z1 ? graded : heightAt)(x, z);
}

// #2876: the portals with the grid points of their gallery's street in `street`; where two streets meet the gallery's has the point.
function withStreets(portals, galleries) {
  if (galleries.size === 0) return portals;
  const taken = new Set([...galleries.values()].flat().map(([x, z]) => `${x} ${z}`));
  const left = new Map(galleries);
  return portals.map((portal) => {
    const own = portal.ends.flatMap(({ tunnel }) => { const points = left.get(tunnel) ?? []; left.delete(tunnel); return points; });
    const street = [...(portal.street ?? []).filter(([x, z]) => !taken.has(`${x} ${z}`)), ...own];
    return street.length > 0 ? { ...portal, street } : portal;
  });
}

// #2762: a portal's batter without the grid points that lie on a road into a mouth, for the grid has that road's own level: the ones in
// another portal's open mouth (the hill portal of the Milchbucktunnel's one tube filled the approach to the Wasserwerkstrasse's mouth
// beside it by up to 2.4 m) and the ones under a street before the portal's cutting, on its own level (3 m on the Winterthurerstrasse's
// ramp into the other Milchbuck portal).
function clearOfMouths(own, portals, streets, heightAt, lattice) {
  const mouths = portals.filter((portal) => portal !== own && portal.cls === 'open' && portal.kind === 'road');
  const approach = streets.filter(({ x, z }) => Math.hypot(x - own.origin[0], z - own.origin[1]) < 3 * BATTER.reach
    && own.front !== null && toLocal(own, x, z).d < own.front && heightAt(x, z) < own.floor + ON_THE_HILL);
  // the batter of the cutting itself stays where it holds the ground beside a wing: a grid cell's diagonal from either
  const cell = lattice.step * Math.SQRT2;
  const wingsAt = (d) => {
    const [faceLeft, faceRight, frontRight, frontLeft] = own.ring.map(([x, z]) => toLocal(own, x, z).lat);
    const u = (own.face - d) / (own.face - own.front);
    return [faceLeft + (frontLeft - faceLeft) * u, faceRight + (frontRight - faceRight) * u];
  };
  const inLine = (x, z) => {
    const { d, lat } = toLocal(own, x, z);
    if (own.ring === null || d >= own.front + lattice.step) return false;
    const [left, right] = wingsAt(Math.max(d, own.front));
    if (d >= own.front && (lat < left + cell || lat > right - cell)) return false;
    return lat > own.openings[0][0] - lattice.step && lat < own.openings[own.openings.length - 1][1] + lattice.step;
  };
  return own.batter.filter(([x, z, y]) => !(y - heightAt(x, z) > PORTAL.buries && inLine(x, z) && approach.some((street) => Math.hypot(street.x - x, street.z - z) < street.hw)) && !mouths.some((portal) => {
    const { d, lat } = toLocal(portal, x, z);
    return d < 0 && d > -APPROACH.lead && lat > portal.openings[0][0] && lat < portal.openings[portal.openings.length - 1][1];
  }));
}
