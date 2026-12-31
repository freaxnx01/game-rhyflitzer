// PoC Zürich (#1511): what a bridge looks like -- a deck slab under the ribbon, parapets (road bridges) or railings
// (footbridges), and piers down to the river bed. All pieces are boxes extruded along the centre line, merged into three
// meshes (concrete, stone, steel), so the whole city's bridges cost three draw calls. #1551: built per tile from the tile's own
// pieces and deck areas (buildBridgeTile, materials bridge/structure/* from the shared cache); buildBridgeStructures keeps the
// whole-slice page. `groundAt(x, z)` is the ground under a bridge. three.js is not installed in node: fakes through `lib`.
import { threeLib, nullInNode } from './zuerich-tile-fade.js';
import { offsetPolyline } from '../../../world.js';
import { heightAt, pointInRing } from './zuerich-geom.js';
import { capSurface, surfaceGeometrySteps, finish } from './zuerich-surface.js';
import { startStep, spend } from './zuerich-step-work.js';
import { memoCache } from './zuerich-ground.js';
import { profileAlong, pierStations, pierColumns, isStairLike, arcLengths, pointAlong } from './zuerich-bridges.js';

const city = await import('./zuerich-materials.js').catch(nullInNode);

const SLAB = { road: 1.0, foot: 0.3 };   // m thick, hanging from the deck surface
const SLAB_OVERHANG = 0.25;              // m the slab reaches past the parapet line
const PARAPET = { height: 1.0, thick: 0.3 };
const RAIL = { post: 0.07, posts: 4, top: 1.05, mid: 0.55, bar: 0.05 };
const PIER = { thick: 1.6, bedSink: 0.6, minDepth: 1.2 };
const SURFACE_SINK = 0.02;               // the slab top lies this far under the surface, which the road ribbon covers
const RUN_FOOT = 0.3;                    // m: the fill under a run onto the bank reaches this far into the ground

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
function runDepth(part, groundAt) {
  let depth = 0;
  part.pts.forEach(([x, z], i) => { depth = Math.max(depth, part.ys[i] - groundAt(x, z)); });
  return depth + RUN_FOOT;
}

function addSlab(piece, ys, concrete, groundAt) {
  const thick = piece.foot ? SLAB.foot : SLAB.road;
  const half = piece.hw + SLAB_OVERHANG;
  const [deckFrom, deckTo] = piece.runs;
  const deck = stretch(piece, ys, deckFrom, deckTo);
  if (deck.pts.length >= 2) extrude(deck.pts, deck.ys, -half, half, -thick, -SURFACE_SINK, concrete);
  for (const [from, to] of [[0, deckFrom], [deckTo, piece.len]]) {
    if (to - from < 1e-6) continue;
    const run = stretch(piece, ys, from, to);
    if (run.pts.length >= 2) extrude(run.pts, run.ys, -half, half, -Math.max(thick, runDepth(run, groundAt)), -SURFACE_SINK, concrete);
  }
}

// #1790: the stretches of arc length one side's collision walls cover, touching chunks merged. The parapet is drawn over exactly
// these: parapetWalls leaves a chunk out where a carriageway meets the deck, and a parapet drawn across it stood in that road.
// The walls' `t` is rounded to a centimetre, so a stretch is read back with that much slack (a wall chunk is about 4 m long).
const WALL_T_SLACK = 0.02;

function wallStretches(piece, side) {
  const spans = (piece.walls || []).filter((wall) => wall.side === side).map((wall) => [...wall.t]).sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [from, to] of spans) {
    const last = merged[merged.length - 1];
    if (last && from <= last[1] + WALL_T_SLACK) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  return merged;
}

// One side's drawn parts: the centre line over each of that side's wall stretches, in order.
function wallParts(piece, ys, side) {
  return wallStretches(piece, side)
    .map(([from, to]) => ({ from, to, ...stretch(piece, ys, from - WALL_T_SLACK, to + WALL_T_SLACK) }))
    .filter((part) => part.pts.length >= 2);
}

function addParapets(piece, ys, stone) {
  for (const side of [1, -1]) {
    const from = side * piece.hw;
    const to = side * (piece.hw + PARAPET.thick);
    for (const part of wallParts(piece, ys, side)) {
      extrude(part.pts, part.ys, Math.min(from, to), Math.max(from, to), -SURFACE_SINK, PARAPET.height, stone);
    }
  }
}

// The polyline points one railing post offsets (a box extruded between two points: four offset rows of two points).
const POST_POINTS = 8;

// The posts inside one drawn part: the deck's own rhythm (every RAIL.posts from the deck's start), so a part keeps the spacing
// of the whole deck instead of starting over at its own edge.
function postStations(piece, part) {
  const first = piece.runs[0] + Math.ceil((part.from - piece.runs[0]) / RAIL.posts - 1e-6) * RAIL.posts;
  const stations = [];
  for (let d = first; d <= part.to + 1e-6; d += RAIL.posts) stations.push(d);
  return stations;
}

// A railing: a top and a mid bar along each side over the stretches where that side's walls stand, and a post every few metres
// inside one (#1790: a footway across a carriageway leaves a gap in the walls, and the bars used to run over it). A generator: it
// yields after each side, and within a side once a step is full (zuerich-step-work.js: a bar counts its offset points, a post
// POST_POINTS; #1551: a 500 m footbridge's side was one step of up to 18 ms in the GPU browser, its posts each measuring the
// whole centre line again).
function* addRailings(piece, ys, steel) {
  const bar = RAIL.bar / 2;
  const lengths = arcLengths(piece.pts);
  for (const side of [1, -1]) {
    const lateral = side * piece.hw;
    for (const part of wallParts(piece, ys, side)) {
      for (const height of [RAIL.top, RAIL.mid]) {
        extrude(part.pts, part.ys, lateral - bar, lateral + bar, height - bar, height + bar, steel);
        if (spend('point', 4 * part.pts.length)) yield;
      }
      for (const d of postStations(piece, part)) {
        addPost(piece, d, lateral, steel, lengths);
        if (spend('point', POST_POINTS)) yield;
      }
    }
    yield;
  }
}

function addPost(piece, d, lateral, steel, lengths) {
  const here = pointAlong(piece, d, lengths);
  const length = Math.hypot(here.dx, here.dz) || 1;
  const ux = (here.dx / length) * RAIL.post;
  const uz = (here.dz / length) * RAIL.post;
  const y = profileAlong(piece, d);
  const pts = [[here.x, here.z], [here.x + ux, here.z + uz]];
  extrude(pts, [y, y], lateral - RAIL.post / 2, lateral + RAIL.post / 2, -SURFACE_SINK, RAIL.top, steel);
}

// #1791: one pier column (pierColumns), a closed upright box from the slab underside down to the bed: six faces, each with its
// own four vertices (as the extruded faces have), so the edges stay sharp and the shared normals do not round the column off.
// #1941: the corners it draws are also pushed to `piers` (the patrol's checkPier reads these, not the input pierColumns).
function addColumn(column, top, bottom, concrete, piers, pieceId) {
  const half = column.side / 2;
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([along, lateral]) => [
    column.x + (column.ux * along - column.uz * lateral) * half,
    column.z + (column.uz * along + column.ux * lateral) * half
  ]);
  const at = (p, y) => [p[0], y, p[1]];
  for (let i = 0; i < 4; i++) {
    const [p, q] = [corners[i], corners[(i + 1) % 4]];
    addQuad(at(p, top), at(q, top), at(q, bottom), at(p, bottom), concrete);
  }
  addQuad(...[...corners].reverse().map((p) => at(p, top)), concrete);
  addQuad(...corners.map((p) => at(p, bottom)), concrete);
  piers.push({ pieceId, top: corners.map((p) => at(p, top)), bottom: corners.map((p) => at(p, bottom)) });
}

function addPiers(piece, groundAt, concrete, piers) {
  for (const t of pierStations(piece)) {
    const here = pointAlong(piece, t);
    const slabBottom = profileAlong(piece, t) - SLAB.road;
    const bed = groundAt(here.x, here.z) - PIER.bedSink;
    if (slabBottom - bed < PIER.minDepth) continue;
    // #2858: a column over lower ground than the deck's middle stands on that: one hung 10 m over the Milchbucktunnel's cutting
    for (const column of pierColumns(piece, t)) addColumn(column, slabBottom + 0.02, Math.min(bed, groundAt(column.x, column.z) - PIER.bedSink), concrete, piers, piece.road?.id);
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

function addAreaSides(area, groundAt, concrete) {
  const ring = area.ring;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const [ya, yb] = [area.heightAt(...a), area.heightAt(...b)];
    // ground close under the deck (a bank) is reached; the river bed is not, there the side is the slab's
    const low = (p, y) => {
      const ground = groundAt(...p);
      return y - ground <= AREA_FILL ? Math.min(y - SLAB.road, ground - RUN_FOOT) : y - SLAB.road;
    };
    addTwoSidedQuad([a[0], ya - SURFACE_SINK, a[1]], [b[0], yb - SURFACE_SINK, b[1]], [b[0], low(b, yb), b[1]], [a[0], low(a, ya), a[1]], concrete);
  });
}

function addAreaUnderside(area, concrete, lib) {
  const underside = capSurface(area.ring, (x, z) => area.heightAt(x, z) - SLAB.road, lib, true);
  const base = concrete.positions.length / 3;
  concrete.positions.push(...underside.positions);
  for (const index of underside.indices) concrete.indices.push(base + index);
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

function addAreaParapets(area, stone) {
  for (const { a, b, n, y } of area.parapets) {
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

function addAreaPiers(area, groundAt, concrete, piers) {
  const xs = area.ring.map((p) => p[0]);
  const zs = area.ring.map((p) => p[1]);
  const half = PIER.thick / 2;
  for (let x = Math.min(...xs) + AREA_PIER.edge; x <= Math.max(...xs) - AREA_PIER.edge; x += AREA_PIER.spacing) {
    for (let z = Math.min(...zs) + AREA_PIER.edge; z <= Math.max(...zs) - AREA_PIER.edge; z += AREA_PIER.spacing) {
      if (!pointInRing(x, z, area.ring) || edgeGap(area.ring, x, z) < AREA_PIER.edge) continue;
      const slabBottom = area.heightAt(x, z) - SLAB.road;
      const bed = groundAt(x, z) - PIER.bedSink;
      if (slabBottom - bed < PIER.minDepth) continue;
      const corners = [[x - half, z - half], [x + half, z - half], [x + half, z + half], [x - half, z + half]];
      addBox(corners, bed, slabBottom + 0.02, concrete);
      piers.push({ pieceId: null, top: corners.map((p) => [p[0], slabBottom + 0.02, p[1]]), bottom: corners.map((p) => [p[0], bed, p[1]]) });   // #2780: the car's obstacle too
    }
  }
}

function addDeckArea(area, groundAt, buffers, lib) {
  addAreaSides(area, groundAt, buffers.concrete);
  addAreaUnderside(area, buffers.concrete, lib);
  addAreaParapets(area, buffers.stone);
  addAreaPiers(area, groundAt, buffers.concrete, buffers.piers);
}

/**
 * The plain surfaces ({ positions, indices }) of every bridge piece and deck area: { concrete, stone, steel }. `areas` come from
 * createBridges or bridgesFromPieces, each with its parapets already left open where a carriageway meets its outline
 * (area.parapets). A generator: it yields after every deck area and within every piece (#1551: the streamer's steps).
 */
export function* bridgeBufferSteps(pieces, areas, groundAt, lib = threeLib) {
  const buffers = { concrete: newBuffers(), stone: newBuffers(), steel: newBuffers(), piers: [] };
  for (const area of areas) {
    addDeckArea(area, groundAt, buffers, lib);
    yield;
  }
  for (const piece of pieces) {
    yield* addPiece(piece, groundAt, buffers);
    yield;
  }
  return buffers;
}


// One piece in three steps: slab, railings or parapets, piers (a long footbridge's railing posts alone take a millisecond or two).
function* addPiece(piece, groundAt, buffers) {
  if (isStairLike(piece)) return;   // #1791: a flight of stairs, not a deck: a slab that steep hangs off the bridge as a wall
  const ys = surfaceHeights(piece);
  addSlab(piece, ys, buffers.concrete, groundAt);
  if (piece.crossing) return;   // a footway across a road deck: it is the carriageway's own surface, no railing, no pier
  yield;
  if (piece.foot) yield* addRailings(piece, ys, buffers.steel);
  else addParapets(piece, ys, buffers.stone);
  yield;
  addPiers(piece, groundAt, buffers.concrete, buffers.piers);
}

/**
 * #2780: the pier columns `bridgeBuffers(...).piers` drew as car obstacles: each one's drawn corners from the bed up to the slab's
 * underside. A pier under a deck is solid for the car at its foot only, so it has no lower limit (`below`): the deck over it is not its top.
 */
export function pierProps(piers) {
  return piers.map(({ top, bottom }) => {
    const corners = top.map(([x, , z]) => [x, z]);
    return {
      kind: 'pier', x: corners.reduce((sum, p) => sum + p[0], 0) / corners.length, z: corners.reduce((sum, p) => sum + p[1], 0) / corners.length,
      corners, y0: bottom[0][1], y1: top[0][1], below: Infinity
    };
  });
}

export const bridgeBuffers = (pieces, areas, groundAt, lib = threeLib) => finish(bridgeBufferSteps(pieces, areas, groundAt, lib));

const STRUCTURES = [
  ['bridge-slabs', 'concrete', 0x9b9a94, 0.85],
  ['bridge-parapets', 'stone', 0xa89f8e, 0.8],
  ['bridge-railings', 'steel', 0x3d4349, 0.5]
];

/**
 * The bridges of one tile (or of the whole slice) as a group of at most three meshes (slabs, parapets, railings). Materials
 * `bridge/structure/concrete|stone|steel` (layer detail) from `materials`; `cell` stamps every geometry (null: none). A generator
 * that yields between bounded steps; buildBridgeTile runs it to the end.
 */
export function* bridgeTileSteps(pieces, areas, groundAt, materials, cell, lib = threeLib) {
  startStep();
  const buffers = yield* bridgeBufferSteps(pieces, areas, groundAt, lib);
  const group = new lib.THREE.Group();
  group.name = 'bridges';
  for (const [name, kind, colour, roughness] of STRUCTURES) {
    const material = materials.get(`bridge/structure/${kind}`, 'detail', () => city.createStructureMaterial(colour, roughness));
    const geometry = yield* surfaceGeometrySteps({ ...buffers[kind], uvs: null }, cell, lib);
    if (!geometry) continue;
    const mesh = new lib.THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  group.userData = { props: pierProps(buffers.piers) };
  return group;
}

export const buildBridgeTile = (...args) => finish(bridgeTileSteps(...args));

/** The whole slice's bridges (pieces and deck areas), added to the scene as one group. */
export function buildBridgeStructures(scene, pieces, terrain, areas = []) {
  const group = buildBridgeTile(pieces, areas, (x, z) => heightAt(terrain, x, z), memoCache(), null);
  scene.add(group);
  return group;
}
