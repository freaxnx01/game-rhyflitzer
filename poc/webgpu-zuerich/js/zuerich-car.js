// PoC Zürich (#1485), copied from poc/webgpu-sisseln/ (#987): a Rhyflitzer car driving through the slice. The handling is the
// game's own (zuerich-drive.js, a port of stepCar), the car is the game's bulldog from the car table.
import * as THREE from 'three/webgpu';
import { BULLDOG } from '../../../bulldog.js';
import { SPEED_VIEW, restView, stepSpeedView, extraFov, lagLead } from '../../../speedview.js';
import { lookBackActive, lookBackSign } from './zuerich-lookback.js';
import { driveInput, meshYaw, MAX_DT } from './zuerich-drive.js';
import { createCarSim, STEP } from './zuerich-carsim.js';
import { bodyAngles, PITCH_REACH, CROSS_REACH, RIDE_HEIGHT } from './zuerich-body.js';
import { createCarLoader, attachGltfBody } from './poc-car-attach.js';
import { setLampsLit } from './poc-car.js';
import { HEADLIGHTS, createVehicleHeadlight, placeVehicleHeadlight } from './vehicle-lights.js';

const AIR_CLEARANCE = 0.15;     // m: stepCar's `air` threshold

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
export const CAMERA_FOV = 55;   // degrees, the camera's own field of view; the speed effect adds to it
const CAMERA_RATE = 6;          // 1 / s, the game's chase camera easing
const CAMERA_MIN_CLEAR = 1.2;   // m above the ground, as in stepCamera

/** Sets the field of view (degrees); the projection is only rebuilt when it changed visibly. */
export function setFov(camera, fov) {
  if (Math.abs(camera.fov - fov) < 0.005) return;
  camera.fov = fov;
  camera.updateProjectionMatrix();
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

/** The car in the scene, driving the WorldView `view` (zuerich-worldview.js), first put on `startPose` ({x, z, th}). */
export function createCar(scene, view, startPose) {
  const { bridges } = view;
  const root = new THREE.Group();
  root.name = 'car';
  const chassisPivot = new THREE.Group();
  root.add(chassisPivot);
  scene.add(root);

  const headlights = createHeadlights(chassisPivot);
  // the simulation (zuerich-carsim.js): P in the game's convention, forward = (cos th, sin th); the mesh yaw is meshYaw(th)
  const sim = createCarSim(view);
  const P = sim.P;
  let lamps = [];
  let accumulator = 0;
  let cameraIndex = 0;
  const cameraTarget = new THREE.Vector3();
  const cameraEye = new THREE.Vector3();
  let cameraPlaced = false;
  let speedEffect = false;        // the speed effect (speedview.js): a wider view and a closer camera when driving fast
  let speedView = restView();
  let nitro = 0;                  // the player's nitro key in the last frame; an autopilot never pushes the view
  let lookBack = false;           // B held in a view that looks back; read from the key Set in update()
  const tilt = { pitch: 0, roll: 0 };   // the body's angles as last drawn (#1547: the patrol checks the body's corners with them)

  // The body tilts as in stepCar (zuerich-body.js): the nose follows the ground slope, the body of a driving car rolls
  // with the ground's cross slope (#1864) and the sideways slip and tips in the air. Only chassisPivot tilts; root
  // (position, yaw), the collision and the camera stay level.
  function settleBody() {
    const fx = Math.cos(P.th);
    const fz = Math.sin(P.th);
    const ground = bridges.groundAt(P.x, P.z, P.y);
    const { pitch, roll } = bodyAngles({
      air: P.y > ground + AIR_CLEARANCE,
      centre: ground,
      fore: bridges.groundAt(P.x + fx * PITCH_REACH, P.z + fz * PITCH_REACH, P.y),
      aft: bridges.groundAt(P.x - fx * PITCH_REACH, P.z - fz * PITCH_REACH, P.y),
      // the right-hand side is (-sin th, cos th), so the left one is (sin th, -cos th)
      left: bridges.groundAt(P.x + fz * CROSS_REACH, P.z - fx * CROSS_REACH, P.y),
      right: bridges.groundAt(P.x - fz * CROSS_REACH, P.z + fx * CROSS_REACH, P.y),
      vs: P.vx * -fz + P.vz * fx,
      vy: P.vy,
      speed: Math.hypot(P.vx, P.vz)
    });
    tilt.pitch = pitch;
    tilt.roll = roll;
    root.position.set(P.x, P.y + RIDE_HEIGHT, P.z);
    root.rotation.set(0, meshYaw(P.th), 0);
    chassisPivot.rotation.x = -pitch;   // the mesh's forward axis is +z, the game's is +x: nose up is a negative turn about x
    chassisPivot.rotation.z = roll;
  }

  // The simulation moves in steps of 1/60 s; on a faster or uneven screen the closer camera of the speed effect would show the
  // car trembling. The body is drawn where it is in the unfinished step -- only chassisPivot moves, never P or root.
  function drawAhead() {
    const ahead = speedEffect ? accumulator : 0;
    const left = P.vx * Math.sin(P.th) - P.vz * Math.cos(P.th);   // the mesh's own axes: +x is its left, +z its nose
    chassisPivot.position.set(left * ahead, 0, forwardSpeed() * ahead);
  }

  // #1535: `autopilot(P, STEP)`, when given, drives instead of the keys and is asked every fixed step; it may put the car
  // somewhere with setPose, which ends the frame's steps. `warp` runs that many simulated seconds per second (the patrol script).
  // #2217: `touch` is the touch controls' state; it drives beside the keys (driveInput mixes the two).
  function update(dt, down, autopilot = null, warp = 1, touch = {}) {
    const back = lookBackActive(down, CAMERAS[cameraIndex].id);
    if (back !== lookBack) cameraPlaced = false;   // snap on change, so the chase camera does not swing through the car
    lookBack = back;
    accumulator += Math.min(dt, MAX_DT) * warp;
    const keys = driveInput(down, touch);
    nitro = autopilot ? 0 : keys.nitro;
    while (accumulator >= STEP) {
      accumulator -= STEP;
      const input = autopilot ? autopilot(P, STEP) : keys;
      if (input) sim.step(input);
    }
    settleBody();
    drawAhead();
  }

  const forwardSpeed = () => P.vx * Math.cos(P.th) + P.vz * Math.sin(P.th);

  // stepCamera, game.js:6183 ff. (commit cb3bb187), chase branch: the view sits dist behind and h above the car, both
  // growing with speed, never nearer than 1.2 m to the ground, and eases in at rate 6.
  function followCamera(preset, dt) {
    const speed = Math.hypot(P.vx, P.vz);
    const dist = preset.dist + speed * (speedEffect ? SPEED_VIEW.back : 0.09);
    const height = preset.h + speed * (speedEffect ? SPEED_VIEW.up : 0.03);
    const sign = lookBackSign(lookBack);   // stepCamera's s: -1 puts the view in front of the car, looking backwards
    const fx = Math.cos(P.th) * sign;
    const fz = Math.sin(P.th) * sign;
    const ahead = speedEffect ? accumulator : 0;   // as drawn, see drawAhead
    const x = P.x + P.vx * ahead;
    const z = P.z + P.vz * ahead;
    const wanted = new THREE.Vector3(x - fx * dist, P.y + height, z - fz * dist);
    wanted.y = Math.max(wanted.y, bridges.groundAt(wanted.x, wanted.z, P.y) + CAMERA_MIN_CLEAR);
    if (speedEffect && cameraPlaced) {   // the easing alone trails by speed / rate (12 m at full nitro), which would shrink the car
      const lead = lagLead(CAMERA_RATE, dt);
      wanted.x += P.vx * lead;
      wanted.z += P.vz * lead;
    }
    cameraEye.lerp(wanted, cameraPlaced ? 1 - Math.exp(-CAMERA_RATE * dt) : 1);
    cameraTarget.set(x + fx * 6, P.y + 1.2, z + fz * 6);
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

  // The degrees the speed effect adds this frame; the top view keeps its field of view.
  function speedFov(preset, dt) {
    if (!speedEffect || preset.id === 'top') speedView = restView();
    else speedView = stepSpeedView(speedView, { speed: Math.hypot(P.vx, P.vz), nitro }, dt);
    return extraFov(speedView);
  }

  function applyCamera(camera, dt) {
    const preset = CAMERAS[cameraIndex];
    setFov(camera, CAMERA_FOV + speedFov(preset, dt));
    if (preset.id === 'top') topCamera(preset, dt);
    else followCamera(preset, dt);
    cameraPlaced = true;
    camera.position.copy(cameraEye);
    camera.lookAt(cameraTarget);
  }

  /** PoC Zürich: puts the car on a pose ({x, z, th}, game convention), standing, with the camera snapped in behind it. */
  function setPose({ x, z, th }) {
    sim.setPose({ x, z, th });
    accumulator = 0;
    cameraPlaced = false;
    speedView = restView();
    settleBody();
  }

  setPose(startPose);

  return {
    root,
    /** The simulation state (game convention), read by the patrol's autopilot and checks; only setPose writes it. */
    P,
    update,
    applyCamera,
    setPose,
    /** #2685: how many times a tram has hit the car, and the reset for it. */
    get tramHits() {
      return sim.tramHits;
    },
    resetTramHits() {
      sim.resetTramHits();
    },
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
    /** #1547: the body's pitch (nose up positive) and roll (right side down positive) as drawn, in radians. */
    get tilt() {
      return { ...tilt };
    },
    get cameraLabel() {
      return CAMERAS[cameraIndex].label;
    },
    /** #1536: the next applyCamera cuts to the chase view instead of gliding from where the camera was (after a flight). */
    snapCamera() {
      cameraPlaced = false;
    },
    /** The speed effect: a wider view and a closer camera when driving fast, a push on nitro. */
    get speedEffect() {
      return speedEffect;
    },
    set speedEffect(on) {
      speedEffect = on;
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
