// #1783: the debug window's landmark labels: the name of each landmark near the car (or the flying camera) floats over it, like the
// building mark's label. A small pool of DOM labels; each is placed by projecting its anchor and hidden while it is behind the camera
// or off screen.
import * as THREE from 'three/webgpu';

const OFF_SCREEN = 1.05;   // NDC: a little past the edge still counts as on screen, so a label slides out instead of popping

/** `container` holds the label elements; `camera` projects the anchors. */
export function createLandmarkLabels({ container, camera }) {
  const anchor = new THREE.Vector3();
  let nearby = [];
  const elements = [];

  function element(k) {
    while (elements.length <= k) {
      const el = document.createElement('div');
      el.className = 'debug-landmark-label';
      el.hidden = true;
      container.appendChild(el);
      elements.push(el);
    }
    return elements[k];
  }

  function place(el, landmark) {
    anchor.set(landmark.x, landmark.y, landmark.z).project(camera);
    const visible = anchor.z < 1 && Math.abs(anchor.x) <= OFF_SCREEN && Math.abs(anchor.y) <= OFF_SCREEN;
    el.hidden = !visible;
    if (!visible) return;
    el.style.left = `${(anchor.x * 0.5 + 0.5) * window.innerWidth}px`;
    el.style.top = `${(1 - (anchor.y * 0.5 + 0.5)) * window.innerHeight}px`;
  }

  return {
    /** The landmarks to label (nearbyLandmarks' rows); the pool grows to the longest list it has seen. */
    set(landmarks) {
      nearby = landmarks;
      elements.forEach((el, k) => { el.hidden = true; el.textContent = nearby[k]?.name ?? ''; });
      nearby.forEach((landmark, k) => { element(k).textContent = landmark.name; });
    },
    /** Once per frame, after the camera moved. */
    update() {
      if (!nearby.length) return;
      camera.updateMatrixWorld();
      nearby.forEach((landmark, k) => place(element(k), landmark));
    },
    hide() {
      nearby = [];
      for (const el of elements) el.hidden = true;
    },
    /** The names of the landmarks labelled now (near enough), whether or not they are on screen. */
    get names() { return nearby.map((landmark) => landmark.name); },
    /** The names of the labels that are on screen now. */
    get visibleNames() { return elements.filter((el) => !el.hidden).map((el) => el.textContent); }
  };
}
