// wireframe.js (#2438): the wireframe view for the class visit -- the whole world as triangle edges. It sets one override
// material, a dark background and a short fog right before each render of the scene and takes them back right after, so no
// game material ever changes and the rest of the game never sees the swap. No three.js import: node --test runs it on fakes.
export const WIRE = Object.freeze({ line: 0x8fd8e8, back: 0x07131f, near: 60, far: 600 });   // metres; the view is see-through, so far things must fade

export const isWireKey = (e) => e.code === 'KeyG' && !!e.ctrlKey;   // G for "Gitter"; a bare G is the Gemeinde boundaries

// sprites, lines, points, the sky dome, the backdrop and overlays are not the world's triangles
export function drawsTriangles(object, material) {
  return !!object.isMesh && !material.isShaderMaterial && material.fog !== false && material.depthTest !== false && material.opacity > 0;
}

function hideTheRest(scene) {
  const hidden = [];
  scene.traverseVisible((o) => {
    for (const m of [].concat(o.material || [])) if (m && m.visible && !drawsTriangles(o, m)) { m.visible = false; hidden.push(m); }
  });
  return hidden;
}

export function createWireView({ scene, renderer, material, background, fog }) {
  let on = false, lines = 0, saved = null;
  function restore() {
    if (!saved) return;
    scene.overrideMaterial = saved.override; scene.background = saved.background; scene.fog = saved.fog;
    renderer.shadowMap.enabled = saved.shadows;
    for (const m of saved.hidden) m.visible = true;
    saved = null;
  }
  function before() {
    restore();   // a render that threw never reached after()
    saved = { override: scene.overrideMaterial, background: scene.background, fog: scene.fog, shadows: renderer.shadowMap.enabled, hidden: hideTheRest(scene) };
    scene.overrideMaterial = material; scene.background = background; scene.fog = fog;
    renderer.shadowMap.enabled = false;
  }
  function after() {
    if (renderer.getRenderTarget() === null) lines = renderer.info.render.lines;
    restore();
  }
  return {
    fog,
    get on() { return on; },
    get lines() { return lines; },
    setOn(next) {
      on = !!next; lines = 0;
      if (on) { scene.onBeforeRender = before; scene.onAfterRender = after; return; }
      restore();
      delete scene.onBeforeRender; delete scene.onAfterRender;   // back to Object3D's own no-ops
    },
  };
}
