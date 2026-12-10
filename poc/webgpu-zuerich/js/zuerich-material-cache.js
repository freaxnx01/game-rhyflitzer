// #1551 Task 14: one shared material per key. Tiles never create materials; the cache makes each once and attaches the
// tile fade as the material's maskNode from outside (the facade materials are not edited). Layer null: a shared material that never
// fades (the global water, the coarse ground the streamer shows and hides itself).
import { threeLib } from './zuerich-tile-fade.js';

/**
 * `makePhoto(map)` (optional) makes a photo wall's material from its texture: the page passes zuerich-facades.js
 * createPhotoMaterial (camera fade and depth offset, as on the slice page); without it a plain textured material.
 */
export function createMaterialCache(fade, lib = threeLib, makePhoto = null) {
  const materials = new Map();

  function get(key, layer, make) {
    if (materials.has(key)) return materials.get(key);
    const material = make();
    if (layer !== null) attachFade(material, layer);
    materials.set(key, material);
    return material;
  }

  function attachFade(material, layer) {
    const mask = fade.maskNode(layer);
    // three 0.187 applies maskNode in the shadow pass too unless maskShadowNode is set: shadows are not dithered.
    if (!material.maskShadowNode) material.maskShadowNode = material.maskNode ?? lib.tsl.bool(true);
    material.maskNode = material.maskNode ? lib.tsl.and(material.maskNode, mask) : mask;
  }

  /** One photo material per building id; the texture is assigned (plain) or sampled (makePhoto) once the image has loaded. */
  function photo(buildingId, url) {
    return get(`photo:${buildingId}`, 'buildings', () => {
      const { THREE } = lib;
      if (makePhoto) {
        const map = new THREE.TextureLoader().load(url);
        map.colorSpace = THREE.SRGBColorSpace;
        return makePhoto(map);
      }
      const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
      new THREE.TextureLoader().load(url, (texture) => {
        texture.colorSpace = THREE.SRGBColorSpace;
        material.map = texture;
        material.needsUpdate = true;
      });
      return material;
    });
  }

  return { get, photo, all: () => [...materials.values()], keys: () => [...materials.keys()] };
}
