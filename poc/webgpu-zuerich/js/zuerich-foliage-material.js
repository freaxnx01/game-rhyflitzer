// #2847: the leaf material of the Zürich trees -- the shader half of zuerich-foliage.js. One material draws every crown of
// a tile: leaf cards cut out of the leaf atlas (alpha test, no sorting, no blending), the dark core behind them and the
// limbs. Lit as one round body (the cards' normals point out of the crown and are not turned on a card's back), a little
// sunlight comes through the leaves, each tree has its own green, and the near crowns move in the wind.
import * as THREE from 'three/webgpu';
import {
  Fn, float, vec2, vec3, attribute, texture, positionLocal, positionGeometry, positionWorld, normalViewGeometry,
  normalWorldGeometry, cameraPosition, time, sin, abs, floor, fract, mod, max, mix, step, smoothstep, dot, length, normalize, pow, dFdx, dFdy
} from 'three/tsl';
import { cityUniforms } from './zuerich-materials.js';
import { bayerThresholdNode } from './zuerich-tile-fade.js';
import { leafAtlas, ATLAS_CELL, KIND, KIND_SET_STEP, NEAR_CROWNS } from './zuerich-foliage.js';

/** The wind dies down from this share of the near crowns' range on, and is still where the coarse crowns stand alone (they would shimmer). */
const WIND_CALM_FROM = 0.7;

let atlas = null;

/**
 * The leaf atlas as a texture (made once, shared by the leaf materials) with the mean leaf colour of each cell. The first
 * call draws it, about a quarter of a second of work: `prepareLeafTexture` does that at the page's start, not in a tile's build.
 */
export function prepareLeafTexture(light = false) {
  if (atlas) return atlas;
  const { size, data, means } = leafAtlas(light ? ATLAS_CELL.light : ATLAS_CELL.normal);
  const map = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  atlas = { map, means: means.map(([r, g, b]) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace)) };
  return atlas;
}

/**
 * The leaf material. `range`: 'near' draws up to `reach` (the fine crowns), 'far' from there on (the coarse crowns of the
 * same trees); `reach` is `{ from, to }` in m, NEAR_CROWNS or the light profile's. The geometry carries `leaf` (u, v, kind,
 * shade) per vertex and `treeLook` (atlas cell, crown set, tint, seed) per tree, see zuerich-foliage.js.
 */
export function createLeafMaterial(range, reach = NEAR_CROWNS) {
  const { map, means } = prepareLeafTexture();
  // Lambert: no mirror light at all (a card seen edge-on would else turn as pale as the sky it mirrors), and the cheapest
  // lit pixel there is -- the cards of a crown lie over one another, so a crown's pixels are shaded several times
  const mat = new THREE.MeshLambertNodeMaterial({ side: THREE.DoubleSide });
  const leaf = attribute('leaf', 'vec4');
  const look = attribute('treeLook', 'vec4');
  const spot = attribute('treeSpot', 'vec3');
  const set = step(KIND_SET_STEP - 0.5, leaf.z);
  const kind = leaf.z.sub(set.mul(KIND_SET_STEP));
  const isCard = step(KIND.card - 0.5, kind).mul(step(kind, KIND.card + 0.5));
  const isBark = step(kind, KIND.bark + 0.5);
  const isCore = step(KIND.core - 0.5, kind);
  const wanted = abs(set.sub(look.y)).lessThan(0.5);
  const distance = length(positionWorld.sub(cameraPosition));
  // the tree's own distance, the same for all of its vertices: a crown changes tier as a whole
  const treeAway = length(spot.sub(cameraPosition));
  const day = float(1).sub(smoothstep(0.6, 1.3, cityUniforms.uInteriorGlow));

  // The vertex: the other crown set and whatever lies outside this material's range fold into one point (no pixel drawn);
  // the rest sways -- the whole crown slowly, more at the top, each card a little on its own.
  mat.positionNode = Fn(() => {
    const height = positionGeometry.y;
    const phase = look.w.mul(6.2832);
    const sway = sin(time.mul(0.9).add(phase)).add(sin(time.mul(2.1).add(phase.mul(1.7))).mul(0.4));
    const flutter = sin(time.mul(3.7).add(positionGeometry.x.mul(11.0)).add(positionGeometry.z.mul(13.0)).add(phase)).mul(isCard);
    const calm = float(1).sub(smoothstep(reach.from * WIND_CALM_FROM, reach.to, treeAway));
    const wind = vec3(sway.mul(0.09).mul(height).add(flutter.mul(0.035)), flutter.mul(0.025), sway.mul(0.05).mul(height).sub(flutter.mul(0.02))).mul(calm);
    const inRange = range === 'near' ? treeAway.lessThan(reach.to) : treeAway.greaterThan(reach.from);
    return wanted.and(inRange).select(positionLocal.add(wind), vec3(0));
  })();
  // The shadow pass looks from the sun, whose distance says nothing about the viewer's: there the crown is whole and still.
  mat.castShadowPositionNode = wanted.select(positionLocal, vec3(0));

  const cellX = mod(look.x, 2.0);
  const cellY = floor(look.x.div(2.0));
  // the uv run on past a cell (the core's, and a big card's that shows the picture several times) and are wrapped; the
  // cell's border is clear, so the seam does not show. The mip level comes from the unwrapped uv: at the wrap the
  // wrapped ones jump, and a line of pixels there would read the smallest mip.
  const inCell = fract(leaf.xy);
  const sample = texture(map, vec2(inCell.x.add(cellX).mul(0.5), inCell.y.add(cellY).mul(0.5))).grad(dFdx(leaf.xy).mul(0.5), dFdy(leaf.xy).mul(0.5));
  // Far away the smaller mip levels blur the gaps between the leaves; a lower threshold keeps the card's cover there.
  const cut = mix(float(0.5), float(0.22), smoothstep(25.0, 140.0, distance));
  const leafShown = sample.a.greaterThan(cut).or(isCard.lessThan(0.5));
  const nearShare = float(1).sub(smoothstep(reach.from, reach.to, treeAway));
  const dither = bayerThresholdNode();
  mat.maskNode = range === 'near' ? leafShown.and(nearShare.greaterThanEqual(dither)) : leafShown.and(nearShare.lessThan(dither));
  // the shadow pass looks from the sun: no range there, the leaves' outline alone
  mat.maskShadowNode = sample.a.greaterThan(0.4).or(isCard.lessThan(0.5));

  const mean = mix(mix(vec3(means[0]), vec3(means[1]), step(0.5, look.x)), mix(vec3(means[2]), vec3(means[3]), step(2.5, look.x)), step(1.5, look.x));
  // each tree its own green: darker and bluer at one end, lighter and yellower at the other
  const tint = mix(vec3(0.78, 0.9, 0.86), vec3(1.2, 1.1, 0.8), look.z);
  // the core: shaded leaves on the dark of the crown's inside
  const coreColour = mix(mean.mul(0.7), sample.rgb.mul(0.85), sample.a);
  const leafColour = mix(coreColour, sample.rgb, isCard).mul(tint);
  const bark = vec3(0.16, 0.115, 0.075);
  const albedo = mix(leafColour, bark, isBark).mul(leaf.w);
  mat.colorNode = albedo;
  // the card's normal as built, never turned on its back face: the crown is lit as one body
  mat.normalNode = normalViewGeometry;
  // sunlight through the leaves: the crown's shaded side glows a little, more so looking towards the sun
  mat.emissiveNode = Fn(() => {
    const sun = normalize(cityUniforms.uSkySunDir);
    const ray = normalize(positionWorld.sub(cameraPosition));
    const behind = max(dot(normalWorldGeometry, sun).negate(), 0.0);
    const through = pow(max(dot(ray, sun), 0.0), 4.0);
    // the core is the crown's inside: lit by the green light between the leaves, never black by day, whichever way its face looks
    return albedo.mul(cityUniforms.uSunColor).mul(day).mul(behind.mul(0.3).add(through.mul(0.5)).add(isCore.mul(0.22))).mul(float(1).sub(isBark));
  })();
  return mat;
}
