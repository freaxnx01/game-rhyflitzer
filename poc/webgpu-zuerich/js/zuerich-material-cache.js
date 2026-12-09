// #1551 Task 14: one shared material per key. Tiles never create materials; the cache makes each once and attaches the
// tile fade as the material's maskNode from outside (the facade materials are not edited).
import { threeLib } from './zuerich-tile-fade.js';

export function createMaterialCache(fade, lib = threeLib) {
  const materials = new Map();

  function get(key, layer, make) {
    if (materials.has(key)) return materials.get(key);
    const material = make();
    const mask = fade.maskNode(layer);
    // three 0.187 applies maskNode in the shadow pass too unless maskShadowNode is set: shadows are not dithered.
    if (!material.maskShadowNode) material.maskShadowNode = material.maskNode ?? lib.tsl.bool(true);
    material.maskNode = material.maskNode ? lib.tsl.and(material.maskNode, mask) : mask;
    materials.set(key, material);
    return material;
  }

  /** One photo material per building id; the texture is assigned when the image has loaded. */
  function photo(buildingId, url) {
    return get(`photo:${buildingId}`, 'buildings', () => {
      const { THREE } = lib;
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
