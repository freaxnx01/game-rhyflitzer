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
  Fn, float, vec3, vec4, uniform, attribute, length, min, max, exp, mix, select, dot, sqrt, normalize, pmremTexture,
  positionGeometry, positionWorld, cameraPosition
} from 'three/tsl';
import { TIME_PRESETS } from './lighting.js';
import { ringGeometry, curtainGeometry, hazeExpression, sceneFogExpression, HORIZON } from './zuerich-horizon.js';
import { CURVE_R } from '../../../backdrop.js';

const GOLDEN_ENV = TIME_PRESETS.golden.envIntensity;   // the ambient factor's reference: golden is 1
const GOLDEN_SUN = TIME_PRESETS.golden.sunIntensity;   // the hills' own light: full by day, down with the sun at dusk and night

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
  const uSunlight = uniform(1.0);
  const uSceneFog = uniform(0.0);   // #2769: 1 while it rains: the ring goes in the same haze as the city in front of it

  // hazeExpression's ops as TSL nodes: the shader builds the very haze node --test checks (PR#2653: a hand
  // transcription with exp(+x) went negative far out and painted the far ring and the curtains black).
  const NODE_OPS = {
    num: (v) => float(v), add: (a, b) => a.add(b), sub: (a, b) => a.sub(b), mul: (a, b) => a.mul(b),
    div: (a, b) => a.div(b), exp: (a) => exp(a), min: (a, b) => min(a, b), max: (a, b) => max(a, b)
  };

  // The haze colour is what the world's aerial fog fades into (lighting.js createAerialFogNode): the baked sky just
  // above the horizon in the view direction. The preset's flat fogColor (golden: beige 0xdcc5ae) read as a sand
  // band against the near-white fogged frame edge (PR#2653); without the baked sky the preset colours stand in.
  const hazeTarget = () => {
    if (!lighting.envRenderTarget) return null;
    const toFrag = positionWorld.sub(cameraPosition);
    const dir = toFrag.div(max(length(toFrag), float(0.001)));
    return pmremTexture(lighting.envRenderTarget.texture, normalize(vec3(dir.x, max(dir.y, float(0.015)), dir.z)), float(0)).rgb;
  };

  material.colorNode = Fn(() => {
    const start = sqrt(float(Math.LN2)).div(lighting.uFogDensity);   // where the scene fog reaches half
    const haze = hazeExpression(NODE_OPS, trueDistance, trueY, start, isCurtain);
    // the flat normal of the drawn surface, up-facing: the slopes show as lit or shaded facets
    const n = positionWorld.dFdx().cross(positionWorld.dFdy()).normalize().toVar();
    const sunward = select(n.y.lessThan(float(0)), n.negate(), n);
    const lit = float(0.38).add(float(1.25).mul(max(dot(sunward, uSun), float(0))));
    const hazeColour = hazeTarget() ?? mix(uFog, uSky, haze);
    const colour = attribute('tint').mul(lit).mul(uSunlight).mul(float(1).sub(haze)).add(hazeColour.mul(haze)).mul(uAmbient);
    const fogged = sceneFogExpression(NODE_OPS, trueDistance, lighting.uFogDensity).mul(uSceneFog);
    return vec4(mix(colour, hazeColour, fogged), 1.0);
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
    applyPreset(presetId, preset = TIME_PRESETS[presetId] ?? TIME_PRESETS.golden) {   // #2769: the overcast copy while it rains
      uFog.value.setHex(preset.fogColor);
      uSky.value.setHex(preset.skyHorizon);
      uSun.value.copy(preset.sunDir);
      uAmbient.value = preset.envIntensity / GOLDEN_ENV;
      uSunlight.value = Math.min(1, preset.sunIntensity / GOLDEN_SUN);
      uSceneFog.value = preset.horizonFog ?? 0;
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
