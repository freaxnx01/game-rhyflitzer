// #1511: the debug window's mark on the building it describes: a bright outline (thin tubes) drawn over everything (no depth test) and a
// floating label above the roof, positioned like the game's debug height labels (debug.js clampLabelY keeps it on screen).
import * as THREE from 'three/webgpu';
import { DEBUG_LABEL_NDC_MAX, clampLabelY } from '../../../debug.js';
import { ringCentre } from './zuerich-building-facts.js';
import { outlineSegments, markLabel } from './zuerich-debug-mark.js';
import { placeLabel } from './zuerich-label-place.js';

const MARK_COLOUR = 0xffe14a;
const LABEL_RISE = 3;      // m over the ridge
const ARROW_PX = 16;       // room the direction arrow takes in the label
const LABEL_FLOOR = 2;     // m over the ground: the label is never lowered below this
const EDGE_WIDTH = 0.35;   // m: a GPU line is one pixel wide, which is lost on a building; the outline is a thin box per edge

// A thin square tube along every segment (six floats each): 8 vertices, 12 triangles.
function tubeGeometry(segments, width) {
  const positions = [];
  const indices = [];
  const half = width / 2;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const along = new THREE.Vector3();
  const u = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i < segments.length; i += 6) {
    a.fromArray(segments, i);
    b.fromArray(segments, i + 3);
    along.subVectors(b, a).normalize();
    u.crossVectors(along, Math.abs(along.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize().multiplyScalar(half);
    v.crossVectors(along, u).normalize().multiplyScalar(half);
    const base = positions.length / 3;
    for (const end of [a, b]) {
      for (const [su, sv] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
        positions.push(end.x + u.x * su + v.x * sv, end.y + u.y * su + v.y * sv, end.z + u.z * su + v.z * sv);
      }
    }
    for (let k = 0; k < 4; k++) {
      const n = (k + 1) % 4;
      indices.push(base + k, base + n, base + 4 + k, base + n, base + 4 + n, base + 4 + k);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  geometry.setIndex(indices);
  return geometry;
}

/** One outline mesh (rebuilt only when the building changes) and one label element, both hidden until `show`. */
/** `panelElement` is the debug panel: the label keeps out of its rectangle (#1531). */
export function createBuildingMark({ scene, camera, labelElement, panelElement, ground }) {
  const material = new THREE.MeshBasicMaterial({ color: MARK_COLOUR, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
  const lines = new THREE.Mesh(new THREE.BufferGeometry(), material);
  lines.renderOrder = 1000;
  lines.frustumCulled = false;
  lines.visible = false;
  lines.name = 'debug-building-mark';
  scene.add(lines);

  const anchor = new THREE.Vector3();
  let shown = null;   // { id, x, y, z, floor, text }

  function show(building, facts) {
    if (shown && shown.id === building.id) return;
    const [x, z] = ringCentre(building.ring);
    lines.geometry.dispose();
    lines.geometry = tubeGeometry(outlineSegments(building.ring, ground, facts.eaves), EDGE_WIDTH);
    lines.visible = true;
    const text = markLabel(facts);
    labelElement.textContent = text;
    shown = { id: building.id, x, y: facts.ridge + LABEL_RISE, z, floor: facts.base + LABEL_FLOOR, text };
  }

  function hide() {
    shown = null;
    lines.visible = false;
    labelElement.hidden = true;
  }

  /** Once per frame, after the camera moved: puts the label over the roof, or at the screen edge with an arrow while its building is out of view. */
  function update() {
    if (!shown) return;
    camera.updateMatrixWorld();
    const tanHalf = Math.tan((camera.fov * Math.PI) / 360);
    const y = clampLabelY(camera.matrixWorldInverse.elements, tanHalf, shown.x, shown.y, shown.z, DEBUG_LABEL_NDC_MAX, shown.floor);
    anchor.set(shown.x, y, shown.z).project(camera);
    labelElement.hidden = false;
    const panel = panelElement && !panelElement.hidden ? panelElement.getBoundingClientRect() : null;
    // the label is measured with the arrow it may get, so it never grows into the panel afterwards
    const placed = placeLabel({
      ndc: { x: anchor.x, y: anchor.y, behind: anchor.z > 1 },
      view: { width: window.innerWidth, height: window.innerHeight },
      label: { width: labelElement.offsetWidth + ARROW_PX, height: labelElement.offsetHeight },
      panel
    });
    labelElement.textContent = placed.arrow ? `${placed.arrow} ${shown.text}` : shown.text;
    labelElement.style.left = `${placed.left}px`;
    labelElement.style.top = `${placed.top}px`;
  }

  return {
    show, hide, update,
    get id() { return shown ? shown.id : null; },
    get visible() { return lines.visible; },
    get label() { return shown ? shown.text : ''; }
  };
}
