// #2846: the blades of grass around the camera -- the drawing half of zuerich-grass.js. Two instanced meshes (a dense
// one at the viewer's feet, a thin one further out), each a lattice of seeds that wraps in a square following the
// camera, as the rain's drops do: a blade is fixed in the world and the page moves a handful of uniforms a frame, never
// a blade. Where a blade stands, how long it is and whether it is there at all, its vertex shader reads from the field
// (one texel a metre: the drawn ground's height, the density, what grows), which the page fills a few hundred cells a
// frame from the loaded tiles' green maps. Blades shrink to nothing with distance, so none pops in or out.
import * as THREE from 'three/webgpu';
import {
  Fn, float, vec2, vec3, vec4, color, uniform, attribute, texture, varying, cameraPosition, cameraViewMatrix, time,
  sin, cos, floor, fract, mix, clamp, smoothstep, step, max, cross, dot, normalize, length
} from 'three/tsl';
import { tileOf } from './zuerich-tile-grid.js';
import { uGrass, grassColour } from './zuerich-grass-look.js';
import { pointInRing } from './zuerich-geom.js';
import { FIELD, BLADE_SHAPE, FLOWER_HEAD, grassLayers, bladeBytes, latticeOffset, createGrassField, greenAt, shadeAt } from './zuerich-grass.js';

const FILL_CELLS = 420;       // field cells read a frame while any are due (16 384 in all; a drive brings in some tens a frame)
const ROAD_CLEAR = 0.7;       // m: no blade this close to a road's edge
const HEIGHT_UNITS = Object.freeze({ high: 255 * 256 / FIELD.perMetre, low: 255 / FIELD.perMetre });

// The numbers of the look (metres), tuned by eye on the GPU browser.
const LOOK = Object.freeze({
  lawn: 0.07, meadow: 0.34,  wood: 0.15,         // a blade's length by what grows
  halfWidth: 0.02, halfWidthMeadow: 0.028,      // half a tuft's width at its root
  flowerHead: 0.017,                             // about half a flower head's width
  flowers: 0.03,                                 // the share of a meadow's blades that are flowers
  meadowShare: 0.5, woodShare: 0.3,              // the share of tufts left in a meadow (long blades cover more) and on a wood's floor
  root: 0.3, tip: 0.9, tipMeadow: 0.62,          // a blade's brightness from its root to its tip (long blades shade one another)
  wind: 0.16                                     // how far a tip swings, in blade lengths
});

// Metres from the camera within which a blade shrinks to nothing.
const LENS_CLEAR = [0.7, 1.6];

// A fixed pseudo-random sequence: the blades stand where they stood at the last load (a screenshot can be compared).
function sequence(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// One tuft's seven vertices (as leaves in `position`, as a flower in `flower`), and a seed a tuft: its place in the
// unit square and two random numbers.
function bladeGeometry(count, seed) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(BLADE_SHAPE.leaf.flatMap(([x, y]) => [x, y, 0])), 3));
  geometry.setAttribute('flower', new THREE.BufferAttribute(Float32Array.from(BLADE_SHAPE.flower.flat()), 2));
  geometry.setIndex(BLADE_SHAPE.index.slice());
  const random = sequence(seed);
  const seeds = new Float32Array(count * 4);
  for (let k = 0; k < seeds.length; k++) seeds[k] = random();
  geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 4));
  geometry.instanceCount = count;
  return geometry;
}

function fieldTexture(field) {
  const map = new THREE.DataTexture(field.data, field.size, field.size, THREE.RGBAFormat, THREE.UnsignedByteType);
  map.colorSpace = THREE.NoColorSpace;
  map.flipY = false;
  map.generateMipmaps = false;
  map.magFilter = THREE.NearestFilter;
  map.minFilter = THREE.NearestFilter;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.needsUpdate = true;
  return map;
}

/**
 * The field at the world point `plan` (x, z), bilinear between its four cells: { height, density, growth, shade,
 * normal (the ground's, from the four heights) }. The heights are decoded per cell before they are mixed (two bytes each).
 */
function fieldAt(map, plan) {
  const cell = floor(plan);
  const share = fract(plan);
  const read = (dx, dz) => texture(map, cell.add(vec2(dx + 0.5, dz + 0.5)).div(FIELD.size)).level(0);
  const c00 = read(0, 0), c10 = read(1, 0), c01 = read(0, 1), c11 = read(1, 1);
  const heightOf = (c) => c.r.mul(HEIGHT_UNITS.high).add(c.g.mul(HEIGHT_UNITS.low)).add(FIELD.low);
  const h00 = heightOf(c00), h10 = heightOf(c10), h01 = heightOf(c01), h11 = heightOf(c11);
  const blend = (a, b, c, d) => mix(mix(a, b, share.x), mix(c, d, share.x), share.y);
  // the fourth byte is the growth in its high four bits and the shade in its low four
  const packed = [c00, c10, c01, c11].map((c) => c.a.mul(255.0).add(0.5));
  const growthOf = (byte) => floor(byte.div(16.0)).div(FIELD.steps);
  const shadeOf = (byte) => floor(byte.sub(floor(byte.div(16.0)).mul(16.0))).div(FIELD.steps);
  return {
    height: blend(h00, h10, h01, h11),
    density: blend(c00.b, c10.b, c01.b, c11.b),
    growth: blend(...packed.map(growthOf)),
    shade: blend(...packed.map(shadeOf)),
    normal: normalize(vec3(h00.add(h01).sub(h10).sub(h11).mul(0.5), 1.0, h00.add(h10).sub(h01).sub(h11).mul(0.5)))
  };
}

const FLOWERS = [0xd6d3c6, 0xd9b52c, 0x7d5fb0, 0xbf3d30];   // daisy white, buttercup yellow, violet, poppy red

function createBlades(layer, map, shared, seed) {
  const u = { centre: uniform(new THREE.Vector2()), offset: uniform(new THREE.Vector2()) };
  const blade = attribute('seed', 'vec4');
  const leaf = attribute('position', 'vec3');
  const rel = fract(blade.xy.add(u.offset)).sub(0.5);
  const plan = u.centre.add(rel.mul(layer.box));
  const at = fieldAt(map, plan);
  const root = vec3(plan.x, at.height, plan.y);
  const away = length(root.sub(cameraPosition));
  const r1 = blade.z, r2 = blade.w, r3 = fract(blade.z.mul(7.31).add(blade.w.mul(3.17))), r4 = fract(blade.w.mul(11.7).add(blade.z.mul(5.3)));

  const toMeadow = clamp(at.growth.mul(2.0), 0.0, 1.0);
  const toWood = clamp(at.growth.mul(2.0).sub(1.0), 0.0, 1.0);
  // a flower: mostly in a meadow, a few on a garden's lawn, none on a mown park lawn or in a wood
  const isFlower = step(r3, toMeadow.mul(toMeadow).mul(float(1.0).sub(toWood)).mul(shared.flowers));
  // whether this blade stands: the field's density against the blade's own number (a thinning edge, not a cut one),
  // fewer in a wood, and all of them shrinking to nothing over the layer's far band and at the square's edge
  const thinned = mix(mix(float(1.0), float(LOOK.meadowShare), toMeadow), float(LOOK.woodShare), toWood);
  const stands = smoothstep(r2.mul(0.7), r2.mul(0.7).add(0.3), at.density).mul(step(r4, thinned));
  const fade = float(1.0).sub(smoothstep(layer.fade[0], layer.fade[1], away))
    .mul(smoothstep(0.5, 0.44, max(rel.x.abs(), rel.y.abs())))
    // and none right at the lens: a blade a hand away fills the picture many times over and costs the frame for it
    .mul(smoothstep(LENS_CLEAR[0], LENS_CLEAR[1], away));
  const size = stands.mul(fade).mul(uGrass);

  const shape = mix(leaf.xy, attribute('flower', 'vec2'), isFlower);
  const along = shape.y;
  const lengthOf = mix(mix(float(LOOK.lawn), float(LOOK.meadow), toMeadow.mul(toMeadow)), float(LOOK.wood), toWood)
    .mul(r1.mul(0.9).add(0.55)).mul(mix(float(1.0), float(1.15), isFlower)).mul(shared.length).mul(size);
  // never thinner than a pixel: further away a blade stands for the tuft around it
  const pixel = away.mul(shared.pixel);
  const halfWidth = max(mix(float(LOOK.halfWidth), float(LOOK.halfWidthMeadow), toMeadow), pixel.mul(1.1));
  const headWidth = max(float(LOOK.flowerHead), pixel.mul(0.6));
  const angle = r4.mul(6.2832);
  const toCamera = normalize(vec3(cameraPosition.x.sub(root.x), 0.0, cameraPosition.z.sub(root.z)).add(vec3(0.0001, 0.0, 0.0)));
  // a leaf stands turned at random and leans the way it faces; a flower's head looks at the viewer
  const turned = vec3(cos(angle), 0.0, sin(angle));
  const lean = cross(turned, vec3(0.0, 1.0, 0.0));
  // ... and shows the viewer its front whichever way it is turned: one side to draw, half the pixels of a two-sided blade
  const front = mix(float(-1.0), float(1.0), step(0.0, dot(lean, toCamera)));
  const across = normalize(mix(turned.mul(front), cross(vec3(0.0, 1.0, 0.0), toCamera), isFlower));
  const facing = mix(lean, toCamera, isFlower);
  const bend = mix(r3.mul(0.5).add(0.2), float(0.06), isFlower);
  const calm = float(1.0).sub(smoothstep(layer.fade[0] * 0.5, layer.fade[1], away));
  const gust = sin(time.mul(1.1).add(plan.x.mul(0.23)).add(plan.y.mul(0.31))).mul(0.6)
    .add(sin(time.mul(2.3).add(plan.x.mul(0.71)).sub(plan.y.mul(0.53)).add(r1.mul(6.2832))).mul(0.4));
  const wind = vec3(0.8, 0.0, 0.6).mul(gust.mul(0.55).add(0.45)).mul(LOOK.wind).mul(calm);

  // Lambert: no mirror light (a blade seen edge-on would turn as pale as the sky), and the cheapest lit pixel there is
  const material = new THREE.MeshLambertNodeMaterial();
  material.positionNode = root
    .add(across.mul(shape.x).mul(mix(halfWidth, headWidth, isFlower)).mul(step(0.001, size)))
    .add(vec3(0.0, 1.0, 0.0).mul(along.mul(float(1.0).sub(bend.mul(along).mul(0.3))).mul(lengthOf)))
    .add(facing.mul(bend).add(wind).mul(along.mul(along)).mul(lengthOf))
    .sub(vec3(0.0, 0.02, 0.0));   // the root a little in the ground: the field's bilinear height is a centimetre off the drawn triangles

  const isHead = isFlower.mul(step(FLOWER_HEAD, along));
  const head = mix(mix(color(FLOWERS[0]), color(FLOWERS[1]), step(0.45, r2)), mix(color(FLOWERS[2]), color(FLOWERS[3]), step(0.95, r2)), step(0.86, r2));
  const straw = mix(float(0.0), float(0.25), step(0.88, r4).mul(toMeadow).mul(float(1.0).sub(toWood)));
  const green = mix(grassColour(plan, at.growth), color(0xa39a58), straw)
    .mul(r1.mul(0.24).add(0.88)).mul(mix(float(LOOK.root), mix(float(LOOK.tip), float(LOOK.tipMeadow), toMeadow), along));
  // under a tree the ground is darkened by the tree's blob, a decal the blades stand in front of: they take its shade
  const lit = float(1.0).sub(at.shade);
  material.colorNode = varying(mix(green, head, isHead).mul(lit));
  // lit as the ground it stands on, leaning a little the way the blade faces: a meadow is one surface, not a thousand mirrors
  const normal = normalize(at.normal.add(facing.mul(0.22)));
  material.normalNode = normalize(varying(cameraViewMatrix.mul(vec4(normal, 0.0)).xyz));

  const mesh = new THREE.Mesh(bladeGeometry(layer.count, seed), material);
  mesh.name = layer.name;
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return { mesh, u, layer };
}

// Whether (x, z) lies in one of the shapes the terrain is cut along there (a tunnel's mouth, a street cutting): no ground, no grass.
function inCut(shapes, x, z) {
  for (let k = 0; k < shapes.length; k++) if (pointInRing(x, z, shapes[k].ring)) return true;
  return false;
}

/**
 * The grass: `update()` is the frame's work (where the squares lie, and a few hundred cells of the field while any are
 * due), `show(on)` hides or shows it with the ground's tint, `stats()` says what is there. `world` is the tiled world
 * (its heights, its tiles' green maps, its roads and sidewalks), `grid` the tile grid, `profile` the device profile.
 */
export function createGrass({ scene, camera, world, grid, profile }) {
  const layers = grassLayers(profile);
  const reach = Math.max(...layers.map((layer) => layer.fade[1]));
  const records = new Map();
  const recordAt = (x, z) => {
    const cell = tileOf(x, z, grid);
    if (!cell) return null;
    const key = cell.j * grid.cols + cell.i;
    if (!records.has(key)) records.set(key, world.tile(`${cell.i}_${cell.j}`));
    return records.get(key);
  };
  const field = createGrassField({
    heightAt: world.heightAt,
    greenOf(x, z, out) {
      const record = recordAt(x, z);
      if (!record?.green) return null;
      greenAt(record.green, record.box, x, z, out);
      out[2] = record.shade ? shadeAt(record.shade, record.box, x, z) : 0;
      return out;
    },
    blocked: (x, z) => world.nearestRoad(x, z).gap < ROAD_CLEAR || world.walkAt(x, z) || inCut(world.tunnels.shapesAt(x, z), x, z) || inCut(world.cuttings.shapesAt(x, z), x, z)
  });
  const map = fieldTexture(field);
  const shared = { pixel: uniform(0.001), flowers: uniform(LOOK.flowers), length: uniform(1) };
  const blades = layers.map((layer, k) => createBlades(layer, map, shared, 2846 + k));
  for (const { mesh } of blades) scene.add(mesh);

  const forward = new THREE.Vector3();
  let shown = true;
  let inReach = false;
  let loaded = '';
  let uploads = 0;

  // Which of the tiles under the field have their green map: when that changes (a tile came or went), every cell is read again.
  function tilesUnder() {
    let key = '';
    for (const dz of [0, field.size]) {
      for (const dx of [0, field.size]) {
        const record = recordAt(field.origin.x + dx, field.origin.z + dz);
        key += record?.green ? `${record.id} ` : '- ';
      }
    }
    return key;
  }

  function placeLayers() {
    camera.getWorldDirection(forward);
    forward.y = 0;
    if (forward.lengthSq() > 1e-6) forward.normalize();
    for (const { u, layer } of blades) {
      const x = camera.position.x + forward.x * layer.ahead, z = camera.position.z + forward.z * layer.ahead;
      u.centre.value.set(x, z);
      u.offset.value.set(latticeOffset(x, layer.box), latticeOffset(z, layer.box));
    }
    shared.pixel.value = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / Math.max(1, window.innerHeight);
    return blades[blades.length - 1].u.centre.value;   // the wide layer's centre: the field's middle
  }

  return {
    update() {
      // high above the ground (a flight, a shot from above) no blade is within reach: nothing is drawn or read
      inReach = shown && camera.position.y - world.heightAt(camera.position.x, camera.position.z) < reach;
      for (const { mesh } of blades) mesh.visible = inReach;
      if (!inReach) return;
      records.clear();
      const centre = placeLayers();
      let changed = field.aim(centre.x, centre.y);
      const under = tilesUnder();
      if (under !== loaded) {
        loaded = under;
        field.refresh();
      }
      changed = field.step(FILL_CELLS) || changed;
      if (!changed) return;
      map.needsUpdate = true;
      uploads++;
    },
    show(on) {
      shown = Boolean(on);
      uGrass.value = shown ? 1 : 0;
      for (const { mesh } of blades) mesh.visible = shown && inReach;
    },
    /** Debug only: the look's knobs on a live page ({ flowers, length }). */
    tune(values = {}) {
      for (const [key, value] of Object.entries(values)) if (shared[key] && key !== 'pixel') shared[key].value = value;
      return { flowers: shared.flowers.value, length: shared.length.value };
    },
    stats: () => ({
      shown, inReach, profile: profile === 'light' ? 'light' : 'normal',
      layers: layers.map((layer) => ({ name: layer.name, blades: layer.count, box: layer.box, reach: layer.fade[1] })),
      blades: layers.reduce((sum, layer) => sum + layer.count, 0), draws: inReach ? blades.length : 0,
      bladeBytes: bladeBytes(layers), fieldBytes: field.data.length,
      field: { x: field.origin.x, z: field.origin.z, size: field.size, pending: field.pending, filled: field.filled, uploads }
    }),
    /** Debug only: the field's cell at (x, z) -- { height, density, growth, shade } -- as the blades read it. */
    cellAt: (x, z) => field.cellAt(x, z),
    /** Debug only: [green, growth] of the loaded tile's green map at (x, z), or null without one. */
    greenAt(x, z) {
      records.clear();
      const record = recordAt(x, z);
      return record?.green ? greenAt(record.green, record.box, x, z) : null;
    }
  };
}
