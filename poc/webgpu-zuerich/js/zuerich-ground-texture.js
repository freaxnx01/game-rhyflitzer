// #2445: the ground colour map's textures -- one per loaded tile, made from the fetch's decoded bitmap, and the
// transparent placeholder the meshes without one sample instead (alpha 0, so the shader's weight is 0 and they look
// as today). Both must agree on everything that can end up in the compiled shader: colour space, type, filters and
// flipY (the bake's row 0 is the north edge, v grows with z, so the real maps are never flipped).
// three.js is not installed in node: the node tests inject fakes through `lib`.
import { threeLib } from './zuerich-tile-fade.js';

/** The ground maps' anisotropy: one filtered sample per fragment, 4 taps at a grazing angle. */
export const GROUND_ANISOTROPY = 4;

/** The tile's ground colour map as a texture: sRGB (the shader samples it decoded to linear), mipmapped, unflipped. */
export function makeGroundTexture(bitmap, lib = threeLib) {
  const { THREE } = lib;
  const texture = new THREE.Texture(bitmap);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = GROUND_ANISOTROPY;
  texture.needsUpdate = true;
  return texture;
}

/**
 * The transparent stand-in for the ground colour map: one texel, alpha 0, otherwise the same as the real maps, so
 * the shader that samples it compiles exactly as the one that samples a tile's map (and gives weight 0 by the sampled
 * alpha -- a mesh without a map then looks as it does today, with no second shader).
 */
export function groundPlaceholder(lib = threeLib) {
  const { THREE } = lib;
  const texture = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  texture.generateMipmaps = true;   // a no-op at 1 x 1, but the filters stay the real maps' own
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
