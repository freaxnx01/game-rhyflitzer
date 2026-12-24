// #1551 Task 16: the meshes of one loaded tile -- terrain, roads and lamps, rail, bridges -- as one group, built in stages (a
// generator that yields after each, so the streamer can spread a tile over frames), and the coarse ground of every tile. Every
// geometry carries the tile's cell (the fade reads it); every material comes from the shared cache (zuerich-material-cache.js).
// three.js is not installed in node: the node tests inject fakes through the trailing `lib`.
import { threeLib, nullInNode } from './zuerich-tile-fade.js';
import { bridgesFromPieces } from './zuerich-bridges.js';
import { withSkirts } from './zuerich-terrain.js';
import { coarseSurface } from './zuerich-terrain-field.js';
import { parseZth } from './zuerich-zth.js';
import { tileBox, tileCell, tileId } from './zuerich-tile-grid.js';
import { terrainTileSteps, groundMesh, indexRings, colourAt, createTerrainMaterial, FOREST_FLOOR, GRASS, PAVEMENT } from './zuerich-ground.js';
import { makeGroundTexture } from './zuerich-ground-texture.js';
import { roadTileSteps } from './zuerich-roads.js';
import { railTileSteps } from './zuerich-rail-mesh.js';
import { bridgeTileSteps } from './zuerich-bridge-mesh.js';
import { tunnelTileSteps } from './zuerich-tunnel-mesh.js';
import { cuttingTileSteps } from './zuerich-cutting-mesh.js';
import { crossingTileSteps } from './zuerich-crossing-mesh.js';
import { bikeLaneTileSteps, CROSSING_CLEAR } from './zuerich-bike-lane-mesh.js';
import { tramTileSteps } from './zuerich-tram-mesh.js';
import { treeTileSteps } from './zuerich-trees.js';

const city = await import('./zuerich-materials.js').catch(nullInNode);

export const DETAIL_STAGES = Object.freeze(['terrain', 'roads', 'markings', 'rail', 'bridges', 'tunnels', 'cuttings', 'trees']);

// The coarse ground's skirts: deep enough for the 20 m surface against its neighbours' 4 m one (the tiles' own skirts measure
// 3-7 m on the fixture), and out of sight under the ground next to it.
const COARSE_SKIRT = 10;
// A coarse tile turns this far towards the pavement grey at BUILT_UP buildings and more, so the far city reads as built-up.
const BUILT_UP = 400;
const BUILT_UP_TINT = 0.7;

/**
 * What the terrain is cut along and lifted by: the tunnels' shapes followed by the cuttings' corridors (#1940, #1989), and the
 * cuttings' lift of the grid points behind a wall. The common answer is one of the two lists itself: the terrain asks per
 * triangle, tens of thousands of times a tile, and nearly all of them lie nowhere near either.
 */
export const cutOf = (view) => ({
  shapesAt(x, z) {
    const tubes = view.tunnels.shapesAt(x, z);
    const walls = view.cuttings.shapesAt(x, z);
    if (walls.length === 0) return tubes;
    if (tubes.length === 0) return walls;
    return [...tubes, ...walls];
  },
  liftAt: view.cuttings.liftAt,
  seatAt: view.cuttings.seatAt
});

// The tile's bridges (its own pieces and deck areas, baked), made once and shared by the roads and the bridges stage.
const bridgesOf = (context) => {
  context.bridges ??= bridgesFromPieces(context.tile.data.bridges, context.view.heightAt);
  return context.bridges;
};

// The ground the road ribbon and its markings lie on (#1940, #1989): the tunnel floor and its apron, the cutting
// floor, else the terrain -- made once and shared by the roads and the markings stage.
const roadGroundOf = (context) => {
  const { view } = context;
  context.roadGroundAt ??= (x, z) =>
    view.tunnels.roadFloorAt(x, z, view.cuttings.groundAt(x, z, view.heightAt) ?? view.heightAt(x, z));
  return context.roadGroundAt;
};

/**
 * What each stage adds to the tile's group: generators that yield between bounded steps (each well under the streamer's few
 * milliseconds per frame).
 */
export const STAGES = {
  // #1590: the ground opens over a tunnel tube and in front of its mouth, so the tube itself is what one sees there; #1940: it is
  // cut exactly along the tube footprints and the portals' cuttings
  *terrain({ tile, view, materials, lib, group }) {
    group.add(yield* terrainTileSteps(tile, materials, cutOf(view), lib));
  },
  // #1940: in the cutting in front of a hill portal the road and its lamps lie on the tunnel floor, not on the hill face the OSM
  // way runs up because the tunnel part of it was dropped
  *roads(context) {
    const { tile, view, materials, lib, group } = context;
    const bridges = bridgesOf(context);
    yield;
    // #1989: in a street cutting the ribbon and its lamps lie level on the cutting floor, so its edges no longer climb the bank;
    // a portal's own cutting still wins over it (roadFloorAt gives the ground it is handed back where no portal governs)
    // #2057: the lamps are placed against the view's roadsNear, so a spot beside this tile's road does not land on the
    // neighbour's ribbon at a tile edge (the tile's own cut roads cannot see it)
    const nearRoads = (x, z) => view.roadsNear(x, z, 12);
    const { surface, lamps, spots, ribbon } = yield* roadTileSteps(tile.data.roads, roadGroundOf(context), bridges, materials, tile.cell, lib, nearRoads);
    for (const part of [surface, lamps]) if (part) group.add(part);
    context.lampSpots = spots;
    context.ribbon = ribbon;
  },
  // #1902: the zebra crossings whose node lies in the tile -- stripes 0.04 m over the ribbon the roads stage drew (on a deck
  // where it runs over the bank), on the same ground where no ribbon lies. #2378: the Velostreifen lines of the tile's
  // cycle-marked roads, laid the same way, after the crossings -- their dash filter asks only the crossings near the
  // tile (inBox, as the crossings stage), the box grown by the clear distance a zebra replaces dashes from, so one just
  // past the edge still does. #2412: the tile's part of each tram way, laid the same way, after the bike lane
  *markings(context) {
    const { tile, view, materials, lib, group } = context;
    const crossings = yield* crossingTileSteps(view.crossings, tile.box, roadGroundOf(context), materials, tile.cell, lib, context.ribbon);
    if (crossings) group.add(crossings);
    const box = tile.box;
    const nearBox = { x0: box.x0 - CROSSING_CLEAR, x1: box.x1 + CROSSING_CLEAR, z0: box.z0 - CROSSING_CLEAR, z1: box.z1 + CROSSING_CLEAR };
    const bikeLane = yield* bikeLaneTileSteps(tile.data.roads, view.crossings.inBox(nearBox), roadGroundOf(context), materials, tile.cell, lib, context.ribbon);
    if (bikeLane) group.add(bikeLane);
    const tram = yield* tramTileSteps(view.tram.inBox(tile.box), roadGroundOf(context), materials, tile.cell, lib, context.ribbon);
    if (tram) group.add(tram);
  },
  *rail(context) {
    const { tile, view, materials, lib, group } = context;
    const rail = yield* railTileSteps(tile.data.rail, view, materials, tile.cell, tile.box, lib);
    group.add(rail);
    context.rail = rail.userData;
  },
  *bridges(context) {
    const { tile, view, materials, lib, group } = context;
    const { pieces, areas } = bridgesOf(context);
    yield;
    group.add(yield* bridgeTileSteps(pieces, areas, view.heightAt, materials, tile.cell, lib));
  },
  // #1590: the frame's tunnels, clipped to the tile -- the tube the car drives through and the head walls at its portals
  *tunnels({ tile, view, materials, lib, group }) {
    group.add(yield* tunnelTileSteps(view.tunnels, tile.box, view.heightAt, materials, tile.cell, lib));
  },
  // #1989: the paved floor of a street cutting's corridor and the concrete retaining wall standing on its wall line
  *cuttings({ tile, view, materials, lib, group }) {
    const cuttings = yield* cuttingTileSteps(view.cuttings, tile.box, materials, tile.cell, lib);
    if (cuttings) group.add(cuttings);
  },
  *trees({ tile, view, materials, lib, group }) {
    group.add(yield* treeTileSteps(tile, view, materials, lib));
  }
};

function meshesOf(object) {
  const own = object.geometry ? [object] : [];
  return [...own, ...(object.children || []).flatMap(meshesOf)];
}

// #2445: the materials whose meshes take the tile's aerial colour -- the terrain and every road surface, which the
// apron of a tunnel portal and the floor of a street cutting draw on too. The tube's own floor is a road surface in
// look but its own material (the photo there shows the ground above the tube), and everything else stays off it.
function groundMaterials(materials) {
  return new Set([
    materials.get('terrain', 'detail', createTerrainMaterial),
    materials.get('roadSurface', 'detail', () => city.createRoadSurfaceMaterial())
  ]);
}

/**
 * #2445: the tile's baked colour map becomes one texture, and every mesh on the shared ground materials carries it
 * in `userData.groundColour` for the materials' per-object swap (zuerich-materials.js). The record hands the bitmap
 * over here -- the texture owns it now, and `disposeTile` closes it with the tile. A tile without a map (the bake
 * left none, or the request failed) gets no texture: its meshes keep the placeholder's weight-0 today-look.
 */
function groundOf(tile, group, materials, lib) {
  const bitmap = tile.ground ?? null;
  if (!bitmap) return null;
  const texture = makeGroundTexture(bitmap, lib);
  const on = groundMaterials(materials);
  for (const mesh of meshesOf(group)) {
    if (on.has(mesh.material)) mesh.userData.groundColour = texture;
  }
  tile.ground = null;
  group.userData.ground = { texture, bitmap };
  return texture;
}

// verts: every vertex of the tile's geometries; draws: one per mesh, but the rail's chunks count as the rail says (each chunk is
// drawn in its near or its far version, never both).
function tileStats(group, railGroup, rail) {
  const meshes = meshesOf(group);
  const verts = meshes.reduce((sum, mesh) => sum + mesh.geometry.getAttribute('position').count, 0);
  const railMeshes = railGroup ? meshesOf(railGroup).length : 0;
  return { verts, draws: meshes.length - railMeshes + (rail?.stats.draws ?? 0) };
}

/**
 * The tile's meshes as one THREE.Group, built stage by stage: a generator that yields (undefined) between the bounded steps inside
 * a stage, yields the stage's name when one of `stages` (DETAIL_STAGES by default) is done, and returns the group. `tile` is a TileRecord (zuerich-tiled-world.js), `view` the WorldView (heightAt), `materials`
 * the shared cache. group.userData = { id, lampSpots (the lamp spots with y, for the 16 lamp lights), rail (the rail tile's
 * update, sleepersNear, stats …, or null), stats: { verts, draws } }.
 */
export function* buildTile(tile, view, materials, stages = DETAIL_STAGES, lib = threeLib) {
  const group = new lib.THREE.Group();
  group.name = `tile ${tile.id}`;
  const context = { tile, view, materials, lib, group, bridges: null, lampSpots: [], rail: null, ribbon: null };
  for (const stage of stages) {
    const build = STAGES[stage];
    if (!build) throw new Error(`unknown tile stage: ${stage}`);
    yield* build(context);
    yield stage;
  }
  const railGroup = group.children.find((child) => child.name === 'rail') ?? null;
  group.userData = { id: tile.id, lampSpots: context.lampSpots, rail: context.rail, stats: tileStats(group, railGroup, context.rail) };
  groundOf(tile, group, materials, lib);   // #2445: the last thing built, after every mesh exists
  return group;
}

/**
 * Frees what the tile owns: its geometries and the instance buffers of its instanced meshes (lamps, sleepers; InstancedMesh's
 * dispose frees those and leaves the material). The materials are the shared cache's and stay. #2445: the tile's own ground
 * texture is disposed and its bitmap closed, exactly once each.
 * #1551 round 5: every mesh also fires 'dispose' (InstancedMesh's dispose does it itself) -- three 0.187 drops a mesh's render
 * objects (bindings, uniform buffers, and the references that keep the whole tile reachable) only on that event or the material's.
 */
export function disposeTile(group) {
  for (const mesh of meshesOf(group)) {
    mesh.geometry.dispose();
    if (mesh.isInstancedMesh) mesh.dispose();
    else mesh.dispatchEvent(DISPOSE_EVENT);
  }
  const ground = group.userData?.ground;
  if (ground) {
    ground.texture.dispose();
    ground.bitmap.close?.();
  }
}

const DISPOSE_EVENT = { type: 'dispose' };

// The coarse colours: forest floor in the global forest rings, grass elsewhere, turned towards the pavement grey by `built` (0..1).
function coarseColours(positions, forests, built) {
  const count = positions.length / 3;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const shade = colourAt(forests, positions[i * 3], positions[i * 3 + 2], GRASS);
    colors[i * 3] = shade.r + (PAVEMENT.r - shade.r) * built;
    colors[i * 3 + 1] = shade.g + (PAVEMENT.g - shade.g) * built;
    colors[i * 3 + 2] = shade.b + (PAVEMENT.b - shade.b) * built;
  }
  return { colors, paved: new Float32Array(count) };
}

/**
 * The coarse ground of every tile of `index.tile` (the grid): Map<id, THREE.Mesh>, each the 20 m `coarse` heights (a ZTH1
 * ArrayBuffer or parsed) over the tile box with skirts, stamped with the tile's cell. Material `coarse`, not faded (layer null):
 * the streamer hides a tile's coarse mesh while its detail is shown.
 */
export function buildCoarseTiles(coarse, global, index, materials, lib = threeLib) {
  const heights = coarse.hdr ? coarse : parseZth(coarse);
  const grid = index.tile;
  const forests = indexRings(global.forests || [], () => FOREST_FLOOR);
  const material = materials.get('coarse', null, () => city.createTerrainMaterial());
  const meshes = new Map();
  for (let j = 0; j < grid.rows; j++) {
    for (let i = 0; i < grid.cols; i++) {
      const id = tileId(i, j);
      const surface = coarseSurface(heights, tileBox(i, j, grid));
      const skirted = withSkirts(surface, surface.columns, surface.rows, COARSE_SKIRT);
      const built = BUILT_UP_TINT * Math.min(1, (index.tiles[id]?.buildings ?? 0) / BUILT_UP);
      meshes.set(id, groundMesh(skirted, coarseColours(skirted.positions, forests, built), material, tileCell(i, j, grid), `coarse ${id}`, lib));
    }
  }
  return meshes;
}
