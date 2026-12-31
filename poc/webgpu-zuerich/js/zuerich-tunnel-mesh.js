// PoC Zürich (#1590): what a tunnel looks like -- a road tube's floor ribbon, its lining (ceiling, side walls, light strips) and,
// at every portal, the wall that closes the hill around the opening. #1940: a wall belongs to a portal, not to a single tunnel end
// (zuerich-portals.js). A hill portal gets a head wall let into the slope at its face, two wing walls falling with the ground, a
// sill and the apron of the cutting; an open portal one closing wall per group; a buried mouth nothing. The lining starts at the
// face, so nothing stands between the mouth and the wall, and a piece of side wall inside the other carriageway of a twin is left
// out, the rule the collision walls already use.
// #2858: the inside of a road tube is drawn by the lining's material (zuerich-tunnel-lining.js) from what every vertex carries
// (addLiningQuad); built for it are only a haunch in the upper corners of a lined tube and a motorway portal's frame (`trim`) and
// the lane signals over a motorway tube's entry (in `lights`).
// Built per tile from the index's tunnels: a piece belongs to every tile whose box its footprint meets (see `meets`), so the hole
// the ground has over a tube is always filled.
// The geometry is plain positions/indices (tunnelGeometry, pure); three.js is not installed in node: the node tests inject fakes
// through the trailing `lib`.
import { threeLib, nullInNode } from './zuerich-tile-fade.js';
import { offsetPolyline } from '../../../world.js';
import { runPast, floorAlong, placeAlong, isDeadEnd, ceilingAt, clearAlong, forecourtAt, mouthOf, depthAlong, joinsOf, MOUTH, SMEAR } from './zuerich-tunnels.js';
import { PORTAL, toWorld, toLocal } from './zuerich-portals.js';
import { surfaceGeometrySteps, finish } from './zuerich-surface.js';
import { startStep, spend } from './zuerich-step-work.js';
import { LINING, LOOK, SURFACE, lookOf, isMotorway, haunchRadius, haunchOutline, hoodOutline, hoodReach, signalLats } from './zuerich-tunnel-look.js';

const city = await import('./zuerich-materials.js').catch(nullInNode);
const lining = await import('./zuerich-tunnel-lining.js').catch(nullInNode);

export const TUBE = Object.freeze({
  reach: 2,      // m past the tile box a piece still belongs to the tile
  lift: 0.02,    // m the floor ribbon lies over the tunnel floor, as a road ribbon lies over a bridge's slab
  chunk: 4,      // m: a side wall is built in pieces this long, so the one inside a twin tube can be left out on its own
  sample: 4,     // m: the widest step the shell's ceiling follows the ground over it in (#1984), the terrain's own 4 m step
  skirt: 0.3,    // m a wall reaches under the floor, so no gap shows where the apron meets it
  step: 1,       // m: the widest column of a head wall
  // a light strip under the ceiling: as long and as wide as this, every `spacing` m, hanging `drop` m under the ceiling
  light: Object.freeze({ spacing: 12, length: 4, width: 0.6, drop: 0.12 }),
  // the flat arch over an opening rises `rate` m per metre of its width, at least `arch` and at most `archMax`; how far beside the
  // opening the wall of an open portal reaches is PORTAL.close, which the bake needs as well (#2073)
  portal: Object.freeze({ arch: 0.6, archMax: 1.4, rate: 0.06 }),
  voidDepth: 4,  // m behind a rail portal the black plane stands
  jamb: 0.05,    // m behind a hill portal's face the lining closes the part of an opening no tube stands behind
  jambStep: 0.05, // m between the lateral offsets the opening is asked at for that
  jambLap: 0.3,  // m a jamb at the edge of an opening reaches behind the head wall, so no look across the opening slips past it
  endReach: 1.5, // m beside a dead end its wall is carried on to a tube standing there, in steps of `endStep`
  endStep: 0.1
});

const LANE_STEP = 0.05;   // m: lanes whose floors differ by less than this need no riser between them

const at = (p, y) => [p[0], y, p[1]];
const newPart = () => ({ positions: [], indices: [] });
const newLining = () => ({ ...newPart(), depth: [], lining: [], look: [] });
// `trim` is what #2858 added to a tube's lining and is drawn with its material: the haunches and a motorway portal's frame
const newParts = () => ({ floor: { ...newPart(), depth: [] }, apron: newPart(), walls: newLining(), trim: newLining(),
  lights: { ...newPart(), uvs: [] }, portals: newPart(), voids: newPart() });
const LAMP_UV = Object.freeze([2, 0, 2, 0, 2, 0, 2, 0]);   // the uv of a light strip's four corners: u > 1 is a lamp, not a signal's plate

/** The rise of the flat arch over an opening `width` m wide. */
const archRise = (width) => Math.min(TUBE.portal.archMax, Math.max(TUBE.portal.arch, TUBE.portal.rate * width));

// A quad as two triangles; its corners face the side they are wound counter-clockwise from.
function addQuad(out, a, b, c, d) {
  const base = out.positions.length / 3;
  for (const corner of [a, b, c, d]) out.positions.push(corner[0], corner[1], corner[2]);
  out.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

/**
 * A quad of the lining, with what the material draws it from at each of its four corners: `depths`, the metres from the nearest
 * daylight end, and `marks`, each `[s, h, lat, surface]` -- the arc length along the tube, the height over its floor, the offset
 * from its axis and what the corner belongs to (SURFACE). `tube` gives the look and the half width, null for a portal's own lining.
 */
function addLiningQuad(out, quad, depths, marks, tube = null) {
  addQuad(out, ...quad);
  const [look, hw] = tube ? [lookOf(tube.tunnel), tube.hw] : [LOOK.lined, 0];
  for (let corner = 0; corner < 4; corner++) {
    const [s, h, lat, surface] = marks[corner];
    out.depth.push(depths[corner]);
    out.lining.push(s, h, lat, hw);
    out.look.push(look, surface);
  }
}

const same = (value) => [value, value, value, value];

const downward = (quad) => [quad[3], quad[2], quad[1], quad[0]];

// An upright quad over the plan line a -> b, from the heights `feet` up to `tops`, facing (dz, -dx) of that direction. The portal
// concrete is drawn one-sided, so the line has to be walked the right way round -- a head wall wound the other way is simply not
// there from the road, and the road looks into the hollow hill behind it.
const addUpright = (out, a, b, feet, tops) => addQuad(out, at(b, feet[1]), at(a, feet[0]), at(a, tops[0]), at(b, tops[1]));

// Whether a piece whose axis spans (x0, z0) .. (x1, z1) and whose body reaches `pad` m around it belongs to this tile: its
// footprint against the tile box with TUBE.reach of slack. The slack makes a piece on a tile edge the work of both its tiles,
// which is a little geometry twice and no hole where one of them is loaded and the other is not.
const meets = (box, pad, x0, z0, x1, z1) => x1 + pad >= box.x0 - TUBE.reach && x0 - pad <= box.x1 + TUBE.reach
  && z1 + pad >= box.z0 - TUBE.reach && z0 - pad <= box.z1 + TUBE.reach;
const segmentMeets = (box, tube, a, b) =>
  meets(box, tube.hw, Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]));
const pointMeets = (box, tube, x, z) => meets(box, tube.hw, x, z, x, z);

// Whether any of the tube can belong to this tile: its own box against the tile's. Spares a 4 km tunnel's offsets in every tile.
function tubeMeets(box, tube) {
  let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, z] of tube.line) {
    x0 = Math.min(x0, x);
    z0 = Math.min(z0, z);
    x1 = Math.max(x1, x);
    z1 = Math.max(z1, z);
  }
  return meets(box, tube.hw, x0, z0, x1, z1);
}

// Whether a portal's own geometry belongs to this tile: the box of everything it is drawn from against the tile's.
function portalMeets(box, portal) {
  const points = [portal.origin, ...(portal.ring ?? []), ...(portal.sill ?? []), ...(portal.wings ?? []).flat(),
    ...portal.openings.flatMap(([lo, hi]) => [toWorld(portal, 0, lo - PORTAL.close), toWorld(portal, 0, hi + PORTAL.close)])];
  const span = (axis) => [Math.min(...points.map((p) => p[axis])), Math.max(...points.map((p) => p[axis]))];
  const [x0, x1] = span(0);
  const [z0, z1] = span(1);
  return meets(box, 0, x0, z0, x1, z1);
}

// The arc lengths the shell is drawn at: shell[0], shell[1] and the tube's own vertices between them, with intermediate samples so
// that no two are more than TUBE.sample apart. The ceiling follows the ground over it and runs straight between two samples, so a
// street dipping between two TLM vertices (they stand up to 40 m apart) would otherwise be stepped over.
function shellLengths(tube) {
  const [from, to] = tube.shell;
  const own = [from, ...tube.lengths.filter((s) => s > from && s < to), to];
  const ss = [own[0]];
  for (let k = 1; k < own.length; k++) {
    const steps = Math.max(1, Math.ceil((own[k] - own[k - 1]) / TUBE.sample));
    for (let step = 1; step <= steps; step++) ss.push(own[k - 1] + ((own[k] - own[k - 1]) * step) / steps);
  }
  return ss;
}

// The part of a tube's axis the hill covers: the arc lengths the shell is drawn at, and the points, floors and ceiling heights
// there -- `tops` is where the lining's ceiling and its side walls reach, which under a street is less than the full ceiling.
// #2821: only the samples whose segments can meet the tile's `box` ask the ground.
function* shellRunSteps(tube, box, heightAt) {
  const ss = shellLengths(tube);
  const pts = ss.map((s) => { const place = placeAlong(tube, s); return [place.x, place.z]; });
  const ys = ss.map((s) => floorAlong(tube, s));
  const near = ([x, z]) => meets(box, tube.hw + TUBE.sample, x, z, x, z);
  const tops = [];
  for (let k = 0; k < ys.length; k++) {
    const asks = near(pts[k]);
    tops.push(ys[k] + (asks ? shellClear(tube, ss[k], heightAt) : tube.ceiling));
    if (asks && spend('shell', 1)) yield;
  }
  return { ss, pts, ys, tops };
}

// The clear height of the shell at a sample: clearAlong a sample's step either way, since the ceiling runs straight from one sample to the
// next and the ground between them may dip (#2821). The shell's ends ask over the axis only, or the sky shows between a portal's arch and the ceiling.
function shellClear(tube, s, heightAt) {
  const [from, to] = tube.shell;
  if (s <= from || s >= to) {
    const [floor, { x, z }] = [floorAlong(tube, s), placeAlong(tube, s)];
    return tube.smeared[s <= from ? 0 : 1] ? tube.ceiling : ceilingAt(tube, floor, heightAt(x, z));
  }
  return clearAlong(tube, [-1, -0.5, 0, 0.5, 1].map((share) => Math.max(from, Math.min(to, s + share * TUBE.sample))), heightAt);
}

const SKEW_REACH = 0.9;   // the share of the shell's end segment a side may be shortened by to meet the face plane

// The point of the line a -> b (a the shell's end, b the next point inwards) that lies in the plane of the portal's face.
function onFace(portal, a, b) {
  const [da, db] = [toLocal(portal, a[0], a[1]).d, toLocal(portal, b[0], b[1]).d];
  if (db === da) return a;
  const u = Math.min(SKEW_REACH, (portal.face - da) / (db - da));
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
}

/**
 * The two lines the shell's side walls stand on, `[left, right]`, a point per point of the run. At a hill portal they end in the
 * plane of the face: a tube rarely runs square to its portal (twins share one, a ramp joins at an angle), and cut square to its
 * own axis one side stood out of the head wall into the sun while the other started behind it and left a wedge open to the hill.
 */
function shellSides(tube, run) {
  return [-tube.hw, tube.hw].map((offset) => {
    const side = offsetPolyline(run.pts, offset);
    const last = side.length - 1;
    const [first, final] = [tube.faces[0] ? onFace(tube.faces[0], side[0], side[1]) : side[0],
      tube.faces[1] ? onFace(tube.faces[1], side[last], side[last - 1]) : side[last]];
    return side.map((point, k) => (k === 0 ? first : k === last ? final : point));
  });
}

// The arc lengths of the points of a run (runPast): the tube's own, and MOUTH m past them where a lip was added.
function runLengths(tube, run) {
  const total = tube.lengths[tube.lengths.length - 1];
  const before = run.pts.length > tube.line.length && run.pts[1][0] === tube.line[0][0] && run.pts[1][1] === tube.line[0][1];
  const ss = before ? [-MOUTH, ...tube.lengths] : [...tube.lengths];
  return ss.length < run.pts.length ? [...ss, total + MOUTH] : ss;
}

// The quads of a ribbon as wide as the tube along `pts` at `ys` + `dy`, `[i, quad]` per segment i - 1 .. i meeting the box, each wound to face up.
function* ribbonQuads(box, tube, pts, ys, dy) {
  const left = offsetPolyline(pts, -tube.hw);
  const right = offsetPolyline(pts, tube.hw);
  for (let i = 1; i < pts.length; i++) {
    if (!segmentMeets(box, tube, pts[i - 1], pts[i])) continue;
    yield [i, [at(left[i - 1], ys[i - 1] + dy), at(right[i - 1], ys[i - 1] + dy), at(right[i], ys[i] + dy), at(left[i], ys[i] + dy)]];
  }
}

/**
 * Both side walls of the covered part, from the floor up to the ceiling, in pieces of about TUBE.chunk along the mitred offset
 * line: a piece whose middle lies in the footprint of another tube of the same name is left out -- TLM draws a twin tube as two
 * lines, and a wall between them would stand in the other carriageway.
 */
function* addSideWalls(out, trim, box, tube, run, sides, insideTwin) {
  for (const [which, side] of sides.entries()) {
    const across = sides[1 - which];
    const lat = which === 0 ? -tube.hw : tube.hw;
    for (let i = 1; i < run.pts.length; i++) {
      const chunks = Math.max(1, Math.ceil((run.ss[i] - run.ss[i - 1]) / TUBE.chunk));
      for (let c = 0; c < chunks; c++) {
        const along = (u) => ({
          p: [side[i - 1][0] + (side[i][0] - side[i - 1][0]) * u, side[i - 1][1] + (side[i][1] - side[i - 1][1]) * u],
          across: [across[i - 1][0] + (across[i][0] - across[i - 1][0]) * u, across[i - 1][1] + (across[i][1] - across[i - 1][1]) * u],
          y: run.ys[i - 1] + (run.ys[i] - run.ys[i - 1]) * u, s: run.ss[i - 1] + (run.ss[i] - run.ss[i - 1]) * u,
          top: run.tops[i - 1] + (run.tops[i] - run.tops[i - 1]) * u
        });
        const [a, b, mid] = [along(c / chunks), along((c + 1) / chunks), along((c + 0.5) / chunks)];
        if (!segmentMeets(box, tube, a.p, b.p)) continue;
        if (spend('shell', 0.5)) yield;
        if (insideTwin(mid.p[0], mid.p[1], tube)) continue;
        // walked so that the wall faces into the tube on either side: its back, seen where a tube stands free, is bare concrete (#2858)
        const [from, to] = which === 0 ? [a, b] : [b, a];
        const depths = [depthAlong(tube, from.s), depthAlong(tube, to.s), depthAlong(tube, to.s), depthAlong(tube, from.s)];
        addLiningQuad(out, [at(from.p, from.y), at(to.p, to.y), at(to.p, to.top), at(from.p, from.top)], depths,
          [[from.s, 0, lat, SURFACE.wall], [to.s, 0, lat, SURFACE.wall], [to.s, to.top - to.y, lat, SURFACE.wall], [from.s, from.top - from.y, lat, SURFACE.wall]], tube);
        addHaunch(trim, tube, from, to, lat, depths);
      }
    }
  }
}

// A point of the haunch over the wall's foot `place` (see addSideWalls' `along`): `inset` m in from the wall, `drop` m under the ceiling.
function haunchCorner(tube, place, lat, { inset, drop, turn }) {
  // towards the wall across the tube: at a portal both walls end in the plane of its face, and so does the haunch then
  const [dx, dz] = [place.across[0] - place.p[0], place.across[1] - place.p[1]];
  const reach = Math.hypot(dx, dz) || 1;
  return { at: at([place.p[0] + (dx / reach) * inset, place.p[1] + (dz / reach) * inset], place.top - drop),
    mark: [place.s, place.top - drop - place.y, lat - Math.sign(lat) * inset, SURFACE.haunch + turn] };
}

/**
 * The haunch over one piece of side wall from `a` to `b`: the rounding between the wall and the ceiling (haunchRadius), drawn
 * inside the corner the two keep -- the tube's clear section is the box it was, the haunch only hides its upper corners.
 */
function addHaunch(out, tube, a, b, lat, depths) {
  const look = lookOf(tube.tunnel);
  const [outlineA, outlineB] = [a, b].map((place) => haunchOutline(haunchRadius(look, place.top - place.y)));
  if (outlineA[0].drop === 0 && outlineB[0].drop === 0) return;
  for (let k = 1; k < outlineA.length; k++) {
    const corners = [haunchCorner(tube, a, lat, outlineA[k - 1]), haunchCorner(tube, b, lat, outlineB[k - 1]),
      haunchCorner(tube, b, lat, outlineB[k]), haunchCorner(tube, a, lat, outlineA[k])];
    addLiningQuad(out, corners.map((corner) => corner.at), depths, corners.map((corner) => corner.mark), tube);
  }
}

// A light strip every TUBE.light.spacing m of the covered part, hanging under the ceiling and facing down. A strip is flat and as
// long as the shell's sample step, so the ceiling is asked along its whole length and it hangs under the lowest of those: one that
// followed only its own middle would stick out of a street that dips over one of its ends.
function* addLights(out, box, tube, heightAt) {
  const { spacing, length, width, drop } = TUBE.light;
  for (let s = tube.shell[0]; s <= tube.shell[1]; s += spacing) {
    const place = placeAlong(tube, s);
    if (!pointMeets(box, tube, place.x, place.z)) continue;
    const corner = (along, lateral) => [place.x + place.ux * along - place.uz * lateral, place.z + place.uz * along + place.ux * lateral];
    const floor = floorAlong(tube, s);
    const within = (at) => Math.max(tube.shell[0], Math.min(tube.shell[1], at));
    const clear = Math.min(...[-TUBE.sample, 0, TUBE.sample].map((along) => (
      floorAlong(tube, within(s + along)) + shellClear(tube, within(s + along), heightAt)))) - floor;
    const y = floor + clear - drop;
    const quad = [at(corner(-length / 2, -width / 2), y), at(corner(-length / 2, width / 2), y),
      at(corner(length / 2, width / 2), y), at(corner(length / 2, -width / 2), y)];
    addQuad(out, ...downward(quad));
    out.uvs.push(...LAMP_UV);
    if (spend('shell', 3)) yield;
  }
}

// How far beside the axis a dead end's wall reaches on one side: the tube's own half width, or on to the twin standing within
// TUBE.endReach of it -- a ramp stub ends in the hill a hand's breadth beside the main carriageway, and between its end wall and
// that tube's side wall one looked through the stub into the inside of the hill.
function endWallReach(tube, place, sign, insideTwin) {
  for (let more = TUBE.endStep; more <= TUBE.endReach + 1e-9; more += TUBE.endStep) {
    const lateral = sign * (tube.hw + more);
    if (insideTwin(place.x - place.uz * lateral, place.z + place.ux * lateral, tube)) return lateral;
  }
  return sign * tube.hw;
}

/** The wall that closes an end that leads nowhere (isDeadEnd): a quad across the opening at the tip, from the floor to the ceiling. */
function addEndWall(out, tube, end, insideTwin, heightAt) {
  const s = end === 0 ? 0 : tube.lengths[tube.lengths.length - 1];
  const place = placeAlong(tube, s);
  const floor = floorAlong(tube, s);
  const side = (lateral) => [place.x - place.uz * lateral, place.z + place.ux * lateral];
  const [from, to] = [side(endWallReach(tube, place, -1, insideTwin)), side(endWallReach(tube, place, 1, insideTwin))];
  const depth = depthAlong(tube, s);
  const top = floor + shellClear(tube, s, heightAt);
  const mark = (h, lat) => [s, h, lat, SURFACE.closing];
  addLiningQuad(out, [at(from, floor), at(to, floor), at(to, top), at(from, top)], same(depth),
    [mark(0, -tube.hw), mark(0, tube.hw), mark(top - floor, tube.hw), mark(top - floor, -tube.hw)], tube);
}

/**
 * #2821: the ground before an open road portal from MOUTH to SMEAR m out, as wide as the tube: the ground the road
 * comes down on there (forecourtAt). The terrain, which holds the hill's smeared edge, is cut away (tubeShapes).
 */
function addForecourt(out, box, tube, end, heightAt) {
  const mouth = mouthOf(tube, end);
  const { x, z, ux, uz } = mouth;
  if (!pointMeets(box, tube, x, z)) return;
  const [rows, columns] = [Math.ceil((SMEAR - MOUTH) / TUBE.step), Math.ceil((2 * tube.hw) / TUBE.step)];
  const corner = (row, column) => {
    const reach = MOUTH + ((SMEAR - MOUTH) * row) / rows;
    const lateral = -tube.hw + (2 * tube.hw * column) / columns;
    const [px, pz] = [x + ux * reach - uz * lateral, z + uz * reach + ux * lateral];
    return at([px, pz], forecourtAt(mouth, reach, px, pz, heightAt) - TUBE.lift);
  };
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      addQuad(out, corner(row, column), corner(row, column + 1), corner(row + 1, column + 1), corner(row + 1, column));
    }
  }
}

// A road tube: the floor ribbon out to its mouths, the lining of the part the hill covers and a wall across every dead end.
function* addTube(parts, box, tube, shell, insideTwin, heightAt) {
  const run = runPast(tube, (end) => tube.daylight[end]);
  const ss = runLengths(tube, run);
  for (const [i, quad] of ribbonQuads(box, tube, run.pts, run.ys, TUBE.lift)) {
    addQuad(parts.floor, ...quad);
    parts.floor.depth.push(depthAlong(tube, ss[i - 1]), depthAlong(tube, ss[i - 1]), depthAlong(tube, ss[i]), depthAlong(tube, ss[i]));
  }
  for (const end of [0, 1]) if (tube.smeared[end]) addForecourt(parts.apron, box, tube, end, heightAt);
  const sides = shellSides(tube, shell);
  const [left, right] = sides;
  for (let i = 1; i < shell.pts.length; i++) {
    if (!segmentMeets(box, tube, shell.pts[i - 1], shell.pts[i])) continue;
    const [y0, y1] = [shell.tops[i - 1], shell.tops[i]];
    const [d0, d1] = [depthAlong(tube, shell.ss[i - 1]), depthAlong(tube, shell.ss[i])];
    const [s0, s1, h0, h1] = [shell.ss[i - 1], shell.ss[i], y0 - shell.ys[i - 1], y1 - shell.ys[i]];
    addLiningQuad(parts.walls, downward([at(left[i - 1], y0), at(right[i - 1], y0), at(right[i], y1), at(left[i], y1)]), [d1, d1, d0, d0],
      [[s1, h1, -tube.hw, SURFACE.ceiling], [s1, h1, tube.hw, SURFACE.ceiling], [s0, h0, tube.hw, SURFACE.ceiling], [s0, h0, -tube.hw, SURFACE.ceiling]], tube);
  }
  yield* addSideWalls(parts.walls, parts.trim, box, tube, shell, sides, insideTwin);
  yield* addLights(parts.lights, box, tube, heightAt);
  for (const end of [0, 1]) {
    if (isDeadEnd(tube, end) && pointMeets(box, tube, ...placeEnd(tube, end))) addEndWall(parts.walls, tube, end, insideTwin, heightAt);
  }
}

const placeEnd = (tube, end) => (end === 0 ? tube.line[0] : tube.line[tube.line.length - 1]);

// The point of `tube`'s axis nearest (x, z): its position and the arc length it falls at.
function footOnAxis(tube, x, z) {
  let best = null;
  for (let i = 1; i < tube.line.length; i++) {
    const [ax, az] = tube.line[i - 1];
    const [bx, bz] = tube.line[i];
    const ex = bx - ax, ez = bz - az;
    const span = ex * ex + ez * ez || 1;
    const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / span));
    const [fx, fz] = [ax + ex * u, az + ez * u];
    const dist = Math.hypot(x - fx, z - fz);
    if (!best || dist < best.dist) best = { dist, x: fx, z: fz, s: tube.lengths[i - 1] + u * (tube.lengths[i] - tube.lengths[i - 1]) };
  }
  return best;
}

/**
 * The ceiling quads bridging the gap between twin tubes `a` and `b` where their axes stand further apart than the sum of their
 * half widths: each tube's own ceiling (addTube) reaches only its own `hw` around its own axis, so once they pull apart a strip
 * between the two is left without one -- the terrain over it is single-sided and culled seen from below, so the sky shows
 * through it (the Ulmbergtunnel, where the twins run 7 m apart from about 22 m in). Walked along `a`'s own shell samples; a
 * sample whose foot on `b` falls outside `b`'s own shell is left alone, since `b` draws no ceiling there either.
 */
function* addTwinCeilingGap(out, box, a, b, shellA, heightAt) {
  let prev = null;
  for (let i = 0; i < shellA.pts.length; i++) {
    const [x, z] = shellA.pts[i];
    const foot = pointMeets(box, a, x, z) ? footOnAxis(b, x, z) : null;
    const open = foot !== null && foot.dist - a.hw - b.hw > 0 && foot.s >= b.shell[0] && foot.s <= b.shell[1];
    if (!open) {
      prev = null;
      continue;
    }
    const away = foot.dist || 1;
    const [nx, nz] = [(x - foot.x) / away, (z - foot.z) / away];
    const edgeA = [x - nx * a.hw, z - nz * a.hw];
    const edgeB = [foot.x + nx * b.hw, foot.z + nz * b.hw];
    const floorB = floorAlong(b, foot.s);
    const here = { edgeA, edgeB, topA: shellA.tops[i], topB: floorB + shellClear(b, foot.s, heightAt),
      depth: depthAlong(a, shellA.ss[i]), mark: [shellA.ss[i], shellA.tops[i] - shellA.ys[i], a.hw, SURFACE.ceiling] };
    if (prev) {
      addLiningQuad(out, downward([at(prev.edgeA, prev.topA), at(prev.edgeB, prev.topB), at(here.edgeB, here.topB), at(here.edgeA, here.topA)]),
        [here.depth, here.depth, prev.depth, prev.depth], [here.mark, here.mark, prev.mark, prev.mark], a);
    }
    prev = here;
    if (spend('shell', 1)) yield;
  }
}

// The unordered pairs among `tubes` that share a TLM name: TLM's own convention for a twin tube's two carriageways, the only
// case two tubes' ceilings ever need bridging (the rule `insideTwin` already uses to drop a wall between them).
function* twinPairs(tubes) {
  const byName = new Map();
  for (const tube of tubes) {
    if (!tube.tunnel.name) continue;
    const group = byName.get(tube.tunnel.name);
    if (group) group.push(tube);
    else byName.set(tube.tunnel.name, [tube]);
  }
  for (const group of byName.values()) {
    for (let a = 0; a < group.length; a++) {
      for (let b = a + 1; b < group.length; b++) {
        // #2773: the two carriageways of an underpass each stand between their own walls
        if (!group[a].tunnel.underpass && !group[b].tunnel.underpass) yield [group[a], group[b]];
      }
    }
  }
}

/** The head wall's top at a lateral offset, between the two baked samples around it. */
function topAt(portal, lat) {
  const line = portal.top;
  let k = 1;
  while (k < line.length - 1 && line[k][0] < lat) k++;
  const span = line[k][0] - line[k - 1][0] || 1;
  const u = Math.max(0, Math.min(1, (lat - line[k - 1][0]) / span));
  return line[k - 1][1] + (line[k][1] - line[k - 1][1]) * u;
}

// The lateral offsets a wall's columns run between: its two ends (`margin` m beside the outermost opening, or beside `outer`, zuerich-underpasses.js), every opening edge and
// every offset of `follow` (a hill portal's baked top line, so the wall's top is exactly that line and not an interpolation of it),
// each span then split into columns of TUBE.step or less. A column then lies either wholly in an opening or wholly in solid wall.
function wallColumns(portal, margin, follow = []) {
  const [from, to] = portal.outer ?? [portal.openings[0][0], portal.openings[portal.openings.length - 1][1]];
  const ends = [from - margin, to + margin];
  const edges = [...new Set([ends[0], ...portal.openings.flat(), ...follow.filter((lat) => lat > ends[0] && lat < ends[1]), ends[1]])]
    .sort((a, b) => a - b);
  const lats = [edges[0]];
  for (let k = 1; k < edges.length; k++) {
    const steps = Math.max(1, Math.ceil((edges[k] - edges[k - 1]) / TUBE.step));
    for (let s = 1; s <= steps; s++) lats.push(edges[k - 1] + ((edges[k] - edges[k - 1]) * s) / steps);
  }
  return lats;
}

// Where a column's bottom is: the arch line where it stands over an opening, `footing` where it stands in solid wall.
function columnFoot(portal, lat, footing) {
  const opening = portal.openings.find(([lo, hi]) => lat >= lo - 1e-9 && lat <= hi + 1e-9);
  if (!opening) return footing;
  const [lo, hi] = opening;
  const t = (2 * lat - lo - hi) / (hi - lo || 1);
  return portal.crown - archRise(hi - lo) * t * t;
}

/**
 * The head wall of a hill portal: the plane across the cutting at the face, in columns of TUBE.step or less, each from the arch
 * line (over an opening) or the footing (in the hill) up to the baked top line, with a coping lying behind that line.
 */
function addHeadWall(out, portal) {
  const lats = wallColumns(portal, PORTAL.pier, portal.top.map(([lat]) => lat));
  const footing = portal.floor - TUBE.skirt;
  for (let k = 1; k < lats.length; k++) {
    const [a, b] = [lats[k - 1], lats[k]];
    const [faceA, faceB] = [toWorld(portal, portal.face, a), toWorld(portal, portal.face, b)];
    const [topA, topB] = [topAt(portal, a), topAt(portal, b)];
    addUpright(out, faceA, faceB, [columnFoot(portal, a, footing), columnFoot(portal, b, footing)], [topA, topB]);
    const [backA, backB] = [toWorld(portal, portal.face + PORTAL.copingDepth, a), toWorld(portal, portal.face + PORTAL.copingDepth, b)];
    addQuad(out, at(faceA, topA), at(faceB, topB), at(backB, topB), at(backA, topA));
  }
}

/** The two wing walls of a hill portal and their joints to the walls that carry them on, from their footing up to the baked top, with the same coping. */
function addWingWalls(out, portal) {
  const walls = [...portal.wings.map((wing, side) => ({ wing, side })), ...joinsOf(portal).map((wing) => ({ wing, side: wing.side }))];
  walls.forEach(({ wing, side }) => {
    const [ux, uz] = portal.out;
    const reach = (side === 0 ? -1 : 1) * PORTAL.copingDepth;
    const back = ([x, z]) => [x - uz * reach, z + ux * reach];
    for (let k = 1; k < wing.length; k++) {
      // a wing is baked from the face out to the front; the cutting lies on opposite hands of the two, so one is walked backwards
      const [a, b] = side === 0 ? [wing[k], wing[k - 1]] : [wing[k - 1], wing[k]];
      addUpright(out, a, b, [a[2] - TUBE.skirt, b[2] - TUBE.skirt], [a[3], b[3]]);
      addQuad(out, at(a, a[3]), at(b, b[3]), at(back(b), b[3]), at(back(a), a[3]));
    }
  });
}

/** The riser along the front edge of the cutting, where the apron and the ground in front of it are not at the same height. */
function addSill(out, portal) {
  for (let k = 1; k < portal.sill.length; k++) {
    const [a, b] = [portal.sill[k - 1], portal.sill[k]];
    const [floorA, floorB] = [laneFloorAt(portal, a[0], a[1]), laneFloorAt(portal, b[0], b[1])];
    if (Math.abs(a[2] - floorA) <= LANE_STEP && Math.abs(b[2] - floorB) <= LANE_STEP) continue;
    // ground over the apron: the step is seen from the cutting; an apron standing proud of the ground: from the road in front
    if (a[2] + b[2] > floorA + floorB) addUpright(out, b, a, [floorB, floorA], [b[2], a[2]]);
    else addUpright(out, a, b, [a[2], b[2]], [floorA, floorB]);
  }
}

/** The floor of the lane a point of the cutting belongs to: the nearest end's, which is the floor the apron lies at there. */
const laneFloorAt = (portal, x, z) => nearestEnd(portal, toLocal(portal, x, z).lat).floor;
const nearestEnd = (portal, lat) => portal.ends.reduce((best, end) =>
  (Math.abs(end.lat - lat) < Math.abs(best.lat - lat) ? end : best));

// The lateral boundaries of the cutting's lanes at a depth: the ring's two flaring sides and, between them, the midpoints of the
// ends' offsets, which stay where they are however wide the cutting gets.
function laneEdges(portal, d) {
  const ends = [...portal.ends].sort((a, b) => a.lat - b.lat);
  const flare = PORTAL.flare * (portal.face - d);
  const edges = [portal.openings[0][0] - PORTAL.pier - flare];
  for (let k = 1; k < ends.length; k++) edges.push((ends[k - 1].lat + ends[k].lat) / 2);
  edges.push(portal.openings[portal.openings.length - 1][1] + PORTAL.pier + flare);
  return edges;
}

/**
 * The apron: the floor of the cutting, one lane per end at that end's own floor (the twin tubes of the Ulmbergtunnel are a metre
 * apart in height), with a riser where two lanes meet at different heights. The tube's own floor ribbon lies over it.
 */
function addApron(parts, portal) {
  const [front, face] = [laneEdges(portal, portal.front), laneEdges(portal, portal.face)];
  for (let k = 1; k < face.length; k++) {
    const floor = nearestEnd(portal, (face[k - 1] + face[k]) / 2).floor;
    addQuad(parts.apron, at(toWorld(portal, portal.face, face[k - 1]), floor), at(toWorld(portal, portal.face, face[k]), floor),
      at(toWorld(portal, portal.front, front[k]), floor), at(toWorld(portal, portal.front, front[k - 1]), floor));
    if (k === 1) continue;
    const [below, above] = [nearestEnd(portal, (face[k - 2] + face[k - 1]) / 2).floor, floor];
    if (Math.abs(above - below) <= LANE_STEP) continue;
    // the lanes run from the smaller lateral offset to the larger: the riser is walked so that it faces whichever lane lies lower
    const [inner, outer] = [toWorld(portal, portal.face, face[k - 1]), toWorld(portal, portal.front, front[k - 1])];
    const [from, to] = above > below ? [inner, outer] : [outer, inner];
    const [foot, top] = [Math.min(below, above), Math.max(below, above)];
    addUpright(parts.portals, from, to, [foot, foot], [top, top]);
  }
}

/**
 * The wall that closes an open portal: one plane at the mouth over the merged openings, up to the one baked top. Its solid piers
 * stand on the baked `foot` -- the lowest ground under the wall (#2073) -- so that none of it hangs over a slope falling away
 * beside the mouth; the columns over an opening still start at the arch.
 */
function addClosingWall(out, portal) {
  const lats = wallColumns(portal, PORTAL.close);
  for (let k = 1; k < lats.length; k++) {
    const [a, b] = [lats[k - 1], lats[k]];
    // #2773, #2762: at a road's mouth the pier beside an opening stands on its foot right up to the edge, or the sky shows through the
    // wedge columnFoot leaves there; a rail portal keeps it
    const pier = portal.kind === 'road' && !portal.openings.some(([lo, hi]) => (a + b) / 2 > lo && (a + b) / 2 < hi);
    addUpright(out, toWorld(portal, 0, a), toWorld(portal, 0, b),
      pier ? [portal.foot, portal.foot] : [columnFoot(portal, a, portal.foot), columnFoot(portal, b, portal.foot)], [portal.top, portal.top]);
  }
}

/** The nothing one sees through a rail portal: one plane per opening, TUBE.voidDepth m behind the mouth. */
function addVoids(out, portal) {
  for (const [lo, hi] of portal.openings) {
    addQuad(out, at(toWorld(portal, TUBE.voidDepth, lo), portal.floor), at(toWorld(portal, TUBE.voidDepth, hi), portal.floor),
      at(toWorld(portal, TUBE.voidDepth, hi), portal.crown), at(toWorld(portal, TUBE.voidDepth, lo), portal.crown));
  }
}

// The lateral spans of a hill portal's openings that no road tube stands behind, just behind the face, each a step wider where it
// meets a tube (so that it laps into it) and TUBE.jambLap wider where it meets the edge of the opening.
function openSpans(portal, index) {
  const spans = [];
  const covered = (lat) => {
    const hit = index.at(...toWorld(portal, portal.face + TUBE.jamb, lat));
    return hit !== null && hit.tunnel.kind === 'road';
  };
  for (const [lo, hi] of portal.openings) {
    let from = null;
    for (const lat of latSteps(lo, hi)) {
      if (!covered(lat)) from ??= lat;
      else if (from !== null) {
        spans.push([from === lo ? lo - TUBE.jambLap : from - TUBE.jambStep, lat]);
        from = null;
      }
    }
    if (from !== null) spans.push([from === lo ? lo - TUBE.jambLap : from - TUBE.jambStep, hi + TUBE.jambLap]);
  }
  return spans;
}

function latSteps(lo, hi) {
  const count = Math.max(1, Math.ceil((hi - lo) / TUBE.jambStep));
  return Array.from({ length: count + 1 }, (_, k) => lo + ((hi - lo) * k) / count);
}

/**
 * The jambs and the lintel of a hill portal: lining across every part of an opening no tube stands behind. An opening is as wide
 * as the mouths, but a tube that does not run square to the portal stands narrower at the face, and twins leave a gap where they
 * part -- and the hill is drawn as a surface, so past the lining one looks into its hollow inside and out the far side.
 */
function addJambs(out, portal, index) {
  const behindFace = (lat) => toWorld(portal, portal.face + TUBE.jamb, lat);
  const closed = (from, to, foot, top) => addLiningQuad(out,
    [at(behindFace(from), foot), at(behindFace(to), foot), at(behindFace(to), top), at(behindFace(from), top)], same(0),
    [[0, 0, from, SURFACE.closing], [0, 0, to, SURFACE.closing], [0, top - foot, to, SURFACE.closing], [0, top - foot, from, SURFACE.closing]]);
  for (const [from, to] of openSpans(portal, index)) closed(from, to, portal.floor - TUBE.skirt, portal.crown);
  // the lintel: the arch stands at the crown of the highest carriageway, and a lower one's ceiling ends short of it
  const ceiling = portal.crown - Math.max(...portal.ends.map((end) => end.floor));
  const edges = laneEdges(portal, portal.face);
  for (let k = 1; k < edges.length; k++) {
    const under = nearestEnd(portal, (edges[k - 1] + edges[k]) / 2).floor + ceiling;
    if (under < portal.crown - LANE_STEP) closed(edges[k - 1], edges[k], under - TUBE.lift, portal.crown + TUBE.jambLap);
  }
}

// The tubes that end at a portal, in the order of its ends.
const tubesAt = (portal, index) => portal.ends.map((end) => index.tubes.find((tube) => tube.tunnel.id === end.tunnel));
/** Whether a portal is a motorway's: every tube that ends at it is one (isMotorway). Such a portal gets a frame and lane signals. */
const isMotorwayPortal = (portal, index) => portal.kind === 'road' && tubesAt(portal, index).every((tube) => tube && isMotorway(tube.tunnel));

/**
 * The frame of a motorway tube's hill portal (#2858): a band of light concrete around every opening, standing out of the face
 * into the cutting and cut back towards its crown. Its inner outline lies LINING.hood.gap m outside the opening, so it takes
 * nothing of the clear section. Drawn with the lining's material (SURFACE.hood), so it is seen from both sides.
 */
function addHood(out, portal) {
  const reach = hoodReach(portal);
  if (reach === 0) return;
  const { gap, rise, thick, lean } = LINING.hood;
  for (const [lo, hi] of portal.openings) {
    const [centre, half, height] = [(lo + hi) / 2, (hi - lo) / 2 + gap, portal.crown - portal.floor + rise];
    const [inner, outer] = [hoodOutline(half, height), hoodOutline(half + thick, height + thick)];
    // a corner of the frame: a point of an outline at the face (`share` 0) or at its front edge (1), which leans back with the height
    const corner = ([lat, up], share) => {
      const d = portal.face + TUBE.jamb - share * reach * (1 - (1 - lean) * (up / (height + thick)));
      const foot = up === 0 ? TUBE.skirt : 0;
      return { at: at(toWorld(portal, d, centre + lat), portal.floor + up - foot), mark: [0, up, lat, SURFACE.hood] };
    };
    const quad = (...corners) => addLiningQuad(out, corners.map((one) => one.at), same(0), corners.map((one) => one.mark));
    for (let k = 1; k < inner.length; k++) {
      quad(corner(outer[k - 1], 0), corner(outer[k], 0), corner(outer[k], 1), corner(outer[k - 1], 1));
      quad(corner(inner[k], 0), corner(inner[k - 1], 0), corner(inner[k - 1], 1), corner(inner[k], 1));
      quad(corner(inner[k - 1], 1), corner(inner[k], 1), corner(outer[k], 1), corner(outer[k - 1], 1));
    }
  }
}

/**
 * The lane signals of a motorway tube's entry (#2858): a plate over the middle of every lane, hanging under the arch a hand's
 * breadth before the wall and facing the road -- the lights' material draws the green arrow on it from its uv (0..1; a light
 * strip's is LAMP_UV). A tube's first end is its entry: TLM draws a one-way tube in the direction it is driven.
 */
function addSignals(out, portal, index) {
  const { size, drop, out: before } = LINING.signal;
  const d = (portal.cls === 'hill' ? portal.face : 0) - before;
  tubesAt(portal, index).forEach((tube, k) => {
    const end = portal.ends[k];
    if (end.end !== 0) return;
    for (const lat of signalLats(end.lat - tube.hw, end.lat + tube.hw)) {
      const top = Math.min(columnFoot(portal, lat - size / 2, portal.crown), columnFoot(portal, lat + size / 2, portal.crown),
        end.floor + tube.ceiling) - drop;
      const [a, b] = [toWorld(portal, d, lat - size / 2), toWorld(portal, d, lat + size / 2)];
      addUpright(out, a, b, [top - size, top - size], [top, top]);
      out.uvs.push(1, 0, 0, 0, 0, 1, 1, 1);
    }
  });
}

// What a portal adds: a hill portal its head wall, jambs, wings, sill and apron; an open one its closing wall (a rail portal the void
// behind it as well); a buried mouth nothing at all -- the hill has closed over it. A motorway's portal gets its lane signals, and
// in a hill its frame as well (#2858).
function addPortal(parts, portal, index) {
  if (portal.cls === 'buried') return;
  const motorway = isMotorwayPortal(portal, index);
  if (motorway) addSignals(parts.lights, portal, index);
  if (portal.cls === 'hill') {
    if (motorway) addHood(parts.trim, portal);
    addHeadWall(parts.portals, portal);
    addJambs(parts.walls, portal, index);
    addWingWalls(parts.portals, portal);
    addSill(parts.portals, portal);
    addApron(parts, portal);
    return;
  }
  addClosingWall(parts.portals, portal);
  if (portal.kind === 'rail') addVoids(parts.voids, portal);
}

// The ground of a frame nobody asked about: far out of every tube's reach, so each keeps its full ceiling (the pure geometry tests
// that are not about the ground leave `heightAt` out).
const NO_GROUND = () => Infinity;

/**
 * The surfaces of the tunnels of `index` (zuerich-tunnels.js) that meet `box` (+ TUBE.reach): { floor, apron, walls, trim, lights,
 * portals, voids }, each { positions, indices }; `walls` also carries `depth`, one value per vertex (see the lining material).
 * `heightAt(x, z)` is the ground the shell has to stay under where the street is kept over a shallow tube (#1984).
 * A generator that yields between bounded steps (#1551: the streamer may stop between them) and returns them.
 */
export function* tunnelGeometrySteps(index, box, heightAt = NO_GROUND) {
  const parts = newParts();
  const roadTubes = [];
  const shells = new Map();   // a tube's shell run, worked out once for its own lining and the gaps to its twins (#2845)
  for (const tube of index.tubes) {
    if (tube.tunnel.kind !== 'road' || !tubeMeets(box, tube)) continue;
    shells.set(tube, yield* shellRunSteps(tube, box, heightAt));
    yield* addTube(parts, box, tube, shells.get(tube), index.insideTwin, heightAt);
    roadTubes.push(tube);
    if (spend('point', tube.line.length)) yield;
  }
  for (const [a, b] of twinPairs(roadTubes)) {
    yield* addTwinCeilingGap(parts.walls, box, a, b, shells.get(a), heightAt);
    yield* addTwinCeilingGap(parts.walls, box, b, a, shells.get(b), heightAt);
    if (spend('point', a.line.length)) yield;
  }
  for (const portal of index.portals) {
    if (!portalMeets(box, portal)) continue;
    addPortal(parts, portal, index);
    if (spend('point', portal.ends.length * 8)) yield;
  }
  return parts;
}

export const tunnelGeometry = (index, box, heightAt) => finish(tunnelGeometrySteps(index, box, heightAt));

// The nothing one sees through a rail portal: unlit black, so no sun and no bounce ever lifts it off black.
const createVoidMaterial = (lib) => new lib.THREE.MeshBasicNodeMaterial({ color: 0x000000, side: lib.THREE.DoubleSide });

const roadSurface = (materials) => materials.get('roadSurface', 'detail', () => city.createRoadSurfaceMaterial());
// #1983: the floor inside a tube is sheltered from the rain, unlike the apron in front of a hill portal's cutting -- its own
// material, fixed at zero wetness, so Shift+R and "trocken" never put a puddle on it.
const tunnelFloor = (materials) => materials.get('tunnel/floor', 'detail', () => city.createTunnelFloorMaterial());
const liningMaterial = (materials) => materials.get('tunnel/lining', 'detail', () => lining.createTunnelLiningMaterial());
const portalConcrete = (materials) => materials.get('tunnel/concrete', 'detail', () => city.createPortalConcreteMaterial());

// One mesh per part that has any geometry, in the order they are drawn; `casts` marks the parts that stand in the sun -- the shell
// among them, so the floor inside a tube lies in its own shadow instead of being lit through the hill.
export const PARTS = Object.freeze([
  { name: 'tunnel-apron', part: 'apron', material: roadSurface },
  { name: 'tunnel-floor', part: 'floor', material: tunnelFloor },
  { name: 'tunnel-shell', part: 'walls', casts: true, material: liningMaterial },
  { name: 'tunnel-portals', part: 'portals', material: portalConcrete, casts: true },
  // inside the shell, or (a portal's frame) in a cutting the head wall already shades: no shadow of its own, which spares a draw a tile
  { name: 'tunnel-trim', part: 'trim', material: liningMaterial },
  { name: 'tunnel-lights', part: 'lights', material: (materials) => materials.get('tunnel/light', 'detail', () => lining.createTunnelLightMaterial()) },
  { name: 'tunnel-voids', part: 'voids', material: (materials, lib) => materials.get('tunnel/void', 'detail', () => createVoidMaterial(lib)) }
]);

// What a part's vertices carry beside their position, as `{ name: [array, itemSize] }` (see addLiningQuad).
const EXTRAS = Object.freeze({ depth: 1, lining: 4, look: 2 });
const attributesOf = (part) => Object.fromEntries(Object.entries(EXTRAS)
  .filter(([name]) => part[name]).map(([name, itemSize]) => [name, [Float32Array.from(part[name]), itemSize]]));

/**
 * The tunnels of one tile as a Group named `tunnels` (empty where the tile has none): the apron and the floor on the road material
 * the roads stage uses, the lining on its own darkening concrete, the portal walls on the portal concrete, the light strips
 * emissive and the rail voids unlit black. `cell` stamps every geometry for the tile fade. A generator that yields between bounded
 * steps and returns the group.
 */
export function* tunnelTileSteps(index, box, heightAt, materials, cell, lib = threeLib) {
  startStep();
  const parts = yield* tunnelGeometrySteps(index, box, heightAt);
  const group = new lib.THREE.Group();
  group.name = 'tunnels';
  for (const { name, part, material, casts } of PARTS) {
    const geometry = yield* surfaceGeometrySteps(parts[part], cell, lib, attributesOf(parts[part]));
    if (!geometry) continue;
    const mesh = new lib.THREE.Mesh(geometry, material(materials, lib));
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.castShadow = casts === true;
    group.add(mesh);
  }
  return group;
}

export const buildTunnelTile = (...args) => finish(tunnelTileSteps(...args));
