// #2445 (part 4/5 of #2439): the tile's baked ground colour as a texture, and the placeholder every mesh without
// one samples instead. One texture per loaded tile, shared by its meshes, never a material per tile: the shared
// `terrain` and `roadSurface` materials swap their sample per object (onObjectUpdate, zuerich-materials.js).
// three.js is not installed in node: the tests inject fakes through `lib`.
import { threeLib } from './zuerich-tile-fade.js';

export const GROUND_ANISOTROPY = 4;

/**
 * The tile's decoded colour map as the ground materials sample it: sRGB (the shader receives it decoded to linear),
 * `flipY = false` (the bake's row 0 is the north edge, the smallest z, so v grows with z), mipmaps on with
 * anisotropic filtering. The bitmap is decoded already; the upload and the mip generation happen at the first draw.
 */
export function makeGroundTexture(bitmap, lib = threeLib) {
  const { THREE } = lib;
  const texture = new THREE.Texture(bitmap);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  texture.generateMipmaps = true;
  texture.anisotropy = GROUND_ANISOTROPY;
  texture.needsUpdate = true;
  return texture;
}

/**
 * The 1 x 1 texture a mesh without a map samples: alpha 0, so the shader's mix weighs nothing in and the mesh looks
 * exactly as it did before the aerial colour. The same colour space, type and filters as the real maps -- a change
 * of sampler settings can end up in the compiled pipeline, and a filtered sample of a mipmap-less texture reads
 * black on WebGL, not the vertex colour.
 */
export function groundPlaceholder(lib = threeLib) {
  const { THREE } = lib;
  const texture = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.type = THREE.UnsignedByteType;
  texture.flipY = false;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}