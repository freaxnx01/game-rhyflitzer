// #1634: the slab and kerb of the Zürich AV sidewalks and traffic islands -- a paving slab raised WALK_TOP over the
// terrain, cut into a WALK_CELL lattice so it follows the ground like the terrain mesh does, and a kerb stone riser
// down to the road along every ring and hole edge. three.js is not installed in node: the node tests inject fakes
// through `triangulate`/`lib`.
import { threeLib, nullInNode } from './zuerich-tile-fade.js';
import { clipRing } from './zuerich-slice.js';
import { linearColour } from './zuerich-ground.js';
import { ROAD_LIFT } from './zuerich-roads.js';
import { WALK_TOP } from './zuerich-walks.js';
import { surfaceGeometrySteps } from './zuerich-surface.js';
import { splitTriangle, loopsOverlap } from './zuerich-clip.js';
import { spend, startStep } from './zuerich-step-work.js';

const city = await import('./zuerich-materials.js').catch(nullInNode);

export const WALK_CELL = 4;
const KERB_EDGE = 2;

export const PAVING = linearColour(0xa19d95);
export const KERB_STONE = linearColour(0xcfcbc2);

function ringBounds(ring) {
  const xs = ring.map((p) => p[0]);
  const zs = ring.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
}

/** Whether `hole` covers all of `box`: its clip to the box is the whole box (a hole that only reaches into the cell,
 * or holds its centre, still leaves paving there). */
function coversBox(hole, box) {
  const clipped = clipRing(hole, box);
  return clipped.length >= 3 && Math.abs(Math.abs(ringArea(clipped)) - (box.x1 - box.x0) * (box.z1 - box.z0)) < 1e-6;
}

function ringArea(ring) {
  let twice = 0;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    twice += ax * bz - bx * az;
  }
  return twice / 2;
}

function pushColour(colors, colour, count) {
  for (let i = 0; i < count; i++) colors.push(colour.r, colour.g, colour.b);
}

/**
 * The paving slab of one walk ({ positions, indices, uvs, colors }), its vertices at `groundAt(x, z) + WALK_TOP`: the
 * ring and its holes clipped against every WALK_CELL lattice cell (phase 0 in world metres) their bounds touch, so
 * the slab bends over a slope the same way the terrain mesh's own lattice does (A7). A cell a hole covers wholly is
 * skipped; every surviving cell is triangulated by `triangulate(contour, holes)` (three's
 * `ShapeUtils.triangulateShape` contract: indices into `[...contour, ...holes.flat()]`).
 */
export function walkSlab(walk, groundAt, triangulate) {
  const [minX, minZ, maxX, maxZ] = ringBounds(walk.ring);
  const ci0 = Math.floor(minX / WALK_CELL);
  const ci1 = Math.floor((maxX - 1e-9) / WALK_CELL);
  const cj0 = Math.floor(minZ / WALK_CELL);
  const cj1 = Math.floor((maxZ - 1e-9) / WALK_CELL);
  const positions = [];
  const indices = [];
  const uvs = [];
  const colors = [];
  for (let ci = ci0; ci <= ci1; ci++) {
    for (let cj = cj0; cj <= cj1; cj++) {
      const box = { x0: ci * WALK_CELL, x1: (ci + 1) * WALK_CELL, z0: cj * WALK_CELL, z1: (cj + 1) * WALK_CELL };
      const contour = clipRing(walk.ring, box);
      if (contour.length < 3) continue;
      if (walk.holes.some((hole) => coversBox(hole, box))) continue;
      const holes = walk.holes.map((hole) => clipRing(hole, box)).filter((hole) => hole.length >= 3);
      const triangles = triangulate(contour, holes);
      const points = [...contour, ...holes.flat()];
      const base = positions.length / 3;
      for (const [x, z] of points) {
        positions.push(x, groundAt(x, z) + WALK_TOP, z);
        uvs.push(x, -z);
      }
      for (const [a, b, c] of triangles) indices.push(base + a, base + b, base + c);
      pushColour(colors, PAVING, points.length);
    }
  }
  return { positions, indices, uvs, colors };
}

function subdivide([ax, az], [bx, bz], maxLength) {
  const parts = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / maxLength));
  return Array.from({ length: parts + 1 }, (_, k) => [ax + ((bx - ax) * k) / parts, az + ((bz - az) * k) / parts]);
}

function ringEdges(ring) {
  return ring.map((point, i) => [point, ring[(i + 1) % ring.length]]);
}

/**
 * The kerb riser of one walk ({ positions, indices, uvs, colors }): a vertical quad from `groundAt + ROAD_LIFT - 0.02`
 * (a couple cm into the road, so no seam shows) up to `groundAt + WALK_TOP` along every ring and hole edge, each cut
 * into pieces of at most KERB_EDGE metres so it follows a sloped road.
 */
export function kerbFaces(walk, groundAt) {
  const positions = [];
  const indices = [];
  const uvs = [];
  const colors = [];
  const edges = [...ringEdges(walk.ring), ...walk.holes.flatMap(ringEdges)];
  for (const edge of edges) {
    const pts = subdivide(edge[0], edge[1], KERB_EDGE);
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[i + 1];
      const base = positions.length / 3;
      const loY = (x, z) => groundAt(x, z) + ROAD_LIFT - 0.02;
      const hiY = (x, z) => groundAt(x, z) + WALK_TOP;
      positions.push(ax, loY(ax, az), az, bx, loY(bx, bz), bz, bx, hiY(bx, bz), bz, ax, hiY(ax, az), az);
      uvs.push(ax, -az, bx, -bz, bx, -bz, ax, -az);
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      pushColour(colors, KERB_STONE, 4);
    }
  }
  return { positions, indices, uvs, colors };
}

const EDGE_NUDGE = 0.02;   // the share of its way to the piece's middle a cut corner is read at: the bench's height, not the ramp's

/**
 * #2773: a slab without its parts over the ramps of an underpass (`rings`, convex). The sidewalk is cut along the wall line and its
 * cut corners take the ground behind the wall; as a whole it hung from the bench down to the ramp's floor. Returned as it is where
 * no ring reaches it.
 */
export function slabOutside(slab, rings, groundAt) {
  if (rings.length === 0) return slab;
  const { positions } = slab;
  const out = { positions: [], indices: [], uvs: [], colors: [] };
  const corner = (index) => [positions[index * 3], positions[index * 3 + 1], positions[index * 3 + 2]];
  for (let t = 0; t < slab.indices.length; t += 3) {
    const whole = [corner(slab.indices[t]), corner(slab.indices[t + 1]), corner(slab.indices[t + 2])];
    let pieces = [whole];
    for (const ring of rings) {
      pieces = pieces.flatMap((piece) => (loopsOverlap(piece.map(([x, , z]) => [x, z]), ring) ? splitTriangle(piece, ring).outside : [piece]));
    }
    for (const piece of pieces) {
      const [mx, mz] = [0, 2].map((axis) => (piece[0][axis] + piece[1][axis] + piece[2][axis]) / 3);
      const base = out.positions.length / 3;
      for (const [x, , z] of piece) {
        out.positions.push(x, groundAt(x + (mx - x) * EDGE_NUDGE, z + (mz - z) * EDGE_NUDGE) + WALK_TOP, z);
        out.uvs.push(x, -z);
      }
      out.indices.push(base, base + 1, base + 2);
      pushColour(out.colors, PAVING, 3);
    }
  }
  return out;
}

// The kerb quads that do not reach into a ramp.
function kerbOutside(kerb, inRamp) {
  const indices = [];
  for (let t = 0; t < kerb.indices.length; t += 6) {
    const base = kerb.indices[t] * 3;
    const [ax, az, bx, bz] = [kerb.positions[base], kerb.positions[base + 2], kerb.positions[base + 3], kerb.positions[base + 5]];
    if (![[ax, az], [bx, bz], [(ax + bx) / 2, (az + bz) / 2]].some(([x, z]) => inRamp(x, z))) indices.push(...kerb.indices.slice(t, t + 6));
  }
  return { ...kerb, indices };
}

// The slab and the kerb of one walk, clear of the ramps of `cuttings`.
function walkParts(walk, groundAt, triangulate, cuttings) {
  const slab = walkSlab(walk, groundAt, triangulate);
  const kerb = kerbFaces(walk, groundAt);
  const rings = cuttings?.rampRingsIn(ringBounds(walk.ring)) ?? [];
  return rings.length === 0 ? [slab, kerb] : [slabOutside(slab, rings, groundAt), kerbOutside(kerb, cuttings.inRamp)];
}

function appendColoured(out, part) {
  const base = out.positions.length / 3;
  for (const value of part.positions) out.positions.push(value);
  for (const index of part.indices) out.indices.push(base + index);
  for (const value of part.uvs) out.uvs.push(value);
  for (const value of part.colors) out.colors.push(value);
  return out;
}

function triangulateWithThree(lib) {
  const { Vector2, ShapeUtils } = lib.THREE;
  const toVec2 = (ring) => ring.map(([x, z]) => new Vector2(x, -z));
  return (contour, holes) => ShapeUtils.triangulateShape(toVec2(contour), holes.map(toVec2));
}

/**
 * The slab and kerb of `walks` as one plain surface ({ positions, indices, uvs, colors }), built over a generator
 * (#1551 Task 20b: yields between bounded steps). `groundAt` is the bare terrain under a walk (view.heightAt: a walk
 * never reaches a bridge deck -- the pipeline drops the parts of it that do, A9). `cuttings`: the cutting index whose ramps it is cut
 * out of (#2773).
 */
export function* walkSurfaceSteps(walks, groundAt, lib = threeLib, cuttings = null) {
  const surface = { positions: [], indices: [], uvs: [], colors: [] };
  const triangulate = triangulateWithThree(lib);
  for (const walk of walks) {
    for (const part of walkParts(walk, groundAt, triangulate, cuttings)) appendColoured(surface, part);
    if (spend('sample', walk.ring.length)) yield;
  }
  return surface;
}

/**
 * The `walks` mesh of one tile, or `null` without any walks: the slab and kerb of every walk in `tile.data.walks`,
 * one draw call, named `walks`, lit but never casting a shadow (a sidewalk is flush with the kerb, not a raised
 * obstacle worth a shadow pass). `cell` stamps the geometry for the tile fade (`null` outside the tiles).
 */
export function* walkTileSteps(walks, groundAt, materials, cell, lib = threeLib, cuttings = null) {
  if (!walks || walks.length === 0) return null;
  startStep();
  const surface = yield* walkSurfaceSteps(walks, groundAt, lib, cuttings);
  if (surface.indices.length === 0) return null;
  const material = materials.get('walkSurface', 'detail', () => city.createWalkSurfaceMaterial());
  const geometry = yield* surfaceGeometrySteps(surface, cell, lib, { color: [new Float32Array(surface.colors), 3] });
  if (!geometry) return null;
  const mesh = new lib.THREE.Mesh(geometry, material);
  mesh.name = 'walks';
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

export const buildWalkTile = (...args) => {
  const steps = walkTileSteps(...args);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
};
