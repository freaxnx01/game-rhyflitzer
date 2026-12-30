// PoC Zürich (#2853): the `open-roofs` mesh of one tile -- every free-standing roof homed on it (data/open-roofs.json: the
// Bellevue rotunda, tram shelters, petrol station canopies, platform and bicycle roofs) merged into one geometry with one
// shared material, whatever their number: the frame rate hangs on the number of meshes (#2845). A tile without roofs adds
// nothing. three.js is not installed in node: the node tests inject fakes through the trailing `lib`.
import { threeLib, nullInNode } from './zuerich-tile-fade.js';
import { emptySurface, appendSurface, surfaceGeometrySteps } from './zuerich-surface.js';
import { roofShape } from './zuerich-open-roof-shape.js';
import { spendPair, startStep } from './zuerich-step-work.js';

const look = await import('./zuerich-open-roof-material.js').catch(nullInNode);

const triangulateWith = (lib) => {
  const { Vector2, ShapeUtils } = lib.THREE;
  const toVec2 = (ring) => ring.map(([x, z]) => new Vector2(x, z));
  return (contour, holes) => ShapeUtils.triangulateShape(toVec2(contour), holes.map(toVec2));
};

/**
 * The roofs of one tile as `{ mesh, props, info }`, or null without any. `rows` are the tile's rows of data/open-roofs.json,
 * `groundAt(x, z)` the ground a roof stands on (a square's slab, a sidewalk, the terrain). `mesh` casts and receives shadow;
 * `props` are the posts as car obstacles (zuerich-props.js) -- the slabs are none; `info` is `{ count, posts, vertices }`.
 * A generator: yields between bounded steps (zuerich-step-work.js).
 */
export function* openRoofTileSteps(rows, groundAt, materials, cell, lib = threeLib) {
  if (!rows || rows.length === 0) return null;
  startStep();
  const triangulate = triangulateWith(lib);
  const surface = emptySurface();
  const colours = [];
  const glow = [];
  const props = [];
  for (const row of rows) {
    const shape = roofShape(row, groundAt, triangulate);
    appendSurface(surface, shape);
    for (let k = 0; k < shape.colours.length; k++) colours.push(shape.colours[k]);
    for (let k = 0; k < shape.glow.length; k++) glow.push(shape.glow[k]);
    props.push(...shape.props);
    if (spendPair('vertex', shape.glow.length, 'sample', row.r.length / 2 + (row.p?.length ?? 0) / 2)) yield;
  }
  const geometry = yield* surfaceGeometrySteps(surface, cell, lib, { color: [new Float32Array(colours), 3], glow: [new Float32Array(glow), 1] });
  const mesh = new lib.THREE.Mesh(geometry, materials.get('openRoof', 'detail', () => look.createOpenRoofMaterial()));
  mesh.name = 'open-roofs';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return { mesh, props, info: { count: rows.length, posts: props.length, vertices: glow.length } };
}
