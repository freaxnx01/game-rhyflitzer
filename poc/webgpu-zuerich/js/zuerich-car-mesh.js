// #2787: draws the traffic cars of the Zürich PoC -- one instanced mesh per kind for the painted body and one for its glass, one for
// all wheels (they turn), one for all lamps (brake lights, headlights at night, indicators: emissive colours only, no real lights)
// and one for the contact shadows. About 150 triangles per car, 14 draw calls for any number of cars. Beyond FAR_METRES a car is its
// painted body alone (the proxy), beyond DRAW_METRES it is not drawn. The shapes come from zuerich-car-shape.js (pure). The
// look is made for this page; the instancing idea is the New York demo's (poc/webgpu/js/cars.js, MIT, Mr.doob), which is untouched.
import { threeLib, nullInNode } from './zuerich-tile-fade.js';
import { KINDS, PALETTE } from './zuerich-car-kinds.js';
import { lowerOutline, cabinOutline, glassOutlines, lampSlots, CABIN_INSET } from './zuerich-car-shape.js';

const merge = await import('three/addons/utils/BufferGeometryUtils.js').catch(nullInNode);

export const FAR_METRES = 90;      // m: beyond this a car is its painted body only
export const DRAW_METRES = 320;    // m: beyond this it is not drawn
const WHEEL_WIDTH = 0.2;
const SHADOW_ALPHA = 0.5;

const srgbToLinear = (value) => {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const linearOf = (hex) => [srgbToLinear((hex >> 16) & 255), srgbToLinear((hex >> 8) & 255), srgbToLinear(hex & 255)];
const PALETTE_LINEAR = PALETTE.map((entry) => linearOf(entry.rgb));

const LAMP_SIZE = { tail: [0.06, 0.1, 0.3], head: [0.06, 0.1, 0.27], indRear: [0.05, 0.07, 0.12], indFront: [0.05, 0.07, 0.12] };
const LAMP_COLOURS = {
  tailOff: [0.22, 0.015, 0.012], tailNight: [0.9, 0.03, 0.025], tailBrake: [3.2, 0.06, 0.05],
  headDay: [0.32, 0.33, 0.34], headNight: [3.4, 3.1, 2.4],
  indOff: [0.1, 0.05, 0.0], indOn: [3.2, 1.5, 0.05]
};

function shapeOf(THREE, points) {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) shape.lineTo(points[i][0], points[i][1]);
  shape.closePath();
  return shape;
}

function extrudeOutline(THREE, points, width) {
  const bevel = 0.08;
  const geometry = new THREE.ExtrudeGeometry(shapeOf(THREE, points), {
    depth: Math.max(0.1, width - 2 * bevel), bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 4
  });
  geometry.translate(0, 0, -(width - 2 * bevel) / 2);
  return geometry;
}

function glassGeometry(THREE, spec) {
  const { side, screens, half } = glassOutlines(spec);
  const parts = [];
  for (const sign of [1, -1]) {
    const flat = new THREE.ShapeGeometry(shapeOf(THREE, side)).toNonIndexed();
    flat.deleteAttribute('uv');
    if (sign < 0) flat.rotateY(Math.PI);
    flat.translate(0, 0, sign * (half + 0.012));
    parts.push(flat);
  }
  for (const quad of screens) {
    const geometry = new THREE.BufferGeometry();
    const [a, b, c, d] = quad;
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([...a, ...b, ...c, ...a, ...c, ...d]), 3));
    geometry.computeVertexNormals();
    parts.push(geometry);
  }
  return merge.mergeGeometries(parts, false);
}

function bodyGeometry(THREE, spec) {
  const lower = extrudeOutline(THREE, lowerOutline(spec), spec.wid);
  const cabin = extrudeOutline(THREE, cabinOutline(spec), spec.wid * CABIN_INSET);
  return merge.mergeGeometries([lower, cabin], false);
}

function wheelGeometry(THREE) {
  const R = 0.3;
  const tyre = new THREE.CylinderGeometry(R, R, WHEEL_WIDTH, 14).rotateX(Math.PI / 2);
  const hub = new THREE.CylinderGeometry(R * 0.62, R * 0.62, WHEEL_WIDTH + 0.02, 10).rotateX(Math.PI / 2);
  const parts = [paint(tyre, 0.035), paint(hub, 0.3)];
  for (let k = 0; k < 5; k++) {   // the spokes make the turning visible
    const spoke = new THREE.BoxGeometry(R * 1.1, 0.07, WHEEL_WIDTH + 0.04).rotateZ((k * Math.PI) / 5);
    parts.push(paint(spoke, 0.75));
  }
  return merge.mergeGeometries(parts.map((part) => part.toNonIndexed()), false);
}

function paint(geometry, value) {
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute('color', new threeLib.THREE.BufferAttribute(new Float32Array(count * 3).fill(value), 3));
  return geometry;
}

function blobTexture(THREE) {
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot((x + 0.5) / size - 0.5, (y + 0.5) / size - 0.5) * 2;
      const a = Math.max(0, 1 - d);
      const k = (y * size + x) * 4;
      data[k] = data[k + 1] = data[k + 2] = data[k + 3] = Math.round(255 * Math.min(1, a * 1.6) ** 1.6);   // alphaMap reads the green channel
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.needsUpdate = true;
  return texture;
}

/**
 * `createCarMesh({ scene, capacity, lib })` -> { begin, draw, end, dispose, drawn }. Per frame: `begin()`, `draw(...)` for every car
 * that is to be seen, `end()`. `draw(car, x, y, z, th, pitch, spin, distance, night, blink)`: `car` gives kind, colour, brake, ind;
 * (x, y, z) the centre of the car on the road; `spin` the wheels' angle (rad); `blink` whether the indicators are lit this moment.
 */
export function createCarMesh({ scene, capacity, lib = threeLib }) {
  const { THREE } = lib;
  const group = new THREE.Group();
  group.name = 'traffic-cars';
  scene.add(group);

  const bodyMaterial = new THREE.MeshStandardNodeMaterial({ roughness: 0.36, metalness: 0.2 });
  const glassMaterial = new THREE.MeshStandardNodeMaterial({ color: 0x0d1218, roughness: 0.07, metalness: 0.3 });
  const wheelMaterial = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.0 });
  const lampMaterial = new THREE.MeshBasicNodeMaterial({ color: 0xffffff });
  const shadowMaterial = new THREE.MeshBasicNodeMaterial({ color: 0x000000, transparent: true, depthWrite: false });
  shadowMaterial.opacityNode = lib.tsl.texture(blobTexture(THREE), lib.tsl.uv()).r.mul(SHADOW_ALPHA);
  shadowMaterial.polygonOffset = true;
  shadowMaterial.polygonOffsetFactor = -2;
  shadowMaterial.polygonOffsetUnits = -2;

  const mesh = (geometry, material, count, name, colours = false) => {
    const instanced = new THREE.InstancedMesh(geometry, material, count);
    instanced.count = 0;
    instanced.frustumCulled = false;
    instanced.name = name;
    if (colours) instanced.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
    group.add(instanced);
    return instanced;
  };

  const kinds = KINDS.map((spec) => ({
    spec,
    body: mesh(bodyGeometry(THREE, spec), bodyMaterial, capacity, `car-body-${spec.id}`, true),
    glass: mesh(glassGeometry(THREE, spec), glassMaterial, capacity, `car-glass-${spec.id}`),
    lamps: lampSlots(spec)
  }));
  const wheels = mesh(wheelGeometry(THREE), wheelMaterial, capacity * 4, 'car-wheels');
  const lamps = mesh(new THREE.BoxGeometry(1, 1, 1), lampMaterial, capacity * 8, 'car-lamps', true);
  const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const shadows = mesh(plane, shadowMaterial, capacity, 'car-shadows');
  shadows.renderOrder = 2;
  const all = [...kinds.flatMap((kind) => [kind.body, kind.glass]), wheels, lamps, shadows];

  const counts = { body: new Int32Array(kinds.length), wheels: 0, lamps: 0, shadows: 0 };
  let drawn = 0;

  // Writes a column-major matrix from the basis f (forward), u (up), r (right), each scaled, and the translation t.
  function put(array, index, f, u, r, sf, su, sr, tx, ty, tz) {
    const o = index * 16;
    array[o] = f[0] * sf; array[o + 1] = f[1] * sf; array[o + 2] = f[2] * sf; array[o + 3] = 0;
    array[o + 4] = u[0] * su; array[o + 5] = u[1] * su; array[o + 6] = u[2] * su; array[o + 7] = 0;
    array[o + 8] = r[0] * sr; array[o + 9] = r[1] * sr; array[o + 10] = r[2] * sr; array[o + 11] = 0;
    array[o + 12] = tx; array[o + 13] = ty; array[o + 14] = tz; array[o + 15] = 1;
  }

  const f = [0, 0, 0];
  const u = [0, 0, 0];
  const r = [0, 0, 0];
  const wf = [0, 0, 0];
  const wu = [0, 0, 0];
  const colour = [0, 0, 0];

  function setColour(instanced, index, rgb) {
    const a = instanced.instanceColor.array;
    a[index * 3] = rgb[0]; a[index * 3 + 1] = rgb[1]; a[index * 3 + 2] = rgb[2];
  }

  function basis(th, pitch) {
    const ct = Math.cos(th);
    const st = Math.sin(th);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    f[0] = ct * cp; f[1] = sp; f[2] = st * cp;
    u[0] = -ct * sp; u[1] = cp; u[2] = -st * sp;
    r[0] = f[1] * u[2] - f[2] * u[1]; r[1] = f[2] * u[0] - f[0] * u[2]; r[2] = f[0] * u[1] - f[1] * u[0];
  }

  const local = (x, y, z, out) => {
    out[0] = f[0] * x + u[0] * y + r[0] * z;
    out[1] = f[1] * x + u[1] * y + r[1] * z;
    out[2] = f[2] * x + u[2] * y + r[2] * z;
  };
  const off = [0, 0, 0];

  function drawWheels(spec, x, y, z, spin) {
    const array = wheels.instanceMatrix.array;
    const scale = spec.wheel / 0.3;
    const cs = Math.cos(spin);
    const sn = Math.sin(spin);
    for (const fx of [spec.wheelBase / 2, -spec.wheelBase / 2]) {
      for (const side of [-1, 1]) {
        local(fx, spec.wheel, side * (spec.wid / 2 - 0.14), off);
        for (let k = 0; k < 3; k++) {
          wf[k] = f[k] * cs + u[k] * sn;
          wu[k] = -f[k] * sn + u[k] * cs;
        }
        put(array, counts.wheels++, wf, wu, r, scale, scale, 1, x + off[0], y + off[1], z + off[2]);
      }
    }
  }

  function drawLamps(car, spec, slots, x, y, z, night, blink) {
    const array = lamps.instanceMatrix.array;
    for (const [lx, ly, lz, role] of slots) {
      let rgb;
      if (role === 'tail') rgb = car.brake ? LAMP_COLOURS.tailBrake : night ? LAMP_COLOURS.tailNight : LAMP_COLOURS.tailOff;
      else if (role === 'head') rgb = night ? LAMP_COLOURS.headNight : LAMP_COLOURS.headDay;
      else rgb = car.ind !== 0 && blink && (car.ind > 0) === (lz > 0) ? LAMP_COLOURS.indOn : LAMP_COLOURS.indOff;
      local(lx, ly, lz, off);
      const [sx, sy, sz] = LAMP_SIZE[role];
      put(array, counts.lamps, f, u, r, sx, sy, sz, x + off[0], y + off[1], z + off[2]);
      setColour(lamps, counts.lamps, rgb);
      counts.lamps++;
    }
  }

  return {
    get drawn() { return drawn; },
    begin() {
      counts.body.fill(0);
      counts.wheels = 0;
      counts.lamps = 0;
      counts.shadows = 0;
      drawn = 0;
    },
    draw(car, x, y, z, th, pitch, spin, distance, night, blink) {
      if (distance > DRAW_METRES) return;
      const kind = kinds[car.kind];
      const spec = kind.spec;
      basis(th, pitch);
      const index = counts.body[car.kind]++;
      put(kind.body.instanceMatrix.array, index, f, u, r, 1, 1, 1, x, y, z);
      setColour(kind.body, index, PALETTE_LINEAR[car.colour] ?? colour);
      put(kind.glass.instanceMatrix.array, index, f, u, r, 1, 1, 1, x, y, z);   // the glass keeps the body's index: it is drawn per kind
      drawn++;
      if (distance > FAR_METRES) return;
      drawWheels(spec, x, y, z, spin);
      drawLamps(car, spec, kind.lamps, x, y, z, night, blink);
      put(shadows.instanceMatrix.array, counts.shadows++, f, u, r, spec.len * 1.35, 1, spec.wid * 1.5, x, y + 0.03, z);
    },
    end() {
      kinds.forEach((kind, i) => {
        kind.body.count = counts.body[i];
        kind.glass.count = counts.body[i];
        kind.body.instanceMatrix.needsUpdate = true;
        kind.glass.instanceMatrix.needsUpdate = true;
        kind.body.instanceColor.needsUpdate = true;
      });
      wheels.count = counts.wheels;
      lamps.count = counts.lamps;
      shadows.count = counts.shadows;
      wheels.instanceMatrix.needsUpdate = true;
      lamps.instanceMatrix.needsUpdate = true;
      lamps.instanceColor.needsUpdate = true;
      shadows.instanceMatrix.needsUpdate = true;
    },
    /** Names and counts of the meshes, for the tests and the page's hook. */
    stats: () => ({ drawn, meshes: all.map((m) => ({ name: m.name, count: m.count })) }),
    dispose() {
      scene.remove(group);
      for (const m of all) {
        m.geometry.dispose();
        m.dispose?.();
      }
      for (const material of [bodyMaterial, glassMaterial, wheelMaterial, lampMaterial, shadowMaterial]) material.dispose();
    }
  };
}
