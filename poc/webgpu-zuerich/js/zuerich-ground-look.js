// #2446: what the ground looks like up close, as TSL -- the grain of the CC0 layers (zuerich-ground-detail.js) and what
// is painted over it from coordinates: wheel tracks, sealed cracks, repair patches, manhole covers and drains on asphalt,
// setts and paving blocks in their bond, slabs and kerb stones, clumps in grass and soil. Everything painted is filtered
// over the pixel's footprint, so it settles to its mean in the distance instead of shimmering, and nothing repeats: the
// patterns hang on world or ribbon coordinates and on hashes, the grain is two samples of a layer at two scales and
// angles mixed by slow noise. three.js is imported here, so only the browser loads this module.
import {
  Fn, If, float, vec2, vec3, vec4, uniform, texture, positionWorld,
  abs, clamp, dot, exp2, floor, fract, fwidth, inverseSqrt, length, log2, max, min, mix, select, sin, smoothstep, step
} from 'three/tsl';
import { hash2D, noise2D } from './zuerich-materials.js';
import { DETAIL_LAYERS, DETAIL_MEAN, SURFACE, detailPlaceholder } from './zuerich-ground-detail.js';

/** 1 once the grain layers are loaded: until then (and for good when they fail) the road keeps its noise grit. */
export const uGroundDetail = uniform(0);

const detailNode = texture(detailPlaceholder());

/** Puts the loaded set in the place of the stand-in, for every material that samples it. */
export function setGroundDetailTexture(detail) {
  detailNode.value = detail;
  uGroundDetail.value = 1;
}

/** The set the shaders sample now (the stand-in until setGroundDetailTexture). */
export const groundDetailTexture = () => detailNode.value;

// ---- the numbers of the look (metres unless said otherwise)
const GRAIN = Object.freeze({ far: 1.2, near: 0.03, mixMetres: 4.3, secondScale: 1.37 });
const TRACK = Object.freeze({ lane: 3.3, minWidth: 4.6, offset: 0.78, inner: 0.1, outer: 0.42, dark: 0.075 });
const CRACK = Object.freeze({ width: 0.03, dark: 0.5, sway: 1.6, stretch: 0.035, from: 0.56, to: 0.66, pitch: 11, share: 0.3, areaLane: 14 });
const PATCH = Object.freeze({ pitch: 13, share: 0.34, seal: 0.022 });
const COVER = Object.freeze({ pitch: 41, share: 0.6, radius: 0.31, minWidth: 4.4 });
const DRAIN = Object.freeze({ pitch: 33, share: 0.7, across: 0.17, along: 0.24, inset: 0.3, minWidth: 5, bar: 0.045 });
const SETT = Object.freeze({ stone: 0.15, row: 0.1, joint: 0.013, tone: 0.44, dome: 0.006 });
const BLOCK = Object.freeze({ stone: 0.3, row: 0.2, joint: 0.008, tone: 0.2, dome: 0.002 });
const SLAB = Object.freeze({ stone: 0.8, row: 0.4, joint: 0.01, tone: 0.2, dome: 0.0015 });
const KERB = Object.freeze({ stone: 1.0, joint: 0.012 });
// Vals quartzite (Sechseläutenplatz): a pair of courses is `pair` wide and split between `split` and 1 - `split` of it, a
// course's stones are `shortest` to `longest`; the shares are of all stones.
const QUARTZITE = Object.freeze({
  pair: 0.33, split: 0.37, joint: 0.007, shortest: 0.55, longest: 1.15, tone: 0.24,
  slate: 0.15, slateDark: 0.26, slateCool: 0.24, pale: 0.008, paleLight: 0.5, rust: 0.09, rustWarm: 0.15, veined: 0.4, far: 0.36
});
// Beyond the single stones: the ground's tones go on as ever larger flecks, each octave FLECK.fall times as strong.
const FLECK = Object.freeze({ tone: 1.7, fall: 0.9, octaves: 7 });

const hash1 = (n, salt) => hash2D(vec2(n, salt));

// The share of a `w`-wide footprint around `x` (in cells) that is stone, not joint: a joint `j` cells wide at every integer.
const stoneShare = (x, j, w) => {
  const hw = max(w, 0.0001).mul(0.5);
  const lo = j.mul(0.5);
  const hi = float(1.0).sub(lo);
  const integral = (t) => floor(t).mul(hi.sub(lo)).add(clamp(fract(t), lo, hi).sub(lo));
  return integral(x.add(hw)).sub(integral(x.sub(hw))).div(hw.mul(2.0));
};

// 1 up to `near`, 0 from `far` on, even over the doublings between: what fades with the pixel's width `px` must fade like
// this. A short fade is a line on the ground at a fixed distance, and it runs ahead of the car.
const fadeOut = (px, near, far) => clamp(log2(max(px, 0.0001).div(near)).div(Math.log2(far / near)).oneMinus(), 0.0, 1.0);

/**
 * The brightness (around 0) of ground whose stones, `cell` = [along, across] metres big, are smaller than a pixel (`fw` its
 * footprint on both axes): flecks about two pixels wide, cross-faded from one octave to the next as the pixel grows, each
 * axis by itself -- seen flat, a pixel is long but still narrow. So the distance keeps a structure of the same kind as the
 * stones up close, instead of an even grey whose edge runs ahead of the car.
 */
function fleck(p, fw, cell) {
  const size = vec2(...cell);
  const level = clamp(log2(max(fw, 0.0001).div(size.mul(0.5))), 0.0, FLECK.octaves);
  const octave = floor(level);
  const share = fract(level);
  const at = (dx, dy) => {
    const k = octave.add(vec2(dx, dy));
    return noise2D(p.div(exp2(k).mul(size)).add(k.mul(17.3)).add(k.yx.mul(5.9)));
  };
  const flecks = mix(mix(at(0, 0), at(1, 0), share.x), mix(at(0, 1), at(1, 1), share.x), share.y);
  return flecks.sub(0.5).mul(FLECK.tone).mul(exp2(level.x.add(level.y).mul(Math.log2(FLECK.fall))));
}

/**
 * Stones in rows across the first coordinate of `p`: vec4(tone, warmth, joint, dome) of the stone at `p` -- its own
 * brightness around 1 and warmth around 0 (both settle to their mean once a stone is smaller than a pixel), the share
 * of the pixel that is joint, and how far the stone's face has risen from the joint (0 ... 1), in the order tone, warmth, joint, dome -- see the vec4 above
 * and warmth. Every row is shifted half a stone against the last (a half bond) plus `jitter` stones at random.
 */
function bond(p, fw, px, look, jitter) {
  const row = floor(p.y.div(look.row));
  const x = p.x.div(look.stone).add(row.mul(0.5)).add(hash1(row, 7.3).mul(jitter));
  const y = p.y.div(look.row);
  const id = vec2(floor(x), row);
  const tone = hash2D(id);
  const warmth = hash2D(id.add(vec2(37.2, 11.9)));
  const joint = float(1.0).sub(stoneShare(x, float(look.joint / look.stone), fw.x.div(look.stone))
    .mul(stoneShare(y, float(look.joint / look.row), fw.y.div(look.row))));
  const edge = min(float(0.5).sub(abs(fract(x).sub(0.5))).mul(look.stone), float(0.5).sub(abs(fract(y).sub(0.5))).mul(look.row));
  const single = fadeOut(px, look.row * 0.3, look.row * 2);
  // a few stones are much darker than their neighbours (basalt among the granite)
  const dark = step(0.93, warmth).sub(0.07).mul(0.5);
  return vec4(
    float(1.0).add(mix(fleck(p, fw, [look.stone, look.row]), tone.sub(0.5).sub(dark), single).mul(look.tone)),
    warmth.sub(0.5).mul(single),
    joint,
    smoothstep(look.joint * 0.5, look.joint * 0.5 + look.row * 0.22, edge).mul(fadeOut(px, 0.015, 0.12))
  );
}

// The share of a `w`-wide pixel a joint `joint` wide takes whose middle is `distance` away.
const jointShare = (distance, joint, w) => clamp(float(joint * 0.5).sub(distance).div(max(w, 0.0001)).add(0.5), 0.0, min(float(joint).div(max(w, 0.0001)), 1.0));

/**
 * The quartzite courses at `p` (metres along the courses, metres across them): vec4(tone, warmth, joint, dome) as `bond`.
 * Courses of changing width, stones of changing length; most are silver grey, some a darker blue-green, a few rusty, one in
 * a hundred nearly white, and many are streaked along their grain.
 */
function quartzite(p, fw, px) {
  const q = QUARTZITE;
  const pair = floor(p.y.div(q.pair));
  const across = fract(p.y.div(q.pair)).mul(q.pair);
  const seam = mix(float(q.split), float(1 - q.split), hash1(pair, 5.1)).mul(q.pair);
  const second = step(seam, across);
  const course = pair.mul(2.0).add(second);
  const edgeAcross = min(across.sub(seam.mul(second)), mix(seam, float(q.pair), second).sub(across));
  const stoneLength = mix(float(q.shortest), float(q.longest), hash1(course, 2.7));
  const x = p.x.div(stoneLength).add(hash1(course, 9.1).mul(17.0));
  const edgeAlong = float(0.5).sub(abs(fract(x).sub(0.5))).mul(stoneLength);
  const id = vec2(floor(x), course);
  const [tone, kind, own] = [hash2D(id), hash2D(id.add(vec2(37.2, 11.9))), hash2D(id.add(vec2(5.7, 61.3)))];
  const slate = step(kind, q.slate);
  const rust = step(kind, q.slate + q.rust).sub(slate);
  const pale = step(1 - q.pale, kind);

  // streaks along the grain, on some stones broken up into light flecks
  const sway = noise2D(vec2(p.x.mul(2.1).add(own.mul(90.0)), p.y.mul(5.0))).mul(1.6);
  const streak = noise2D(vec2(p.x.mul(5.0).add(own.mul(70.0)), p.y.mul(38.0).add(sway.mul(3.0)))).sub(0.5);
  const flecks = smoothstep(0.56, 0.8, noise2D(vec2(p.x.mul(13.0).add(own.mul(50.0)), p.y.mul(44.0).add(sway.mul(5.0)))));
  const veins = streak.mul(0.16).add(flecks.sub(0.16).mul(step(own, q.veined)).mul(0.34)).mul(fadeOut(px, 0.008, 0.09));

  const stone = tone.sub(0.5).mul(q.tone).sub(slate.sub(q.slate).mul(q.slateDark)).add(pale.sub(q.pale).mul(q.paleLight)).add(veins);
  const stoneWarmth = own.sub(0.5).mul(0.1).sub(slate.mul(q.slateCool)).add(rust.mul(q.rustWarm));
  const single = fadeOut(px, q.pair * 0.15, q.pair);
  const far = fleck(p, fw, [(q.shortest + q.longest) / 2, q.pair * 0.5]).mul(q.far);
  const nearest = min(edgeAcross, edgeAlong);
  return vec4(
    float(1.0).add(mix(far, stone, single)),
    mix(float(q.rust * q.rustWarm - q.slate * q.slateCool), stoneWarmth, single),
    max(jointShare(edgeAcross, q.joint, fw.y), jointShare(edgeAlong, q.joint, fw.x)),
    smoothstep(q.joint * 0.5, q.joint * 0.5 + 0.012, nearest).mul(fadeOut(px, 0.01, 0.08))
  );
}

// The signed distance (m) to a rectangle of half sizes `half` around `centre`.
function boxDistance(p, centre, half) {
  const q = abs(p.sub(centre)).sub(half);
  return length(max(q, 0.0)).add(min(max(q.x, q.y), 0.0));
}

// How much of a pixel `metre` wide lies within `distance` < 0 of an edge.
const inside = (distance, metre) => clamp(float(0.5).sub(distance.div(metre)), 0.0, 1.0);

/**
 * The ground's look at this fragment: vec4(shade, height, gloss, warmth) -- `shade` multiplies the surface's colour,
 * `height` (m) is its relief for the bump, `gloss` is taken off its roughness, and `warmth` leans its colour to red (> 0)
 * or blue (< 0).
 * - `surface`: a SURFACE id (a road's `sf`, a material map's texel, a constant);
 * - `plan`: the coordinates the pattern lies in -- (metres across from the middle, metres along) on a road ribbon, so
 *   setts, tracks and patches follow the street, else world x/z;
 * - `ribbon`: vec2(width, seed) of the road, width 0 off a ribbon;
 * - `wear`: 1 where asphalt shows its age (tracks, cracks, patches, covers), 0 for an even surface (a motorway, a tunnel).
 */
export const groundLook = Fn(([surface, plan, ribbon, wear]) => {
  const world = positionWorld.xz;
  const px = length(fwidth(world)).toVar();
  const metre = px.mul(0.7071).toVar();   // about one pixel's width on the ground
  const fw = fwidth(plan).toVar();
  const kind = floor(surface.add(0.5)).toVar();
  const width = ribbon.x;
  const seed = ribbon.y;

  // -- the grain: two samples of the surface's layer, mixed by slow noise and brought back to the layer's contrast
  const layer = select(kind.lessThan(5.5), kind, select(kind.lessThan(6.5), float(2), select(kind.lessThan(7.5), float(1), select(kind.lessThan(8.5), float(0), float(1)))));
  const metres = float(DETAIL_LAYERS[0].metres).toVar();
  DETAIL_LAYERS.forEach((entry, index) => {
    if (index > 0) metres.assign(select(layer.greaterThan(index - 0.5), float(entry.metres), metres));
  });
  const turned = vec2(world.x.mul(0.809).sub(world.y.mul(0.5878)), world.x.mul(0.5878).add(world.y.mul(0.809)));
  const first = detailNode.sample(world.div(metres)).depth(layer).r;
  const second = detailNode.sample(turned.div(metres.mul(GRAIN.secondScale)).add(vec2(0.37, 0.71))).depth(layer).r;
  const share = smoothstep(0.3, 0.7, noise2D(world.div(GRAIN.mixMetres)));
  const contrast = inverseSqrt(share.mul(share).add(float(1.0).sub(share).mul(float(1.0).sub(share))));
  const mean = DETAIL_MEAN / 255;
  const grain = mix(first, second, share).sub(mean).mul(contrast).div(mean).mul(fadeOut(px, GRAIN.near, GRAIN.far)).toVar();

  const shade = float(1.0).toVar();
  const height = float(0.0).toVar();
  const gloss = float(0.0).toVar();
  const warmth = float(0.0).toVar();

  If(kind.lessThan(0.5), () => {
    // asphalt
    const strength = float(0.8).toVar();
    shade.mulAssign(noise2D(world.mul(0.9).add(41.0)).sub(0.5).mul(0.1).add(1.0));
    If(wear.greaterThan(0.5), () => {
      const across = plan.x;
      const along = plan.y;
      const onRibbon = step(0.01, width);
      // wheel tracks: two bands a lane, a touch darker and smoother
      const lanes = max(floor(width.div(TRACK.lane).add(0.5)), 1.0);
      const laneWidth = max(width, 0.1).div(lanes);
      const inLane = fract(across.add(width.mul(0.5)).div(laneWidth));
      const fromTrack = abs(abs(inLane.sub(0.5)).mul(laneWidth).sub(TRACK.offset));
      const track = float(1.0).sub(smoothstep(TRACK.inner, TRACK.outer, fromTrack)).mul(step(TRACK.minWidth, width));
      shade.mulAssign(float(1.0).sub(track.mul(TRACK.dark)));
      strength.mulAssign(float(1.0).sub(track.mul(0.3)));
      gloss.addAssign(track.mul(0.04));

      // a repair patch now and then: a rectangle along the road, of another age, sealed round its edge
      const cell = floor(along.div(PATCH.pitch));
      const patchThere = step(hash1(cell, seed), PATCH.share).mul(onRibbon);
      If(patchThere.greaterThan(0.5), () => {
        const halfAlong = hash1(cell.add(3.1), seed).mul(2.4).add(0.7);
        const halfAcross = hash1(cell.add(5.7), seed).mul(0.9).add(0.4);
        const room = max(width.mul(0.5).sub(halfAcross).sub(0.25), 0.0);
        const centre = vec2(hash1(cell.add(9.4), seed).sub(0.5).mul(2.0).mul(room), cell.add(0.27).add(hash1(cell.add(1.9), seed).mul(0.46)).mul(PATCH.pitch));
        const distance = boxDistance(plan, centre, vec2(halfAcross, halfAlong));
        const patch = inside(distance, metre);
        const age = hash1(cell.add(13.3), seed);
        shade.mulAssign(mix(float(1.0), mix(float(0.8), float(1.1), age), patch));
        strength.mulAssign(mix(float(1.0), mix(float(1.35), float(0.7), age), patch));
        const seal = clamp(float(PATCH.seal * 0.5).sub(abs(distance)).div(metre).add(0.5), 0.0, min(float(PATCH.seal).div(metre), 1.0));
        shade.mulAssign(float(1.0).sub(seal.mul(0.42)));
        gloss.addAssign(seal.mul(0.18));
      });

      // sealed cracks: thin dark bitumen lines -- one that wanders along the road's middle over some stretches, and
      // now and then one across it. Off a ribbon the lengthwise ones lie every CRACK.areaLane metres.
      const lane = mix(fract(across.div(CRACK.areaLane)).sub(0.5).mul(CRACK.areaLane), across, onRibbon);
      const sway = noise2D(vec2(along.mul(0.17), seed.mul(40.0))).sub(0.5).mul(CRACK.sway).add(noise2D(vec2(along.mul(1.3), 3.0)).sub(0.5).mul(0.14));
      const lengthwise = abs(lane.sub(sway))
        .add(float(1.0).sub(smoothstep(CRACK.from, CRACK.to, noise2D(vec2(along.mul(CRACK.stretch), seed.mul(17.0).add(5.0))))).mul(10.0));
      const crossCell = floor(along.div(CRACK.pitch));
      const crossAt = crossCell.add(0.2).add(hash1(crossCell.add(2.2), seed).mul(0.6)).mul(CRACK.pitch)
        .add(noise2D(vec2(across.mul(0.7), crossCell.add(seed.mul(9.0)))).sub(0.5).mul(0.8));
      const crosswise = abs(along.sub(crossAt)).add(step(CRACK.share, hash1(crossCell, seed.add(7.0))).mul(10.0));
      const crack = clamp(float(CRACK.width * 0.5).sub(min(lengthwise, crosswise)).div(metre).add(0.5), 0.0, min(float(CRACK.width).div(metre), 1.0));
      shade.mulAssign(float(1.0).sub(crack.mul(CRACK.dark)));
      gloss.addAssign(crack.mul(0.2));
      height.addAssign(crack.mul(0.0015));

      // a manhole cover in the middle of a lane
      const coverCell = floor(along.div(COVER.pitch).add(seed));
      const coverThere = step(hash1(coverCell, seed.add(2.0)), COVER.share).mul(step(COVER.minWidth, width));
      If(coverThere.greaterThan(0.5), () => {
        const lane = floor(hash1(coverCell.add(4.4), seed).mul(lanes));
        const centre = vec2(lane.add(0.5).mul(laneWidth).sub(width.mul(0.5)),
          coverCell.sub(seed).add(0.3).add(hash1(coverCell.add(8.8), seed).mul(0.4)).mul(COVER.pitch));
        const offset = plan.sub(centre);
        const radius = length(offset);
        const cover = inside(radius.sub(COVER.radius), metre);
        const near = smoothstep(0.05, 0.012, px);
        // cast iron: a rim, a groove inside it, and a chequer of studs
        const groove = float(1.0).sub(smoothstep(0.008, 0.008 + 0.004, abs(radius.sub(COVER.radius - 0.045)))).mul(near);
        const stud = step(0.0, sin(offset.x.mul(78.5)).mul(sin(offset.y.mul(78.5)))).mul(step(radius, COVER.radius - 0.06)).mul(near);
        shade.assign(mix(shade, float(0.58).sub(groove.mul(0.3)).add(stud.mul(0.14)), cover));
        strength.mulAssign(float(1.0).sub(cover.mul(0.75)));
        height.addAssign(cover.mul(stud.mul(0.003).sub(groove.mul(0.004))));
        gloss.addAssign(cover.mul(0.22));
        warmth.addAssign(cover.mul(0.05));
      });

      // a drain grate at the kerb, on alternating sides
      const drainCell = floor(along.div(DRAIN.pitch).add(seed.mul(3.0)));
      const drainThere = step(hash1(drainCell, seed.add(5.0)), DRAIN.share).mul(step(DRAIN.minWidth, width));
      If(drainThere.greaterThan(0.5), () => {
        const side = step(0.5, fract(drainCell.mul(0.5))).mul(2.0).sub(1.0);
        const centre = vec2(side.mul(width.mul(0.5).sub(DRAIN.inset)), drainCell.sub(seed.mul(3.0)).add(0.5).mul(DRAIN.pitch));
        const grate = inside(boxDistance(plan, centre, vec2(DRAIN.across, DRAIN.along)), metre);
        const slot = float(1.0).sub(stoneShare(along.div(DRAIN.bar), float(0.5), fw.y.div(DRAIN.bar)));
        const frame = inside(boxDistance(plan, centre, vec2(DRAIN.across - 0.03, DRAIN.along - 0.03)), metre);
        shade.assign(mix(shade, mix(float(0.6), mix(float(0.62), float(0.1), slot), frame), grate));
        strength.mulAssign(float(1.0).sub(grate.mul(0.8)));
        gloss.addAssign(grate.mul(0.2));
      });
    });
    shade.mulAssign(grain.mul(strength).add(1.0));
    height.addAssign(grain.mul(strength).mul(0.0022));
  }).ElseIf(kind.lessThan(1.5), () => {
    // setts: small granite stones in rows across the street, each its own grey
    const wobble = vec2(noise2D(plan.mul(2.3)).sub(0.5), noise2D(plan.mul(2.3).add(19.0)).sub(0.5)).mul(0.022);
    const stones = bond(plan.add(wobble), fw, px, SETT, 1.0);
    shade.assign(stones.x.mul(mix(float(1.0), float(0.5), stones.z)).mul(grain.mul(0.42).add(1.0)));
    warmth.assign(stones.y.mul(0.16));
    height.assign(stones.w.mul(SETT.dome).add(grain.mul(0.0008)));
    gloss.assign(float(1.0).sub(stones.z).mul(0.1));
  }).ElseIf(kind.lessThan(2.5), () => {
    // paving blocks in a half bond
    const stones = bond(plan, fw, px, BLOCK, 0.0);
    shade.assign(stones.x.mul(mix(float(1.0), float(0.62), stones.z)).mul(grain.mul(0.5).add(1.0)));
    warmth.assign(stones.y.mul(0.07));
    height.assign(stones.w.mul(BLOCK.dome).add(grain.mul(0.0006)));
  }).ElseIf(kind.lessThan(3.5), () => {
    // gravel: the grain itself, with slow light and dark stretches
    shade.assign(grain.mul(0.85).add(1.0).mul(noise2D(world.mul(0.45).add(7.0)).sub(0.5).mul(0.16).add(1.0)));
    warmth.assign(noise2D(world.mul(0.8).add(53.0)).sub(0.5).mul(0.06));
    height.assign(grain.mul(0.004));
  }).ElseIf(kind.lessThan(4.5), () => {
    // grass: blades up close, clumps and yellower patches further off
    const tufts = noise2D(world.mul(3.1).add(47.0)).sub(0.5).mul(0.5).mul(smoothstep(0.5, 0.12, px))
      .add(noise2D(world.mul(8.7).add(3.0)).sub(0.5).mul(0.4).mul(smoothstep(0.18, 0.045, px)));
    const clumps = noise2D(world.mul(0.75).add(13.0)).sub(0.5).mul(0.42).add(noise2D(world.mul(0.14).add(29.0)).sub(0.5).mul(0.24)).add(tufts);
    shade.assign(grain.mul(0.8).add(1.0).mul(clumps.add(1.0)));
    warmth.assign(noise2D(world.mul(0.33).add(71.0)).sub(0.5).mul(0.3));
    height.assign(grain.mul(0.012));
  }).ElseIf(kind.lessThan(5.5), () => {
    // soil
    shade.assign(grain.mul(0.7).add(1.0).mul(noise2D(world.mul(0.55).add(87.0)).sub(0.5).mul(0.24).add(1.0)));
    warmth.assign(noise2D(world.mul(0.9).add(5.0)).sub(0.5).mul(0.1));
    height.assign(grain.mul(0.005));
  }).ElseIf(kind.lessThan(6.5), () => {
    // sidewalk slabs: long stones in rows, the rows shifted at random
    const stones = bond(plan, fw, px, SLAB, 1.0);
    shade.assign(stones.x.mul(mix(float(1.0), float(0.6), stones.z)).mul(grain.mul(0.45).add(1.0)));
    warmth.assign(stones.y.mul(0.1));
    height.assign(stones.w.mul(SLAB.dome).add(grain.mul(0.0005)));
  }).ElseIf(kind.lessThan(7.5), () => {
    // kerb stones: metre-long granite, a joint between two
    const joint = float(1.0).sub(stoneShare(plan.x.div(KERB.stone), float(KERB.joint / KERB.stone), fw.x.div(KERB.stone)));
    const stone = floor(plan.x.div(KERB.stone));
    // (little grain: on the kerb's upright face the layers, laid out on the ground plane, would smear into streaks)
    shade.assign(hash1(stone, 3.3).sub(0.5).mul(0.12).add(1.0).mul(mix(float(1.0), float(0.55), joint)).mul(grain.mul(0.12).add(1.0)));
  }).ElseIf(kind.greaterThan(8.5), () => {
    // Vals quartzite: long narrow stones in courses, dark open joints
    const stones = quartzite(plan, fw, px);
    shade.assign(stones.x.mul(mix(float(1.0), float(0.4), stones.z)).mul(grain.mul(0.3).add(1.0)));
    warmth.assign(stones.y);
    height.assign(stones.w.mul(0.0015).add(grain.mul(0.0005)));
    gloss.assign(float(1.0).sub(stones.z).mul(0.08));
  });

  return vec4(shade, height, gloss, warmth);
});

/** The colour factor of a look's warmth: red up and blue down for a warm stone, the other way for a cool one. */
export const warmthTint = (warmth) => vec3(warmth.mul(0.5).add(1.0), float(1.0), float(1.0).sub(warmth.mul(0.7)));

/** The brightness of a linear colour. */
export const luminanceOf = (colour) => dot(colour, vec3(0.2126, 0.7152, 0.0722));
