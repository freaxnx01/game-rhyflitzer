// PoC Zürich (#2853): the one material of every free-standing roof -- the mesh's own vertex colour, and per vertex `glow`
// (0..1): the underside of a shelter, a petrol station's canopy or the Bellevue's roofs lights up warm once the time preset
// turns the interior glow up, like the windows do. Browser only (three + TSL); zuerich-open-roof-mesh.js loads it.
import * as THREE from 'three/webgpu';
import { attribute, color, smoothstep } from 'three/tsl';
import { cityUniforms } from './zuerich-materials.js';

const GLOW_GAIN = 1.1;

export function createOpenRoofMaterial() {
  const material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
  material.emissiveNode = color(0xffd9a0).mul(attribute('glow', 'float')).mul(smoothstep(0.6, 1.2, cityUniforms.uInteriorGlow)).mul(GLOW_GAIN);
  return material;
}
