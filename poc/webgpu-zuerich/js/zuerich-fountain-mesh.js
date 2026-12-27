// #1720: the `fountains` mesh of one tile -- the stone (trough, column, figure and wall shapes, vertex-coloured) and its
// `fountain-water` mesh (the still water, where any fountain has it), standing level on the ground at each
// fountain's own centre. At most two meshes; a tile without fountains adds nothing. three.js is not installed in
// node: the node tests inject fakes through the trailing `lib`.
import { threeLib, nullInNode } from './zuerich-tile-fade.js';
import { emptySurface, appendSurface, surfaceGeometrySteps } from './zuerich-surface.js';
import { fountainShape } from './zuerich-fountains.js';
import { spend, startStep } from './zuerich-step-work.js';

const city = await import('./zuerich-materials.js').catch(nullInNode);

// A fountain's own shape (zuerich-fountains.js) is already triangulated and non-indexed; a trivial identity index
// lets it ride the shared surfaceGeometrySteps builder (position copy, normals, tile cell) like every other mesh.
function partFrom(positions) {
  return { positions: Array.from(positions), indices: Array.from({ length: positions.length / 3 }, (_, i) => i), uvs: null };
}

function liftY(positions, ground) {
  for (let i = 1; i < positions.length; i += 3) positions[i] += ground;
  return positions;
}

/**
 * The `fountains` (stone) and `fountain-water` meshes of one tile's `rows` (its `fountains` tile key, Task 3's
 * placed rows), or `{ stone: null, water: null, info: null }` without any. Each fountain's shape stands on
 * `groundAt(x, z)` (the fountain's own centre) -- a deck, a sidewalk or square slab, or the bare terrain, whichever
 * the tile's own ground reaches there. `info` is `{ count, byKind: [trough, column, figure, wall], water }`. A generator
 * (#1551 Task 20b): yields between bounded steps.
 */
export function* fountainTileSteps(rows, groundAt, materials, cell, lib = threeLib) {
  if (!rows || rows.length === 0) return { stone: null, water: null, info: null };
  startStep();
  const stoneSurface = emptySurface();
  const stoneColours = [];
  const waterSurface = emptySurface();
  const byKind = [0, 0, 0, 0];
  let waterCount = 0;

  for (const row of rows) {
    const [x, z, , kind] = row;
    const ground = groundAt(x, z);
    const shape = fountainShape(row);
    appendSurface(stoneSurface, partFrom(liftY(shape.stone.positions, ground)));
    for (const value of shape.stone.colours) stoneColours.push(value);
    byKind[kind]++;
    let waterVertices = 0;
    if (shape.water.positions.length > 0) {
      appendSurface(waterSurface, partFrom(liftY(shape.water.positions, ground)));
      waterCount++;
      waterVertices = shape.water.positions.length / 3;
    }
    if (spend('vertex', shape.stone.positions.length / 3 + waterVertices)) yield;
  }

  const stoneMaterial = materials.get('fountainStone', 'detail', () => city.createFountainStoneMaterial());
  const stoneGeometry = yield* surfaceGeometrySteps(stoneSurface, cell, lib, { color: [new Float32Array(stoneColours), 3] });
  const stone = stoneGeometry ? new lib.THREE.Mesh(stoneGeometry, stoneMaterial) : null;
  if (stone) {
    stone.name = 'fountains';
    stone.castShadow = true;
    stone.receiveShadow = true;
  }

  let water = null;
  if (waterCount > 0) {
    const waterMaterial = materials.get('fountainWater', 'detail', () => city.createFountainWaterMaterial());
    const waterGeometry = yield* surfaceGeometrySteps(waterSurface, cell, lib);
    water = waterGeometry ? new lib.THREE.Mesh(waterGeometry, waterMaterial) : null;
    if (water) {
      water.name = 'fountain-water';
      water.castShadow = false;
      water.receiveShadow = true;
    }
  }

  return { stone, water, info: { count: rows.length, byKind, water: waterCount } };
}

export const buildFountainTile = (...args) => {
  const steps = fountainTileSteps(...args);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
};
