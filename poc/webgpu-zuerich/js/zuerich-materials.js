// PoC Sisseln (#987): the TSL materials the Sisseln slice needs, taken out of poc/webgpu/js/tsl-materials.js
// (MIT, (c) Mr.doob -- see LICENSE) and trimmed: no city-config.js, no Manhattan bounds, no Times Square neon.
// Kept as they were: the shared time-of-day uniforms, the noise and bump helpers, and the puddle / wetness masks
// that make `R` (wet roads) work. New here: village plaster, industrial wall, roof, field and river materials.
import { CROSSING_PAINT, MARKING_COLOURS } from './zuerich-marking-colours.js';
import { TILE } from './zuerich-tile-grid.js';
import { MAP_PX, EDGE_FADE_M, ASPHALT_DARK, ASPHALT_LIGHT, ROAD_WARMTH } from './zuerich-ground-map.js';
import { groundPlaceholder } from './zuerich-ground-texture.js';
import { SURFACE, materialPlaceholder } from './zuerich-ground-detail.js';
import { groundLook, warmthTint, luminanceOf, uGroundDetail } from './zuerich-ground-look.js';
import { SQUARE_COLOURS, KERB_STONE_HEX, QUARTZITE_COURSE } from './zuerich-paving-colours.js';
import { SHELTER } from './zuerich-weather.js';
import { LINING } from './zuerich-tunnel-look.js';
import * as THREE from 'three/webgpu';
import {
  Fn,
  float,
  vec2,
  vec3,
  color,
  uniform,
  attribute,
  uv,
  varying,
  texture,
  positionWorld,
  positionView,
  normalLocal,
  normalView,
  normalWorldGeometry,
  modelNormalMatrix,
  cameraPosition,
  cameraViewMatrix,
  time,
  sin,
  abs,
  floor,
  fract,
  min,
  max,
  clamp,
  mix,
  step,
  smoothstep,
  dot,
  length,
  normalize,
  pow,
  sqrt,
  fwidth,
  select,
  If,
  exp,
  vec4,
  output
} from 'three/tsl';

// Shared live uniforms controlled by the lighting / time-of-day presets (lighting.js writes them).
const cityUniforms = {
  uSunColor: uniform(new THREE.Color(0xffca92)),
  uSkyTopColor: uniform(new THREE.Color(0x2c568c)),
  uSkyHorizonColor: uniform(new THREE.Color(0xebd1b5)),
  uSkySunDir: uniform(new THREE.Vector3(-0.66, 0.34, -0.67).normalize()),
  uInteriorGlow: uniform(0.78),
  uRoadWetness: uniform(0.38),
  uCanyonBounce: uniform(0.52),
  uMetreGrid: uniform(0)
};

// #2769: what the rain shares between the falling streaks (zuerich-rain.js) and the road: its strength (0 when it does
// not rain -- the road's rain branch is then skipped), and the shelter grid around the viewer as a texture -- one byte a
// cell, 0 for the open sky, else the roof's height (zuerich-weather.js createShelterGrid) -- with where it lies.
const rainUniforms = {
  uRain: uniform(0),
  uShelterOrigin: uniform(new THREE.Vector2()),
  uShelterBase: uniform(0),
  shelterMap: new THREE.DataTexture(new Uint8Array(SHELTER.size * SHELTER.size), SHELTER.size, SHELTER.size, THREE.RedFormat, THREE.UnsignedByteType)
};
rainUniforms.shelterMap.needsUpdate = true;

/** 1 where rain reaches the world point `point`, 0 under a bridge deck or in a tunnel; `slack` m under a roof still count as on it. */
function rainReaches(point, slack) {
  const at = point.xz.sub(rainUniforms.uShelterOrigin).div(SHELTER.size * SHELTER.cell);
  const byte = texture(rainUniforms.shelterMap, at).level(0).r.mul(255.0);
  const roof = rainUniforms.uShelterBase.add(SHELTER.low).add(byte.sub(1.0).mul(SHELTER.step));
  return select(byte.lessThan(0.5), float(1.0), step(roof.sub(slack), point.y));
}

// Fast deterministic 2D -> 1D hash in TSL
const hash2D = Fn(([p]) => {
  return fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453));
});

// Smooth 2D value noise in TSL
const noise2D = Fn(([p]) => {
  const pv = vec2(p).toVar();
  const i = floor(pv).toVar();
  const f = fract(pv).toVar();
  const u = f.mul(f).mul(float(3.0).sub(f.mul(2.0))).toVar();
  const a = hash2D(i);
  const b = hash2D(i.add(vec2(1.0, 0.0)));
  const c = hash2D(i.add(vec2(0.0, 1.0)));
  const d = hash2D(i.add(vec2(1.0, 1.0)));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
});

/** Mikkelsen's surface-gradient hardware derivative bump mapping; `height` is evaluated once as a parameter. */
const bumpNormal = Fn(([height]) => {
  const h = float(height).toVar();
  const dpdx = positionView.dFdx();
  const dpdy = positionView.dFdy();
  const r1 = dpdy.cross(normalView);
  const r2 = normalView.cross(dpdx);
  const det = dpdx.dot(r1);
  const grad = det.sign().mul(h.dFdx().mul(r1).add(h.dFdy().mul(r2)));
  return det.abs().mul(normalView).sub(grad).normalize();
});

/** Box-filtered periodic pulse: the share of a `w`-wide footprint around `x` whose fract() lies in [a, b]. */
const filteredPulse = Fn(([x, a, b, w]) => {
  const p = float(x).toVar();
  const lo = float(a).toVar();
  const hi = float(b).toVar();
  const hw = max(float(w), 0.0001).mul(0.5).toVar();
  const integral = (t) => floor(t).mul(hi.sub(lo)).add(clamp(fract(t), lo, hi).sub(lo));
  return integral(p.add(hw)).sub(integral(p.sub(hw))).div(hw.mul(2.0));
});

/** `detail()` where `active` holds, else the value its own fade settles to: faded-out texture is skipped, not scaled. */
function fadedDetail(active, flat, detail) {
  const out = float(flat).toVar();
  If(active, () => {
    out.assign(detail());
  });
  return out;
}

// The low-lying spots of the road surface, where rainwater collects first.
function roadPuddleField(wx, wz) {
  const nMacro = noise2D(vec2(wx.mul(0.095), wz.mul(0.075)));
  const nMid = noise2D(vec2(wx.mul(0.25).add(19.4), wz.mul(0.22).add(11.8)));
  const nDetail = noise2D(vec2(wx.mul(0.68).sub(7.3), wz.mul(0.68).add(29.1)));
  return nMacro.mul(0.52).add(nMid.mul(0.34)).add(nDetail.mul(0.14));
}

/**
 * Wetness masks over the puddle field, driven by `wetness` (0 = bone dry ... 1 = after a downpour; cityUniforms.uRoadWetness
 * by default): x = damp stains (darker, satin), y = standing water (mirror-smooth), z = the wet film over everything.
 */
function roadWetMasks(field, drainage = 0.0, wetness = cityUniforms.uRoadWetness) {
  const w = wetness;
  const level = mix(float(0.86), float(0.56), clamp(w.sub(0.1).div(0.55), 0.0, 1.0)).add(drainage);
  const damp = smoothstep(level.sub(0.09), level.sub(0.015), field);
  const puddle = smoothstep(level, level.add(0.022), field).mul(smoothstep(0.1, 0.22, w));
  const film = smoothstep(0.2, 0.8, w);
  return vec3(damp, puddle, film);
}

// #2769: rain on standing water. The road is cut into cells, each with one drop at a time: a ring that spreads from a
// new place in the cell on the cell's own clock and dies before it reaches the cell's edge, so no neighbour is needed.
const RING = Object.freeze({ reach: 0.27, width: 0.035, height: 0.0022, fade: 0.05 });
const SPLASH = Object.freeze({ cells: 6.5, rate: 7.0, share: 0.86, height: 0.003, fade: 0.03 });
// Further off, where single rings cannot be told apart, the same water just shivers (RIPPLE), and past that its mirror
// only blurs (PUDDLE_BLUR, added to the puddles' roughness).
const RIPPLE = Object.freeze({ height: 0.0011, fade: 0.28 });
const PUDDLE_BLUR = 0.16;

/** A cell's drop: xy its place in the cell (`margin` from the edges), z its age 0 ... 1. One drop after another, `rate` a second. */
const cellDrop = Fn(([cell, rate, margin]) => {
  const beat = time.mul(rate).add(hash2D(cell.add(3.7))).toVar();
  const cycle = floor(beat);
  const drop = cell.add(vec2(fract(cycle.mul(0.137)), fract(cycle.mul(0.731))).mul(53.0)).toVar();
  const place = vec2(hash2D(drop), hash2D(drop.add(11.9))).mul(float(1.0).sub(margin.mul(2.0))).add(margin);
  return vec3(place, fract(beat));
});

/** The water's height (in ring heights) at `p`: a trough and a crest running outwards from each cell's drop, fading as they go. */
const rainRingLayer = Fn(([p, scale, shift, rate]) => {
  const q = p.mul(scale).add(shift).toVar();
  const drop = cellDrop(floor(q), rate, float(0.3)).toVar();
  const band = length(fract(q).sub(drop.xy)).sub(drop.z.mul(RING.reach)).div(RING.width).toVar();
  const calm = float(1.0).sub(drop.z);
  return sin(band.mul(3.14159)).mul(smoothstep(1.0, 0.0, abs(band))).mul(calm).mul(calm);
});

/** The splash of a drop on the wet road: a small bump that stands for a moment in some of the cells. */
const rainSplashLayer = Fn(([p]) => {
  const q = p.mul(SPLASH.cells).toVar();
  const drop = cellDrop(floor(q), float(SPLASH.rate), float(0.25)).toVar();
  const hit = step(SPLASH.share, hash2D(floor(q).add(drop.xy.mul(91.0))));
  return hit.mul(smoothstep(0.22, 0.0, length(fract(q).sub(drop.xy)))).mul(float(1.0).sub(drop.z));
});

/** The rings and splashes at `p`, in metres: only called near the viewer, where they can be told apart. */
function rainDrops(p, px, puddle, film) {
  const rings = rainRingLayer(p, float(1.15), vec2(0.0, 0.0), float(1.25)).add(rainRingLayer(p, float(1.73), vec2(13.7, 5.2), float(1.6)));
  const splash = rainSplashLayer(p).mul(smoothstep(SPLASH.fade, SPLASH.fade * 0.4, px)).mul(film).mul(float(1.0).sub(puddle));
  return rings.mul(RING.height).mul(puddle).mul(smoothstep(RING.fade, RING.fade * 0.4, px)).add(splash.mul(SPLASH.height));
}

/**
 * The relief the rain adds to the road at `px` metres a pixel, in metres: rings where water stands (`puddle`) and
 * splashes on the wet film near the viewer, a shiver on the standing water further off. Zero -- and none of it
 * computed -- while it does not rain, past the distance the shiver shows at, and where no rain reaches (under a deck).
 */
function rainRelief(px, puddle, film) {
  const relief = float(0.0).toVar();
  If(rainUniforms.uRain.greaterThan(0.001).and(px.lessThan(RIPPLE.fade)), () => {
    const p = positionWorld.xz;
    const drift = vec2(time.mul(1.7), time.mul(-1.3));
    const shiver = noise2D(p.mul(7.0).add(drift)).add(noise2D(p.mul(11.0).sub(drift.mul(1.3)))).sub(1.0)
      .mul(RIPPLE.height).mul(puddle).mul(smoothstep(RIPPLE.fade, RIPPLE.fade * 0.4, px)).toVar();
    If(px.lessThan(RING.fade), () => {
      shiver.addAssign(rainDrops(p, px, puddle, film));
    });
    relief.assign(shiver.mul(rainUniforms.uRain).mul(rainReaches(positionWorld, 0.6)));
  });
  return relief;
}

/**
 * #2418: 1 at the integer lines of `cell`, anti-aliased over `fw` (the cell's fwidth, in cell units per pixel).
 * World x/z cells keep the grid continuous across tile seams, so a step there shows as a kink in the line.
 */
const gridLine = Fn(([cell, fw]) => {
  const d = abs(fract(cell.sub(0.5)).sub(0.5)).div(fw);
  return float(1).sub(min(min(d.x, d.y), 1));
});

/**
 * #2418: the debug metre grid, an emissive add (not a recoloured albedo, which lighting and wet roads would tint) on
 * the two materials that draw the ground. Thin cyan lines every 1 m, stronger amber lines every 10 m; both fade out
 * once a pixel covers more than their spacing, so distant terrain turns calm instead of shimmering. Braced on
 * uMetreGrid (K / the debug window set its .value only -- no rebuild), with the derivative calls outside the branch.
 */
function metreGridEmissive() {
  const cThin = color(0x00e5ff).mul(0.9);
  const cStrong = color(0xffb000).mul(1.6);
  return Fn(() => {
    const fw = fwidth(positionWorld.xz).toVar();
    const px = length(fw).toVar();
    const out = vec3().toVar();
    If(cityUniforms.uMetreGrid.greaterThan(0.5), () => {
      const thin = gridLine(positionWorld.xz, fw).mul(smoothstep(0.5, 0.25, px));
      const strong = gridLine(positionWorld.xz.div(10), fw.div(10)).mul(smoothstep(5, 2.5, px));
      out.assign(max(cThin.mul(thin), cStrong.mul(strong)));
    });
    return out;
  })();
}

/**
 * Swiss village asphalt: a quieter surface than Manhattan's (no utility-cut patches, tar snakes or manholes), with
 * the same puddle field so `R` turns it wet and SSR puts the sky and the street lamps back into the standing water.
 * `wetness` defaults to the live uniform (so `R` keeps working); #1983's createTunnelFloorMaterial fixes it at 0 instead, for a
 * surface that is never wet, however the HUD's wetness is set. #2445: the damped aerial colour takes the place of the
 * asphalt pair's mean where the map has weight, the grit staying as a factor around 1 at half of today's range --
 * `aerial = false` (the tunnel floor) keeps the surface exactly as it was.
 */
function createRoadSurfaceMaterial(wetness = cityUniforms.uRoadWetness, aerial = true, surface = evenAsphalt()) {
  const mat = new THREE.MeshStandardNodeMaterial({ metalness: 0.2, roughness: 0.9 });
  // #2446: the surface's look up close -- its grain, and on a ribbon its bond, tracks, cracks, patches and covers
  const look = groundLook(surface.surface, surface.plan, surface.ribbon, surface.wear);

  // #1577: darker and a touch warm (r >= b) instead of the old blue-grey pair. A road in the shade of a street canyon
  // gets no sun, only the cool sky -- the baked sky environment and the hemisphere light -- and a blue-leaning albedo
  // under that light turned the carriageway blue.
  const cAsphaltDark = color(ASPHALT_DARK);
  const cAsphaltLight = color(ASPHALT_LIGHT);
  const cAsphaltMean = cAsphaltDark.add(cAsphaltLight).mul(0.5);
  // The canyon bounce (see emissiveNode): the hemisphere light's warm ground colour, at the share of the road's own
  // brightness a sunlit front sends back down. It stays well under the sunlight, so a lit road hardly notices it.
  const cCanyonBounce = color(0xc88a62);
  const CANYON_FILL = 0.08;

  const pixelSize = length(fwidth(positionWorld.xz));
  const puddleField = roadPuddleField(positionWorld.x, positionWorld.z);
  const wet = roadWetMasks(puddleField, 0.0, wetness);
  const damp = wet.x;
  const puddle = wet.y;
  const film = wet.z;
  const viewDir = normalize(cameraPosition.sub(positionWorld));
  const waterFresnel = pow(float(1.0).sub(clamp(viewDir.y, 0.0, 1.0)), 5.0).mul(0.98).add(0.02);
  // #2445: the per-object ground colour sample, on the shared material (null on the tunnel floor)
  const ground = aerial ? groundSample(TILE) : null;

  mat.colorNode = Fn(() => {
    const wx = positionWorld.x;
    const wz = positionWorld.z;
    const px = float(pixelSize).toVar();

    // #2446: until the grain layers are loaded (and for good if they fail) the old two-scale noise grit stands in for them
    const grit = float(0.0).toVar();
    If(uGroundDetail.lessThan(0.5), () => {
      const microAggregate = fadedDetail(px.lessThan(0.06), 0.5, () =>
        mix(float(0.5), noise2D(vec2(wx.mul(16.0), wz.mul(16.0))), smoothstep(0.06, 0.02, px)));
      const fineGrain = fadedDetail(px.lessThan(0.4), 0.5, () =>
        mix(float(0.5), noise2D(vec2(wx.mul(3.2), wz.mul(3.2))), smoothstep(0.4, 0.12, px)));
      grit.assign(fineGrain.sub(0.5).mul(0.3).add(microAggregate.sub(0.5).mul(0.22)));
    });
    const shade = look.x.mul(grit.add(1.0));
    // Water filling the pores darkens the surface: damp stains and pools most, the overall film a little
    const wetDarkening = mix(mix(float(1.0), float(0.72), damp), float(0.6), puddle).mul(mix(float(1.0), float(0.8), film));
    const asphalt = cAsphaltMean.mul(shade);
    if (!ground) return asphalt.mul(wetDarkening);
    return mix(asphalt, roadBase(ground.colour, surface.surface).mul(shade).mul(warmthTint(look.w)), ground.weight).mul(wetDarkening);
  })();

  mat.roughnessNode = Fn(() => {
    const px = float(pixelSize).toVar();
    const microRough = fadedDetail(px.lessThan(0.08), 0.04, () =>
      mix(float(0.04), noise2D(positionWorld.xz.mul(12.0)).mul(0.08), smoothstep(0.08, 0.03, px)));
    // #2446: worn tracks, sealed cracks, iron and polished stone are smoother than the asphalt around them
    const dry = float(0.90).add(microRough).sub(look.z);
    // The wet film only takes the edge off the mattness; real gloss is kept for damp stains and standing water
    const filmed = mix(dry, float(0.68), film.mul(0.7));
    // #2769: rain roughens the standing water where its rings are too far off to draw, so no puddle stays a still mirror
    const water = float(0.1).add(rainUniforms.uRain.mul(PUDDLE_BLUR).mul(smoothstep(0.03, 0.2, px)));
    return mix(mix(filmed, float(0.4), damp.mul(0.85)), water, puddle);
  })();

  // Water's Fresnel (F0 = 0.02) weights SSR and trades diffuse for reflection in the pools
  mat.metalnessNode = clamp(waterFresnel.mul(1.6), 0.0, 0.85).mul(max(puddle, max(damp.mul(0.35), film.mul(0.15))));

  // Gentle paving relief, flattened to mirror-smooth inside the puddles so their reflections stay crisp
  mat.normalNode = Fn(() => {
    const wx = positionWorld.x;
    const wz = positionWorld.z;
    const px = float(pixelSize).toVar();
    const swell = noise2D(vec2(wx.mul(0.55), wz.mul(0.55)).add(23.0)).sub(0.5).mul(0.02);
    const grit = fadedDetail(px.lessThan(0.12).and(uGroundDetail.lessThan(0.5)), 0.0, () =>
      noise2D(vec2(wx.mul(8.5), wz.mul(8.5))).sub(0.5).mul(0.006).mul(smoothstep(0.12, 0.035, px)));
    // #2769: the rain's rings and splashes ride on top; without rain the term is zero and its branch is not taken
    return bumpNormal(swell.add(grit).add(look.y).mul(float(1.0).sub(puddle)).add(rainRelief(px, puddle, film)));
  })();

  // The sky the standing water mirrors, as a cheap base under the screen-space reflection, plus the warm light the
  // sunlit fronts of a street bounce back down onto it (#1577): there is no global illumination, so without this the
  // shaded half of a canyon is lit by the blue sky alone. uCanyonBounce is each preset's own measure of it, the colour
  // the terracotta / limestone of the presets' hemiGround.
  mat.emissiveNode = Fn(() => {
    const roadFresnel = pow(clamp(float(1.0).sub(abs(viewDir.y)), 0.0, 1.0), 2.3);
    const skyMirror = mix(cityUniforms.uSkyHorizonColor, cityUniforms.uSkyTopColor, 0.40).mul(0.10);
    const canyonBounce = cCanyonBounce.mul(cityUniforms.uCanyonBounce).mul(CANYON_FILL);
    return skyMirror.mul(max(puddle, film.mul(0.35))).mul(roadFresnel).mul(cityUniforms.uInteriorGlow).mul(0.07).add(canyonBounce).add(metreGridEmissive());
  })();

  return mat;
}

/**
 * #2446: an even asphalt surface painted in world coordinates -- grain only, no tracks, cracks, patches or covers: the
 * tunnel floor, the motorway's carriageway, a portal's apron and a cutting's floor, whose meshes carry no surface rows.
 */
function evenAsphalt() {
  return { surface: float(SURFACE.asphalt), plan: positionWorld.xz, ribbon: vec2(0.0, 0.0), wear: float(0.0) };
}

/**
 * #2446: the surface of a road ribbon, from the `surf` rows of its vertices ([surface, width, seed], roadSurfaceRow):
 * the pattern lies in ribbon coordinates (metres across from the middle, metres along), so setts, tracks and patches
 * follow the street; a paved area (width 0) is painted in world coordinates.
 */
function ribbonSurface() {
  const row = attribute('surf', 'vec3');
  const width = row.y;
  const across = uv().x.sub(0.5).mul(width);
  return { surface: row.x, plan: mix(positionWorld.xz, vec2(across, uv().y), step(0.01, width)), ribbon: row.yz, wear: float(1.0) };
}

/** #2446: the road ribbons' material: the road surface, its look read from each road's own surface row. */
function createRoadRibbonMaterial() {
  return createRoadSurfaceMaterial(cityUniforms.uRoadWetness, true, ribbonSurface());
}

// #2446: asphalt is a near-neutral grey that takes its brightness from the photo. Stone (sett, paving blocks) keeps the
// warmth the road had before -- the asphalt pair's shares, blue damped (#1577, #2445): the old town's sett lanes are the
// canyons whose shade the sky fill turns blue, and the Niederdorfstrasse check holds the carriageway to that.
const ASPHALT_GREY = vec3(1.0, 0.97, 0.9);
const stoneGrey = () => vec3(1.0, ROAD_WARMTH.g, ROAD_WARMTH.b * ROAD_BLUE_DAMP);
const ASPHALT_NEUTRAL = 0.88;
const STONE_NEUTRAL = 0.6;
// The photo shows sunlit asphalt nearly as pale as the paving beside it. The road takes the photo's light and dark
// stretches at half their contrast around ASPHALT_LEVEL instead: the photo's usual asphalt (ASPHALT_PHOTO, after the
// road's gain) lands on it, so a street is a mid grey from the seat and from the air.
const ASPHALT_PHOTO = 0.3;
const ASPHALT_LEVEL = 0.12;
const STONE_GAIN = 0.85;

/** #2446: the colour a road's surface has before its look: the damped aerial colour, greyed by what the surface is. */
function roadBase(aerialColour, surface) {
  const warm = warmRoadColour(aerialColour);
  const photo = vec3(warm.r, warm.g, warm.b.mul(ROAD_BLUE_DAMP)).mul(ROAD_AERIAL_GAIN);
  const kind = floor(surface.add(0.5));
  const stone = kind.greaterThan(0.5).and(kind.lessThan(2.5));
  const brightness = luminanceOf(photo);
  const asphalt = sqrt(max(brightness, 0.0001).div(ASPHALT_PHOTO)).mul(ASPHALT_LEVEL);
  const grey = select(stone, stoneGrey().mul(brightness).mul(STONE_GAIN), ASPHALT_GREY.mul(asphalt));
  const neutral = select(kind.lessThan(0.5), float(ASPHALT_NEUTRAL), select(stone, float(STONE_NEUTRAL), float(0.0)));
  return mix(photo, grey, neutral);
}

// #2446: which surface a square's vertex is, read from its flat vertex colour (zuerich-squares.js: one colour a tone,
// the kerb band lighter than all of them) -- the mesh carries no other signal, and a new attribute would be a buffer more.
const linearRed = (hex) => { const c = ((hex >> 16) & 255) / 255; return c < 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const between = (a, b) => (linearRed(a) + linearRed(b)) / 2;
function squareSurface(vertexColour) {
  const red = vertexColour.r;
  return select(red.lessThan(between(SQUARE_COLOURS.asphalt, SQUARE_COLOURS.sett)), float(SURFACE.asphalt),
    select(red.lessThan(between(SQUARE_COLOURS.sett, SQUARE_COLOURS.quartzite)), float(SURFACE.sett),
      select(red.lessThan(between(SQUARE_COLOURS.quartzite, SQUARE_COLOURS.slabs)), float(SURFACE.quartzite),
        select(red.lessThan(between(SQUARE_COLOURS.slabs, KERB_STONE_HEX)), float(SURFACE.slab), float(SURFACE.kerb)))));
}

// The ground plane turned so that x runs along the quartzite's courses and y across them.
const quartzitePlan = (world) => vec2(
  world.x.mul(QUARTZITE_COURSE[0]).add(world.y.mul(QUARTZITE_COURSE[1])),
  world.y.mul(QUARTZITE_COURSE[0]).sub(world.x.mul(QUARTZITE_COURSE[1]))
);

/**
 * #1634: the paving slab and kerb stone of a sidewalk or traffic island -- the walk mesh's own vertex colour (paving
 * grey, kerb stone) and the same wet darkening as the road so a rained-on sidewalk reads as wet too. #2446: the slabs
 * and the kerb stones are drawn by groundLook (rows of long slabs, metre-long kerb stones) in place of the 0.5 m grid.
 */
function createWalkSurfaceMaterial() {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0.0, vertexColors: true });
  // #2446: slabs in rows on the walk's top; its upright faces are the kerb stones, jointed along the edge
  const upright = step(abs(normalWorldGeometry.y), 0.5);
  const alongKerb = vec2(positionWorld.x.add(positionWorld.z).mul(0.7071), positionWorld.y);
  const look = groundLook(mix(float(SURFACE.slab), float(SURFACE.kerb), upright), mix(positionWorld.xz, alongKerb, upright), vec2(0.0, 0.0), float(0.0));
  mat.colorNode = Fn(() => {
    const vertex = attribute('color', 'vec3');
    const wetDarkening = mix(float(1.0), float(0.75), smoothstep(0.2, 0.8, cityUniforms.uRoadWetness));
    return vertex.mul(wetDarkening).mul(look.x).mul(warmthTint(look.w));
  })();
  mat.normalNode = bumpNormal(look.y);
  return mat;
}

/**
 * #1719: the paving and kerb-stone band of a square or pedestrian area -- the mesh's own vertex colour (tone, kerb
 * stone), the same wet darkening as the road, and (#2446) the surface its tone names drawn by groundLook -- slabs,
 * setts, asphalt or quartzite, told apart by that flat colour.
 */
function createSquareSurfaceMaterial() {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0.0, vertexColors: true });
  // #2446: slabs, setts or asphalt by the square's tone; the kerb band is plain stone (its direction is not known here)
  const surface = squareSurface(attribute('color', 'vec3'));
  const stones = select(surface.greaterThan(SURFACE.quartzite - 0.5), quartzitePlan(positionWorld.xz), positionWorld.xz);
  const plan = select(abs(surface.sub(SURFACE.kerb)).lessThan(0.5), vec2(0.5, 0.0), stones);
  const look = groundLook(surface, plan, vec2(0.0, 0.0), float(1.0));
  mat.colorNode = Fn(() => {
    const vertex = attribute('color', 'vec3');
    const wetDarkening = mix(float(1.0), float(0.75), smoothstep(0.2, 0.8, cityUniforms.uRoadWetness));
    return vertex.mul(wetDarkening).mul(look.x).mul(warmthTint(look.w));
  })();
  mat.normalNode = bumpNormal(look.y);
  // No polygon offset: pushed back by even one step, the paving loses to the terrain 4 cm below it from about 35 m on, and
  // its edge runs ahead of the car. SQUARE_LIFT under ROAD_LIFT is what keeps a crossing street on top.
  return mat;
}

// #2858: the lamps of a road tube are no lights: what they light glows by itself at the level they would bring it to.
const TUNNEL_LAMP_COLOUR = color(0xffe9c8);
const TUNNEL_LAMP = Object.freeze({ mouth: 0.55, full: 10, entryGain: 0.9, skyReach: 30, skyLeft: 0.06 });
const TUNNEL_FLOOR_COLOUR = 0x565451;   // asphalt under the lamps: a neutral grey, the warm light already taken in
const TUNNEL_FLOOR_SHARE = 0.5;

/**
 * How bright a tube's lamps are `depth` m behind its nearest daylight end: on from the mouth, full a few metres in, and by day
 * brighter still over the first LINING.entry m -- the entry lighting a real tunnel has so that its mouth is no black hole to an
 * eye coming out of the sun. 0 outside (the floor ribbon reaches out of the mouth). `entryShare` is how much of that entry
 * lighting a surface gets: 0 in an underpass, which is a lamp row under a street and no tunnel.
 */
function tunnelLamp(depth, entryShare = 1) {
  const day = float(1.0).sub(smoothstep(0.6, 1.2, cityUniforms.uInteriorGlow));
  const entry = float(1.0).sub(smoothstep(0.0, LINING.entry, depth)).mul(day).mul(TUNNEL_LAMP.entryGain).mul(entryShare);
  return mix(float(TUNNEL_LAMP.mouth), float(1.0), smoothstep(0.0, TUNNEL_LAMP.full, depth)).add(entry).mul(step(0.001, depth));
}

/** The share of the sky's ambient light that still reaches `depth` m behind a tube's nearest daylight end (an occlusion factor). */
function tunnelSky(depth) {
  return mix(float(1.0), float(TUNNEL_LAMP.skyLeft), smoothstep(0.0, TUNNEL_LAMP.skyReach, depth));
}

/** #1983: the floor of a road tube, sheltered from the rain -- the road surface with its wetness fixed at 0, so a tunnel never
 *  shows the mirror puddles or damp stains that make a road look rained on. #2445: no aerial colour either, the photo there
 *  shows the ground above the tube. */
function createTunnelFloorMaterial() {
  const mat = createRoadSurfaceMaterial(float(0), false);
  // #2858: lit by the tube's lamps, as its lining is, and out of the sky's ambient light behind the mouth
  const depth = attribute('depth', 'float');
  const lamps = color(TUNNEL_FLOOR_COLOUR).mul(tunnelLamp(depth)).mul(TUNNEL_FLOOR_SHARE);
  mat.emissiveNode = mat.emissiveNode.add(lamps);
  mat.aoNode = tunnelSky(depth);
  return mat;
}

// A painted marking: matte, pushed towards the eye by the polygon offset so the flat paint never z-fights with the ribbon
// it lies on.
function createPaintMaterial(color) {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.75, metalness: 0, color });
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -2;
  return mat;
}

/** #1902: the white road markings (lane lines, bike lanes, #2378) -- worn off-white. */
function createRoadMarkingMaterial() {
  return createPaintMaterial(MARKING_COLOURS.line);
}

// #1902: crossingPaintResponse() of zuerich-marking-colours.js in TSL, on the lit colour (`output`: after the lights and the
// fog, before the tone mapper). The why and the numbers are there.
const crossingPaintOutput = Fn(() => {
  const { knee, ceiling, minGreenPerRed, maxGreenPerRed, shadeGreenPerRed } = CROSSING_PAINT;
  const red = max(output.r, 0.0001);
  const span = ceiling - knee;
  const overKnee = max(red.sub(knee), 0);
  const limited = min(red, knee).add(float(1).sub(exp(overKnee.div(span).negate())).mul(span));
  const greenPerRedLimit = mix(shadeGreenPerRed, maxGreenPerRed, clamp(red.div(knee), 0, 1));
  const greenPerRed = clamp(output.g.div(red), minGreenPerRed, greenPerRedLimit);
  return vec4(limited, limited.mul(greenPerRed), output.b.mul(limited.div(red)), output.a);
});

/**
 * #1902: a zebra crossing's stripes -- traffic yellow, as the Swiss Fussgängerstreifen are (SSV Art. 77). The paint holds its
 * yellow in full sun and in the shade (crossingPaintOutput); the white markings keep the plain paint material.
 */
function createCrossingMaterial() {
  const mat = createPaintMaterial(MARKING_COLOURS.crossing);
  mat.outputNode = crossingPaintOutput();
  return mat;
}

/**
 * #1578: the lamps of the traffic lights -- unlit, so a lit lens shows its own colour at noon and in the dark alike and a dark one
 * stays dark; each instance's colour (set by zuerich-signals.js from the phase) is the lens.
 */
function createSignalLampMaterial() {
  return new THREE.MeshBasicNodeMaterial({ color: 0xffffff });
}

/**
 * #2412: the tram rails set into the pavement -- dark steel (a Rillenschiene's head seen from the street). Fully rough:
 * the paint's 0.75 let the sky's specular wash a thin strip out to pale blue-grey at a low camera.
 */
function createTramRailMaterial() {
  const mat = createPaintMaterial(MARKING_COLOURS.tramRail);
  mat.roughness = 1;
  return mat;
}

// Camera-independent wall frame: resolve the dominant axis in the vertex shader and keep it flat across the face.
const wallNormal = varying(normalize(modelNormalMatrix.mul(normalLocal)), 'vWallNormal');

// Metres along the wall, whichever way it faces, so the window grid does not shear on a turned building.
function wallCoordinate() {
  return select(abs(wallNormal.x).greaterThan(abs(wallNormal.z)), positionWorld.z, positionWorld.x);
}

// Only the upright faces get windows; roofs and floors stay blank.
function wallFacing() {
  return smoothstep(0.35, 0.75, float(1.0).sub(abs(wallNormal.y)));
}

const BAY = 2.2;      // window bay, matching the game's FACADE.half * 2
const STOREY = 3.0;   // storey height, matching the game's FACADE.storey

/**
 * Window grid on a wall: x = pane coverage, y = how lit the pane is. `baseY` is the attribute holding the building's
 * own ground height, so the storeys start at the ground of each building rather than at sea level.
 */
function facadeWindows(litProbability, seed) {
  const u = wallCoordinate().div(BAY);
  const v = positionWorld.y.sub(attribute('baseY', 'float')).sub(0.9).div(STOREY);
  const fw = fwidth(vec2(u, v)).toVar();
  const pane = filteredPulse(fract(u), 0.22, 0.78, fw.x).mul(filteredPulse(fract(v), 0.18, 0.72, fw.y));
  const aboveGround = step(0.0, v);
  const cell = floor(vec2(u, v)).add(seed);
  const lit = step(hash2D(cell), litProbability).mul(cityUniforms.uInteriorGlow.min(1.0));
  return vec2(pane.mul(wallFacing()).mul(aboveGround), lit);
}

/** Swiss village plaster: a warm, slightly uneven render with shuttered windows that light up at night. */
function createPlasterFacadeMaterial() {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0.0 });
  const windows = facadeWindows(float(0.45), vec2(3.7, 8.1));

  mat.colorNode = Fn(() => {
    // Each building gets its own shade of render, varying slowly across the village
    const tint = noise2D(positionWorld.xz.mul(0.045));
    const plaster = mix(color(0xe8e0d2), color(0xd2c3ad), smoothstep(0.3, 0.8, tint));
    const grain = noise2D(positionWorld.xz.mul(7.0).add(positionWorld.y.mul(7.0))).mul(0.06).sub(0.03);
    const glass = mix(color(0x2a3038), color(0x8aa6b8), float(0.25));
    return mix(plaster.add(grain), glass, windows.x.mul(0.9));
  })();

  mat.roughnessNode = mix(float(0.92), float(0.22), windows.x);
  mat.emissiveNode = color(0xffd9a0).mul(windows.x).mul(windows.y).mul(cityUniforms.uInteriorGlow).mul(1.6);
  return mat;
}

/** The works and sheds of the Sisslerfeld: plain profiled grey wall, a few lit windows at night. */
function createIndustrialWallMaterial() {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.72, metalness: 0.15 });
  const windows = facadeWindows(float(0.18), vec2(11.3, 2.9));

  mat.colorNode = Fn(() => {
    const shade = noise2D(positionWorld.xz.mul(0.03).add(5.0));
    const panel = mix(color(0x9aa0a6), color(0x7c838a), smoothstep(0.35, 0.75, shade));
    const glass = color(0x39434d);
    return mix(panel, glass, windows.x.mul(0.85));
  })();

  // Trapezoidal sheet profile every 25 cm, only on the upright faces
  mat.normalNode = Fn(() => {
    const rib = sin(wallCoordinate().mul(25.0)).mul(0.0025).mul(wallFacing());
    return bumpNormal(rib);
  })();

  mat.emissiveNode = color(0xdfe6ff).mul(windows.x).mul(windows.y).mul(cityUniforms.uInteriorGlow).mul(1.1);
  return mat;
}

/**
 * Roofs. The works keep their standing-seam grey; every other roof takes its colour from the `roofTint` vertex attribute
 * (zuerich-buildings.js: linear rgb of zuerich-roof-colours.js roofStyle, and in w how weathered the roof is), so one
 * mesh shows clay, Eternit, copper, gravel, green and bitumen roofs. Tiles vary a little; slow patches of soot and moss
 * take as much of the roof as w allows.
 */
function createRoofMaterial(industrial = false) {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: industrial ? 0.25 : 0.0 });
  if (industrial) {
    mat.colorNode = Fn(() => mix(color(0x565c62), color(0x6e747a), smoothstep(0.25, 0.8, noise2D(positionWorld.xz.mul(1.4)))))();
    return mat;
  }
  const soot = color(0x33352c);

  mat.colorNode = Fn(() => {
    const tint = attribute('roofTint', 'vec4');
    const tile = noise2D(positionWorld.xz.mul(3.2));
    const patch = noise2D(positionWorld.xz.mul(0.31).add(7.3));
    const base = tint.xyz.mul(mix(float(0.88), float(1.08), smoothstep(0.25, 0.8, tile)));
    const worn = smoothstep(float(0.8).sub(tint.w.mul(0.55)), float(1.0).sub(tint.w.mul(0.3)), patch);
    return mix(base, mix(base, soot, 0.4), worn);
  })();
  return mat;
}

/** The Rhine and the village ponds: wind-driven ripples, Fresnel metalness so SSR mirrors the banks and the sky. */
function createWaterMaterial() {
  const mat = new THREE.MeshStandardNodeMaterial({ metalness: 0.0, roughness: 0.2 });

  // [tile size (m), drift direction, slope]: incommensurate scales so no pattern repeats
  const LAYERS = [
    [37.0, 0.31, 0.055],
    [13.1, 2.17, 0.06],
    [4.7, 4.41, 0.05]
  ];

  // The mean wave slope at this point, as (dy/dx, dy/dz)
  const waveSlope = Fn(() => {
    const p = positionWorld.xz;
    const t = time;
    // Wind patches drifting with the breeze: large-scale wave energy that hides the tiling
    const gust = smoothstep(0.2, 0.8, noise2D(p.mul(0.006).add(vec2(t.mul(0.012), t.mul(-0.008)))));
    const energy = mix(float(0.5), float(1.25), gust).toVar();

    const slope = vec2(0.0, 0.0).toVar();
    for (const [size, heading, sigma] of LAYERS) {
      const drift = vec2(Math.cos(heading), Math.sin(heading)).mul(t.mul(0.9 / Math.sqrt(size)));
      const q = p.div(size).add(drift);
      const here = noise2D(q);
      const dx = noise2D(q.add(vec2(0.04, 0.0))).sub(here);
      const dz = noise2D(q.add(vec2(0.0, 0.04))).sub(here);
      slope.addAssign(vec2(dx, dz).mul(energy.mul(sigma).mul(25.0)));
    }
    return slope;
  })();

  // Banks and weir walls keep their own normal; only the flat top gets waves
  const flatTop = smoothstep(0.5, 0.9, normalWorldGeometry.y);
  const surfaceNormal = normalize(mix(normalWorldGeometry, vec3(waveSlope.x.negate(), 1.0, waveSlope.y.negate()), flatTop));
  mat.normalNode = cameraViewMatrix.transformDirection(surfaceNormal);

  // GGX alpha approximates the RMS slope of the waves too small to resolve
  mat.roughnessNode = clamp(sqrt(length(waveSlope)).mul(0.22).add(0.06), 0.05, 0.5);

  const viewDir = normalize(cameraPosition.sub(positionWorld));
  const fresnel = pow(float(1.0).sub(clamp(dot(surfaceNormal, viewDir), 0.0, 1.0)), 5.0).mul(0.98).add(0.02);
  mat.metalnessNode = clamp(fresnel.mul(1.6), 0.0, 0.9);

  // Alpine river: green-grey where it runs deep, siltier towards the banks
  mat.colorNode = Fn(() => {
    const silt = noise2D(positionWorld.xz.mul(0.004).add(7.3));
    return mix(color(0x1d3a3a), color(0x2d4740), smoothstep(0.25, 0.85, silt));
  })();

  return mat;
}

/**
 * #2445: the gains of the aerial ground colour. They act on linear colour -- the sRGB texture reaches the shader
 * decoded. The road takes less than the terrain: the photo's asphalt is lit by the sun, and the road ribbon is lit
 * again by the scene (user decision on the GPU screenshots in PR#2625: roads 0.6, terrain and coarse ground 1.0).
 */
export const ROAD_AERIAL_GAIN = 0.6;
export const GROUND_AERIAL_GAIN = 1.0;

/**
 * #2445: the road's blue, damped once more below the asphalt's own share (warmRoadColour). At the asphalt's warmth the
 * Niederdorfstrasse carriageway still read b/r 1.63 at midday on the CI runner (limit 1.6): the blue is the sky fill
 * of the canyon's shade, not the albedo, so the road needs a margin under the asphalt pair, not just equality.
 */
const ROAD_BLUE_DAMP = 0.9;

/**
 * #2445: the aerial road colour never bluer than the asphalt pair -- green and blue capped at its shares of red, as
 * warmRoadColour (zuerich-ground-map.js). A near-neutral photo grey reads blue in a canyon's sky-lit shade.
 */
function warmRoadColour(colour) {
  return vec3(colour.r, min(colour.g, colour.r.mul(ROAD_WARMTH.g)), min(colour.b, colour.r.mul(ROAD_WARMTH.b)));
}

/**
 * #2445: the ground colour sample of the two shared ground materials. The tile's own map (mesh.userData.groundColour,
 * set at the end of buildTile) is swapped in per object -- TextureNode inherits the hook from UniformNode, and the
 * binding update compares the node's value with the bound texture and rebinds -- so the materials stay one per key.
 * The UV maps the clamped position to the bake's texel centres (the last centre is the box corner); a road that runs
 * past its tile clamps to its own edge, never the far side, and the weight fades the colour out over EDGE_FADE_M
 * metres outside. The placeholder's alpha is 0, so a mesh without a map gets weight 0 and looks as it does today.
 */
function groundSample(grid) {
  const placeholder = groundPlaceholder();
  const cell = attribute('tileCell', 'float');
  const j = floor(cell.add(0.5).div(grid.cols));   // as cellToIJ (zuerich-tile-fade.js)
  const i = cell.sub(j.mul(grid.cols));
  const ox = float(grid.x0).add(i.mul(grid.size));
  const oz = float(grid.z0).add(j.mul(grid.size));
  const tileUv = (p, o) => clamp(p.sub(o).div(grid.size), 0.0, 1.0).mul(MAP_PX - 1).add(0.5).div(MAP_PX);
  const uvNode = vec2(tileUv(positionWorld.x, ox), tileUv(positionWorld.z, oz));
  const sample = texture(placeholder, uvNode)
    .onObjectUpdate(({ object }) => object.userData.groundColour ?? placeholder);
  const outside = (p, o) => max(o.sub(p), p.sub(o.add(grid.size)));
  const dist = max(outside(positionWorld.x, ox), outside(positionWorld.z, oz));
  const weight = sample.a.mul(clamp(float(1.0).sub(dist.div(EDGE_FADE_M)), 0.0, 1.0));
  return { colour: sample.rgb, weight, uv: uvNode };
}

// m: how far the material lookup wanders, so the map's metre-wide texels do not show as steps
const MATERIAL_WARP = 1.3;

/**
 * #2446: the surface of the terrain at this fragment, from the tile's material map (mesh.userData.groundMaterial, a
 * byte a metre: the bake's material id, 255 for a building or water) -- swapped in per object like the colour map,
 * looked up nearest and a little off by noise. Without a map the stand-in answers 255: no surface, no detail.
 */
function terrainSurface(mapUv, grid) {
  const placeholder = materialPlaceholder();
  const warp = vec2(noise2D(positionWorld.xz.mul(0.9)), noise2D(positionWorld.xz.mul(0.9).add(31.0))).sub(0.5).mul(MATERIAL_WARP / grid.size);
  const byte = texture(placeholder, mapUv.add(warp))
    .onObjectUpdate(({ object }) => object.userData.groundMaterial ?? placeholder).r.mul(255.0);
  return select(byte.lessThan(SURFACE.soil + 0.5), byte, float(SURFACE.none));
}

/**
 * The one ground mesh: the farmland parcels and the forest floor are painted into its vertex colours rather than
 * laid over it as separate meshes, so no decal can z-fight with the terrain or cut into a slope.
 * #2445: the damped aerial colour replaces the vertex colour by the map's weight; the patch noise went with it, the
 * finer furrow and the wet darkening stay.
 */
function createTerrainMaterial(grid = TILE) {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.96, metalness: 0.0, vertexColors: true });
  const ground = groundSample(grid);
  // #2446: what the ground is there, and its look up close (an asphalt yard gets the grain, not a road's wear)
  const look = groundLook(terrainSurface(ground.uv, grid), positionWorld.xz, vec2(0.0, 0.0), float(0.0));
  mat.colorNode = Fn(() => {
    const furrow = noise2D(positionWorld.xz.mul(1.1)).mul(0.12).add(0.94);
    // #1494: paved ground darkens when wet, like the road ribbons
    const wetPavement = mix(float(1.0), float(0.7), attribute('paved', 'float').mul(smoothstep(0.2, 0.8, cityUniforms.uRoadWetness)));
    const vertex = attribute('color', 'vec3').mul(furrow).mul(wetPavement);
    return mix(vertex, ground.colour.mul(GROUND_AERIAL_GAIN), ground.weight).mul(look.x).mul(warmthTint(look.w));
  })();
  mat.normalNode = bumpNormal(look.y);
  mat.emissiveNode = metreGridEmissive();
  return mat;
}

/**
 * #2445: the coarse ground behind the loaded tiles -- the same colour path as the terrain material, over the frame's
 * own cell-averaged map (data/ground-coarse.webp). Plain UV over the frame box, no texel-centre correction, weighted
 * per vertex by the `aerialWeight` attribute (the bake's gnd flag, buildCoarseTiles), so a tile without imagery keeps
 * today's colour instead of the black the bake left in the map.
 */
function createCoarseMaterial(frame) {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.96, metalness: 0.0, vertexColors: true });
  const placeholder = groundPlaceholder();
  const uvNode = vec2(
    positionWorld.x.sub(frame.x0).div(frame.x1 - frame.x0),
    positionWorld.z.sub(frame.z0).div(frame.z1 - frame.z0)
  );
  const sample = texture(placeholder, uvNode)
    .onObjectUpdate(({ object }) => object.userData.groundColour ?? placeholder);
  const weight = sample.a.mul(attribute('aerialWeight', 'float'));
  mat.colorNode = Fn(() => {
    const furrow = noise2D(positionWorld.xz.mul(1.1)).mul(0.12).add(0.94);
    const wetPavement = mix(float(1.0), float(0.7), attribute('paved', 'float').mul(smoothstep(0.2, 0.8, cityUniforms.uRoadWetness)));
    const vertex = attribute('color', 'vec3').mul(furrow).mul(wetPavement);
    return mix(vertex, sample.rgb.mul(GROUND_AERIAL_GAIN), weight);
  })();
  mat.emissiveNode = metreGridEmissive();
  return mat;
}

/** Forest canopy: one material for every instanced tree, its shade varying with the tree's world position. */
function createFoliageMaterial() {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.88, metalness: 0.0 });
  mat.colorNode = Fn(() => {
    const species = hash2D(floor(positionWorld.xz.mul(0.35)));
    const canopy = mix(color(0x2f5226), color(0x4d6b2c), species);
    const dapple = noise2D(positionWorld.xz.mul(2.2)).mul(0.12).sub(0.06);
    return canopy.add(dapple);
  })();
  return mat;
}

/** Lamp heads, kept dark by day and glowing once the time preset turns the interior glow up. */
function createLampGlobeMaterial() {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.4, metalness: 0.0, color: 0x1a1a18 });
  mat.emissiveNode = color(0xffdca8).mul(smoothstep(0.6, 1.2, cityUniforms.uInteriorGlow)).mul(6.0);
  return mat;
}

/** Steel and concrete for the lamp posts, the Plattform frame and the DSM chimney. */
function createStructureMaterial(baseColor = 0x8a8f94, roughness = 0.65) {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness, metalness: 0.35, color: baseColor });
  mat.colorNode = Fn(() => {
    const weather = noise2D(positionWorld.xz.mul(0.6).add(positionWorld.y.mul(0.3)));
    return color(baseColor).mul(mix(float(0.85), float(1.1), weather));
  })();
  return mat;
}

/** #1588: the dark timber piles a house stands on over water. */
function createPilesMaterial() {
  return new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0.0, color: 0x2e2015 });
}

/**
 * #1940: the concrete of a tunnel portal -- head wall, wing walls, sills and the wall that closes an open mouth. Darker and
 * matte where the bridges' slab is light and a little metallic, which read as white in the sun; the streaks run down the wall.
 */
function createPortalConcreteMaterial() {
  const base = 0x7d7b74;
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0.0, color: base });
  mat.colorNode = Fn(() => {
    const weather = noise2D(positionWorld.xz.mul(0.6).add(positionWorld.y.mul(0.3)));
    const streaks = noise2D(vec2(positionWorld.x.add(positionWorld.z).mul(1.7), positionWorld.y.mul(0.12)));
    return color(base).mul(mix(float(0.82), float(1.06), weather)).mul(mix(float(0.86), float(1.0), streaks));
  })();
  return mat;
}

/** #1720: the stone of a fountain (trough, column or figure) -- the mesh's own vertex colour (material, figure block
 * metal), plain (no wet-road darkening: a fountain basin is wet from its own water, not the rain). */
function createFountainStoneMaterial() {
  return new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.05 });
}

/** #1720: the still water sitting in a fountain's basin -- flat and dark, unlike the Rhine's moving waves. */
function createFountainWaterMaterial() {
  return new THREE.MeshStandardNodeMaterial({ color: 0x3d6f86, roughness: 0.08, metalness: 0 });
}

// #2839: the cabin light on everything inside, and on the panes' own glow from afar: faint by day, bright at night.
const TRAM_CABIN = Object.freeze({ day: 0.1, night: 1.0, afar: 0.5 });
const tramNight = () => smoothstep(0.6, 1.2, cityUniforms.uInteriorGlow);

/**
 * #2685: the trams' painted bodies and (#2839) their interior: `color` the paint, `surface` its roughness and glow. A positive glow
 * lights the paint itself (lamps, screens); a negative one is the share of the cabin light it stands in.
 */
function createTramBodyMaterial() {
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, metalness: 0.0 });
  const surface = attribute('surface', 'vec2');
  const paint = attribute('color', 'vec3');
  const cabin = max(surface.y.negate(), 0.0).mul(mix(float(TRAM_CABIN.day), float(TRAM_CABIN.night), tramNight()));
  // three multiplies by the vertex colour once more (`vertexColors`): the livery's paints were chosen on screen with that, the
  // interior's are plain colours
  mat.colorNode = mix(paint, vec3(1.0, 1.0, 1.0), step(surface.y, -0.001));
  mat.roughnessNode = surface.x;
  mat.emissiveNode = paint.mul(max(surface.y, 0.0)).add(paint.mul(color(0xffe2b4)).mul(cabin));
  return mat;
}

const TRAM_GLASS = Object.freeze({ clear: 0.26, grazing: 0.62, near: 70, far: 240, closed: 0.95 });

/**
 * #2839: the trams' panes: a light tint one sees through, with the sky on them -- a little everywhere, more at a grazing angle (lit
 * colour, so it goes dark with the day). From `near` to `far` metres they close to plain dark panes, lit from within at night: the
 * seats and poles behind would be thinner than a pixel there and shimmer.
 */
function createTramGlassMaterial() {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.06, metalness: 0.0, transparent: true, depthWrite: false });
  const grazing = pow(float(1.0).sub(abs(dot(normalView, normalize(positionView)))), 3.0);
  const afar = smoothstep(TRAM_GLASS.near, TRAM_GLASS.far, length(positionView));
  mat.colorNode = color(0x17242e).add(color(0x8fb4d8).mul(grazing.mul(0.6).add(0.2)));
  mat.opacityNode = mix(grazing.mul(TRAM_GLASS.grazing).add(TRAM_GLASS.clear), float(TRAM_GLASS.closed), afar);
  mat.emissiveNode = color(0xffe2b4).mul(tramNight()).mul(TRAM_CABIN.afar).mul(afar);
  return mat;
}

const TRAM_DISPLAY = Object.freeze({ ledGlow: 2.4, badgeGlow: 0.35, dotInner: 0.3, dotOuter: 0.47, farShare: 0.55 });

/**
 * #2766: the trams' displays, drawn from the display atlas (zuerich-tram-display.js): `atlas` the texture, `grid` its
 * cells per display. A fragment reads its display's window (`displayRect`, per instance: u0, v0, du, dv) and its cell.
 * Alpha 1 is an LED cell: a round dot on black that glows in its colour (so it reads at night); from afar, where a
 * cell is under a pixel, the dots melt into an even glow instead of shimmering. Alpha 0 is the badge: the line colour
 * as printed, lit from behind a little.
 */
function createTramDisplayMaterial(atlas, grid) {
  // matt: a sheen of sky on the panel would grey the black the dots stand on
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0.0 });
  const rect = attribute('displayRect', 'vec4');
  // a hair inside the window: at its very edge the nearest texel is the neighbouring display's
  const at = clamp(uv(), 0.002, 0.998).mul(rect.zw).add(rect.xy);
  const texel = texture(atlas, at);
  const cell = at.mul(vec2(grid.cols, atlas.image.height));
  const led = texel.a;
  const round = float(1.0).sub(smoothstep(TRAM_DISPLAY.dotInner, TRAM_DISPLAY.dotOuter, length(fract(cell).sub(0.5))));
  const far = smoothstep(0.3, 0.8, max(fwidth(cell.x), fwidth(cell.y)));
  const lamp = mix(round, float(TRAM_DISPLAY.farShare), far);
  mat.colorNode = texel.rgb.mul(float(1.0).sub(led));
  mat.emissiveNode = texel.rgb.mul(mix(float(TRAM_DISPLAY.badgeGlow), lamp.mul(TRAM_DISPLAY.ledGlow), led));
  return mat;
}

export {
  cityUniforms,
  hash2D,
  noise2D,
  bumpNormal,
  roadPuddleField,
  roadWetMasks,
  rainUniforms,
  rainReaches,
  createRoadSurfaceMaterial,
  createRoadRibbonMaterial,
  createWalkSurfaceMaterial,
  createSquareSurfaceMaterial,
  createTunnelFloorMaterial,
  createRoadMarkingMaterial,
  createCrossingMaterial,
  createSignalLampMaterial,
  createTramRailMaterial,
  createPlasterFacadeMaterial,
  createIndustrialWallMaterial,
  createRoofMaterial,
  createWaterMaterial,
  createTerrainMaterial,
  createCoarseMaterial,
  createFoliageMaterial,
  createLampGlobeMaterial,
  createStructureMaterial,
  createPilesMaterial,
  createPortalConcreteMaterial,
  tunnelLamp,
  tunnelSky,
  TUNNEL_LAMP_COLOUR,
  createFountainStoneMaterial,
  createFountainWaterMaterial,
  createTramBodyMaterial,
  createTramGlassMaterial,
  createTramDisplayMaterial
};
