// PoC Zürich (#1902): the zebra crossings of one tile -- white stripes over the road ribbon, on the same ground it
// lies on (a cutting's floor, a tunnel's apron), one `crossings` group per tile on the shared road marking material.
// The geometry is plain positions/indices; three.js is not installed in node: the node tests inject fakes through
// `lib`.
import { threeLib, nullInNode } from './zuerich-tile-fade.js';
import { crossingStripes } from './zuerich-crossing-marks.js';
import { emptySurface, surfaceGeometrySteps } from './zuerich-surface.js';
import { startStep, spend } from './zuerich-step-work.js';

const city = await import('./zuerich-materials.js').catch(nullInNode);

const ROAD_LIFT = 0.06;   // ROAD_LIFT in zuerich-roads.js: how high the ribbon lies over its ground

/** How high the stripes lie over the ribbon, so no z-fighting shows where they meet it. */
export const MARK_LIFT = 0.04;

const STRIPE_VERTICES = 4;

// One stripe as one quad (two triangles), its four corners at the ground they sample plus the two lifts, wound as
// crossingStripes winds them: facing up.
function addStripe(out, corners, groundAt) {
  const base = out.positions.length / 3;
  for (const [x, z] of corners) out.positions.push(x, groundAt(x, z) + ROAD_LIFT + MARK_LIFT, z);
  out.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

/**
 * The zebra crossings of one tile as a Group named `crossings`: one `crossing-stripes` mesh (one quad per stripe,
 * heights sampled per corner) on the shared road marking material, 0.04 m over the road ribbon on the same
 * `groundAt` the roads stage hands its ribbon (#1989: in a street cutting the stripes lie on the cutting floor;
 * #1940: in front of a portal on its apron). `cell` stamps the geometry for the tile fade. Null where no crossing
 * centre lies in the box. A generator that yields between bounded steps and returns the group.
 */
export function* crossingTileSteps(index, box, groundAt, materials, cell, lib = threeLib) {
  startStep();
  const crossings = index.inBox(box);
  if (crossings.length === 0) return null;
  const surface = emptySurface();
  for (const [x, z, deg, width] of crossings) {
    for (const corners of crossingStripes({ x, z, deg, width })) {
      addStripe(surface, corners, groundAt);
      if (spend('vertex', STRIPE_VERTICES)) yield;
    }
  }
  const geometry = yield* surfaceGeometrySteps(surface, cell, lib);
  if (!geometry) return null;   // a crossing too narrow for a single stripe
  const group = new lib.THREE.Group();
  group.name = 'crossings';
  const mesh = new lib.THREE.Mesh(geometry, materials.get('roadMarking', 'detail', () => city.createRoadMarkingMaterial()));
  mesh.name = 'crossing-stripes';
  mesh.receiveShadow = true;
  mesh.castShadow = false;   // flat markings take the shadows, they do not cast any
  group.add(mesh);
  return group;
}
