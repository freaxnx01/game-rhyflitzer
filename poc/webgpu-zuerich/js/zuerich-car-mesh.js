// #2787: draws the traffic cars of the Zürich PoC. Within NEAR_IN (47 m, out at NEAR_OUT 53 m: hysteresis per car) a car is its near model (a lofted, rounded body with wheel
// arches, mirrors and, on some kinds, roof rails) and four wheels that turn; beyond that, up to DRAW_METRES, a proxy of about
// 250 triangles with the same painted windows and lamps; beyond DRAW_METRES nothing. Under every car out to SHADOW_METRES lies a
// soft contact shadow. Glass, pillars, lamps, grille, door seams, the plate, the brake lights, the indicators and the headlamps
// at night are painted by the body's material (zuerich-car-paint.js), so the draw calls are fixed: one near mesh and one proxy
// per kind, one mesh for all wheels and one for all shadows -- 14 for any number of cars, the empty ones skipped.
//
// The shapes (zuerich-car-shape.js), the lofts (zuerich-car-loft.js) and the paint are adapted from the New York demo
// (poc/webgpu/js/cars.js, "Slop New York", MIT, (c) 2026 Mr.doob), whose files are untouched. Those keep the demo's frame (+z
// forward, +x left); this module turns it into the page's: a car at (x, y, z) heading th drives along (cos th, sin th), and
// (x, y, z) is the middle of its length on the road, as the simulation's box has it.
import * as THREE from 'three/webgpu';
import { texture, uv } from 'three/tsl';
import { KINDS, PALETTE, isNear } from './zuerich-car-kinds.js';
import { SPECS } from './zuerich-car-shape.js';
import { buildCarGeometry, buildCarProxyGeometry, buildWheelGeometry, triangleCount } from './zuerich-car-loft.js';
import { createCarBodyMaterial, createCarWheelMaterial, carStyleCode, carNight } from './zuerich-car-paint.js';

export const SHADOW_METRES = 160;  // m: up to here a contact shadow
export const DRAW_METRES = 320;    // m: beyond this a car is not drawn
export const CONE_METRES = 70;     // m: at night, up to here a car throws the light of its headlamps on the road (#2791)
const CONE_LENGTH = 17;            // m the light reaches along the road ahead of the bumper
const CONE_WIDTH = 9;              // m across where it ends
const CONE_STRENGTH = 0.55;
const WHEEL_RADIUS = 0.35;         // m: the one wheel mesh's radius; every kind scales it to its own
const SHADOW_ALPHA = 0.7;
const WHEEL_STYLES = 4;

let latest = null;
/** What the page's car mesh drew last (its `stats()`), null before the traffic was first switched on: for the page tests. */
export const carMeshStats = () => latest?.stats() ?? null;

const srgbToLinear = (value) => {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const linearOf = (hex) => [srgbToLinear((hex >> 16) & 255), srgbToLinear((hex >> 8) & 255), srgbToLinear(hex & 255)];
const PALETTE_LINEAR = PALETTE.map((entry) => linearOf(entry.rgb));

// A car's style is settled by its colour and its id, so it never changes while the car lives: metallic paint and the trim come
// with the colour (zuerich-car-kinds.js), the rim's pattern with the id.
const STYLE_CODES = PALETTE.map((entry) => Array.from({ length: WHEEL_STYLES }, (_, wheel) => carStyleCode({ metallic: entry.metallic ? 1 : 0, trim: entry.trim ?? 0, wheel })));

// The contact shadow: a soft-edged rounded box, darkest under the car's floor.
function shadowTexture() {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = Math.abs((x + 0.5) / size - 0.5) * 2;
      const py = Math.abs((y + 0.5) / size - 0.5) * 2;
      const d = Math.hypot(Math.max(px - 0.52, 0), Math.max(py - 0.42, 0));   // distance outside the car's floor, 0 under it
      const a = Math.max(0, 1 - d / 0.46) ** 1.7;
      const k = (y * size + x) * 4;
      data[k] = data[k + 1] = data[k + 2] = data[k + 3] = Math.round(255 * a);
    }
  }
  const map = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

function shadowMaterial() {
  const material = new THREE.MeshBasicNodeMaterial({ color: 0x000000, transparent: true, depthWrite: false });
  material.opacityNode = texture(shadowTexture(), uv()).r.mul(SHADOW_ALPHA);
  material.polygonOffset = true;
  material.polygonOffsetFactor = -2;
  material.polygonOffsetUnits = -2;
  return material;
}

// The light cone of the headlamps on the road: a fan that widens from the bumper and fades out with the distance and to its sides.
// x along the road 0 (bumper) to 1, y across -1 to 1.
function coneTexture() {
  const along = 64;
  const across = 64;
  const data = new Uint8Array(along * across * 4);
  for (let y = 0; y < across; y++) {
    for (let x = 0; x < along; x++) {
      const u = (x + 0.5) / along;
      const v = Math.abs((y + 0.5) / across - 0.5) * 2;
      const half = 0.22 + 0.78 * u;                       // the fan widens
      const side = Math.max(0, 1 - (v / half) ** 2) ** 1.5;
      const reach = (1 - u) ** 1.4 * Math.min(1, u * 14);  // brightest a little before the bumper, gone at the end
      const k = (y * along + x) * 4;
      data[k] = data[k + 1] = data[k + 2] = data[k + 3] = Math.round(255 * side * reach);
    }
  }
  const map = new THREE.DataTexture(data, along, across, THREE.RGBAFormat);
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

// Additive, warm white, only at night (`carNight`): no light is added to the scene, the road is brightened by a flat fan under the beam.
function coneMaterial() {
  const material = new THREE.MeshBasicNodeMaterial({ color: 0xffe6b0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  material.opacityNode = texture(coneTexture(), uv()).r.mul(carNight).mul(CONE_STRENGTH);
  material.polygonOffset = true;
  material.polygonOffsetFactor = -3;
  material.polygonOffsetUnits = -3;
  return material;
}

/**
 * `createCarMesh({ scene, capacity })` -> { begin, draw, end, stats, dispose, drawn }. Per frame: `begin()`, `draw(...)` for every
 * car that is to be seen, `end()`. `draw(car, x, y, z, th, pitch, spin, distance, night, blink)`: `car` gives kind, colour, id,
 * brake and ind (-1 left, 1 right); (x, y, z) the middle of the car on the road; `spin` the wheels' angle (rad); `night` lights
 * the lamps; `blink` says whether the indicators are lit this moment. Nothing is allocated per frame.
 */
export function createCarMesh({ scene, capacity }) {
  const group = new THREE.Group();
  group.name = 'traffic-cars';
  scene.add(group);

  const instanced = (geometry, material, count, name) => {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.name = name;
    group.add(mesh);
    return mesh;
  };

  // A body mesh and the two per-instance attributes its paint reads
  const body = (geometry, material, name, castsShadow) => {
    const paint = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    const state = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    paint.setUsage(THREE.DynamicDrawUsage);
    state.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('paintColor', paint);
    geometry.setAttribute('carState', state);
    const mesh = instanced(geometry, material, capacity, name);
    mesh.receiveShadow = true;
    mesh.castShadow = castsShadow;
    return { mesh, paint, state, matrices: mesh.instanceMatrix.array, count: 0, triangles: triangleCount(geometry) };
  };

  const kinds = KINDS.map((kind) => {
    const spec = SPECS[kind.id];
    const material = createCarBodyMaterial(spec);
    return {
      spec, material,
      near: body(buildCarGeometry(spec), material, `car-near-${kind.id}`, true),
      far: body(buildCarProxyGeometry(spec), material, `car-far-${kind.id}`, false),
      wheelScale: spec.wheelRadius / WHEEL_RADIUS
    };
  });

  const wheelGeometry = buildWheelGeometry(WHEEL_RADIUS);
  const wheelStyle = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 1);
  wheelStyle.setUsage(THREE.DynamicDrawUsage);
  wheelGeometry.setAttribute('wheelStyle', wheelStyle);
  const wheelMaterial = createCarWheelMaterial(WHEEL_RADIUS);
  const wheels = instanced(wheelGeometry, wheelMaterial, capacity * 4, 'car-wheels');
  wheels.receiveShadow = true;
  const wheelTriangles = triangleCount(wheelGeometry);

  const shadowPaint = shadowMaterial();
  const shadows = instanced(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), shadowPaint, capacity, 'car-shadows');
  shadows.renderOrder = 2;

  const coneMaterialInstance = coneMaterial();
  const cones = instanced(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, 0), coneMaterialInstance, capacity, 'car-light-cones');
  cones.renderOrder = 3;

  const bodies = kinds.flatMap((kind) => [kind.near, kind.far]);
  const all = [...bodies.map((entry) => entry.mesh), wheels, shadows, cones];
  let wheelCount = 0;
  let shadowCount = 0;
  let coneCount = 0;
  let drawn = 0;

  // Writes a column-major matrix from three basis vectors, each scaled, and the translation.
  function put(array, index, a, b, c, sa, sb, sc, tx, ty, tz) {
    const o = index * 16;
    array[o] = a[0] * sa; array[o + 1] = a[1] * sa; array[o + 2] = a[2] * sa; array[o + 3] = 0;
    array[o + 4] = b[0] * sb; array[o + 5] = b[1] * sb; array[o + 6] = b[2] * sb; array[o + 7] = 0;
    array[o + 8] = c[0] * sc; array[o + 9] = c[1] * sc; array[o + 10] = c[2] * sc; array[o + 11] = 0;
    array[o + 12] = tx; array[o + 13] = ty; array[o + 14] = tz; array[o + 15] = 1;
  }

  // The car's axes in the world: f forward, u up, l to its left (the shape's +z, +y, +x), r to its right
  const f = [0, 0, 0];
  const u = [0, 0, 0];
  const l = [0, 0, 0];
  const r = [0, 0, 0];
  const wu = [0, 0, 0];   // a turned wheel's up
  const wf = [0, 0, 0];   // ... and forward
  const wb = [0, 0, 0];   // ... and backward, for the wheels of the right-hand side (the one wheel mesh, turned round)
  const WHITE = [0.8, 0.8, 0.8];

  function basis(th, pitch) {
    const ct = Math.cos(th);
    const st = Math.sin(th);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    f[0] = ct * cp; f[1] = sp; f[2] = st * cp;
    u[0] = -ct * sp; u[1] = cp; u[2] = -st * sp;
    r[0] = f[1] * u[2] - f[2] * u[1]; r[1] = f[2] * u[0] - f[0] * u[2]; r[2] = f[0] * u[1] - f[1] * u[0];
    l[0] = -r[0]; l[1] = -r[1]; l[2] = -r[2];
  }

  function drawBody(entry, car, x, y, z, blink, style) {
    const i = entry.count++;
    put(entry.matrices, i, l, u, f, 1, 1, 1, x, y, z);
    const rgb = PALETTE_LINEAR[car.colour] ?? WHITE;
    const paint = entry.paint.array;
    paint[i * 3] = rgb[0]; paint[i * 3 + 1] = rgb[1]; paint[i * 3 + 2] = rgb[2];
    const state = entry.state.array;
    state[i * 4] = car.brake ? 1 : 0;
    state[i * 4 + 1] = blink && car.ind < 0 ? 1 : 0;
    state[i * 4 + 2] = blink && car.ind > 0 ? 1 : 0;
    state[i * 4 + 3] = style;
  }

  function drawWheels(kind, x, y, z, spin, style) {
    const { spec, wheelScale: s } = kind;
    const cs = Math.cos(spin);
    const sn = Math.sin(spin);
    for (let k = 0; k < 3; k++) {
      wu[k] = u[k] * cs + f[k] * sn;
      wf[k] = f[k] * cs - u[k] * sn;
      wb[k] = -wf[k];
    }
    const array = wheels.instanceMatrix.array;
    const styles = wheelStyle.array;
    for (let axle = -1; axle <= 1; axle += 2) {
      for (let side = -1; side <= 1; side += 2) {   // side 1: the left-hand wheel, the mesh as built; -1: turned round
        const across = side * spec.wheelX;
        const along = axle * spec.wheelZ;
        const wx = x + l[0] * across + u[0] * spec.wheelRadius + f[0] * along;
        const wy = y + l[1] * across + u[1] * spec.wheelRadius + f[1] * along;
        const wz = z + l[2] * across + u[2] * spec.wheelRadius + f[2] * along;
        put(array, wheelCount, side > 0 ? l : r, wu, side > 0 ? wf : wb, s, s, s, wx, wy, wz);
        styles[wheelCount++] = style;
      }
    }
  }

  latest = {
    get drawn() { return drawn; },
    begin() {
      for (let i = 0; i < bodies.length; i++) bodies[i].count = 0;
      wheelCount = 0;
      shadowCount = 0;
      coneCount = 0;
      drawn = 0;
    },
    draw(car, x, y, z, th, pitch, spin, distance, night, blink) {
      if (distance > DRAW_METRES) return;
      const kind = kinds[car.kind];
      const spec = kind.spec;
      carNight.value = night ? 1 : 0;
      basis(th, pitch);
      // the shape's z = 0 is the middle between the axles; the simulation's (x, y, z) is the middle of the length
      const ox = x - f[0] * spec.centre;
      const oy = y - f[1] * spec.centre;
      const oz = z - f[2] * spec.centre;
      const style = STYLE_CODES[car.colour]?.[(car.id ?? 0) % WHEEL_STYLES] ?? 0;
      const near = isNear(car.near === true, distance);
      car.near = near;
      drawBody(near ? kind.near : kind.far, car, ox, oy, oz, blink, style);
      if (near) drawWheels(kind, ox, oy, oz, spin, style);
      if (distance <= SHADOW_METRES) {
        put(shadows.instanceMatrix.array, shadowCount++, f, u, r, KINDS[car.kind].len * 1.16, 1, KINDS[car.kind].wid * 1.3, x, y + 0.03, z);
      }
      if (night && distance <= CONE_METRES) {   // from the bumper, along the road the car's nose points to
        const nose = KINDS[car.kind].len / 2;
        put(cones.instanceMatrix.array, coneCount++, f, u, r, CONE_LENGTH, 1, CONE_WIDTH, x + f[0] * nose, y + f[1] * nose + 0.06, z + f[2] * nose);
      }
      drawn++;
    },
    end() {
      for (let i = 0; i < bodies.length; i++) {
        const entry = bodies[i];
        entry.mesh.count = entry.count;
        entry.mesh.visible = entry.count > 0;
        if (entry.count === 0) continue;
        entry.mesh.instanceMatrix.needsUpdate = true;
        entry.paint.needsUpdate = true;
        entry.state.needsUpdate = true;
      }
      wheels.count = wheelCount;
      wheels.visible = wheelCount > 0;
      wheels.instanceMatrix.needsUpdate = true;
      wheelStyle.needsUpdate = true;
      shadows.count = shadowCount;
      shadows.visible = shadowCount > 0;
      shadows.instanceMatrix.needsUpdate = true;
      cones.count = coneCount;
      cones.visible = coneCount > 0;
      cones.instanceMatrix.needsUpdate = true;
    },
    /**
     * What the last frame drew, for the tests and the page's hook: `drawn` cars, `near` of them as the near model, `calls` (the
     * meshes that drew anything), `triangles`, and `meshes` ({ name, count, triangles } each, `triangles` those of one instance).
     */
    stats() {
      const meshes = [
        ...bodies.map((entry) => ({ name: entry.mesh.name, count: entry.mesh.count, triangles: entry.triangles })),
        { name: wheels.name, count: wheels.count, triangles: wheelTriangles },
        { name: shadows.name, count: shadows.count, triangles: 2 },
        { name: cones.name, count: cones.count, triangles: 2 }
      ];
      return {
        drawn,
        near: wheels.count / 4,
        calls: meshes.filter((mesh) => mesh.count > 0).length,
        triangles: meshes.reduce((sum, mesh) => sum + mesh.count * mesh.triangles, 0),
        meshes
      };
    },
    dispose() {
      scene.remove(group);
      for (const mesh of all) {
        mesh.geometry.dispose();
        mesh.dispose?.();
      }
      for (const material of [...kinds.map((kind) => kind.material), wheelMaterial, shadowPaint, coneMaterialInstance]) material.dispose();
      if (latest === this) latest = null;
    }
  };
  return latest;
}
