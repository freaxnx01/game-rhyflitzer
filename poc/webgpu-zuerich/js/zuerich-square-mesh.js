// #1719: the paving surface and kerb band of a tile's squares and pedestrian areas, as one merged mesh (one draw
// call). three.js is not installed in node: the node tests inject fakes through `triangulate`/`lib`.
import { threeLib, nullInNode } from './zuerich-tile-fade.js';
import { appendPiece, squareColour, latticeColumns, kerbBandSteps, drivableNear } from './zuerich-squares.js';
import { surfaceGeometrySteps } from './zuerich-surface.js';
import { spend, spendPair, startStep } from './zuerich-step-work.js';

const city = await import('./zuerich-materials.js').catch(nullInNode);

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

function ringArea(ring) {
  let twice = 0;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    twice += ax * bz - bx * az;
  }
  return Math.abs(twice) / 2;
}

function squareArea(square) {
  return ringArea(square.ring) - square.holes.reduce((sum, hole) => sum + ringArea(hole), 0);
}

/**
 * The `squares` mesh of one tile, or `null` without any squares: the paving surface and kerb band of every square in
 * `squares` (zuerich-squares.js), merged into one surface, one draw call, named `squares`; lit but never casting a
 * shadow (flush paving, not a raised obstacle). `roads` (the tile's own road records) build the kerb's drivable-edge
 * test (`drivableNear`); `box` (the tile box) keeps the kerb off the edges a tile clip made. `mesh.userData.squares = { count, area }` (area in m², the paving minus its holes, rounded
 * to 0.1 m²). A generator (#1551 Task 20b): yields between bounded steps.
 */
export function* squareTileSteps(squares, groundAt, roads, materials, cell, lib = threeLib, box = null) {
  if (!squares || squares.length === 0) return null;
  startStep();
  const surface = { positions: [], indices: [], uvs: [], colors: [] };
  const triangulate = triangulateWithThree(lib);
  const nearDrivable = drivableNear(roads ?? []);
  let area = 0;
  for (const square of squares) {
    // PR#2675: charged per lattice piece by the ground samples it takes, so a big square is laid over several steps
    const colour = squareColour(square.tone);
    for (const { pieces, edges } of latticeColumns(square)) {
      if (spend('edge', edges)) yield;
      for (const piece of pieces) {
        if (spendPair('sample', appendPiece(surface, piece, colour, groundAt, triangulate), 'paving', 1)) yield;
      }
    }
    const kerb = yield* kerbBandSteps(square, groundAt, nearDrivable, box);
    appendColoured(surface, kerb);
    area += squareArea(square);
    if (spend('vertex', kerb.positions.length / 3 + square.ring.length)) yield;
  }
  if (surface.indices.length === 0) return null;
  const material = materials.get('squareSurface', 'detail', () => city.createSquareSurfaceMaterial());
  const geometry = yield* surfaceGeometrySteps(surface, cell, lib, { color: [new Float32Array(surface.colors), 3] });
  if (!geometry) return null;
  const mesh = new lib.THREE.Mesh(geometry, material);
  mesh.name = 'squares';
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.userData.squares = { count: squares.length, area: Math.round(area * 10) / 10 };
  return mesh;
}

export const buildSquareTile = (...args) => {
  const steps = squareTileSteps(...args);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
};
