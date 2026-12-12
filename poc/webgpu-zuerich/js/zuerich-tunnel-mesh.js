// PoC Zürich (#1590): what a tunnel looks like -- a road tube's floor ribbon, ceiling, side walls and light strips, the head wall
// around every portal (the opening left out of it), the wall that closes an end the frame box cut off, and the black void behind a
// rail portal, which has no tube at all. Built per tile from the frame's tunnels (data/tunnels.json): a piece belongs to every
// tile whose box its footprint meets (see `meets`), so the hole the ground has over a tube is always filled.
// The geometry is plain positions/indices (tunnelGeometry, pure); three.js is not installed in node: the node tests inject fakes
// through the trailing `lib`.
import { threeLib, nullInNode } from './zuerich-tile-fade.js';
import { offsetPolyline } from '../../../world.js';
import { MOUTH, prepareTube, floorAlong, placeAlong } from './zuerich-tunnels.js';
import { surfaceGeometrySteps, finish } from './zuerich-surface.js';
import { startStep, spend } from './zuerich-step-work.js';

const city = await import('./zuerich-materials.js').catch(nullInNode);

export const TUBE = Object.freeze({
  reach: 2,      // m past the tile box a piece still belongs to the tile
  lift: 0.02,    // m the floor ribbon lies over the tunnel floor, as a road ribbon lies over a bridge's slab
  // a light strip under the ceiling: as long and as wide as this, every `spacing` m, hanging `drop` m under the ceiling
  light: Object.freeze({ spacing: 12, length: 4, width: 0.6, drop: 0.12 }),
  // the head wall around a portal: `side` m to either side of the opening, `over` m over the hill or the ceiling, and the flat
  // arch of `arch` m rise that rounds the opening's top off, in `arcs` steps
  portal: Object.freeze({ side: 2, over: 0.5, arch: 0.6, arcs: 8 }),
  voidDepth: 4   // m behind a rail portal the black plane stands
});

const CONCRETE = Object.freeze({ colour: 0x9b9a94, roughness: 0.85 });   // the bridges' deck slab
const LIGHT_COLOUR = 0xfff0cc;
const LIGHT_GLOW = 5;

const at = (p, y) => [p[0], y, p[1]];
const newPart = () => ({ positions: [], indices: [] });
const newParts = () => ({ floor: newPart(), walls: newPart(), lights: newPart(), portals: newPart(), voids: newPart() });

// A quad as two triangles; its corners face the side they are wound counter-clockwise from.
function addQuad(out, a, b, c, d) {
  const base = out.positions.length / 3;
  for (const corner of [a, b, c, d]) out.positions.push(corner[0], corner[1], corner[2]);
  out.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

const downward = (quad) => [quad[3], quad[2], quad[1], quad[0]];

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

// The mouth of an end (0 = the first point, 1 = the last): where it is, the unit direction out of the tunnel, and the floor there.
function mouthOf(tube, end) {
  const last = tube.line.length - 1;
  const tip = end === 0 ? tube.line[0] : tube.line[last];
  const inner = end === 0 ? tube.line[1] : tube.line[last - 1];
  const length = Math.hypot(tip[0] - inner[0], tip[1] - inner[1]) || 1;
  return { x: tip[0], z: tip[1], ux: (tip[0] - inner[0]) / length, uz: (tip[1] - inner[1]) / length,
    floor: end === 0 ? tube.ys[0] : tube.ys[last] };
}

// The floor ribbon's polyline: the axis, reaching MOUTH m out of each portal so the carriageway in front of it is covered.
function floorRun(tube) {
  const pts = tube.line.map(([x, z]) => [x, z]);
  const ys = [...tube.ys];
  for (const end of [0, 1]) {
    if (tube.tunnel.portals[end] !== true) continue;
    const mouth = mouthOf(tube, end);
    const lip = [mouth.x + mouth.ux * MOUTH, mouth.z + mouth.uz * MOUTH];
    if (end === 0) {
      pts.unshift(lip);
      ys.unshift(mouth.floor);
    } else {
      pts.push(lip);
      ys.push(mouth.floor);
    }
  }
  return { pts, ys };
}

// The quads of a ribbon as wide as the tube along `pts` at `ys` + `dy`, one per segment meeting the box, each wound to face up.
function* ribbonQuads(box, tube, pts, ys, dy) {
  const left = offsetPolyline(pts, -tube.hw);
  const right = offsetPolyline(pts, tube.hw);
  for (let i = 1; i < pts.length; i++) {
    if (!segmentMeets(box, tube, pts[i - 1], pts[i])) continue;
    yield [at(left[i - 1], ys[i - 1] + dy), at(right[i - 1], ys[i - 1] + dy), at(right[i], ys[i] + dy), at(left[i], ys[i] + dy)];
  }
}

// Both side walls, from the floor up to the ceiling: the concrete is double-sided, so either winding reads as a wall.
function addSideWalls(out, box, tube) {
  for (const sign of [1, -1]) {
    const side = offsetPolyline(tube.line, sign * tube.hw);
    for (let i = 1; i < tube.line.length; i++) {
      if (!segmentMeets(box, tube, tube.line[i - 1], tube.line[i])) continue;
      addQuad(out, at(side[i - 1], tube.ys[i - 1]), at(side[i], tube.ys[i]),
        at(side[i], tube.ys[i] + tube.ceiling), at(side[i - 1], tube.ys[i - 1] + tube.ceiling));
    }
  }
}

// A light strip every TUBE.light.spacing m, hanging under the ceiling and facing down.
function addLights(out, box, tube) {
  const { spacing, length, width, drop } = TUBE.light;
  const total = tube.lengths[tube.lengths.length - 1];
  for (let s = 0; s <= total; s += spacing) {
    const place = placeAlong(tube, s);
    if (!pointMeets(box, tube, place.x, place.z)) continue;
    const y = floorAlong(tube, s) + tube.ceiling - drop;
    const corner = (along, lateral) => [place.x + place.ux * along - place.uz * lateral, place.z + place.uz * along + place.ux * lateral];
    const quad = [at(corner(-length / 2, -width / 2), y), at(corner(-length / 2, width / 2), y),
      at(corner(length / 2, width / 2), y), at(corner(length / 2, -width / 2), y)];
    addQuad(out, ...downward(quad));
  }
}

/**
 * A quad across the tube `depth` m inside the mouth of an end, spanning the opening from the floor to the ceiling: the wall that
 * closes an end the frame box cut off (depth 0) and the black plane behind a rail portal.
 */
function addCrossQuad(out, tube, end, depth) {
  const total = tube.lengths[tube.lengths.length - 1];
  const s = end === 0 ? depth : total - depth;
  const place = placeAlong(tube, s);
  const floor = floorAlong(tube, s);
  const side = (lateral) => [place.x - place.uz * lateral, place.z + place.ux * lateral];
  addQuad(out, at(side(-tube.hw), floor), at(side(tube.hw), floor),
    at(side(tube.hw), floor + tube.ceiling), at(side(-tube.hw), floor + tube.ceiling));
}

/**
 * The head wall around a portal: the plane across the axis at the mouth, from the floor up to TUBE.portal.over m over whichever is
 * higher, the hill or the tube's ceiling, with the opening left out -- the tube's full width, its top rounded off by a flat arch.
 */
function addHeadWall(out, tube, end, heightAt) {
  const mouth = mouthOf(tube, end);
  const { side, over, arch, arcs } = TUBE.portal;
  const ceiling = mouth.floor + tube.ceiling;
  const top = Math.max(heightAt(mouth.x, mouth.z), ceiling) + over;
  const across = (lateral) => [mouth.x - mouth.uz * lateral, mouth.z + mouth.ux * lateral];
  const wide = tube.hw + side;
  for (const sign of [1, -1]) {
    addQuad(out, at(across(sign * tube.hw), mouth.floor), at(across(sign * wide), mouth.floor),
      at(across(sign * wide), top), at(across(sign * tube.hw), top));
  }
  const springing = (lateral) => ceiling - arch * (lateral / tube.hw) ** 2;
  for (let k = 0; k < arcs; k++) {
    const from = tube.hw * (2 * k / arcs - 1);
    const to = tube.hw * (2 * (k + 1) / arcs - 1);
    addQuad(out, at(across(from), springing(from)), at(across(to), springing(to)), at(across(to), top), at(across(from), top));
  }
}

// A road tube: the floor ribbon, the ceiling over it, the side walls and the light strips.
function addTube(parts, box, tube) {
  const run = floorRun(tube);
  for (const quad of ribbonQuads(box, tube, run.pts, run.ys, TUBE.lift)) addQuad(parts.floor, ...quad);
  for (const quad of ribbonQuads(box, tube, tube.line, tube.ys, tube.ceiling)) addQuad(parts.walls, ...downward(quad));
  addSideWalls(parts.walls, box, tube);
  addLights(parts.lights, box, tube);
}

// The ends of a tube inside the box: a head wall at a portal (a rail portal gets the void behind it), a closing wall at an end the
// box cut off. A rail tunnel has no tube, so there is nothing to close.
function addEnds(parts, box, tube, heightAt) {
  for (const end of [0, 1]) {
    const mouth = mouthOf(tube, end);
    if (!pointMeets(box, tube, mouth.x, mouth.z)) continue;
    const portal = tube.tunnel.portals[end];
    if (portal === true) {
      addHeadWall(parts.portals, tube, end, heightAt);
      if (tube.tunnel.kind === 'rail') addCrossQuad(parts.voids, tube, end, TUBE.voidDepth);
    } else if (portal === 'edge' && tube.tunnel.kind === 'road') {
      addCrossQuad(parts.walls, tube, end, 0);
    }
  }
}

/**
 * The surfaces of the `tunnels` (the frame's tunnels.json array) that meet `box` (+ TUBE.reach): { floor, walls, lights, portals,
 * voids }, each { positions, indices }. `heightAt(x, z)` is the terrain over a mouth, which the head wall has to reach over.
 * A generator that yields between bounded steps (#1551: the streamer may stop between them) and returns them.
 */
export function* tunnelGeometrySteps(tunnels, box, heightAt) {
  const parts = newParts();
  for (const tunnel of tunnels) {
    if (!tunnel.pts || tunnel.pts.length < 2) continue;
    const tube = prepareTube(tunnel);
    if (!tubeMeets(box, tube)) continue;
    if (tunnel.kind === 'road') addTube(parts, box, tube);
    addEnds(parts, box, tube, heightAt);
    if (spend('point', tube.line.length)) yield;
  }
  return parts;
}

export const tunnelGeometry = (tunnels, box, heightAt) => finish(tunnelGeometrySteps(tunnels, box, heightAt));

// A light strip: dark concrete by itself, always glowing -- a tunnel is night at every time of day.
function createLightMaterial(lib) {
  const material = new lib.THREE.MeshStandardNodeMaterial({ color: 0x15150f, roughness: 0.4, metalness: 0 });
  material.emissiveNode = lib.tsl.color(LIGHT_COLOUR).mul(LIGHT_GLOW);
  return material;
}

// The nothing one sees through a rail portal: unlit black, so no sun and no bounce ever lifts it off black.
const createVoidMaterial = (lib) => new lib.THREE.MeshBasicNodeMaterial({ color: 0x000000, side: lib.THREE.DoubleSide });

// The tube's concrete: the bridges' slab, double-sided -- a tube is seen from inside, and from above where the ground is open.
const concrete = (materials, lib) => materials.get('tunnel/concrete', 'detail', () => {
  const material = city.createStructureMaterial(CONCRETE.colour, CONCRETE.roughness);
  material.side = lib.THREE.DoubleSide;
  return material;
});

// One mesh per part that has any geometry, in the order they are drawn; `casts` marks the part that stands above ground.
const PARTS = Object.freeze([
  { name: 'tunnel-floor', part: 'floor', material: (materials) => materials.get('roadSurface', 'detail', () => city.createRoadSurfaceMaterial()) },
  { name: 'tunnel-shell', part: 'walls', material: concrete },
  { name: 'tunnel-portals', part: 'portals', material: concrete, casts: true },
  { name: 'tunnel-lights', part: 'lights', material: (materials, lib) => materials.get('tunnel/light', 'detail', () => createLightMaterial(lib)) },
  { name: 'tunnel-voids', part: 'voids', material: (materials, lib) => materials.get('tunnel/void', 'detail', () => createVoidMaterial(lib)) }
]);

/**
 * The tunnels of one tile as a Group named `tunnels` (empty where the tile has none): the floor on the road material the roads
 * stage uses, the tube and the head walls on the bridges' concrete, the light strips emissive and the rail voids unlit black.
 * `cell` stamps every geometry for the tile fade. A generator that yields between bounded steps and returns the group.
 */
export function* tunnelTileSteps(tunnels, box, heightAt, materials, cell, lib = threeLib) {
  startStep();
  const parts = yield* tunnelGeometrySteps(tunnels, box, heightAt);
  const group = new lib.THREE.Group();
  group.name = 'tunnels';
  for (const { name, part, material, casts } of PARTS) {
    const geometry = yield* surfaceGeometrySteps(parts[part], cell, lib);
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
