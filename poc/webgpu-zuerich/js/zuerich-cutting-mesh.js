// PoC Zürich (#1989): what a street cutting looks like -- the paved floor of the corridor the terrain is cut out of (the road
// ribbon lies over it, as it lies over a portal's apron) and the concrete retaining wall with its coping standing on the wall
// line. Built per tile from the baked cuttings (zuerich-cuttings.js): a sample step belongs to the tile its midpoint falls in,
// so a cutting that crosses a tile edge is drawn once over the two of them.
// The geometry is plain positions/indices; three.js is not installed in node: the node tests inject fakes through `lib`.
import { threeLib, nullInNode } from './zuerich-tile-fade.js';
import { CUTTING, cuttingStep } from './zuerich-cuttings.js';
import { surfaceGeometrySteps, finish } from './zuerich-surface.js';
import { startStep, spend } from './zuerich-step-work.js';

const city = await import('./zuerich-materials.js').catch(nullInNode);

/** m a wall reaches under the floor, so no gap shows where the paving meets it (TUBE.skirt does the same at a portal). */
export const SKIRT = 0.3;

const newPart = () => ({ positions: [], indices: [] });

// A quad as two triangles; it faces the side its corners are wound counter-clockwise from.
function addQuad(out, a, b, c, d) {
  const base = out.positions.length / 3;
  for (const corner of [a, b, c, d]) out.positions.push(corner[0], corner[1], corner[2]);
  out.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

// The point of a step at end 0 or 1 and lateral offset `lat`, at height y.
const at = (step, end, lat, y) => [(end === 0 ? step.ax : step.bx) + step.nx * lat, y,
  (end === 0 ? step.az : step.bz) + step.nz * lat];

// A quad reversed, so it faces the other way.
const turned = ([a, b, c, d]) => [a, d, c, b];

/**
 * A horizontal quad of the step, from lateral offset `from` to `to` at the two ends' heights, facing up. The corners run
 * inner-A, outer-A, outer-B, inner-B, which winds counter-clockwise seen from above only while the wall is on the `+1` side:
 * the lateral direction turns the other way round on the other side, so there the quad is turned.
 */
function addFlat(out, step, from, to, [ya, yb]) {
  const corners = [at(step, 0, from, ya), at(step, 0, to, ya), at(step, 1, to, yb), at(step, 1, from, yb)];
  addQuad(out, ...(step.cutting.side > 0 ? corners : turned(corners)));
}

/** An upright quad on the wall line, from the heights `feet` up to `tops`, facing the road. */
function addWall(out, step, feet, tops) {
  const corners = [at(step, 0, wallLat(step), feet[0]), at(step, 1, wallLat(step), feet[1]),
    at(step, 1, wallLat(step), tops[1]), at(step, 0, wallLat(step), tops[0])];
  addQuad(out, ...(step.cutting.side > 0 ? turned(corners) : corners));
}

const wallLat = (step) => step.cutting.hw + CUTTING.kerb;

// The floor of the corridor (from the far carriageway edge out to the wall line) and, where the wall is worth drawing, the wall
// itself from under the floor up to its coping, plus the coping's top face behind it.
function addStep(parts, step) {
  const { cutting } = step;
  addFlat(parts.floor, step, -cutting.hw, wallLat(step), [step.floorA, step.floorB]);
  if (step.wall < CUTTING.minWall) return;
  const tops = [step.topA + CUTTING.coping, step.topB + CUTTING.coping];
  addWall(parts.walls, step, [step.floorA - SKIRT, step.floorB - SKIRT], tops);
  addFlat(parts.walls, step, wallLat(step), wallLat(step) + CUTTING.copingDepth, tops);
}

const PARTS = Object.freeze([
  { name: 'cutting-floor', part: 'floor', material: (materials) => materials.get('roadSurface', 'detail', () => city.createRoadSurfaceMaterial()) },
  { name: 'cutting-walls', part: 'walls', casts: true,
    material: (materials) => materials.get('tunnel/concrete', 'detail', () => city.createPortalConcreteMaterial()) }
]);

// vertices one step adds: four for the floor quad, eight for the wall and its coping
const STEP_VERTICES = 12;

/**
 * The street cuttings of one tile as a Group named `cuttings`: `cutting-floor` on the road surface material the roads stage
 * uses and `cutting-walls` on the portals' concrete (#1940), casting and receiving shadows. `cell` stamps every geometry for
 * the tile fade. Null where no sample step of any cutting has its midpoint in the box. A generator that yields between bounded
 * steps and returns the group.
 */
export function* cuttingTileSteps(index, box, materials, cell, lib = threeLib) {
  startStep();
  const steps = index.inBox(box);
  if (steps.length === 0) return null;
  const parts = { floor: newPart(), walls: newPart() };
  for (const { cutting, k } of steps) {
    addStep(parts, cuttingStep(cutting, k));
    if (spend('vertex', STEP_VERTICES)) yield;
  }
  const group = new lib.THREE.Group();
  group.name = 'cuttings';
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

export const buildCuttingTile = (...args) => finish(cuttingTileSteps(...args));
