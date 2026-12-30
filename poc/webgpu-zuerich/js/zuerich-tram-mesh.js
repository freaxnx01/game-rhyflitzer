// PoC Zürich (#2412): the tram rails of one tile -- laid onto the road surface as the roads stage drew it (#1902's
// ribbon laying, shared), flush with the asphalt: 0.06 m over the ribbon's plane, 2 cm over the paint, so a rail
// crossing a zebra never z-fights with it; cut at the road's edge, never on an overhead deck. A quad whose centre no
// drawn road holds (the track's own right of way, off the street) lies on the ground instead, the same rails. Each rail quad is cut into pieces of at most 4 m first, so every piece is judged on its own and follows the ground. One
// `tram` group per tile with one `tram-rails` mesh on the dark steel tram material. three.js is not installed in node:
// the node tests inject fakes through `lib`.
import { threeLib, nullInNode } from './zuerich-tile-fade.js';
import { TRAM, tramRailStrips } from './zuerich-tram-marks.js';
import { ribbonCellSteps, addBarOnRibbon, ribbonHasTriangleAt, CELL, ROAD_LIFT } from './zuerich-crossing-mesh.js';
import { emptySurface, surfaceGeometrySteps } from './zuerich-surface.js';
import { startStep, spend, spendPair } from './zuerich-step-work.js';

const city = await import('./zuerich-materials.js').catch(nullInNode);

// A quad's centre on the road: the midpoint of its diagonal.
const centreOf = (quad) => [(quad[0][0] + quad[2][0]) / 2, (quad[0][1] + quad[2][1]) / 2];

// The grid cells the quads' boxes reach -- all the triangles a rail can be cut to.
function* railCells(quads) {
  const cells = new Set();
  for (const quad of quads) {
    const xs = quad.map(([x]) => x);
    const zs = quad.map(([, z]) => z);
    for (let i = Math.floor(Math.min(...xs) / CELL); i <= Math.floor(Math.max(...xs) / CELL); i++) {
      for (let j = Math.floor(Math.min(...zs) / CELL); j <= Math.floor(Math.max(...zs) / CELL); j++) cells.add(`${i},${j}`);
    }
    if (spend('cell', 2)) yield;
  }
  return cells;
}

// A rail quad is cut along its length into pieces of at most this: the terrain is a 4 m grid, so a long quad over open
// ground would bury itself in a bump or float over a dip, and a piece is either over the drawn road or it is not --
// not a long quad that grazes a road with one corner and is dropped or laid whole on that account.
const PIECE_LENGTH = 4;
const RAIL_VERTICES = 4;

const lerpPoint = ([ax, az], [bx, bz], t) => [ax + (bx - ax) * t, az + (bz - az) * t];

// The quad (corners c0 c1 c2 c3: c0 -> c3 and c1 -> c2 are its two edges along the way) as consecutive pieces of at
// most PIECE_LENGTH, wound the same way.
function cutQuad([c0, c1, c2, c3]) {
  const count = Math.max(1, Math.ceil(Math.hypot(c3[0] - c0[0], c3[1] - c0[1]) / PIECE_LENGTH));
  return Array.from({ length: count }, (_, k) => [
    lerpPoint(c0, c3, k / count), lerpPoint(c1, c2, k / count), lerpPoint(c1, c2, (k + 1) / count), lerpPoint(c0, c3, (k + 1) / count)
  ]);
}

// Without a ribbon to lie on (open ground beside the drawn road, or a tile built without its roads stage): one rail
// piece as one quad (two triangles), its four corners on the ground plus the ribbon's lift and the tram's, wound as
// tramRailStrips winds them: facing up. Returns the vertices added.
function addRail(out, corners, groundAt) {
  const base = out.positions.length / 3;
  for (const [x, z] of corners) out.positions.push(x, groundAt(x, z) + ROAD_LIFT + TRAM.lift, z);
  out.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  return RAIL_VERTICES;
}

// Where a piece's ends and middle are not all on the same side of the drawn road's edge -- the track leaving or
// entering the street -- the piece is halved lengthwise, down to MIN_PIECE: the road's part lies on the ribbon, the rest
// on the ground, with a gap of at most MIN_PIECE where the two meet, not of a whole piece.
const MIN_PIECE = 0.5;

const halves = ([c0, c1, c2, c3]) => {
  const [a, b] = [lerpPoint(c0, c3, 0.5), lerpPoint(c1, c2, 0.5)];
  return [[c0, c1, b, a], [a, b, c2, c3]];
};

const endsOf = ([c0, c1, c2, c3]) => [lerpPoint(c0, c1, 0.5), lerpPoint(c3, c2, 0.5)];

// One piece on the ribbon (addBarOnRibbon), or -- where no ribbon triangle holds its centre and the ribbon laid none of
// it -- on the ground. A drawn surface holds the piece -- the street under a deck included: its hidden pieces stay out;
// the ground lay is only for a way beside the drawn road. Returns the vertices added.
function layOnRibbon(out, quad, ribbon, cells, groundAt) {
  const [mx, mz] = centreOf(quad);
  const held = [centreOf(quad), ...endsOf(quad)].map(([x, z]) => ribbonHasTriangleAt(ribbon, cells, x, z));
  const length = Math.hypot(quad[3][0] - quad[0][0], quad[3][1] - quad[0][1]);
  if (length > MIN_PIECE && held.some((on) => on !== held[0])) {
    return halves(quad).reduce((sum, half) => sum + layOnRibbon(out, half, ribbon, cells, groundAt), 0);
  }
  const onGround = (x, z) => groundAt(x, z) + ROAD_LIFT;
  const laid = addBarOnRibbon(out, quad, ribbon, cells, onGround(mx, mz), onGround, TRAM.lift);
  if (laid === 0 && !held[0]) return addRail(out, quad, groundAt);
  return laid;
}

/**
 * The tram rails of one tile as a Group named `tram`: one `tram-rails` mesh on the dark steel tram material, set into
 * the road surface as drawn (#1902's laying, shared). `pieces` the tile's part of each tram way (view.tram.inBox,
 * data/tram.json TRM1): tramRailStrips turns each into two rails per segment, a quad of four corners, cut into pieces of at most PIECE_LENGTH. A quad over
 * drawn road lies TRAM.lift over the ribbon's plane, cut at the road's edge, never on an overhead deck -- where the
 * ribbon hides it (the street under a deck) the quad is left out, and only a quad whose centre no ribbon triangle
 * holds lies on `groundAt` (the ground the roads stage hands its ribbon) plus the ribbon's lift and the tram's --
 * without a ribbon (a tile built without its roads stage) every quad lies there. `cell` stamps the geometry for the
 * tile fade. Null where no rail is left. A generator that yields between bounded steps and returns the group.
 */
export function* tramTileSteps(pieces, groundAt, materials, cell, lib = threeLib, ribbon = null) {
  startStep();
  const perPiece = [];
  for (const pts of pieces || []) {
    const rails = tramRailStrips(pts).flatMap(cutQuad);
    // the rails: the way's points offset along their normals, twice, and cut into pieces
    if (spendPair('point', (pts ?? []).length, 'cell', rails.length)) yield;
    if (rails.length > 0) perPiece.push(rails);
  }
  if (perPiece.length === 0) return null;
  const cells = ribbon ? yield* ribbonCellSteps(ribbon, yield* railCells(perPiece.flat())) : null;
  const surface = emptySurface();
  const onGround = (x, z) => groundAt(x, z) + ROAD_LIFT;
  for (const rails of perPiece) {
    for (const quad of rails) {   // #2845: charged per quad, a tram way of a tile is some thousand of them
      const added = ribbon ? layOnRibbon(surface, quad, ribbon, cells, groundAt) : addRail(surface, quad, groundAt);
      if (spendPair('vertex', added, 'bar', 1)) yield;
    }
  }
  const geometry = yield* surfaceGeometrySteps(surface, cell, lib);
  if (!geometry) return null;   // every rail was clipped away
  const group = new lib.THREE.Group();
  group.name = 'tram';
  const mesh = new lib.THREE.Mesh(geometry, materials.get('tram', 'detail', () => city.createTramRailMaterial()));
  mesh.name = 'tram-rails';
  mesh.receiveShadow = true;
  mesh.castShadow = false;   // flat rails take the shadows, they do not cast any
  group.add(mesh);
  return group;
}
