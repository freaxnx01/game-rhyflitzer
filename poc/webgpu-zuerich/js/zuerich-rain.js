// #2769: the falling rain of the Zürich PoC and the spray behind the car's wheels. One mesh of streaks whose
// drops live in a box that wraps around the camera -- the vertex shader places every drop, the page only moves a
// handful of uniforms a frame -- and one small pooled mesh of spray puffs. Both are additive and write nothing to
// depth or to the reflection pass's normal and metal/rough targets, so SSR and every depth-based pass see the city
// as if it were dry air. The pure half (slant, shelter grid, spray pool) is zuerich-weather.js; the rings on the
// puddles are the road material's (zuerich-materials.js), driven by the same `rainUniforms`.
import * as THREE from 'three/webgpu';
import {
  float, vec3, vec4, uniform, uniformArray, attribute, varying, cameraPosition, mrt, output,
  fract, abs, max, dot, cross, normalize, length, smoothstep, clamp
} from 'three/tsl';
import { rainUniforms, rainReaches } from './zuerich-materials.js';
import {
  RAIN, rainStreak, rainVelocity, stepAmount, wrapOffset, roofAt, createShelterGrid, sprayRate, createSprayPool
} from './zuerich-weather.js';

// Two layers of drops, each wrapping in a box of its own that sits `ahead` of the camera (where the picture is) and
// `lift` above it: a wide sparse one for the depth of the street and a small dense one for the rain right in front.
const LAYERS = Object.freeze([
  { name: 'rain-streaks-far', count: 12000, box: { x: 56, y: 30, z: 56 }, ahead: 16, lift: 7, gain: 1.0 },
  { name: 'rain-streaks-near', count: 7000, box: { x: 18, y: 12, z: 18 }, ahead: 6, lift: 2.5, gain: 0.6 }
]);
const WIDTH = 0.014;          // m: a streak's width up close; further away it is at least a pixel, and fainter for it
const SHELTER_CELLS = 400;    // shelter-grid cells looked up a frame while a pass runs (2304 in all)
const SHELTER_REFRESH = 2.5;  // s: the grid is filled again this often, for the decks of tiles that loaded since
const JUMP = 30;              // m in one frame: a teleport, not a speed
const LAMP_LIGHTS = 16;       // the street lamp pool (zuerich-roads.js LAMP_LIGHTS)
const TRAM_LIGHTS = 4;        // the nearest trams' noses
const TRAM_GLOW = Object.freeze({ colour: [1.0, 0.95, 0.84], intensity: 260, reach: 16 });
const POINT_LIGHTS = LAMP_LIGHTS + TRAM_LIGHTS;
const SPOT_LIGHTS = 2;        // the car's headlights
const SPRAY_SIZE = 96;
const REAR_AXLE = -1.25;      // m along the car from its centre
const HALF_TRACK = 0.78;

// How much of a light a drop sends on to the viewer. Tuned by eye on the GPU browser: rain barely shows against a
// grey sky, stands out in a lamp's cone and in the headlights.
const tune = {
  ambient: uniform(0.1),
  lamp: uniform(0.06),
  spot: uniform(0.09),
  spray: uniform(0.45)
};

/** The light a drop at `point` catches: the sky's ambient, the nearest street lamps and the headlight cones. */
function dropLight(point, lights) {
  let sum = vec3(lights.ambient).mul(tune.ambient);
  for (let k = 0; k < POINT_LIGHTS; k++) {
    const at = lights.pointAt.element(k);
    const d2 = dot(point.sub(at.xyz), point.sub(at.xyz));
    const reach = clamp(float(1).sub(d2.div(at.w.mul(at.w))), 0, 1);
    sum = sum.add(lights.pointColour.element(k).mul(reach.mul(reach)).div(max(d2, 1.5)).mul(tune.lamp));
  }
  for (let k = 0; k < SPOT_LIGHTS; k++) {
    const at = lights.spotAt.element(k);
    const aim = lights.spotAim.element(k);   // xyz the beam's direction, w the cosine of its (widened) half angle
    const to = point.sub(at.xyz);
    const d2 = dot(to, to);
    const reach = clamp(float(1).sub(d2.div(at.w.mul(at.w))), 0, 1);
    const cone = smoothstep(aim.w, aim.w.add(0.04), dot(normalize(to), aim.xyz));
    sum = sum.add(lights.spotColour.element(k).mul(cone).mul(reach).div(max(d2, 1.5)).mul(tune.spot));
  }
  return sum;
}

function createLightUniforms() {
  const vectors = (n, make) => Array.from({ length: n }, make);
  return {
    ambient: uniform(new THREE.Color(0x000000)),
    pointAt: uniformArray(vectors(POINT_LIGHTS, () => new THREE.Vector4(0, 0, 0, 1))),
    pointColour: uniformArray(vectors(POINT_LIGHTS, () => new THREE.Vector3())),
    spotAt: uniformArray(vectors(SPOT_LIGHTS, () => new THREE.Vector4(0, 0, 0, 1))),
    spotAim: uniformArray(vectors(SPOT_LIGHTS, () => new THREE.Vector4(0, 0, 1, 1))),
    spotColour: uniformArray(vectors(SPOT_LIGHTS, () => new THREE.Vector3()))
  };
}

/** Additive, no depth write, and nothing into the reflection pass's normal and metal/rough targets. */
function airMaterial() {
  const material = new THREE.MeshBasicNodeMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide
  });
  material.fog = false;
  // `output` is named too: a pass without the reflection targets takes the material's set as it is
  material.mrtNode = mrt({ output, normal: vec4(0), metalRough: vec4(0) });
  return material;
}

const QUAD = [[-1, 0], [1, 0], [1, 1], [-1, 1]];
const quadIndex = (count) => {
  const index = new Uint32Array(count * 6);
  for (let i = 0; i < count; i++) index.set([0, 1, 2, 0, 2, 3].map((k) => i * 4 + k), i * 6);
  return new THREE.BufferAttribute(index, 1);
};

// Every streak is a quad of four vertices sharing a seed (a place in the unit box) and two random numbers.
function streakGeometry(count) {
  const seed = new Float32Array(count * 4 * 3);
  const corner = new Float32Array(count * 4 * 2);
  const random = new Float32Array(count * 4 * 2);
  for (let i = 0; i < count; i++) {
    const place = [Math.random(), Math.random(), Math.random()];
    const pair = [Math.random(), Math.random()];
    QUAD.forEach((at, k) => {
      seed.set(place, (i * 4 + k) * 3);
      corner.set(at, (i * 4 + k) * 2);
      random.set(pair, (i * 4 + k) * 2);
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(seed, 3));
  geometry.setAttribute('corner', new THREE.BufferAttribute(corner, 2));
  geometry.setAttribute('random', new THREE.BufferAttribute(random, 2));
  geometry.setIndex(quadIndex(count));
  return geometry;
}

function createStreaks(lights, layer, shared) {
  const u = {
    centre: uniform(new THREE.Vector3()),
    offset: uniform(new THREE.Vector3()),    // (fall - centre) / box + 0.5, wrapped: where the seeds' lattice lies
    ...shared
  };
  const box = vec3(layer.box.x, layer.box.y, layer.box.z);
  const corner = attribute('corner', 'vec2');
  const random = attribute('random', 'vec2');
  const rel = fract(attribute('position', 'vec3').add(u.offset)).sub(0.5);
  const head = u.centre.add(rel.mul(box));
  const toCamera = head.sub(cameraPosition);
  const distance = length(toCamera);
  const streak = u.streak.mul(random.x.mul(0.6).add(0.7));
  const halfWidth = max(float(WIDTH / 2), distance.mul(u.pixel).mul(0.55));
  const side = normalize(cross(streak, toCamera));

  // out towards the box's faces a drop fades, so none pops in or out where the box wraps
  const edge = smoothstep(0.5, 0.38, max(abs(rel.x), abs(rel.z))).mul(smoothstep(0.5, 0.42, abs(rel.y)));
  const thinned = float(WIDTH / 2).div(halfWidth);
  const strength = rainUniforms.uRain.mul(edge).mul(thinned).mul(smoothstep(0.7, 2.2, distance))
    .mul(rainReaches(head, 0.2)).mul(random.y.mul(0.5).add(0.5)).mul(layer.gain);

  const material = airMaterial();
  material.positionNode = head.sub(streak.mul(corner.y)).add(side.mul(corner.x).mul(halfWidth));
  material.colorNode = varying(dropLight(head, lights));
  // soft across, and from the bright head to nothing at the tail
  material.opacityNode = varying(strength).mul(float(1).sub(abs(corner.x))).mul(smoothstep(1.0, 0.25, corner.y))
    .mul(smoothstep(0.0, 0.08, corner.y));

  const mesh = new THREE.Mesh(streakGeometry(layer.count), material);
  mesh.name = layer.name;
  mesh.frustumCulled = false;
  mesh.renderOrder = 20;
  return { mesh, u };
}

function createSpray(lights) {
  const centre = new Float32Array(SPRAY_SIZE * 4 * 3);
  const fade = new Float32Array(SPRAY_SIZE * 4 * 2).fill(1);
  const corner = new Float32Array(SPRAY_SIZE * 4 * 2);
  for (let i = 0; i < SPRAY_SIZE; i++) [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach((at, k) => corner.set(at, (i * 4 + k) * 2));
  const geometry = new THREE.BufferGeometry();
  const centreAttribute = new THREE.BufferAttribute(centre, 3).setUsage(THREE.DynamicDrawUsage);
  const fadeAttribute = new THREE.BufferAttribute(fade, 2).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', centreAttribute);
  geometry.setAttribute('fade', fadeAttribute);
  geometry.setAttribute('corner', new THREE.BufferAttribute(corner, 2));
  geometry.setIndex(quadIndex(SPRAY_SIZE));

  const u = { right: uniform(new THREE.Vector3(1, 0, 0)), up: uniform(new THREE.Vector3(0, 1, 0)) };
  const at = attribute('position', 'vec3');
  const cornerNode = attribute('corner', 'vec2');
  const age = attribute('fade', 'vec2').x;
  const size = attribute('fade', 'vec2').y.mul(age.mul(1.8).add(0.6));   // a puff grows as it thins
  const round = float(1).sub(clamp(dot(cornerNode, cornerNode), 0, 1));

  const material = airMaterial();
  material.positionNode = at.add(u.right.mul(cornerNode.x).add(u.up.mul(cornerNode.y)).mul(size));
  material.colorNode = varying(dropLight(at, lights));
  material.opacityNode = varying(rainUniforms.uRain.mul(float(1).sub(age)).mul(float(1).sub(age)).mul(smoothstep(0.0, 0.12, age)))
    .mul(round.mul(round)).mul(tune.spray);

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'rain-spray';
  mesh.frustumCulled = false;
  mesh.renderOrder = 21;
  return { mesh, u, centre, fade, centreAttribute, fadeAttribute };
}

const colourTimes = (target, colour, intensity) => target.set(colour.r * intensity, colour.g * intensity, colour.b * intensity);

/**
 * The rain: `setOn(on)` lets it fade in or out, `update(dt, flying)` is the frame's work while any of it shows and a
 * single test while it does not, `stats()` says what is there. `lamps` and `headlights` are the scene's own lights
 * (point lights and spots), read every frame so the drops near them glow; `lighting` gives the sky's ambient.
 * The meshes are in the scene only while it rains or fades.
 */
export function createRain({ scene, camera, view, lighting, lamps, headlights, car, tramFronts }) {
  const lights = createLightUniforms();
  // the slant and the pixel's angle are the same for both layers
  const shared = { streak: uniform(new THREE.Vector3(0, -0.3, 0)), pixel: uniform(0.001) };
  const layers = LAYERS.map((layer) => ({ layer, fall: { x: 0, y: 0, z: 0 }, ...createStreaks(lights, layer, shared) }));
  const spray = createSpray(lights);
  const meshes = [...layers.map((one) => one.mesh), spray.mesh];
  const pool = createSprayPool(SPRAY_SIZE);
  const shelter = createShelterGrid((x, z) => roofAt({
    deckAt: (px, pz) => view.bridges.surfaceAt(px, pz, Infinity),
    tubeFloorAt: (px, pz) => view.tunnels.at(px, pz)?.floor ?? null,
    heightAt: view.heightAt
  }, x, z));

  let on = false;
  let amount = 0;
  let shown = false;
  let updates = 0;
  let sprayOwed = 0;
  let sinceRefresh = 0;
  let lastEye = null;
  const velocity = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const scratch = new THREE.Vector3();
  const aim = new THREE.Vector3();

  function show(wanted) {
    if (wanted === shown) return;
    shown = wanted;
    for (const mesh of meshes) {
      if (wanted) scene.add(mesh);
      else scene.remove(mesh);
    }
    if (wanted) return;
    pool.clear();
    lastEye = null;
    velocity.set(0, 0, 0);
  }

  // The camera's own speed, eased: the streaks lean against it. A jump (a teleport, a camera cut) is no speed.
  function cameraVelocity(dt) {
    const eye = camera.position;
    if (lastEye && lastEye.distanceTo(eye) < JUMP) {
      scratch.copy(eye).sub(lastEye).divideScalar(dt);
      velocity.lerp(scratch, Math.min(1, dt * 6));
    }
    lastEye = (lastEye ?? new THREE.Vector3()).copy(eye);
    return velocity;
  }

  // One layer's box for this frame: its drops fell on by `dt`, its centre follows the camera.
  function placeBox({ layer, fall, u }, dt) {
    const drop = rainVelocity();
    const { box } = layer;
    fall.x = wrapOffset(fall.x, drop.x * dt, box.x);
    fall.y = wrapOffset(fall.y, drop.y * dt, box.y);
    fall.z = wrapOffset(fall.z, drop.z * dt, box.z);
    const centre = u.centre.value.copy(camera.position).addScaledVector(forward, layer.ahead);
    centre.y += layer.lift;
    u.offset.value.set(
      wrapOffset((fall.x - centre.x) / box.x, 0.5, 1), wrapOffset((fall.y - centre.y) / box.y, 0.5, 1), wrapOffset((fall.z - centre.z) / box.z, 0.5, 1)
    );
  }

  function placeBoxes(dt) {
    camera.getWorldDirection(forward);
    forward.y = 0;
    if (forward.lengthSq() > 1e-6) forward.normalize();
    for (const one of layers) placeBox(one, dt);
    shared.pixel.value = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / Math.max(1, window.innerHeight);
    return layers[0].u.centre.value;   // the wide layer's centre: what the shelter grid is aimed at
  }

  function updateShelter(dt, centre) {
    sinceRefresh += dt;
    shelter.aim(centre.x, camera.position.y, centre.z);
    if (sinceRefresh > SHELTER_REFRESH && !shelter.pending) {
      sinceRefresh = 0;
      shelter.refresh();
    }
    if (!shelter.step(SHELTER_CELLS)) return;
    rainUniforms.shelterMap.image.data.set(shelter.data);
    rainUniforms.shelterMap.needsUpdate = true;
    rainUniforms.uShelterOrigin.value.set(shelter.origin.x, shelter.origin.z);
    rainUniforms.uShelterBase.value = shelter.base;
  }

  function readLights() {
    const hemi = lighting.hemiLight;
    lights.ambient.value.copy(hemi.color).multiplyScalar(hemi.intensity);
    lamps.forEach((lamp, k) => {
      const lit = lamp.visible && lamp.intensity > 0;
      lights.pointAt.array[k].set(lamp.position.x, lamp.position.y, lamp.position.z, Math.max(1, lamp.distance));
      colourTimes(lights.pointColour.array[k], lamp.color, lit ? lamp.intensity : 0);
    });
    const fronts = tramFronts();
    for (let k = 0; k < TRAM_LIGHTS; k++) {
      const front = fronts[k];
      lights.pointAt.array[LAMP_LIGHTS + k].set(front?.x ?? 0, front?.y ?? 0, front?.z ?? 0, TRAM_GLOW.reach);
      lights.pointColour.array[LAMP_LIGHTS + k].fromArray(TRAM_GLOW.colour).multiplyScalar(front ? TRAM_GLOW.intensity : 0);
    }
    headlights.forEach((spot, k) => {
      spot.getWorldPosition(scratch);
      lights.spotAt.array[k].set(scratch.x, scratch.y, scratch.z, Math.max(1, spot.distance));
      spot.target.getWorldPosition(aim).sub(scratch).normalize();
      // drops scatter the beam's fringe too: twice the lamp's own cone
      lights.spotAim.array[k].set(aim.x, aim.y, aim.z, Math.cos(Math.min(1.2, spot.angle * 2)));
      colourTimes(lights.spotColour.array[k], spot.color, spot.intensity);
    });
  }

  function emitSpray(dt, flying) {
    const P = car.P;
    const speed = Math.hypot(P.vx, P.vz);
    const roof = shelter.roofAt(P.x, P.z);
    const dry = roof !== null && roof > P.y + 1;
    sprayOwed = flying || dry || !on ? 0 : sprayOwed + sprayRate(speed) * dt;
    const fx = Math.cos(P.th);
    const fz = Math.sin(P.th);
    for (; sprayOwed >= 1; sprayOwed -= 1) {
      const sideways = (Math.random() < 0.5 ? -1 : 1) * HALF_TRACK + (Math.random() - 0.5) * 0.3;
      pool.emit({
        x: P.x + fx * REAR_AXLE - fz * sideways, y: P.y + 0.15, z: P.z + fz * REAR_AXLE + fx * sideways,
        vx: P.vx * 0.3 + (Math.random() - 0.5) * 1.2, vy: 1.1 + Math.random() * 1.4, vz: P.vz * 0.3 + (Math.random() - 0.5) * 1.2,
        life: 0.7 + Math.random() * 0.6, size: 0.3 + Math.random() * 0.25
      });
    }
  }

  function updateSpray(dt, flying) {
    emitSpray(dt, flying);
    spray.mesh.visible = pool.live > 0;
    if (!spray.mesh.visible) return;
    pool.step(dt);
    pool.write(spray.centre, spray.fade);
    spray.centreAttribute.needsUpdate = true;
    spray.fadeAttribute.needsUpdate = true;
    camera.updateMatrixWorld();
    spray.u.right.value.setFromMatrixColumn(camera.matrixWorld, 0);
    spray.u.up.value.setFromMatrixColumn(camera.matrixWorld, 1);
  }

  return {
    setOn(wanted) {
      on = Boolean(wanted);
    },
    update(dt, flying) {
      if (!on && !shown) return;
      show(true);   // only here, in a running frame: the start-up's compile pass has no reflection targets to match
      updates++;
      amount = stepAmount(amount, on ? 1 : 0, dt);
      rainUniforms.uRain.value = amount;
      if (!on && amount === 0) return show(false);
      shared.streak.value.copy(rainStreak(cameraVelocity(dt)));
      updateShelter(dt, placeBoxes(dt));
      readLights();
      updateSpray(dt, flying);
    },
    /** Debug only: the rain at full strength at once (a screenshot need not wait for the fade). */
    settle() {
      amount = on ? 1 : 0;
      rainUniforms.uRain.value = amount;
      if (!on) show(false);
    },
    /** Debug only: the scatter gains ({ ambient, lamp, spot, spray }), for tuning the look on a live page. */
    tune(values = {}) {
      for (const [key, value] of Object.entries(values)) if (tune[key]) tune[key].value = value;
      return Object.fromEntries(Object.entries(tune).map(([key, node]) => [key, node.value]));
    },
    stats: () => ({
      on, amount, shown, updates, streaks: LAYERS.reduce((sum, layer) => sum + layer.count, 0), spray: pool.live,
      inScene: meshes.filter((mesh) => mesh.parent !== null).length,
      eye: camera.position.toArray().map((v) => Math.round(v)),
      shelter: { x: shelter.origin.x, z: shelter.origin.z, base: shelter.base, roofed: shelter.data.reduce((n, v) => n + (v > 0 ? 1 : 0), 0) }
    })
  };
}
