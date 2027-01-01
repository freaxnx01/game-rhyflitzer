// #1551 Task 16: the meshes of one loaded tile -- terrain, roads and lamps, rail, bridges -- as one group, built in stages (a
// generator that yields after each, so the streamer can spread a tile over frames), and the coarse ground of every tile. Every
// geometry carries the tile's cell (the fade reads it); every material comes from the shared cache (zuerich-material-cache.js).
// three.js is not installed in node: the node tests inject fakes through the trailing `lib`.
import { threeLib, nullInNode } from './zuerich-tile-fade.js';
import { heightAt } from './zuerich-geom.js';
import { bridgesFromPieces } from './zuerich-bridges.js';
import { withSkirts, frameEdgeSkirts } from './zuerich-terrain.js';
import { coarseSurface } from './zuerich-terrain-field.js';
import { parseZth } from './zuerich-zth.js';
import { tileBox, tileCell, tileId } from './zuerich-tile-grid.js';
import { terrainTileSteps, groundMesh, indexRings, colourAt, FOREST_FLOOR, GRASS, PAVEMENT } from './zuerich-ground.js';
import { roadTileSteps } from './zuerich-roads.js';
import { squareTileSteps } from './zuerich-square-mesh.js';
import { walkTileSteps } from './zuerich-walk-mesh.js';
import { railTileSteps } from './zuerich-rail-mesh.js';
import { bridgeTileSteps } from './zuerich-bridge-mesh.js';
import { tunnelTileSteps } from './zuerich-tunnel-mesh.js';
import { cuttingTileSteps } from './zuerich-cutting-mesh.js';
import { crossingTileSteps } from './zuerich-crossing-mesh.js';
import { signalTileSteps } from './zuerich-signal-mesh.js';
import { WALK_TOP } from './zuerich-walks.js';
import { bikeLaneTileSteps, CROSSING_CLEAR } from './zuerich-bike-lane-mesh.js';
import { tramTileSteps } from './zuerich-tram-mesh.js';
import { treeTileSteps, BLOB_OPACITY, BLOB_CORE } from './zuerich-trees.js';
import { fountainTileSteps } from './zuerich-fountain-mesh.js';
import { makeGroundTexture } from './zuerich-ground-texture.js';
import { makeMaterialTexture } from './zuerich-ground-detail.js';
import { greenMapSteps, shadeMap } from './zuerich-grass.js';
import { coarseWeight } from './zuerich-ground-map.js';
import { motorwayTileSteps } from './zuerich-motorway-mesh.js';
import { openRoofTileSteps } from './zuerich-open-roof-mesh.js';
import { openRoofsOfTile } from './zuerich-open-roof-data.js';
import { lampsClearOfRoofs } from './zuerich-open-roofs.js';

const city = await import('./zuerich-materials.js').catch(nullInNode);
const grassLook = await import('./zuerich-grass-look.js').catch(nullInNode);

export const DETAIL_STAGES = Object.freeze(['terrain', 'squares', 'roads', 'walks', 'markings', 'signals', 'rail', 'bridges', 'tunnels', 'cuttings', 'trees', 'fountains']);

// The coarse ground's skirts: deep enough for the 20 m surface against its neighbours' 4 m one (the tiles' own skirts measure
// 3-7 m on the fixture), and out of sight under the ground next to it. #1657: the tiles on the frame boundary hang 25 m
// instead, so no sky shows between the frame and the horizon ring.
export const COARSE_SKIRT = 10;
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
  rimAt: view.tunnels.rimAt,
  liftAt: view.cuttings.liftAt,
  seatAt: view.cuttings.seatAt
});

// The tile's bridges (its own pieces and deck areas, baked), made once and shared by the roads and the bridges stage.
const bridgesOf = (context) => {
  context.bridges ??= bridgesFromPieces(context.tile.data.bridges, context.view.heightAt);
  return context.bridges;
};

// The terrain under what a tile draws: the loaded tiles' 4 m heights, and past the tile's own edge, where the neighbour may not
// be loaded yet, the height of the nearest point on that edge. A ribbon beside an edge reaches up to 7 m past it, and the view's
// answer there is the 20 m coarse grid, metres off next to a wall -- and the mesh kept it once the neighbour had come (#2726).
const tileTerrainAt = ({ heights, box }, view) => (x, z) => view.detailAt(x, z)
  ?? heightAt(heights, Math.max(box.x0, Math.min(box.x1, x)), Math.max(box.z0, Math.min(box.z1, z)));

// The ground the road ribbon and its markings lie on (#1940, #1989): the tunnel floor and its apron, the cutting
// floor, else the terrain -- made once and shared by the roads and the markings stage.
const roadGroundOf = (context) => {
  const { tile, view } = context;
  const terrainAt = tileTerrainAt(tile, view);
  // #2773: the roads stage names the road whose ribbon asks: an underpass's own street lies on its ramp's floor all over
  const groundOf = (x, z, road) =>
    view.tunnels.roadFloorAt(x, z, view.cuttings.roadAt(x, z, terrainAt, road?.id, road) ?? terrainAt(x, z), road, terrainAt);
  context.roadGroundAt ??= (x, z, road) => {
    const y = groundOf(x, z, road);
    return road ? view.cuttings.shoulderAt(x, z, y, road, (cx, cz) => groundOf(cx, cz, road)) : y;
  };
  return context.roadGroundAt;
};

// #2858: a sidewalk up on the hill over a tunnel's mouth: the portals' cuttings it is cut along (`ringsUnder`) and the ground it lies on there.
const hillWalksOf = ({ tile, view }) => {
  const terrainAt = tileTerrainAt(tile, view);
  return { ringsUnder: (ring) => view.tunnels.cuttingsUnder(ring, terrainAt), groundAt: (x, z) => view.cuttings.groundAt(x, z, terrainAt) ?? terrainAt(x, z) };
};

/**
 * What each stage adds to the tile's group: generators that yield between bounded steps (each well under the streamer's few
 * milliseconds per frame).
 */
export const STAGES = {
  // #1590: the ground opens over a tunnel tube and in front of its mouth, so the tube itself is what one sees there; #1940: it is
  // cut exactly along the tube footprints and the portals' cuttings
  *terrain({ tile, view, materials, lib, group }) {
    group.add(yield* terrainTileSteps(tile, materials, cutOf(view), lib, view.box));
  },
  // #1719: the paving of the tile's squares and pedestrian areas, flush under the road ribbons (SQUARE_LIFT <
  // ROAD_LIFT), on the road's own ground (roadGroundOf, shared with the roads stage below) so a square in a street
  // cutting sits on its floor. `tile.data.roads` (not yet cut of its own hidden ribbons) is enough for the kerb
  // band's drivable-edge test -- a tile's own roads are the ones that can run beside its own squares.
  *squares(context) {
    const { tile, materials, lib, group } = context;
    const squares = yield* squareTileSteps(tile.data.squares ?? [], roadGroundOf(context), tile.data.roads, materials, tile.cell, lib, tile.box);
    if (squares) {
      group.add(squares);
      context.squares = squares.userData.squares;
    }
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
    const hidden = new Set(tile.data.squareRoads ?? []);
    // #1903: a tile's own `lamps` key (tools/street-lamps.mjs: the Stadt Zürich street-light points) replaces the
    // procedural grid when present -- even an empty one, so a tile the data cut reaches but placed no lamp in
    // draws none rather than falling back.
    // #2853: a light point under one of the tile's free-standing roofs is a ceiling light, not a post through the slab
    const realLamps = lampsClearOfRoofs(tile.data.lamps ?? null, openRoofsOfTile(tile.id));
    const { surface, lamps, spots, ribbon, info } = yield* roadTileSteps(tile.data.roads, roadGroundOf(context), bridges, materials, tile.cell, lib, nearRoads, hidden, realLamps);
    for (const part of [surface, lamps]) if (part) group.add(part);
    context.lampSpots = spots;
    context.props.push(...(lamps?.userData.props ?? []));   // #2780: the posts and masts the car cannot drive through
    context.ribbon = ribbon;
    // #2746: the patrol measures what was drawn, at the heights the ribbon took when it was built (typed copies: the record outlives the build)
    tile.ribbon = { positions: Float32Array.from(ribbon.positions), indices: Uint32Array.from(ribbon.indices), parts: ribbon.parts ?? [] };
    context.lampInfo = info;
  },
  // #1634: the AV sidewalks and traffic islands of the tile -- a raised slab with a kerb down to the road, on the road's
  // own ground (a street cutting's floor, a portal's apron, else the terrain), so a sidewalk in a cutting sits on its
  // floor beside the road, not at hill height. A walk under a bridge stays on that ground, below the deck
  *walks(context) {
    const { tile, view, materials, lib, group } = context;
    const walks = yield* walkTileSteps(tile.data.walks ?? [], roadGroundOf(context), materials, tile.cell, lib, view.cuttings, hillWalksOf(context));
    if (walks) group.add(walks);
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
  // #1578: the traffic lights of the tile -- masts with their heads and lamps on the sidewalk or kerb (a deck where they stand on
  // one), and the stop lines laid on the ribbon the roads stage drew, after the zebra stripes so a line never lies under one
  *signals(context) {
    const { tile, view, materials, lib, group } = context;
    const ctx = {
      groundAt: roadGroundOf(context),
      deckAt: (x, z, y) => view.bridges.surfaceAt(x, z, y),
      walkLift: (x, z) => (view.walkAt(x, z) ? WALK_TOP : 0),
      ribbon: context.ribbon
    };
    const signals = yield* signalTileSteps(tile.data.traffic, ctx, materials, tile.cell, lib);
    if (!signals) return;
    group.add(signals);
    context.signals = signals.userData;
    context.props.push(...(signals.userData.props ?? []));   // #2780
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
    // #2858: a pier in a cutting stands on its floor, not on the ground that is cut away there
    const footAt = (x, z) => view.tunnels.cuttingFloorAt(x, z) ?? view.cuttings.floorAt(x, z) ?? view.heightAt(x, z);
    const structures = yield* bridgeTileSteps(pieces, areas, footAt, materials, tile.cell, lib);
    group.add(structures);
    context.props.push(...(structures.userData.props ?? []));   // #2780: the pier columns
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
  *trees(context) {
    const { tile, view, materials, lib, group, props } = context;
    const trees = yield* treeTileSteps(tile, view, materials, lib);
    group.add(trees);
    props.push(...trees.userData.props);   // #2780: the trunks
    context.nearCrowns = trees.userData.nearCrowns;   // #2847: the fine crowns the page shows near the camera
    context.blobs = trees.userData.blobs;   // #2846: the trees' ground blobs, whose shade the grass under them takes
  },
  // #1720: a fountain stands on the ground its own centre reaches -- a deck, a sidewalk or square slab (view.bridges.groundAt
  // includes the #1634 walk raise), or the bare terrain, so it never sinks into a raised slab.
  *fountains(context) {
    const { tile, view, materials, lib, group } = context;
    const groundAt = (x, z) => view.bridges.groundAt(x, z, view.heightAt(x, z));
    const { stone, water, info } = yield* fountainTileSteps(tile.data.fountains, groundAt, materials, tile.cell, lib);
    for (const part of [stone, water]) if (part) group.add(part);
    context.fountains = info;
  }
};

// #2809: the tile's motorway -- dark asphalt over the ribbon of its motorway roads, the white lines and the guard rails, planned
// from the lane network (`view.motorway`, zuerich-motorway.js). Its group joins the tile's, its rails the tile's obstacles.
// Returns `{ props, info }`, or null without a motorway or before the network is there (the page adds it then: attachMotorway).
function* motorwaySteps(context) {
  const { tile, view, materials, lib, group } = context;
  if (!view.motorway) return null;
  const built = yield* motorwayTileSteps({ tile, view, materials, lib, ribbon: tile.ribbon, roadGroundAt: roadGroundOf(context) });
  if (!built) return null;
  group.add(built.group);
  return built;
}

// #2853: the tile's free-standing roofs (data/open-roofs.json) on the ground a fountain stands on -- a deck, a sidewalk or
// square slab, else the terrain. Returns the mesh's info, or null for a tile without roofs.
function* openRoofSteps(context) {
  const { tile, view, materials, lib, group } = context;
  const groundAt = (x, z) => view.bridges.groundAt(x, z, view.heightAt(x, z));
  const built = yield* openRoofTileSteps(openRoofsOfTile(tile.id), groundAt, materials, tile.cell, lib);
  if (!built) return null;
  group.add(built.mesh);
  context.props.push(...built.props);
  return built.info;
}

/**
 * #2809: the motorway of a tile that was built before the lane network arrived, added to its `group` (buildTile's): the same
 * meshes and obstacles a later build makes itself. A generator that yields between bounded steps; true when it added one.
 * The caller re-indexes the tile's props (`view.setTileProps`).
 */
export function* attachMotorway(tile, view, materials, group, lib = threeLib) {
  const built = yield* motorwaySteps({ tile, view, materials, lib, group });
  if (!built) return false;
  group.userData.props.push(...built.props);
  group.userData.motorway = built.info;
  group.userData.stats = { verts: group.userData.stats.verts + built.info.vertices, draws: group.userData.stats.draws + built.info.draws };
  return true;
}

function meshesOf(object) {
  const own = object.geometry ? [object] : [];
  return [...own, ...(object.children || []).flatMap(meshesOf)];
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
 * #2445: the tile's ground colour map, as one texture shared by every mesh the shared ground materials draw. Matching
 * by material (the cache returns one instance per key) covers the terrain, the road ribbons and the road-material
 * tunnel aprons and cutting floors -- and nothing else.
 */
function assignGroundColour(group, ground, materials) {
  const groundMaterials = new Set([
    materials.get('terrain', 'detail', () => city.createTerrainMaterial()),
    materials.get('roadSurface', 'detail', () => city.createRoadSurfaceMaterial()),
    materials.get('roadRibbon', 'detail', () => city.createRoadRibbonMaterial())
  ]);
  for (const mesh of meshesOf(group)) {
    if (groundMaterials.has(mesh.material)) mesh.userData.groundColour = ground;
  }
}

/** #2446: the tile's material map, for the terrain mesh alone (a road knows its surface from its own `sf`). */
function assignGroundMaterial(group, material, materials) {
  const terrain = materials.get('terrain', 'detail', () => city.createTerrainMaterial());
  for (const mesh of meshesOf(group)) {
    if (mesh.material === terrain) mesh.userData.groundMaterial = material;
  }
}

/**
 * #2846: the tile's green map -- where something grows and what -- worked out from its material map, heights and OSM
 * areas, as a texture for the terrain mesh; its bytes stay on the record for the blades' field, with the shade of the
 * trees' ground blobs (the blades under a tree are as dark as the ground there). Null without the grass
 * (`?grass=0`, a node test) or without a material map.
 */
function* greenTextureSteps(tile, group, materials, blobs) {
  if (!grassLook?.grassEnabled() || !tile.material) return null;
  tile.green = yield* greenMapSteps(tile);
  tile.shade = shadeMap(blobs, tile.box, { opacity: BLOB_OPACITY, core: BLOB_CORE });
  const texture = grassLook.makeGreenTexture(tile.green);
  const terrain = materials.get('terrain', 'detail', () => city.createTerrainMaterial());
  for (const mesh of meshesOf(group)) {
    if (mesh.material === terrain) mesh.userData.groundGreen = texture;
  }
  return texture;
}

/**
 * The tile's meshes as one THREE.Group, built stage by stage: a generator that yields (undefined) between the bounded steps inside
 * a stage, yields the stage's name when one of `stages` (DETAIL_STAGES by default) is done, and returns the group. `tile` is a TileRecord (zuerich-tiled-world.js), `view` the WorldView (heightAt), `materials`
 * the shared cache. group.userData = { id, props (#2780: the solid props the stages drew -- lamp posts and masts, tree trunks, signal masts, pier columns -- for the car's obstacles, zuerich-props.js), lampSpots (the lamp spots with y, for the 16 lamp lights), lamps (#1903:
 * { real, posts, hanging } of the roads stage's lamp spots, or null if it did not run), rail (the rail tile's
 * update, sleepersNear, stats …, or null), squares (#1719: { count, area } of the tile's squares mesh, or null without
 * one), fountains (#1720: { count, byKind, water } of the tile's fountains, or null without one), signals (#1578: the signals
 * group's userData { heads, lampBase, lamps, stopLines, discs } for zuerich-signals.js, or null without any), openRoofs (#2853: { count, posts, vertices } of the tile's free-standing roofs, or null without any), stats: { verts, draws }, groundTexture (the #2445 ground colour map texture,
 * or null), groundBitmap (its bitmap, closed with the tile) }.
 */
export function* buildTile(tile, view, materials, stages = DETAIL_STAGES, lib = threeLib) {
  const group = new lib.THREE.Group();
  group.name = `tile ${tile.id}`;
  const context = { tile, view, materials, lib, group, bridges: null, lampSpots: [], props: [], lampInfo: null, rail: null, ribbon: null, squares: null, fountains: null, signals: null };
  for (const stage of stages) {
    const build = STAGES[stage];
    if (!build) throw new Error(`unknown tile stage: ${stage}`);
    yield* build(context);
    yield stage;
  }
  // #2809: after the stages, on the ribbon the roads stage left on the record; a tile built without its roads has none
  const motorway = stages.includes('roads') ? yield* motorwaySteps(context) : null;
  if (motorway) context.props.push(...motorway.props);
  // #2853: the free-standing roofs homed on the tile, one mesh; their posts join the car's obstacles
  const roofs = stages.includes('fountains') ? yield* openRoofSteps(context) : null;
  // #2445: the tile's ground colour map becomes one texture, assigned to its ground meshes at the end (a stage that
  // threw must not leave a texture behind -- the streamer closes the bitmap on the failed build's path).
  const groundTexture = tile.ground ? makeGroundTexture(tile.ground, lib) : null;
  if (groundTexture) assignGroundColour(group, groundTexture, materials);
  const materialTexture = tile.material ? makeMaterialTexture(tile.material, lib) : null;
  if (materialTexture) assignGroundMaterial(group, materialTexture, materials);
  const greenTexture = stages.includes('terrain') ? yield* greenTextureSteps(tile, group, materials, context.blobs ?? []) : null;
  const railGroup = group.children.find((child) => child.name === 'rail') ?? null;
  group.userData = { id: tile.id, props: context.props, lampSpots: context.lampSpots, lamps: context.lampInfo, rail: context.rail, squares: context.squares,
    fountains: context.fountains, signals: context.signals, motorway: motorway?.info ?? null, openRoofs: roofs, nearCrowns: context.nearCrowns ?? null, stats: tileStats(group, railGroup, context.rail), groundTexture, groundBitmap: tile.ground ?? null, materialTexture, greenTexture };
  return group;
}

/**
 * Frees what the tile owns: its geometries and the instance buffers of its instanced meshes (lamps, sleepers; InstancedMesh's
 * dispose frees those and leaves the material). The materials are the shared cache's and stay.
 * #1551 round 5: every mesh also fires 'dispose' (InstancedMesh's dispose does it itself) -- three 0.187 drops a mesh's render
 * objects (bindings, uniform buffers, and the references that keep the whole tile reachable) only on that event or the material's.
 */
export function disposeTile(group) {
  for (const mesh of meshesOf(group)) {
    mesh.geometry.dispose();
    if (mesh.isInstancedMesh) mesh.dispose();
    else mesh.dispatchEvent(DISPOSE_EVENT);
  }
  // #2445: the ground colour map leaves with the tile -- its texture disposed exactly once, its bitmap closed.
  group.userData?.groundTexture?.dispose();
  group.userData?.materialTexture?.dispose();
  group.userData?.greenTexture?.dispose();
  group.userData?.groundBitmap?.close();
}

const DISPOSE_EVENT = { type: 'dispose' };

// The coarse colours: forest floor in the global forest rings, grass elsewhere, turned towards the pavement grey by `built` (0..1).
// #2445: `aerial` is the per-vertex weight the tile's index entry's gnd flag gives (0 keeps today's colours, so a tile
// the bake left black in the coarse map does not turn black).
function coarseColours(positions, forests, built, entry) {
  const count = positions.length / 3;
  const colors = new Float32Array(count * 3);
  const paved = new Float32Array(count);
  const aerial = new Float32Array(count).fill(coarseWeight(entry));
  for (let i = 0; i < count; i++) {
    const shade = colourAt(forests, positions[i * 3], positions[i * 3 + 2], GRASS);
    colors[i * 3] = shade.r + (PAVEMENT.r - shade.r) * built;
    colors[i * 3 + 1] = shade.g + (PAVEMENT.g - shade.g) * built;
    colors[i * 3 + 2] = shade.b + (PAVEMENT.b - shade.b) * built;
  }
  return { colors, paved, aerial };
}

/**
 * The coarse ground of every tile of `index.tile` (the grid): Map<id, THREE.Mesh>, each the 20 m `coarse` heights (a ZTH1
 * ArrayBuffer or parsed) over the tile box with skirts, stamped with the tile's cell. Material `coarse`, not faded (layer null):
 * the streamer hides a tile's coarse mesh while its detail is shown. #2445: `ground` is the frame's decoded ground colour
 * map bitmap (data/ground-coarse.webp, main.js loads it with its own catch); as one shared texture, swapped in per object,
 * it recolours every mesh of a tile the bake has a map for (the per-vertex weight is 0 without one). Null without the
 * bitmap: every mesh then samples the transparent placeholder and keeps today's colours.
 */
export function buildCoarseTiles(coarse, global, index, materials, ground = null, lib = threeLib) {
  const heights = coarse.hdr ? coarse : parseZth(coarse);
  const grid = index.tile;
  const forests = indexRings(global.forests || [], () => FOREST_FLOOR);
  const material = materials.get('coarse', null, () => city.createCoarseMaterial(index.frame));
  const groundTexture = ground ? makeGroundTexture(ground, lib) : null;
  const meshes = new Map();
  for (let j = 0; j < grid.rows; j++) {
    for (let i = 0; i < grid.cols; i++) {
      const id = tileId(i, j);
      const box = tileBox(i, j, grid);
      const surface = coarseSurface(heights, box);
      const skirted = withSkirts(surface, surface.columns, surface.rows, COARSE_SKIRT,
        frameEdgeSkirts(box, index.frame, COARSE_SKIRT));
      const built = BUILT_UP_TINT * Math.min(1, (index.tiles[id]?.buildings ?? 0) / BUILT_UP);
      const mesh = groundMesh(skirted, coarseColours(skirted.positions, forests, built, index.tiles[id]), material, tileCell(i, j, grid), `coarse ${id}`, lib);
      if (groundTexture) mesh.userData.groundColour = groundTexture;
      meshes.set(id, mesh);
    }
  }
  return meshes;
}
