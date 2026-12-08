// #1535: a red column over the spot of the finding the patrol beamed the car to, drawn through the houses so it is never hidden.
import * as THREE from 'three/webgpu';

const HEIGHT = 30;   // m
const RADIUS = 0.35;

/** `mark(finding)` puts the column on the finding's x/z, standing on `groundAt(x, z)`; `mark(null)` hides it. */
export function createFindingMark(scene, groundAt) {
  const material = new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.7, depthTest: false, depthWrite: false });
  const column = new THREE.Mesh(new THREE.CylinderGeometry(RADIUS, RADIUS, HEIGHT, 8), material);
  column.name = 'patrol-mark';
  column.renderOrder = 999;
  column.visible = false;
  scene.add(column);
  return (finding) => {
    column.visible = Boolean(finding);
    if (finding) column.position.set(finding.x, groundAt(finding.x, finding.z) + HEIGHT / 2, finding.z);
  };
}
