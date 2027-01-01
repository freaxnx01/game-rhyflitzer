// PoC Zürich (#1485), copied from poc/webgpu-sisseln/ (#987): builds Zürich Altstadt out of the game's own map data and renders it with three's WebGPURenderer,
// using the look of the New York PoC (poc/webgpu/, MIT (c) Mr.doob). The game itself is untouched.
import * as THREE from 'three/webgpu';
import { pass, mrt, output, normalView, positionView, metalness, roughness, vec2, smoothstep } from 'three/tsl';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { ClusteredLighting } from 'three/addons/lighting/ClusteredLighting.js';
import { LightingSystem, TIME_PRESETS } from './lighting.js';
import { driveShadowRange, flightShadowRange } from './zuerich-shadow-range.js';
import { createPostProcessing, RAIN_GRADE } from './post-processing.js';
import { cityUniforms } from './zuerich-materials.js';
import { loadGroundDetail, detailBytes, DETAIL_SIZE, DETAIL_SIZE_LIGHT, DETAIL_LAYERS } from './zuerich-ground-detail.js';
import { setGroundDetailTexture } from './zuerich-ground-look.js';
import { buildGlobalWater } from './zuerich-ground.js';
import { createLampLights } from './zuerich-roads.js';
import { waterLevelAt } from './zuerich-water.js';
import { buildTileBuildings, buildingTotals } from './zuerich-buildings.js';
import { createLandmarks, LANDMARKS_URL, buildLandmarkGroupSteps, createGlbLoader } from './zuerich-landmarks.js';
import { landmarksInBox } from './zuerich-landmark-plan.js';
import { churchLook, churchStyle } from './zuerich-church-look.js';
import { churchesOfTile, churchTileFetch, homeTile, settleChurchTile, failChurchTile } from './zuerich-church-plan.js';
import { parseFacadeParams, nextFacadeMode, usableFacadeMode } from './zuerich-facade-params.js';
import { createFacadeSwitch } from './zuerich-facade-switch.js';
import { createCar, setFov, CAMERA_FOV } from './zuerich-car.js';
import { createDriveInput } from './zuerich-drive-input.js';
import { createTouchControls, NO_TOUCH, touchStrings } from './zuerich-touch.js';
// PoC Zürich: the start pose, the facade mode and the comparison spots
import { spotPose } from './zuerich-start.js';
import { SPOTS, spotForCode, spotForStreet, spotHints } from './zuerich-spots.js';
import { createMaps } from './zuerich-map.js';
import { createFountainHunt } from './zuerich-fountain-ui.js';
import { huntStrings } from './zuerich-fountain-hunt.js';
import { beamTarget, resetPose, ROAD_REACH } from './zuerich-beam.js';
import { frontPose, indexFromJumpData } from './zuerich-jump.js';
import { tunnelEntries } from './zuerich-jump-tunnels.js';
import { createJumpDialog } from './zuerich-jump-ui.js';
import { createSound } from './zuerich-sound.js';
import { driveInput } from './zuerich-drive.js';
import { createDebugPanel } from './zuerich-debug.js';
import { planSave, checkReportService } from './zuerich-report-status.js';
import { parseTraffic, bucketTraffic } from './zuerich-traffic.js';
import { createSignals } from './zuerich-signals.js';
import { isGridKey, gridStrings } from './zuerich-metre-grid.js';
import { loadGrid, saveGrid, createRoadGapPosts } from './zuerich-road-gap.js';
import { createGroundGrid, tileChangeNear, loadGroundGrid, saveGroundGrid, groundGridStrings } from './zuerich-ground-grid.js';
import { streetViewTarget, isStreetViewKey, streetViewStrings, currentLang } from './zuerich-streetview.js';
import { landmarkAnchors } from './zuerich-debug-place.js';
import { createPatrol } from './zuerich-patrol.js';
import { createFindingMark } from './zuerich-patrol-mark.js';
import { patrolParams } from './zuerich-patrol-route.js';
import { findingCamera } from './zuerich-finding-camera.js';
import { createPath, createAutopilot, streetPath } from './zuerich-autopilot.js';
import { createRecorder, recordKeyAction } from './zuerich-record.js';
import { poseFromSearch, reportStem, buildReport, serviceUrl, patrolPoseAndRepro } from './zuerich-anomaly.js';
import { sendAnomaly, canvasBase64 } from './zuerich-anomaly-save.js';
import { createReporter } from '../../../anomalyreporter.js';
import { createFlight } from './zuerich-flight.js';
import { createFullscreenButton } from './zuerich-fullscreen.js';
import { createPhotoMaterial } from './zuerich-facades.js';
// #1551: the tiles -- grid and view distances, the world over the loaded tiles, fade, shared materials, the far city, the
// coarse ground and the global water, the tile builders and the streamer that runs them around the car
import { viewDistances, focusAhead, tileOf, tileId } from './zuerich-tile-grid.js';
import { createTiledWorld } from './zuerich-tiled-world.js';
import { createMotorwayLayer } from './zuerich-motorway-layer.js';
import { createTileFade, threeLib } from './zuerich-tile-fade.js';
import { tramRingsNear, tramHitText } from './zuerich-tram-footprint.js';
import { createTramClock, tramsWanted } from './zuerich-tram-clock.js';
import { createTrams } from './zuerich-trams.js';
import { createMaterialCache } from './zuerich-material-cache.js';
import { createTileCulling } from './zuerich-tile-cull.js';
import { blockInstances, blockMeshes } from './zuerich-tile-block.js';
import { buildFarCity, farMaterial, hiddenFarSlots, setFarBoxShown, setFarCulling } from './zuerich-far-city.js';
import { buildTile, DETAIL_STAGES, buildCoarseTiles, disposeTile, attachMotorway } from './zuerich-tile-mesh.js';
import { showNearCrowns, setLightFoliage } from './zuerich-trees.js';
import { createStreamer } from './zuerich-streamer.js';
import { createBuildBudget } from './zuerich-build-budget.js';
import { ringCentre } from './zuerich-building-facts.js';
import { isDebugKey } from '../../../debug.js';
import { backendName, hasWebGPU, wantsForcedWebGL } from './poc-gate.js';
import { nextTimePreset, roadWetness, isLookKey, nextWeather, weatherOf, lookOfWeather, WEATHER_LABELS } from './poc-look.js';
import { createRain } from './zuerich-rain.js';
import { grassWanted } from './zuerich-grass.js';
import { setGrassEnabled, GREEN_BYTES } from './zuerich-grass-look.js';
import { createGrass } from './zuerich-grass-mesh.js';
import { tramFronts } from './zuerich-weather.js';
import { isNightPreset } from './poc-car.js';
import { createCarTraffic } from './zuerich-car-traffic.js';
import { stopHolds } from './zuerich-stop-points.js';
import { isSpeedViewKey, saveSpeedView, speedViewStrings, speedViewWanted } from './zuerich-speed-view-settings.js';
import { isTrafficKey, trafficStrings, trafficWanted, trafficProfile, trafficCount, saveTraffic } from './zuerich-car-traffic-settings.js';
import { fetchOk, fetchTile as fetchTileFiles } from './zuerich-tile-fetch.js';
import { buildFingerprint } from './zuerich-poc-fingerprint.js';
import { parseZhr } from './zuerich-horizon-data.js';
import { createHorizon } from './zuerich-horizon-mesh.js';

// PoC Zürich (#1551): the frame's tiles and what is global to it live in data/ (tools/tile-world.mjs); the facade photo index next to the page
const DATA_URL = './data/';
const PHOTOS_URL = './facades/photos.json';
const SPOT_LABEL_MS = 2000;
const LOADING_LABEL = 'Lädt …';
// #1551: the tiles that must be loaded around a teleport target before the car is put down, and around the start before the
// first frame (with ?rt= the whole load ring)
const TELEPORT_RADIUS = 500;
const START_RADIUS = 750;
// While a teleport waits for its tiles nothing is drawn (the label says "Lädt …"): the streamer ticks for this long every frame.
const TELEPORT_BUDGET_MS = 60;

const TIME_LABELS = {
  golden: 'Golden Hour',
  midday: 'Mittag',
  twilight: 'Blaue Stunde',
  midnight: 'Nacht'
};

const FACADE_LABELS = { photo: 'Foto', derived: 'Abgeleitet', procedural: 'Prozedural' };

// PoC Zürich: an optional JSON side file; a 404 or a bad body is an empty object, the page then goes without it.
// #2723: `{ lines, timetable }`. `?trams=0` asks for neither file; the timetable is asked for only when `tram-lines.json`
// names it (a missing file would log a 404 in the console), so a re-baked lines file runs the fixed headway quietly.
async function loadTramData() {
  if (!tramsWanted(location.search)) return { lines: [], timetable: null };
  const file = await loadOptionalJson(`${DATA_URL}tram-lines.json`);
  const name = typeof file.timetable === 'string' ? file.timetable : null;
  return { lines: file.lines ?? [], timetable: name ? await loadOptionalJson(`${DATA_URL}${name}`) : null };
}

async function loadOptionalJson(url) {
  try {
    const response = await fetch(url);
    return response.ok ? await response.json() : {};
  } catch {
    return {};
  }
}


/**
 * #2445: the frame's coarse ground colour map, decoded off the main thread like the tile maps. Its own catch: a
 * failure only warns and gives null, the far ground then keeps today's colours.
 */
async function loadGroundCoarse() {
  try {
    const response = await fetchOk(`${DATA_URL}ground-coarse.webp`);
    const blob = await response.blob();
    return await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  } catch (error) {
    console.warn('Zürich: the coarse ground colour map failed to load; the far ground keeps its colour.', error);
    return null;
  }
}

async function loadFrame(setStatus) {
  setStatus('Karte und Gelände werden geladen …');
  const [index, coarse, global, far, tunnels, portals, cuttings, crossings, tram, tramData, railBed, roadBed, trafficDoc, underpasses, meta, photos, landmarkIndex, landmarkReplaces, landmarkRemainders, landmarkFarSlots, groundCoarse, churchIndex, churchReplaces] = await Promise.all([
    fetchOk(`${DATA_URL}index.json`).then((response) => response.json()),
    fetchOk(`${DATA_URL}coarse.zth`).then((response) => response.arrayBuffer()),
    fetchOk(`${DATA_URL}global.json`).then((response) => response.json()),
    fetchOk(`${DATA_URL}far.json`).then((response) => response.json()),
    loadOptionalJson(`${DATA_URL}tunnels.json`), loadOptionalJson(`${DATA_URL}portals.json`),
    loadOptionalJson(`${DATA_URL}cuttings.json`), loadOptionalJson(`${DATA_URL}crossings.json`), loadOptionalJson(`${DATA_URL}tram.json`),
    // #2685: the tram lines and stops (TRL1) and, when the file announces one, the timetable (#2723); without the lines
    // (not baked yet) or with ?trams=0 trams are simply off and nothing is requested
    loadTramData(),
    loadOptionalJson(`${DATA_URL}rail-bed.json`), loadOptionalJson(`${DATA_URL}road-bed.json`),
    // #1578: the traffic lights (TRF1); without the file the page draws none
    loadOptionalJson(`${DATA_URL}traffic.json`),
    loadOptionalJson(`${DATA_URL}underpasses.json`),   // #2773: the street underpasses, their portals and their ramps' walls
    loadOptionalJson(`${DATA_URL}meta.json`), loadOptionalJson(PHOTOS_URL),
    loadOptionalJson(`${LANDMARKS_URL}index.json`), loadOptionalJson(`${LANDMARKS_URL}replaces.json`),
    loadOptionalJson(`${LANDMARKS_URL}remainders.json`), loadOptionalJson(`${LANDMARKS_URL}far-slots.json`),
    loadGroundCoarse(),
    // #1717: the churches selected from OSM, a separate set beside the 19 hand landmarks (own index.json/replaces.json)
    loadOptionalJson(`${LANDMARKS_URL}churches/index.json`), loadOptionalJson(`${LANDMARKS_URL}churches/replaces.json`)
  ]);
  return {
    index, coarse, global, far, meta, photos, facadeParams: parseFacadeParams(global.facadeParams ?? {}),
    tunnels: [...tunnels.tunnels ?? [], ...underpasses.tunnels ?? []], portals: [...portals.portals ?? [], ...underpasses.portals ?? []],
    cuttings: [...(cuttings.cuttings ?? []).map((cutting) => (underpasses.continues?.includes(cutting.id) ? { ...cutting, ramp: true } : cutting)),
      ...underpasses.cuttings ?? []],
    crossings: crossings.crossings ?? [], tram: tram.ways ?? [], tramLines: tramData.lines, tramTimetable: tramData.timetable,
    railBed: railBed.points ?? [], roadBed: roadBed.points ?? [], traffic: parseTraffic(trafficDoc),
    landmarkIndex, landmarkReplaces, landmarkRemainders, landmarkFarSlots, groundCoarse, churchIndex, churchReplaces
  };
}

/** Runs a build generator to its end at once (a landmark that did not load rebuilds its tiles' buildings this way). */
function runToEnd(steps) {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

function createRenderer(container) {
  // Firefox's WebGL2 stalls badly on multisampled float MRT targets, so it renders without MSAA.
  const isFirefox = typeof navigator !== 'undefined' && /Firefox\//.test(navigator.userAgent);
  const renderer = new THREE.WebGPURenderer({
    forceWebGL: wantsForcedWebGL(location.search),
    antialias: !isFirefox,
    powerPreference: 'high-performance',
    reversedDepthBuffer: true
  });
  renderer.setPixelRatio(1.0);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  // The street lamps and the car's headlights are many small unshadowed lights: clustered lighting keeps them cheap.
  renderer.lighting = new ClusteredLighting(256, 32, 28, 48);
  container.appendChild(renderer.domElement);
  return renderer;
}

// Half-resolution screen-space reflections, bloom and filmic grading, as in the New York PoC.
function createPipeline(renderer, scene, camera) {
  const scenePass = pass(scene, camera);
  scenePass.renderTarget.storeMultisampledColorBuffer = false;
  const ssrFade = smoothstep(360.0, 180.0, positionView.z.negate());
  const maxSSRRoughness = 0.75;
  const sceneMRT = mrt({
    output: output,
    normal: normalView,
    metalRough: vec2(roughness.lessThan(maxSSRRoughness).select(metalness.mul(ssrFade), 0), roughness)
  });
  sceneMRT.setBlendMode('normal', new THREE.BlendMode(THREE.MaterialBlending));
  sceneMRT.setBlendMode('metalRough', new THREE.BlendMode(THREE.MaterialBlending));
  scenePass.setMRT(sceneMRT);

  const scenePassColor = scenePass.getTextureNode('output');
  const scenePassMetalRough = scenePass.getTextureNode('metalRough');
  const ssrPass = ssr(scenePassColor, scenePass.getTextureNode('depth'), scenePass.getTextureNode('normal'), {
    metalnessNode: scenePassMetalRough.r,
    roughnessNode: scenePassMetalRough.g,
    camera
  });
  ssrPass.resolutionScale = 0.5;
  ssrPass.blurQuality = 1;
  ssrPass.maxDistance.value = 42;
  ssrPass.thickness.value = 0.85;
  ssrPass.quality.value = 0.25;
  ssrPass.binaryRefine = true;
  ssrPass.intensity.value = 0.5;
  ssrPass.screenEdgeFadeBlack = true;

  // The roughness mip blur must not spread reflections back onto matte surfaces.
  const reflectionMask = scenePassMetalRough.r.greaterThan(0)
    .select(smoothstep(maxSSRRoughness, 0.55, scenePassMetalRough.g), 0);
  const colorGrade = createPostProcessing(renderer, scenePassColor, ssrPass.mul(reflectionMask));
  return { renderPipeline: new THREE.RenderPipeline(renderer, colorGrade.outputNode), colorGrade };
}

/**
 * #1551: the page's side of the streamer: the builders bound to the shared materials, the detail stages and the buildings options,
 * and the groups of every loaded tile by id (`detail`, `buildings`). A finished buildings layer is registered with the facade
 * switch, a removed one let go (Task 17 ruling).
 */
function createTileLayers({ materials, buildingOptions, facadeSwitch, culling, churches = null, onDetail = null, onForget = null }) {
  const detail = new Map();
  const buildings = new Map();
  return {
    detail,
    buildings,
    *detailSteps(record, view) {
      const group = yield* buildTile(record, view, materials, DETAIL_STAGES);
      view.setTileProps?.(record.id, group.userData.props);   // #2780: the car's obstacles, indexed with the tile and gone with it
      detail.set(record.id, group);
      culling.add(group);
      onDetail?.(record, group);   // #2809: the motorway's look, now or once the lane network is there
      return group;
    },
    *buildingSteps(record, view) {
      const group = yield* buildTileBuildings(record, view, buildingOptions, materials);
      // #1717: the churches homed on this tile, loaded alongside its own fetch -- a church whose GLB failed is not here
      // (missingLandmarks already made drawnBuildings() give its OSM outline back, above in buildTileBuildings).
      for (const [id, entry] of churches ? churchesOfTile(churches.index, record.id) : []) {
        const gltf = churches.gltfs.get(record.id)?.get(id);
        if (!gltf) continue;
        const centreX = (entry.bounds.min[0] + entry.bounds.max[0]) / 2;
        const centreZ = (entry.bounds.min[2] + entry.bounds.max[2]) / 2;
        const groundY = view.heightAt(centreX, centreZ) + churches.yOffset;
        const top = entry.bounds.max[1] + churches.yOffset;
        const override = { look: churchLook(entry, top, groundY), style: churchStyle(entry, top - groundY) };
        const churchGroup = yield* buildLandmarkGroupSteps(id, gltf, view.heightAt, churches.yOffset, override);
        group.add(churchGroup);
        churches.triangles.set(id, churchGroup.userData.triangles);
      }
      buildings.set(record.id, group);
      culling.add(group);
      facadeSwitch.register(group);
      return group;
    },
    dispose(group) {
      const id = group.userData.id;
      if (buildings.get(id) === group) {
        buildings.delete(id);
        facadeSwitch.unregister(id);
      }
      if (detail.get(id) === group) detail.delete(id);
      culling.remove(group);
      onForget?.(group);
      if (churches) {
        churches.gltfs.delete(id);
        for (const [churchId] of churchesOfTile(churches.index, id)) {
          churches.status.set(churchId, 'idle');
          churches.triangles.delete(churchId);
        }
      }
      disposeTile(group);
    }
  };
}

/**
 * #1635/#1551: a landmark whose model did not load gets its OSM outlines back -- the buildings layers already built that hid them
 * are built again at once with the landmark in `missing` (later tiles read the same set), their meshes swapped in place.
 */
function rebuildForMissing(id, { layers, world, view, materials, buildingOptions, facadeSwitch, culling }) {
  for (const group of layers.buildings.values()) {
    if (!group.userData.replaced?.[id]) continue;
    const fresh = runToEnd(buildTileBuildings(world.tile(group.userData.id), view, buildingOptions, materials));
    for (const child of [...group.children]) {
      group.remove(child);
      disposeTile(child);
    }
    for (const child of [...fresh.children]) group.add(child);
    group.userData = fresh.userData;
    culling.renew(group);
    facadeSwitch.register(group);
  }
}

const sumOf = (groups, count) => [...groups].reduce((sum, group) => sum + count(group), 0);

async function initApp() {
  const container = document.getElementById('canvas-container');
  const loadingOverlay = document.getElementById('loading-overlay');
  const loadingStatus = document.getElementById('loading-status');
  const setStatus = (text) => {
    if (loadingStatus) loadingStatus.textContent = text;
  };
  // Let the status line paint before the next stage blocks the main thread.
  const breathe = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

  const { index, coarse, global, far, meta, photos, facadeParams, tunnels, portals, cuttings, crossings, tram, tramLines, tramTimetable, railBed, roadBed, traffic, landmarkIndex, landmarkReplaces, landmarkRemainders, landmarkFarSlots, groundCoarse, churchIndex, churchReplaces } = await loadFrame(setStatus);
  const grid = index.tile;
  const GROUND_GRID_SLICE_MS = 3;   // ms a frame may spend rebuilding the Bodengitter
  const GROUND_GRID_TILE_REACH = 60;   // m: a tile this near the viewpoint reaches the Bodengitter's 40 m round it
  // #1551: one tile's files for the streamer; a request past its deadline fails like a 404 and the tile stays coarse.
  // #2445: the tile's index entry comes along, so a tile the bake has a ground map for (gnd) loads its .gc.webp too.
  const fetchTileBase = (id) => fetchTileFiles(DATA_URL, id, { entry: index.tiles[id] ?? null });
  // the landmark models load from here on, beside everything below; each is put into the scene as it arrives. They are built on
  // their index's origin.h (399), the frame on meta base 392: the offset lifts them onto the frame's ground.
  const landmarks = createLandmarks(landmarksInBox(landmarkIndex, index.frame), { yOffset: (landmarkIndex.origin?.h ?? index.base) - index.base });
  // #1717: the churches load with their 500 m tile instead of all at once; a model that fails to load joins missingLandmarks
  // below like a hand landmark does, so the tile's buildings layer draws its OSM outline instead.
  const churchYOffset = (churchIndex.origin?.h ?? index.base) - index.base;
  const churchGltfs = new Map();   // tile id -> Map<church id, gltf | null>
  const churchStatus = new Map(Object.keys(churchIndex.landmarks ?? {}).map((id) => [id, 'idle']));
  const churchTriangles = new Map();
  const churchGlb = Object.keys(churchIndex.landmarks ?? {}).length > 0 ? createGlbLoader(`${LANDMARKS_URL}churches/`) : null;
  const fetchTileWithChurches = churchTileFetch(fetchTileBase, (file) => churchGlb.load(file), churchIndex);
  // missingLandmarks is declared below (with the hand landmarks' far-city boxes); a church's GLB failing joins the very
  // same set, so drawnBuildings() (zuerich-buildings.js) shows its OSM outline exactly as it does for a hand landmark.
  const fetchTile = async (id) => {
    for (const [churchId] of churchesOfTile(churchIndex, id)) churchStatus.set(churchId, 'loading');
    try {
      const files = await fetchTileWithChurches(id);
      churchGltfs.set(id, files.churches);
      settleChurchTile(churchStatus, missingLandmarks, files.churches);
      return files;
    } catch (error) {
      // the tile's own fetch (or build) failed: dispose() never runs for it (no group was ever built), so
      // reset here instead -- otherwise a church stays 'loading' forever (#1717 status contract).
      failChurchTile(churchStatus, churchIndex, id);
      throw error;
    }
  };

  const renderer = createRenderer(container);
  await renderer.init();

  const scene = new THREE.Scene();
  setStatus('Himmel und Licht …');
  await breathe();
  const lighting = new LightingSystem(scene, renderer);

  // #1551: the world is the loaded tiles (`view` answers the car, the flight and the beam); the coarse ground, the far city and
  // the water cover the whole frame from the start, the streamer swaps tiles in and out around the focus.
  setStatus('Gelände, See und Limmat …');
  await breathe();
  if (traffic.heads.length === 0) console.warn('Zürich: data/traffic.json is missing or empty; no traffic lights are drawn.');
  const world = createTiledWorld({ index, coarse, global, tunnels, portals, cuttings, crossings, tram, railBed, roadBed, traffic: bucketTraffic(traffic, grid) });
  const view = world;
  const fade = createTileFade(grid);
  const materials = createMaterialCache(fade, undefined, createPhotoMaterial);
  // #2685: trams run every kept line, drawn and collided with only near the focus; without tram-lines.json (not
  // baked yet, Task 7) or ?trams=0 nothing is built at all and the page behaves exactly as before.
  let shownTramHits = 0;
  const tramClock = createTramClock(location.search, Date.now());
  const trams = createTrams({
    lines: tramsWanted(location.search) ? tramLines : [], timetable: tramTimetable, view, materials, scene, lib: threeLib
  });
  view.tramRingsNear = (x, z, r, y) => tramRingsNear(trams.modules, x, z, r, y);   // #2685: the drawn trams are car obstacles
  // #2845: tiles out of sight are culled as a whole, per pass; the coarse ground and the far city are one mesh per block of tiles
  const culling = createTileCulling();
  scene.onBeforeRender = (_renderer, _scene, passCamera) => culling.before(passCamera);
  scene.onAfterRender = () => culling.after();
  const { blocks: coarseBlocks, tiles: coarseMeshes } = blockMeshes(buildCoarseTiles(coarse, global, index, materials, groundCoarse), 'coarse');
  for (const block of coarseBlocks) {
    scene.add(block);
    culling.add(block, { casts: false });
  }
  // the far boxes of the buildings a landmark model stands in for (replaces.json, as far-slots.json names them) are left out
  const missingLandmarks = new Set();
  const { blocks: farBlocks, tiles: farMeshes } = blockInstances(buildFarCity(far, grid, farMaterial(fade), undefined, hiddenFarSlots(landmarkFarSlots, missingLandmarks)), 'far');
  for (const block of farBlocks) scene.add(block);
  // #2593: the far city is culled only once the first frame is drawn, so all of it is compiled and uploaded behind the overlay
  const cullFar = (on) => {
    setFarCulling(farBlocks, on);
    for (const block of farBlocks) on ? culling.add(block, { casts: false }) : culling.remove(block);
  };
  scene.add(buildGlobalWater(global, materials, view.heightAt));

  const facadeSwitch = createFacadeSwitch('derived');
  const buildingOptions = { photos, facadeParams, landmarks: { replaces: { ...landmarkReplaces, ...churchReplaces }, remainders: landmarkRemainders, missing: missingLandmarks } };
  // #2809: the motorway's asphalt, lines and guard rails are planned from the lane network. It is fetched once, by whoever asks
  // first (a tile with a motorway, the car traffic, ?lanes=1), and the tiles built before it arrived get their motorway then.
  const deviceProfile = trafficProfile({ search: location.search, coarsePointer: window.matchMedia?.('(pointer: coarse)').matches, cores: navigator.hardwareConcurrency, memory: navigator.deviceMemory });
  setLightFoliage(deviceProfile === 'light');   // #2847: before the first tile is built
  const grassOn = grassWanted(location.search);   // #2846: `?grass=0` leaves the grass out, for a comparison
  setGrassEnabled(grassOn);   // before the terrain material is made
  // #2446: the ground's grain layers load beside everything else and are put in once they are all there; the light
  // profile takes them at half size. Until then, and if a file fails, the ground is drawn without them.
  const groundDetail = { size: deviceProfile === 'light' ? DETAIL_SIZE_LIGHT : DETAIL_SIZE, loaded: false };
  loadGroundDetail({ size: groundDetail.size }).then((detail) => {
    if (!detail) return;
    setGroundDetailTexture(detail);
    groundDetail.loaded = true;
  });
  let laneNet = null;
  const loadLaneNet = () => (laneNet ??= (async () => {
    const net = (await import('./zuerich-lanes.js')).parseLanes(await loadOptionalJson(`${DATA_URL}lanes.json`), [...((await loadOptionalJson(`${DATA_URL}lane-closures.json`))?.closures ?? []), ...((await loadOptionalJson(`${DATA_URL}lane-facade-closures.json`))?.closures ?? [])]);   // #2803: the facade closures are the tool's output, the others are by hand
    motorwayLayer.use(net);
    return net;
  })());
  const motorwayLayer = createMotorwayLayer({
    view, loadNet: loadLaneNet, light: deviceProfile === 'light',
    alive: (record, group) => layers.detail.get(record.id) === group,
    *attach(record, group) {
      if (!(yield* attachMotorway(record, view, materials, group))) return;
      culling.renew(group);
      view.setTileProps?.(record.id, group.userData.props);
    }
  });
  const layers = createTileLayers({ materials, buildingOptions, facadeSwitch, culling, onDetail: motorwayLayer.built, onForget: motorwayLayer.forget, churches: { index: churchIndex, gltfs: churchGltfs, yOffset: churchYOffset, triangles: churchTriangles, status: churchStatus } });
  // #1578: the traffic lights' lamps take the colours of their set's invented phase, from the loaded tiles' signal groups
  const signals = createSignals({ traffic, tiles: () => layers.detail });
  // #2783: ?lanes=1 -- the debug view of the lane network (stage 1a of #2782); lanes.json is fetched for it only, never on a normal load
  let laneView = null;
  if (new URLSearchParams(location.search).get('lanes') === '1') {
    const { createLaneView } = await import('./zuerich-lane-view.js');
    laneView = createLaneView({ scene, view, loadNet: loadLaneNet });
    laneView.set(true);
  }
  const distances = viewDistances(location.search, window.matchMedia?.('(pointer: coarse)').matches ?? false);
  const streamer = createStreamer({
    world, grid, distances, fetchTile, scene, coarseMeshes, farCity: farMeshes, fade, now: () => performance.now(),
    buildTile: layers.detailSteps, buildTileBuildings: layers.buildingSteps, disposeTile: layers.dispose
  });

  setStatus('Zürich wird geladen …');
  const start = index.start;
  await loadStart(start);

  // The tiles around the start: every one within START_RADIUS (with ?rt= the whole load ring) is built before the first frame.
  async function loadStart(at) {
    const radius = new URLSearchParams(location.search).has('rt') ? distances.load : Math.min(START_RADIUS, distances.load);
    const needDetail = world.wanted(at.x, at.z, radius);
    const needBuildings = world.wanted(at.x, at.z, Math.min(radius, distances.buildingsLoad));
    streamer.update(at);
    for (;;) {
      streamer.tick(Infinity);
      const stats = streamer.stats();
      const built = needDetail.every((id) => layers.detail.has(id)) && needBuildings.every((id) => layers.buildings.has(id));
      if (built || (stats.queued === 0 && stats.building === null)) return;
      setStatus(`Zürich wird geladen … ${layers.detail.size + layers.buildings.size} / ${needDetail.length + needBuildings.length}`);
      await breathe();
    }
  }

  setStatus('Auto …');
  await breathe();
  const car = createCar(scene, view, start);
  const carLoaded = await car.load();
  const input = createDriveInput();

  const camera = new THREE.PerspectiveCamera(CAMERA_FOV, window.innerWidth / window.innerHeight, 0.3, 6000);
  car.applyCamera(camera, 1);

  setStatus('Spiegelungen und Bloom …');
  await breathe();
  const { renderPipeline, colorGrade } = createPipeline(renderer, scene, camera);
  const lampLights = createLampLights(scene);
  const lampSpots = () => [...layers.detail.values()].flatMap((group) => group.userData.lampSpots);
  const buildingGroups = () => layers.buildings.values();
  const totals = () => buildingTotals(buildingGroups());

  // #2769: `rain` implies `wet`; Shift+R steps trocken -> nass -> Regen -> trocken (stepWeather)
  const look = { time: 'golden', wet: false, rain: false, facade: 'derived', spot: 'Limmatquai' };
  const headlights = [];
  car.root.traverse((node) => { if (node.isSpotLight) headlights.push(node); });
  const rain = createRain({
    scene, camera, view, lighting, lamps: lampLights.lights, headlights, car,
    tramFronts: () => (isNightPreset(look.time) ? tramFronts(trams.modules) : [])
  });
  // #2846: the blades of grass around the camera; the ground's green tint is the terrain material's
  const grass = grassOn ? createGrass({ scene, camera, world, grid, profile: deviceProfile }) : null;
  const elTime = document.getElementById('hud-time');
  const elWet = document.getElementById('hud-wet');
  const elFps = document.getElementById('hud-fps');
  const elSpeed = document.getElementById('hud-speed');
  const elCamera = document.getElementById('hud-camera');
  const elFacade = document.getElementById('hud-facade');

  function applyLook() {
    const night = isNightPreset(look.time);
    lighting.setOvercast(look.rain);
    lighting.applyPreset(look.time);
    colorGrade.applyPreset(look.time, look.rain ? RAIN_GRADE : undefined);
    rain.setOn(look.rain);
    cityUniforms.uRoadWetness.value = roadWetness(TIME_PRESETS[look.time].roadWetness, look.wet);
    lampLights.setNight(night);
    car.setNight(night);
    if (elTime) elTime.textContent = TIME_LABELS[look.time];
    if (elWet) elWet.textContent = WEATHER_LABELS[weatherOf(look)];
  }
  function stepWeather() {
    Object.assign(look, lookOfWeather(nextWeather(weatherOf(look))));
    applyLook();
  }
  // the HUD's weather word is a button: the touch way to what Shift+R does
  elWet?.addEventListener('click', () => {
    stepWeather();
    elWet.blur();   // Space is gas: a focused button would be pressed again by the next gameplay key
  });
  applyLook();
  const startCameraLabel = car.cameraLabel;
  if (elCamera) elCamera.textContent = startCameraLabel;

  // #2419: ?at=<x>,<z>,<th>&time=<id>&wet=1 -- the repro link every anomaly report carries -- puts the car at that pose with
  // that look; poseFromSearch hands back null for broken values, so the page then starts as usual
  const linked = poseFromSearch(location.search);
  if (linked) {
    car.setPose(linked);
    if (linked.time) look.time = linked.time;
    look.wet = linked.wet;
    look.rain = linked.rain;
    applyLook();
  }

  // PoC Zürich: Shift+F cycles the facades Foto, Abgeleitet (#1504), Prozedural over every loaded buildings layer; a mode without
  // houses among them is skipped
  const facadeCounts = () => {
    const { photoCount, derivedCount } = totals();
    return { photo: photoCount, derived: derivedCount };
  };
  function setFacadeMode(mode) {
    look.facade = usableFacadeMode(mode, facadeCounts());
    facadeSwitch.set(look.facade);
    if (elFacade) elFacade.textContent = FACADE_LABELS[look.facade];
  }
  setFacadeMode(look.facade);
  landmarks.addTo(scene, view.heightAt, (id) => {
    missingLandmarks.add(id);
    for (const [tile, k] of landmarkFarSlots[id] ?? []) setFarBoxShown(farMeshes, far, tile, k, true);   // its grey box stands again
    rebuildForMissing(id, { layers, world, view, materials, buildingOptions, facadeSwitch, culling });
  });
  // #1494: Shift+F also says what it switched to, in the fading label the spots use
  function facadeMessage() {
    return look.facade === 'procedural'
      ? 'Fassaden: Prozedural'
      : `Fassaden: ${FACADE_LABELS[look.facade]} (${facadeCounts()[look.facade]} Häuser in der Nähe)`;
  }
  const spotLabel = document.getElementById('spot-label');
  let spotLabelTimer = 0;
  // `hold`: the label stays until the next one (the "Lädt …" of a teleport)
  function showSpotLabel(name, hold = false) {
    if (!spotLabel) return;
    spotLabel.textContent = name;
    spotLabel.classList.add('show');
    clearTimeout(spotLabelTimer);
    if (!hold) spotLabelTimer = setTimeout(() => spotLabel.classList.remove('show'), SPOT_LABEL_MS);
  }

  // #1551: every move of the car to somewhere else goes through here -- spots, R, the map's beam, J and the patrol's Hin. The car
  // stays frozen, the label says "Lädt …" and the streamer loads around the target; once the tiles within TELEPORT_RADIUS are in
  // the world and drawn, `poseAt()` (asked only then: it may read the world there) gives the pose and setPose reads the real ground.
  // Resolves with the pose, or null when there was none (or a later teleport took over).
  const teleportRadius = Math.min(TELEPORT_RADIUS, distances.load);
  let teleporting = null;
  // The streamer builds a quarter of the (median) frame time per frame, 4 ms at 60 fps and up to 12 ms when the renderer is slow.
  const buildBudget = createBuildBudget();
  // A tile whose fetch or build failed counts as settled: it stays coarse (the streamer does not retry it in range), and the car is
  // put down on the coarse ground there rather than waiting for it for good.
  const tilesSettled = (ids) => {
    const { loaded, failed } = streamer.stats();
    const shown = new Set(loaded);
    const broken = new Set(failed);
    return ids.every((id) => broken.has(id) || (shown.has(id) && world.tile(id)));
  };
  const anyFailed = (ids) => streamer.stats().failed.some((id) => ids.includes(id));
  function place(poseAt) {
    const pose = poseAt();
    if (pose && flight.on) flight.moveTo(pose);   // #1781: flying, the camera goes there; the car stays parked
    else if (pose) car.setPose(pose);
    return pose ?? null;
  }
  function teleport(target, poseAt = () => target) {
    streamer.update(target);
    const ids = world.wanted(target.x, target.z, teleportRadius);
    if (!teleporting && tilesSettled(ids)) return Promise.resolve(place(poseAt));
    teleporting?.resolve(null);
    showSpotLabel(LOADING_LABEL, true);
    streamer.prioritize(ids);   // the ring's detail layers before any buildings layer or tile outside it
    return new Promise((resolve) => {
      const job = { target, ids, poseAt, resolve, inWorld: false };
      teleporting = job;
      world.ensureLoaded(target.x, target.z, teleportRadius).then(() => { job.inWorld = true; });
    });
  }
  // One frame of a waiting teleport: load, and put the car down once its tiles are there.
  function stepTeleport() {
    const job = teleporting;
    streamer.update(job.target);
    // many ticks of the usual budget rather than one long one: maxBuildMs keeps measuring the single steps
    const until = performance.now() + TELEPORT_BUDGET_MS;
    do streamer.tick(buildBudget.budgetMs()); while (performance.now() < until && streamer.stats().queued + (streamer.stats().building ? 1 : 0) > 0);
    // ensureLoaded never resolves for a failed tile: then the settled ring alone lets the car down
    if (!(job.inWorld || anyFailed(job.ids)) || !tilesSettled(job.ids)) return;
    teleporting = null;
    streamer.prioritize(null);
    spotLabel?.classList.remove('show');
    job.resolve(place(job.poseAt));
  }

  function goToSpot(spot) {
    look.spot = spot.street;
    const pose = spotPose(index.spots, spot.street);
    if (!pose) return showSpotLabel('Hier kann nicht gesprungen werden');
    teleport(pose).then((placed) => placed && showSpotLabel(spot.name));
    if (!teleporting) showSpotLabel(spot.name);
  }
  const hintSpots = document.getElementById('hint-spots');
  if (hintSpots) hintSpots.innerHTML = spotHints().map((hint) => `<span class="hint"><kbd>${hint.key}</kbd> ${hint.text}</span>`).join(' · ');

  // #1547: R puts the car upright and stopped on the nearest drivable road, heading along it; nothing while flying
  function resetCar() {
    if (flight.on) return;
    teleport(car.P, () => resetPose(car.P, view.roadsNear(car.P.x, car.P.z, ROAD_REACH)));
    showSpotLabel('Zurückgesetzt');
  }

  // #1531: a double-click on a map beams the car to that point (snapped to a road, once the tiles there are loaded); the M map closes
  function beamTo(point) {
    if (maps.mode === 'big') maps.toggle();
    teleport(point, () => beamTarget(point, view)).then((target) => {
      showSpotLabel(target ? `Gebeamt: ${target.name ?? 'freies Gelände'}` : 'Hier kann nicht gebeamt werden');
    });
  }

  createFullscreenButton(document.getElementById('fs-toggle'));

  // #1538: J opens the jump directory (data/jump.json): spots, landmarks, places, stations and streets, house numbers in a second
  // step. A house number has no pose in jump.json: it is worked out once the tiles around the house are loaded (its outline and
  // the roads in front of it); a street's middle takes the pose of the street's own entry.
  // data/jump.json is large: it is fetched on the first J (or __poc.jump.load()), not with the frame.
  let jumpIndex = null;
  let jumpLoading = null;
  function loadJumpIndex() {
    jumpLoading ??= fetchOk(`${DATA_URL}jump.json`).then((response) => response.json()).then((data) => {
      jumpIndex = indexFromJumpData({ entries: [], numbers: {}, ...data });
      jumpIndex.entries.push(...tunnelEntries(tunnels, jumpIndex.districts, index.frame));
      return jumpIndex;
    }).catch((error) => {
      jumpLoading = null;
      throw error;
    });
    return jumpLoading;
  }
  const FRONT_REACH = 120;
  function streetEntryPose(street) {
    return jumpIndex?.entries.find((entry) => entry.ref.kind === 'street' && entry.ref.street === street && entry.pose)?.pose ?? null;
  }
  function houseFrontPose({ id, cx, cz }) {
    const building = view.buildingsNear(cx, cz, 1).find((candidate) => candidate.id === id);
    return building ? frontPose(building.ring, view.roadsNear(cx, cz, FRONT_REACH)) : null;
  }
  function jumpTo(entry) {
    const { ref } = entry;
    if (entry.pose) return teleport(entry.pose);
    if (ref.kind === 'street') {
      const pose = streetEntryPose(ref.street);
      return pose ? teleport(pose) : Promise.resolve(null);
    }
    if (ref.kind === 'building' && Number.isFinite(ref.cx)) return teleport({ x: ref.cx, z: ref.cz }, () => houseFrontPose(ref));
    return Promise.resolve(null);
  }
  const jump = createJumpDialog({
    root: document.getElementById('jump'), input: document.getElementById('jump-q'), list: document.getElementById('jump-list'),
    chips: document.getElementById('jump-chips'), title: document.getElementById('jump-title'), filterLine: document.getElementById('jump-filter'),
    loadIndex: loadJumpIndex,
    onOpen: () => { input.clear(); touch.clear(); },   // a drive key or thumb still held when the dialog opens must not stay "down"
    onPick: (entry) => {
      jumpTo(entry).then((pose) => showSpotLabel(pose ? (entry.title ?? entry.label) : 'Hier kann nicht gesprungen werden'));
    }
  });

  // #2686: the Brunnen-Sammler mode -- chip, panel and toast; its dots feed the minimap below
  const hunt = createFountainHunt({
    chip: document.getElementById('fountain-btn'),
    panel: {
      root: document.getElementById('fountain-panel'),
      title: document.getElementById('fountain-title'),
      total: document.getElementById('fountain-total'),
      figuresLabel: document.getElementById('fountain-figures-label'),
      figures: document.getElementById('fountain-figures'),
      churchesLabel: document.getElementById('fountain-churches-label'),
      churches: document.getElementById('fountain-churches'),
      summary: document.getElementById('fountain-kreise'),
      list: document.getElementById('fountain-list')
    },
    toast: document.getElementById('fountain-toast'),
    storage: window.localStorage,
    fetchIndex: () => fetchOk(`${DATA_URL}fountain-index.json`).then((response) => response.json()),
    fetchChurches: () => fetchOk(`${DATA_URL}church-index.json`).then((response) => response.json()),   // #2763
    lang: currentLang
  });
  const fountainHint = document.getElementById('hint-fountains');
  function applyFountainStrings() {
    hunt.applyStrings();
    if (fountainHint) fountainHint.querySelector('span').textContent = huntStrings(currentLang()).hint;
  }
  applyFountainStrings();
  window.addEventListener('gg-langchange', applyFountainStrings);

  // #1493: minimap and big map (M), the spots named on the big map
  const maps = createMaps({
    onBeam: beamTo, view, world, frame: index.frame, far, fetchMap: () => fetchOk(`${DATA_URL}map.json`).then((response) => response.json()), mini: document.getElementById('map-mini'), big: document.getElementById('map-big'),
    spots: SPOTS.map((spot) => ({ name: spot.name, ...spotPose(index.spots, spot.street) })), tunnels, dots: hunt.dots, churchDots: hunt.churchDots, signalDots: (box) => signals.headsIn(box)
  });
  // #2787: the car traffic (stage 1b of #2782). Off, nothing is loaded and nothing is computed: lanes.json and the drawing are
  // fetched on the first switch-on only. On by default, except in an automated browser (the page tests' fresh-load state and the
  // scripted drives run without traffic unless `?traffic=1` or `__poc.traffic.set(true)` asks); `?traffic=0|1` wins, then the
  // remembered choice (localStorage zh-traffic, written on a real toggle only, like the grid's).
  const trafficFrustum = new THREE.Frustum();
  const trafficMatrix = new THREE.Matrix4();
  const trafficSphere = new THREE.Sphere();
  const trafficSeen = (x, y, z) => {
    trafficSphere.center.set(x, y, z);
    trafficSphere.radius = 3;
    return trafficFrustum.intersectsSphere(trafficSphere);
  };
  const carTraffic = createCarTraffic({
    scene, view, lib: threeLib, visible: trafficSeen, clock: signals.time, trams: () => trams.modules,
    count: trafficCount({ search: location.search, profile: deviceProfile }),
    loadNet: loadLaneNet,
    holdsFor: (net) => stopHolds(net, traffic.stopLines, crossings),   // #2791: the cars wait before the drawn stop lines and the zebras
    onHorn: (event) => sound.horn(event)   // #2791: a car held up by the player's standing car hoots
  });
  view.carRingsNear = carTraffic.ringsNear;   // #2787: the traffic cars are obstacles for the player's car
  function setTraffic(on, { silent = false } = {}) {
    const loading = carTraffic.set(on);
    document.getElementById('hint-traffic')?.classList.toggle('off', !on);
    if (!silent) saveTraffic(window.localStorage, on);
    if (!silent) showSpotLabel(trafficStrings(currentLang())[on ? 'on' : 'off']);
    return loading;
  }
  const freshTraffic = () => trafficWanted({ search: location.search, storage: window.localStorage, webdriver: navigator.webdriver });
  setTraffic(freshTraffic(), { silent: true });
  // The speed effect of the chase camera (speedview.js): Shift+V switches it, `?fov=0|1` wins, the choice is remembered
  const speedHint = document.getElementById('hint-speed-view');
  function setSpeedEffect(on, { silent = false } = {}) {
    car.speedEffect = on;
    speedHint?.classList.toggle('off', !on);
    if (silent) return;
    saveSpeedView(window.localStorage, on);
    showSpotLabel(speedViewStrings(currentLang())[on ? 'on' : 'off']);
  }
  const freshSpeedEffect = () => speedViewWanted({
    search: location.search, storage: window.localStorage, webdriver: navigator.webdriver,
    reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  });
  setSpeedEffect(freshSpeedEffect(), { silent: true });
  function applySpeedViewStrings() {
    if (speedHint) speedHint.querySelector('span').textContent = speedViewStrings(currentLang()).hint;
  }
  applySpeedViewStrings();
  window.addEventListener('gg-langchange', applySpeedViewStrings);
  const trafficHint = document.getElementById('hint-traffic');
  function applyTrafficStrings() {
    if (trafficHint) trafficHint.querySelector('span').textContent = trafficStrings(currentLang()).hint;
  }
  applyTrafficStrings();
  window.addEventListener('gg-langchange', applyTrafficStrings);
  // #1493: the debug window (F3 / Ctrl+D / ?debug=1)
  // #1536: while flying, the minimap, the big map and the debug window follow the flying camera, not the parked car
  const flight = createFlight({ car, view });
  // #2217: touch driving on a tablet or phone -- the stick steers, ▲ gives gas, ▼ brakes and reverses, ↺ does what R does.
  // The CSS shows the controls on a coarse pointer only; carTouch() keeps the parked car still and silent while flying (#1779).
  const touch = createTouchControls({
    stick: document.getElementById('tStick'), gas: document.getElementById('tG'),
    brake: document.getElementById('tB'), reset: document.getElementById('tR'), onReset: resetCar
  });
  const carTouch = () => (flight.on ? NO_TOUCH : touch.state);
  function applyTouchStrings() {
    const strings = touchStrings(currentLang());
    for (const [id, name] of [['tStick', strings.stick], ['tG', strings.gas], ['tB', strings.brake], ['tR', strings.reset]]) {
      document.getElementById(id)?.setAttribute('aria-label', name);
    }
  }
  applyTouchStrings();
  window.addEventListener('gg-langchange', applyTouchStrings);
  window.addEventListener('blur', () => touch.clear());   // a hold the page never sees end must not stay pressed
  // #1551: the nearest building comes from the tiles (`view.buildingsNear`), its facts from the GWR rows of the tile it is homed in
  const gwrFor = (building) => {
    const [cx, cz] = ringCentre(building.ring);
    const cell = tileOf(cx, cz, grid);
    return (cell && world.tile(tileId(cell.i, cell.j))?.data.gwr) || {};
  };
  const tileInfo = () => {
    const stats = streamer.stats();
    return {
      id: focusTile(), loaded: stats.layers.detail, queued: stats.queued, buildMs: stats.lastBuildMs,
      vertices: sumOf(detailGroups(), (group) => group.userData.stats.verts)
    };
  };
  // The report service's storage and the debug window's Meldedienst block (zuerich-report-status.js). Defined before the
  // window is made: `?debug=1` opens it at once and its first status check reads these (a later const would be in its TDZ).
  const SERVICE_STORAGE_KEY = 'zuerich-report-service';
  const TOKEN_STORAGE_KEY = 'zuerich-report-token';
  const storedValue = (key) => {
    try { return window.localStorage.getItem(key); } catch { return null; }
  };
  const storeValue = (key, value) => {
    try {
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, value);
    } catch { /* private mode: not kept */ }
  };
  const effectiveService = () => serviceUrl(location.search, storedValue(SERVICE_STORAGE_KEY), null);
  const reportSettings = {
    url: effectiveService,
    hasToken: () => Boolean(storedValue(TOKEN_STORAGE_KEY)),
    save(url, token) {
      const plan = planSave({ url, token }, (typed) => serviceUrl('', typed, null));
      if (plan.error) return plan;
      if (plan.remove) storeValue(SERVICE_STORAGE_KEY, null);
      else storeValue(SERVICE_STORAGE_KEY, plan.url);
      if (plan.token) storeValue(TOKEN_STORAGE_KEY, plan.token);
      return plan;
    },
    check: () => checkReportService({ url: effectiveService(), token: storedValue(TOKEN_STORAGE_KEY) })
  };
  const debug = createDebugPanel({
    origin: meta.origin ?? index.origin, view, gwrFor, tileInfo, car: flight.viewpoint, renderer, scene, camera,
    // #1783: the Kreise and Quartiere come with jump.json (fetched on the first J, or here on the first open of the window)
    districts: () => jumpIndex?.districts ?? null, loadDistricts: () => { loadJumpIndex().catch(() => {}); },
    landmarks: landmarkAnchors(landmarksInBox(landmarkIndex, index.frame), (landmarkIndex.origin?.h ?? index.base) - index.base),
    onGrid: setMetreGrid,
    // #2472: the road-edge line's numbers -- null with the grid off, so the window shows no line
    roadGap: () => (gridOn ? posts.stats() : null),
    // #2735: the Bodengitter's checkbox and its nearest-edge line (null while it is off or the window shut)
    onGroundGrid: (on) => setGroundGridOn(on),
    groundGap: () => (groundGrid.on ? groundGrid.stats : null),
    // #1578: the nearest traffic-light set and its phase
    signalAt: (x, z) => signals.nearest(x, z),
    report: reportSettings
  });
  // #2418: the debug metre grid (K or the window's switch) over terrain, road ribbons and bridge decks. One state owner:
  // setting the uniform is the whole toggle -- the materials keep their compiled shader and only branch on it -- and the
  // switch and the note follow. #2472: the state is remembered (localStorage zh-grid) and the road-edge posts follow it.
  // resetCar and __poc.reset leave the drawn state alone; the reset's zh- key wipe means a fresh load starts off.
  let gridOn = false;
  function setMetreGrid(on, { silent = false } = {}) {
    gridOn = Boolean(on);
    cityUniforms.uMetreGrid.value = gridOn ? 1 : 0;
    debug.setGrid(gridOn);
    // the remembered state is written only on a real toggle: the silent startup application must not create the key,
    // or the shared page's reset (which wipes the zh- keys and holds a reset page to the fresh load's fingerprint)
    // would flag every reset as a leak and reload (tests/poc_shared_page.py, storageKeys)
    if (!silent) saveGrid(window.localStorage, gridOn);
    if (!silent) showSpotLabel(gridStrings(currentLang())[gridOn ? 'on' : 'off']);
  }
  setMetreGrid(loadGrid(window.localStorage), { silent: true });   // remembered from the last visit, no label at load
  // #2472: the posts on the road edges -- one instanced mesh, rebuilt as the car moves, hidden while the grid is off
  const posts = createRoadGapPosts({ scene });
  // #2735: the Bodengitter -- a wire lattice on the drawn ground and a post per road edge within 40 m of the viewpoint, in the
  // debug window only: wanted while its switch is on AND the window is open, otherwise nothing is drawn or computed.
  // Its own switch and key (zh-ground-grid); the K grid above is a different, purely visual pattern. Like K, the remembered
  // state is written only on a real toggle, not by the silent startup application.
  const groundGrid = createGroundGrid({ view, scene, budgetMs: GROUND_GRID_SLICE_MS });
  let groundGridOn = false;
  let groundGridTiles = 0;   // bumped when a tile near the viewpoint loads or unloads: the grid rebuilds
  world.onChange((change) => {
    const at = flight.viewpoint.root.position;
    if (tileChangeNear(change, at, grid, GROUND_GRID_TILE_REACH)) groundGridTiles++;
  });
  function setGroundGridOn(on, { silent = false } = {}) {
    groundGridOn = Boolean(on);
    debug.setGroundGrid(groundGridOn);
    if (!silent) saveGroundGrid(window.localStorage, groundGridOn);
  }
  function updateGroundGrid() {
    const wanted = groundGridOn && debug.on;
    if (groundGrid.on !== wanted) groundGrid.set(wanted);
    if (wanted) groundGrid.update(flight.viewpoint.root.position, groundGridTiles);
  }
  setGroundGridOn(loadGroundGrid(window.localStorage), { silent: true });
  const gridHint = document.getElementById('hint-grid');
  const gridLabel = document.getElementById('debug-grid-label');
  function applyGridStrings() {
    const strings = gridStrings(currentLang());
    if (gridHint) gridHint.querySelector('span').textContent = strings.hint;
    if (gridLabel) gridLabel.textContent = strings.label;
    document.getElementById('debug-ground-grid-label').textContent = groundGridStrings(currentLang()).label;
  }
  applyGridStrings();
  window.addEventListener('gg-langchange', applyGridStrings);
  // #2162: the Street View link -- the button and G open the panorama at the car's (while flying, the camera's) position and
  // heading in one named tab: a second press updates that tab instead of opening another one
  const streetViewBtn = document.getElementById('streetview-btn');
  const streetViewHint = document.getElementById('hint-streetview');
  function openStreetView() {
    const target = streetViewTarget(meta.origin ?? index.origin, flight.viewpoint);
    if (!target) return showSpotLabel(streetViewStrings(currentLang()).noPosition);
    const tab = window.open(target.url, 'rhyflitzer-streetview');   // a named target, so every press reuses the same tab
    if (tab) tab.opener = null;
  }
  function applyStreetViewStrings() {
    const strings = streetViewStrings(currentLang());
    if (streetViewBtn) {
      streetViewBtn.textContent = strings.button;
      streetViewBtn.title = strings.title;
    }
    if (streetViewHint) streetViewHint.querySelector('span').textContent = strings.hint;
  }
  applyStreetViewStrings();
  window.addEventListener('gg-langchange', applyStreetViewStrings);
  streetViewBtn?.addEventListener('click', () => {
    openStreetView();
    streetViewBtn.blur();   // Enter / Space must not click it again
  });
  // #1536: F lifts off from the parked car (the game's helicopter, heli.js) and F again lands back in the chase view
  function toggleFly() {
    const on = flight.toggle(camera);
    if (elCamera) elCamera.textContent = on ? 'Flug' : car.cameraLabel;
    showSpotLabel(on ? 'Flug: Leertaste steigen · Alt sinken · Q/E seitwärts · F landen' : 'Gelandet');
  }
  // #1537: § (the key left of 1) records the canvas as the game does (record.js); REC and the time show top left of the state panel
  const recorder = createRecorder({ canvas: renderer.domElement, indicator: document.getElementById('rec'), say: showSpotLabel });

  // #2419: key X reports an anomaly (a canvas snapshot and the fact sheet of zuerich-anomaly.js) to the receiver in the
  // homelab -- or, when it cannot be reached, as the two downloads the report set is made of. The service URL and the token
  // live in localStorage; a `?reportservice=` query is remembered once accepted. The token is asked for once on a 401 and
  // never written to the repo, the URL or the page source.
  let anomalyPending = false;
  function reportService() {
    const queried = new URLSearchParams(location.search).get('reportservice');
    const url = serviceUrl(location.search, storedValue(SERVICE_STORAGE_KEY));
    if (queried && url === queried) {
      try { window.localStorage.setItem(SERVICE_STORAGE_KEY, queried); } catch { /* private mode: not remembered */ }
    }
    return url;
  }
  function fileAnomaly() {
    const date = new Date();
    const stem = reportStem(date);
    const report = buildReport({
      date,
      origin: meta.origin ?? index.origin,
      pose: { x: car.root.position.x, z: car.root.position.z, y: car.root.position.y, th: car.heading },
      camera: {
        label: car.cameraLabel,
        position: camera.position.toArray(),
        direction: camera.getWorldDirection(new THREE.Vector3()).toArray()
      },
      look: { time: look.time, wet: look.wet, rain: look.rain, facade: look.facade },
      tile: { id: meta.id, pipelineVersion: meta.pipelineVersion, built: meta.built },
      build: {
        gameVersion: window.GAME_VERSION ?? null,
        poc: 'webgpu-zuerich',
        backend: renderer.backend?.isWebGPUBackend ? 'webgpu' : 'webgl2',
        userAgent: navigator.userAgent
      },
      base: location.origin + location.pathname
    });
    sendAnomaly(renderer.domElement, stem, report, {
      url: reportService(),
      token: storedValue(TOKEN_STORAGE_KEY),
      ask: () => {
        const entered = window.prompt('Token für den Meldedienst:');
        if (entered) {
          try { window.localStorage.setItem(TOKEN_STORAGE_KEY, entered); } catch { /* private mode: not kept */ }
        }
        return entered;
      }
    }).then((how) => showSpotLabel(
      how === 'sent'
        ? `Anomalie gemeldet: ${stem}`
        : `Meldedienst nicht erreichbar, als Download gespeichert: ${stem}`
    ));
  }
  // #1535: the patrol (P or ?patrol=1&cx=..&cz=..&r=..): the car drives loops around a centre and the checks list what is off.
  // #1551: its beams (start, Hin) go through teleport
  const patrolOptions = patrolParams(location.search, distances.load);
  const patrolCar = Object.create(car, { setPose: { value: (pose) => teleport(pose) } });
  // #2631: the patrol reports each new finding through the shared reporter (anomalyreporter.js, the same service as
  // the X key) -- but only when a service URL is set explicitly (`?reportservice=` or the stored one): the X key's
  // default never turns a normal visitor's patrol into a sender. The finding is queued and the canvas snapshot is
  // read in the next rendered frame, the same pending pattern as the X key (the canvas is only readable in the task
  // that drew it). A failure never reaches the patrol: the finding stays in the panel's list and "Funde kopieren".
  // The service is read per finding, so one saved in the debug window counts at once (the reporter is rebuilt when the URL or token changed).
  let patrolReporterFor = { service: null, token: null, reporter: null };
  function patrolReporter() {
    const service = serviceUrl(location.search, storedValue(SERVICE_STORAGE_KEY), null);
    const token = storedValue(TOKEN_STORAGE_KEY);
    if (!service) return null;
    if (patrolReporterFor.service !== service || patrolReporterFor.token !== token) {
      patrolReporterFor = { service, token, reporter: createReporter({
        game: 'zuerich', service, token,
        version: window.GAME_VERSION ?? '', run: new Date().toISOString(), storage: window.localStorage
      }) };
    }
    return patrolReporterFor.reporter;
  }
  // #2661: the drawn ground under a finding -- what its snapshot camera lifts the target over (as the finding mark stands on)
  const patrolGroundAt = view.heightAt;
  const patrolPending = [];   // { finding, view, shot } until the next rendered frame drew the canvas
  function patrolFinding(finding, view) {
    if (!patrolReporter()) return;   // no service set (now): the finding stays in the panel's list, no snapshot is taken
    // #2661: the camera this finding's snapshot is rendered from -- aimed at the finding, null keeps the chase view
    patrolPending.push({ finding, view, shot: findingCamera(finding, view, patrolGroundAt(finding.x, finding.z)) });
  }
  async function sendPatrolReports(queued) {
    const reporter = patrolReporter();
    if (!reporter) return;
    let png = null;
    const snapshot = () => {
      if (png === null) png = canvasBase64(renderer.domElement);   // starts here: this frame's drawing task
      return png;                                                  // one snapshot per frame, only for new fingerprints
    };
    await Promise.all(queued.map(({ finding, view }) => {
      const { pose, repro } = patrolPoseAndRepro(finding, view, {
        origin: meta.origin ?? index.origin, base: location.origin + location.pathname,
        look: { time: look.time, wet: look.wet, rain: look.rain }, y: car.root.position.y
      });
      return reporter.report(finding, { pose, repro, source: 'patrol', snapshot });
    }));
  }
  // #1941: the ground a landmark model replaces (PR#1938 Rathaus re-tile), shared by the debug API (__poc.landmarks.groundUnder
  // below) and the patrol's checkLandmark.
  function groundUnderLandmark(id) {
    const ids = new Set(landmarkReplaces[id] ?? []);
    const rings = loadedRecords().flatMap((record) => record.data.buildings).filter((building) => ids.has(building.id)).map((building) => building.ring);
    const heights = rings.flatMap((ring) => ring.map(([x, z]) => view.heightAt(x, z)));
    return heights.length ? { min: Math.min(...heights), max: Math.max(...heights) } : null;
  }
  // #1941: loaded landmark models as checkLandmark wants them: ground (groundUnderLandmark) and inWater (any of a 5 x 5
  // footprint grid over a water surface, as tests/test_poc_webgpu_zuerich.py samples the Rathaus's quay).
  function landmarksForPatrol() {
    const out = [];
    for (const [id, model] of Object.entries(landmarks.state())) {
      if (model.status !== 'loaded' || !model.bounds) continue;
      const ground = groundUnderLandmark(id);
      if (!ground) continue;
      const { min: lo, max: hi } = model.bounds;
      const inWater = [0, 1, 2, 3, 4].some((i) => [0, 1, 2, 3, 4].some((j) => waterLevelAt(
        view.water, lo[0] + (hi[0] - lo[0]) * (i / 4), lo[2] + (hi[2] - lo[2]) * (j / 4)
      ) !== null));
      out.push({ id, bounds: model.bounds, ground, inWater });
    }
    return out;
  }
  const patrol = createPatrol({
    view, world, load: distances.load, grid, failedIds: () => streamer.stats().failed, budgetMs: () => buildBudget.budgetMs(), car: patrolCar, panel: document.getElementById('patrol'), say: showSpotLabel,
    houses: () => totals().houses, facadeMode: () => look.facade, landmarks: landmarksForPatrol,
    storage: window.localStorage, version: `v${window.GAME_VERSION ?? '?'} · Welt ${String(meta.built ?? index.built ?? '?').slice(0, 10)}`,
    mark: createFindingMark(scene, view.heightAt),
    onFinding: patrolFinding
  });
  if (patrolOptions.on) patrol.start(patrolOptions);
  // #1493: engine sound from the game's sound.js; starts on the first key or pointer press
  const listenerForward = new THREE.Vector3();   // #2791: where the camera looks, for the traffic horns
  const sound = createSound(car, () => {
    const drive = driveInput(flight.on ? flight.idle : input, carTouch());
    return { gas: drive.gas, nitro: drive.nitro, off: flight.on };   // #1779: no engine noise from the parked car while flying
  });

  // #1531: like the game, a HELD Tab shows the full-screen map; keydown must not move the focus
  window.addEventListener('keydown', (event) => {
    if (event.code !== 'Tab' || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    if (!event.repeat) maps.setFull(true);
  });
  window.addEventListener('keyup', (event) => {
    if (event.code === 'Tab') maps.setFull(false);
  });
  window.addEventListener('blur', () => maps.setFull(false));

  window.addEventListener('keydown', (event) => {
    if (isDebugKey(event)) {
      event.preventDefault();   // Ctrl+D is also "bookmark"; the drive keys never see it
      if (!event.repeat) debug.toggle();
      return;
    }
    const recordAction = recordKeyAction(event);
    if (recordAction) {   // a held § does nothing
      event.preventDefault();
      if (recordAction === 'toggle') recorder.toggle();
      return;
    }
    const key = isLookKey(event);
    if (key === 'reset') return resetCar();
    if (key === 'time') look.time = nextTimePreset(look.time);
    else if (key === 'wet') return stepWeather();
    else if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    else if (event.code === 'KeyF' && event.shiftKey) {
      setFacadeMode(nextFacadeMode(look.facade, facadeCounts()));
      return showSpotLabel(facadeMessage());
    }
    else if (event.code === 'KeyF') return toggleFly();
    else if (spotForCode(event.code)) return goToSpot(spotForCode(event.code));
    else if (event.code === 'KeyJ') {
      event.preventDefault();   // the J must not be typed into the search field it opens
      return jump.open();
    } else if (isGridKey(event)) return setMetreGrid(!gridOn);
    else if (isTrafficKey(event)) return void setTraffic(!carTraffic.on);   // #2787
    else if (event.code === 'KeyC') { hunt.toggle(); return; }
    else if (event.code === 'KeyM') return maps.toggle();
    else if (event.code === 'KeyP') return patrol.toggle({ r: patrolOptions.r });
    else if (event.code === 'KeyH') return document.body.classList.toggle('clean-view');
    else if (event.code === 'KeyX') {   // #2419: the snapshot needs the canvas of this frame's render, taken in the loop
      anomalyPending = true;
      return;
    }
    else if (isSpeedViewKey(event)) return setSpeedEffect(!car.speedEffect);
    else if (event.code === 'KeyV') {
      if (elCamera) elCamera.textContent = car.cycleCamera();
      return;
    } else if (isStreetViewKey(event)) return openStreetView();
    else return;
    applyLook();
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // #1551: what the streamer and the page hold, for the tests and the debug window (Task 24)
  const detailGroups = () => [...layers.detail.values()];
  const loadedRecords = () => detailGroups().map((group) => world.tile(group.userData.id)).filter(Boolean);
  const meshesIn = (object) => {
    const out = [];
    object.traverse((node) => { if (node.isMesh) out.push(node); });
    return out;
  };
  function tileStats() {
    const stats = streamer.stats();
    const visibleFar = [...farMeshes.values()].filter((mesh) => mesh.visible);
    const buildingMeshes = [...buildingGroups()].flatMap(meshesIn).filter((mesh) => mesh.visible);
    return {
      tiles: stats.layers.detail,
      buildingsLayers: stats.layers.buildings,
      buildings: sumOf(buildingGroups(), (group) => world.tile(group.userData.id)?.data.buildings.length ?? 0),
      terrainVerts: sumOf(detailGroups(), (group) => group.getObjectByName('terrain')?.geometry.getAttribute('position').count ?? 0),
      drawCalls: sumOf(detailGroups(), (group) => group.userData.stats.draws) + buildingMeshes.length
        + [...farBlocks, ...coarseBlocks].filter((block) => block.visible).length,
      lastBuildMs: stats.lastBuildMs,
      maxBuildMs: stats.maxBuildMs,
      maxStepMs: stats.maxStepMs,
      farInstances: sumOf(visibleFar, (mesh) => mesh.count),
      farVisible: visibleFar.length
    };
  }
  const focusTile = () => {
    const at = flight.on ? flight.eye : car.root.position;
    const cell = tileOf(at.x, at.z, grid);
    return cell ? tileId(cell.i, cell.j) : null;
  };

  // #1551: `__poc.drive(points, warp)` -- the patrol's autopilot on any path (the fps checks drive a street with it); a snap (a turn at a
  // dead end, a stuck or lost car) goes through teleport like the patrol's
  let driving = null;
  const driveSnaps = [];   // the snaps of the drives so far ({ reason, x, z }), for the tests: a 'stuck' or 'lost' one is a finding
  function drivePilot(P, dt) {
    if (!driving) return null;   // finished earlier in this frame's steps
    const { input, snap } = driving.pilot.step(P, dt);
    if (snap) {
      driveSnaps.push({ reason: snap.reason, x: snap.x, z: snap.z });
      patrolCar.setPose(snap);
    }
    if (driving.pilot.done) endDrive();
    return input;
  }
  function endDrive() {
    const { resolve } = driving;
    driving = null;
    resolve();
  }
  function startDrive(points, warp) {
    if (driving) endDrive();
    let resolve;
    const done = new Promise((resolved) => { resolve = resolved; });
    driving = { pilot: createAutopilot(createPath(points)), warp: Math.min(8, Math.max(1, Math.round(warp))), resolve, done };
  }
  let mapRoads = null;
  // a failed map.json fetch is not cached: the next streetPath() tries again (as loadJumpIndex does)
  const loadMapRoads = () => (mapRoads ??= fetchOk(`${DATA_URL}map.json`).then((response) => response.json()).then((map) => map.roads.map((road) => ({
    n: road.n, pts: Array.from({ length: road.p.length / 2 }, (_, k) => [road.p[2 * k], road.p[2 * k + 1]])
  }))).catch((error) => {
    mapRoads = null;
    throw error;
  }));

  // #1763: the page tests share one loaded page; `__poc.reset()` puts it back to what a fresh load gives (the car at the start pose
  // in the chase view, the look keys, no dialog or map open, no patrol, drive, flight, recording or teleport, the PoC's localStorage
  // keys and counters cleared) and resolves once the start tiles are settled again. What it cannot undo is caught by the state
  // fingerprint, which tests/poc_shared_page.py compares with the one taken after the fresh load.
  const patrolPanel = document.getElementById('patrol');
  const clearSpotLabel = () => {
    clearTimeout(spotLabelTimer);
    if (!spotLabel) return;
    spotLabel.textContent = '';
    spotLabel.classList.remove('show');
  };
  const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
  const startIdle = () => {
    const stats = streamer.stats();
    return stats.queued === 0 && stats.building === null;
  };
  // idle for several frames in a row: the streamer plans what to load a frame after the car (or the page) is in place, so a single
  // idle reading right after a teleport or a load can come before the planning has queued the rest of the ring
  const CALM_FRAMES = 6;
  async function settle() {
    for (let calm = 0; calm < CALM_FRAMES;) {
      await streamer.whenIdle();
      await nextFrame();
      calm = startIdle() ? calm + 1 : 0;
    }
  }
  function resetPlainState() {
    tramClock.freeze(null);
    car.resetTramHits();
    shownTramHits = 0;
    patrol.stop();
    patrol.clear();
    if (patrolPanel) patrolPanel.hidden = true;
    if (driving) endDrive();
    driveSnaps.length = 0;
    if (flight.on) toggleFly();
    if (jump.isOpen) jump.close();
    if (maps.mode === 'big') maps.toggle();
    maps.setFull(false);
    if (debug.on) debug.toggle();
    recorder.stop();
    input.clear();
    touch.clear();
    document.activeElement?.blur();
    window.scrollTo(0, 0);
    document.body.classList.remove('clean-view');
    heldView = null;
    for (const group of detailGroups()) {
      group.visible = true;
      group.getObjectByName('tile-trees')?.userData.setRealShadows(false);
    }
    look.time = 'golden';
    look.wet = false;
    look.rain = false;
    look.spot = 'Limmatquai';
    applyLook();
    rain.settle();   // no fading rain carried into the next test
    while (car.cameraLabel !== startCameraLabel) car.cycleCamera();
    if (elCamera) elCamera.textContent = startCameraLabel;
    sound.reset();
    hunt.reset();   // #2686: before the zh- key wipe below, so a restore() just after never sees stale state
    for (const key of Object.keys(window.localStorage)) if (key.startsWith('zh-')) window.localStorage.removeItem(key);
    signals.freeze(null);   // #1578: no pinned signal clock carried into the next test
    setSpeedEffect(freshSpeedEffect(), { silent: true });
    setTraffic(freshTraffic(), { silent: true });   // #2787: the fresh load's traffic (off in an automated browser)
    streamer.resetMaxBuildMs();
  }
  async function resetPage() {
    teleporting?.resolve(null);
    teleporting = null;
    streamer.prioritize(null);
    resetPlainState();
    await teleport(start);
    car.snapCamera();
    // a fresh load holds the tiles within the load distance only; the unload hysteresis would keep the ones a test visited
    streamer.setDistances({ ...distances, unload: distances.load, buildingsUnload: distances.buildingsLoad });
    await settle();
    streamer.setDistances(distances);
    await settle();
    setFacadeMode('derived');   // only now: a mode with no houses loaded is skipped (usableFacadeMode), and the ring was just rebuilt
    streamer.resetMaxBuildMs();
    clearSpotLabel();
    return stateFingerprint();
  }
  function stateFingerprint() {
    const stats = streamer.stats();
    const at = car.root.position;
    return buildFingerprint({
      backend: backendName(renderer),
      pose: { x: at.x, y: at.y, z: at.z, th: car.heading, speed: car.speed },
      tiles: stats.loaded, buildingsLayers: stats.layers.buildings, queued: stats.queued, building: stats.building,
      facadeMode: look.facade, time: look.time, wet: look.wet, rain: look.rain, spot: look.spot, camera: flight.on ? 'Flug' : car.cameraLabel,
      fly: flight.on, map: maps.mode, mapFull: maps.full, audio: sound.state, debug: debug.on,
      recording: recorder.recording, recordingsSaved: recorder.saved, driving: driving !== null, driveSnaps: driveSnaps.length,
      teleporting: teleporting !== null,
      patrol: { running: patrol.running, paused: patrol.paused, findings: patrol.findings.length, panelHidden: patrolPanel ? patrolPanel.hidden : true },
      jumpOpen: jump.isOpen, cleanView: document.body.classList.contains('clean-view'), spotLabel: spotLabel?.textContent ?? '',
      storageKeys: Object.keys(window.localStorage).filter((key) => key.startsWith('zh-')),
      maxBuildMs: stats.maxBuildMs, maxStepMs: stats.maxStepMs, viewport: { w: window.innerWidth, h: window.innerHeight }
    });
  }

  let renderedFrames = 0;

  // #1657: the horizon ring -- the hills around the frame and the Alps -- loads after the first rendered frame: the
  // loading overlay never waits for it, and a missing or broken file leaves the page running with one warning.
  // ?nohorizon=1 skips the fetch (the fps comparison's baseline).
  const horizonState = {
    loaded: false, ms: 0, bytes: 0, group: null,
    stats: { bands: [0, 0], ridges: 0, tris: 0, visible: false }
  };
  function loadHorizon() {
    if (new URLSearchParams(location.search).has('nohorizon')) return;
    fetch(`${DATA_URL}horizon.zhr`)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.arrayBuffer();
      })
      .then((buffer) => {
        const t0 = performance.now();
        const made = createHorizon(parseZhr(buffer), lighting, renderer.reversedDepthBuffer);
        made.applyPreset(look.time, lighting.activePreset);
        lighting.onPreset(made.applyPreset);
        scene.add(made.group);
        horizonState.group = made.group;
        horizonState.stats = made.stats();
        horizonState.ms = Math.round(performance.now() - t0);
        horizonState.bytes = buffer.byteLength;
        horizonState.loaded = true;
      })
      .catch((error) => {
        console.warn('Zürich: the horizon ring did not load; the frame edge keeps its haze.', error);
      });
  }

  // #2685: a straight tram for look shots, standing on the ground at a pose; the model module loads on first use.
  let tramPreview = null;
  async function showTramPreview(pose, options) {
    if (tramPreview) scene.remove(tramPreview);
    tramPreview = null;
    if (!pose) return null;
    const [{ buildTramPreview }, { tramPreviewDisplays }] = await Promise.all([import('./zuerich-tram-model.js'), import('./zuerich-tram-displays.js')]);
    tramPreview = buildTramPreview(undefined, materials, options);
    tramPreviewDisplays(tramPreview, materials, options?.display);
    tramPreview.position.set(pose.x, view.bridges.groundAt(pose.x, pose.z, Infinity), pose.z);
    tramPreview.rotation.y = -(pose.th ?? 0);
    scene.add(tramPreview);
    return tramPreview.userData.tram;
  }

  // The PoC's test hook: the smoke test waits for `ready`, reads `state()` and drives the look for screenshots.
  window.__poc = {
    ready: false,
    /** #1708: 'webgpu' or 'webgl', the backend the renderer runs on (a WebGPU page test refuses anything but 'webgpu'). */
    backend: backendName(renderer),
    setTime: (id) => {
      if (!TIME_PRESETS[id]) return;
      look.time = id;
      applyLook();
    },
    /** Wet roads without rain (`true`) or dry ones (`false`); either way it stops raining. */
    setWet: (wet) => {
      look.wet = Boolean(wet);
      look.rain = false;
      applyLook();
    },
    /** #2446: the ground's grain layers -- whether they are in, their edge in px, how many, and their GPU bytes with mips. */
    groundDetail: () => ({ loaded: groundDetail.loaded, size: groundDetail.size, layers: DETAIL_LAYERS.length, bytes: detailBytes(groundDetail.size) }),
    /** #2769: rain on (which makes the roads wet) or off (the roads stay as wet as they are). */
    setRain: (on) => {
      look.rain = Boolean(on);
      look.wet = look.wet || look.rain;
      applyLook();
    },
    /** #2769: the rain as drawn -- { on, amount (0 ... 1, fading), shown, inScene (its meshes in the scene), updates (frames it
     * worked), streaks, spray (live puffs), shelter }; `settle()` skips the fade, `tune()` is the look's debug knobs. */
    rain: { stats: rain.stats, settle: rain.settle, tune: rain.tune },
    /** #2846: the grass. `on` is false with `?grass=0`; `stats()` -> { shown, inReach, profile, layers, blades, draws, bladeBytes, fieldBytes, greenBytes (the loaded tiles' green maps),
     * field }; `show(on)` hides or shows the blades and the ground's tint on a live page; `cellAt(x, z)` is the field's cell as the blades read it, `greenAt(x, z)` the tile's green map
     * there ([green, growth] or null); `tune()` the look's debug knobs. */
    grass: {
      on: grassOn,
      stats: () => (grass ? { ...grass.stats(), greenBytes: world.loadedIds().filter((id) => world.tile(id)?.green).length * GREEN_BYTES } : null),
      show: (on) => grass?.show(on),
      cellAt: (x, z) => grass?.cellAt(x, z) ?? null,
      greenAt: (x, z) => grass?.greenAt(x, z) ?? null,
      tune: (values) => grass?.tune(values) ?? null
    },
    /** #2769: what the lighting applied last, for the presets-unchanged check: sun, hemisphere, sky and cloud values. */
    lightingState: () => ({
      overcast: lighting.appliedOvercast, sunIntensity: lighting.sunLight.intensity, sunColor: lighting.sunLight.color.getHex(),
      hemiIntensity: lighting.hemiLight.intensity, hemiSky: lighting.hemiLight.color.getHex(), hemiGround: lighting.hemiLight.groundColor.getHex(),
      cloudCoverage: lighting.sky.cloudCoverage.value, cloudDensity: lighting.sky.cloudDensity.value, skyExposure: lighting.uSkyExposure.value,
      turbidity: lighting.sky.turbidity.value, rayleigh: lighting.sky.rayleigh.value, envIntensity: scene.environmentIntensity,
      interiorGlow: cityUniforms.uInteriorGlow.value, canyonBounce: cityUniforms.uCanyonBounce.value,
      skyTop: cityUniforms.uSkyTopColor.value.getHex(), skyHorizon: cityUniforms.uSkyHorizonColor.value.getHex()
    }),
    /** #1538: the jump directory -- open, its entries; the test reads the poses from it (jump.json; a house number has none). */
    jump: {
      load: loadJumpIndex,
      get index() { return jumpIndex; },
      numbersFor: (street) => jumpIndex.numbersFor(street),
      /** the pose an entry jumps to; a house number's needs its tiles loaded (null before), like the pick's pose */
      poseFor: (entry) => entry.pose ?? (entry.ref.kind === 'building' ? houseFrontPose(entry.ref) : streetEntryPose(entry.ref.street)),
      get open() { return jump.isOpen; }
    },
    /** #2686: the Brunnen-Sammler mode -- toggle() switches it, state() reads the counts the panel shows. */
    fountainHunt: { toggle: hunt.toggle, state: hunt.state },
    get facadeMode() {
      return look.facade;
    },
    get spot() {
      return look.spot;
    },
    get photoCount() { return totals().photoCount; },
    get derivedCount() { return totals().derivedCount; },
    get gwrMatchRate() { return matchRate(); },
    setFacadeMode,
    /** #1547: wall mesh name ("<tile> <mesh>") -> { buffers, attributes } (a WebGPU device binds at most 8 vertex buffers). */
    get wallSets() { return totals().wallSets; },
    /** #1547: ids of the houses drawn with their derived facade. */
    get derivedDrawn() { return totals().derivedDrawn; },
    /**
     * The landmark models: `state()` = id -> { status, bounds, triangles, panels, openings, wallSet }, `replaced` = id -> the OSM
     * building ids left out for it, `drawnBuildings()` = the ids of every building drawn as an OSM footprint in the loaded tiles,
     * `wings()`, `groundUnder(id)` = { min, max } of the terrain along the outlines (in loaded tiles) of the buildings the model replaces.
     */
    landmarks: {
      state: landmarks.state,
      replaced: landmarkReplaces,
      drawnBuildings: () => totals().houses.map((house) => house.id),
      /** id -> the building ids whose rest beside the model (remainders.json) is drawn; none for a model that did not load. */
      wings: () => {
        const drawn = new Set(totals().houses.map((house) => house.id));
        return Object.fromEntries(Object.entries(landmarkRemainders)
          .filter(([id]) => !missingLandmarks.has(id))
          .map(([id, parts]) => [id, [...new Set(parts.map((part) => part.of))].filter((buildingId) => drawn.has(buildingId))])
          .filter(([, ids]) => ids.length > 0));
      },
      groundUnder: groundUnderLandmark
    },
    /** #2685: the running trams -- how many are drawn, the drawn modules' poses, the car's hit count, and `freeze(seconds)`
     * to stand the tram clock at a time of day (null runs it on again) and, with `day` (ISO 1..7), on a weekday (#2723);
     * `timetable` is true when the real timetable drives the trams, false for the fixed headway. */
    trams: {
      get visible() { return trams.visible; },
      modules: () => trams.modules.map((module) => ({ ...module })),
      /** #2766: what every drawn tram shows, nearest first: `{ tram, line, colour, destination }`. */
      displays: () => trams.displays.map(({ tram, line, colour, destination }) => ({ tram, line, colour, destination })),
      get hits() { return car.tramHits; },
      get timetable() { return trams.timetable; },
      freeze: (seconds, day = null) => tramClock.freeze(seconds, day)
    },
    /** #1717: the churches selected from OSM: id -> { tile, status: 'idle' | 'loading' | 'loaded' | 'missing', triangles }. */
    churches: {
      state: () => Object.fromEntries(Object.entries(churchIndex.landmarks ?? {}).map(([id, entry]) => [id, {
        tile: entry.tile ?? homeTile(entry.bounds),
        status: churchStatus.get(id) ?? 'idle',
        triangles: churchTriangles.get(id) ?? 0
      }]))
    },
    /** #1572: the wall meshes and photo walls drawn in the current facade mode, by name. */
    shownWalls: () => [...buildingGroups()].flatMap(meshesIn).filter((mesh) => {
      for (let node = mesh; node; node = node.parent) if (!node.visible) return false;
      return /^(walls|photo) /.test(mesh.name);
    }).map((mesh) => mesh.name),
    /** #2217: what the touch controls hold right now ({ x stick, y stick, g ▲, b ▼ }); all zero when nothing is touched. */
    touch: () => ({ ...touch.state }),
    /** #1547: the car body's pitch and roll as drawn, and how far the car is from the nearest drivable road (R's target). */
    tilt: () => car.tilt,
    roadGap: () => {
      const target = resetPose(car.P, view.roadsNear(car.P.x, car.P.z, ROAD_REACH));
      return Math.hypot(target.x - car.P.x, target.z - car.P.z);
    },
    /** #1551: the autopilot drives the car along `points` ([[x, z], ...]) at `warp` (1 to 8) times real time; `driveDone()` resolves at its end. */
    drive: (points, warp = 1) => startDrive(points, warp),
    driveDone: () => driving?.done ?? Promise.resolve(),
    /** #1551: every snap the drives made so far ({ reason: 'uturn' | 'stuck' | 'lost', x, z }); a 'stuck' or 'lost' one is a finding. */
    driveSnaps: () => driveSnaps.map((snap) => ({ ...snap })),
    /** #1551: the car's pose without the cost of state(): { x, y, z, tile } (tile = the focus tile). */
    carPose: () => ({ x: car.root.position.x, y: car.root.position.y, z: car.root.position.z, tile: focusTile() }),
    /** #1551: where the world point (x, y, z) falls on the screen, in CSS pixels ({ x, y, ahead }). */
    project: (x, y, z) => {
      const point = new THREE.Vector3(x, y, z).project(camera);
      return { x: (point.x + 1) / 2 * window.innerWidth, y: (1 - point.y) / 2 * window.innerHeight, ahead: point.z < 1 };
    },
    /** #1551: the longest chain of the street `name`'s pieces in map.json (all of the frame's roads), as points; `maxGap` (m, default 1) joins pieces further apart. */
    streetPath: (name, maxGap) => loadMapRoads().then((roads) => streetPath(roads, name, maxGap)),
    /** Debug only (#1555): park trees with real-time shadows (true) or the ground blobs (false, the default), in every loaded tile. */
    parkTreeShadows: (on) => detailGroups().forEach((group) => group.getObjectByName('tile-trees')?.userData.setRealShadows(on)),
    /** Debug only: puts the car on a pose ({x, z, th}, the game's heading convention) through teleport; resolves once it stands there. */
    setPose: (pose) => teleport(pose),
    /** Debug only (#2685): shows a straight tram at `pose` ({x, z, th}, front along the heading) for look shots and resolves to its
     * { length, triangles }; null removes it. `options`: { display: { line, colour, destination }, doorSides, wireHeight }. */
    tramPreview: (pose, options) => showTramPreview(pose, options),
    /** #1551: the terrain height the world answers at (x, z) (a loaded tile's 4 m grid, else the coarse one). */
    heightAt: (x, z) => view.heightAt(x, z),
    /** #1989: what a car standing at (x, z) would stand on -- a deck, a street cutting's floor or bench, else the terrain. */
    groundAt: (x, z, hint = Infinity) => view.bridges.groundAt(x, z, hint),
    /** #2780: the solid props the car collides with within r of (x, z) on the level of y (default: the ground there): [{ kind, x, z, r, y0, y1 }]. */
    propsNear: (x, z, r, y = view.bridges.groundAt(x, z, Infinity)) => view.propRingsNear(x, z, r, y)
      .map(({ prop }) => ({ kind: prop.kind, x: prop.x, z: prop.z, r: prop.r ?? null, y0: prop.y0, y1: prop.y1 })),
    /** #2809: the motorway's look. `stats()` -> { loaded, waiting, tiles, shown, lineMetres, railMetres, gores, tapers, vertices, draws } over the loaded tiles; `heightsNear(x, z, r)` the heights the tiles' meshes have there; `show(on)` hides or shows every tile's (the frame-time comparison); `laneAt(x, z, level)` names the lane a point stands on. */
    motorway: {
      stats: () => {
        const infos = [...layers.detail.values()].map((group) => group.userData.motorway).filter(Boolean);
        const sum = (key) => infos.reduce((total, info) => total + info[key], 0);
        return { ...motorwayLayer.stats(), light: deviceProfile === 'light', lineMetres: sum('lineMetres'), railMetres: sum('railMetres'), gores: sum('gores'), tapers: sum('tapers'), vertices: sum('vertices'), draws: sum('draws') };
      },
      show: (on) => motorwayLayer.show(on),
      laneAt: (x, z, level = 0) => view.motorway?.laneAt(x, z, level, 0) ?? null,
      // { mesh name: [lowest, highest] } of the vertices the tiles' meshes have within `r` of (x, z)
      heightsNear: (x, z, r = 1.5) => {
        const found = {};
        for (const mesh of detailGroups().flatMap(meshesIn)) {
          const at = mesh.geometry.getAttribute('position');
          if (!at || mesh.isInstancedMesh) continue;
          for (let i = 0; i < at.count; i++) {
            if (Math.hypot(at.getX(i) - x, at.getZ(i) - z) > r) continue;
            const span = (found[mesh.name] ??= [Infinity, -Infinity]);
            span[0] = Math.min(span[0], at.getY(i));
            span[1] = Math.max(span[1], at.getY(i));
          }
        }
        return found;
      }
    },
    /** #1989: the names of the meshes the loaded tiles have drawn (`cutting-walls`, `tunnel-portals`, `roads` …). */
    meshNames: () => [...new Set(detailGroups().flatMap(meshesIn).map((mesh) => mesh.name))],
    /** #1551: resolves once the streamer has nothing left to load, build or fade. */
    waitTiles: () => streamer.whenIdle(),
    /**
     * #1551: the tiles -- `loaded` (ids whose detail is drawn), `queued`, `building` (the id being built, or null), `fade(id)`,
     * `facade(id)` (whether its photo walls and derived walls show; null where it has none or no buildings layer), `stats()`.
     */
    tiles: {
      get loaded() { return streamer.stats().loaded; },
      get queued() { return streamer.stats().queued; },
      get building() { return streamer.stats().building; },
      fade: (id) => ({ detail: fade.get(id, 'detail'), buildings: fade.get(id, 'buildings') }),
      facade: (id) => {
        const sets = layers.buildings.get(id)?.userData.facadeSets;
        return sets ? { photo: sets.photo.visible, derived: sets.derived ? sets.derived.visible : null } : null;
      },
      stats: tileStats,
      /** #1551: starts `stats().maxBuildMs` afresh, so a test measures what happens after its own warm-up. */
      resetMaxBuildMs: () => streamer.resetMaxBuildMs(),
      /** #1551: the rail stats of tile `id` ({ drawn, bridges, drawnMetres, sleepers, draws, meshes }), or null where it is not drawn. */
      rail: (id) => layers.detail.get(id)?.userData.rail?.stats ?? null,
      /** #1719: the squares of tile `id` ({ count, area } in m²), or null without a squares mesh / not loaded. */
      squares: (id) => layers.detail.get(id)?.userData.squares ?? null,
      /** #1903: the street lamps of tile `id` ({ real, posts, hanging }), or null where it is not loaded. */
      lamps: (id) => layers.detail.get(id)?.userData.lamps ?? null,
      /** #1720: the fountains of tile `id` ({ count, byKind, water }), or null without one / not loaded. */
      fountains: (id) => layers.detail.get(id)?.userData.fountains ?? null,
      /** #1551: the renderer's live geometries and textures (a load -> unload -> reload cycle must come back to the same counts). */
      memory: () => ({ ...renderer.info.memory }),
      /** #2593: the renderer's counts of the last frame; unlike stats().drawCalls they leave out what the camera culled. */
      render: () => ({ ...renderer.info.render }),
      /** Debug only (#2593): the far city's culling off and on again (the draw-call test's negative control). */
      cullFar,
      /** Debug only (#1551): hides or shows the detail layer of tile `id` (the seam test's negative control: a tile left out shows the sky). */
      hideDetail: (id, hidden) => {
        const group = layers.detail.get(id);
        if (group) group.visible = !hidden;
      },
      /** #1551: whether the far city's mesh of tile `id` is drawn (the tile's buildings layer is not fully there). */
      farShown: (id) => farMeshes.get(id)?.visible === true,
      /** #1551: whether box k of tile `id` in the far city is drawn (a landmark's replaced building's box is not). */
      farBox: (id, k) => {
        const mesh = farMeshes.get(id);
        return Boolean(mesh) && mesh.instanceMatrix.array.subarray(k * 16, k * 16 + 16).some((v) => v !== 0);
      }
    },
    /** #1551: frames rendered so far (a teleport that never settles would stop them). */
    get frames() { return renderedFrames; },
    /** #1657: the horizon ring -- { loaded, visible, bands: [band tris], ridges, tris, ms, bytes }; the optional
     * argument shows or hides the group (debug only, the GPU checks' negative control). */
    horizon: (shown) => {
      if (horizonState.group && shown !== undefined) horizonState.group.visible = Boolean(shown);
      return {
        ...horizonState.stats,
        visible: horizonState.group ? horizonState.group.visible : false,
        loaded: horizonState.loaded,
        ms: horizonState.ms,
        bytes: horizonState.bytes
      };
    },
    /** #1657: the live scene fog ({ density, color }), for the presets-unchanged check. */
    fog: () => ({ density: scene.fog.density, color: '#' + scene.fog.color.getHexString() }),
    /** Debug only (#1657): shows or hides one part of the horizon ('band-0', 'band-1', 'curtains'), like hideDetail. */
    horizonPart: (name, shown) => {
      const mesh = horizonState.group?.children.find((part) => part.name === `horizon-${name}`);
      if (mesh) mesh.visible = Boolean(shown);
      return mesh ? mesh.name : null;
    },
    /** Debug only (#1572): holds the camera at `eye` looking at `target` ({x, y, z} each) for close-up shots; null lets it follow again. */
    lookFrom: (eye, target) => {
      heldView = eye && target ? { eye, target } : null;
      if (!heldView) car.snapCamera();
    },
    /** #1537: the recording -- start or stop it like the § key; `state().recording` says whether it runs. */
    record: (on) => (on ? recorder.start() : recorder.stop()),
    /** #2418: the debug metre grid -- K or the debug window's switch; remembered across a reload, off at a fresh visit. */
    get grid() { return gridOn; },
    set grid(on) { setMetreGrid(on); },
    /** #2472: the grid's road-edge posts -- shown, how many are drawn, their stats and the distinct colours they wear.
     * Named roadEdgeGap: `roadGap()` (above) is how far the car is from the nearest drivable road, R's target. */
    roadEdgeGap: {
      get shown() { return posts.shown; },
      get count() { return posts.count; },
      stats: () => posts.stats(),
      samples: () => posts.samples(),
      colours: () => posts.colours()
    },
    /** #2735: the Bodengitter in the debug window -- its switch (`on`, remembered), what is drawn now (segments and posts, both 0
     * while it is off or the window shut), the nearest edges' gap stats, and how many rebuilds ran and how long the last took. */
    groundGrid: {
      get on() { return groundGridOn; },
      set on(value) { setGroundGridOn(value); },
      get segments() { return groundGrid.segments; },
      get posts() { return groundGrid.posts; },
      get stats() { return groundGrid.stats; },
      get builds() { return groundGrid.builds; },
      get lastBuildMs() { return groundGrid.lastBuildMs; },
      get maxSliceMs() { return groundGrid.maxSliceMs; }
    },
    /** #1535: the patrol -- running, paused, progress, findings (newest first), counts; start, stop, pause, resume, show. */
    patrol,
    /** Debug only: the water surface (null on land) and the terrain under it at (x, z); the river test uses it. */
    waterAt: (x, z) => ({ water: waterLevelAt(view.water, x, z), ground: view.heightAt(x, z) }),
    /** Debug only (#1553): the number of sleepers drawn within r metres of (x, z), over the loaded tiles. */
    railNear: (x, z, r) => sumOf(detailGroups(), (group) => group.userData.rail?.sleepersNear(x, z, r) ?? 0),
    /** Debug only (#1553): the sleepers in the chunks within reach of the camera, over the loaded tiles. */
    railShown: () => sumOf(detailGroups(), (group) => group.userData.rail?.sleepersShown() ?? 0),
    /**
     * #1578: the traffic lights. `count()` -> { sets, heads, pedHeads, stopLines, discs } of the loaded tiles; `phase(setId)` -> the set's
     * { axis0, axis1, ped } now; `freeze(t | null)` pins the signal clock to `t` seconds (null releases it); `lampAt(index, tileId)` -> the
     * lit lamps of that tile's head as drawn ('red', 'red+amber', 'amber', 'green'), null if not loaded; `mastFoot(index, tileId)` -> { x, y, z } where that head's mast stands; `nearest(x, z, reach)` -> the
     * nearest set { id, kind, distance, phase }; `heads(tileId)` -> the loaded tile's heads in instance order.
     */
    /** The chase camera's speed effect: `set(on)`, `on`, and the field of view now (degrees). */
    speedView: {
      set: (on) => setSpeedEffect(on, { silent: true }),
      get on() { return car.speedEffect; },
      get fov() { return camera.fov; }
    },
    /** #2787: the car traffic -- `set(on)` (a promise: resolves when the network is loaded), `on`, `stats()`, `snapshot()` (every car: pose,
     * size, level, speed, lane, why it waits), `sim()` (the pure simulation, for the checks), `net()`, `clear()`. */
    traffic: {
      set: (on) => setTraffic(on, { silent: true }),
      get on() { return carTraffic.on; },
      stats: () => carTraffic.stats(),
      snapshot: () => carTraffic.snapshot(),
      sim: () => carTraffic.sim,
      net: () => carTraffic.net,
      /** #2787: the cost of the drawn frame that vsync cannot hide: `n` renders of the frame as it stands (one scene state, no loop step between), the
       * queue waited on at the end; resolves with the GPU+submit milliseconds per render. */
      renderBench: async (n = 30) => {
        const device = renderer.backend?.device;
        const t0 = performance.now();
        for (let i = 0; i < n; i++) renderPipeline.render();
        if (device?.queue?.onSubmittedWorkDone) await device.queue.onSubmittedWorkDone();
        return (performance.now() - t0) / n;
      }
    },
    signals: {
      count: signals.count, phase: signals.phase, freeze: signals.freeze, lampAt: signals.lampAt, mastFoot: signals.mastFoot, nearest: signals.nearest,
      heads: (id) => layers.detail.get(id)?.userData.signals?.heads ?? null
    },
    /** #2783: the lane network's debug view (?lanes=1): `stats()` -> { loaded, parseMs, laneCount, lanes, movements, posts, builds, lastBuildMs } or null when it is off; `net()` -> the parsed network. */
    lanes: { stats: () => laneView?.stats() ?? null, net: () => laneView?.net() ?? null },
    /** #1763: back to the state of a fresh load (the start pose, look, no dialog or patrol, counters cleared); resolves with `stateFingerprint()` once the start tiles are settled. */
    reset: resetPage,
    /** #1763: resolves once the streamer has been idle for several frames in a row (`waitTiles` can resolve before the ring is queued). */
    settle,
    /** #1763: the page's state as plain data (car pose, loaded tiles, dialogs, counters, backend ...); two readings that differ name what a test left behind. */
    stateFingerprint,
    goToSpot: (name) => {
      const spot = spotForStreet(name);
      if (spot) goToSpot(spot);
    },
    state: () => {
      const built = totals();
      return {
        facadeMode: look.facade,
        spot: look.spot,
        tile: focusTile(),
        photoCount: built.photoCount,
        derivedCount: built.derivedCount,
        gwrMatchRate: matchRate(),
        roofKinds: roofKinds(),
        roofShapes: roofShapes(),
        roofMeshGap: roofMeshGap(),
        roofMeshes: [...new Set([...buildingGroups()].flatMap((group) => group.children.filter((mesh) => /Roof$/.test(mesh.name)).map((mesh) => mesh.name)))],
        time: look.time,
        wet: look.wet,
        rain: look.rain,
        roadWetness: cityUniforms.uRoadWetness.value,
        buildings: tileStats().buildings,
        roads: sumOf(loadedRecords(), (record) => record.data.roads.length),
        lamps: lampSpots().length,
        parks: sumOf(loadedRecords(), (record) => record.data.parks.length),
        parkTrees: sumOf(loadedRecords(), (record) => record.data.parkTrees.length),
        rail: railTotals(),
        driving: driving !== null,
        car: carLoaded ? 'bulldog' : 'none',
        recording: recorder.recording,
        recordMime: recorder.mime,
        recordingsSaved: recorder.saved,
        recordBytes: recorder.bytes,
        recordSavedBytes: recorder.savedBytes,
        fly: flight.on,
        eye: flight.eye,
        camera: flight.on ? 'Flug' : car.cameraLabel,
        position: { x: car.root.position.x, y: car.root.position.y, z: car.root.position.z },
        // #1590: whether the car is inside a road tunnel tube right now (the Ulmbergtunnel drive asserts it)
        inTunnel: view.tunnels.inTube(car.root.position.x, car.root.position.z, car.root.position.y),
        speed: car.speed,
        heading: car.heading,
        speedKmh: car.speedKmh,
        map: maps.mode,
        mapFull: maps.full,
        mapShown: maps.shown,
        mapSharp: maps.sharp,
        audio: sound.state,
        engineMuted: sound.muted,
        debug: debug.on,
        debugBuilding: debug.on ? debug.building.id : null,
        debugLandmarks: debug.on ? debug.landmarkLabels : null,
        debugMark: debug.building,
        lookBack: car.lookBack || flight.lookBack
      };
    }
  };
  // #1553: what the loaded tiles' rail holds: the tracks of their data (a ground track crossing a tile edge is a piece in each tile it
  // reaches, a bridge track is whole in its home tile) and what their rail groups drew (sleepers, draw calls, meshes)
  function railTotals() {
    const tracks = loadedRecords().flatMap((record) => record.data.rail?.tracks ?? []);
    const ground = tracks.filter((track) => track.kind === 'ground');
    const stats = detailGroups().map((group) => group.userData.rail?.stats).filter(Boolean);
    const total = (key) => stats.reduce((sum, one) => sum + (one[key] ?? 0), 0);
    return {
      drawn: ground.length, bridges: tracks.length - ground.length, drawnMetres: Math.round(ground.reduce((sum, track) => sum + track.ownMetres, 0) * 10) / 10,
      sleepers: total('sleepers'), drawCalls: total('draws'), meshes: [...new Set(stats.flatMap((one) => one.meshes ?? []))]
    };
  }
  // the share of the loaded buildings that matched a GWR row, and how many roofs each kind of zuerich-roof-colours.js got
  function matchRate() {
    const groups = [...buildingGroups()];
    const count = sumOf(groups, (group) => group.userData.count);
    return count ? sumOf(groups, (group) => group.userData.matched) / count : 0;
  }
  function roofKinds() {
    const kinds = {};
    for (const group of buildingGroups()) {
      for (const [kind, n] of Object.entries(group.userData.roofKinds)) kinds[kind] = (kinds[kind] ?? 0) + n;
    }
    return kinds;
  }
  // #1661: how many baked roof meshes (rm) each roof name drew over the loaded tiles, and the largest |roofBase - wallTop| among them
  function roofShapes() {
    const shapes = {};
    for (const group of buildingGroups()) {
      for (const [shape, n] of Object.entries(group.userData.roofShapes)) shapes[shape] = (shapes[shape] ?? 0) + n;
    }
    return shapes;
  }
  function roofMeshGap() {
    let gap = 0;
    for (const group of buildingGroups()) gap = Math.max(gap, group.userData.roofMeshGap ?? 0);
    return gap;
  }

  setStatus('Erstes Bild …');
  await renderer.compileAsync(scene, camera);
  let lastTime = performance.now();
  let elapsed = 0;
  let frames = 0;
  let fpsTimer = 0;
  let warmedUp = false;
  let heldView = null;
  let lastEye = null;
  const still = { x: 0, z: 0 };

  // #1551: where the tiles are wanted -- the car, or the flying camera -- and how fast it moves (focusAhead looks 2 s ahead)
  function focusVelocity(dt) {
    if (!flight.on) {
      lastEye = null;
      return { x: car.P.vx, z: car.P.vz };
    }
    const eye = flight.eye;
    const velocity = lastEye ? { x: (eye.x - lastEye.x) / dt, z: (eye.z - lastEye.z) / dt } : still;
    lastEye = eye;
    return velocity;
  }

  renderer.setAnimationLoop((now) => {
    const rawDt = (now - lastTime) * 0.001;
    lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
    elapsed += dt;
    if (teleporting) return stepTeleport();
    buildBudget.record(rawDt * 1000);

    flight.step(dt, input);
    // #2685: a patrol or a scripted drive's findings must not depend on the time of day, so trams stay off for them
    const frameNow = Date.now();
    if (patrol.drive ?? driving) trams.hide();
    else trams.update(flight.on ? flight.eye : car.root.position, tramClock.seconds(frameNow), tramClock.day(frameNow));
    const pilot = patrol.drive ?? (driving ? drivePilot : null);
    car.update(dt, flight.on ? flight.idle : input, pilot, patrol.drive ? patrolOptions.warp : (driving?.warp ?? 1), carTouch());
    if (!flight.on && !pilot) hunt.step(car.root.position.x, car.root.position.z);   // #2686
    if (car.tramHits > shownTramHits) showSpotLabel(tramHitText(currentLang(), car.tramHits));   // #2685
    shownTramHits = car.tramHits;
    patrol.observe(dt);
    if (flight.on) {
      setFov(camera, CAMERA_FOV);   // the speed effect belongs to the car
      flight.applyCamera(camera, dt, input);
    } else car.applyCamera(camera, dt);
    if (heldView) {
      setFov(camera, CAMERA_FOV);
      camera.position.set(heldView.eye.x, heldView.eye.y, heldView.eye.z);
      camera.lookAt(heldView.target.x, heldView.target.y, heldView.target.z);
    }
    // #2661: this frame's finding shot -- the first queued finding with a camera of its own is aimed at the finding, so
    // the canvas of this render (the snapshot) shows the defect instead of the chase view behind the car. One frame only:
    // the queue empties right after the render and car.applyCamera recomputes the chase camera every frame, so there is
    // nothing to restore; a frame without findings is untouched. Several findings in one frame share the first shot, as
    // they share the snapshot.
    const findingShot = patrolPending.length > 0 ? patrolPending.find((queued) => queued.shot) : null;
    if (findingShot) {
      setFov(camera, CAMERA_FOV);
      camera.position.set(findingShot.shot.eye.x, findingShot.shot.eye.y, findingShot.shot.eye.z);
      camera.lookAt(findingShot.shot.target.x, findingShot.shot.target.y, findingShot.shot.target.z);
    }
    streamer.update(focusAhead(flight.on ? flight.eye : car.root.position, focusVelocity(dt)));
    streamer.tick(buildBudget.budgetMs());
    debug.tick(now);
    updateGroundGrid();
    if (gridOn) posts.update(car.root.position.x, car.root.position.z, view);
    else posts.hide();
    sound.update(dt);
    sound.listen(camera.position, camera.getWorldDirection(listenerForward));
    maps.draw({ x: flight.viewpoint.root.position.x, z: flight.viewpoint.root.position.z, th: flight.viewpoint.heading });
    lampLights.update(elapsed, car.root.position, lampSpots);
    signals.update();   // #1578: the lamps of the loaded tiles, at most every 0.25 s
    // #2787: the traffic follows the car or the flying camera; a patrol or a scripted drive's findings must not depend on it
    if (patrol.drive ?? driving) carTraffic.hide();
    else if (carTraffic.on) {
      camera.updateMatrixWorld();
      trafficMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      trafficFrustum.setFromProjectionMatrix(trafficMatrix, renderer.coordinateSystem);
      const at = flight.on ? flight.eye : car.root.position;
      carTraffic.update(dt, { x: at.x, y: at.y, z: at.z }, camera.position, isNightPreset(look.time), { x: car.P.x, y: car.P.y, z: car.P.z, th: car.P.th, vx: car.P.vx, vz: car.P.vz });
    }
    laneView?.update(car.root.position);   // #2783
    lighting.update(flight.on ? flightShadowRange(flight.eye.agl) : driveShadowRange(car.root.position.y));
    rain.update(dt, flight.on);   // #2769: nothing but a test while it does not rain
    grass?.update();   // #2846: where the blades' squares lie, and some cells of their field
    for (const group of layers.detail.values()) {
      group.userData.rail?.update(camera.position);
      if (group.userData.nearCrowns) showNearCrowns(group.userData.nearCrowns, camera.position);   // #2847
    }
    renderPipeline.render();
    renderedFrames++;
    if (anomalyPending) {   // #2419: X was pressed -- the canvas of this very render is the report's snapshot
      anomalyPending = false;
      fileAnomaly();
    }
    if (patrolPending.length > 0) {   // #2631: findings of this frame -- the canvas of this very render is their snapshot
      sendPatrolReports(patrolPending.splice(0, patrolPending.length)).catch(() => { /* never into the loop */ });
    }

    if (!warmedUp) {
      warmedUp = true;
      // #2593: the first frame is drawn, so every far tile was compiled and uploaded behind the overlay -- culling may start
      cullFar(true);
      window.__poc.ready = true;
      if (loadingOverlay) loadingOverlay.classList.add('hidden');
      loadHorizon();   // #1657: after the first frame, never holding the overlay for it
      hunt.restore();   // #2686: whether the Brunnen-Sammler mode was left on
    }

    frames++;
    fpsTimer += Math.max(0, rawDt);
    if (fpsTimer >= 0.25) {
      if (elFps) elFps.textContent = String(Math.round(frames / fpsTimer));
      if (elSpeed) elSpeed.textContent = String(Math.round(flight.on ? flight.speedKmh : car.speedKmh));
      frames = 0;
      fpsTimer = 0;
    }
  });
}

// Start the renderer only with a real WebGPU adapter: three's WebGPURenderer would silently fall back to WebGL2.
// `?webgl=1` is the test and comparison hook that takes the WebGL2 backend on purpose.
async function startWithGate() {
  if (wantsForcedWebGL(location.search) || (await hasWebGPU(navigator))) return initApp();
  document.getElementById('loading-overlay')?.classList.add('hidden');
  document.getElementById('no-webgpu')?.removeAttribute('hidden');
}

startWithGate();
