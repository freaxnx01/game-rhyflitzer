// #2846: the colours of the grass, as TSL -- shared by the terrain's shader, which tints the ground where the tile's green
// map says something grows, and by the blades (zuerich-grass-mesh.js), so a blade has the colour of the ground it stands
// on. The pure half (the green map, the field, the layers) is zuerich-grass.js. three.js is imported here, so only the
// browser loads this module.
import * as THREE from 'three/webgpu';
import { Fn, vec2, color, uniform, clamp, mix, pow, smoothstep } from 'three/tsl';
import { noise2D } from './zuerich-materials.js';
import { luminanceOf } from './zuerich-ground-look.js';
import { GREEN_PX } from './zuerich-grass.js';

/** 1 while the grass shows: the ground's tint and the blades. `__poc.grass.show(false)` sets it to 0 on a live page. */
export const uGrass = uniform(1);

let enabled = true;

/** `?grass=0`: before the first material is made. The terrain's shader then holds no grass at all. */
export function setGrassEnabled(on) {
  enabled = Boolean(on);
}

export const grassEnabled = () => enabled;

// The greens, as sRGB hex (three converts): two of each kind, mixed by slow noise so no meadow is one colour.
const LAWN = [0x4f7a33, 0x668d3c];
const MEADOW = [0x66803a, 0x8a9448];
const WOOD = [0x34432a, 0x4a4a2e];
// the photo's mean brightness over grass (linear): a texel that bright keeps the palette's own brightness
const PHOTO_LEVEL = 0.19;
// how much of the palette replaces the photo where the map says fully green: the rest keeps the photo's own patches
const TINT = 0.86;

/**
 * The colour of what grows at `plan` (world x, z) for a `growth` of 0 (a mown lawn) over 0.5 (a meadow) to 1 (a wood's
 * floor): linear rgb. Patches some tens of metres wide differ, and within them every few metres a little.
 */
export const grassColour = Fn(([plan, growth]) => {
  const patch = smoothstep(0.25, 0.75, noise2D(plan.mul(0.045).add(vec2(17.0, 91.0))));
  const fine = noise2D(plan.mul(0.6).add(vec2(3.0, 57.0)));
  const lawn = mix(color(LAWN[0]), color(LAWN[1]), patch);
  const meadow = mix(color(MEADOW[0]), color(MEADOW[1]), patch);
  const wood = mix(color(WOOD[0]), color(WOOD[1]), patch);
  const toMeadow = clamp(growth.mul(2.0), 0.0, 1.0);
  const toWood = clamp(growth.mul(2.0).sub(1.0), 0.0, 1.0);
  return mix(mix(lawn, meadow, toMeadow), wood, toWood).mul(fine.mul(0.22).add(0.89));
});

/**
 * The ground's colour with the grass's tint: `photo` (the aerial colour, linear) turned to the grass's colour by the
 * green map's sample `green` (.r how green, .g what grows). The photo's light and dark stay, at a lower contrast.
 */
export const greenGround = Fn(([photo, green, plan]) => {
  const level = clamp(luminanceOf(photo).div(PHOTO_LEVEL), 0.45, 1.7);
  const grown = grassColour(plan, green.g).mul(pow(level, 0.6));
  return mix(photo, grown, green.r.mul(TINT).mul(uGrass));
});

/** The stand-in green map: one texel of nothing green, so a mesh without a map keeps its look. */
export function greenPlaceholder() {
  return makeGreenTexture(new Uint8Array([0, 140]), 1);
}

/**
 * A tile's green map (zuerich-grass.js greenMapSteps) as a texture: two bytes a texel, filtered linearly -- the map is
 * smooth, so its two-metre texels never show -- and unflipped (row 0 is the north edge, as the other ground maps').
 */
export function makeGreenTexture(bytes, px = GREEN_PX) {
  const texture = new THREE.DataTexture(bytes, px, px, THREE.RGFormat, THREE.UnsignedByteType);
  texture.colorSpace = THREE.NoColorSpace;
  texture.flipY = false;
  texture.generateMipmaps = false;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

/** The uv of a green map over a tile at the share `unit` (0 ... 1 across the box): its texel centres lie on the edges. */
export const greenUv = (unit) => unit.mul(GREEN_PX - 1).add(0.5).div(GREEN_PX);

/** GPU bytes of one tile's green map. */
export const GREEN_BYTES = GREEN_PX * GREEN_PX * 2;
