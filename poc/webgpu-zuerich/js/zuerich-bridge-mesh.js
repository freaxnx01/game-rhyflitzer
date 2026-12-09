// PoC Zürich (#1511): what a bridge looks like -- a deck slab under the ribbon, parapets (road bridges) or railings
// (footbridges), and piers down to the river bed. All pieces are boxes extruded along the centre line, merged into three
// meshes (concrete, stone, steel), so the whole city's bridges cost three draw calls.
import * as THREE from 'three/webgpu';
import { offsetPolyline } from '../../../world.js';
import { heightAt, pointInRing } from './zuerich-geom.js';
import { mergeGeometries, capGeometry } from './zuerich-mesh.js';
import { createStructureMaterial } from './zuerich-materials.js';
import { profileAlong, pierStations } from './zuerich-bridges.js';
import { parapetChunks } from './zuerich-area-decks.js';

const SLAB = { road: 1.0, foot: 0.3 };   // m thick, hanging from the deck surface
const SLAB_OVERHANG = 0.25;              // m the slab reaches past the parapet line
const PARAPET = { height: 1.0, thick: 0.3 };
const RAIL = { post: 0.07, posts: 4, top: 1.05, mid: 0.55, bar: 0.05 };
const PIER = { thick: 1.6, inset: 0.6, bedSink: 0.6, minDepth: 1.2 };
const SURFACE_SINK = 0.02;               // the slab top lies this far under the surface, which the road ribbon covers
const RUN_FOOT = 0.3;                    // m: the fill under a run onto the bank reaches this far into the ground

function arcLengths(pts) {
  const t = [0];
  for (let i = 1; i < pts.length; i++) t.push(t[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return t;
}

// Two rows of vertices -> a quad strip. `up` flips the winding so the face looks the way its normal should.
function strip(rowA, rowB, flip, out) {
  const base = out.positions.length / 3;
  for (const row of [rowA, rowB]) for (const p of row) out.positions.push(p[0], p[1], p[2]);
  const n = rowA.length;
  for (let i = 0; i < n - 1; i++) {
    const a0 = base + i, a1 = base + i + 1, b0 = base + n + i, b1 = base + n + i + 1;
    if (flip) out.indices.push(a0, b0, a1, a1, b0, b1);
    else out.indices.push(a0, a1, b0, a1, b1, b0);
  }
}

/**
 * A box cross-section (lateral offsets `a` < `b` from the centre line, heights `y0` < `y1` relative to `ys[i]`) extruded
 * along `pts`. Four faces, each its own strip so the edges stay sharp.
 */
function extrude(pts, ys, a, b, y0, y1, out) {
  const at = (offset, dy) => offsetPolyline(pts, offset).map((p, i) => [p[0], ys[i] + dy, p[1]]);
  const aLow = at(a, y0), aHigh = at(a, y1), bLow = at(b, y0), bHigh = at(b, y1);
  strip(aHigh, bHigh, true, out);    // top
  strip(aLow, bLow, false, out);     // bottom
  strip(bLow, bHigh, true, out);     // the +lateral side
  strip(aLow, aHigh, false, out);    // the -lateral side
}

function toGeometry(out) {
  if (out.indices.length === 0) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(out.positions), 3));
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(out.indices), 1));
  geometry.computeVertexNormals();
  return geometry;
}

const newBuffers = () => ({ positions: [], indices: [] });

function surfaceHeights(piece) {
  return arcLengths(piece.pts).map((t) => profileAlong(piece, t));
}

// The stretch of the centre line between arc lengths [from, to] (both on vertices: the run edges are vertices of piece.pts).
function stretch(piece, ys, from, to) {
  const t = arcLengths(piece.pts);
  const keep = t.map((v) => v >= from - 1e-6 && v <= to + 1e-6);
  return { pts: piece.pts.filter((_, i) => keep[i]), ys: ys.filter((_, i) => keep[i]) };
}

// Where the deck runs on onto the bank, its slab reaches down to the ground under it: the run is fill, not a span.
function runDepth(part, terrain) {
  let depth = 0;
  part.pts.forEach(([x, z], i) => { depth = Math.max(depth, part.ys[i] - heightAt(terrain, x, z)); });
  return depth + RUN_FOOT;
}

function addSlab(piece, ys, concrete, terrain) {
  const thick = piece.foot ? SLAB.foot : SLAB.road;
  const half = piece.hw + SLAB_OVERHANG;
  const [deckFrom, deckTo] = piece.runs;
  const deck = stretch(piece, ys, deckFrom, deckTo);
  if (deck.pts.length >= 2) extrude(deck.pts, deck.ys, -half, half, -thick, -SURFACE_SINK, concrete);
  for (const [from, to] of [[0, deckFrom], [deckTo, piece.len]]) {
    if (to - from < 1e-6) continue;
    const run = stretch(piece, ys, from, to);
    if (run.pts.length >= 2) extrude(run.pts, run.ys, -half, half, -Math.max(thick, runDepth(run, terrain)), -SURFACE_SINK, concrete);
  }
}

function addParapets(piece, ys, stone) {
  const deck = stretch(piece, ys, ...piece.runs);
  if (deck.pts.length < 2) return;
  for (const side of [1, -1]) {
    const from = side * piece.hw;
    const to = side * (piece.hw + PARAPET.thick);
    extrude(deck.pts, deck.ys, Math.min(from, to), Math.max(from, to), -SURFACE_SINK, PARAPET.height, stone);
  }
}

// A railing: a top and a mid bar along each side, and a post every few metres.
function addRailings(piece, ys, steel) {
  const deck = stretch(piece, ys, ...piece.runs);
  if (deck.pts.length < 2) return;
  const bar = RAIL.bar / 2;
  for (const side of [1, -1]) {
    const lateral = side * piece.hw;
    for (const height of [RAIL.top, RAIL.mid]) {
      extrude(deck.pts, deck.ys, lateral - bar, lateral + bar, height - bar, height + bar, steel);
    }
    for (let d = piece.runs[0]; d <= piece.runs[1] + 1e-6; d += RAIL.posts) {
      addPost(piece, d, lateral, steel);
    }
  }
}

function pointAt(piece, t) {
  const lengths = arcLengths(piece.pts);
  let i = 1;
  while (i < lengths.length - 1 && lengths[i] < t) i++;
  const k = (t - lengths[i - 1]) / ((lengths[i] - lengths[i - 1]) || 1);
  const [ax, az] = piece.pts[i - 1];
  const [bx, bz] = piece.pts[i];
  return { x: ax + (bx - ax) * k, z: az + (bz - az) * k, dx: bx - ax, dz: bz - az };
}

function addPost(piece, d, lateral, steel) {
  const here = pointAt(piece, d);
  const length = Math.hypot(here.dx, here.dz) || 1;
  const ux = (here.dx / length) * RAIL.post;
  const uz = (here.dz / length) * RAIL.post;
  const y = profileAlong(piece, d);
  const pts = [[here.x, here.z], [here.x + ux, here.z + uz]];
  extrude(pts, [y, y], lateral - RAIL.post / 2, lateral + RAIL.post / 2, -SURFACE_SINK, RAIL.top, steel);
}

function addPiers(piece, terrain, concrete) {
  for (const t of pierStations(piece)) {
    const here = pointAt(piece, t);
    const length = Math.hypot(here.dx, here.dz) || 1;
    const ux = (here.dx / length) * (PIER.thick / 2);
    const uz = (here.dz / length) * (PIER.thick / 2);
    const slabBottom = profileAlong(piece, t) - SLAB.road;
    const bed = heightAt(terrain, here.x, here.z) - PIER.bedSink;
    if (slabBottom - bed < PIER.minDepth) continue;
    const pts = [[here.x - ux, here.z - uz], [here.x + ux, here.z + uz]];
    const half = piece.hw - PIER.inset;
    extrude(pts, [slabBottom, slabBottom], -half, half, bed - slabBottom, 0.02, concrete);
  }
}

// #1545: a deck area (a square over the water). Its sides hang SLAB.road under the deck, on a bank down into the ground; the
// underside faces down; parapets stand on the outline where parapetChunks puts them; piers on a grid wherever the bed is deep.
const AREA_PIER = { spacing: 12, edge: 4 };
const AREA_FILL = 2.5;   // m: ground at most this far under a deck area's edge is a bank, its side reaches down into it

function addQuad(a, b, c, d, out) {
  const base = out.positions.length / 3;
  for (const p of [a, b, c, d]) out.positions.push(...p);
  out.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

// Both faces of a quad (its own vertices each, so each face keeps its own normal): the sides of a deck area are seen from
// either way round its outline.
function addTwoSidedQuad(a, b, c, d, out) {
  addQuad(a, b, c, d, out);
  addQuad(d, c, b, a, out);
}

function addAreaSides(area, terrain, concrete) {
  const ring = area.ring;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const [ya, yb] = [area.heightAt(...a), area.heightAt(...b)];
    // ground close under the deck (a bank) is reached; the river bed is not, there the side is the slab's
    const low = (p, y) => {
      const ground = heightAt(terrain, ...p);
      return y - ground <= AREA_FILL ? Math.min(y - SLAB.road, ground - RUN_FOOT) : y - SLAB.road;
    };
    addTwoSidedQuad([a[0], ya - SURFACE_SINK, a[1]], [b[0], yb - SURFACE_SINK, b[1]], [b[0], low(b, yb), b[1]], [a[0], low(a, ya), a[1]], concrete);
  });
}

function addAreaUnderside(area, concrete) {
  const geometry = capGeometry(area.ring, 0);
  const position = geometry.attributes.position;
  const base = concrete.positions.length / 3;
  for (let v = 0; v < position.count; v++) {
    const x = position.getX(v), z = position.getZ(v);
    concrete.positions.push(x, area.heightAt(x, z) - SLAB.road, z);
  }
  const index = geometry.index.array;
  for (let i = 0; i < index.length; i += 3) concrete.indices.push(base + index[i], base + index[i + 2], base + index[i + 1]);
  geometry.dispose();
}

function addBox(corners, y0, y1, out) {
  const at = (p, y) => [p[0], y, p[1]];
  for (let i = 0; i < 4; i++) {
    const p = corners[i];
    const q = corners[(i + 1) % 4];
    addTwoSidedQuad(at(p, y1), at(q, y1), at(q, y0), at(p, y0), out);
  }
  addTwoSidedQuad(...corners.map((p) => at(p, y1)), out);
}

function addAreaParapets(area, roadSurfaceAt, stone) {
  for (const { a, b, n, y } of parapetChunks(area, roadSurfaceAt)) {
    const out = (p) => [p[0] + n[0] * PARAPET.thick, p[1] + n[1] * PARAPET.thick];
    addBox([a, b, out(b), out(a)], y - SURFACE_SINK, y + PARAPET.height, stone);
  }
}

const edgeGap = (ring, x, z) => Math.min(...ring.map((p, i) => {
  const q = ring[(i + 1) % ring.length];
  const dx = q[0] - p[0], dz = q[1] - p[1], len2 = dx * dx + dz * dz || 1;
  const u = Math.min(1, Math.max(0, ((x - p[0]) * dx + (z - p[1]) * dz) / len2));
  return Math.hypot(x - p[0] - dx * u, z - p[1] - dz * u);
}));

function addAreaPiers(area, terrain, concrete) {
  const xs = area.ring.map((p) => p[0]);
  const zs = area.ring.map((p) => p[1]);
  const half = PIER.thick / 2;
  for (let x = Math.min(...xs) + AREA_PIER.edge; x <= Math.max(...xs) - AREA_PIER.edge; x += AREA_PIER.spacing) {
    for (let z = Math.min(...zs) + AREA_PIER.edge; z <= Math.max(...zs) - AREA_PIER.edge; z += AREA_PIER.spacing) {
      if (!pointInRing(x, z, area.ring) || edgeGap(area.ring, x, z) < AREA_PIER.edge) continue;
      const slabBottom = area.heightAt(x, z) - SLAB.road;
      const bed = heightAt(terrain, x, z) - PIER.bedSink;
      if (slabBottom - bed < PIER.minDepth) continue;
      addBox([[x - half, z - half], [x + half, z - half], [x + half, z + half], [x - half, z + half]], bed, slabBottom + 0.02, concrete);
    }
  }
}

function addDeckArea(area, terrain, roadSurfaceAt, buffers) {
  addAreaSides(area, terrain, buffers.concrete);
  addAreaUnderside(area, buffers.concrete);
  addAreaParapets(area, roadSurfaceAt, buffers.stone);
  addAreaPiers(area, terrain, buffers.concrete);
}

/**
 * One group with the three merged meshes of every bridge piece and deck area. `areas` and `roadSurfaceAt` (the height of a
 * carriageway at (x, z, y), or -Infinity: where one meets a deck area its parapet is left open) come from createBridges.
 */
export function buildBridgeStructures(scene, pieces, terrain, areas = [], roadSurfaceAt = () => -Infinity) {
  const concrete = newBuffers();
  const stone = newBuffers();
  const steel = newBuffers();
  for (const area of areas) addDeckArea(area, terrain, roadSurfaceAt, { concrete, stone });
  for (const piece of pieces) {
    const ys = surfaceHeights(piece);
    addSlab(piece, ys, concrete, terrain);
    if (piece.crossing) continue;   // a footway across a road deck: it is the carriageway's own surface, no railing, no pier
    if (piece.foot) addRailings(piece, ys, steel);
    else addParapets(piece, ys, stone);
    addPiers(piece, terrain, concrete);
  }
  const group = new THREE.Group();
  group.name = 'bridges';
  const materials = [
    ['bridge-slabs', concrete, createStructureMaterial(0x9b9a94, 0.85)],
    ['bridge-parapets', stone, createStructureMaterial(0xa89f8e, 0.8)],
    ['bridge-railings', steel, createStructureMaterial(0x3d4349, 0.5)]
  ];
  for (const [name, buffers, material] of materials) {
    const geometry = toGeometry(buffers);
    if (!geometry) continue;
    const mesh = new THREE.Mesh(mergeGeometries([geometry]), material);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  scene.add(group);
  return group;
}
