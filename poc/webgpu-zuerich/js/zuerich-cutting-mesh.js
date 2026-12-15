// PoC Zürich (#1989): what a street cutting looks like -- the paved corridor floor between the carriageway and the wall
// on the road surface material (the road ribbon at +0.06 lies over it, as on #1940's apron), and the concrete retaining
// wall on the wall line, from under the floor up over the top, with a coping lying behind it -- the material and the
// exact terrain cut of the tunnel portals (#1940, zuerich-portals.js, zuerich-clip.js). Built per tile from the cutting
// index (zuerich-cuttings.js): a step belongs to every tile whose box holds its midpoint, so two adjacent tiles draw
// every wall exactly once between them. three.js is not installed in node: the node tests inject fakes through `lib`.
import { threeLib, nullInNode } from './zuerich-tile-fade.js';
import { offsetPolyline } from '../../../world.js';
import { surfaceGeometrySteps } from './zuerich-surface.js';
import { startStep, spend } from './zuerich-step-work.js';
import { CUTTING, wallPolyline } from './zuerich-cuttings.js';

const city = await import('./zuerich-materials.js').catch(nullInNode);

const SKIRT = 0.3;   // m a wall reaches under the floor, so no gap shows where the floor meets it

const at = (p, y) => [p[0], y, p[1]];

// A quad as two triangles; its corners face the side they are wound for.
function addQuad(out, a, b, c, d) {
  const base = out.positions.length / 3;
  for (const corner of [a, b, c, d]) out.positions.push(corner[0], corner[1], corner[2]);
  out.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

// A quad wound to face up: the corners as the +1 side walks them, reversed on the -1 side (its lat runs the other way).
const addUpQuad = (out, side, corners) => addQuad(out, ...(side < 0 ? [...corners].reverse() : corners));

/**
 * The cuttings of one tile as a Group named `cuttings` -- the meshes `cutting-floor` (roadSurface material) and
 * `cutting-walls` (`tunnel/concrete`, casting and receiving shadows) -- or null where no step of any cutting has its
 * midpoint in the box. A generator that yields between steps once zuerich-step-work.js says a step is full.
 */
export function* cuttingTileSteps(index, box, materials, cell, lib = threeLib) {
  startStep();
  const steps = index.inBox(box);
  if (steps.length === 0) return null;
  const floor = { positions: [], indices: [] };
  const walls = { positions: [], indices: [] };
  const byCutting = new Map();
  for (const step of steps) {
    if (!byCutting.has(step.cutting)) byCutting.set(step.cutting, []);
    byCutting.get(step.cutting).push(step.k);
  }
  for (const [cutting, ks] of byCutting) {
    const centre = cutting.pts.map(([x, z]) => [x, z]);
    const wall = wallPolyline(cutting);                                          // on the wall line, lat hw + kerb
    const far = offsetPolyline(centre, -cutting.side * cutting.hw);              // the far carriageway edge, lat -hw
    const back = offsetPolyline(centre, cutting.side * (cutting.hw + CUTTING.kerb + CUTTING.copingDepth));   // behind the coping
    for (const k of ks) {
      const [floorA, floorB] = [cutting.pts[k][2], cutting.pts[k + 1][2]];
      const [topA, topB] = [cutting.pts[k][3], cutting.pts[k + 1][3]];
      // the corridor floor, flat across from the far carriageway edge to the wall line
      addUpQuad(floor, cutting.side, [at(far[k], floorA), at(wall[k], floorA), at(wall[k + 1], floorB), at(far[k + 1], floorB)]);
      let spent = 4;
      if (Math.max(topA - floorA, topB - floorB) >= CUTTING.minWall) {
        // the wall on the wall line, from under the floor up over the top, facing the road (the walk direction by side)
        const [a, b] = cutting.side > 0 ? [k, k + 1] : [k + 1, k];
        addQuad(walls,
          at(wall[b], cutting.pts[b][2] - SKIRT), at(wall[a], cutting.pts[a][2] - SKIRT),
          at(wall[a], cutting.pts[a][3] + CUTTING.coping), at(wall[b], cutting.pts[b][3] + CUTTING.coping));
        // the coping's top face, CUTTING.copingDepth deep behind the wall
        addUpQuad(walls, cutting.side, [at(wall[k], topA + CUTTING.coping), at(back[k], topA + CUTTING.coping),
          at(back[k + 1], topB + CUTTING.coping), at(wall[k + 1], topB + CUTTING.coping)]);
        spent += 8;
      }
      if (spend('vertex', spent)) yield;
    }
  }
  const group = new lib.THREE.Group();
  group.name = 'cuttings';
  const floorGeometry = yield* surfaceGeometrySteps(floor, cell, lib);
  if (floorGeometry) {
    const mesh = new lib.THREE.Mesh(floorGeometry, materials.get('roadSurface', 'detail', () => city.createRoadSurfaceMaterial()));
    mesh.name = 'cutting-floor';
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  const wallGeometry = yield* surfaceGeometrySteps(walls, cell, lib);
  if (wallGeometry) {
    const mesh = new lib.THREE.Mesh(wallGeometry, materials.get('tunnel/concrete', 'detail', () => city.createPortalConcreteMaterial()));
    mesh.name = 'cutting-walls';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}