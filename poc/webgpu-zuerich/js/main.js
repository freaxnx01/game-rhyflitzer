// PoC Zürich (#1485), copied from poc/webgpu-sisseln/ (#987): builds Zürich Altstadt out of the game's own map data and renders it with three's WebGPURenderer,
// using the look of the New York PoC (poc/webgpu/, MIT (c) Mr.doob). The game itself is untouched.
import * as THREE from 'three/webgpu';
import { pass, mrt, output, normalView, positionView, metalness, roughness, vec2, smoothstep } from 'three/tsl';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { ClusteredLighting } from 'three/addons/lighting/ClusteredLighting.js';
import { parseMmh } from '../../../worlds.js';
import { SLICE, MARGIN, expandBox, sliceWorld } from './zuerich-slice.js';
import { LightingSystem, TIME_PRESETS } from './lighting.js';
import { createPostProcessing } from './post-processing.js';
import { cityUniforms } from './zuerich-materials.js';
import { buildGround } from './zuerich-ground.js';
import { heightAt } from './zuerich-geom.js';
import { buildRoads } from './zuerich-roads.js';
import { prepareWater, waterLevelAt } from './zuerich-water.js';
import { createBridges } from './zuerich-bridges.js';
import { markWaterCrossings } from './zuerich-crossings.js';
import { buildBridgeStructures } from './zuerich-bridge-mesh.js';
import { prepareRail } from './zuerich-rail.js';
import { buildRail } from './zuerich-rail-mesh.js';
import { buildBuildings } from './zuerich-buildings.js';
import { createLandmarks, LANDMARKS_URL } from './zuerich-landmarks.js';
import { splitReplaced, remainderBuildings, landmarksInBox } from './zuerich-landmark-plan.js';
import { parseFacadeParams, nextFacadeMode, usableFacadeMode } from './zuerich-facade-params.js';
import { buildTrees, buildParkTrees } from './zuerich-trees.js';
import { parseParks, parksInBox } from './zuerich-parks.js';
import { createCar, createDriveInput } from './zuerich-car.js';
// PoC Zürich: the start pose, the facade mode and the comparison spots
import { startPose } from './zuerich-start.js';
import { SPOTS, spotForCode, spotForStreet, spotHints } from './zuerich-spots.js';
import { createMaps } from './zuerich-map.js';
import { beamTarget, resetPose, ROAD_REACH } from './zuerich-beam.js';
import { viewFromSlice } from './zuerich-worldview.js';
import { buildIndex, poseFor } from './zuerich-jump.js';
import { prepareDistricts } from './zuerich-districts.js';
import { createJumpDialog } from './zuerich-jump-ui.js';
import { createSound } from './zuerich-sound.js';
import { driveInput } from './zuerich-drive.js';
import { createDebugPanel } from './zuerich-debug.js';
import { createPatrol } from './zuerich-patrol.js';
import { createFindingMark } from './zuerich-patrol-mark.js';
import { patrolParams } from './zuerich-patrol-route.js';
import { createRecorder, recordKeyAction } from './zuerich-record.js';
import { createFlight } from './zuerich-flight.js';
import { createFullscreenButton } from './zuerich-fullscreen.js';
import { isDebugKey } from '../../../debug.js';
import { hasWebGPU, wantsForcedWebGL } from './poc-gate.js';
import { nextTimePreset, roadWetness, isLookKey } from './poc-look.js';
import { isNightPreset } from './poc-car.js';

// PoC Zürich: the world, its GWR sidecar and the facade photo index live next to the page
const WORLD_URL = '../../tests/fixtures/poc-zuerich/world.json';
const TERRAIN_URL = '../../tests/fixtures/poc-zuerich/terrain.mmh';
const GWR_URL = '../../tests/fixtures/poc-zuerich/gwr.json';
const PHOTOS_URL = './facades/photos.json';
const FACADE_PARAMS_URL = './data/facade-params.json';
const META_URL = '../../tests/fixtures/poc-zuerich/meta.json';
const PARKS_URL = '../../tests/fixtures/poc-zuerich/parks.json';
const DISTRICTS_URL = '../../tests/fixtures/poc-zuerich/districts.json';   // #1569: optional; without it the jump directory has no Kreis/Quartier
const STATIONS_URL = '../../tests/fixtures/poc-zuerich/stations.json';   // #1568: optional; without it the jump directory has no Bahnhöfe
const SPOT_LABEL_MS = 2000;

const TIME_LABELS = {
  golden: 'Golden Hour',
  midday: 'Mittag',
  twilight: 'Blaue Stunde',
  midnight: 'Nacht'
};

const FACADE_LABELS = { photo: 'Foto', derived: 'Abgeleitet', procedural: 'Prozedural' };

// PoC Zürich: an optional JSON side file; a 404 or a bad body is an empty object, the page then goes without it.
async function loadOptionalJson(url) {
  try {
    const response = await fetch(url);
    return response.ok ? await response.json() : {};
  } catch {
    return {};
  }
}

async function loadWorld(setStatus) {
  setStatus('Karte und Gelände werden geladen …');
  const [worldResponse, terrainResponse] = await Promise.all([fetch(WORLD_URL), fetch(TERRAIN_URL)]);
  if (!worldResponse.ok) throw new Error(`${WORLD_URL}: ${worldResponse.status}`);
  if (!terrainResponse.ok) throw new Error(`${TERRAIN_URL}: ${terrainResponse.status}`);
  const [world, terrainBuffer, gwr, photos, facadeParams, meta, parks, stations, districts, landmarkIndex, landmarkReplaces, landmarkRemainders] = await Promise.all([
    worldResponse.json(), terrainResponse.arrayBuffer(), loadOptionalJson(GWR_URL), loadOptionalJson(PHOTOS_URL),
    loadOptionalJson(FACADE_PARAMS_URL), loadOptionalJson(META_URL), loadOptionalJson(PARKS_URL), loadOptionalJson(STATIONS_URL),
    loadOptionalJson(DISTRICTS_URL), loadOptionalJson(`${LANDMARKS_URL}index.json`), loadOptionalJson(`${LANDMARKS_URL}replaces.json`),
    loadOptionalJson(`${LANDMARKS_URL}remainders.json`)
  ]);
  return { landmarkIndex, landmarkReplaces, landmarkRemainders, world, terrain: parseMmh(terrainBuffer), gwr, photos, facadeParams: parseFacadeParams(facadeParams), meta, parks: parseParks(parks), stations: stations.stations, districts: prepareDistricts(districts) };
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

async function initApp() {
  const container = document.getElementById('canvas-container');
  const loadingOverlay = document.getElementById('loading-overlay');
  const loadingStatus = document.getElementById('loading-status');
  const setStatus = (text) => {
    if (loadingStatus) loadingStatus.textContent = text;
  };
  // Let the status line paint before the next stage blocks the main thread.
  const breathe = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

  const { world, terrain, gwr, photos, facadeParams, meta, parks, stations, districts, landmarkIndex, landmarkReplaces, landmarkRemainders } = await loadWorld(setStatus);
  // the landmark models load from here on, beside everything below; they are put into the scene after the houses.
  // index.json also lists models outside the slice (Prime Tower, Mobimo Tower: no ground there yet, #1551); those are not loaded.
  const landmarks = createLandmarks(landmarksInBox(landmarkIndex, SLICE));
  setStatus('Zürich wird ausgeschnitten …');
  await breathe();
  // sliceWorld clips to SLICE plus MARGIN; the terrain spans the same outer box, so nothing floats past its edge.
  const slice = sliceWorld(world);
  const box = expandBox(SLICE, MARGIN);
  // #1555: the OSM parks and squares (lawn or gravel ground) and their trees
  const { parks: parkAreas, trees: parkTreeSpots } = parksInBox(parks, box);
  slice.parks = parkAreas;

  const renderer = createRenderer(container);
  await renderer.init();

  const scene = new THREE.Scene();
  setStatus('Himmel und Licht …');
  await breathe();
  const lighting = new LightingSystem(scene, renderer);

  // #1545: roads and squares over the water without a bridge tag (the Rathausbrücke) become bridges, their banks read before
  // the bed is carved. Then the water: one level per river and its bed carved into the terrain, before anything samples it (#1511).
  slice.roads = markWaterCrossings(slice.roads, slice.water, (x, z) => heightAt(terrain, x, z));
  slice.water = prepareWater(slice, terrain);
  const bridges = createBridges(slice.roads, terrain);
  slice.rail = prepareRail(world, slice, terrain);   // #1553: before the ground, which is paved along the tracks

  setStatus('Gelände, Rhein und Bäche …');
  await breathe();
  buildGround(scene, slice, terrain, box);

  setStatus('Strassen und Laternen …');
  await breathe();
  const roads = buildRoads(scene, slice, terrain, bridges);
  buildBridgeStructures(scene, bridges.pieces, terrain, bridges.areas);
  const rail = buildRail(scene, slice.rail, terrain);

  setStatus('Häuser und Fassaden …');
  await breathe();
  // The OSM buildings a landmark model stands in for are not drawn (they stay in the slice: the car still hits their outlines,
  // the jump directory and the maps still know them); one whose model does not load is built after all.
  const { kept, replaced } = splitReplaced(slice.buildings, landmarkReplaces);
  const buildings = buildBuildings(scene, { ...slice, buildings: kept }, terrain, { gwr, photos, facadeParams });
  await buildings.ready;
  const standIns = [];
  // What a replaced outline has beside its model (remainders.json: the museum's 2016 wing) is a building again, by landmark.
  const wings = new Map(Object.entries(remainderBuildings(slice.buildings, landmarkRemainders))
    .map(([id, list]) => [id, buildBuildings(scene, { ...slice, buildings: list }, terrain, { gwr, photos, facadeParams })]));

  setStatus('Wald …');
  await breathe();
  const trees = buildTrees(scene, slice, terrain);
  const parkTrees = buildParkTrees(scene, parkTreeSpots, terrain);

  setStatus('Auto …');
  await breathe();
  const view = viewFromSlice(slice, terrain, bridges);   // #1551: what the car, the flight and the beam ask of the world
  const car = createCar(scene, view, startPose(slice.roads, 'Limmatquai'));
  const carLoaded = await car.load();
  const input = createDriveInput();

  const camera = new THREE.PerspectiveCamera(55, window.innerWidth / window.innerHeight, 0.3, 6000);
  car.applyCamera(camera, 1);

  setStatus('Spiegelungen und Bloom …');
  await breathe();
  const { renderPipeline, colorGrade } = createPipeline(renderer, scene, camera);

  const look = { time: 'golden', wet: false, facade: 'derived', spot: 'Limmatquai' };
  const elTime = document.getElementById('hud-time');
  const elWet = document.getElementById('hud-wet');
  const elFps = document.getElementById('hud-fps');
  const elSpeed = document.getElementById('hud-speed');
  const elCamera = document.getElementById('hud-camera');
  const elFacade = document.getElementById('hud-facade');

  function applyLook() {
    const night = isNightPreset(look.time);
    lighting.applyPreset(look.time);
    colorGrade.applyPreset(look.time);
    cityUniforms.uRoadWetness.value = roadWetness(TIME_PRESETS[look.time].roadWetness, look.wet);
    roads.setNight(night);
    car.setNight(night);
    if (elTime) elTime.textContent = TIME_LABELS[look.time];
    if (elWet) elWet.textContent = look.wet ? 'nass' : 'trocken';
  }
  applyLook();
  if (elCamera) elCamera.textContent = car.cameraLabel;

  // PoC Zürich: Shift+F cycles the Limmatquai facades Foto, Abgeleitet (#1504), Prozedural; a mode without houses is skipped
  const facadeCounts = { photo: buildings.photoCount, derived: buildings.derivedCount };
  function setFacadeMode(mode) {
    look.facade = usableFacadeMode(mode, facadeCounts);
    buildings.setFacadeMode(look.facade);
    for (const built of [...standIns, ...wings.values()]) built.setFacadeMode(look.facade);
    if (elFacade) elFacade.textContent = FACADE_LABELS[look.facade];
  }
  setFacadeMode(look.facade);
  landmarks.addTo(scene, (x, z) => heightAt(terrain, x, z), (id) => {
    const standIn = buildBuildings(scene, { ...slice, buildings: replaced.get(id) ?? [] }, terrain, { gwr, photos, facadeParams });
    standIn.setFacadeMode(look.facade);
    standIns.push(standIn);
    if (wings.has(id)) wings.get(id).group.visible = false;   // the whole outline stands again
  });
  // #1494: Shift+F also says what it switched to, in the fading label the spots use
  function facadeMessage() {
    return look.facade === 'procedural'
      ? 'Fassaden: Prozedural'
      : `Fassaden: ${FACADE_LABELS[look.facade]} (${facadeCounts[look.facade]} Häuser am Limmatquai)`;
  }
  const spotLabel = document.getElementById('spot-label');
  let spotLabelTimer = 0;
  function showSpotLabel(name) {
    if (!spotLabel) return;
    spotLabel.textContent = name;
    spotLabel.classList.add('show');
    clearTimeout(spotLabelTimer);
    spotLabelTimer = setTimeout(() => spotLabel.classList.remove('show'), SPOT_LABEL_MS);
  }
  function goToSpot(spot) {
    look.spot = spot.street;
    car.setPose(startPose(slice.roads, spot.street));
    showSpotLabel(spot.name);
  }
  const hintSpots = document.getElementById('hint-spots');
  if (hintSpots) hintSpots.innerHTML = spotHints().map((hint) => `<span class="hint"><kbd>${hint.key}</kbd> ${hint.text}</span>`).join(' · ');

  // #1547: R puts the car upright and stopped on the nearest drivable road, heading along it; nothing while flying
  function resetCar() {
    if (flight.on) return;
    car.setPose(resetPose(car.P, view.roadsNear(car.P.x, car.P.z, ROAD_REACH)));
    showSpotLabel('Zurückgesetzt');
  }

  // #1531: a double-click on a map beams the car to that point (snapped to a road); the M map closes after it
  function beamTo(point) {
    const target = beamTarget(point, view);
    if (!target) return showSpotLabel('Hier kann nicht gebeamt werden');
    car.setPose(target);
    showSpotLabel(`Gebeamt: ${target.name ?? 'freies Gelände'}`);
    if (maps.mode === 'big') maps.toggle();
  }

  createFullscreenButton(document.getElementById('fs-toggle'));

  // #1538: J opens the jump directory: spots, landmarks, stations and streets (house numbers in a second step), jumped to with the same beam as the map
  const jumpIndex = buildIndex(slice, stations, districts);
  const jump = createJumpDialog({
    root: document.getElementById('jump'), input: document.getElementById('jump-q'), list: document.getElementById('jump-list'),
    chips: document.getElementById('jump-chips'), title: document.getElementById('jump-title'), filterLine: document.getElementById('jump-filter'),
    index: jumpIndex,
    onOpen: () => input.clear(),   // a drive key still held when the dialog opens must not stay "down"
    onPick: (entry) => {
      const pose = poseFor(entry, slice);
      if (!pose) return showSpotLabel('Hier kann nicht gesprungen werden');
      car.setPose(pose);
      showSpotLabel(entry.title ?? entry.label);
    }
  });

  // #1493: minimap and big map (M), the spots named on the big map
  const maps = createMaps({
    onBeam: beamTo, slice, box: SLICE, mini: document.getElementById('map-mini'), big: document.getElementById('map-big'),
    spots: SPOTS.map((spot) => ({ name: spot.name, ...startPose(slice.roads, spot.street) }))
  });
  // #1493: the debug window (F3 / Ctrl+D / ?debug=1)
  // #1536: while flying, the minimap, the big map and the debug window follow the flying camera, not the parked car
  const flight = createFlight({ car, view });
  const debug = createDebugPanel({ origin: meta.origin, slice, terrain, gwr, car: flight.viewpoint, renderer, scene, camera });
  // #1536: F lifts off from the parked car (the game's helicopter, heli.js) and F again lands back in the chase view
  function toggleFly() {
    const on = flight.toggle(camera);
    if (elCamera) elCamera.textContent = on ? 'Flug' : car.cameraLabel;
    showSpotLabel(on ? 'Flug: Leertaste steigen · Shift sinken · F landen' : 'Gelandet');
  }
  // #1537: § (the key left of 1) records the canvas as the game does (record.js); REC and the time show top left of the state panel
  const recorder = createRecorder({ canvas: renderer.domElement, indicator: document.getElementById('rec'), say: showSpotLabel });
  // #1535: the patrol (P or ?patrol=1&cx=..&cz=..&r=..): the car drives loops around a centre and the checks list what is off
  const patrolOptions = patrolParams(location.search);
  const patrol = createPatrol({
    slice, terrain, bridges, box, car, panel: document.getElementById('patrol'), say: showSpotLabel,
    houses: buildings.houses, facadeMode: () => look.facade,
    storage: window.localStorage, version: `v${window.GAME_VERSION ?? '?'} · Welt ${String(meta.built ?? '?').slice(0, 10)}`,
    mark: createFindingMark(scene, (x, z) => heightAt(terrain, x, z))
  });
  if (patrolOptions.on) patrol.start(patrolOptions);
  // #1493: engine sound from the game's sound.js; starts on the first key or pointer press
  const sound = createSound(car, () => {
    const drive = driveInput(flight.on ? flight.idle : input);
    return { gas: drive.gas, nitro: drive.nitro };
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
    else if (key === 'wet') look.wet = !look.wet;
    else if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    else if (event.code === 'KeyF' && event.shiftKey) {
      setFacadeMode(nextFacadeMode(look.facade, facadeCounts));
      return showSpotLabel(facadeMessage());
    }
    else if (event.code === 'KeyF') return toggleFly();
    else if (spotForCode(event.code)) return goToSpot(spotForCode(event.code));
    else if (event.code === 'KeyJ') {
      event.preventDefault();   // the J must not be typed into the search field it opens
      return jump.open();
    } else if (event.code === 'KeyM') return maps.toggle();
    else if (event.code === 'KeyP') return patrol.toggle({ r: patrolOptions.r });
    else if (event.code === 'KeyH') return document.body.classList.toggle('clean-view');
    else if (event.code === 'KeyV') {
      if (elCamera) elCamera.textContent = car.cycleCamera();
      return;
    } else return;
    applyLook();
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // The PoC's test hook: the smoke test waits for `ready`, reads `state()` and drives the look for screenshots.
  window.__poc = {
    ready: false,
    setTime: (id) => {
      if (!TIME_PRESETS[id]) return;
      look.time = id;
      applyLook();
    },
    setWet: (wet) => {
      look.wet = Boolean(wet);
      applyLook();
    },
    /** #1538: the jump directory -- open, its entries and the missing landmarks; the test reads the poses from it. */
    jump: { index: jumpIndex, numbersFor: (street) => jumpIndex.numbersFor(street), poseFor: (entry) => poseFor(entry, slice), get open() { return jump.isOpen; } },
    get facadeMode() {
      return look.facade;
    },
    get spot() {
      return look.spot;
    },
    photoCount: buildings.photoCount,
    derivedCount: buildings.derivedCount,
    gwrMatchRate: buildings.gwrMatchRate,
    setFacadeMode,
    /** #1547: wall mesh name -> { buffers, attributes } (a WebGPU device binds at most 8 vertex buffers). */
    wallSets: buildings.wallSets,
    /** #1547: ids of the houses drawn with their derived facade (all of facade-params.json). */
    derivedDrawn: buildings.derivedDrawn,
    /**
     * The landmark models: `state()` = id -> { status, bounds, triangles, panels, openings, wallSet }, `replaced` = id -> the OSM
     * building ids left out for it, `drawnBuildings()` = the ids of every building that is drawn whole as an OSM footprint,
     * `wings()` = id -> the building ids whose rest beside the model is drawn, `groundUnder(id)` = { min, max } of the terrain
     * along the outlines of the buildings the model replaces.
     */
    landmarks: {
      state: landmarks.state,
      replaced: Object.fromEntries([...replaced].map(([id, list]) => [id, list.map((building) => building.id)])),
      drawnBuildings: () => [buildings, ...standIns].flatMap((built) => built.houses.map((house) => house.id)),
      wings: () => Object.fromEntries([...wings].filter(([, built]) => built.group.visible).map(([id, built]) => [id, built.houses.map((house) => house.id)])),
      groundUnder: (id) => {
        const heights = (replaced.get(id) ?? []).flatMap((building) => building.ring.map(([x, z]) => heightAt(terrain, x, z)));
        return { min: Math.min(...heights), max: Math.max(...heights) };
      }
    },
    /** #1572: the wall meshes and photo walls drawn in the current facade mode, by name. */
    shownWalls: buildings.shownWalls,
    /** #1547: the car body's pitch and roll as drawn, and how far the car is from the nearest drivable road (R's target). */
    tilt: () => car.tilt,
    roadGap: () => {
      const target = resetPose(car.P, view.roadsNear(car.P.x, car.P.z, ROAD_REACH));
      return Math.hypot(target.x - car.P.x, target.z - car.P.z);
    },
    /** Debug only (#1555): park trees with real-time shadows (true) or the ground blobs (false, the default); the fps check uses it. */
    parkTreeShadows: (on) => parkTrees.setRealShadows(on),
    /** Debug only: puts the car on a pose ({x, z, th}, the game's heading convention); the bridge test and the look shots use it. */
    setPose: (pose) => car.setPose(pose),
    /** Debug only (#1572): holds the camera at `eye` looking at `target` ({x, y, z} each) for close-up shots; null lets it follow again. */
    lookFrom: (eye, target) => {
      heldView = eye && target ? { eye, target } : null;
      if (!heldView) car.snapCamera();
    },
    /** #1537: the recording -- start or stop it like the § key; `state().recording` says whether it runs. */
    record: (on) => (on ? recorder.start() : recorder.stop()),
    /** #1535: the patrol -- running, paused, progress, findings (newest first), counts; start, stop, pause, resume, show. */
    patrol,
    /** Debug only: the water surface (null on land) and the terrain under it at (x, z); the river test uses it. */
    waterAt: (x, z) => ({ water: waterLevelAt(slice.water, x, z), ground: heightAt(terrain, x, z) }),
    /** Debug only (#1553): the number of sleepers drawn within r metres of (x, z). */
    railNear: rail.sleepersNear,
    railShown: rail.sleepersShown,
    goToSpot: (name) => {
      const spot = spotForStreet(name);
      if (spot) goToSpot(spot);
    },
    state: () => ({
      facadeMode: look.facade,
      spot: look.spot,
      photoCount: buildings.photoCount,
      derivedCount: buildings.derivedCount,
      gwrMatchRate: buildings.gwrMatchRate,
      roofKinds: buildings.roofKinds,
      roofMeshes: buildings.roofMeshes,
      time: look.time,
      wet: look.wet,
      roadWetness: cityUniforms.uRoadWetness.value,
      buildings: buildings.count,
      roads: slice.roads.length,
      lamps: roads.lampCount,
      trees: trees.count,
      parks: slice.parks.length,
      parkTrees: parkTrees.count,
      rail: rail.stats,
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
      speed: car.speed,
      heading: car.heading,
      speedKmh: car.speedKmh,
      map: maps.mode,
      mapFull: maps.full,
      audio: sound.state,
      debug: debug.on,
      debugBuilding: debug.on ? debug.building.id : null,
      debugMark: debug.building,
      lookBack: car.lookBack
    })
  };

  setStatus('Erstes Bild …');
  let lastTime = performance.now();
  let elapsed = 0;
  let frames = 0;
  let fpsTimer = 0;
  let warmedUp = false;
  let heldView = null;

  renderer.setAnimationLoop((now) => {
    const rawDt = (now - lastTime) * 0.001;
    lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
    elapsed += dt;

    flight.step(dt, input);
    car.update(dt, flight.on ? flight.idle : input, patrol.drive, patrol.drive ? patrolOptions.warp : 1);
    patrol.observe(dt);
    if (flight.on) flight.applyCamera(camera, dt);
    else car.applyCamera(camera, dt);
    if (heldView) {
      camera.position.set(heldView.eye.x, heldView.eye.y, heldView.eye.z);
      camera.lookAt(heldView.target.x, heldView.target.y, heldView.target.z);
    }
    debug.tick(now);
    sound.update(dt);
    maps.draw({ x: flight.viewpoint.root.position.x, z: flight.viewpoint.root.position.z, th: flight.viewpoint.heading });
    roads.update(elapsed, car.root.position);
    lighting.update(car.root.position);
    rail.update(camera.position);
    renderPipeline.render();

    if (!warmedUp) {
      warmedUp = true;
      window.__poc.ready = true;
      if (loadingOverlay) loadingOverlay.classList.add('hidden');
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
