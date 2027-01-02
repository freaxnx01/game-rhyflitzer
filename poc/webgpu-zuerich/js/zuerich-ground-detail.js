// #2446: the ground's detail up close -- which surface a piece of ground is, and the set of grain layers the shader
// lays over it (zuerich-ground-look.js). The layers are greyscale: a surface's brightness over its own mean, baked from
// CC0 sets by tools/ground_detail_textures.py into assets/ground/. They carry no colour and no pattern: the setts, the
// slabs, the cracks and the patches are painted by the shader from coordinates, so nothing repeats and nothing blurs.
// three.js is not installed in node: the node tests inject fakes through `lib`.
import { threeLib } from './zuerich-tile-fade.js';

/**
 * The surfaces the shader tells apart. 0 to 5 are the material ids of pipeline/surface_osm.py (a road's `sf`, a texel of
 * a tile's .gm.png); `slab` and `kerb` are the sidewalk's own, `none` is ground the shader leaves alone (a building or
 * water in the material map, or no map at all), `quartzite` the long stones of the Sechseläutenplatz.
 */
export const SURFACE = Object.freeze({ asphalt: 0, sett: 1, paving: 2, gravel: 3, grass: 4, soil: 5, slab: 6, kerb: 7, none: 8, quartzite: 9 });

/**
 * The grain layers, in the order of the array texture. `metres` is the ground one repeat covers; `asset` the ambientCG
 * set it was baked from (CC0, see assets/ground/LICENSE.md). The first six are in the order of SURFACE: a surface's
 * layer is its own id; slabs take the concrete, kerb stones and quartzite the granite.
 */
export const DETAIL_LAYERS = Object.freeze([
  Object.freeze({ name: 'asphalt', asset: 'Asphalt031', metres: 1.7 }),
  Object.freeze({ name: 'granite', asset: 'Asphalt023S', metres: 0.9 }),
  Object.freeze({ name: 'concrete', asset: 'Concrete034', metres: 1.1 }),
  Object.freeze({ name: 'gravel', asset: 'Gravel043', metres: 1.6 }),
  Object.freeze({ name: 'grass', asset: 'Grass004', metres: 1.4 }),
  Object.freeze({ name: 'soil', asset: 'Ground054', metres: 2.2 })
]);

/** The layer a surface's grain comes from. */
export function detailLayer(surface) {
  if (surface === SURFACE.slab) return 2;
  if (surface === SURFACE.kerb || surface === SURFACE.quartzite) return 1;
  return surface >= 0 && surface < DETAIL_LAYERS.length ? surface : 0;
}

/** px: a layer's edge as baked, and on the light device profile (half: a quarter of the memory). */
export const DETAIL_SIZE = 1024;
export const DETAIL_SIZE_LIGHT = 512;
/** The byte a layer's mean is baked to: the stand-in layers are this grey, so the shader's grain is 0 until the set is there. */
export const DETAIL_MEAN = 128;
export const DETAIL_ANISOTROPY = 8;
export const DETAIL_URL = './assets/ground/';

/** GPU bytes of the set: one byte a texel, with its mip chain. */
export const detailBytes = (size = DETAIL_SIZE, layers = DETAIL_LAYERS.length) => Math.round(size * size * layers * 4 / 3);

/** The surface of a material-map byte: the bake's ids 0 to 5, everything else (255 = building or water) none. */
export const surfaceOfByte = (byte) => (byte >= 0 && byte <= SURFACE.soil ? byte : SURFACE.none);

// A road's own random number in 0 ... 1, the same at every load: where its patches and covers lie.
function roadSeed(road) {
  const [x, z] = road.pts?.[0] ?? [0, 0];
  const n = Math.sin(x * 12.9898 + z * 78.233 + (road.w || 0) * 3.7) * 43758.5453;
  return n - Math.floor(n);
}

/**
 * What the road shader reads at every vertex of a road: [surface, width, seed]. `surface` is the road's `sf` (absent:
 * asphalt), `width` the ribbon's width in metres -- 0 for a paved area, whose uv are no ribbon coordinates, so the
 * shader paints it in world coordinates and without wheel tracks, patches or covers -- and `seed` the road's own
 * random number.
 */
export function roadSurfaceRow(road, ribbonWidth) {
  const surface = Number.isInteger(road.sf) && road.sf >= 0 && road.sf <= SURFACE.soil ? road.sf : SURFACE.asphalt;
  return [surface, ribbonWidth, roadSeed(road)];
}

/** `count` vertices' worth of `row` appended to `out`. */
export function pushSurfaceRows(out, row, count) {
  for (let i = 0; i < count; i++) out.push(row[0], row[1], row[2]);
}

function arrayTexture(data, size, layers, lib) {
  const { THREE } = lib;
  const texture = new THREE.DataArrayTexture(data, size, size, layers);
  texture.format = THREE.RedFormat;
  texture.type = THREE.UnsignedByteType;
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = DETAIL_ANISOTROPY;
  texture.needsUpdate = true;
  return texture;
}

/** The stand-in the shader samples until the set is loaded, and for good when it fails: every layer one mean texel. */
export function detailPlaceholder(lib = threeLib) {
  return arrayTexture(new Uint8Array(DETAIL_LAYERS.length).fill(DETAIL_MEAN), 1, DETAIL_LAYERS.length, lib);
}

/** The set as one array texture of `layers` (a Uint8Array of `size` x `size` bytes each, in DETAIL_LAYERS' order). */
export function makeDetailTexture(layers, size, lib = threeLib) {
  const data = new Uint8Array(size * size * layers.length);
  layers.forEach((layer, index) => data.set(layer, index * size * size));
  return arrayTexture(data, size, layers.length, lib);
}

/** The red channel of `rgba` (a canvas's pixels) as one byte a pixel. */
export function redChannel(rgba) {
  const out = new Uint8Array(rgba.length / 4);
  for (let i = 0; i < out.length; i++) out[i] = rgba[i * 4];
  return out;
}

// The browser's way to a decoded image's pixels: drawn once into a canvas of its own size and read back.
function canvasPixels(bitmap, size) {
  const context = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true });
  context.drawImage(bitmap, 0, 0, size, size);
  return context.getImageData(0, 0, size, size).data;
}

const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Loads the set: every layer's file fetched and decoded off the main thread, then read back one layer a task (a
 * megabyte of pixels each, so no step is long), at `size` px. Resolves with the array texture, or with null when a
 * file fails: that is logged once, and the ground keeps its look without the grain. `decode`, `pixelsOf` and `pause`
 * are the node tests' stand-ins for createImageBitmap, the canvas and the task break.
 */
export async function loadGroundDetail({ url = DETAIL_URL, size = DETAIL_SIZE, fetchImpl = fetch, decode = null, pixelsOf = canvasPixels, pause = nextTask, lib = threeLib } = {}) {
  const decodeImage = decode ?? ((blob) => createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
  try {
    const bitmaps = await Promise.all(DETAIL_LAYERS.map(async (layer) => {
      const response = await fetchImpl(`${url}${layer.name}.webp`);
      if (!response.ok) throw new Error(`${layer.name}.webp: ${response.status}`);
      return decodeImage(await response.blob());
    }));
    const layers = [];
    for (const bitmap of bitmaps) {
      await pause();
      layers.push(redChannel(pixelsOf(bitmap, size)));
      bitmap.close?.();
    }
    await pause();
    return makeDetailTexture(layers, size, lib);
  } catch (error) {
    console.warn('Zürich: the ground detail textures failed to load; the ground keeps its look without the grain.', error);
    return null;
  }
}

/** px: a tile's material map edge (pipeline/ground_photo.py MAP_PX). */
export const MATERIAL_PX = 512;

/**
 * A tile's material map as a texture: one byte a metre-wide texel (the surface id, 255 = none), nearest and without
 * mipmaps -- ids must not blend -- and unflipped (row 0 is the north edge, as the colour map's).
 */
export function makeMaterialTexture(bytes, lib = threeLib, px = MATERIAL_PX) {
  const { THREE } = lib;
  const texture = new THREE.DataTexture(bytes, px, px, THREE.RedFormat, THREE.UnsignedByteType);
  texture.colorSpace = THREE.NoColorSpace;
  texture.flipY = false;
  texture.generateMipmaps = false;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

/** The stand-in material map: one texel of 255, so a mesh without a map gets no detail. */
export function materialPlaceholder(lib = threeLib) {
  return makeMaterialTexture(new Uint8Array([255]), lib, 1);
}

/** A decoded material map's bytes (`decodeMaterial` of zuerich-tile-fetch.js uses it in the browser). */
export function materialBytes(bitmap, pixelsOf = canvasPixels, px = MATERIAL_PX) {
  return redChannel(pixelsOf(bitmap, px));
}
