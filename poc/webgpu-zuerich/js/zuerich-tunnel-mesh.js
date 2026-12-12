// PoC Zürich (#1590): what a tunnel looks like. A road tube the car drives through -- a carriageway on the tunnel floor that
// reaches MOUTH m out of each portal, side walls, a ceiling and a glowing light strip every LIGHT_EVERY m -- a head wall at
// every portal with the tube's opening cut out of it, a closed wall where the frame box cut a tunnel off, and behind a rail
// portal an unlit black plane instead of an interior (a rail tube gets no inside: no train drives it, #1585).
//
// Built per tile: the tunnels are global (data/tunnels.json, loaded with global.json), so the axis is cut at the tile box and
// each portal wall is built by the tile its mouth lies in -- two tiles then meet at the edge instead of drawing the tube twice.
// three.js is not installed in node: the node tests inject fakes through the trailing `lib`.
import { threeLib, nullInNode } from './zuerich-tile-fade.js';
import { offsetPolyline } from '../../../world.js';
import { clipPolyline, ringTouches } from './zuerich-slice.js';
import { appendStrip, surfaceGeometrySteps, finish } from './zuerich-surface.js';
import { startStep, spend } from './zuerich-step-work.js';
import { CEILING, MOUTH, twinCover } from './zuerich-tunnels.js';

const city = await import('./zuerich-materials.js').catch(nullInNode);

export const FLOOR_LIFT = 0.02;   // m the carriageway lies over the tunnel floor the car stands on
export const HEAD_SIDE = 2;       // m a head wall reaches past the tube on each side (so it is w + 4 m wide)
export const HEAD_OVER = 0.5;     // m a head wall stands over the hill at the mouth and over the tube's ceiling

const ARCH = 0.6;                 // m the flat arch over a portal's opening rises in the middle
const ARCH_STEPS = 8;             // quads the arch is drawn with
const AXIS_STEP = 4;              // m between the axis vertices the tube is drawn from (one wall piece each)
const LIGHT_EVERY = 12;           // m between the light strips under the ceiling
const LIGHT = { long: 1.4, half: 0.5, under: 0.12 };
const VOID_INSIDE = 4;            // m behind a rail portal its black plane stands
const REACH = 2;                  // m past the tile box a tunnel still counts as the tile's

const ceilingOf = (kind) => CEILING[kind] ?? CEILING.road;
const grown = (box, margin) => ({ x0: box.x0 - margin, x1: box.x1 + margin, z0: box.z0 - margin, z1: box.z1 + margin });

// The unit vector from `next` towards `tip`, which at a tunnel's end points out of it.
function outOf(tip, next) {
  const length = Math.hypot(tip[0] - next[0], tip[1] - next[1]) || 1;
  return [(tip[0] - next[0]) / length, (tip[1] - next[1]) / length];
}

// The unit vector along the axis at vertex `i`, and the normal right of it (as offsetPolyline measures a positive offset).
function alongAt(axis, i) {
  const length = Math.hypot(axis[i + 1][0] - axis[i][0], axis[i + 1][1] - axis[i][1]) || 1;
  return [(axis[i + 1][0] - axis[i][0]) / length, (axis[i + 1][1] - axis[i][1]) / length];
}

// A quad over four corners given row by row (p, q over r, s), as two triangles facing the way (p, q, r) winds.
function addQuad(out, p, q, r, s) {
  const base = out.positions.length / 3;
  for (const point of [p, q, r, s]) out.positions.push(point[0], point[1], point[2]);
  out.indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
}

// One row of a tube's vertices: the axis ([x, z, floor] per vertex) offset `offset` m right of travel, `dy` m over the floor.
const offsetRow = (axis, offset, dy) =>
  offsetPolyline(axis.map((p) => [p[0], p[1]]), offset).map((p, i) => [p[0], axis[i][2] + dy, p[1]]);

/**
 * The axis the carriageway follows: the tunnel's own, with a flat lip MOUTH m out of every open portal so it reaches the
 * approach road. The lip's tip is the axis's tip, which is how a cut piece tells whether it still holds the portal (holdsEnd).
 */
function floorAxis(tunnel) {
  const pts = tunnel.pts.map((p) => [p[0], p[1], p[2]]);
  for (const end of [0, 1]) {
    if (tunnel.portals[end] !== true) continue;
    const [tip, next] = end === 0 ? [pts[0], pts[1]] : [pts[pts.length - 1], pts[pts.length - 2]];
    const [ux, uz] = outOf(tip, next);
    const lip = [tip[0] + ux * MOUTH, tip[1] + uz * MOUTH, tip[2]];
    if (end === 0) pts.unshift(lip);
    else pts.push(lip);
  }
  return pts;
}

// `pts` ([x, z, floor]) with a vertex at least every `step` metres, the floor interpolated: the wall pieces, the light strips and
// the twin suppression all work on that axis. A segment of no length is dropped (a TLM chain may close on itself).
function densify(pts, step) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, az, ay] = pts[i - 1];
    const [bx, bz, by] = pts[i];
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 1e-6) continue;
    const parts = Math.ceil(length / step);
    for (let k = 1; k <= parts; k++) {
      out.push([ax + ((bx - ax) * k) / parts, az + ((bz - az) * k) / parts, ay + ((by - ay) * k) / parts]);
    }
  }
  return out;
}

/** The carriageway over one piece of the floor axis: a strip at FLOOR_LIFT over the tunnel floor, facing up. */
function addCarriageway(axis, tunnel, out) {
  const half = tunnel.w / 2;
  appendStrip(out.floor, offsetRow(axis, -half, FLOOR_LIFT), offsetRow(axis, half, FLOOR_LIFT), true);
}

/**
 * The tube over one piece of the tunnel's own axis: the ceiling as one strip facing down, and an upright wall piece between
 * every two axis vertices on both sides, facing the tube. A piece whose middle lies in a twin tube of the same tunnel is left
 * out -- it would stand in the other carriageway, where the car (whose collision walls leave the same piece out,
 * zuerich-tunnels.js) drives straight through it.
 */
function addTube(axis, tunnel, ceiling, twin, out) {
  const half = tunnel.w / 2;
  const sides = [
    { low: offsetRow(axis, half, FLOOR_LIFT), high: offsetRow(axis, half, ceiling), right: true },
    { low: offsetRow(axis, -half, FLOOR_LIFT), high: offsetRow(axis, -half, ceiling), right: false }
  ];
  appendStrip(out.walls, sides[1].high, sides[0].high, false);
  for (let i = 0; i < axis.length - 1; i++) {
    for (const { low, high, right } of sides) {
      if (twin((low[i][0] + low[i + 1][0]) / 2, (low[i][2] + low[i + 1][2]) / 2, tunnel)) continue;
      if (right) addQuad(out.walls, low[i], high[i], low[i + 1], high[i + 1]);
      else addQuad(out.walls, high[i], low[i], high[i + 1], low[i + 1]);
    }
  }
  addLights(axis, sides[0].high, out.lights);
}

// A glowing strip across the tube under the ceiling, every LIGHT_EVERY m along the axis. No real lights: a tube full of them
// would cost more than the whole city's street lamps.
function addLights(axis, ceilingRow, out) {
  let since = LIGHT_EVERY;
  for (let i = 0; i < axis.length - 1; i++) {
    since += Math.hypot(axis[i + 1][0] - axis[i][0], axis[i + 1][1] - axis[i][1]);
    if (since < LIGHT_EVERY) continue;
    since = 0;
    const [ux, uz] = alongAt(axis, i);
    const y = ceilingRow[i][1] - LIGHT.under;
    const at = (along, across) => [axis[i][0] + ux * along - uz * across, y, axis[i][1] + uz * along + ux * across];
    addQuad(out, at(-LIGHT.long / 2, -LIGHT.half), at(LIGHT.long / 2, -LIGHT.half), at(-LIGHT.long / 2, LIGHT.half), at(LIGHT.long / 2, LIGHT.half));
  }
}

/**
 * One upright panel of a wall standing across the axis at `point`: from `from` to `to` metres along `normal`, between `low` (a
 * height, or one per side) and `high`, its face looking out of the tunnel.
 */
function addPanel(out, point, normal, from, to, low, high) {
  const [lowFrom, lowTo] = Array.isArray(low) ? low : [low, low];
  if (high - Math.max(lowFrom, lowTo) < 1e-6) return;
  const at = (t, y) => [point[0] + normal[0] * t, y, point[1] + normal[1] * t];
  addQuad(out, at(to, lowTo), at(from, lowFrom), at(to, high), at(from, high));
}

// The mouth of one end of a tunnel: the point, the way out of the tunnel there and the wall's lateral direction.
function mouthOf(tunnel, end) {
  const pts = tunnel.pts;
  const [point, next] = end === 0 ? [pts[0], pts[1]] : [pts[pts.length - 1], pts[pts.length - 2]];
  const [ux, uz] = outOf(point, next);
  return { point, out: [ux, uz], normal: [-uz, ux] };
}

/**
 * The head wall across an open portal: a plane w + 2 HEAD_SIDE m wide, from the tunnel floor up to HEAD_OVER m over the hill at
 * the mouth and over the tube's ceiling, with the tube's opening -- the full width, the clear height, topped by a flat arch --
 * cut out of it. A rail portal gets the black plane behind it instead of a tube.
 */
function addPortal(tunnel, end, ceiling, heightAt, out) {
  const { point, out: away, normal } = mouthOf(tunnel, end);
  const half = tunnel.w / 2;
  const floor = point[2];
  const top = Math.max(heightAt(point[0], point[1]), floor + ceiling) + HEAD_OVER;
  const arch = (t) => floor + ceiling + ARCH * (1 - (t / half) ** 2);
  for (const [from, to] of [[-(half + HEAD_SIDE), -half], [half, half + HEAD_SIDE]]) {
    addPanel(out.portals, point, normal, from, to, floor, top);
  }
  for (let k = 0; k < ARCH_STEPS; k++) {
    const from = -half + (2 * half * k) / ARCH_STEPS;
    const to = -half + (2 * half * (k + 1)) / ARCH_STEPS;
    addPanel(out.portals, point, normal, from, to, [arch(from), arch(to)], top);
  }
  if (tunnel.kind !== 'rail') return;
  const inside = [point[0] - away[0] * VOID_INSIDE, point[1] - away[1] * VOID_INSIDE];
  addPanel(out.voids, inside, normal, -half, half, floor, floor + ceiling + ARCH);
}

/** A closed wall across a tunnel the frame box cut off, so the tube is no black hole in the ground at the frame's edge. */
function addEndWall(tunnel, end, ceiling, out) {
  const { point, normal } = mouthOf(tunnel, end);
  const half = tunnel.w / 2;
  addPanel(out.portals, point, normal, -half, half, point[2], point[2] + ceiling + ARCH);
}

// Whether a piece cut out of `axis` still ends on the axis's own tip, and so holds that end's portal or end wall.
function holdsEnd(piece, axis, end) {
  const [mine, theirs] = end === 0 ? [piece[0], axis[0]] : [piece[piece.length - 1], axis[axis.length - 1]];
  return Math.hypot(mine[0] - theirs[0], mine[1] - theirs[1]) < 1e-6;
}

const emptyParts = () => ({
  floor: { positions: [], indices: [] }, walls: { positions: [], indices: [] }, lights: { positions: [], indices: [] },
  portals: { positions: [], indices: [] }, voids: { positions: [], indices: [] }
});

/**
 * The plain surfaces ({ positions, indices } in arrays, zuerich-surface.js) of the tunnels over one tile box: { floor, walls,
 * lights, portals, voids }. `heightAt` is the terrain at a portal mouth (the head wall has to reach over the hill). A generator:
 * it yields between the bounded steps zuerich-step-work.js counts.
 */
export function* tunnelGeometrySteps(tunnels, box, heightAt) {
  const out = emptyParts();
  const near = grown(box, REACH);
  const twin = twinCover(tunnels);
  for (const tunnel of tunnels) {
    if (!tunnel.pts || tunnel.pts.length < 2 || !ringTouches(tunnel.pts, near)) continue;
    yield* tunnelSteps(tunnel, box, heightAt, twin, out);
  }
  return out;
}

export const tunnelGeometry = (tunnels, box, heightAt) => finish(tunnelGeometrySteps(tunnels, box, heightAt));

// One tunnel's pieces inside the box: the carriageway follows the lipped axis, the tube the tunnel's own, the walls belong to
// the piece that still holds the tunnel's tip.
function* tunnelSteps(tunnel, box, heightAt, twin, out) {
  const ceiling = ceilingOf(tunnel.kind);
  const axis = floorAxis(tunnel);
  const pieces = clipPolyline(axis, box);
  if (tunnel.kind === 'road') {
    for (const piece of pieces) {
      const dense = densify(piece, AXIS_STEP);
      addCarriageway(dense, tunnel, out);
      if (spend('point', 2 * dense.length)) yield;
    }
    for (const piece of clipPolyline(tunnel.pts, box)) {
      const dense = densify(piece, AXIS_STEP);
      addTube(dense, tunnel, ceiling, twin, out);
      if (spend('point', 6 * dense.length)) yield;
    }
  }
  for (const piece of pieces) {
    for (const end of [0, 1]) {
      if (!holdsEnd(piece, axis, end)) continue;
      if (tunnel.portals[end] === 'edge') addEndWall(tunnel, end, ceiling, out);
      else if (tunnel.portals[end] === true) addPortal(tunnel, end, ceiling, heightAt, out);
      if (spend('point', 4 * ARCH_STEPS)) yield;
    }
  }
}

const MESHES = [
  ['tunnel-floor', 'floor', 'roadSurface', () => city.createRoadSurfaceMaterial()],
  ['tunnel-walls', 'walls', 'tunnel/concrete', () => city.createTunnelConcreteMaterial()],
  ['tunnel-lights', 'lights', 'tunnel/light', () => city.createTunnelLightMaterial()],
  ['tunnel-portals', 'portals', 'tunnel/concrete', () => city.createTunnelConcreteMaterial()],
  ['tunnel-void', 'voids', 'tunnel/void', () => city.createTunnelVoidMaterial()]
];

/**
 * The tunnels of one tile as a group of up to five meshes (the carriageway, the walls and the ceiling, the light strips, the
 * portal walls, the dark inside of a rail tube). Materials (layer detail) from `materials`, every geometry stamped with `cell`.
 * A generator that yields between bounded steps; buildTunnelTile runs it to the end.
 */
export function* tunnelTileSteps(tunnels, box, heightAt, materials, cell, lib = threeLib) {
  startStep();
  const parts = yield* tunnelGeometrySteps(tunnels, box, heightAt);
  const group = new lib.THREE.Group();
  group.name = 'tunnels';
  for (const [name, part, key, make] of MESHES) {
    const geometry = yield* surfaceGeometrySteps({ ...parts[part], uvs: null }, cell, lib);
    if (!geometry) continue;
    const mesh = new lib.THREE.Mesh(geometry, materials.get(key, 'detail', make));
    mesh.name = name;
    mesh.castShadow = name === 'tunnel-portals';
    mesh.receiveShadow = name !== 'tunnel-lights' && name !== 'tunnel-void';
    group.add(mesh);
  }
  return group;
}

export const buildTunnelTile = (...args) => finish(tunnelTileSteps(...args));
