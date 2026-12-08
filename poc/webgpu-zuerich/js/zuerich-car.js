// PoC Zürich (#1485), copied from poc/webgpu-sisseln/ (#987): a Rhyflitzer car driving through the slice. The handling is the
// game's own (zuerich-drive.js, a port of stepCar), the car is the game's bulldog from the car table.
import * as THREE from 'three/webgpu';
import { makeGrid, gridAdd, gridQuery } from '../../../world.js';
import { BULLDOG } from '../../../bulldog.js';
import { SLICE } from './zuerich-slice.js';
import { startPose } from './zuerich-start.js';
import { isDebugKey } from '../../../debug.js';
import { lookBackActive, lookBackSign } from './zuerich-lookback.js';
import { driveInput, stepDrive, pushOutOfRings, meshYaw, MAX_DT } from './zuerich-drive.js';
import { buildRoadGrid, nearestRoad, keepInBox } from './zuerich-driveworld.js';
import { bodyAngles, PITCH_REACH } from './zuerich-body.js';
import { createCarLoader, attachGltfBody } from './poc-car-attach.js';
import { setLampsLit } from './poc-car.js';
import { HEADLIGHTS, createVehicleHeadlight, placeVehicleHeadlight } from './vehicle-lights.js';

const DRIVE = { rideHeight: 0.06 };
const AIR_CLEARANCE = 0.15;     // m: stepCar's `air` threshold
const STEP = 1 / 60;            // fixed simulation step, s
const NEAR_RINGS = BULLDOG.collision.r + BULLDOG.collision.hl + 2;   // m around the car in which footprints are tested: the capsule's reach plus the game's margin

// The car's own lights, in the chassis frame: the headlight pair and where the nose is (bulldog.glb is fitted to
// 5.05 m). The lit look of the lamps themselves comes from the model's own emissive lamp materials, via setLampsLit.
const CAR_LAMP_SPEC = { headlight: [0.72, 0.66], zFront: 2.25 };

// V cycles chase -> near -> top. Chase and near follow the chase branch of stepCamera (game.js:6183 ff., commit cb3bb187)
// with the car table's camera.chase / camera.near {dist, h}; the top view is Sisseln's. Left out of the port: the
// obstacle pull-in (PULL), the drone sway and the underwater / ceiling clamps, which need game state.
const CAMERAS = [
  { id: 'chase', label: 'Verfolgung', ...BULLDOG.camera.chase },
  { id: 'near', label: 'Nah', ...BULLDOG.camera.near },
  { id: 'top', label: 'Vogelschau', back: 0.5, up: 22, look: 0.0, lag: 2.4 }
];
const CAMERA_RATE = 6;          // 1 / s, the game's chase camera easing
const CAMERA_MIN_CLEAR = 1.2;   // m above the ground, as in stepCamera

const CAPTURED_CODES = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyN', 'KeyB', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ControlLeft', 'ControlRight'];

/** The set of drive keys currently held. Handlers only write it; the fixed-step loop reads it with driveInput. */
export function createDriveInput(target = window) {
  const down = new Set();
  target.addEventListener('keydown', (event) => {
    if (isDebugKey(event)) return;   // F3 / Ctrl+D belong to the debug window, not to the handbrake and steering
    if (!CAPTURED_CODES.includes(event.code)) return;
    if (event.code === 'Space' || event.code.startsWith('Arrow')) event.preventDefault();
    down.add(event.code);
  });
  target.addEventListener('keyup', (event) => down.delete(event.code));
  target.addEventListener('blur', () => down.clear());
  return down;
}

function addRing(grid, ring) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of ring) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  gridAdd(grid, minX, minZ, maxX, maxZ, ring);
}

// Every building footprint in the slice, indexed so a collision test only looks at the ones nearby.
function footprintGrid(buildings) {
  const grid = makeGrid(32);
  for (const building of buildings) addRing(grid, building.ring);
  return grid;
}

// Water bodies as rings in a grid of their own: the car does not drive into the Limmat or the lake.
function waterGrid(water) {
  const grid = makeGrid(64);
  for (const body of water) {
    for (const ring of body.rings) addRing(grid, ring);
  }
  return grid;
}

function ringsNear(grid, x, z) {
  return [...gridQuery(grid, x, z, NEAR_RINGS)];
}

function createHeadlights(chassisPivot) {
  const spots = [-1, 1].map((side) => {
    const spot = createVehicleHeadlight();
    placeVehicleHeadlight(spot, CAR_LAMP_SPEC, side);
    chassisPivot.add(spot, spot.target);
    return spot;
  });
  return spots;
}

export function createCar(scene, slice, terrain, bridges) {
  const root = new THREE.Group();
  root.name = 'car';
  const chassisPivot = new THREE.Group();
  root.add(chassisPivot);
  scene.add(root);

  const footprints = footprintGrid(slice.buildings);
  const water = waterGrid(slice.water);
  const roadGrid = buildRoadGrid(slice.roads);
  const headlights = createHeadlights(chassisPivot);
  // P in the game's convention: forward = (cos th, sin th); the mesh yaw is meshYaw(th)
  const P = { x: 0, y: 0, z: 0, vx: 0, vz: 0, vy: 0, th: 0 };
  const env = {
    groundH: (x, z, y) => bridges.groundAt(x, z, y),
    roadDist: (x, z) => nearestRoad(roadGrid, x, z).gap,
    inWood: () => false
  };
  const body = { collision: BULLDOG.collision, mass: BULLDOG.mass };
  let lamps = [];
  let accumulator = 0;
  let cameraIndex = 0;
  const cameraTarget = new THREE.Vector3();
  const cameraEye = new THREE.Vector3();
  let cameraPlaced = false;
  let lookBack = false;           // B held in a view that looks back; read from the key Set in update()

  // The body tilts as in stepCar (zuerich-body.js): the nose follows the ground slope, the body rolls with the sideways
  // slip and tips in the air. Only chassisPivot tilts; root (position, yaw), the collision and the camera stay level.
  function settleBody() {
    const fx = Math.cos(P.th);
    const fz = Math.sin(P.th);
    const ground = bridges.groundAt(P.x, P.z, P.y);
    const { pitch, roll } = bodyAngles({
      air: P.y > ground + AIR_CLEARANCE,
      centre: ground,
      fore: bridges.groundAt(P.x + fx * PITCH_REACH, P.z + fz * PITCH_REACH, P.y),
      aft: bridges.groundAt(P.x - fx * PITCH_REACH, P.z - fz * PITCH_REACH, P.y),
      vs: P.vx * -fz + P.vz * fx,
      vy: P.vy
    });
    root.position.set(P.x, P.y + DRIVE.rideHeight, P.z);
    root.rotation.set(0, meshYaw(P.th), 0);
    chassisPivot.rotation.x = -pitch;   // the mesh's forward axis is +z, the game's is +x: nose up is a negative turn about x
    chassisPivot.rotation.z = roll;
  }

  // Walls: building footprints always, the parapets of the deck the car is on, water unless the car is on a bridge deck (the
  // Limmat bridges cross the water rings).
  function collide() {
    pushOutOfRings(P, ringsNear(footprints, P.x, P.z), body.collision, body.mass);
    pushOutOfRings(P, bridges.wallsNear(P.x, P.z, NEAR_RINGS, P.y), body.collision, body.mass);
    const road = nearestRoad(roadGrid, P.x, P.z);
    if (road.bridge && road.gap < 0) return;
    pushOutOfRings(P, ringsNear(water, P.x, P.z), body.collision, body.mass);
  }

  function step(input) {
    stepDrive(P, input, env, BULLDOG.drive, STEP);
    collide();
    keepInBox(P, SLICE);
  }

  function update(dt, down) {
    const back = lookBackActive(down, CAMERAS[cameraIndex].id);
    if (back !== lookBack) cameraPlaced = false;   // snap on change, so the chase camera does not swing through the car
    lookBack = back;
    accumulator += Math.min(dt, MAX_DT);
    const input = driveInput(down);
    while (accumulator >= STEP) {
      step(input);
      accumulator -= STEP;
    }
    settleBody();
  }

  const forwardSpeed = () => P.vx * Math.cos(P.th) + P.vz * Math.sin(P.th);

  // stepCamera, game.js:6183 ff. (commit cb3bb187), chase branch: the view sits dist behind and h above the car, both
  // growing with speed, never nearer than 1.2 m to the ground, and eases in at rate 6.
  function followCamera(preset, dt) {
    const speed = Math.hypot(P.vx, P.vz);
    const dist = preset.dist + speed * 0.09;
    const height = preset.h + speed * 0.03;
    const sign = lookBackSign(lookBack);   // stepCamera's s: -1 puts the view in front of the car, looking backwards
    const fx = Math.cos(P.th) * sign;
    const fz = Math.sin(P.th) * sign;
    const wanted = new THREE.Vector3(P.x - fx * dist, P.y + height, P.z - fz * dist);
    wanted.y = Math.max(wanted.y, bridges.groundAt(wanted.x, wanted.z, P.y) + CAMERA_MIN_CLEAR);
    cameraEye.lerp(wanted, cameraPlaced ? 1 - Math.exp(-CAMERA_RATE * dt) : 1);
    cameraTarget.set(P.x + fx * 6, P.y + 1.2, P.z + fz * 6);
  }

  // Sisseln's top view: glides in behind the car.
  function topCamera(preset, dt) {
    const heading = meshYaw(P.th);
    const wanted = new THREE.Vector3(
      root.position.x - Math.sin(heading) * preset.back,
      root.position.y + preset.up,
      root.position.z - Math.cos(heading) * preset.back
    );
    const blend = cameraPlaced ? 1 - Math.exp(-preset.lag * dt) : 1;
    cameraEye.lerp(wanted, blend);
    cameraTarget.lerp(root.position.clone().setY(root.position.y + preset.look), blend);
  }

  function applyCamera(camera, dt) {
    const preset = CAMERAS[cameraIndex];
    if (preset.id === 'top') topCamera(preset, dt);
    else followCamera(preset, dt);
    cameraPlaced = true;
    camera.position.copy(cameraEye);
    camera.lookAt(cameraTarget);
  }

  /** PoC Zürich: puts the car on a pose ({x, z, th}, game convention), standing, with the camera snapped in behind it. */
  function setPose({ x, z, th }) {
    Object.assign(P, { x, z, th, y: bridges.groundAt(x, z, Infinity), vx: 0, vz: 0, vy: 0 });
    accumulator = 0;
    cameraPlaced = false;
    settleBody();
  }

  setPose(startPose(slice.roads, 'Limmatquai'));

  return {
    root,
    update,
    applyCamera,
    setPose,
    get speed() {
      return forwardSpeed();
    },
    /** th, the game's convention: forward = (cos th, sin th) on (x, z). */
    get heading() {
      return P.th;
    },
    get speedKmh() {
      return Math.abs(forwardSpeed()) * 3.6;
    },
    get lookBack() {
      return lookBack;
    },
    get cameraLabel() {
      return CAMERAS[cameraIndex].label;
    },
    cycleCamera() {
      cameraIndex = (cameraIndex + 1) % CAMERAS.length;
      cameraPlaced = false;
      return CAMERAS[cameraIndex].label;
    },
    setNight(isNight) {
      setLampsLit(lamps, isNight);
      for (const spot of headlights) spot.intensity = isNight ? HEADLIGHTS.intensity : 0;
    },
    /** Loads bulldog.glb onto the chassis; the PoC keeps driving an invisible car if the model fails to load. */
    async load() {
      const attached = await attachGltfBody({ chassisPivot, wheels: [] }, createCarLoader());
      lamps = attached ? attached.lamps : [];
      return Boolean(attached);
    }
  };
}
