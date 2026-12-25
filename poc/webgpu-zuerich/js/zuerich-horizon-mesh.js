// #1657 Task 6: the horizon as the scene's backdrop group -- the two ring bands and the Alps curtains (zuerich-horizon.js)
// as three meshes on one MeshBasicNodeMaterial. The vertex node scales every vertex towards the camera (the ring spans
// 120 km; everything within 28.5 km is drawn at a uniform fifth, beyond that it tapers to the 5700 m the 6000 m far
// plane leaves) and drops it behind the earth's curvature; the depth node writes the pure module's depth window, so
// the world always covers the ring while nearer ridges cover farther ones; the colour node is the pure module's haze
// and colour, the light from the flat normal of the drawn surface as the game's backdrop shades it (#617). The
// material carries no scene fog (the ring brings its own haze) and casts no shadows; renderOrder -1 draws it before the
// sky and the world, frustumCulled stays off (the group is the whole horizon).
import * as THREE from 'three/webgpu';
import {
  Fn, float, vec3, vec4, uniform, attribute, length, min, max, exp, mix, select, equal, dot, sqrt,
  positionGeometry, positionWorld, cameraPosition
} from 'three/tsl';
import { TIME_PRESETS } from './lighting.js';
import { ringGeometry, curtainGeometry, HORIZON } from './zuerich-horizon.js';
import { CURVE_R } from '../../../backdrop.js';

const GOLDEN_ENV = TIME_PRESETS.golden.envIntensity;   // the ambient factor's reference: golden is 1

/**
 * The horizon ring and the Alps curtains of `zhr` (parseZhr's shape) as one group: { group, applyPreset(presetId),
 * stats() }. `reversedDepth` flips the depth window into the renderer's reversed convention (the PoC's renderer runs
 * reversed on both backends). applyPreset sets the ring's own haze colours, the sun and the night ambient factor; the
 * fog density is the lighting system's own uniform, shared. stats() = { bands: [band tris], ridges: curtain tris,
 * tris, visible }.
 */
export function createHorizon(zhr, lighting, reversedDepth = true) {
  const material = new THREE.MeshBasicNodeMaterial();
  material.fog = false;
  material.side = THREE.DoubleSide;   // the curtains show from either side; the ring's quads from above

  // The true (unscaled) position drives every draw rule: distance for scale, depth and haze, height for the valley.
  const trueDistance = length(positionGeometry.sub(cameraPosition));
  const trueY = positionGeometry.y;
  const isCurtain = attribute('haze');

  material.positionNode = Fn(() => {
    const p = positionGeometry;
    const d = length(p.sub(cameraPosition));
    const scale = min(float(HORIZON.scaleMax), float(HORIZON.scaleFar).div(max(d, float(0.001))));
    // backdrop.js's curveDrop: the earth's curvature sinks the far ring behind the horizon
    const dropped = vec3(p.x, p.y.sub(d.mul(d).div(float(2 * CURVE_R))), p.z);
    return cameraPosition.add(dropped.sub(cameraPosition).mul(scale));
  })();

  material.depthNode = Fn(() => {
    const d = trueDistance;
    const standard = float(1).sub(float(HORIZON.depthSpan)
      .mul(float(1).sub(min(d, float(HORIZON.depthMax)).div(float(HORIZON.depthMax)))));
    return reversedDepth ? float(1).sub(standard) : standard;
  })();

  const uFog = uniform(new THREE.Color(TIME_PRESETS.golden.fogColor));
  const uSky = uniform(new THREE.Color(TIME_PRESETS.golden.skyHorizon));
  const uSun = uniform(new THREE.Vector3().copy(TIME_PRESETS.golden.sunDir));
  const uAmbient = uniform(1.0);

  material.colorNode = Fn(() => {
    const d = trueDistance;
    const start = sqrt(float(Math.LN2)).div(lighting.uFogDensity);   // where the scene fog reaches half
    const len = select(equal(isCurtain, float(1)), float(HORIZON.hazeLen.curtain), float(HORIZON.hazeLen.ring));
    const risen = exp(max(d.sub(start), float(0)).div(len));         // 1 at the haze start, e-folds over len
    const h = float(HORIZON.hazeMin).add(float(HORIZON.hazeMax - HORIZON.hazeMin).mul(float(1).sub(risen)));
    const valley = float(HORIZON.valley.k).mul(float(1).sub(isCurtain))
      .mul(min(max(float(1).sub(trueY.div(float(HORIZON.valley.top))), float(0)), float(1)));
    const haze = h.add(float(1).sub(h).mul(valley));
    // the flat normal of the drawn surface, up-facing: the slopes show as lit or shaded facets
    const n = positionWorld.dFdx().cross(positionWorld.dFdy()).normalize().toVar();
    const sunward = select(n.y.lessThan(float(0)), n.negate(), n);
    const lit = float(0.38).add(float(1.25).mul(max(dot(sunward, uSun), float(0))));
    const hazeColour = mix(uFog, uSky, haze);
    const colour = attribute('tint').mul(lit).mul(float(1).sub(haze)).add(hazeColour.mul(haze)).mul(uAmbient);
    return vec4(colour, 1.0);
  })();

  const group = new THREE.Group();
  group.name = 'horizon';
  const bands = ringGeometry(zhr, (hex) => new THREE.Color(hex).toArray());
  const curtain = curtainGeometry(zhr, (hex) => new THREE.Color(hex).toArray());
  const added = [...bands, curtain].map((geometry, k) => {
    const buffer = new THREE.BufferGeometry();
    buffer.setAttribute('position', new THREE.BufferAttribute(geometry.position, 3));
    buffer.setAttribute('tint', new THREE.BufferAttribute(geometry.tint, 3));
    buffer.setAttribute('haze', new THREE.BufferAttribute(new Float32Array(geometry.position.length / 3)
      .fill(k === bands.length ? 1 : 0), 1));
    buffer.setIndex(new THREE.BufferAttribute(geometry.index, 1));
    const mesh = new THREE.Mesh(buffer, material);
    mesh.name = k === bands.length ? 'horizon-curtains' : `horizon-band-${k}`;
    mesh.renderOrder = -1;
    mesh.frustumCulled = false;
    group.add(mesh);
    return mesh;
  });

  return {
    group,
    /** Sets the ring's haze to `presetId`'s own fog and sky colours, sun and ambient factor (the night presets
     * darken the ring with the scene's envIntensity against golden's). */
    applyPreset(presetId) {
      const preset = TIME_PRESETS[presetId] ?? TIME_PRESETS.golden;
      uFog.value.setHex(preset.fogColor);
      uSky.value.setHex(preset.skyHorizon);
      uSun.value.copy(preset.sunDir);
      uAmbient.value = preset.envIntensity / GOLDEN_ENV;
    },
    stats() {
      return {
        bands: bands.map((band) => band.tris),
        ridges: curtain.tris,
        tris: bands.reduce((sum, band) => sum + band.tris, 0) + curtain.tris,
        visible: group.visible
      };
    }
  };
}
